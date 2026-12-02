# Código-fonte — Simulador de Importação EPIC

Aplicação web estática, sem framework, backend ou dependências de terceiros em
execução. O navegador carrega HTML, CSS, JavaScript e imagens; os dados ficam no
`localStorage` da própria origem. O `build.py` reúne os arquivos em um HTML único
para publicação.

## Estrutura

```text
epic-simulador/
├── index.html                 página de desenvolvimento
├── css/styles.css             interface e impressão
├── js/app.js                  estado, cálculo, telas e eventos
├── img/                       logos usadas pela interface
├── build.py                   gera a distribuição autossuficiente
├── tests/                     regressão, build e navegador
├── REVISAO.md                 revisão técnica e pontos pendentes
└── dist/
    ├── index.html             arquivo de produção
    ├── index.html.gz          cópia comprimida de index.html
    └── epic-simulador.html    cópia idêntica para uso local
```

Não edite os arquivos de `dist/`: eles são sobrescritos pelo build. Trabalhe em
`index.html`, `css/styles.css` e `js/app.js`.

## Executar localmente no VS Code

Abra esta pasta no VS Code, escolha **Terminal → Novo Terminal** e execute:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Abra `http://127.0.0.1:8000` e use `Ctrl+C` para encerrar o servidor. No Windows,
`py` pode substituir `python`; em outros sistemas, pode ser necessário usar
`python3`. Não é necessário instalar npm, extensão ou servidor de aplicação.

Use sempre o mesmo endereço e porta. O armazenamento do navegador é separado por
origem: `localhost`, `127.0.0.1`, outras portas, outro domínio e `file://` não
compartilham os mesmos dados. As chaves usadas atualmente são:

- `epic_params`: parâmetros da simulação;
- `epic_prop`: dados da proposta;
- `epic_forn`: cenários dos três fornecedores;
- `epic_num`: sequencial e histórico de propostas.

O simulador não envia esses dados pela rede. PDF e cópia em texto continuam
disponíveis no navegador. Não existe importação ou exportação local de arquivos de
dados nesta versão.

Ao abrir uma simulação salva sem ano de apuração, o simulador seleciona 2026
para manter os cálculos anteriores. Simulações novas começam em 2027. Um ano já
salvo é preservado e pode ser alterado em **Parâmetros**. O histórico das
propostas em formato `NNN/AAAA` continua disponível. O número de um rascunho
nesse formato fica em `numeroLegado` nos dados da proposta.

## Gerar a versão de produção

```powershell
python build.py
```

O comando gera duas cópias idênticas em HTML e uma cópia comprimida:

- `dist/index.html`: entrada para hospedagem;
- `dist/epic-simulador.html`: versão conveniente para abrir diretamente.
- `dist/index.html.gz`: conteúdo idêntico ao de `dist/index.html` após descompressão.

CSS, JavaScript e logos ficam embutidos. O resultado não faz requisições externas
e também funciona aberto diretamente por `file://`, embora um servidor local seja
mais confiável para persistência.

## Publicação estática

Use `dist/` como diretório de saída e `dist/index.html` como arquivo inicial.

- Vercel: mantenha o preset `Other`, a raiz `./`, o comando `python3 build.py`
  e o diretório de saída `dist`. A entrada publicada é `dist/index.html`.
- Cloudflare Pages: configure `python3 build.py` e use `dist` como diretório
  de publicação.
- GitHub Pages: publique o conteúdo de `dist` na raiz da origem configurada para o
  Pages. O `index.html` deve ficar na raiz publicada.

Não há rotas de servidor, variáveis secretas ou serviços externos obrigatórios.

## Organização do JavaScript

| Bloco | Responsabilidade |
|---|---|
| `DEFAULTS`, `PROP_DEF`, `NUMF`, `S` | padrões, precisão e estado da aplicação |
| `load`, `save`, `carregarNum`, `salvarNum` | persistência no navegador |
| `num`, `brl`, `money`, `perc` | conversão e formatação em pt-BR |
| `regime(p)`, `compute(p, modo)` | regime por ano e motor de cálculo usado por todas as telas |
| `sec`, `row`, `fld`, `head` | geradores de HTML reutilizados |
| `viewResumo` … `viewFontes` | conteúdo das nove abas |
| `FORN_KEYS`, `paramsForn` | cenários e comparação de fornecedores |
| `docHTML` | demonstrativos do cliente e interno |
| `render`, `softRefresh` | atualização da tela e indicadores |
| `printDoc`, `copyDoc` | impressão/PDF e cópia em texto |

As fórmulas ficam em `compute()`. Os fornecedores usam esse mesmo motor,
com Imposto Seletivo configurável por fornecedor. Campos numéricos devem
constar em `NUMF`, que define a precisão usada na edição. Em campos de até duas
casas, `1.650` digitado representa 1650. Na leitura dos valores canônicos já
armazenados, o ponto continua representando a casa decimal.

## Ano de apuração e propostas

| Ano | PIS/COFINS | IPI | CBS e IBS | Fator do ICMS |
|---|---|---|---|---|
| 2026 | Em vigor | Em vigor | Teste compensado, fora do cálculo | 100% |
| 2027–2028 | Zerados | Zero, salvo IPI mantido | Alíquotas configuráveis | 100% |
| 2029–2032 | Zerados | Zero, salvo IPI mantido | Alíquotas configuráveis | 90%, 80%, 70%, 60% |
| 2033 | Zerados | Zero, salvo IPI mantido | Alíquotas configuráveis | 0% |

A partir de 2027, a importação calcula IBS/CBS sobre valor aduaneiro, II, IS,
AFRMM, Siscomex e antidumping. Na venda, IBS/CBS são destacados por fora sobre
a receita menos o ICMS. A apuração mostra os créditos, o valor a recolher
ou o saldo credor. Em conta e ordem, o cálculo inclui o destaque sobre o serviço
da trading pago pela empresa e aplica o seletor de crédito de IBS/CBS.

Propostas recebem numeração `AAAA-NNN` pelo ano de apuração. Até acionar o
botão de PDF, a tela mostra o próximo número livre. Se o navegador cancelar
a impressão após o acionamento, a emissão já terá sido registrada. Reimprimir a
mesma simulação mantém o número nas versões interna e de cliente. As abas da
mesma origem acompanham o contador gravado no navegador.

## Testes

Os testes de regressão, build e navegador existentes usam Python 3,
Node.js 22 ou superior e Chrome ou Edge instalado. O motor recebido tem
também uma suíte independente:

```powershell
node --test tests/app.test.cjs
node tests/motor.test.js
python -B -m unittest discover -s tests -p test_build.py -v
python build.py
node tests/browser.mjs
```

O teste de navegador abre um perfil temporário isolado, percorre as nove abas
nas duas modalidades e valida persistência, fornecedores, documentos, PDFs,
layout móvel e a versão autossuficiente. Para um navegador fora dos caminhos
usuais, defina `$env:EPIC_BROWSER = "C:\caminho\chrome.exe"`.

A suíte de interface recebida usa Playwright apenas para teste. Execute após o
build para validar a distribuição. Passe `index.html` para testar o fonte:

```powershell
python -m pip install playwright
python tests/interface.test.py
python tests/interface.test.py index.html
```

Se não houver Chrome ou Edge instalado, execute `python -m playwright install chromium`.

`tests/baseline.json` registra resultados e hashes da versão original. A regressão
compara o CSS e todos os campos históricos do motor em seis cenários migrados para
2026. A suíte recebida verifica os oito anos do seletor, as duas modalidades,
créditos, tributos, preço-alvo e numeração.

Referência de paridade em 2026: com `cofinsImp: '10,25'`, `adicCofins: '0'` e
`tema69: '0'`, o motor produz custo líquido de R$ 571.482,05 e LAIR de
R$ 260,52 na importação direta, além de R$ 566.535,02 e R$ 5.207,55 em
conta e ordem. Com os valores padrão, produz R$ 574.125,40 e R$ 55,73.

## Responsabilidade

Esta é uma ferramenta de apoio à decisão. Os resultados dependem dos parâmetros
informados e das premissas descritas na aba Fontes. Ela não substitui apuração fiscal
ou parecer contábil.
