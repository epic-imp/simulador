"use strict";

/* Sem isto, um erro de execucao deixaria a pagina em branco sem explicacao. */
window.onerror = function(msg, arquivo, linha){
  var alvo = document.getElementById("sheet");
  if (!alvo) return false;
  alvo.innerHTML = '<div style="max-width:640px;margin:40px auto;padding:20px;'
    + 'border-left:3px solid #a4262c;background:#fdf4f4;font-family:system-ui,sans-serif">'
    + '<strong style="display:block;margin-bottom:6px">O simulador falhou ao carregar</strong>'
    + '<p style="margin:0 0 8px;color:#5a6a7a">' + String(msg) + '</p>'
    + '<p style="margin:0;color:#5a6a7a;font-size:12px">' + String(arquivo) + ' linha ' + linha + '</p></div>';
  return false;
};

function resolveAsset(u){ if (u.indexOf("data:") === 0) return u;
  try { return new URL(u, document.baseURI).href; } catch(e){ return u; } }
var VERSAO = "2026.12.02-num";   // carimbo de versao, visivel no rodape e na aba Fontes
var LOGO_DARK = resolveAsset("img/logo-epic.png");
var LOGO_LIGHT = resolveAsset("img/logo-epic-branca.png");

/* ============================ ESTADO ============================ */
var DEFAULTS = {
  produto:"TECIDO COLCHAO", ncm:"5407.61.00", unidade:"m\u00b2", ptax:"5,23",
  origem:"Peru", preferencia:"0",
  nVolumes:"1", qtdPorVolume:"186970", pesoPorVolume:"27", fobUnit:"0,40",
  freteIntl:"9000", seguroPct:"0,60", freteNacional:"0", freteVenda:"0", freteCliente:"0",
  ii:"26", ipiImp:"0", pisImp:"2,10", cofinsImp:"9,65", adicCofins:"0,60",
  afrmm:"8", siscomex:"154,23", antidumping:"0", icmsImp:"0,80", icmsImpCreditavel:"0",
  despachante:"1650", armazenagem:"5862", outras:"0",
  preco:"3,525", icmsVenda:"4", pisVenda:"1,65", cofinsVenda:"7,60", ipiSaida:"0",
  comissao:"0", irpjCsll:"34", despDedutiveis:"0", margemAlvo:"30", tema69:"1",
  ufAdquirente:"BA", tradingPct:"0", tradingFixo:"0", icmsImpCO:"0",
  icmsImpCOCreditavel:"1", icmsVendaCO:"4", creditarServico:"0", despesasInclusas:"0",
  tradingPagaCliente:"0",
  /* reforma tributaria do consumo (EC 132/2023, LC 214/2025) */
  anoApuracao:"2027", cbs:"11,2", ibsUF:"0,05", ibsMun:"0,05", isImp:"0",
  ibsCbsCreditavel:"1", ipiMantido:"0"
};
var PROP_DEF = {
  cliente:"", cnpj:"", numero:"", data:"",
  validade:"15 dias", porto:"Suape", prazo:"60 dias ap\u00f3s confirma\u00e7\u00e3o do pedido",
  pagamento:"30% na confirma\u00e7\u00e3o, 70% contra documentos de embarque", obs:"",
  emitente:"EPIC Importa\u00e7\u00e3o e Exporta\u00e7\u00e3o Ltda", emitenteCnpj:"", contato:""
};
/* Variaveis que pertencem a cada fornecedor. Tudo o que muda conforme a origem
   da mercadoria. Os parametros de venda ficam de fora porque o produto e o preco
   ao cliente sao os mesmos nos tres cenarios. */
var FORN_KEYS = ["nome","origem","preferencia","ptax","nVolumes","qtdPorVolume","pesoPorVolume",
  "fobUnit","freteIntl","seguroPct","freteNacional","ii","ipiImp","pisImp","cofinsImp",
  "adicCofins","afrmm","siscomex","antidumping","isImp","icmsImp","icmsImpCreditavel",
  "despachante","armazenagem","outras"];

function fornPadrao(nome){
  var o = { nome: nome };
  for (var i = 0; i < FORN_KEYS.length; i++){
    var k = FORN_KEYS[i];
    if (k !== "nome") o[k] = DEFAULTS[k];
  }
  return normalizar(o);
}
function loadForn(){
  var saved = load("epic_forn", {});
  ["A","B","C"].forEach(function(id){
    var fornecedor = saved[id];
    saved[id] = normalizar({
      ...fornPadrao("Fornecedor " + id),
      ...(fornecedor && typeof fornecedor === "object" && !Array.isArray(fornecedor) ? fornecedor : {})
    });
  });
  return saved;
}

/* Junta os parametros de venda com as variaveis de um fornecedor. */
function paramsForn(id){
  var out = Object.assign({}, S.p);
  var f = S.forn[id];
  for (var i = 0; i < FORN_KEYS.length; i++){
    var k = FORN_KEYS[i];
    if (k !== "nome" && f[k] !== undefined) out[k] = f[k];
  }
  return out;
}

function load(k, def){
  try{
    var o = JSON.parse(localStorage.getItem(k));
    if (o && typeof o === "object" && !Array.isArray(o)) return {...def, ...o};
  }catch(e){}
  return def === null ? null : {...def};
}

function loadParams(){
  var saved = load("epic_params", null);
  if (saved && !Object.prototype.hasOwnProperty.call(saved, "anoApuracao")) {
    saved.anoApuracao = "2026"; // preserva o regime usado nas simulações anteriores
  }
  return normalizar({...DEFAULTS, ...saved});
}
function save(){
  if (S.semSalvar) return;
  try{ localStorage.setItem("epic_params", JSON.stringify(S.p));
       localStorage.setItem("epic_prop", JSON.stringify({...S.prop, modalidadeSimulacao:S.modo}));
       localStorage.setItem("epic_forn", JSON.stringify(S.forn)); }catch(e){}
}

/* ==================================================================
   NUMERAÇÃO DAS PROPOSTAS — formato AAAA-NNN (ex.: 2027-001)
   AAAA é o ano de apuração da simulação (aba Parâmetros) e NNN o
   sequencial daquele ano. Regras:
   - o número só é gasto ao gerar o PDF; até lá a tela mostra o próximo
     livre, então a sequência fica em ordem e sem buracos;
   - antes de emitir, confere o contador, o histórico e o que outra aba
     do navegador gravou: um número nunca é usado duas vezes;
   - reimprimir a mesma simulação (versão do cliente e interna) mantém o
     número; qualquer mudança de parâmetro, cliente ou data gera o próximo.
   ================================================================== */
var RE_NUM = /^(\d{4})-(\d{3,})$/;

function hojeBR(){ return new Date().toLocaleDateString("pt-BR"); }
function pad3(n){ n = String(n); while (n.length < 3) n = "0" + n; return n; }

function carregarNum(){
  var d = load("epic_num", {});
  var seq = d.seqPorAno && typeof d.seqPorAno === "object" ? d.seqPorAno : {};
  d.seqPorAno = {};
  for (var k in seq) {
    if (/^\d{4}$/.test(k) && Number.isSafeInteger(seq[k]) && seq[k] >= 0) d.seqPorAno[k] = seq[k];
  }
  // O contador AAAA-NNN é independente de seq/ano, que ficam no registro legado.
  d.historico = Array.isArray(d.historico) ? d.historico.filter(function(x){
    return x && typeof x === "object" && !Array.isArray(x);
  }) : [];
  return d;
}
function salvarNum(){ try{ localStorage.setItem("epic_num", JSON.stringify(S.num)); }catch(e){} }

/* Junta o que veio de fora (outra aba) sem nunca diminuir o contador. */
function mesclarNum(outro){
  if (!outro) return;
  var seq = outro.seqPorAno || {};
  for (var k in seq) if (typeof seq[k] === "number") S.num.seqPorAno[k] = Math.max(S.num.seqPorAno[k] || 0, seq[k]);
  var visto = Object.create(null);
  S.num.historico.forEach(function(x){ visto[x.numero] = 1; });
  (outro.historico || []).forEach(function(x){ if (x && x.numero && !visto[x.numero]){ S.num.historico.push(x); visto[x.numero] = 1; } });
  S.num.historico.sort(function(a, b){ return String(b.emitidoEm || "").localeCompare(String(a.emitidoEm || "")); });
}
function sincronizarNum(){ mesclarNum(carregarNum()); }

function anoNumeracao(){ return regime(S.p).ano; }
function formatarNumero(ano, n){ return ano + "-" + pad3(n); }
function jaEmitida(numero){
  for (var i = 0; i < S.num.historico.length; i++)
    if (S.num.historico[i].numero === numero) return true;
  return false;
}
function registroDe(numero){
  for (var i = 0; i < S.num.historico.length; i++)
    if (S.num.historico[i].numero === numero) return S.num.historico[i];
  return null;
}
function maiorEmitido(ano){
  var m = S.num.seqPorAno[ano] || 0;
  S.num.historico.forEach(function(x){
    var r = RE_NUM.exec(String(x.numero));
    if (r && Number(r[1]) === ano) m = Math.max(m, Number(r[2]));
  });
  return m;
}
function proximoLivre(ano){
  ano = ano || anoNumeracao();
  var n = maiorEmitido(ano) + 1;
  while (jaEmitida(formatarNumero(ano, n))) n++;
  return formatarNumero(ano, n);
}
function emitidasNoAno(ano){
  var n = 0, pre = ano + "-";
  S.num.historico.forEach(function(x){ if (String(x.numero).indexOf(pre) === 0) n++; });
  return n;
}
function assinatura(txt){
  var h = 5381;
  for (var i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return txt.length + "-" + h.toString(36);
}
/* Identidade da simulação: muda se qualquer parâmetro, dado comercial ou a modalidade mudar. */
function assinaturaSimulacao(){
  var prop = {...S.prop};
  delete prop.numero;
  delete prop.numeroLegado;
  return assinatura(JSON.stringify({ p:S.p, prop:prop, modo:S.modo }));
}
/* O número na tela: o emitido, se for a mesma simulação, ou o próximo livre. */
function atualizarNumero(){
  var reg = registroDe(S.prop.numero);
  // registro antigo, sem assinatura, nunca e reaproveitado
  if (reg && reg.assinatura && reg.assinatura === assinaturaSimulacao()) return;
  S.prop.numero = proximoLivre();
}
/* Grava a proposta no histórico. Chamado ao gerar o PDF. */
function registrarProposta(c){
  sincronizarNum();                      // outra aba pode ter emitido enquanto esta estava aberta
  var ass = assinaturaSimulacao();
  var reg = registroDe(S.prop.numero);
  if (reg && reg.assinatura && reg.assinatura === ass) return false;   // reimpressão: mesmo número
  var ano = anoNumeracao();
  var numero = proximoLivre(ano);
  S.prop.numero = numero;
  S.num.seqPorAno[ano] = Number(RE_NUM.exec(numero)[2]);
  S.num.historico.unshift({
    numero: numero,
    cliente: S.prop.cliente || "(sem cliente)",
    data: S.prop.data || hojeBR(),
    emitidoEm: new Date().toISOString(),
    produto: S.p.produto || "",
    quantidade: c ? qty(c.qtd) + " " + u() : "",
    valor: c ? money(c.totalCliente) : "",
    modalidade: S.modo === "co" ? "Conta e ordem" : "Direta",
    assinatura: ass
  });
  salvarNum();
  return true;
}
function contarDoCliente(nome){
  var alvo = String(nome || "").trim().toLowerCase(), n = 0;
  S.num.historico.forEach(function(x){
    if (String(x.cliente || "").trim().toLowerCase() === alvo && alvo) n++;
  });
  return n;
}

/* ============================ NUMEROS ============================ */
/* Casas decimais de cada campo numerico. Campos com 0 nunca tem parte
   fracionaria, entao ponto e virgula neles sao sempre separador de milhar. */
var NUMF = { ptax:4, preferencia:0, nVolumes:0, qtdPorVolume:0, pesoPorVolume:3, fobUnit:4,
  freteIntl:2, seguroPct:2, freteNacional:2, freteVenda:4, freteCliente:2, ii:2, ipiImp:2, pisImp:2,
  cofinsImp:2, adicCofins:2, afrmm:2, siscomex:2, antidumping:4, icmsImp:2, despachante:2,
  armazenagem:2, outras:2, preco:4, icmsVenda:2, pisVenda:2, cofinsVenda:2, ipiSaida:2,
  comissao:2, irpjCsll:2, despDedutiveis:2, margemAlvo:2, tradingPct:2, tradingFixo:2,
  icmsImpCO:2, icmsVendaCO:2, anoApuracao:0, cbs:4, ibsUF:4, ibsMun:4, isImp:2 };

/* Carregar somente depois de definir a precisão numérica. */
var S = { p:loadParams(), prop:load("epic_prop", PROP_DEF), forn:loadForn(), fornAtivo:"A",
          num:carregarNum(), tab:"resumo", modo:"direta", versaoCliente:true };
if (S.prop.modalidadeSimulacao === "co") S.modo = "co";
delete S.prop.modalidadeSimulacao;

/* Interpreta o texto digitado sabendo quantas casas decimais o campo aceita. */
function parseField(txt, dec){
  var s = String(txt === null || txt === undefined ? "" : txt).replace(/[^0-9.,\-]/g, "");
  if (!s) return 0;
  var neg = s.indexOf("-") === 0;
  s = s.replace(/-/g, "");
  if (dec === 0){
    s = s.replace(/[.,]/g, "");                 // inteiro: separador so pode ser milhar
  } else {
    var dp = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
    if (dp >= 0){
      var sep = s.charAt(dp);
      var vezes = s.split(sep).length - 1;      // repetido = milhar
      var ini = s.slice(0, dp).replace(/[.,]/g, "");
      var fim = s.slice(dp + 1).replace(/[.,]/g, "");
      // "1.650" num campo de ate 2 casas: no Brasil o ponto com 3 digitos e milhar.
      // "0.125" e "0,125" continuam decimais (parte inteira zero ou virgula).
      var milharPonto = sep === "." && vezes === 1 && dec < 3 && fim.length === 3
                        && ini !== "" && Number(ini) !== 0;
      s = (vezes > 1 || milharPonto) ? (ini + fim) : (ini + "." + fim);
    }
  }
  var x = parseFloat(s);
  if (!isFinite(x)) return 0;
  return neg ? -x : x;
}

/* Formato de exibicao, com separador de milhar. Se o resultado sair com ponto de
   milhar e nenhuma virgula, forca as casas decimais: sem isso "1650" viraria
   "1.650" e a releitura seguinte devolveria 1,65. */
function numeroArmazenado(v, dec){
  // Um ponto decimal no estado canônico continua decimal, inclusive nos dados antigos.
  if (dec > 0 && /^-?\d+(?:\.\d+)?$/.test(String(v))) return num(v);
  return parseField(v, dec);
}

function fmtNum(v, dec){
  var x = numeroArmazenado(v, dec);
  var s = x.toLocaleString("pt-BR", {minimumFractionDigits:0, maximumFractionDigits:dec});
  if (dec > 0 && s.indexOf(".") >= 0 && s.indexOf(",") < 0){
    s = x.toLocaleString("pt-BR", {minimumFractionDigits:2, maximumFractionDigits:dec});
  }
  return s;
}

/* Converte todo campo numerico para a forma canonica: ponto decimal, sem milhar.
   E o que fica guardado no estado, para o num() nunca ficar ambiguo. */
function normalizar(obj){
  for (var k in NUMF){
    if (obj[k] !== undefined) obj[k] = String(numeroArmazenado(obj[k], NUMF[k]));
  }
  return obj;
}

function num(v){
  if (typeof v === "number") return isFinite(v)?v:0;
  if (v === null || v === undefined) return 0;
  var s = String(v).trim().replace(/[^0-9.,\-]/g, "");
  if (!s) return 0;
  var neg = s.charAt(0) === "-"; s = s.replace(/-/g,"");
  var hasC = s.indexOf(",") >= 0, hasD = s.indexOf(".") >= 0;
  if (hasC && hasD){ s = s.replace(/\./g,""); s = s.replace(/,/g,"."); }
  else if (hasC){ var pc = s.split(","); s = pc.length>2 ? pc.join("") : pc.join("."); }
  else if (hasD){ var pd = s.split("."); s = pd.length>2 ? pd.join("") : pd.join("."); }
  var x = parseFloat(s);
  if (!isFinite(x)) return 0;
  return neg ? -x : x;
}
function pc(v){ return num(v)/100; }
function brl(v,d){ d = (d===undefined)?2:d; v = isFinite(v)?v:0;
  return v.toLocaleString("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d}); }
function money(v,d){ return "R$ " + brl(v,d); }
function perc(v,d){ d=(d===undefined)?2:d; return brl((isFinite(v)?v:0)*100,d) + "%"; }
function qty(v){ return brl(v,0); }
function esc(s){ return String(s===undefined||s===null?"":s)
  .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

/* ============================ CALCULO ============================ */
/* Regime tributario conforme o ano em que a carga e desembaracada e vendida.
   2026 e ano-teste: CBS 0,9% e IBS 0,1% compensados com PIS/COFINS, entao o
   custo segue a regra antiga. De 2027 em diante PIS/COFINS deixam de existir,
   o IPI vai a zero (salvo produto com IPI mantido) e o ICMS cai aos poucos. */
var FATOR_ICMS = { 2026:1, 2027:1, 2028:1, 2029:0.9, 2030:0.8, 2031:0.7, 2032:0.6, 2033:0 };
function regime(p){
  var ano = Math.round(num(p.anoApuracao)) || 2026;
  if (ano < 2026) ano = 2026;
  if (ano > 2033) ano = 2033;
  var novo = ano >= 2027;
  return { ano:ano, novo:novo, fatorIcms: FATOR_ICMS[ano],
           ipi: !novo || num(p.ipiMantido) === 1,
           aliqCbs: novo ? pc(p.cbs) : 0,
           aliqIbs: novo ? pc(p.ibsUF) + pc(p.ibsMun) : 0,
           aliqIs: novo ? pc(p.isImp) : 0,
           cred: num(p.ibsCbsCreditavel) === 1 };
}

function compute(p, modo){
  var R = regime(p);
  var ptax = num(p.ptax), nVol = num(p.nVolumes);
  var qtd = num(p.qtdPorVolume) * nVol;
  var peso = num(p.pesoPorVolume) * nVol;
  var fobUSD = qtd * num(p.fobUnit);

  var fobBRL = fobUSD * ptax;
  var freteBRL = num(p.freteIntl) * nVol * ptax;
  var seguroBRL = fobUSD * pc(p.seguroPct) * ptax;
  var va = fobBRL + freteBRL + seguroBRL;

  var prefer = Math.max(0, Math.min(100, num(p.preferencia)))/100;
  var iiAliq = pc(p.ii) * (1 - prefer);
  var ii = va * iiAliq;
  // Imposto Seletivo: base simplificada VA + II. Nao gera credito.
  var isImp = (va + ii) * R.aliqIs;
  var ipiImp = R.ipi ? (va + ii) * pc(p.ipiImp) : 0;
  var pisImp = R.novo ? 0 : va * pc(p.pisImp);
  var cofinsImp = R.novo ? 0 : va * pc(p.cofinsImp);
  var adicCofins = R.novo ? 0 : va * pc(p.adicCofins);
  var afrmm = freteBRL * pc(p.afrmm);
  var siscomex = num(p.siscomex);
  var antidumping = num(p.antidumping) * peso * ptax;
  var subFed = ii + isImp + ipiImp + pisImp + cofinsImp + adicCofins + afrmm + siscomex + antidumping;

  // IBS e CBS na importacao (LC 214/2025): valor aduaneiro + II + IS + taxas,
  // AFRMM e direitos. Ficam fora IPI, ICMS, ISS, o proprio IBS e a CBS.
  var baseIbsCbsImp = R.novo ? va + ii + isImp + afrmm + siscomex + antidumping : 0;
  var cbsImp = baseIbsCbsImp * R.aliqCbs;
  var ibsImp = baseIbsCbsImp * R.aliqIbs;
  var ibsCbsImp = cbsImp + ibsImp;
  var credIbsCbsImp = R.cred ? ibsCbsImp : 0;

  // IBS e CBS nao entram na base do ICMS (cobrados por fora)
  var baseIcms = va + subFed;
  function grossUp(r){ return (r >= 1 || r <= 0) ? 0 : baseIcms * r / (1 - r); }

  var freteNacTotal = num(p.freteNacional) * nVol;
  // frete do porto ate o cliente, pago por ele direto à transportadora:
  // fica fora da base de impostos, do custo e do resultado. Entra só como
  // informação de custo unitário para o cliente.
  var freteClienteTotal = num(p.freteCliente) * nVol;
  var freteClienteUnit = qtd ? freteClienteTotal / qtd : 0;
  var armazTotal = num(p.armazenagem) * nVol;

  var aliqIcmsImpD = pc(p.icmsImp) * R.fatorIcms;
  var icmsImpD = grossUp(aliqIcmsImpD);
  var despLocaisD = num(p.despachante) + armazTotal + num(p.outras) + freteNacTotal;
  var desembolsadoD = va + subFed + icmsImpD + ibsCbsImp + despLocaisD;
  var credIcmsD = icmsImpD * num(p.icmsImpCreditavel);
  var custoLiqD = desembolsadoD - ipiImp - pisImp - cofinsImp - credIcmsD - credIbsCbsImp;

  var inclusas = num(p.despesasInclusas) === 1;
  var servicoTrading = va * pc(p.tradingPct) + num(p.tradingFixo) * nVol;   // taxa fixa por conteiner
  // quando o cliente paga a trading direto, a taxa sai do custo, da base de
  // impostos e do resultado, exatamente como o frete pago por ele
  var tradingCli = num(p.tradingPagaCliente) === 1;
  var servicoEmpresa = tradingCli ? 0 : servicoTrading;
  var despachanteCO = inclusas ? 0 : num(p.despachante);
  var armazCO = inclusas ? 0 : armazTotal;
  var outrasCO = inclusas ? 0 : num(p.outras);
  var despLocaisCO = servicoEmpresa + despachanteCO + armazCO + outrasCO + freteNacTotal;
  var aliqIcmsImpCO = pc(p.icmsImpCO) * R.fatorIcms;
  var icmsImpCO = grossUp(aliqIcmsImpCO);
  var credIcmsCO = icmsImpCO * num(p.icmsImpCOCreditavel);
  // servico da trading: ate 2026, credito de PIS/COFINS discutivel (campo);
  // a partir de 2027 a trading destaca IBS/CBS por fora e o adquirente credita.
  var ibsCbsServico = R.novo ? servicoEmpresa * (R.aliqCbs + R.aliqIbs) : 0;
  var credServico = R.novo ? (R.cred ? ibsCbsServico : 0)
                           : servicoEmpresa * (pc(p.pisVenda) + pc(p.cofinsVenda)) * num(p.creditarServico);
  var desembolsadoCO = va + subFed + icmsImpCO + ibsCbsImp + ibsCbsServico + despLocaisCO;
  var custoLiqCO = desembolsadoCO - ipiImp - pisImp - cofinsImp - credIcmsCO - credIbsCbsImp - credServico;

  var preco = num(p.preco);
  var receita = preco * qtd;
  var ipiNF = R.ipi ? receita * pc(p.ipiSaida) : 0;
  var comissao = receita * pc(p.comissao);
  var freteVendaTotal = num(p.freteVenda) * qtd;
  var dedut = num(p.despDedutiveis);
  var tema69 = num(p.tema69) === 1;
  var pisV = R.novo ? 0 : pc(p.pisVenda), cofinsV = R.novo ? 0 : pc(p.cofinsVenda);

  function venda(aliqIcms, custoLiq, credIcms, credIbsCbs){
    var icms = receita * aliqIcms;
    var basePC = tema69 ? (receita - icms) : receita;
    var pis = basePC * pisV;
    var cofins = basePC * cofinsV;
    var impostos = icms + pis + cofins;
    // IBS e CBS: por fora do preco, base sem o ICMS. Nao reduzem o resultado:
    // o cliente paga, a empresa abate o credito e recolhe a diferenca.
    var baseIbsCbs = R.novo ? receita - icms : 0;
    var cbsVenda = baseIbsCbs * R.aliqCbs;
    var ibsVenda = baseIbsCbs * R.aliqIbs;
    var debIbsCbs = cbsVenda + ibsVenda;
    var totalCli = receita + ipiNF + debIbsCbs;
    var lair = receita - impostos - custoLiq - comissao - freteVendaTotal;
    var base = Math.max(0, lair - dedut);
    var ir = base * pc(p.irpjCsll);
    var liquido = lair - dedut - ir;
    var fatorPC = (tema69 ? (1 - aliqIcms) : 1) * (pisV + cofinsV);
    var denom = 1 - aliqIcms - fatorPC - pc(p.comissao);
    var be = (qtd === 0 || denom <= 0) ? 0 : (custoLiq + freteVendaTotal) / (qtd * denom);
    var beFix = (qtd === 0 || denom <= 0) ? 0 : (custoLiq + freteVendaTotal + dedut) / (qtd * denom);
    var dAlvo = denom - pc(p.margemAlvo);
    var sug = (qtd === 0 || dAlvo <= 0) ? 0 : (custoLiq + freteVendaTotal) / (qtd * dAlvo);
    var porFora = (R.ipi ? pc(p.ipiSaida) : 0) + (1 - aliqIcms) * (R.aliqCbs + R.aliqIbs);
    return { icms:icms, pis:pis, cofins:cofins, impostos:impostos, basePC:basePC,
      aliqIcmsVenda:aliqIcms, baseIbsCbs:baseIbsCbs, cbsVenda:cbsVenda, ibsVenda:ibsVenda,
      debIbsCbs:debIbsCbs, credIbsCbs:credIbsCbs, totalCliente:totalCli,
      ibsCbsRecolher: Math.max(0, debIbsCbs - credIbsCbs),
      ibsCbsSaldoCredor: Math.max(0, credIbsCbs - debIbsCbs),
      lair:lair, base:base, ir:ir, liquido:liquido, be:be, beFixos:beFix,
      sugerido:sug, sugeridoComIpi:sug*(1+porFora), fatorPorFora:porFora, denom:denom,
      margemOp: receita? lair/receita : 0, margemLiq: receita? liquido/receita : 0,
      lucroUnit: qtd? liquido/qtd : 0, lucroVolume: nVol? liquido/nVol : 0,
      markup: custoLiq? receita/custoLiq : 0,
      custoUnitVenda: (qtd? custoLiq/qtd : 0) + (qtd? impostos/qtd : 0) + (qtd? comissao/qtd : 0) + num(p.freteVenda),
      credIcms: credIcms, saldoCredorIcms: Math.max(0, credIcms - icms) };
  }

  var D = venda(pc(p.icmsVenda) * R.fatorIcms, custoLiqD, credIcmsD, credIbsCbsImp);
  var CO = venda(pc(p.icmsVendaCO) * R.fatorIcms, custoLiqCO, credIcmsCO, credIbsCbsImp + (R.novo ? credServico : 0));
  var atual = (modo === "co") ? CO : D;

  function precoPara(margem, aliqIcms, custoLiq){
    var fatorPC = (tema69 ? (1 - aliqIcms) : 1) * (pisV + cofinsV);
    var d = 1 - aliqIcms - fatorPC - pc(p.comissao) - margem;
    return (qtd === 0 || d <= 0) ? 0 : (custoLiq + freteVendaTotal) / (qtd * d);
  }

  return { regime:R, qtd:qtd, peso:peso, fobUSD:fobUSD, nVol:nVol, ptax:ptax,
    va:va, fobBRL:fobBRL, freteBRL:freteBRL, seguroBRL:seguroBRL,
    ii:ii, iiAliq:iiAliq, prefer:prefer, isImp:isImp, ipiImp:ipiImp, pisImp:pisImp, cofinsImp:cofinsImp,
    adicCofins:adicCofins, afrmm:afrmm, siscomex:siscomex, antidumping:antidumping, subFed:subFed,
    baseIbsCbsImp:baseIbsCbsImp, cbsImp:cbsImp, ibsImp:ibsImp, ibsCbsImp:ibsCbsImp, credIbsCbsImp:credIbsCbsImp,
    baseIcms:baseIcms, freteNacTotal:freteNacTotal, armazTotal:armazTotal,
    freteClienteTotal:freteClienteTotal, freteClienteUnit:freteClienteUnit,
    receita:receita, ipiNF:ipiNF, totalCliente:atual.totalCliente,
    cbsVenda:atual.cbsVenda, ibsVenda:atual.ibsVenda, comissao:comissao,
    freteVendaTotal:freteVendaTotal, preco:preco, tema69:tema69,
    ipiSaldoCredor: Math.max(0, ipiImp - ipiNF), ipiLiquido: ipiNF - ipiImp,
    direta: Object.assign({ icmsImp:icmsImpD, aliqIcmsImp:aliqIcmsImpD, despLocais:despLocaisD, desembolsado:desembolsadoD,
      credIcms:credIcmsD, custoLiq:custoLiqD, credServico:0, ibsCbsServico:0,
      custoDesembUnit: qtd? desembolsadoD/qtd : 0, custoLiqUnit: qtd? custoLiqD/qtd : 0,
      custoLiqTon: peso? custoLiqD/peso : 0, custoLiqVolume: nVol? custoLiqD/nVol : 0,
      despachante:num(p.despachante), armazenagem:armazTotal, outras:num(p.outras),
      servicoTrading:0 }, D),
    tradingCli:tradingCli, servicoTradingTotal:servicoTrading,
    co: Object.assign({ icmsImp:icmsImpCO, aliqIcmsImp:aliqIcmsImpCO, servicoTrading:servicoEmpresa, servicoTotal:servicoTrading, despachante:despachanteCO,
      armazenagem:armazCO, outras:outrasCO, despLocais:despLocaisCO, desembolsado:desembolsadoCO,
      credIcms:credIcmsCO, credServico:credServico, ibsCbsServico:ibsCbsServico, custoLiq:custoLiqCO,
      custoDesembUnit: qtd? desembolsadoCO/qtd : 0, custoLiqUnit: qtd? custoLiqCO/qtd : 0,
      custoLiqTon: peso? custoLiqCO/peso : 0, custoLiqVolume: nVol? custoLiqCO/nVol : 0 }, CO),
    precoPara: precoPara };
}

/* ============================ HELPERS DE HTML ============================ */
function sec(letter, title, note){
  return '<div class="sec"><h3>' + (letter? '<b>'+letter+'</b>':'') + esc(title) + '</h3>'
    + (note? '<p>'+esc(note)+'</p>' : '') + '</div>';
}
function row(l, v, o){
  o = o || {};
  return '<div class="r' + (o.strong?' strong':'') + (o.sub?' sub':'') + '">'
    + '<span class="r-l">' + esc(l) + '</span>'
    + '<span class="r-v' + (o.tone? ' t-'+o.tone : '') + '">' + v + '</span>'
    + (o.note? '<span class="r-n">'+esc(o.note)+'</span>' : '') + '</div>';
}
function fld(key, label, o){
  o = o || {};
  var v = esc(S.p[key] !== undefined ? S.p[key] : S.prop[key]);
  var cls = 'fld' + (o.wide?' wide':'');
  var input;
  if (o.options){
    input = '<select data-k="' + key + '" data-store="' + (o.store||'p') + '">'
      + o.options.map(function(op){
          return '<option value="'+esc(op[0])+'"'+(String(S.p[key])===String(op[0])?' selected':'')+'>'+esc(op[1])+'</option>';
        }).join('') + '</select>';
  } else {
    input = '<span class="in"><input data-k="' + key + '" data-store="' + (o.store||'p') + '"'
      + (o.numeric? ' data-num="'+(o.dec===undefined?2:o.dec)+'" inputmode="decimal"':'')
      + ' value="' + v + '" spellcheck="false"></span>';
  }
  return '<div class="'+cls+'"><label>'+esc(label)+'</label>'+input
    + (o.suffix && !o.options ? '' : '')
    + (o.hint? '<span class="hint">'+esc(o.hint)+'</span>' : '') + '</div>';
}
function fldSuf(key, label, suffix, o){
  o = o || {}; o.numeric = true;
  var dec = (o.dec === undefined) ? (NUMF[key] === undefined ? 2 : NUMF[key]) : o.dec;
  var v = esc(fmtNum(S.p[key], dec));
  return '<div class="fld'+(o.wide?' wide':'')+'"><label>'+esc(label)+'</label>'
    + '<span class="in"><input data-k="'+key+'" data-store="p" data-num="'+dec+'" inputmode="decimal" value="'+v+'" spellcheck="false">'
    + (suffix? '<em>'+esc(suffix)+'</em>' : '') + '</span>'
    + (o.hint? '<span class="hint">'+esc(o.hint)+'</span>' : '') + '</div>';
}
function head(title, sub){
  return '<div class="sheet-head"><img src="'+LOGO_DARK+'" alt="EPIC"><div>'
    + '<strong>'+esc(title)+'</strong><span>'+esc(sub)+'</span></div></div>';
}

/* ============================ ABAS ============================ */
var TABS = [["resumo","Resumo"],["parametros","Par\u00e2metros"],["nacionalizacao","Nacionaliza\u00e7\u00e3o"],
  ["venda","Venda"],["contaordem","Conta e ordem"],["precoalvo","Pre\u00e7o-alvo"],
  ["fornecedores","Fornecedores"],["demonstrativo","Demonstrativo"],["fontes","Fontes"]];

function ctx(c){
  var p = S.p;
  return (p.produto||"Produto") + " \u00b7 NCM " + (p.ncm||"\u2014") + " \u00b7 " + qty(c.qtd) + " " + u()
    + " \u00b7 " + qty(c.nVol) + (num(p.nVolumes)===1?" cont\u00eainer":" cont\u00eaineres")
    + " \u00b7 " + (S.modo==="direta"?"Importa\u00e7\u00e3o direta":"Conta e ordem")
    + " \u00b7 Regime " + c.regime.ano + (c.regime.novo && c.regime.ano <= 2028 ? "\u201328" : "");
}
function u(){ return S.p.unidade || "un"; }
function M(c){ return S.modo === "direta" ? c.direta : c.co; }

/* ---- reforma tributaria: textos e somas reaproveitados pelas telas ---- */
function nomeRegime(R){
  if (!R.novo) return "2026 \u2014 ano-teste, regra antiga";
  if (R.ano <= 2028) return "2027\u20132028 \u2014 CBS plena, IBS 0,1%";
  if (R.ano < 2033) return R.ano + " \u2014 ICMS a " + brl(R.fatorIcms*100,0) + "%";
  return "2033 \u2014 s\u00f3 IBS e CBS";
}
function credTotal(c, m){
  return c.ipiImp + c.pisImp + c.cofinsImp + m.credIcms + c.credIbsCbsImp + (m.credServico || 0);
}
/* "com IPI", "com CBS/IBS" ou os dois, conforme o que vai por fora do preco */
/* "sem IPI" ou "sem CBS/IBS": o que o preco de venda informado nao inclui */
function rotSem(c){
  var R = c.regime;
  if (!R.novo) return "sem IPI";
  return R.ipi ? "sem IPI, CBS e IBS" : "sem CBS/IBS";
}
function rotPorFora(c){
  var R = c.regime, itens = [];
  if (c.ipiNF > 0) itens.push("IPI");
  if (R.novo && (R.aliqCbs + R.aliqIbs) > 0) itens.push("CBS/IBS");
  return itens.length ? "com " + itens.join(" e ") : "sem tributos por fora";
}

function viewResumo(c){
  var d = c.direta, o = c.co, un = u();
  var linhas = [
    ["Custo l\u00edquido total da mercadoria", money(d.custoLiq), money(o.custoLiq), o.custoLiq-d.custoLiq, true, false],
    ["Custo l\u00edquido por "+un, money(d.custoLiqUnit,4), money(o.custoLiqUnit,4), o.custoLiqUnit-d.custoLiqUnit, true, false],
    ["Receita bruta (" + rotSem(c) + ")", money(c.receita), money(c.receita), 0, false, false],
    ["Valor total a pagar pelo cliente", money(d.totalCliente), money(o.totalCliente), o.totalCliente-d.totalCliente, false, false],
    ["LAIR \u2014 lucro antes do IR", money(d.lair), money(o.lair), o.lair-d.lair, false, false],
    ["Lucro l\u00edquido da opera\u00e7\u00e3o", money(d.liquido), money(o.liquido), o.liquido-d.liquido, false, false],
    ["Margem l\u00edquida sobre a receita", perc(d.margemLiq), perc(o.margemLiq), o.margemLiq-d.margemLiq, false, true],
    ["Ponto de equil\u00edbrio (R$/"+un+")", money(d.be,4), money(o.be,4), o.be-d.be, true, false],
    ["Saldo credor de ICMS acumulado", money(d.saldoCredorIcms), money(o.saldoCredorIcms), o.saldoCredorIcms-d.saldoCredorIcms, true, false]
  ];
  var impacto = o.liquido - d.liquido - o.saldoCredorIcms;
  var h = head("Resumo executivo", ctx(c));
  h += '<div class="hero"><div class="hero-main">'
    + '<span class="hero-lb">Valor total a pagar pelo cliente</span>'
    + '<strong class="hero-v">' + money(c.totalCliente) + '</strong>'
    + '<span class="hero-sub">' + qty(c.qtd) + ' ' + esc(un) + ' \u00d7 ' + money(c.preco,4)
    + (c.ipiNF>0 ? ' + IPI ' + money(c.ipiNF) : '')
    + (c.regime.novo ? ' + CBS ' + money(c.cbsVenda) + ' + IBS ' + money(c.ibsVenda) : '')
    + (c.ipiNF<=0 && !c.regime.novo ? ' \u00b7 sem IPI destacado' : '') + '</span></div>'
    + '<div class="hero-side">'
    + '<div><span>Pre\u00e7o por '+esc(un)+' '+rotPorFora(c)+'</span><strong>' + money(c.qtd? c.totalCliente/c.qtd : 0,4) + '</strong></div>'
    + '<div><span>Custo l\u00edquido por '+esc(un)+'</span><strong>' + money(M(c).custoLiqUnit,4) + '</strong></div>'
    + '<div><span>Lucro l\u00edquido</span><strong>' + money(M(c).liquido) + '</strong></div>'
    + '</div></div>';
  h += sec("1","Comparativo entre modalidades","Mesma carga, mesmo pre\u00e7o de venda. O que muda \u00e9 a modalidade de importa\u00e7\u00e3o.");
  h += '<div class="tbl"><div class="h"><span>Indicador</span><span>Direta</span><span>Conta e ordem</span><span>Diferen\u00e7a</span></div>';
  linhas.forEach(function(L){
    var delta = L[3], menorMelhor = L[4], isPerc = L[5];
    var tone = Math.abs(delta) < 1e-9 ? "" : ((menorMelhor ? delta < 0 : delta > 0) ? "pos" : "neg");
    var dtxt = Math.abs(delta) > 1e-9 ? ((delta>0?"+":"") + (isPerc? perc(delta) : money(delta))) : "\u2014";
    h += '<div class="row"><span>'+esc(L[0])+'</span><span class="num">'+L[1]+'</span>'
      + '<span class="num">'+L[2]+'</span><span class="num t-'+tone+'">'+dtxt+'</span></div>';
  });
  h += '</div>';
  h += '<div class="call'+(impacto>=0?'':' neg')+'"><span>Impacto total de caixa ao migrar para conta e ordem</span>'
    + '<strong>'+(impacto>0?"+":"")+money(impacto)+'</strong>'
    + '<p>\u0394 lucro l\u00edquido menos o saldo credor de ICMS. Negativo significa que conta e ordem custa caixa.</p></div>';
  h += sec("2","Pontos de aten\u00e7\u00e3o");
  h += '<div class="notes">'
    + '<div><b>ICMS em conta e ordem</b><p>STF Tema 520 (ARE 665.134): o ICMS-importa\u00e7\u00e3o \u00e9 devido ao estado do adquirente. Benef\u00edcio de Rond\u00f4nia n\u00e3o se aproveita se a empresa n\u00e3o estiver estabelecida em RO.</p></div>'
    + '<div><b>Saldo credor de ICMS</b><p>Se o ICMS de entrada superar o da sa\u00edda, o cr\u00e9dito n\u00e3o \u00e9 absorvido e vira caixa parado, sem prazo de realiza\u00e7\u00e3o.</p></div>'
    + '<div><b>IPI \u00e9 neutro</b><p>Tratado por fora: n\u00e3o \u00e9 receita, custo nem despesa. A apura\u00e7\u00e3o fica em memorando'
    + (c.ipiSaldoCredor>0 ? '. Aten\u00e7\u00e3o: h\u00e1 ' + money(c.ipiSaldoCredor) + ' de cr\u00e9dito de IPI que a sa\u00edda n\u00e3o absorve.' : '.') + '</p></div>'
    + '<div><b>Regime tribut\u00e1rio: ' + esc(nomeRegime(c.regime)) + '</b><p>'
    + (c.regime.novo
        ? 'PIS/COFINS extintos. CBS ' + perc(c.regime.aliqCbs) + ' e IBS ' + perc(c.regime.aliqIbs)
          + ' cobrados por fora: entram no valor pago pelo cliente e n\u00e3o reduzem o resultado. IPI '
          + (c.regime.ipi ? 'mantido.' : 'zerado.') + (c.regime.fatorIcms < 1 ? ' ICMS a ' + brl(c.regime.fatorIcms*100,0) + '% da al\u00edquota.' : '')
        : 'Ano-teste: CBS 0,9% e IBS 0,1% compensados com PIS/COFINS, sem custo adicional. Mude o ano na aba Par\u00e2metros para simular 2027 em diante.')
    + '</p></div>'
    + '<div><b>Validar antes de fechar</b><p>II no Classif e preferência do acordo de origem, IPI na TIPI, antidumping por produtor, taxa Siscomex, o termo do benef\u00edcio de ICMS e a al\u00edquota da CBS fixada pelo Senado.</p></div>'
    + '</div>';
  return h;
}

function calcbarHTML(c){
  var un = u();
  return '<div class="calcbar" id="calcbar">'
    + '<span>Quantidade total<b>' + qty(c.qtd) + ' ' + esc(un) + '</b></span>'
    + '<span>Peso total<b>' + brl(c.peso,2) + ' t</b></span>'
    + '<span>FOB total<b>US$ ' + brl(c.fobUSD) + '</b></span>'
    + '<span>Valor aduaneiro<b>' + money(c.va) + '</b></span></div>';
}

function viewParametros(c){
  var un = u();
  var SN = [["1","Sim"],["0","N\u00e3o"]];
  var h = head("Par\u00e2metros da simula\u00e7\u00e3o", ctx(c));
  h += sec(null, "Preencha os campos amarelos", "Os resultados das outras abas recalculam na hora. Use v\u00edrgula ou ponto \u2014 o campo se reformata sozinho ao sair dele, mostrando exatamente o valor que foi entendido.");
  var R = c.regime;
  h += sec("0","Regime tribut\u00e1rio \u2014 reforma do consumo",
    "Escolha o ano em que a carga ser\u00e1 desembara\u00e7ada e vendida. O ano liga e desliga PIS/COFINS, IPI, CBS, IBS e a redu\u00e7\u00e3o do ICMS em todas as abas.");
  h += '<div class="grid">'
    + fld("anoApuracao","Ano de apura\u00e7\u00e3o",{options:[
        ["2026","2026 \u2014 ano-teste, regra antiga"],
        ["2027","2027\u20132028 \u2014 CBS plena, IBS 0,1%, PIS/COFINS extintos"],
        ["2029","2029 \u2014 ICMS a 90%"],["2030","2030 \u2014 ICMS a 80%"],
        ["2031","2031 \u2014 ICMS a 70%"],["2032","2032 \u2014 ICMS a 60%"],
        ["2033","2033 \u2014 fim do ICMS, s\u00f3 IBS e CBS"]],
        wide:true, hint:"O fato gerador \u00e9 o desembara\u00e7o. Carga que chega em 2027 j\u00e1 segue a regra nova, mesmo com proposta emitida em 2026"})
    + fldSuf("cbs","CBS","%",{dec:4,hint:"2027: refer\u00eancia do TCU 11,3% menos 0,1 p.p. = 11,2%. Conferir a resolu\u00e7\u00e3o do Senado (prazo 15/12/2026)"})
    + fldSuf("ibsUF","IBS estadual","%",{dec:4,hint:"0,05% em 2027 e 2028. De 2029 em diante, al\u00edquota do estado de destino"})
    + fldSuf("ibsMun","IBS municipal","%",{dec:4,hint:"0,05% em 2027 e 2028. De 2029 em diante, al\u00edquota do munic\u00edpio de destino"})
    + fldSuf("isImp","Imposto Seletivo na importa\u00e7\u00e3o","%",{hint:"S\u00f3 para bens da lista do IS. Base simplificada: VA + II. N\u00e3o gera cr\u00e9dito"})
    + fld("ibsCbsCreditavel","IBS/CBS da importa\u00e7\u00e3o geram cr\u00e9dito?",{options:SN,hint:"N\u00e3o cumulatividade plena: Sim, salvo uso e consumo pessoal"})
    + fld("ipiMantido","Produto mant\u00e9m IPI ap\u00f3s 2026?",{options:SN,hint:"S\u00f3 bens que tamb\u00e9m s\u00e3o industrializados na Zona Franca de Manaus"})
    + '</div>';
  h += '<div class="calcbar">'
    + '<span>Regime<b>' + esc(nomeRegime(R)) + '</b></span>'
    + '<span>PIS/COFINS<b>' + (R.novo ? "extintos" : "em vigor") + '</b></span>'
    + '<span>IPI<b>' + (R.ipi ? "em vigor" : "zerado") + '</b></span>'
    + '<span>CBS + IBS<b>' + (R.novo ? perc(R.aliqCbs + R.aliqIbs) + " por fora" : "teste, compensado") + '</b></span>'
    + '<span>ICMS<b>' + brl(R.fatorIcms*100,0) + '% da al\u00edquota</b></span></div>';
  var so26 = R.novo ? " \u00b7 Extinto no regime escolhido" : " \u00b7 S\u00f3 at\u00e9 2026";
  h += sec("1","Identifica\u00e7\u00e3o e carga");
  h += '<div class="grid">'
    + fld("produto","Produto / descri\u00e7\u00e3o",{wide:true})
    + fld("ncm","NCM")
    + fld("unidade","Unidade de medida",{hint:"m\u00b2, kg, t, un, p\u00e7"})
    + fld("origem","Pa\u00eds de origem")
    + fldSuf("preferencia","Prefer\u00eancia tarif\u00e1ria do acordo","% do II",{hint:"100 = II zerado com certificado de origem. ACE 58 (Mercosul\u2013Peru) desgrava quase todo o universo tarif\u00e1rio",dec:0})
    + fldSuf("ptax","C\u00e2mbio PTAX","R$/US$",{hint:"Usar a PTAX do registro da DI/DUIMP",dec:4})
    + fldSuf("nVolumes","N\u00ba de cont\u00eaineres / volumes","",{dec:0})
    + fldSuf("qtdPorVolume","Quantidade por volume ("+un+")","",{dec:0})
    + fldSuf("pesoPorVolume","Peso por volume","t",{hint:"Alimenta o antidumping em US$/t",dec:3})
    + fldSuf("fobUnit","FOB por "+un,"US$",{dec:4})
    + '</div>';
  h += calcbarHTML(c);
  h += sec("2","Fretes e seguro");
  h += '<div class="grid">'
    + fldSuf("freteIntl","Frete internacional por cont\u00eainer","US$",{hint:"Base do AFRMM"})
    + fldSuf("seguroPct","Seguro internacional","% do FOB",{hint:"Mercado usual 0,15% a 0,50%"})
    + fldSuf("freteNacional","Frete nacional porto \u2192 dep\u00f3sito","R$/cont.")
    + fldSuf("freteVenda","Frete de venda dep\u00f3sito \u2192 cliente","R$/"+un,{dec:4,hint:"Pago por voc\u00ea: entra no custo e reduz o resultado"})
    + fldSuf("freteCliente","Frete porto \u2192 cliente, pago pelo cliente","R$/cont.",{hint:"Pago direto \u00e0 transportadora. Fica fora da base de impostos, do seu custo e do resultado \u2014 aparece no demonstrativo s\u00f3 como informa\u00e7\u00e3o"})
    + '</div>';
  h += sec("3","Tributos de nacionaliza\u00e7\u00e3o");
  h += '<div class="grid">'
    + fldSuf("ii","II \u2014 Imposto de Importa\u00e7\u00e3o","%",{hint:"Al\u00edquota cheia da TEC. A prefer\u00eancia do bloco 1 reduz sobre esta"})
    + fldSuf("ipiImp","IPI importa\u00e7\u00e3o","%",{hint:"Base = VA + II. Recuper\u00e1vel" + (R.ipi ? "" : " \u00b7 Zerado no regime escolhido")})
    + fldSuf("pisImp","PIS-Importa\u00e7\u00e3o","%",{hint:"Regra geral 2,10%" + so26})
    + fldSuf("cofinsImp","COFINS-Importa\u00e7\u00e3o","%",{hint:"Regra geral 9,65%, sem o adicional" + so26})
    + fldSuf("adicCofins","Adicional COFINS-Importa\u00e7\u00e3o","%",{hint:"0,6% em 2026. N\u00e3o gera cr\u00e9dito (STF Tema 1047)" + so26})
    + fldSuf("afrmm","AFRMM sobre o frete mar\u00edtimo","%",{hint:"8% em longo curso"})
    + fldSuf("siscomex","Taxa Siscomex/DUIMP","R$")
    + fldSuf("antidumping","Antidumping","US$/t",{hint:"Varia por produtor e origem",dec:4})
    + fldSuf("icmsImp","ICMS-importa\u00e7\u00e3o \u2014 al\u00edquota","%",{hint:"Calculado por dentro (gross-up)" + (R.fatorIcms < 1 ? " \u00b7 Aplicada a " + brl(R.fatorIcms*100,0) + "% no regime escolhido" : "")})
    + fld("icmsImpCreditavel","ICMS-importa\u00e7\u00e3o \u00e9 credit\u00e1vel?",{options:SN,hint:"Em regime incentivado normalmente n\u00e3o"})
    + '</div>';
  h += sec("4","Despesas aduaneiras e locais");
  h += '<div class="grid">'
    + fldSuf("despachante","Despachante aduaneiro","R$/import.")
    + fldSuf("armazenagem","Armazenagem / THC / capatazia","R$/cont.")
    + fldSuf("outras","Outras despesas","R$/import.",{hint:"Lacres, demurrage, taxas banc\u00e1rias"})
    + '</div>';
  h += sec("5","Venda");
  h += '<div class="grid">'
    + fldSuf("preco","Pre\u00e7o de venda por "+un+" ("+rotSem(c)+")","R$",{dec:4,hint: c.regime.novo ? "Pre\u00e7o sem os tributos por fora: CBS e IBS s\u00e3o somados na nota" : ""})
    + fldSuf("icmsVenda","ICMS sobre a venda","%",{hint:"4% interestadual para importado \u2014 Res. Senado 13/2012"})
    + fldSuf("pisVenda","PIS sobre a venda","%",{hint:"Regime n\u00e3o cumulativo 1,65%" + so26})
    + fldSuf("cofinsVenda","COFINS sobre a venda","%",{hint:"Regime n\u00e3o cumulativo 7,60%" + so26})
    + fld("tema69","Excluir o ICMS da base de PIS/COFINS?",{options:SN,hint:"STF Tema 69 (RE 574.706). Manter Sim" + so26 + ". IBS/CBS j\u00e1 excluem o ICMS da base"})
    + fldSuf("ipiSaida","IPI na sa\u00edda","%",{hint:"Cobrado do cliente por fora" + (R.ipi ? "" : " \u00b7 Zerado no regime escolhido")})
    + fldSuf("comissao","Comiss\u00e3o sobre venda","%")
    + fldSuf("irpjCsll","IRPJ + CSLL sobre o lucro","%",{hint:"Simplifica\u00e7\u00e3o: 15% + adicional 10% + CSLL 9%"})
    + fldSuf("despDedutiveis","Despesas dedut\u00edveis alocadas","R$",{hint:"Reduzem a base do IRPJ/CSLL, n\u00e3o entram no custo"})
    + fldSuf("margemAlvo","Margem operacional alvo","%",{hint:"Usada no c\u00e1lculo do pre\u00e7o sugerido"})
    + '</div>';
  h += sec("6","Conta e ordem \u2014 par\u00e2metros espec\u00edficos","Usados apenas na aba Conta e ordem.");
  h += '<div class="grid">'
    + fld("ufAdquirente","UF do adquirente")
    + fldSuf("tradingPct","Taxa de servi\u00e7o da trading","% do VA",{hint:"Mercado usual 0,5% a 2,0%"})
    + fldSuf("tradingFixo","Taxa fixa da trading","R$/cont.",{hint:"Cobrada por cont\u00eainer, multiplicada pela quantidade de volumes"})
    + fldSuf("icmsImpCO","ICMS-importa\u00e7\u00e3o no estado do adquirente","%")
    + fld("icmsImpCOCreditavel","ICMS-importa\u00e7\u00e3o \u00e9 credit\u00e1vel?",{options:SN})
    + fldSuf("icmsVendaCO","ICMS sobre a venda em conta e ordem","%")
    + fld("tradingPagaCliente","Quem paga a taxa da trading?",
          {options:[["0","A empresa \u2014 entra no custo"],["1","O cliente, direto \u00e0 trading"]],
           wide:true,
           hint:"Pago pelo cliente, a taxa sai do seu custo, da base de impostos e do resultado, e aparece no demonstrativo como valor que ele desembolsa"})
    + fld("creditarServico","Creditar PIS/COFINS sobre o servi\u00e7o?",{options:SN,hint: R.novo ? "Sem efeito no regime escolhido: a trading destaca CBS/IBS sobre o servi\u00e7o e o cr\u00e9dito \u00e9 autom\u00e1tico" : "Posi\u00e7\u00e3o discut\u00edvel. Default conservador: n\u00e3o. S\u00f3 vale se a empresa pagar a taxa"})
    + fld("despesasInclusas","Despesas j\u00e1 inclusas na taxa da trading?",{options:SN,hint:"Sim evita contar despachante e armazenagem duas vezes"})
    + '</div>';
  h += '<div class="actions no-print"><button class="btn ghost" id="btnReset">Restaurar valores padr\u00e3o</button></div>';
  h += '<p class="foot">Os par\u00e2metros ficam salvos neste navegador. Restaurar apaga o que foi digitado.</p>';

  return h;
}

function viewNacionalizacao(c){
  var co = S.modo === "co", m = M(c), un = u(), p = S.p, R = c.regime;
  var h = head("Custo de nacionalização", ctx(c));
  h += sec(null, co? "Conta e ordem — tributos recolhidos pela trading, ônus econômico do adquirente"
                   : "Importação direta — em nome próprio, com recursos próprios");
  h += sec("A","Valor aduaneiro");
  h += row("FOB total (R$)", money(c.fobBRL), {note:"US$ "+brl(c.fobUSD)+" × "+brl(c.ptax,4)});
  h += row("Frete internacional (R$)", money(c.freteBRL));
  h += row("Seguro internacional (R$)", money(c.seguroBRL));
  h += row("Valor aduaneiro — VA (CIF)", money(c.va), {strong:true,
      note: R.novo ? "Base do II e ponto de partida da base do IBS/CBS" : "Base do II e do PIS/COFINS-Importação"});
  h += sec("B","Tributos federais e taxas", R.novo ? "Regime " + nomeRegime(R) + ": PIS/COFINS-Importação e o adicional da COFINS não existem mais." : null);
  h += row("II — Imposto de Importação", money(c.ii),
      {note: c.prefer>0 ? "Alíquota efetiva "+perc(c.iiAliq)+" após preferência de "+perc(c.prefer,0)+" ("+esc(p.origem)+"). Não recuperável"
                        : "Não recuperável — vira custo"});
  if (R.novo) h += row("Imposto Seletivo", money(c.isImp), {note:"Não gera crédito. Zero para bens fora da lista do IS"});
  if (R.ipi || c.ipiImp > 0) h += row("IPI importação", money(c.ipiImp), {note:"Base = VA + II. Recuperável"});
  if (!R.novo){
    h += row("PIS-Importação", money(c.pisImp), {note:"Recuperável"});
    h += row("COFINS-Importação", money(c.cofinsImp), {note:"Recuperável"});
    h += row("Adicional COFINS-Importação", money(c.adicCofins), {note:"Não gera crédito — STF Tema 1047"});
  }
  h += row("AFRMM", money(c.afrmm));
  h += row("Taxa Siscomex/DUIMP", money(c.siscomex));
  h += row("Direito antidumping", money(c.antidumping));
  h += row("Subtotal federais + taxas", money(c.subFed), {strong:true});
  if (R.novo){
    h += sec("B2","IBS e CBS na importação", "LC 214/2025. Base = valor aduaneiro + II + IS + taxas, AFRMM e direitos. IPI, ICMS, o IBS e a própria CBS ficam fora da base. Cobrados por fora.");
    h += row("Base do IBS/CBS", money(c.baseIbsCbsImp));
    h += row("CBS (" + perc(R.aliqCbs) + ")", money(c.cbsImp));
    h += row("IBS (" + perc(R.aliqIbs) + ")", money(c.ibsImp), {note:"Devido ao local de entrega ao destinatário"});
    h += row("Total IBS + CBS", money(c.ibsCbsImp), {strong:true,
        note: R.cred ? "Gera crédito integral — sai do custo líquido" : "Sem crédito — vira custo"});
  }
  h += sec("C","ICMS importação", (co? "Devido ao estado do adquirente ("+p.ufAdquirente+") — STF Tema 520."
                                              : "Calculado por dentro sobre VA + federais.")
      + (R.fatorIcms < 1 ? " Alíquota reduzida a " + brl(R.fatorIcms*100,0) + "% pela transição: " + perc(m.aliqIcmsImp) + "." : "")
      + (R.novo ? " IBS e CBS não entram na base." : ""));
  h += row("Base do ICMS-importação (sem gross-up)", money(c.baseIcms));
  h += row("ICMS-importação (por dentro)", money(m.icmsImp), {strong:true});
  h += row("É creditável?", num(co? p.icmsImpCOCreditavel : p.icmsImpCreditavel)===1 ? "Sim — vira crédito" : "Não — vira custo");
  h += sec("D","Serviço e despesas locais");
  if (co) h += row("Serviço da trading (% × VA + fixo por contêiner)", money(c.co.servicoTrading),
      {note:"Taxa fixa de " + money(num(p.tradingFixo)) + " × " + qty(c.nVol) + " contêiner(es). Receita da trading é o serviço — IN SRF 247/2002"});
  if (co && R.novo && c.co.ibsCbsServico > 0)
    h += row("CBS/IBS destacados pela trading sobre o serviço", money(c.co.ibsCbsServico), {note:"Por fora da taxa. Crédito do adquirente"});
  h += row("Despachante aduaneiro", money(m.despachante));
  h += row("Armazenagem / THC / capatazia", money(m.armazenagem));
  h += row("Outras despesas", money(m.outras));
  h += row("Frete nacional porto → depósito", money(c.freteNacTotal));
  h += row("Subtotal", money(m.despLocais + (co ? c.co.ibsCbsServico : 0)), {strong:true});
  h += sec("E","Custo total e custo líquido");
  h += row("Custo total desembolsado (caixa)", money(m.desembolsado), {strong:true});
  if (R.ipi || c.ipiImp > 0) h += row("(−) Crédito IPI-importação", money(-c.ipiImp), {sub:true});
  if (!R.novo){
    h += row("(−) Crédito PIS-Importação", money(-c.pisImp), {sub:true});
    h += row("(−) Crédito COFINS-Importação", money(-c.cofinsImp), {sub:true});
  } else {
    h += row("(−) Crédito CBS-importação", money(R.cred ? -c.cbsImp : 0), {sub:true});
    h += row("(−) Crédito IBS-importação", money(R.cred ? -c.ibsImp : 0), {sub:true});
  }
  h += row("(−) Crédito ICMS-importação", money(-m.credIcms), {sub:true});
  if (co) h += row(R.novo ? "(−) Crédito CBS/IBS sobre o serviço" : "(−) Crédito PIS/COFINS sobre o serviço", money(-c.co.credServico), {sub:true});
  h += row("Custo líquido da mercadoria (contábil)", money(m.custoLiq), {strong:true, tone:"key", note:"Base de formação de preço"});
  h += sec("F","Custo unitário");
  h += row("Custo desembolsado por "+un, money(m.custoDesembUnit,4));
  h += row("Custo líquido por "+un, money(m.custoLiqUnit,4), {strong:true, tone:"key"});
  h += row("Custo líquido por tonelada", money(m.custoLiqTon));
  h += row("Custo líquido por contêiner", money(m.custoLiqVolume));
  h += '<div class="warn"><b>Base do ICMS</b>A base usada aqui é valor aduaneiro mais tributos federais. A LC 87/96, art. 13, V, manda incluir também as demais despesas aduaneiras. Confirme com a contabilidade se capatazia, THC e despachante entram na base no estado de desembaraço.'
    + (R.novo ? ' No regime escolhido, IBS e CBS ficam fora da base do ICMS: confirme também esse ponto com a contabilidade.' : '') + '</div>';
  return h;
}

/* Linhas de IBS/CBS por fora e apuracao, comuns a Venda e Conta e ordem. */
function linhasPorFora(c, m){
  var h = "";
  if (c.ipiNF > 0 || c.regime.ipi) h += row("(+) IPI destacado na saída (por fora)", money(c.ipiNF));
  if (c.regime.novo){
    h += row("(+) CBS destacada (" + perc(c.regime.aliqCbs) + ", por fora)", money(m.cbsVenda),
        {note:"Base = receita menos o ICMS destacado: " + money(m.baseIbsCbs)});
    h += row("(+) IBS destacado (" + perc(c.regime.aliqIbs) + ", por fora)", money(m.ibsVenda));
  }
  return h;
}
function linhasApuracaoIbsCbs(c, m){
  var h = "";
  h += row("CBS débito na venda", money(m.cbsVenda));
  h += row("IBS débito na venda", money(m.ibsVenda));
  h += row("(−) Créditos de CBS/IBS (importação" + (m.credServico ? " e serviço da trading" : "") + ")", money(-m.credIbsCbs));
  h += row("CBS/IBS líquido a recolher", money(m.ibsCbsRecolher), {strong:true});
  h += row("Saldo credor de CBS/IBS", money(m.ibsCbsSaldoCredor),
      {tone: m.ibsCbsSaldoCredor>0?"neg":"pos",
       note: m.ibsCbsSaldoCredor>0 ? "Crédito maior que o débito. A LC 214/2025 prevê ressarcimento, mas há prazo: é caixa parado até lá"
                                  : "A venda absorve todo o crédito da importação"});
  return h;
}

function viewVenda(c){
  var d = c.direta, un = u(), p = S.p, R = c.regime;
  var h = head("Resultado da venda — importação direta", ctx(c));
  h += sec("A","Receita e valor cobrado do cliente", R.novo ? "O preço de venda é sem os tributos por fora. CBS e IBS são somados na nota, como o IPI." : null);
  h += row("Receita bruta de venda (preço × quantidade)", money(c.receita));
  h += linhasPorFora(c, d);
  h += row("Valor total a pagar pelo cliente", money(d.totalCliente), {strong:true, tone:"key"});
  h += row("Valor por "+un+" "+rotPorFora(c), money(c.qtd? d.totalCliente/c.qtd : 0, 4));
  h += sec("B","Impostos que reduzem o resultado");
  h += row("ICMS sobre a venda" + (R.fatorIcms < 1 ? " (" + perc(d.aliqIcmsVenda) + ", transição)" : ""), money(d.icms));
  if (!R.novo){
    h += row("Base de PIS/COFINS", money(d.basePC), {sub:true, note: c.tema69? "Receita menos o ICMS destacado — STF Tema 69" : "Receita cheia — sem a exclusão do Tema 69"});
    h += row("PIS sobre a venda", money(d.pis));
    h += row("COFINS sobre a venda", money(d.cofins));
  } else {
    h += row("PIS/COFINS", money(0), {sub:true, note:"Extintos. CBS e IBS são cobrados por fora e não reduzem o resultado — ver a apuração no bloco H"});
  }
  h += row("Total de impostos sobre a venda", money(d.impostos), {strong:true});
  h += sec("C","Custos e despesas");
  h += row("(−) Custo líquido da mercadoria vendida", money(d.custoLiq));
  h += row("(−) Comissão sobre venda", money(c.comissao));
  h += row("(−) Frete de venda", money(c.freteVendaTotal));
  h += sec("D","Resultado");
  h += row("Lucro operacional antes do IR (LAIR)", money(d.lair), {strong:true, tone: d.lair>=0?"pos":"neg"});
  h += row("(−) Despesas dedutíveis da empresa", money(num(p.despDedutiveis)), {sub:true});
  h += row("Base tributável IRPJ/CSLL", money(d.base), {sub:true});
  h += row("(−) IRPJ + CSLL", money(d.ir), {sub:true});
  h += row("Lucro líquido da operação", money(d.liquido), {strong:true, tone: d.liquido>=0?"pos":"neg"});
  h += sec("E","Custo unitário de venda (R$/"+un+") ao preço indicado");
  h += row("Custo de nacionalização líquido", money(d.custoLiqUnit,4));
  h += row("(+) ICMS da venda", money(c.qtd? d.icms/c.qtd : 0, 4), {sub:true});
  if (!R.novo){
    h += row("(+) PIS da venda", money(c.qtd? d.pis/c.qtd : 0, 4), {sub:true});
    h += row("(+) COFINS da venda", money(c.qtd? d.cofins/c.qtd : 0, 4), {sub:true});
  }
  h += row("(+) Comissão", money(c.qtd? c.comissao/c.qtd : 0, 4), {sub:true});
  h += row("(+) Frete de venda", money(num(p.freteVenda),4), {sub:true});
  h += row("Custo unitário de venda", money(d.custoUnitVenda,4), {strong:true});
  h += row("Preço de venda indicado", money(c.preco,4));
  h += row("Lucro por unidade antes do IR", money(c.preco - d.custoUnitVenda, 4), {tone: (c.preco-d.custoUnitVenda)>=0?"pos":"neg"});
  if (R.ipi || c.ipiImp > 0 || c.ipiNF > 0){
    h += sec("F","Apuração do IPI — memorando fiscal","O IPI é cobrado por fora e é neutro: não é receita, custo nem despesa.");
    h += row("IPI débito na saída", money(c.ipiNF));
    h += row("(−) IPI crédito da importação", money(-c.ipiImp));
    h += row("IPI líquido a recolher", money(Math.max(0, c.ipiLiquido)), {strong:true});
    h += row("Saldo credor de IPI acumulado", money(c.ipiSaldoCredor),
        {tone: c.ipiSaldoCredor>0?"neg":"pos", note: c.ipiSaldoCredor>0? "O crédito de IPI da importação supera o débito da saída. Caixa parado." : "A saída absorve todo o crédito de entrada."});
  }
  h += sec("G","Indicadores");
  h += row("Margem operacional sobre a receita", perc(d.margemOp));
  h += row("Margem líquida sobre a receita", perc(d.margemLiq), {strong:true, tone:"key"});
  h += row("Lucro líquido por "+un, money(d.lucroUnit,4));
  h += row("Lucro líquido por contêiner", money(d.lucroVolume));
  h += row("Markup sobre o custo líquido", brl(d.markup,4)+"×");
  h += row("Ponto de equilíbrio — preço mínimo por "+un, money(d.be,4), {strong:true, note:"Piso absoluto, sem os tributos por fora. Abaixo disto a operação destrói valor"});
  h += row("Preço mínimo cobrindo os fixos", money(d.beFixos,4));
  h += row("Saldo credor de ICMS acumulado", money(d.saldoCredorIcms), {tone: d.saldoCredorIcms>0?"neg":""});
  if (R.novo){
    h += sec("H","Apuração de CBS e IBS — memorando fiscal","Não entra no resultado: o cliente paga o débito, a empresa abate o crédito da importação e recolhe a diferença.");
    h += linhasApuracaoIbsCbs(c, d);
  }
  return h;
}

function viewContaOrdem(c){
  var o = c.co, d = c.direta, un = u(), p = S.p, R = c.regime;
  var h = head("Importação por conta e ordem", ctx(c));
  h += sec(null, null, "A empresa é o adquirente e dona da mercadoria; a trading é importadora de direito e mera prestadora de serviço. Mesma carga e mesmo preço da aba Venda. Base legal: IN RFB 1.861/2018; Lei 10.865/2004 art. 18; RIPI art. 9º, IX; STF Tema 520."
    + (R.novo ? " Na LC 214/2025 o adquirente é contribuinte do IBS/CBS na importação e fica com os créditos; a trading responde solidariamente." : ""));
  h += sec("A","Custo");
  h += row("Valor aduaneiro (CIF)", money(c.va));
  h += row("Tributos federais + taxas", money(c.subFed));
  if (R.novo) h += row("CBS + IBS na importação", money(c.ibsCbsImp));
  h += row("ICMS-importação — estado do adquirente ("+esc(p.ufAdquirente)+")", money(o.icmsImp), {note:"Benefício de RO não se aproveita aqui se a empresa não estiver em RO"});
  h += row("Serviço da trading", money(o.servicoTrading));
  if (R.novo && o.ibsCbsServico > 0) h += row("CBS/IBS sobre o serviço da trading", money(o.ibsCbsServico));
  h += row("Despesas locais", money(o.despLocais - o.servicoTrading));
  h += row("Custo total desembolsado", money(o.desembolsado), {strong:true});
  h += row(R.novo ? "(−) Créditos de CBS, IBS, ICMS e serviço" + (c.ipiImp>0?" e IPI":"")
                  : "(−) Créditos IPI, PIS, COFINS, ICMS e serviço", money(-credTotal(c, o)), {sub:true});
  h += row("Custo líquido da mercadoria", money(o.custoLiq), {strong:true, tone:"key"});
  h += row("Custo líquido por "+un, money(o.custoLiqUnit,4), {strong:true});
  h += sec("B","Resultado da venda");
  h += row("Receita bruta (preço × quantidade)", money(c.receita));
  h += linhasPorFora(c, o);
  h += row("Valor total a pagar pelo cliente", money(o.totalCliente), {strong:true, tone:"key"});
  h += row("ICMS sobre a venda", money(o.icms));
  if (!R.novo){
    h += row("PIS sobre a venda", money(o.pis));
    h += row("COFINS sobre a venda", money(o.cofins));
  }
  h += row("(−) Custo líquido da mercadoria vendida", money(o.custoLiq));
  h += row("(−) Comissão e frete de venda", money(c.comissao + c.freteVendaTotal));
  h += row("LAIR — lucro antes do IR", money(o.lair), {strong:true, tone:o.lair>=0?"pos":"neg"});
  h += row("(−) IRPJ + CSLL", money(o.ir), {sub:true});
  h += row("Lucro líquido da operação", money(o.liquido), {strong:true, tone:o.liquido>=0?"pos":"neg"});
  h += sec("C","Apuração de ICMS — memorando","Não entra no resultado, mas define o caixa.");
  h += row("ICMS crédito da importação", money(o.credIcms));
  h += row("ICMS débito na venda", money(o.icms));
  h += row("ICMS líquido a recolher", money(o.icms - o.credIcms));
  h += row("Saldo credor acumulado (caixa parado)", money(o.saldoCredorIcms), {strong:true, tone:o.saldoCredorIcms>0?"neg":"pos", note:"Crédito que a venda não absorve. Não é perda contábil, mas é caixa preso sem prazo de realização"});
  if (R.novo){
    h += sec("C2","Apuração de CBS e IBS — memorando");
    h += linhasApuracaoIbsCbs(c, o);
  }
  h += sec("D","Comparação com a importação direta");
  h += row("Δ custo líquido por "+un, money(o.custoLiqUnit - d.custoLiqUnit, 4), {tone:(o.custoLiqUnit-d.custoLiqUnit)<=0?"pos":"neg", note:"Positivo = conta e ordem é mais cara"});
  h += row("Δ LAIR", money(o.lair - d.lair), {tone:(o.lair-d.lair)>=0?"pos":"neg"});
  h += row("Δ lucro líquido", money(o.liquido - d.liquido), {tone:(o.liquido-d.liquido)>=0?"pos":"neg"});
  h += row("Δ lucro líquido menos saldo credor (impacto de caixa)", money(o.liquido - d.liquido - o.saldoCredorIcms), {strong:true, tone:(o.liquido-d.liquido-o.saldoCredorIcms)>=0?"pos":"neg"});
  return h;
}

function viewPrecoAlvo(c){
  var un = u(), p = S.p, m = M(c);
  var aliq = m.aliqIcmsVenda;   // ja com a reducao da transicao
  var alvo = num(p.margemAlvo)/100;
  var sug = c.precoPara(alvo, aliq, m.custoLiq);
  var margens = [0.05,0.10,0.15,0.20,0.25,0.30,0.35];
  var h = head("Pre\u00e7o-alvo e pisos de pre\u00e7o", ctx(c));
  h += sec(null, null, "C\u00e1lculo reverso: a partir do custo l\u00edquido e das al\u00edquotas, qual pre\u00e7o entrega a margem desejada.");
  h += '<div class="hero"><div class="hero-main">'
    + '<span class="hero-lb">Pre\u00e7o sugerido para margem operacional de '+perc(alvo,1)+'</span>'
    + '<strong class="hero-v">'+money(sug,4)+'</strong>'
    + '<span class="hero-sub">por '+esc(un)+', sem tributos por fora'
    + (m.fatorPorFora > 0 ? ' \u00b7 ' + rotPorFora(c) + ': ' + money(sug*(1+m.fatorPorFora),4) : '') + '</span></div>'
    + '<div class="hero-side">'
    + '<div><span>Ponto de equil\u00edbrio</span><strong>'+money(m.be,4)+'</strong></div>'
    + '<div><span>Piso cobrindo os fixos</span><strong>'+money(m.beFixos,4)+'</strong></div>'
    + '<div><span>Pre\u00e7o atual praticado</span><strong>'+money(c.preco,4)+'</strong></div>'
    + '</div></div>';
  h += sec("1","Pre\u00e7o por margem-alvo","Receita e resultado projetados para a mesma carga.");
  h += '<div class="tbl"><div class="h"><span>Margem operacional</span><span>Pre\u00e7o por '+esc(un)+'</span><span>Receita total</span><span>Diferen\u00e7a vs. pre\u00e7o atual</span></div>';
  margens.forEach(function(mg){
    var pr = c.precoPara(mg, aliq, m.custoLiq);
    var delta = pr - c.preco;
    h += '<div class="row'+(Math.abs(mg-alvo)<1e-9?' on':'')+'"><span>'+perc(mg,0)+'</span>'
      + '<span class="num">'+(pr>0? money(pr,4) : "invi\u00e1vel")+'</span>'
      + '<span class="num">'+(pr>0? money(pr*c.qtd) : "\u2014")+'</span>'
      + '<span class="num t-'+(delta>0?"neg":"pos")+'">'+(pr>0? (delta>0?"+":"")+money(delta,4) : "\u2014")+'</span></div>';
  });
  h += '</div>';
  h += '<p class="foot">A margem-alvo entra no denominador junto com ICMS, PIS, COFINS e comiss\u00e3o. Se a soma passar de 100%, o pre\u00e7o fica matematicamente invi\u00e1vel e a linha aparece como tal.</p>';
  h += sec("2","Resultado ao pre\u00e7o atual");
  h += row("Pre\u00e7o praticado por "+un, money(c.preco,4));
  h += row("Custo unit\u00e1rio de venda por "+un, money(m.custoUnitVenda,4));
  h += row("Margem operacional obtida", perc(m.margemOp), {strong:true, tone:m.margemOp>=alvo?"pos":"neg"});
  h += row("Dist\u00e2ncia at\u00e9 a margem-alvo", perc(m.margemOp - alvo), {tone:m.margemOp>=alvo?"pos":"neg"});
  h += row("Folga sobre o ponto de equil\u00edbrio", money(c.preco - m.be, 4), {tone:(c.preco-m.be)>=0?"pos":"neg"});
  return h;
}

/* ---------------------- DEMONSTRATIVO ---------------------- */
function docHTML(c){
  var p = S.p, pr = S.prop, un = u(), m = M(c), R = c.regime;
  var precoComIpi = c.qtd ? c.totalCliente / c.qtd : 0;
  var rotPF = rotPorFora(c);

  // taxa da trading: aparece nas duas vers\u00f5es, aberta em total e por unidade
  var servTrading = (S.modo === "co") ? c.servicoTradingTotal : 0;
  var temTrading = servTrading > 0;
  var tradingDoCliente = temTrading && c.tradingCli;      // pago direto pelo cliente
  var servTradingUn = (temTrading && c.qtd) ? servTrading / c.qtd : 0;
  var totalOperacao = c.totalCliente + (tradingDoCliente ? 0 : servTrading);
  var custoUnitTotal = c.qtd ? totalOperacao / c.qtd : 0;
  var temFreteCli = c.freteClienteTotal > 0;
  var porForaTotal = c.freteClienteTotal + (tradingDoCliente ? servTrading : 0);
  var temPorFora = porForaTotal > 0;
  var postoUnit = custoUnitTotal + (c.qtd ? porForaTotal / c.qtd : 0);
  var fixoTotal = num(p.tradingFixo) * c.nVol;
  var pctTotal = servTrading - fixoTotal;
  var detalheTrading = "";
  if (temTrading){
    var partes = [];
    if (fixoTotal > 0) partes.push(money(num(p.tradingFixo)) + " \u00d7 " + qty(c.nVol) + " cont.");
    if (pctTotal > 0.005) partes.push(brl(num(p.tradingPct), 2) + "% do valor aduaneiro");
    if (partes.length) detalheTrading = ' <span style="font-weight:400;color:#5a6a7a">(' + partes.join(" + ") + ')</span>';
  }
  var inclui = ["Frete internacional e seguro at\u00e9 o porto de destino",
    R.novo ? "Imposto de Importa\u00e7\u00e3o, CBS e IBS na importa\u00e7\u00e3o, AFRMM e taxa Siscomex"
           : "Imposto de Importa\u00e7\u00e3o, PIS/COFINS-Importa\u00e7\u00e3o, AFRMM e taxa Siscomex",
    "Desembara\u00e7o aduaneiro, despachante, armazenagem, THC e capatazia",
    "ICMS destacado na nota fiscal de venda"];
  if (num(p.freteNacional) > 0) inclui.push("Frete rodovi\u00e1rio do porto at\u00e9 o dep\u00f3sito");
  if (num(p.freteVenda) > 0) inclui.push("Entrega no endere\u00e7o do cliente");
  if (num(p.freteCliente) > 0) inclui.push("N\u00c3O inclui o frete do porto at\u00e9 o seu endere\u00e7o, detalhado adiante");
  if (S.modo === "co" && num(p.tradingPagaCliente) === 1 && num(p.tradingFixo) + num(p.tradingPct) > 0)
    inclui.push("N\u00c3O inclui a taxa da trading, paga por voc\u00ea diretamente e detalhada adiante");

  var h = '<article class="doc" id="doc">';
  h += '<header class="doc-h"><div><img src="'+LOGO_DARK+'" alt="EPIC">'
    + '<strong>' + (S.versaoCliente ? "Proposta comercial" : "Demonstrativo interno da opera\u00e7\u00e3o") + '</strong>'
    + '<span class="meta">' + esc(pr.emitente) + (pr.emitenteCnpj? " \u00b7 CNPJ " + esc(pr.emitenteCnpj) : "")
    + '<br>N\u00ba ' + esc(pr.numero) + ' \u00b7 ' + esc(pr.data) + '</span></div>'
    + '<div class="doc-h-r"><span>Validade</span><b>' + esc(pr.validade) + '</b></div></header>';
  h += '<div class="doc-id">'
    + '<div><span>Cliente</span><b>' + (esc(pr.cliente) || "\u2014") + '</b></div>'
    + '<div><span>CNPJ</span><b>' + (esc(pr.cnpj) || "\u2014") + '</b></div>'
    + '<div><span>Produto</span><b>' + esc(p.produto) + '</b></div>'
    + '<div><span>NCM</span><b>' + esc(p.ncm) + '</b></div>'
    + '<div><span>Quantidade</span><b>' + qty(c.qtd) + ' ' + esc(un) + '</b></div>'
    + '<div><span>Cont\u00eaineres</span><b>' + qty(c.nVol) + '</b></div>'
    + '<div><span>Porto de destino</span><b>' + esc(pr.porto) + '</b></div>'
    + '<div><span>Origem</span><b>' + esc(p.origem) + '</b></div>'
    + '<div><span>C\u00e2mbio PTAX</span><b>R$ ' + brl(c.ptax, 4) + ' / US$ 1,00</b></div>'
    + '<div><span>Modalidade</span><b>' + (S.modo === "co" ? "Conta e ordem" : "Importa\u00e7\u00e3o direta") + '</b></div>'
    + '</div>';
  h += '<table class="doc-t"><tbody>'
    + '<tr><td>Pre\u00e7o unit\u00e1rio ' + rotSem(c) + '</td><td class="num">' + money(c.preco,4) + ' / ' + esc(un) + '</td></tr>'
    + '<tr><td>Quantidade</td><td class="num">' + qty(c.qtd) + ' ' + esc(un) + '</td></tr>'
    + '<tr><td>Valor da mercadoria</td><td class="num">' + money(c.receita) + '</td></tr>'
    + (temTrading && !tradingDoCliente
        ? '<tr><td>Taxa de servi\u00e7o da trading' + detalheTrading + '</td><td class="num">' + money(servTrading) + '</td></tr>'
        : '')
    + ((R.ipi || c.ipiNF > 0) ? '<tr><td>IPI destacado (' + brl(num(p.ipiSaida),2) + '%)</td><td class="num">' + money(c.ipiNF) + '</td></tr>' : '')
    + (R.novo ? '<tr><td>CBS destacada (' + perc(R.aliqCbs) + ')</td><td class="num">' + money(m.cbsVenda) + '</td></tr>'
              + '<tr><td>IBS destacado (' + perc(R.aliqIbs) + ')</td><td class="num">' + money(m.ibsVenda) + '</td></tr>' : '')
    + '<tr class="tot"><td>' + (temTrading && !tradingDoCliente ? "Valor total da opera\u00e7\u00e3o" : "Valor total da nota fiscal")
      + '</td><td class="num">' + money(totalOperacao) + '</td></tr>'
    + '</tbody></table>';

  // composi\u00e7\u00e3o do custo unit\u00e1rio, somada linha a linha
  h += '<table class="doc-t doc-unit"><tbody>'
    + '<tr class="sec"><td colspan="2">Custo unit\u00e1rio final por ' + esc(un) + '</td></tr>'
    + '<tr><td>Pre\u00e7o unit\u00e1rio ' + rotPF + '</td><td class="num">' + money(precoComIpi, 4) + '</td></tr>'
    + (temTrading
        ? '<tr><td>(+) Taxa da trading, diluída em ' + qty(c.qtd) + ' ' + esc(un) + '</td><td class="num">'
          + money(servTradingUn, 4) + '</td></tr>'
        : '')
    + (temFreteCli
        ? '<tr><td>(+) Frete do porto at\u00e9 o seu endere\u00e7o, diluído em ' + qty(c.qtd) + ' ' + esc(un) + '</td>'
          + '<td class="num">' + money(c.freteClienteUnit, 4) + '</td></tr>'
        : '')
    + '<tr class="tot"><td>Custo unit\u00e1rio final</td><td class="num">'
      + money(postoUnit, 4) + ' / ' + esc(un) + '</td></tr>'
    + '</tbody></table>';
  if (temPorFora){
    h += '<table class="doc-t doc-frete"><tbody>'
      + '<tr class="sec"><td colspan="2">Valores pagos por voc\u00ea diretamente \u2014 fora da nota fiscal</td></tr>';
    if (tradingDoCliente){
      h += '<tr><td>Taxa de servi\u00e7o da trading' + detalheTrading + '</td><td class="num">'
        + money(servTrading) + '</td></tr>'
        + '<tr class="dil"><td>dilu\u00edda em ' + qty(c.qtd) + ' ' + esc(un) + '</td><td class="num">'
        + money(servTradingUn, 4) + ' / ' + esc(un) + '</td></tr>';
    }
    if (temFreteCli){
      h += '<tr><td>Frete rodovi\u00e1rio do porto at\u00e9 seu endere\u00e7o, ' + qty(c.nVol) + ' cont\u00eainer(es)</td>'
        + '<td class="num">' + money(c.freteClienteTotal) + '</td></tr>'
        + '<tr class="dil"><td>dilu\u00eddo em ' + qty(c.qtd) + ' ' + esc(un) + '</td><td class="num">'
        + money(c.freteClienteUnit, 4) + ' / ' + esc(un) + '</td></tr>';
    }
    h += '<tr><td>Subtotal fora da nota fiscal</td><td class="num">' + money(porForaTotal) + '</td></tr>'
      + '<tr class="tot"><td>Desembolso total da opera\u00e7\u00e3o</td><td class="num">'
      + money(c.totalCliente + porForaTotal) + '</td></tr>'
      + '</tbody></table>';
    var quem = [];
    if (tradingDoCliente) quem.push("a taxa da trading");
    if (temFreteCli) quem.push("o frete rodovi\u00e1rio");
    h += '<p class="doc-nota"><b>Sem incid\u00eancia de impostos.</b> ' + quem.join(" e ") + ': contratado' + (quem.length > 1 ? "s" : "")
      + ' e pago' + (quem.length > 1 ? "s" : "") + ' por voc\u00ea diretamente ao prestador. '
      + 'N\u00e3o \u00e9' + (quem.length > 1 ? "m" : "") + ' faturado' + (quem.length > 1 ? "s" : "")
      + ' por n\u00f3s, n\u00e3o comp\u00f5e' + (quem.length > 1 ? "m" : "")
      + ' a base de c\u00e1lculo dos impostos e n\u00e3o entra' + (quem.length > 1 ? "m" : "")
      + ' no valor da nota fiscal. Est\u00e1' + (quem.length > 1 ? "\u00e3o" : "")
      + ' aqui, rateado' + (quem.length > 1 ? "s" : "") + ' pela quantidade importada, para voc\u00ea enxergar o desembolso total e o custo final por ' + esc(un) + '.</p>';
  }
  h += '<div class="doc-cols"><section><h4>O pre\u00e7o inclui</h4><ul>'
    + inclui.map(function(i){ return '<li>'+esc(i)+'</li>'; }).join('') + '</ul></section>'
    + '<section><h4>Condi\u00e7\u00f5es</h4>'
    + '<p><b>Prazo de entrega</b><br>' + esc(pr.prazo) + '</p>'
    + '<p><b>Pagamento</b><br>' + esc(pr.pagamento) + '</p>'
    + '<p><b>ICMS na venda</b><br>' + brl(m.aliqIcmsVenda*100,2) + '% destacado na nota fiscal</p>'
    + (R.novo ? '<p><b>CBS e IBS</b><br>Destacados por fora na nota fiscal (CBS ' + perc(R.aliqCbs) + ' \u00b7 IBS ' + perc(R.aliqIbs)
                + '), com direito a cr\u00e9dito para o comprador contribuinte</p>' : '')
    + (pr.contato? '<p><b>Contato</b><br>'+esc(pr.contato)+'</p>' : '')
    + '</section></div>';
  if (!S.versaoCliente){
    var q = c.qtd || 1;
    var un_ = esc(un);
    function ln(rot, total, porUn, o){
      o = o || {};
      var cls = o.tot ? ' class="tot"' : (o.sub ? ' class="sub"' : '');
      return '<tr' + cls + '><td>' + esc(rot) + '</td>'
        + '<td class="num">' + (total === null ? "" : money(total)) + '</td>'
        + '<td class="num">' + (porUn === null ? "" : money(porUn, 4)) + '</td></tr>';
    }
    function sec_(rot){
      return '<tr class="sec"><td colspan="3">' + esc(rot) + '</td></tr>';
    }
    var credTot = credTotal(c, m);

    h += '<div class="doc-int"><h4>Resultado da opera\u00e7\u00e3o \u2014 uso interno</h4>';
    h += '<table class="doc-t doc-det"><thead><tr><th>Composi\u00e7\u00e3o</th>'
      + '<th class="num">Total</th><th class="num">Por ' + un_ + '</th></tr></thead><tbody>';

    h += sec_("A. Valor aduaneiro \u00b7 c\u00e2mbio PTAX R$ " + brl(c.ptax, 4) + " / US$ 1,00");
    h += '<tr class="sub"><td>FOB em d\u00f3lar</td><td class="num">US$ ' + brl(c.fobUSD)
       + '</td><td class="num">US$ ' + brl(c.qtd ? c.fobUSD / c.qtd : 0, 4) + '</td></tr>';
    h += ln("FOB convertido", c.fobBRL, c.fobBRL / q, {sub:true});
    h += '<tr class="sub"><td>Frete internacional em d\u00f3lar</td><td class="num">US$ '
       + brl(num(p.freteIntl) * c.nVol) + '</td><td class="num">US$ '
       + brl(c.qtd ? (num(p.freteIntl) * c.nVol) / c.qtd : 0, 4) + '</td></tr>';
    h += ln("Frete internacional convertido", c.freteBRL, c.freteBRL / q, {sub:true});
    h += ln("Seguro internacional", c.seguroBRL, c.seguroBRL / q, {sub:true});
    h += ln("Valor aduaneiro (CIF)", c.va, c.va / q, {tot:true});
    h += ln("Sensibilidade: cada R$ 0,10 de c\u00e2mbio move o CIF em",
            c.ptax ? c.va * (0.10 / c.ptax) : 0,
            (c.ptax && q) ? (c.va * (0.10 / c.ptax)) / q : 0, {sub:true});

    h += sec_("B. Tributos de importa\u00e7\u00e3o e taxas");
    h += ln("Imposto de Importa\u00e7\u00e3o" + (c.prefer > 0 ? " (prefer\u00eancia de " + perc(c.prefer,0) + ")" : ""),
            c.ii, c.ii / q, {sub:true});
    if (R.novo) h += ln("Imposto Seletivo", c.isImp, c.isImp / q, {sub:true});
    if (R.ipi || c.ipiImp > 0) h += ln("IPI importa\u00e7\u00e3o", c.ipiImp, c.ipiImp / q, {sub:true});
    if (!R.novo){
      h += ln("PIS-Importa\u00e7\u00e3o", c.pisImp, c.pisImp / q, {sub:true});
      h += ln("COFINS-Importa\u00e7\u00e3o", c.cofinsImp, c.cofinsImp / q, {sub:true});
      h += ln("Adicional COFINS-Importa\u00e7\u00e3o", c.adicCofins, c.adicCofins / q, {sub:true});
    } else {
      h += ln("CBS na importa\u00e7\u00e3o", c.cbsImp, c.cbsImp / q, {sub:true});
      h += ln("IBS na importa\u00e7\u00e3o", c.ibsImp, c.ibsImp / q, {sub:true});
    }
    h += ln("AFRMM", c.afrmm, c.afrmm / q, {sub:true});
    h += ln("Taxa Siscomex/DUIMP", c.siscomex, c.siscomex / q, {sub:true});
    h += ln("Direito antidumping", c.antidumping, c.antidumping / q, {sub:true});
    h += ln("ICMS-importa\u00e7\u00e3o", m.icmsImp, m.icmsImp / q, {sub:true});
    h += ln("Subtotal de tributos", c.subFed + m.icmsImp + c.ibsCbsImp, (c.subFed + m.icmsImp + c.ibsCbsImp) / q, {tot:true});

    h += sec_("C. Despesas locais");
    if (temTrading && !tradingDoCliente){
      h += ln("Taxa de servi\u00e7o da trading", servTrading, servTradingUn, {sub:true});
      h += ln("Demais despesas locais", m.despLocais - servTrading, (m.despLocais - servTrading) / q, {sub:true});
    } else {
      h += ln("Despachante aduaneiro", m.despachante, m.despachante / q, {sub:true});
      h += ln("Armazenagem, THC e capatazia", m.armazenagem, m.armazenagem / q, {sub:true});
      h += ln("Outras despesas", m.outras, m.outras / q, {sub:true});
      h += ln("Frete nacional porto \u2192 dep\u00f3sito", c.freteNacTotal, c.freteNacTotal / q, {sub:true});
    }
    h += ln("Subtotal de despesas", m.despLocais, m.despLocais / q, {tot:true});

    h += sec_("D. Cr\u00e9ditos tribut\u00e1rios recuper\u00e1veis");
    if (R.ipi || c.ipiImp > 0) h += ln("Cr\u00e9dito de IPI-importa\u00e7\u00e3o", -c.ipiImp, -c.ipiImp / q, {sub:true});
    if (!R.novo){
      h += ln("Cr\u00e9dito de PIS-Importa\u00e7\u00e3o", -c.pisImp, -c.pisImp / q, {sub:true});
      h += ln("Cr\u00e9dito de COFINS-Importa\u00e7\u00e3o", -c.cofinsImp, -c.cofinsImp / q, {sub:true});
    } else {
      h += ln("Cr\u00e9dito de CBS/IBS na importa\u00e7\u00e3o", -c.credIbsCbsImp, -c.credIbsCbsImp / q, {sub:true});
    }
    h += ln("Cr\u00e9dito de ICMS-importa\u00e7\u00e3o", -m.credIcms, -m.credIcms / q, {sub:true});
    if (m.credServico) h += ln(R.novo ? "Cr\u00e9dito de CBS/IBS sobre o servi\u00e7o" : "Cr\u00e9dito de PIS/COFINS sobre o servi\u00e7o", -m.credServico, -m.credServico / q, {sub:true});
    h += ln("Total de cr\u00e9ditos", -credTot, -credTot / q, {tot:true});

    h += sec_("E. Custo");
    h += ln("Custo total desembolsado (caixa)", m.desembolsado, m.desembolsado / q, {sub:true});
    h += ln("Custo l\u00edquido da mercadoria", m.custoLiq, m.custoLiqUnit, {tot:true});
    h += ln("Custo l\u00edquido por tonelada", c.peso ? m.custoLiq / c.peso : 0, null, {sub:true});
    h += ln("Custo l\u00edquido por cont\u00eainer", m.custoLiqVolume, null, {sub:true});

    h += sec_("F. Venda");
    h += ln("Receita bruta (" + rotSem(c) + ")", c.receita, c.preco, {sub:true});
    h += ln("ICMS sobre a venda", -m.icms, -m.icms / q, {sub:true});
    if (!R.novo){
      h += ln("PIS sobre a venda", -m.pis, -m.pis / q, {sub:true});
      h += ln("COFINS sobre a venda", -m.cofins, -m.cofins / q, {sub:true});
    }
    h += ln("Comiss\u00e3o sobre venda", -c.comissao, -c.comissao / q, {sub:true});
    h += ln("Frete de venda", -c.freteVendaTotal, -c.freteVendaTotal / q, {sub:true});
    h += ln("Custo l\u00edquido da mercadoria vendida", -m.custoLiq, -m.custoLiqUnit, {sub:true});

    h += sec_("G. Resultado");
    h += ln("LAIR \u2014 lucro antes do IR", m.lair, m.lair / q, {tot:true});
    h += ln("Despesas dedut\u00edveis alocadas", -num(p.despDedutiveis), -num(p.despDedutiveis) / q, {sub:true});
    h += ln("IRPJ + CSLL", -m.ir, -m.ir / q, {sub:true});
    h += ln("Lucro l\u00edquido da opera\u00e7\u00e3o", m.liquido, m.lucroUnit, {tot:true});

    if (temTrading && !tradingDoCliente){
      h += sec_("H. Valor total da opera\u00e7\u00e3o");
      h += ln("Valor da nota fiscal, " + rotPF, c.totalCliente, precoComIpi, {sub:true});
      h += ln("Taxa da trading, paga pela empresa", servTrading, servTradingUn, {sub:true});
      h += ln("Total " + rotPF + " e taxa da trading", totalOperacao, custoUnitTotal, {tot:true});
    }
    if (temPorFora){
      h += sec_((temTrading && !tradingDoCliente ? "I" : "H")
                + ". Pago pelo cliente diretamente \u2014 fora do resultado e da base de impostos");
      if (tradingDoCliente)
        h += ln("Taxa de servi\u00e7o da trading", servTrading, servTradingUn, {sub:true});
      if (temFreteCli)
        h += ln("Frete porto \u2192 cliente, " + qty(c.nVol) + " cont\u00eainer(es)",
                c.freteClienteTotal, c.freteClienteUnit, {sub:true});
      h += ln("Subtotal fora da nota fiscal", porForaTotal, c.qtd ? porForaTotal / c.qtd : 0, {sub:true});
      h += ln("Desembolso total do cliente", c.totalCliente + porForaTotal, postoUnit, {tot:true});
    }
    h += '</tbody></table>';

    var letra = (temTrading && !tradingDoCliente) ? (temPorFora ? "J" : "I") : (temPorFora ? "I" : "H");
    h += '<table class="doc-t doc-det" style="margin-top:14px"><tbody>';
    h += sec_(letra + ". Custo unit\u00e1rio final para o cliente");
    h += ln("Pre\u00e7o unit\u00e1rio " + rotPF, null, precoComIpi, {sub:true});
    if (temTrading) h += ln("(+) Taxa da trading dilu\u00edda em " + qty(c.qtd) + " " + un_, servTrading, servTradingUn, {sub:true});
    if (temFreteCli) h += ln("(+) Frete dilu\u00eddo em " + qty(c.qtd) + " " + un_, c.freteClienteTotal, c.freteClienteUnit, {sub:true});
    h += ln("Desembolso total do cliente e custo unit\u00e1rio final",
            c.totalCliente + porForaTotal, postoUnit, {tot:true});
    h += '</tbody></table>';

    h += '<table class="doc-t doc-ind"><tbody>'
      + '<tr><td>Margem operacional sobre a receita</td><td class="num">' + perc(m.margemOp) + '</td>'
      + '<td>Margem l\u00edquida</td><td class="num">' + perc(m.margemLiq) + '</td></tr>'
      + '<tr><td>Markup sobre o custo l\u00edquido</td><td class="num">' + brl(m.markup,4) + '\u00d7</td>'
      + '<td>Ponto de equil\u00edbrio por ' + un_ + '</td><td class="num">' + money(m.be,4) + '</td></tr>'
      + '<tr><td>Lucro l\u00edquido por cont\u00eainer</td><td class="num">' + money(m.lucroVolume) + '</td>'
      + '<td>Pre\u00e7o m\u00ednimo cobrindo os fixos</td><td class="num">' + money(m.beFixos,4) + '</td></tr>'
      + '<tr><td>Saldo credor de ICMS</td><td class="num">' + money(m.saldoCredorIcms) + '</td>'
      + '<td>Saldo credor de IPI</td><td class="num">' + money(c.ipiSaldoCredor) + '</td></tr>'
      + (R.novo ? '<tr><td>CBS/IBS l\u00edquido a recolher</td><td class="num">' + money(m.ibsCbsRecolher) + '</td>'
                + '<td>Saldo credor de CBS/IBS</td><td class="num">' + money(m.ibsCbsSaldoCredor) + '</td></tr>' : '')
      + '</tbody></table>';

    h += '<p class="foot">Comparativo: lucro l\u00edquido em importa\u00e7\u00e3o direta ' + money(c.direta.liquido)
      + ' \u00b7 em conta e ordem ' + money(c.co.liquido)
      + ' \u00b7 diferen\u00e7a ' + money(c.co.liquido - c.direta.liquido) + '.</p></div>';
  }

  if (pr.obs) h += '<p class="doc-obs">' + esc(pr.obs) + '</p>';
  h += '<footer class="doc-f"><p style="float:right;font-size:9px;color:#9aa4ae">v' + VERSAO + '</p><p>Pre\u00e7os calculados com a taxa de c\u00e2mbio PTAX de R$ ' + brl(c.ptax, 4) + ' por US$ 1,00. Proposta sujeita \u00e0 confirma\u00e7\u00e3o de disponibilidade e \u00e0 varia\u00e7\u00e3o cambial at\u00e9 a data do fechamento. Tributos calculados pelo regime de ' + esc(nomeRegime(R)) + ', conforme a data prevista de desembara\u00e7o e venda; altera\u00e7\u00f5es de al\u00edquota, c\u00e2mbio ou frete internacional podem exigir revis\u00e3o de pre\u00e7o.</p>'
    + '<div class="doc-sign"><span class="line"></span><b>Assinatura e carimbo</b></div></footer></article>';
  return h;
}

function viewDemonstrativo(c){
  var h = head("Demonstrativo da opera\u00e7\u00e3o", ctx(c));
  h += '<div class="dem-ctl no-print">';
  h += sec(null, null, "Preencha os dados comerciais e gere o documento. A vers\u00e3o do cliente mostra apenas pre\u00e7o, tributos destacados e condi\u00e7\u00f5es; a vers\u00e3o interna acrescenta custo, margem e comparativo de modalidades.");
  h += '<div class="grid">'
    + pfld("cliente","Cliente",true) + pfld("cnpj","CNPJ")
    + pfld("numero","Proposta n\u00ba", false,
           jaEmitida(S.prop.numero) ? "J\u00e1 emitida. Mudar qualquer dado gera o pr\u00f3ximo n\u00famero"
                                    : "Pr\u00f3ximo livre de " + anoNumeracao() + ". S\u00f3 \u00e9 gravado ao gerar o PDF")
    + pfld("data","Data", false, "Novas propostas usam a data de hoje")
    + pfld("validade","Validade da proposta") + pfld("porto","Porto de destino")
    + pfld("emitente","Raz\u00e3o social do emitente",true)
    + pfld("emitenteCnpj","CNPJ do emitente") + pfld("contato","Contato comercial")
    + pfld("prazo","Prazo de entrega",true)
    + pfld("pagamento","Condi\u00e7\u00f5es de pagamento",true)
    + pfld("obs","Observa\u00e7\u00f5es",true)
    + '</div>';
  var taxaInformada = num(S.p.tradingFixo) > 0 || num(S.p.tradingPct) > 0;
  if (taxaInformada && S.modo === "direta"){
    h += '<div class="warn"><b>A taxa da trading n\u00e3o entra nesta modalidade</b>'
      + 'Voc\u00ea informou taxa de trading nos par\u00e2metros, mas o demonstrativo est\u00e1 em '
      + '<b>Importa\u00e7\u00e3o direta</b>, onde n\u00e3o h\u00e1 trading e o valor \u00e9 zero. '
      + 'Troque para <b>Conta e ordem</b> no seletor do topo da tela para que a taxa apare\u00e7a no documento.'
      + '<div class="actions" style="margin-top:10px"><button class="btn alt" data-act="irContaOrdem">'
      + 'Mudar para conta e ordem</button></div></div>';
  }
  var nCli = contarDoCliente(S.prop.cliente);
  h += '<div class="calcbar" style="margin-top:14px">'
    + '<span>Proposta<b>' + esc(S.prop.numero || "\u2014") + '</b></span>'
    + '<span>Data<b>' + esc(S.prop.data) + '</b></span>'
    + '<span>Situa\u00e7\u00e3o<b>' + (jaEmitida(S.prop.numero) ? "emitida" : "em aberto") + '</b></span>'
    + '<span>Emitidas em ' + anoNumeracao() + '<b>' + emitidasNoAno(anoNumeracao()) + '</b></span>'
    + (S.prop.cliente ? '<span>Para este cliente<b>' + nCli + '</b></span>' : '')
    + '</div>';
  h += '<div class="actions no-print">'
    + '<button class="btn alt" data-act="novaProposta">Nova proposta</button>'
    + (S.num.historico.length
        ? '<button class="btn ghost" data-act="verHistorico">'
          + (S.verHistorico ? "Ocultar" : "Ver") + ' hist\u00f3rico (' + S.num.historico.length + ')</button>'
        : '')
    + '</div>';

  if (S.verHistorico && S.num.historico.length){
    h += '<div class="tbl"><div class="h"><span>N\u00famero</span><span>Cliente</span>'
      + '<span>Data</span><span>Valor</span></div>';
    S.num.historico.slice(0, 100).forEach(function(x){
      h += '<div class="row"><span>' + esc(x.numero) + '</span>'
        + '<span>' + esc(x.cliente) + '</span>'
        + '<span class="num">' + esc(x.data) + '</span>'
        + '<span class="num">' + esc(x.valor) + '</span></div>';
    });
    h += '</div>';
    h += '<p class="foot">Hist\u00f3rico gravado neste navegador. Ele s\u00f3 registra o que foi gerado em PDF, '
      + 'ent\u00e3o simula\u00e7\u00e3o de rascunho n\u00e3o consome n\u00famero.</p>';
  }

  h += '<div class="actions">'
    + '<div class="switch" id="verSwitch">'
    + '<button data-ver="cliente" class="'+(S.versaoCliente?"on":"")+'">Vers\u00e3o do cliente</button>'
    + '<button data-ver="interna" class="'+(!S.versaoCliente?"on":"")+'">Vers\u00e3o interna</button></div>'
    + '<button class="btn" data-act="pdfCliente">Salvar em PDF \u2014 vers\u00e3o do cliente</button>'
    + '<button class="btn alt" data-act="pdfInterna">Salvar em PDF \u2014 vers\u00e3o interna</button>'
    + '<button class="btn alt" id="btnCopy">Copiar como texto</button>'
    + '</div>';
  h += '<p class="foot">O bot\u00e3o abre a caixa de impress\u00e3o do navegador. Para gerar o arquivo, escolha '
    + '<b>Destino</b> ou <b>Impressora</b> e selecione <b>Salvar como PDF</b>. O nome do arquivo j\u00e1 vem '
    + 'preenchido com o n\u00famero da proposta e o nome do cliente.</p>';
  h += '<p class="foot" id="copyMsg"></p>';
  h += '</div>';
  h += docHTML(c);
  return h;
}
function storeOf(nome){
  if (nome === "prop") return S.prop;
  if (nome === "forn") return S.forn[S.fornAtivo];
  return S.p;
}

/* Campo ligado ao fornecedor em edicao. */
function ffld(key, label, suffix, o){
  o = o || {};
  var f = S.forn[S.fornAtivo];
  if (o.texto){
    return '<div class="fld'+(o.wide?" wide":"")+'"><label>'+esc(label)+'</label>'
      + '<span class="in"><input data-k="'+key+'" data-store="forn" value="'+esc(f[key])+'" spellcheck="false"></span>'
      + (o.hint? '<span class="hint">'+esc(o.hint)+'</span>' : '') + '</div>';
  }
  if (o.options){
    return '<div class="fld'+(o.wide?" wide":"")+'"><label>'+esc(label)+'</label>'
      + '<select data-k="'+key+'" data-store="forn">'
      + o.options.map(function(op){
          return '<option value="'+esc(op[0])+'"'+(String(f[key])===String(op[0])?" selected":"")+'>'+esc(op[1])+'</option>';
        }).join('')
      + '</select>'
      + (o.hint? '<span class="hint">'+esc(o.hint)+'</span>' : '') + '</div>';
  }
  var dec = (o.dec === undefined) ? (NUMF[key] === undefined ? 2 : NUMF[key]) : o.dec;
  return '<div class="fld'+(o.wide?" wide":"")+'"><label>'+esc(label)+'</label>'
    + '<span class="in"><input data-k="'+key+'" data-store="forn" data-num="'+dec+'" inputmode="decimal" value="'
    + esc(fmtNum(f[key], dec)) + '" spellcheck="false">'
    + (suffix? '<em>'+esc(suffix)+'</em>' : '') + '</span>'
    + (o.hint? '<span class="hint">'+esc(o.hint)+'</span>' : '') + '</div>';
}

function pfld(key, label, wide, extra){
  return '<div class="fld'+(wide?" wide":"")+'"><label>'+esc(label)+'</label>'
    + '<span class="in"><input data-k="'+key+'" data-store="prop"'
    + (key === "cliente" ? ' id="campoCliente"' : '')
    + (key === "numero" ? ' id="campoNumero" readonly tabindex="-1" style="cursor:default"' : '')
    + ' value="'+esc(S.prop[key])+'" spellcheck="false"></span>'
    + (extra ? '<span class="hint">'+esc(extra)+'</span>' : '') + '</div>';
}

function viewFornecedores(c){
  var SN = [["1","Sim"],["0","N\u00e3o"]];
  var un = u(), ativo = S.fornAtivo;
  var ids = ["A","B","C"];
  var res = {};
  ids.forEach(function(id){
    var cc = compute(paramsForn(id), S.modo);
    res[id] = { c: cc, m: (S.modo === "direta" ? cc.direta : cc.co), nome: S.forn[id].nome || ("Fornecedor " + id) };
  });

  // menor custo liquido por unidade vence
  var melhor = ids[0];
  ids.forEach(function(id){ if (res[id].m.custoLiqUnit < res[melhor].m.custoLiqUnit) melhor = id; });
  var piores = ids.filter(function(id){ return id !== melhor; });

  var h = head("Comparativo de fornecedores", ctx(c));
  h += sec(null, null, "Tr\u00eas cen\u00e1rios de importa\u00e7\u00e3o com todas as vari\u00e1veis abertas. O pre\u00e7o de venda, as al\u00edquotas da sa\u00edda e o IRPJ vêm da aba Par\u00e2metros e s\u00e3o iguais nos tr\u00eas, porque o produto entregue ao cliente \u00e9 o mesmo. Modalidade em uso: " + (S.modo === "direta" ? "importa\u00e7\u00e3o direta" : "conta e ordem") + ".");

  // ---- veredito ----
  var mB = res[melhor], dif1 = res[piores[0]].m.custoLiqUnit - mB.m.custoLiqUnit,
      dif2 = res[piores[1]].m.custoLiqUnit - mB.m.custoLiqUnit;
  h += '<div class="hero"><div class="hero-main">'
    + '<span class="hero-lb">Menor custo l\u00edquido por ' + esc(un) + '</span>'
    + '<strong class="hero-v">' + esc(mB.nome) + '</strong>'
    + '<span class="hero-sub">' + money(mB.m.custoLiqUnit, 4) + ' por ' + esc(un)
    + ' \u00b7 ' + money(mB.m.custoLiq) + ' na opera\u00e7\u00e3o inteira</span></div>'
    + '<div class="hero-side">'
    + '<div><span>vs. ' + esc(res[piores[0]].nome) + '</span><strong>' + money(dif1, 4) + ' / ' + esc(un) + '</strong></div>'
    + '<div><span>vs. ' + esc(res[piores[1]].nome) + '</span><strong>' + money(dif2, 4) + ' / ' + esc(un) + '</strong></div>'
    + '<div><span>Lucro l\u00edquido no melhor</span><strong>' + money(mB.m.liquido) + '</strong></div>'
    + '</div></div>';

  // ---- tabela comparativa ----
  /* menorMelhor: true = menor vence, false = maior vence, null = nao marca.
     Linhas que crescem junto com o volume ficam neutras: mais quantidade nao
     significa melhor negocio, e marcar la confundiria a leitura. */
  function linha(rot, fn, menorMelhor, nota){
    var vals = ids.map(function(id){ return fn(res[id].c, res[id].m); });
    var alvo = (menorMelhor === null) ? null
             : (menorMelhor ? Math.min.apply(null, vals) : Math.max.apply(null, vals));
    var out = '<div class="row"><span>' + esc(rot) + (nota ? ' <em style="color:#5a6a7a;font-style:normal">' + esc(nota) + '</em>' : '') + '</span>';
    vals.forEach(function(v){
      var win = (alvo !== null && Math.abs(v - alvo) < 1e-9);
      out += '<span class="num' + (win ? ' best' : '') + '">' + fmtCel(rot, v) + '</span>';
    });
    return out + '</div>';
  }
  function fmtCel(rot, v){
    if (rot.indexOf("Margem") === 0) return perc(v);
    if (rot.indexOf("Quantidade") === 0) return qty(v) + " " + un;
    if (rot.indexOf("Peso") === 0) return brl(v, 2) + " t";
    if (rot.indexOf("por " + un) > 0 || rot.indexOf("equil\u00edbrio") > 0
        || rot.indexOf("por tonelada") > 0) return money(v, 4);
    return money(v);
  }

  h += sec("1", "Custo de nacionaliza\u00e7\u00e3o");
  h += '<div class="tbl"><div class="h"><span>Indicador</span>'
    + ids.map(function(id){ return '<span>' + esc(res[id].nome) + '</span>'; }).join('') + '</div>';
  h += linha("Quantidade total", function(c){ return c.qtd; }, null);
  h += linha("Peso total", function(c){ return c.peso; }, null);
  h += linha("Valor aduaneiro (CIF)", function(c){ return c.va; }, null);
  h += linha("Imposto de Importa\u00e7\u00e3o", function(c){ return c.ii; }, null);
  h += linha("Demais federais e taxas", function(c){ return c.subFed - c.ii; }, null);
  if (c.regime.novo) h += linha("CBS + IBS na importa\u00e7\u00e3o", function(c){ return c.ibsCbsImp; }, null);
  h += linha("ICMS-importa\u00e7\u00e3o", function(c, m){ return m.icmsImp; }, null);
  h += linha("Despesas locais", function(c, m){ return m.despLocais; }, null);
  h += linha("Custo total desembolsado", function(c, m){ return m.desembolsado; }, null);
  h += linha("Cr\u00e9ditos recuper\u00e1veis", function(c, m){ return credTotal(c, m); }, null);
  h += linha("Custo l\u00edquido da mercadoria", function(c, m){ return m.custoLiq; }, null);
  h += linha("Custo l\u00edquido por " + un, function(c, m){ return m.custoLiqUnit; }, true);
  h += linha("Custo l\u00edquido por tonelada", function(c, m){ return m.custoLiqTon; }, true);
  h += '</div>';

  h += sec("2", "Composi\u00e7\u00e3o do custo por " + un, "Cada componente dividido pela quantidade. \u00c9 aqui que d\u00e1 para comparar variavel por variavel, sem o efeito do volume de cada carga.");
  h += '<div class="tbl"><div class="h"><span>Componente</span>'
    + ids.map(function(id){ return '<span>' + esc(res[id].nome) + '</span>'; }).join('') + '</div>';
  function porUn(fn){ return function(c, m){ return c.qtd ? fn(c, m) / c.qtd : 0; }; }
  h += linha("FOB por " + un, porUn(function(c){ return c.fobBRL; }), true);
  h += linha("Frete internacional por " + un, porUn(function(c){ return c.freteBRL; }), true);
  h += linha("Seguro por " + un, porUn(function(c){ return c.seguroBRL; }), true);
  h += linha("II por " + un, porUn(function(c){ return c.ii; }), true);
  h += linha("Antidumping por " + un, porUn(function(c){ return c.antidumping; }), true);
  h += linha("Demais federais por " + un, porUn(function(c){ return c.subFed - c.ii - c.antidumping; }), true);
  h += linha("ICMS-importa\u00e7\u00e3o por " + un, porUn(function(c, m){ return m.icmsImp; }), true);
  h += linha("Despesas locais por " + un, porUn(function(c, m){ return m.despLocais; }), true);
  if (c.regime.novo) h += linha("CBS + IBS por " + un, porUn(function(c){ return c.ibsCbsImp; }), true);
  h += linha("Cr\u00e9ditos por " + un, porUn(function(c, m){ return -credTotal(c, m); }), false);
  h += linha("Custo l\u00edquido por " + un, function(c, m){ return m.custoLiqUnit; }, true);
  h += '</div>';

  h += sec("3", "Resultado ao pre\u00e7o de venda de " + money(c.preco, 4) + " por " + un);
  h += '<div class="tbl"><div class="h"><span>Indicador</span>'
    + ids.map(function(id){ return '<span>' + esc(res[id].nome) + '</span>'; }).join('') + '</div>';
  h += linha("Receita bruta", function(c){ return c.receita; }, null);
  h += linha("Impostos sobre a venda", function(c, m){ return m.impostos; }, null);
  h += linha("LAIR", function(c, m){ return m.lair; }, false);
  h += linha("Lucro l\u00edquido", function(c, m){ return m.liquido; }, false);
  h += linha("Margem l\u00edquida", function(c, m){ return m.margemLiq; }, false);
  h += linha("Ponto de equil\u00edbrio por " + un, function(c, m){ return m.be; }, true);
  h += linha("Saldo credor de ICMS", function(c, m){ return m.saldoCredorIcms; }, true);
  h += '</div>';
  h += '<p class="foot">Verde marca o melhor n\u00famero de cada linha. Quantidades diferentes entre fornecedores s\u00e3o normais: por isso a compara\u00e7\u00e3o que decide \u00e9 o custo l\u00edquido por ' + esc(un) + ', n\u00e3o o total da opera\u00e7\u00e3o.</p>';

  // ---- editor ----
  h += sec("4", "Vari\u00e1veis de cada fornecedor", "Escolha o fornecedor e edite. Cada um tem seu pr\u00f3prio c\u00e2mbio, frete, tributos e despesas.");
  h += '<div class="actions no-print"><div class="switch" id="fornSwitch">'
    + ids.map(function(id){
        return '<button data-forn="' + id + '"' + (ativo === id ? ' class="on"' : '') + '>' + esc(res[id].nome) + '</button>'; }).join('')
    + '</div>'
    + '<button class="btn alt" data-act="fornCopiar">Copiar dos Par\u00e2metros</button>'
    + '<button class="btn alt" data-act="fornAplicar">Aplicar aos Par\u00e2metros</button></div>';

  h += sec(null, "Identifica\u00e7\u00e3o e carga");
  h += '<div class="grid">'
    + ffld("nome", "Nome do fornecedor", null, {texto:true, wide:true})
    + ffld("origem", "Pa\u00eds de origem", null, {texto:true})
    + ffld("preferencia", "Prefer\u00eancia tarif\u00e1ria do acordo", "% do II", {hint:"100 = II zerado com certificado de origem"})
    + ffld("ptax", "C\u00e2mbio PTAX", "R$/US$")
    + ffld("nVolumes", "N\u00ba de cont\u00eaineres / volumes", "")
    + ffld("qtdPorVolume", "Quantidade por volume (" + un + ")", "")
    + ffld("pesoPorVolume", "Peso por volume", "t")
    + ffld("fobUnit", "FOB por " + un, "US$")
    + '</div>';
  h += sec(null, "Fretes e seguro");
  h += '<div class="grid">'
    + ffld("freteIntl", "Frete internacional por cont\u00eainer", "US$")
    + ffld("seguroPct", "Seguro internacional", "% do FOB")
    + ffld("freteNacional", "Frete nacional porto \u2192 dep\u00f3sito", "R$/cont.")
    + '</div>';
  h += sec(null, "Tributos de nacionaliza\u00e7\u00e3o");
  h += '<div class="grid">'
    + ffld("ii", "II \u2014 Imposto de Importa\u00e7\u00e3o", "%")
    + ffld("ipiImp", "IPI importa\u00e7\u00e3o", "%")
    + ffld("pisImp", "PIS-Importa\u00e7\u00e3o", "%", {hint: c.regime.novo ? "Extinto no regime escolhido" : "S\u00f3 at\u00e9 2026"})
    + ffld("cofinsImp", "COFINS-Importa\u00e7\u00e3o", "%", {hint: c.regime.novo ? "Extinto no regime escolhido" : "S\u00f3 at\u00e9 2026"})
    + ffld("adicCofins", "Adicional COFINS-Importa\u00e7\u00e3o", "%", {hint:"N\u00e3o gera cr\u00e9dito" + (c.regime.novo ? " \u00b7 Extinto no regime escolhido" : "")})
    + ffld("isImp", "Imposto Seletivo", "%", {hint:"S\u00f3 a partir de 2027 e para bens da lista do IS"})
    + ffld("afrmm", "AFRMM sobre o frete mar\u00edtimo", "%")
    + ffld("siscomex", "Taxa Siscomex/DUIMP", "R$")
    + ffld("antidumping", "Antidumping", "US$/t", {hint:"Varia por produtor e origem"})
    + ffld("icmsImp", "ICMS-importa\u00e7\u00e3o \u2014 al\u00edquota", "%")
    + ffld("icmsImpCreditavel", "ICMS-importa\u00e7\u00e3o \u00e9 credit\u00e1vel?", null, {options:SN})
    + '</div>';
  h += sec(null, "Despesas aduaneiras e locais");
  h += '<div class="grid">'
    + ffld("despachante", "Despachante aduaneiro", "R$/import.")
    + ffld("armazenagem", "Armazenagem / THC / capatazia", "R$/cont.")
    + ffld("outras", "Outras despesas", "R$/import.")
    + '</div>';
  return h;
}

function viewFontes(c){
  var itens = [
    ["Vers\u00e3o deste simulador", "v" + VERSAO + ". Se o n\u00famero aqui n\u00e3o bate com o da vers\u00e3o que voc\u00ea recebeu, o navegador est\u00e1 abrindo um arquivo antigo: baixe de novo e recarregue com Ctrl+Shift+R."],
    ["Estrutura da carga","Uma importa\u00e7\u00e3o = um produto. Informa-se n\u00ba de cont\u00eaineres, quantidade e peso por cont\u00eainer e FOB por unidade; os totais s\u00e3o calculados. Frete internacional, frete nacional e armazenagem s\u00e3o por cont\u00eainer. Siscomex, despachante e outras despesas s\u00e3o por importa\u00e7\u00e3o."],
    ["II e prefer\u00eancia de origem","A al\u00edquota cheia vem da TEC do NCM. Acordos de complementa\u00e7\u00e3o econ\u00f4mica podem reduzir ou zerar o II mediante certificado de origem. No ACE 58 (Mercosul\u2013Peru) quase todo o universo tarif\u00e1rio est\u00e1 desgravado, com exce\u00e7\u00e3o de 12 c\u00f3digos de a\u00e7\u00facar, \u00e1lcool, pneus e artefatos t\u00eaxteis. Confirmar o c\u00f3digo e a regra de origem antes de aplicar a prefer\u00eancia."],
    ["PIS/COFINS-Importação (até 2026)","Lei 10.865/2004, art. 8º. Regra geral 2,10% e 9,65% sobre o valor aduaneiro. Crédito integral no Lucro Real, art. 15. Extintos a partir de 2027 (EC 132/2023): o simulador zera estes campos quando o ano escolhido é 2027 ou posterior."],
    ["Adicional da COFINS-Importação (até 2026)","§21 do art. 8º, com o cronograma do §21-A: 0,8% em 2025 e 0,6% em 2026. Não gera crédito — art. 15, §1º-A, e STF Tema 1047. Deixa de existir junto com a COFINS em 2027."],
    ["PIS/COFINS sobre a venda (até 2026)","STF Tema 69 (RE 574.706): o ICMS destacado não compõe a base. O simulador aplica a exclusão por padrão. A partir de 2027 a venda passa a ter CBS e IBS por fora."],
    ["AFRMM","Lei 14.301/2022 \u2014 8% na navega\u00e7\u00e3o de longo curso, sobre o frete mar\u00edtimo internacional. A n\u00e3o incid\u00eancia para o Norte e Nordeste alcan\u00e7a cabotagem e navega\u00e7\u00e3o interior, n\u00e3o o longo curso."],
    ["Taxa Siscomex","Valor por DI/DUIMP. Confirmar o n\u00famero de adi\u00e7\u00f5es com o despachante."],
    ["Antidumping","Aplicado em US$ por tonelada e definido por produtor e origem. A prefer\u00eancia tarif\u00e1ria do acordo n\u00e3o afasta o direito antidumping."],
    ["ICMS importa\u00e7\u00e3o","LC 87/96, art. 13, V: base formada por valor aduaneiro, II, IPI, IOF, demais despesas aduaneiras e o pr\u00f3prio imposto, por dentro. Confirmar quais despesas locais o estado exige na base."],
    ["ICMS venda 4%","Resolu\u00e7\u00e3o do Senado 13/2012 \u2014 al\u00edquota interestadual para importado revendido sem industrializa\u00e7\u00e3o. Venda interna usa a al\u00edquota do estado."],
    ["IPI na revenda","Importador revendedor é equiparado a industrial pelo RIPI (Decreto 7.212/2010): credita na entrada e destaca na saída. A partir de 2027 as alíquotas do IPI vão a zero, salvo produtos também industrializados na Zona Franca de Manaus — campo \"Produto mantém IPI\" na aba Parâmetros."],
    ["IRPJ/CSLL","Simplifica\u00e7\u00e3o de 15% + adicional de 10% + CSLL 9%. O adicional s\u00f3 incide sobre o que exceder R$ 20 mil por m\u00eas de lucro, ent\u00e3o em opera\u00e7\u00f5es pequenas a al\u00edquota linear superestima o imposto."],
    ["Taxa da trading","A remunera\u00e7\u00e3o tem duas partes: um percentual sobre o valor aduaneiro, que acompanha o tamanho da carga, e uma taxa fixa por cont\u00eainer, multiplicada pela quantidade de volumes. Confira no contrato se a taxa fixa \u00e9 mesmo por cont\u00eainer ou por processo: em algumas tradings ela \u00e9 por DUIMP, e a\u00ed basta informar o valor total no campo e deixar apenas um volume."],
    ["Conta e ordem \u2014 enquadramento","IN RFB 1.861/2018. A trading promove o despacho em seu nome, mas a mercadoria \u00e9 do adquirente. N\u00e3o h\u00e1 compra e venda entre as duas, apenas presta\u00e7\u00e3o de servi\u00e7o."],
    ["Conta e ordem — PIS/COFINS e IBS/CBS","Até 2026: IN SRF 247/2002, art. 12, §1º, a receita bruta da importadora é apenas o valor dos serviços; Lei 10.865/2004, art. 18, os créditos de PIS/COFINS-Importação são do adquirente. A partir de 2027: na LC 214/2025 o adquirente é contribuinte do IBS/CBS na importação e a trading responde solidariamente. A trading destaca CBS/IBS sobre o seu serviço e o adquirente credita."],
    ["Conta e ordem \u2014 IPI","RIPI art. 9\u00ba, IX: o adquirente equipara-se a estabelecimento industrial. \u00c9 ele quem credita o IPI da importa\u00e7\u00e3o e destaca o IPI na sa\u00edda."],
    ["Conta e ordem \u2014 ICMS (Tema 520)","STF, ARE 665.134: o sujeito ativo do ICMS-importa\u00e7\u00e3o \u00e9 o estado do destinat\u00e1rio legal. Em conta e ordem cabe ao estado do adquirente, de modo que benef\u00edcio fiscal do estado da trading n\u00e3o se aproveita se o adquirente estiver em outra UF."],
    ["Saldo credor de ICMS","Quando o ICMS-importa\u00e7\u00e3o \u00e9 pago \u00e0 al\u00edquota interna e a revenda sai a 4% interestadual, o cr\u00e9dito de entrada supera o d\u00e9bito de sa\u00edda e forma saldo credor. N\u00e3o \u00e9 perda cont\u00e1bil, mas \u00e9 caixa imobilizado sem prazo de realiza\u00e7\u00e3o."],
    ["Dois pisos de pre\u00e7o","Ponto de equil\u00edbrio cobre custo da mercadoria, impostos e vari\u00e1veis. O pre\u00e7o m\u00ednimo cobrindo os fixos inclui as despesas dedut\u00edveis rateadas."],
    ["O que o modelo não cobre","ICMS-ST, DIFAL em venda para não contribuinte, variação cambial entre o pagamento e o registro da DUIMP, custo financeiro do adiantamento, demurrage, apólice calculada sobre CIF × 110%, split payment (recolhimento do IBS/CBS no momento do pagamento, que antecipa o caixa), prazo de ressarcimento de saldo credor de IBS/CBS e a redução dos benefícios fiscais de ICMS na transição."],
    ["Reforma tributária — regime por ano","EC 132/2023 e LC 214/2025. 2026: ano-teste, CBS 0,9% e IBS 0,1% compensados com PIS/COFINS, sem custo adicional — o simulador usa a regra antiga. 2027–2028: PIS/COFINS extintos, CBS plena, IBS 0,1% (0,05% estadual + 0,05% municipal), IPI zerado e início do Imposto Seletivo. 2029 a 2032: ICMS a 90%, 80%, 70% e 60% da alíquota, com o IBS subindo na mesma proporção. 2033: só IBS e CBS. O ano escolhido na aba Parâmetros é o do desembaraço: é ele que define o fato gerador na importação."],
    ["Alíquota da CBS em 2027","O TCU calculou a alíquota de referência em 11,3% (outubro de 2026). Em 2027 e 2028 a CBS é a referência menos 0,1 ponto percentual (LC 214, art. 347): 11,2% se a referência for mantida. O Senado tem até 15/12/2026 para fixar o percentual por resolução; sem resolução, vale o cálculo do TCU. Conferir e ajustar o campo CBS."],
    ["IBS e CBS na importação","LC 214/2025: base de cálculo = valor aduaneiro + II + Imposto Seletivo + taxas (Siscomex e outras), AFRMM e direitos antidumping, compensatórios e de salvaguarda. IPI, ICMS, ISS, o IBS e a própria CBS ficam fora da base. Cobrados por fora, no registro da DUIMP. Geram crédito integral na não cumulatividade plena, por isso saem do custo líquido."],
    ["IBS e CBS na venda","Cobrados por fora, como o IPI: o preço informado é sem esses tributos e o cliente paga o preço mais CBS e IBS. A base exclui o ICMS destacado durante a transição. Não reduzem o resultado: a empresa recolhe o débito da venda menos o crédito da importação. Por isso o ponto de equilíbrio e o preço-alvo deixam de incluir PIS/COFINS no denominador."],
    ["Impacto no preço","Um preço de 2026 já embutia PIS/COFINS por dentro. Mantido o mesmo preço em 2027, o cliente paga a mais a CBS/IBS por fora e a margem da empresa sobe. Para manter o valor final ao cliente, reduza o preço de venda; a aba Preço-alvo mostra o mínimo e o sugerido já no regime novo."],
    ["Imposto Seletivo","Incide uma vez, a partir de 2027, sobre bens prejudiciais à saúde ou ao meio ambiente da lista da LC 214/2025. Para produtos fora da lista, manter zero. O simulador usa base simplificada de valor aduaneiro mais II; confirmar a base exata se o produto estiver na lista."],
    ["ICMS na transição","A alíquota informada é multiplicada pelo fator do ano: 100% até 2028, 90% em 2029, 80% em 2030, 70% em 2031, 60% em 2032 e zero em 2033. IBS e CBS não entram na base do ICMS — confirmar com a contabilidade o tratamento no estado de desembaraço."]
  ];
  var h = head("Fontes, premissas e pontos a validar", ctx(c));
  h += sec(null, null, "Os n\u00fameros carregados s\u00e3o exemplos. Substituir pelos dados reais antes de decidir.");
  h += '<div class="src">' + itens.map(function(i){
    return '<div><b>'+esc(i[0])+'</b><p>'+esc(i[1])+'</p></div>'; }).join('') + '</div>';
  return h;
}

/* ============================ RENDER ============================ */
function render(){
  var boot = document.getElementById("boot");
  if (boot && boot.parentNode) boot.parentNode.removeChild(boot);
  atualizarNumero();
  var c = compute(S.p, S.modo);
  document.getElementById("tabs").innerHTML = TABS.map(function(t){
    return '<button data-tab="'+t[0]+'" class="'+(S.tab===t[0]?"on":"")+'">'+esc(t[1])+'</button>'; }).join("");
  var v = { resumo:viewResumo, parametros:viewParametros, nacionalizacao:viewNacionalizacao,
            venda:viewVenda, contaordem:viewContaOrdem, precoalvo:viewPrecoAlvo,
            fornecedores:viewFornecedores, demonstrativo:viewDemonstrativo,
            fontes:viewFontes }[S.tab];
  document.getElementById("sheet").innerHTML = v(c);
  var m = M(c), un = u();
  document.getElementById("kpis").innerHTML =
      kpi("Custo l\u00edquido / "+un, money(m.custoLiqUnit,4))
    + kpi("Pre\u00e7o de venda / "+un, money(c.preco,4))
    + kpi("Margem l\u00edquida", perc(m.margemLiq))
    + kpi("Lucro l\u00edquido", money(m.liquido))
    + '<div class="mode">'+(S.modo==="direta"?"Direta":"Conta e ordem")+' \u00b7 v'+VERSAO+'</div>';
  document.querySelectorAll("#modeSwitch button").forEach(function(b){
    b.className = (b.getAttribute("data-mode")===S.modo) ? "on" : ""; });
  save();
}
function kpi(l,v){ return '<div><span>'+esc(l)+'</span><strong>'+v+'</strong></div>'; }

/* ============================ EVENTOS ============================ */
document.addEventListener("click", function(e){
  var t = e.target.closest ? e.target.closest("button") : null;
  if (!t) return;
  if (t.hasAttribute("data-tab")){ S.tab = t.getAttribute("data-tab"); render(); window.scrollTo(0,0); return; }
  if (t.hasAttribute("data-mode")){ S.modo = t.getAttribute("data-mode"); render(); return; }
  if (t.hasAttribute("data-ver")){ S.versaoCliente = (t.getAttribute("data-ver")==="cliente"); render(); return; }
  if (t.hasAttribute("data-forn")){ S.fornAtivo = t.getAttribute("data-forn"); render(); return; }
  if (t.getAttribute("data-act") === "fornCopiar"){
    var alvo = S.forn[S.fornAtivo];
    for (var i = 0; i < FORN_KEYS.length; i++){
      var k = FORN_KEYS[i];
      if (k !== "nome" && S.p[k] !== undefined) alvo[k] = S.p[k];
    }
    render(); return;
  }
  if (t.getAttribute("data-act") === "fornAplicar"){
    if (confirm("Levar as vari\u00e1veis de " + (S.forn[S.fornAtivo].nome || S.fornAtivo) + " para a aba Par\u00e2metros?")){
      var de = S.forn[S.fornAtivo];
      for (var j = 0; j < FORN_KEYS.length; j++){
        var kk = FORN_KEYS[j];
        if (kk !== "nome" && de[kk] !== undefined) S.p[kk] = de[kk];
      }
      S.tab = "parametros"; render(); window.scrollTo(0,0);
    }
    return;
  }
  if (t.id === "btnReset"){
    if (confirm("Restaurar todos os par\u00e2metros para os valores padr\u00e3o?")){
      S.p = Object.assign({}, DEFAULTS); render(); }
    return; }
  if (t.getAttribute("data-act") === "irContaOrdem"){ S.modo = "co"; render(); window.scrollTo(0,0); return; }
  if (t.getAttribute("data-act") === "novaProposta"){
    S.prop.data = hojeBR();
    S.prop.numero = proximoLivre();
    render(); return;
  }
  if (t.getAttribute("data-act") === "verHistorico"){ S.verHistorico = !S.verHistorico; render(); return; }
  if (t.getAttribute("data-act") === "pdfCliente"){ imprimirVersao(true); return; }
  if (t.getAttribute("data-act") === "pdfInterna"){ imprimirVersao(false); return; }
  if (t.id === "btnCopy"){ copyDoc(); return; }
});
document.addEventListener("input", function(e){
  var el = e.target;
  if (!el.hasAttribute || !el.hasAttribute("data-k")) return;
  var store = storeOf(el.getAttribute("data-store"));
  var chave = el.getAttribute("data-k");
  if (el.hasAttribute("data-num")){
    // guarda ja arredondado a precisao do campo: a forma canonica nunca fica ambigua
    var dn = parseInt(el.getAttribute("data-num"), 10);
    store[chave] = String(Number(parseField(el.value, dn).toFixed(dn)));
  } else {
    store[chave] = el.value;
  }
  if (el.tagName === "SELECT") { render(); return; }
  softRefresh();
});
document.addEventListener("blur", function(e){
  var el = e.target;
  if (!el.hasAttribute || !el.hasAttribute("data-num")) return;
  var d = parseInt(el.getAttribute("data-num"), 10);
  el.value = fmtNum(storeOf(el.getAttribute("data-store"))[el.getAttribute("data-k")], d);
  if (refreshTimer !== null) softRefresh(true);
}, true);

var refreshTimer = null;
function softRefresh(imediato){
  clearTimeout(refreshTimer);
  function atualizar(){
    refreshTimer = null;
    atualizarNumero();
    var cn = document.getElementById("campoNumero");
    if (cn) cn.value = S.prop.numero;
    var c = compute(S.p, S.modo), m = M(c), un = u();
    document.getElementById("kpis").innerHTML =
        kpi("Custo l\u00edquido / "+un, money(m.custoLiqUnit,4))
      + kpi("Pre\u00e7o de venda / "+un, money(c.preco,4))
      + kpi("Margem l\u00edquida", perc(m.margemLiq))
      + kpi("Lucro l\u00edquido", money(m.liquido))
      + '<div class="mode">'+(S.modo==="direta"?"Direta":"Conta e ordem")+' \u00b7 v'+VERSAO+'</div>';
    var cb = document.getElementById("calcbar");
    if (cb){ var box = document.createElement("div"); box.innerHTML = calcbarHTML(c);
             cb.parentNode.replaceChild(box.firstChild, cb); }
    if (S.tab === "fornecedores"){
      var ativo = document.activeElement;
      var chave = ativo && ativo.getAttribute("data-k");
      var editando = chave && ativo.getAttribute("data-store") === "forn";
      var valor = editando ? ativo.value : "";
      var inicio = editando ? ativo.selectionStart : null;
      var fim = editando ? ativo.selectionEnd : null;
      render();
      if (editando){
        var novo = document.querySelector('[data-store="forn"][data-k="'+chave+'"]');
        if (novo){
          novo.value = valor;
          novo.focus({preventScroll:true});
          if (inicio !== null) novo.setSelectionRange(inicio, fim);
        }
      }
      return;
    }
    if (S.tab === "demonstrativo"){
      var old = document.getElementById("doc");
      if (old){ var wrap = document.createElement("div"); wrap.innerHTML = docHTML(c);
                old.parentNode.replaceChild(wrap.firstChild, old); }
    }
    save();
  }
  if (imediato) atualizar();
  else refreshTimer = setTimeout(atualizar, 250);
}

/* ---------------------- IMPRESSAO ---------------------- */
/* O navegador usa o titulo da pagina como nome do arquivo PDF. */
function nomeArquivoDoc(){
  var partes = [S.versaoCliente ? "Proposta" : "Demonstrativo-interno",
                String(S.prop.numero || "").replace(/[\/\\]/g, "-")];
  if (S.prop.cliente) partes.push(String(S.prop.cliente).replace(/[^\w\u00C0-\u017F]+/g, "-").slice(0, 40));
  return partes.filter(Boolean).join("_").replace(/-+/g, "-").replace(/_+/g, "_");
}

/* Imprime a propria pagina. A folha de estilo de impressao esconde tudo
   menos o documento. Abrir janela nova era fragil: bloqueador de pop-up
   cancelava sem avisar. */
/* Imprime a versao pedida, independentemente da que esta na tela,
   e devolve a tela ao estado anterior. */
function imprimirVersao(cliente){
  function preparar(){
    var antes = S.versaoCliente;
    S.versaoCliente = cliente;
    registrarProposta(compute(S.p, S.modo));
    render();
    printDoc(function(){
      if (antes !== cliente){ S.versaoCliente = antes; render(); }
    });
  }
  // Serializa a leitura e a gravação do sequencial entre abas da mesma origem.
  if (navigator.locks) return navigator.locks.request("epic_num", preparar);
  preparar();
}

function printDoc(aoTerminar){
  var titulo = document.title;
  document.title = nomeArquivoDoc();
  document.body.classList.add("imprimindo");
  function restaurar(){
    document.body.classList.remove("imprimindo");
    document.title = titulo;
    if (window.removeEventListener) window.removeEventListener("afterprint", restaurar);
    if (typeof aoTerminar === "function"){ var fn = aoTerminar; aoTerminar = null; fn(); }
  }
  if (window.addEventListener) window.addEventListener("afterprint", restaurar);
  setTimeout(function(){
    try { window.print(); } catch(e){}
    setTimeout(restaurar, 1500);   // navegadores que nao disparam afterprint
  }, 60);
}

function copyDoc(){
  var c = compute(S.p, S.modo), p = S.p, pr = S.prop, un = u();
  var linhas = [
    "PROPOSTA COMERCIAL N\u00ba " + pr.numero,
    pr.emitente + (pr.emitenteCnpj ? " \u2014 CNPJ " + pr.emitenteCnpj : ""),
    "Cliente: " + (pr.cliente || "\u2014") + (pr.cnpj ? "   CNPJ: " + pr.cnpj : ""),
    "Data: " + pr.data + "   Validade: " + pr.validade, "",
    "Produto: " + p.produto + "   NCM: " + p.ncm + "   Origem: " + p.origem,
    "C\u00e2mbio PTAX: R$ " + brl(c.ptax, 4) + " por US$ 1,00",
    "Quantidade: " + qty(c.qtd) + " " + un + " (" + qty(c.nVol) + " cont\u00eainer(es))",
    "Porto de destino: " + pr.porto, "",
    "Pre\u00e7o unit\u00e1rio " + rotSem(c) + ": " + money(c.preco,4) + " por " + un,
  ];
  var R = c.regime, mm = M(c);
  if (R.ipi || c.ipiNF > 0) linhas.push("IPI (" + brl(num(p.ipiSaida),2) + "%): " + money(c.ipiNF));
  if (R.novo){
    linhas.push("CBS (" + perc(R.aliqCbs) + ", por fora): " + money(mm.cbsVenda));
    linhas.push("IBS (" + perc(R.aliqIbs) + ", por fora): " + money(mm.ibsVenda));
  }
  linhas.push("Pre\u00e7o unit\u00e1rio " + rotPorFora(c) + ": " + money(c.qtd? c.totalCliente/c.qtd : 0, 4));
  var servT = (S.modo === "co" && !c.tradingCli) ? c.co.servicoTrading : 0;
  var porForaT = c.freteClienteTotal + ((S.modo === "co" && c.tradingCli) ? c.servicoTradingTotal : 0);
  if (servT > 0){
    linhas.push("Taxa de servi\u00e7o da trading: " + money(servT));
    linhas.push("Taxa da trading por " + un + ": " + money(c.qtd ? servT / c.qtd : 0, 4));
    linhas.push("VALOR TOTAL DA OPERA\u00c7\u00c3O: " + money(c.totalCliente + servT));
    linhas.push("Custo unit\u00e1rio total, " + rotPorFora(c) + " e taxa: "
                + money(c.qtd ? (c.totalCliente + servT) / c.qtd : 0, 4) + " por " + un);
  } else {
    linhas.push("VALOR TOTAL: " + money(c.totalCliente));
  }
  if (porForaT > 0){
    linhas.push("");
    linhas.push("PAGO POR VOC\u00ca DIRETAMENTE, FORA DA NOTA FISCAL:");
    if (S.modo === "co" && c.tradingCli)
      linhas.push("  Taxa de servi\u00e7o da trading: " + money(c.servicoTradingTotal)
                  + "  (" + money(c.qtd ? c.servicoTradingTotal / c.qtd : 0, 4) + " por " + un + ")");
    if (c.freteClienteTotal > 0)
      linhas.push("  Frete porto \u2192 seu endere\u00e7o: " + money(c.freteClienteTotal)
                  + "  (" + money(c.freteClienteUnit, 4) + " por " + un + ")");
    linhas.push("  Subtotal: " + money(porForaT));
    linhas.push("DESEMBOLSO TOTAL DA OPERA\u00c7\u00c3O: " + money(c.totalCliente + servT + porForaT));
    linhas.push("Custo total por " + un + " posto no seu endere\u00e7o: "
                + money(c.qtd ? (c.totalCliente + servT + porForaT) / c.qtd : 0, 4));
  }
  linhas.push("");
  linhas.push("Prazo de entrega: " + pr.prazo);
  linhas.push("Condi\u00e7\u00f5es de pagamento: " + pr.pagamento);
  if (pr.contato) linhas.push("Contato: " + pr.contato);
  linhas.push("Regime tribut\u00e1rio considerado: " + nomeRegime(R));
  if (pr.obs) linhas.push("", "Observa\u00e7\u00f5es: " + pr.obs);
  var txt = linhas.join("\n");
  var msg = document.getElementById("copyMsg");
  function ok(){ if (msg) msg.textContent = "Demonstrativo copiado para a \u00e1rea de transfer\u00eancia."; }
  function fail(){ if (msg) msg.textContent = "N\u00e3o foi poss\u00edvel copiar automaticamente. Use o bot\u00e3o de imprimir."; }
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(ok, fallback);
  } else { fallback(); }
  function fallback(){
    try{
      var ta = document.createElement("textarea");
      ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      var done = document.execCommand("copy");
      document.body.removeChild(ta);
      done ? ok() : fail();
    }catch(err){ fail(); }
  }
}

/* aplica a logo nos elementos da casca, evitando duplicar a imagem no build */
(function(){
  var b = document.getElementById("brandLogo"); if (b) b.src = LOGO_LIGHT;
  var f = document.getElementById("favicon");   if (f) f.href = LOGO_DARK;

  if (!S.prop.data) S.prop.data = hojeBR();
  if (!S.prop.numeroLegado && /^\d+\/\d{4}$/.test(S.prop.numero)){
    S.prop.numeroLegado = S.prop.numero;
  }
  // outra aba emitiu uma proposta: atualiza o contador e o n\u00famero desta
  window.addEventListener("storage", function(ev){
    if (ev.key !== "epic_num") return;
    sincronizarNum();
    if (S.tab !== "demonstrativo") return;
    S.semSalvar = true; try { render(); } finally { S.semSalvar = false; }
  });
})();

render();
