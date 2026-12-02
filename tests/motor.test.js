/* Testes do motor de cálculo. Rodar na raiz do projeto:  node tests/motor.test.js
   Não depende de navegador nem de pacote externo. */
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
const corte = src.indexOf("/* ============================ RENDER");
const motor = src.slice(0, corte).replace('"use strict";', "");
const mem = {};
global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
global.window = {};
global.document = { baseURI: "file:///", querySelector: () => null, querySelectorAll: () => [],
  getElementById: () => null, addEventListener: () => {} };
(0, eval)(motor);

let ok = 0, falhas = [];
function check(nome, cond, info) { if (cond) ok++; else falhas.push(nome + (info !== undefined ? "  → " + info : "")); }
function perto(a, b, tol) { return Math.abs(a - b) <= (tol === undefined ? 0.005 : tol); }
function P(over) { return normalizar(Object.assign({}, DEFAULTS, over || {})); }
function todosFinitos(o, caminho, achados) {
  for (const k in o) {
    const v = o[k], c = caminho + "." + k;
    if (typeof v === "number" && !isFinite(v)) achados.push(c + "=" + v);
    else if (v && typeof v === "object") todosFinitos(v, c, achados);
  }
  return achados;
}

/* 1. Paridade com a planilha original e com a versão anterior (regra de 2026) */
(function () {
  const a = compute(P({ anoApuracao: "2026", cofinsImp: "10,25", adicCofins: "0", tema69: "0" }), "direta");
  check("paridade planilha — custo líquido direta", a.direta.custoLiq.toFixed(2) === "571482.05", a.direta.custoLiq);
  check("paridade planilha — LAIR direta", a.direta.lair.toFixed(2) === "260.52", a.direta.lair);
  check("paridade planilha — custo líquido c/o", a.co.custoLiq.toFixed(2) === "566535.02", a.co.custoLiq);
  check("paridade planilha — LAIR c/o", a.co.lair.toFixed(2) === "5207.55", a.co.lair);
  const b = compute(P({ anoApuracao: "2026" }), "direta");
  check("paridade padrões 2026 — custo líquido", b.direta.custoLiq.toFixed(2) === "574125.40", b.direta.custoLiq);
  check("paridade padrões 2026 — LAIR", b.direta.lair.toFixed(2) === "55.73", b.direta.lair);
  check("2026 — sem CBS/IBS", b.cbsImp === 0 && b.ibsImp === 0 && b.direta.cbsVenda === 0);
  check("2026 — total cliente = receita + IPI", perto(b.totalCliente, b.receita + b.ipiNF));
})();

/* 2. Referência do regime novo */
(function () {
  const c = compute(P({ anoApuracao: "2027" }), "direta");
  check("2027 — custo líquido", c.direta.custoLiq.toFixed(2) === "571043.27", c.direta.custoLiq);
  check("2027 — LAIR", c.direta.lair.toFixed(2) === "61663.21", c.direta.lair);
  check("2027 — total cliente", c.totalCliente.toFixed(2) === "730565.08", c.totalCliente);
  check("2027 — CBS/IBS a recolher", c.direta.ibsCbsRecolher.toFixed(2) === "8326.23", c.direta.ibsCbsRecolher);
  check("2027 — PIS/COFINS zerados", c.pisImp === 0 && c.cofinsImp === 0 && c.adicCofins === 0 && c.direta.pis === 0 && c.direta.cofins === 0);
  check("2027 — IPI zerado", c.ipiImp === 0 && c.ipiNF === 0);
})();

/* 3. Invariantes em todos os anos, modalidades e combinações */
const ANOS = ["2026", "2027", "2028", "2029", "2030", "2031", "2032", "2033"];
const CENARIOS = [
  {},
  { tradingPct: "1,2", tradingFixo: "850", nVolumes: "3", comissao: "2", freteVenda: "0,05", freteNacional: "1200" },
  { tradingPct: "1", tradingPagaCliente: "1", despesasInclusas: "1", icmsImpCOCreditavel: "0" },
  { ipiImp: "10", ipiSaida: "10", ipiMantido: "1", isImp: "5", antidumping: "120", preferencia: "100" },
  { ibsCbsCreditavel: "0", icmsImpCreditavel: "1", creditarServico: "1", tradingPct: "2", despDedutiveis: "5000" },
  { tema69: "0", ptax: "6,1", fobUnit: "0,85", preco: "6,5", cbs: "8,8", ibsUF: "17", ibsMun: "2" }
];
const FATOR = { 2026: 1, 2027: 1, 2028: 1, 2029: 0.9, 2030: 0.8, 2031: 0.7, 2032: 0.6, 2033: 0 };
let combos = 0;
ANOS.forEach(ano => CENARIOS.forEach((cen, ci) => ["direta", "co"].forEach(modo => {
  combos++;
  const p = P(Object.assign({ anoApuracao: ano }, cen));
  const c = compute(p, modo), R = c.regime, tag = ano + "/cen" + ci + "/" + modo;
  const fin = todosFinitos(c, "c", []);
  check(tag + " — tudo finito", fin.length === 0, fin.join(", "));
  check(tag + " — fator ICMS", R.fatorIcms === FATOR[ano]);
  ["direta", "co"].forEach(k => {
    const m = c[k], t = tag + " [" + k + "]";
    const desemb = c.va + c.subFed + m.icmsImp + c.ibsCbsImp + (m.ibsCbsServico || 0) + m.despLocais;
    check(t + " desembolsado = soma das partes", perto(m.desembolsado, desemb), m.desembolsado - desemb);
    const liq = m.desembolsado - credTotal(c, m);
    check(t + " custo líquido = desembolsado − créditos", perto(m.custoLiq, liq), m.custoLiq - liq);
    check(t + " total cliente = receita + IPI + CBS + IBS", perto(m.totalCliente, c.receita + c.ipiNF + m.cbsVenda + m.ibsVenda));
    check(t + " apuração IBS/CBS fecha", perto(m.ibsCbsRecolher - m.ibsCbsSaldoCredor, m.debIbsCbs - m.credIbsCbs));
    check(t + " LAIR = receita − impostos − custo − comissão − frete",
      perto(m.lair, c.receita - m.impostos - m.custoLiq - c.comissao - c.freteVendaTotal));
    check(t + " ICMS venda com fator", perto(m.icms, c.receita * m.aliqIcmsVenda));
    check(t + " base IBS/CBS venda sem ICMS", !R.novo || perto(m.baseIbsCbs, c.receita - m.icms));
    if (R.novo) {
      check(t + " sem PIS/COFINS", m.pis === 0 && m.cofins === 0 && c.pisImp === 0 && c.cofinsImp === 0);
    } else {
      check(t + " sem CBS/IBS", m.cbsVenda === 0 && m.ibsVenda === 0 && c.ibsCbsImp === 0 && (m.ibsCbsServico || 0) === 0);
    }
  });
  check(tag + " — topo segue a modalidade", perto(c.totalCliente, c[modo === "co" ? "co" : "direta"].totalCliente));
  if (R.novo) {
    check(tag + " — base IBS/CBS importação", perto(c.baseIbsCbsImp, c.va + c.ii + c.isImp + c.afrmm + c.siscomex + c.antidumping));
    check(tag + " — IPI só se mantido", (c.ipiImp === 0) === !(num(p.ipiMantido) === 1 && num(p.ipiImp) > 0));
  } else {
    check(tag + " — IS só a partir de 2027", c.isImp === 0);
  }
  // ponto de equilíbrio: vendendo exatamente nele, o LAIR é zero
  const m0 = c[modo === "co" ? "co" : "direta"];
  if (m0.be > 0) {
    const c2 = compute(Object.assign({}, p, { preco: String(m0.be) }), modo);
    check(tag + " — LAIR zero no ponto de equilíbrio", perto(c2[modo === "co" ? "co" : "direta"].lair, 0, 0.05),
      c2[modo === "co" ? "co" : "direta"].lair);
  }
  // preço-alvo: vendendo no preço sugerido, a margem operacional é a pedida
  [0.05, 0.2, 0.3].forEach(mg => {
    const pr = c.precoPara(mg, m0.aliqIcmsVenda, m0.custoLiq);
    if (pr <= 0) return;
    const c3 = compute(Object.assign({}, p, { preco: String(pr) }), modo);
    check(tag + " — preço-alvo entrega " + mg * 100 + "%", perto(c3[modo === "co" ? "co" : "direta"].margemOp, mg, 1e-6));
  });
})));

/* 4. Casos-limite: nada pode virar NaN ou Infinity */
[
  { nVolumes: "0" }, { qtdPorVolume: "0" }, { ptax: "0" }, { preco: "0" },
  { icmsVenda: "100" }, { icmsImp: "100" }, { margemAlvo: "99" }, { comissao: "100" },
  { anoApuracao: "" }, { anoApuracao: "1999" }, { anoApuracao: "2099" },
  { cbs: "" , ibsUF: "abc" }, { fobUnit: "-1" }
].forEach(over => ["2026", "2027", "2031"].forEach(ano => {
  const p = P(Object.assign({ anoApuracao: ano }, over));
  ["direta", "co"].forEach(modo => {
    const c = compute(p, modo);
    const fin = todosFinitos(c, "c", []);
    check("limite " + JSON.stringify(over) + " " + ano + " " + modo, fin.length === 0, fin.join(", "));
  });
}));
check("ano vazio cai em 2026", regime(P({ anoApuracao: "" })).ano === 2026);
check("ano 1999 cai em 2026", regime(P({ anoApuracao: "1999" })).ano === 2026);
check("ano 2099 cai em 2033", regime(P({ anoApuracao: "2099" })).ano === 2033);

/* 5. Leitura de números no padrão brasileiro (LEIA-ME) */
[["1.309", 0, 1309], ["1,309", 0, 1309], ["0.4", 2, 0.4], ["3,525", 4, 3.525], ["1.234.567", 2, 1234567],
 ["1.234,56", 2, 1234.56], ["1,234.56", 2, 1234.56], ["R$ 1.650,00", 2, 1650], ["-2,5", 2, -2.5],
 ["", 2, 0], ["abc", 2, 0], ["11,2", 4, 11.2], ["0,05", 4, 0.05], ["2027", 0, 2027],
 ["1.650", 2, 1650], ["5.862", 2, 5862], ["0.125", 2, 0.125], ["0,125", 2, 0.125], ["1,650", 2, 1.65],
 ["154.23", 2, 154.23], ["3.525", 4, 3.525], ["27.500", 3, 27.5]
].forEach(([txt, dec, esperado]) => check("parseField(" + txt + "," + dec + ")", parseField(txt, dec) === esperado, parseField(txt, dec)));
check("fmtNum 1650 → 1.650,00", fmtNum("1650", 2) === "1.650,00", fmtNum("1650", 2));
check("fmtNum ano sem milhar estranho", parseField(fmtNum("2027", 0), 0) === 2027);
for (let i = 0; i < 300; i++) {
  const dec = [0, 2, 3, 4][i % 4];
  const v = Number((Math.random() * 1e7).toFixed(dec));
  check("ida e volta " + v + "/" + dec, parseField(fmtNum(String(v), dec), dec) === v, fmtNum(String(v), dec));
}

/* 5b. Forma canônica (arredondada à precisão do campo) sobrevive a normalizar */
Object.keys(NUMF).forEach(k => {
  const dec = NUMF[k];
  [0.125, 1.125, 1650, 1.5, 12345.678, 0.0049].forEach(x => {
    const canon = String(Number(x.toFixed(dec)));
    const o = {}; o[k] = canon; normalizar(o);
    check("canônico " + k + "=" + canon, Number(o[k]) === Number(canon), o[k]);
  });
});

/* 6. Dados salvos de versão anterior não quebram */
(function () {
  mem.epic_params = JSON.stringify({ ptax: "5.5", preco: "3.9", produto: "X" });   // sem as chaves novas
  const p = loadParams();
  check("dados antigos — ano de 2026 e chaves novas preenchidas", p.anoApuracao === "2026" && p.cbs === "11.2" && p.ibsUF === "0.05");
  check("dados antigos — valores do usuário mantidos", p.ptax === "5.5" && p.produto === "X");
  const c = compute(p, "direta");
  check("dados antigos — calcula", todosFinitos(c, "c", []).length === 0);
  delete mem.epic_params;
})();

/* 7. Fornecedores: mistura de parâmetros */
(function () {
  S.p = P({}); S.forn.B.ptax = "6"; S.forn.B.isImp = "3";
  const pf = paramsForn("B");
  check("fornecedor — câmbio próprio", pf.ptax === "6");
  check("fornecedor — IS próprio", pf.isImp === "3");
  check("fornecedor — preço de venda comum", pf.preco === S.p.preco && pf.anoApuracao === S.p.anoApuracao);
  check("FORN_KEYS inclui IS", FORN_KEYS.indexOf("isImp") >= 0);
})();

/* 8. Numeração de propostas: AAAA-NNN, em ordem, nunca repetida */
(function () {
  const limpo = () => { delete mem.epic_num; S.num = carregarNum(); S.p = P({ anoApuracao: "2027" });
                        S.prop = Object.assign({}, PROP_DEF, { data: "02/12/2026" }); S.modo = "direta"; };
  limpo();
  atualizarNumero();
  check("primeiro número 2027-001", S.prop.numero === "2027-001", S.prop.numero);
  check("ver o número não gasta", S.num.seqPorAno[2027] === undefined && proximoLivre() === "2027-001");
  check("emite 2027-001", registrarProposta(compute(S.p, "direta")) === true && S.prop.numero === "2027-001");
  check("reimpressão igual mantém o número", registrarProposta(compute(S.p, "direta")) === false && S.prop.numero === "2027-001");
  atualizarNumero();
  check("sem mudança, tela segue no emitido", S.prop.numero === "2027-001");
  S.p.preco = "3.6"; atualizarNumero();
  check("mudou o preço: próximo 2027-002", S.prop.numero === "2027-002", S.prop.numero);
  S.p.preco = DEFAULTS.preco; S.p = normalizar(S.p); atualizarNumero();
  check("voltou ao original: continua no próximo livre, sem gastar", S.prop.numero === "2027-002" && S.num.seqPorAno[2027] === 1, S.prop.numero);
  S.modo = "co"; atualizarNumero();
  check("mudou a modalidade: próximo", S.prop.numero === "2027-002");
  S.modo = "direta";

  // 60 emissões com mudanças aleatórias: todas diferentes e em sequência
  limpo();
  const emitidos = [];
  for (let i = 0; i < 60; i++) {
    S.prop.cliente = "Cliente " + (i % 7); S.p.preco = String(3 + i / 100);
    if (registrarProposta(compute(S.p, "direta"))) emitidos.push(S.prop.numero);
    if (i % 5 === 0) check("reimpressão " + i + " não emite", registrarProposta(compute(S.p, "direta")) === false);
  }
  const esperado = Array.from({ length: emitidos.length }, (_, k) => "2027-" + String(k + 1).padStart(3, "0"));
  check("60 emissões em ordem e sem buraco", JSON.stringify(emitidos) === JSON.stringify(esperado), emitidos.slice(0, 5).join(","));
  check("nenhum número repetido", new Set(S.num.historico.map(x => x.numero)).size === S.num.historico.length);
  check("contador acompanha", S.num.seqPorAno[2027] === emitidos.length);

  // ano de apuração define o prefixo, com sequência própria
  S.p.anoApuracao = "2029"; atualizarNumero();
  check("ano 2029 começa em 2029-001", S.prop.numero === "2029-001", S.prop.numero);
  registrarProposta(compute(S.p, "direta"));
  S.p.anoApuracao = "2027"; S.p.preco = "9"; atualizarNumero();
  check("voltar a 2027 continua a sequência de 2027", S.prop.numero === "2027-061", S.prop.numero);

  // outra aba gravou mais adiante: esta não repete
  const disco = JSON.parse(mem.epic_num); disco.seqPorAno["2027"] = 75; mem.epic_num = JSON.stringify(disco);
  registrarProposta(compute(S.p, "direta"));
  check("outra aba emitiu até 075: esta emite 076", S.prop.numero === "2027-076", S.prop.numero);

  // contador perdido, histórico preservado: segue pelo histórico
  S.num.seqPorAno = {}; S.p.preco = "9.5"; atualizarNumero();
  check("contador zerado não repete o histórico", S.prop.numero === "2027-077", S.prop.numero);

  // backup com contador menor não faz voltar
  mesclarNum({ seqPorAno: { 2027: 3 }, historico: [] });
  check("mesclar estado antigo de outra aba não diminui", maiorEmitido(2027) === 76);
  mesclarNum({ seqPorAno: { 2027: 90 }, historico: [{ numero: "2027-090", cliente: "x" }] });
  S.p.preco = "9.6"; atualizarNumero();
  check("mesclar estado mais novo de outra aba avança", S.prop.numero === "2027-091", S.prop.numero);

  // formato antigo convive sem colisão
  mem.epic_num = JSON.stringify({ seq: 7, ano: 2026, historico: [{ numero: "007/2026", cliente: "Antigo" }] });
  S.num = carregarNum(); S.p = P({ anoApuracao: "2027" }); S.prop.numero = "007/2026"; atualizarNumero();
  check("histórico antigo preservado", S.num.historico.length === 1 && S.num.historico[0].numero === "007/2026");
  check("após o formato antigo, começa em 2027-001", S.prop.numero === "2027-001", S.prop.numero);
  delete mem.epic_num;
})();

console.log("Combinações ano × cenário × modalidade: " + combos);
console.log("Verificações aprovadas: " + ok);
if (falhas.length) {
  console.log("FALHAS (" + falhas.length + "):");
  falhas.slice(0, 60).forEach(f => console.log("  ✗ " + f));
  process.exit(1);
}
console.log("Todas as verificações passaram.");
