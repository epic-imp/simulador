const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8').replace(/\r\n/g, '\n');
const baseline = require('./baseline.json');
const plain = value => JSON.parse(JSON.stringify(value));

function app(initial = {}, blocked = false) {
  const data = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
  const timers = new Map();
  let timerId = 0;
  const nodes = new Map();
  const context = {
    URL, console,
    window: { addEventListener() {}, scrollTo() {} },
    document: {
      baseURI: 'http://localhost:8000/',
      getElementById(id) {
        if (id === 'boot') return null;
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', textContent: '' });
        return nodes.get(id);
      },
      querySelectorAll: () => [], addEventListener() {},
    },
    localStorage: {
      getItem(key) { if (blocked) throw Error('Storage blocked'); return data.get(key) || null; },
      setItem(key, value) { if (blocked) throw Error('Storage blocked'); data.set(key, value); },
    },
    setTimeout(fn, delay) { timers.set(++timerId, { fn, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    confirm: () => true,
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, data, timers, nodes };
}

test('CSS original permanece intacto, incluindo estilos de impressão', () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  assert.equal(hash(fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8').replace(/\r\n/g, '\n')), baseline.hashes.css);
});

function camposLegados(result, expected) {
  return Object.fromEntries(Object.entries(expected).map(([key, value]) =>
    [key, value && typeof value === 'object' ? camposLegados(result[key], value) : result[key]],
  ));
}

test('paridade de todos os resultados em seis cenarios migrados para 2026', () => {
  for (const sample of baseline.cases) {
    const { context: c } = app({ epic_params: sample.overrides });
    const params = c.S.p;
    assert.equal(params.anoApuracao, '2026');
    const result = c.compute(params);
    assert.deepEqual(camposLegados(result, sample.result), sample.result);
    assert.deepEqual([0, .15, .3].map(m => result.precoPara(m, c.pc(params.icmsVendaCO), result.co.custoLiq)), sample.precos);
  }
});

test('reabertura preserva parametros, fornecedores, proposta e historico', () => {
  const initial = {
    epic_params: { produto: 'Produto salvo', preco: '4.5678', qtdPorVolume: '1309', despachante: '1.650' },
    epic_prop: { cliente: 'Cliente salvo', numero: '099/2026', data: '15/08/2026', obs: 'Manter observação' },
    epic_forn: { B: { nome: 'Fornecedor salvo', fobUnit: '0.4321', armazenagem: '5.862' } },
    epic_num: { seq: 99, ano: 2026, historico: [{ numero: '098/2026', cliente: 'Cliente salvo' }] },
  };
  const { context: c, data } = app(initial);
  assert.equal(c.S.p.produto, initial.epic_params.produto);
  assert.equal(c.S.p.preco, initial.epic_params.preco);
  assert.equal(c.S.p.anoApuracao, '2026');
  assert.equal(c.S.p.despachante, '1.65');
  assert.equal(c.parseField('1.650', 2), 1650);
  assert.equal(c.S.prop.numero, '2026-001');
  assert.equal(c.S.prop.numeroLegado, initial.epic_prop.numero);
  assert.equal(c.S.prop.data, initial.epic_prop.data);
  assert.equal(c.S.prop.obs, initial.epic_prop.obs);
  assert.equal(c.S.forn.B.fobUnit, initial.epic_forn.B.fobUnit);
  assert.equal(c.S.forn.B.armazenagem, initial.epic_forn.B.armazenagem);
  assert.equal(c.S.forn.B.isImp, '0');
  assert.equal(c.contarDoCliente('CLIENTE SALVO'), 1);
  assert.equal(c.S.num.seq, 99);
  assert.equal(c.S.num.ano, 2026);
  assert.deepEqual(plain(c.S.num.historico), initial.epic_num.historico);
  assert.deepEqual(JSON.parse(data.get('epic_num')), initial.epic_num);
  const reloaded = app(Object.fromEntries([...data].map(([k, v]) => [k, JSON.parse(v)]))).context;
  assert.deepEqual(plain(reloaded.S.p), plain(c.S.p));
  assert.deepEqual(plain(reloaded.S.forn), plain(c.S.forn));
  assert.deepEqual(plain(reloaded.S.num), plain(c.S.num));
  assert.deepEqual(plain(reloaded.S.prop), plain(c.S.prop));
});

test('novos dados recebem padroes e armazenamento indisponivel nao impede iniciar', () => {
  for (const blocked of [false, true]) {
    const { context: c } = app({}, blocked);
    assert.equal(c.S.p.preco, '3.525');
    assert.equal(c.S.forn.A.ptax, '5.23');
    assert.equal(c.S.p.anoApuracao, '2027');
    assert.equal(c.compute(c.S.p).direta.custoLiq.toFixed(2), '571043.27');
  }
  assert.equal(app({ epic_num: { historico: 'invalid' } }).context.S.num.historico.length, 0);
  assert.equal(app({ epic_num: { historico: [null, 'invalid', { numero: '001/2026' }] } }).context.S.num.historico.length, 1);
});

test('preserva ano escolhido e reemite proposta de conta e ordem com a mesma data e número', () => {
  const { context: c, data } = app({
    epic_params: { anoApuracao: '2031', produto: 'Produto salvo', infoLegada: 'manter' },
    epic_prop: { data: '15/08/2026', modalidadeSimulacao: 'co' },
  });
  assert.equal(c.S.p.anoApuracao, '2031');
  assert.equal(c.S.p.infoLegada, 'manter');
  assert.equal(c.S.modo, 'co');
  assert.equal(c.registrarProposta(c.compute(c.S.p, c.S.modo)), true);
  c.save();
  const reloaded = app(Object.fromEntries([...data].map(([k, v]) => [k, JSON.parse(v)]))).context;
  assert.equal(reloaded.S.prop.numero, '2031-001');
  assert.equal(reloaded.S.prop.data, '15/08/2026');
  assert.equal(reloaded.S.modo, 'co');
  assert.equal(reloaded.registrarProposta(reloaded.compute(reloaded.S.p, reloaded.S.modo)), false);
});

test('aplicacao nao contem chamadas de rede e salva apenas dados locais do simulador', () => {
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b/);
  assert.doesNotMatch(source, /https?:\/\//);
  const { context: c, data } = app();
  assert.deepEqual([...data.keys()].sort(), ['epic_forn', 'epic_params', 'epic_prop']);
  c.registrarProposta(c.compute(c.S.p, c.S.modo));
  assert.deepEqual([...data.keys()].sort(), ['epic_forn', 'epic_num', 'epic_params', 'epic_prop']);
});
