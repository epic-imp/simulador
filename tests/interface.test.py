"""Testes de interface em navegador real (Chromium via Playwright).

Uso, na raiz do projeto:
    python3 tests/interface.test.py               # testa dist/index.html
    python3 tests/interface.test.py outro.html    # testa outro arquivo

Sobe um servidor local temporário, abre a página e percorre todas as abas, anos e
modalidades, digita nos campos, aciona os botões e confere persistência e layout no
celular. Sai com código 1 se algo falhar.
"""
import functools, http.server, os, re, shutil, socketserver, sys, threading
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALVO = sys.argv[1] if len(sys.argv) > 1 else os.path.join("dist", "index.html")
CHROME = os.environ.get("EPIC_BROWSER") or next((path for path in (
    shutil.which("google-chrome"), shutil.which("chromium"),
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
) if path and os.path.isfile(path)), None)
ABAS = ["resumo", "parametros", "nacionalizacao", "venda", "contaordem",
        "precoalvo", "fornecedores", "demonstrativo", "fontes"]
RUIM = re.compile(r"\bNaN\b|undefined|Infinity|\[object Object\]|\bnull\b")

ok, falhas = 0, []
def check(nome, cond, info=""):
    global ok
    if cond: ok += 1
    else: falhas.append(f"{nome}  → {info}" if info else nome)

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def servidor():
    h = functools.partial(Silencioso, directory=RAIZ)
    s = socketserver.TCPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s

def aba(pg, nome):
    pg.click(f'button[data-tab="{nome}"]'); pg.wait_for_timeout(60)

def ano(pg, valor):
    aba(pg, "parametros")
    pg.select_option('select[data-k="anoApuracao"]', valor); pg.wait_for_timeout(80)

def modo(pg, m):
    pg.click(f'#modeSwitch button[data-mode="{m}"]'); pg.wait_for_timeout(60)

def texto(pg):
    return pg.inner_text("#sheet") + "\n" + pg.inner_text("#kpis")

def digitar(pg, chave, valor, store="p"):
    sel = f'input[data-k="{chave}"][data-store="{store}"]'
    pg.fill(sel, valor)
    pg.locator(sel).blur(); pg.wait_for_timeout(80)
    return pg.input_value(sel)

def main():
    srv = servidor()
    origem = f"http://127.0.0.1:{srv.server_address[1]}"
    url = f"{origem}/{ALVO.replace(os.sep, '/')}"
    erros = []
    externos = []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"]) if CHROME else p.chromium.launch()
        ctx = nav.new_context(viewport={"width": 1200, "height": 900})
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: erros.append("pageerror: " + str(e)))
        pg.on("console", lambda m: erros.append("console: " + m.text) if m.type == "error" else None)
        pg.on("request", lambda r: externos.append(r.url) if not r.url.startswith(origem + "/") else None)
        pg.on("dialog", lambda d: d.accept())
        pg.add_init_script("window.print = function(){ window.__impressoes = (window.__impressoes||0) + 1; };")
        pg.goto(url); pg.wait_for_timeout(400)

        check("carregou sem a mensagem de boot", pg.locator("#boot").count() == 0)
        check("logo do topo carregada", pg.evaluate("document.getElementById('brandLogo').naturalWidth") > 1)
        check("favicon é imagem embutida ou arquivo", (pg.get_attribute("#favicon", "href") or "") != "")
        check("versão visível no rodapé", "v2026" in pg.inner_text("#kpis"))

        # ---- varredura: anos x modalidades x abas
        for a in ["2026", "2027", "2029", "2032", "2033"]:
            ano(pg, a)
            for m in ["direta", "co"]:
                modo(pg, m)
                for t in ABAS:
                    aba(pg, t)
                    tx = texto(pg)
                    achado = RUIM.search(tx)
                    check(f"{a}/{m}/{t} sem NaN/undefined", achado is None,
                          tx[max(0, achado.start()-60):achado.end()+20] if achado else "")
                    if t in ("venda", "contaordem"):
                        tem_cbs = "CBS destacada" in tx
                        check(f"{a}/{m}/{t} CBS só no regime novo", tem_cbs == (a != "2026"))
                        tem_pis = "PIS sobre a venda" in tx
                        check(f"{a}/{m}/{t} PIS só em 2026", tem_pis == (a == "2026"))
                    if t == "nacionalizacao":
                        check(f"{a}/{m} bloco B2 IBS/CBS", ("IBS e CBS na importa" in tx) == (a != "2026"))
                    if t == "demonstrativo":
                        rot = "sem IPI" if a == "2026" else "sem CBS/IBS"
                        check(f"{a}/{m} rótulo do preço '{rot}'", ("Preço unitário " + rot) in tx)
                    if t == "resumo":
                        check(f"{a}/{m} contexto mostra regime", "Regime " + a in tx)
        check("sem erros de JavaScript na varredura", not erros, "; ".join(erros[:5]))

        # ---- regime 2027, direta: campos numéricos
        ano(pg, "2027"); modo(pg, "direta"); aba(pg, "parametros")
        check("PTAX com 4 casas", digitar(pg, "ptax", "5,4321") == "5,4321")
        check("PTAX com ponto vira vírgula", digitar(pg, "ptax", "5.4321") == "5,4321")
        check("quantidade inteira com milhar", digitar(pg, "qtdPorVolume", "186970") == "186.970")
        check("quantidade digitada com ponto de milhar", digitar(pg, "qtdPorVolume", "186.970") == "186.970")
        check("despachante 1650", digitar(pg, "despachante", "1650") == "1.650,00")
        check("despachante 1.650 é milhar, não 1,65", digitar(pg, "despachante", "1.650") == "1.650,00")
        check("seguro 0,125 continua decimal", digitar(pg, "seguroPct", "0,125") in ("0,13", "0,125"))
        digitar(pg, "seguroPct", "0,6")
        check("CBS 11,2", digitar(pg, "cbs", "11,2") == "11,2")
        kpi_antes = pg.inner_text("#kpis")
        digitar(pg, "nVolumes", "2")
        check("KPIs recalculam ao mudar volumes", pg.inner_text("#kpis") != kpi_antes)
        check("barra de cálculo mostra 373.940", "373.940" in pg.inner_text("#calcbar"))
        digitar(pg, "nVolumes", "1")
        # digitação sem sair do campo atualiza KPIs (soft refresh)
        pg.fill('input[data-k="preco"]', "3,9"); pg.wait_for_timeout(400)
        check("soft refresh atualiza preço no rodapé", "3,9000" in pg.inner_text("#kpis"))
        pg.locator('input[data-k="preco"]').blur(); pg.wait_for_timeout(80)
        digitar(pg, "preco", "3,525")

        # ---- seletores
        pg.select_option('select[data-k="ipiMantido"]', "1"); pg.wait_for_timeout(80)
        check("IPI mantido aparece na barra", "em vigor" in pg.inner_text("#sheet .calcbar"))
        pg.select_option('select[data-k="ipiMantido"]', "0"); pg.wait_for_timeout(80)
        pg.select_option('select[data-k="ibsCbsCreditavel"]', "0"); pg.wait_for_timeout(80)
        aba(pg, "nacionalizacao")
        check("sem crédito de IBS/CBS vira custo", "Sem crédito" in texto(pg))
        aba(pg, "parametros"); pg.select_option('select[data-k="ibsCbsCreditavel"]', "1"); pg.wait_for_timeout(80)

        # ---- persistência
        digitar(pg, "ptax", "5,77")
        pg.reload(); pg.wait_for_timeout(400); aba(pg, "parametros")
        check("persistência: PTAX salvo", pg.input_value('input[data-k="ptax"]') == "5,77")
        check("persistência: ano salvo", pg.input_value('select[data-k="anoApuracao"]') == "2027")
        digitar(pg, "ptax", "5,23")

        # ---- demonstrativo
        aba(pg, "demonstrativo")
        NUM = 'input[data-k="numero"][data-store="prop"]'
        numero = pg.input_value(NUM)
        check("número no formato 2027-NNN", re.match(r"^2027-\d{3}$", numero) is not None, numero)
        check("número não pode ser editado à mão", pg.get_attribute(NUM, "readonly") is not None)
        pg.fill('input[data-k="cliente"][data-store="prop"]', "Cliente Teste Ltda"); pg.wait_for_timeout(350)
        check("cliente aparece no documento", "Cliente Teste Ltda" in pg.inner_text("#doc"))
        doc = pg.inner_text("#doc")
        check("documento mostra CBS e IBS", "CBS destacada" in doc and "IBS destacado" in doc)
        check("versão cliente sem custo interno", "uso interno" not in doc)
        check("preço unitário rotulado sem CBS/IBS em 2027", "Preço unitário sem CBS/IBS" in doc)
        pg.click('button[data-ver="interna"]'); pg.wait_for_timeout(80)
        check("versão interna mostra resultado", "uso interno" in pg.inner_text("#doc"))
        pg.click('button[data-ver="cliente"]'); pg.wait_for_timeout(80)
        numero = pg.input_value(NUM)
        pg.click('button[data-act="pdfCliente"]'); pg.wait_for_timeout(1800)
        check("PDF do cliente grava o número mostrado", pg.input_value(NUM) == numero, pg.input_value(NUM))
        pg.click('button[data-act="pdfInterna"]'); pg.wait_for_timeout(1800)
        check("versão interna da mesma simulação usa o mesmo número", pg.input_value(NUM) == numero)
        check("histórico com uma emissão", "histórico (1)" in pg.inner_text("#sheet"))
        check("imprimir chamou window.print", pg.evaluate("window.__impressoes || 0") >= 1)
        check("título restaurado após imprimir", pg.title().startswith("EPIC"), pg.title())
        check("proposta registrada no histórico", pg.locator('button[data-act="verHistorico"]').count() == 1)
        pg.click('button[data-act="novaProposta"]'); pg.wait_for_timeout(80)
        novo = pg.input_value(NUM)
        check("nova proposta mostra o seguinte", novo == "2027-%03d" % (int(numero[5:]) + 1), numero + " → " + novo)
        pg.fill('input[data-k="cliente"][data-store="prop"]', "Outro Cliente"); pg.wait_for_timeout(400)
        check("mudar o cliente não pula número", pg.input_value(NUM) == novo, pg.input_value(NUM))
        # segunda aba: as duas veem o mesmo próximo; a que emite primeiro fica com ele
        aba2 = ctx.new_page(); aba2.on("dialog", lambda d: d.accept())
        aba2.add_init_script("window.print = function(){};")
        aba2.goto(url); aba2.wait_for_timeout(400); aba2.click('button[data-tab="demonstrativo"]')
        aba2.fill('input[data-k="cliente"][data-store="prop"]', "Cliente da aba 2"); aba2.wait_for_timeout(400)
        aba2.click('button[data-act="pdfCliente"]'); aba2.wait_for_timeout(1800)
        n_aba2 = aba2.input_value(NUM)
        pg.wait_for_timeout(300)
        check("aba 1 avança sozinha quando a aba 2 emite", pg.input_value(NUM) != n_aba2, n_aba2)
        pg.click('button[data-act="pdfCliente"]'); pg.wait_for_timeout(1800)
        n_aba1 = pg.input_value(NUM)
        check("duas abas nunca repetem", n_aba1 != n_aba2 and int(n_aba1[5:]) == int(n_aba2[5:]) + 1, n_aba2 + " / " + n_aba1)
        aba2.close()
        pg.reload(); pg.wait_for_timeout(400); aba(pg, "demonstrativo")
        check("recarregar a mesma simulação mantém o número", pg.input_value(NUM) == n_aba1, pg.input_value(NUM))
        ano(pg, "2029"); aba(pg, "demonstrativo")
        check("ano 2029 abre sequência 2029-001", pg.input_value(NUM) == "2029-001", pg.input_value(NUM))
        ano(pg, "2027"); aba(pg, "demonstrativo")
        pg.click("#btnCopy"); pg.wait_for_timeout(300)
        copiado = pg.evaluate("navigator.clipboard.readText()")
        check("copiar como texto inclui CBS e regime", "CBS" in copiado and "Regime tribut" in copiado, copiado[:120])
        # aviso de taxa de trading em importação direta
        aba(pg, "parametros"); digitar(pg, "tradingFixo", "800")
        aba(pg, "demonstrativo")
        check("aviso de trading em importação direta", "não entra nesta modalidade" in pg.inner_text("#sheet"))
        pg.click('button[data-act="irContaOrdem"]'); pg.wait_for_timeout(80)
        check("botão leva para conta e ordem", "Taxa de serviço da trading" in pg.inner_text("#doc"))
        aba(pg, "parametros"); digitar(pg, "tradingFixo", "0"); modo(pg, "direta")

        # ---- impressão: só o documento aparece
        aba(pg, "demonstrativo")
        pg.emulate_media(media="print")
        check("impressão esconde o topo", not pg.is_visible("header.top"))
        check("impressão mostra o documento", pg.is_visible("#doc"))
        pg.emulate_media(media="screen")

        # ---- fornecedores
        aba(pg, "fornecedores")
        pg.click('button[data-forn="B"]'); pg.wait_for_timeout(80)
        digitar(pg, "fobUnit", "0,30", store="forn")
        check("fornecedor B mais barato vence", "Fornecedor B" in pg.inner_text(".hero-v"))
        pg.click('button[data-act="fornAplicar"]'); pg.wait_for_timeout(120)
        check("aplicar leva para Parâmetros", pg.input_value('input[data-k="fobUnit"]') == "0,3")
        aba(pg, "fornecedores"); pg.click('button[data-act="fornCopiar"]'); pg.wait_for_timeout(80)
        check("copiar dos parâmetros", pg.input_value('input[data-k="fobUnit"][data-store="forn"]') == "0,3")

        # ---- dados legados no navegador
        legado = nav.new_context()
        pl = legado.new_page()
        pl.goto(url)
        pl.evaluate("""() => {
            localStorage.setItem('epic_params', JSON.stringify({produto:'Legado', despachante:'1.650'}));
            localStorage.setItem('epic_forn', JSON.stringify({B:{nome:'B legado', armazenagem:'5.862'}}));
            localStorage.setItem('epic_prop', JSON.stringify({numero:'003/2026', cliente:'Cliente legado', data:'02/08/2026'}));
            localStorage.setItem('epic_num', JSON.stringify({seq:3, ano:2026, historico:[{numero:'003/2026', cliente:'Cliente legado'}]}));
        }""")
        pl.reload()
        aba(pl, "parametros")
        check("simulação legada abre em 2026", pl.input_value('select[data-k="anoApuracao"]') == "2026")
        check("decimal legado mantém o mesmo valor", pl.input_value('input[data-k="despachante"]') == "1,65")
        pl.locator('input[data-k="despachante"]').focus()
        pl.locator('input[data-k="despachante"]').blur()
        check("foco sem edição preserva o decimal legado", pl.evaluate("S.p.despachante") == "1.65")
        aba(pl, "demonstrativo")
        check("dados comerciais legados aparecem", "Cliente legado" in pl.inner_text("#doc") and "02/08/2026" in pl.inner_text("#doc"))
        pl.click('button[data-act="verHistorico"]')
        check("número legado aparece no histórico", "003/2026" in pl.inner_text("#sheet"))
        ano(pl, "2031")
        pl.reload()
        aba(pl, "parametros")
        check("ano escolhido após migração persiste", pl.input_value('select[data-k="anoApuracao"]') == "2031")

        # Mantém o sequencial bloqueado até que as duas abas peçam emissão.
        legado.add_init_script("window.print = function(){};")
        pl.reload()
        aba(pl, "demonstrativo")
        outra = legado.new_page()
        outra.goto(url)
        aba(outra, "demonstrativo")
        outra.fill('input[data-k="cliente"][data-store="prop"]', "Outro cliente")
        pl.evaluate("""new Promise(ready => {
            navigator.locks.request('epic_num', () => new Promise(release => {
                window.liberarSequencial = release;
                ready();
            }));
        })""")
        pl.click('button[data-act="pdfCliente"]')
        outra.click('button[data-act="pdfCliente"]')
        pl.evaluate("window.liberarSequencial()")
        pl.wait_for_function("""JSON.parse(localStorage.getItem('epic_num')).seqPorAno[2031] === 2""")
        check("emissões simultâneas recebem números consecutivos", pl.evaluate(
            """JSON.parse(localStorage.getItem('epic_num')).historico
                .filter(x => x.numero.startsWith('2031-')).map(x => x.numero).join(',')"""
        ) == "2031-002,2031-001")
        legado.close()

        # ---- persistência exclusivamente local
        aba(pg, "parametros")
        check("backup remoto ausente da interface", pg.locator('[data-store="nuvem"], [data-act^="nuvem"]').count() == 0)
        check("nenhuma solicitação para fora da origem local", not externos, str(externos[:5]))

        # ---- restaurar padrões
        pg.click("#btnReset"); pg.wait_for_timeout(120)
        check("restaurar padrões volta FOB", pg.input_value('input[data-k="fobUnit"]') == "0,4")
        check("restaurar padrões volta ano 2027", pg.input_value('select[data-k="anoApuracao"]') == "2027")

        # ---- celular
        mob = nav.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        pm = mob.new_page(); pm.on("pageerror", lambda e: erros.append("mobile: " + str(e)))
        pm.goto(url); pm.wait_for_timeout(400)
        for a in ("2026", "2027", "2033"):
            ano(pm, a)
            for m in ("direta", "co"):
                modo(pm, m)
                for t in ABAS:
                    aba(pm, t)
                    larg = pm.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                    check(f"celular/{a}/{m}/{t} sem rolagem lateral da página", larg <= 1, f"{larg}px")
        mob.close()

        check("nenhum erro de JavaScript no total", not erros, "; ".join(erros[:5]))
        nav.close()
    srv.shutdown()
    print(f"Verificações aprovadas: {ok}")
    if falhas:
        print(f"FALHAS ({len(falhas)}):")
        for f in falhas[:60]: print("  ✗ " + f)
        sys.exit(1)
    print("Todas as verificações passaram.")

if __name__ == "__main__":
    main()
