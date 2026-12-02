// Spuštění: node --test   (Node 18+, má CompressionStream/DecompressionStream globálně)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encode, decode, decodeRaw, ReceiptError, renderReceipt,
  formatMoney, formatDateTime, formatQty,
} from '../receipt.mjs';

// Testovací vektor z FORMAT.md
const VECTOR = {
  s: ['Ukázkový stánek', '12345678', 'Dlouhá 1, 602 00 Brno'],
  t: '2026-12-02T14:35:00+01:00',
  n: '48213977',
  m: 'Vánoční trh Brno',
  i: [['Andílek', 2, 50], ['Hvězda', 1, 120], ['Jiné – mýdlo', 1, 30]],
  l: 250,
  c: 230,
  d: 'Akce 3 za 2',
  p: 'c',
  e: ['3c3da9f5-4ad5-42f1-a563-986a62bc079d', 'CZ8551015704', 181, 'MAC1'],
};

const NBSP = ' ';

// Minimální falešný DOM: zaznamená strom a zakáže innerHTML/outerHTML/insertAdjacentHTML.
function fakeDocument() {
  const make = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      attrs: {},
      className: '',
      textContent: '',
      get firstChild() { return this.children[0]; },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };
    for (const prop of ['innerHTML', 'outerHTML']) {
      Object.defineProperty(node, prop, { set() { throw new Error(prop + ' je zakázané'); } });
    }
    node.insertAdjacentHTML = () => { throw new Error('insertAdjacentHTML je zakázané'); };
    return node;
  };
  return { createElement: make };
}

function allText(node) {
  return [node.textContent, ...node.children.map(allText)].join(' ');
}
function find(node, pred) {
  if (pred(node)) return node;
  for (const c of node.children) { const f = find(c, pred); if (f) return f; }
  return null;
}

test('testovací vektor: JSON → payload → JSON dává totéž', async () => {
  const payload = await encode(VECTOR);
  assert.match(payload, /^1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeRaw(payload), VECTOR);
  const r = await decode(payload);
  assert.equal(r.seller.name, 'Ukázkový stánek');
  assert.equal(r.number, '48213977');
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].total, 100);
  assert.equal(r.paid, 230);
  assert.deepEqual(r.eet, {
    pok: '3c3da9f5-4ad5-42f1-a563-986a62bc079d', dic: 'CZ8551015704', provozovna: '181', pokladna: 'MAC1',
  });
});

test('vykreslení vektoru obsahuje hlavní údaje', async () => {
  const r = await decode(await encode(VECTOR));
  const root = renderReceipt(fakeDocument(), r);
  const text = allText(root);
  for (const s of [
    'Ukázkový stánek', 'IČO: 12345678', 'Dlouhá 1, 602 00 Brno',
    `Doklad o prodeji č.${NBSP}48213977`, `2.${NBSP}12.${NBSP}2026 14:35`, 'Vánoční trh Brno',
    `2${NBSP}×${NBSP}50${NBSP}Kč`, 'Součet podle ceníku', `250${NBSP}Kč`, `−20${NBSP}Kč`, 'Akce 3 za 2',
    'Celkem zaplaceno', `230${NBSP}Kč`, 'Kartou / QR platbou', 'Tržba evidována v EET', 'MAC1',
  ]) assert.ok(text.includes(s), 'chybí: ' + s);
});

test('bez slevy se součet podle ceníku ani sleva nezobrazí; bez EET ani blok EET', async () => {
  const { e, d, ...rest } = VECTOR;
  const r = await decode(await encode({ ...rest, l: 230, p: 'h' }));
  const text = allText(renderReceipt(fakeDocument(), r));
  assert.ok(!text.includes('Součet podle ceníku'));
  assert.ok(!text.includes('Sleva'));
  assert.ok(!text.includes('EET'));
  assert.ok(text.includes('Hotovost'));
});

test('escapování: název s <script> zůstane jen textem', async () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const r = await decode(await encode({ ...VECTOR, s: [evil, '', ''], i: [[evil, 1, 5]] }));
  assert.equal(r.items[0].name, evil);
  const root = renderReceipt(fakeDocument(), r); // falešný DOM by při innerHTML vyhodil chybu
  const nameNode = find(root, (n) => n.className === 'item-name');
  assert.equal(nameNode.textContent, evil);
  assert.equal(nameNode.children.length, 0);
  assert.equal(find(root, (n) => n.tagName === 'SCRIPT' || n.tagName === 'IMG'), null);
});

test('neznámé klíče se ignorují, volitelné mohou chybět', async () => {
  const { m, d, e, ...min } = VECTOR;
  const r = await decode(await encode({ ...min, zz: { cokoli: 1 }, x: [1, 2] }));
  assert.equal(r.place, '');
  assert.equal(r.discountText, '');
  assert.equal(r.eet, null);
});

test('poškozený nebo neplatný payload → ReceiptError', async () => {
  const good = await encode(VECTOR);
  const cases = [
    '', '1', '1.', 'abc', '1.!!!!', '1.AAAA', good.slice(0, good.length - 10),
    '1.' + good.slice(2).split('').reverse().join(''),
  ];
  for (const p of cases) {
    await assert.rejects(decode(p), (e) => e instanceof ReceiptError && e.code === 'corrupt', 'payload: ' + p);
  }
  await assert.rejects(decode('2.' + good.slice(2)), (e) => e.code === 'version');
});

test('špatné typy → ReceiptError corrupt', async () => {
  const bads = [
    [1, 2, 3],
    { ...VECTOR, s: 'Laser' },
    { ...VECTOR, t: 'včera' },
    { ...VECTOR, i: [['A', '2', 50]] },
    { ...VECTOR, c: '230' },
    { ...VECTOR, p: 'x' },
    { ...VECTOR, e: 'POK' },
  ];
  for (const b of bads) {
    await assert.rejects(decode(await encode(b)), (e) => e instanceof ReceiptError && e.code === 'corrupt');
  }
});

test('česká čísla a měna', () => {
  assert.equal(formatMoney(1230), `1${NBSP}230${NBSP}Kč`);
  assert.equal(formatMoney(230), `230${NBSP}Kč`);
  assert.equal(formatMoney(1234567), `1${NBSP}234${NBSP}567${NBSP}Kč`);
  assert.equal(formatMoney(0), `0${NBSP}Kč`);
  assert.equal(formatMoney(-20), `−20${NBSP}Kč`);
  assert.equal(formatMoney(12.5), `12,50${NBSP}Kč`);
  assert.equal(formatQty(2), '2');
  assert.equal(formatQty(1.5), '1,5');
});

test('datum a čas po česku (místní čas prodeje)', () => {
  assert.equal(formatDateTime('2026-12-02T14:35:00+01:00'), `2.${NBSP}12.${NBSP}2026 14:35`);
  assert.equal(formatDateTime('2026-03-09T08:05:00Z'), `9.${NBSP}3.${NBSP}2026 08:05`);
});
