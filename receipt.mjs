// Elektronická účtenka – dekódování a vykreslení (formát v1, viz FORMAT.md).
// Data z odkazu jsou nedůvěryhodná: vše se vkládá jen přes textContent, nikdy přes innerHTML.
// Modul běží v prohlížeči i v Node (testy); kód pracující s DOM se spouští jen v prohlížeči.

export const VERSION = '1';
const MAX_PAYLOAD_CHARS = 8000; // URL z pokladny má do ~1 200 znaků
const MAX_JSON_BYTES = 64 * 1024; // ochrana proti „kompresní bombě“
const NBSP = ' ';

export class ReceiptError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code; // 'unsupported' | 'corrupt' | 'version'
  }
}

// ---------- base64url ----------

function bytesToBase64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlToBytes(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) {
    throw new ReceiptError('corrupt', 'neplatné base64url');
  }
  let b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- komprese ----------

export function isSupported() {
  return typeof DecompressionStream === 'function' && typeof TextDecoder === 'function';
}

async function readAll(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      try { await reader.cancel(); } catch { /* nic */ }
      throw new ReceiptError('corrupt', 'příliš velká data');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.length; }
  return out;
}

/** JSON objekt → payload `1.<base64url(deflate-raw(UTF-8 JSON))>` */
export async function encode(receipt) {
  const json = new TextEncoder().encode(JSON.stringify(receipt));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = await readAll(stream, Infinity);
  return VERSION + '.' + bytesToBase64url(bytes);
}

/** payload → surový JSON objekt (bez kontroly obsahu). Vyhazuje ReceiptError. */
export async function decodeRaw(payload) {
  if (!isSupported()) throw new ReceiptError('unsupported');
  if (typeof payload !== 'string') throw new ReceiptError('corrupt');
  const text = payload.trim();
  if (text.length === 0 || text.length > MAX_PAYLOAD_CHARS) throw new ReceiptError('corrupt');
  const dot = text.indexOf('.');
  if (dot < 1) throw new ReceiptError('corrupt', 'chybí verze');
  const version = text.slice(0, dot);
  if (!/^\d+$/.test(version)) throw new ReceiptError('corrupt', 'neplatná verze');
  if (version !== VERSION) throw new ReceiptError('version', 'neznámá verze ' + version);
  const bytes = base64urlToBytes(text.slice(dot + 1));
  let jsonBytes;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    jsonBytes = await readAll(stream, MAX_JSON_BYTES);
  } catch (e) {
    if (e instanceof ReceiptError) throw e;
    throw new ReceiptError('corrupt', 'nelze rozbalit');
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes));
  } catch {
    throw new ReceiptError('corrupt', 'neplatný JSON');
  }
}

// ---------- kontrola obsahu ----------

const isStr = (v) => typeof v === 'string';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const optStr = (v) => (isStr(v) && v.trim() !== '' ? v : '');

function bad(why) { throw new ReceiptError('corrupt', why); }

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/** Ověří typy a vrátí očištěný model účtenky. Neznámé klíče ignoruje. */
export function validate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('není objekt');

  if (!Array.isArray(raw.s)) bad('s');
  const seller = {
    name: optStr(raw.s[0]),
    ico: optStr(raw.s[1]),
    address: optStr(raw.s[2]),
  };

  if (!isStr(raw.t) || !ISO_RE.test(raw.t)) bad('t');
  const n = isStr(raw.n) ? raw.n : isNum(raw.n) ? String(raw.n) : bad('n');

  if (!Array.isArray(raw.i)) bad('i');
  const items = raw.i.map((it) => {
    if (!Array.isArray(it) || !isStr(it[0]) || !isNum(it[1]) || !isNum(it[2])) bad('položka');
    return { name: it[0], qty: it[1], price: it[2], total: it[1] * it[2] };
  });

  if (!isNum(raw.l) || !isNum(raw.c)) bad('l/c');
  if (raw.p !== 'h' && raw.p !== 'c') bad('p');

  let eet = null;
  if (raw.e !== undefined && raw.e !== null) {
    const e = raw.e;
    if (!Array.isArray(e) || !isStr(e[0])) bad('e');
    eet = {
      pok: e[0],
      dic: isStr(e[1]) ? e[1] : '',
      provozovna: isStr(e[2]) || isNum(e[2]) ? String(e[2]) : '',
      pokladna: isStr(e[3]) || isNum(e[3]) ? String(e[3]) : '',
    };
  }

  return {
    seller,
    time: raw.t,
    number: n,
    place: optStr(raw.m),
    items,
    listTotal: raw.l,
    paid: raw.c,
    discountText: optStr(raw.d),
    payment: raw.p,
    eet,
  };
}

/** payload → ověřený model účtenky (to, co používá stránka). */
export async function decode(payload) {
  return validate(await decodeRaw(payload));
}

// ---------- formátování ----------

/** Číslo po česku: mezery (nezlomitelné) po tisících, desetinná čárka, znaménko „−“. */
export function formatNumber(value) {
  const neg = value < 0;
  const abs = Math.abs(value);
  const rounded = Math.round(abs * 100) / 100;
  let [int, frac] = String(rounded).split('.');
  if (/e/i.test(int)) int = rounded.toFixed(0);
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  let out = frac ? int + ',' + (frac.length === 1 ? frac + '0' : frac) : int;
  if (neg && rounded !== 0) out = '−' + out;
  return out;
}

/** 1230 → „1 230 Kč“ (s nezlomitelnými mezerami) */
export function formatMoney(value) {
  return formatNumber(value) + NBSP + 'Kč';
}

/** Množství: celé číslo bez desetin, jinak s čárkou. */
export function formatQty(value) {
  if (Number.isInteger(value)) return formatNumber(value);
  return String(Math.round(value * 1000) / 1000).replace('.', ',').replace('-', '−');
}

/**
 * „2026-12-02T14:35:00+01:00“ → „2. 12. 2026 14:35“.
 * Bere čas tak, jak je zapsán (místní čas prodeje), ne podle časové zóny telefonu.
 */
export function formatDateTime(iso) {
  const m = ISO_RE.exec(iso);
  if (!m) return iso;
  const [, y, mo, d, h, mi] = m;
  return `${Number(d)}.${NBSP}${Number(mo)}.${NBSP}${y} ${h}:${mi}`;
}

export function paymentLabel(p) {
  return p === 'h' ? 'Hotovost' : 'Kartou / QR platbou';
}

// ---------- vykreslení (DOM, jen textContent) ----------

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function row(doc, label, value, className) {
  const r = el(doc, 'div', 'row' + (className ? ' ' + className : ''));
  r.appendChild(el(doc, 'span', 'row-label', label));
  r.appendChild(el(doc, 'span', 'row-value', value));
  return r;
}

/** Sestaví DOM účtenky z ověřeného modelu. Vrací kořenový element (bez vložení do stránky). */
export function renderReceipt(doc, r) {
  const root = el(doc, 'article', 'receipt');
  root.setAttribute('aria-label', 'Doklad o prodeji');

  // Hlavička – prodávající
  const head = el(doc, 'header', 'seller');
  head.appendChild(el(doc, 'h1', 'seller-name', r.seller.name || 'Prodávající'));
  if (r.seller.ico) head.appendChild(el(doc, 'p', 'seller-line', 'IČO: ' + r.seller.ico));
  if (r.seller.address) head.appendChild(el(doc, 'p', 'seller-line', r.seller.address));
  root.appendChild(head);

  // Údaje o dokladu
  const meta = el(doc, 'section', 'meta');
  meta.appendChild(el(doc, 'h2', 'doc-title', 'Doklad o prodeji č.' + NBSP + r.number));
  const when = el(doc, 'p', 'meta-line');
  const time = el(doc, 'time', null, formatDateTime(r.time));
  time.setAttribute('datetime', r.time);
  when.appendChild(time);
  meta.appendChild(when);
  if (r.place) meta.appendChild(el(doc, 'p', 'meta-line', r.place));
  root.appendChild(meta);

  // Položky
  const table = el(doc, 'table', 'items');
  const caption = el(doc, 'caption', 'sr-only', 'Položky');
  table.appendChild(caption);
  const thead = el(doc, 'thead');
  const hr = el(doc, 'tr');
  hr.appendChild(el(doc, 'th', 'col-name', 'Položka'));
  hr.appendChild(el(doc, 'th', 'col-total', 'Celkem'));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el(doc, 'tbody');
  for (const it of r.items) {
    const tr = el(doc, 'tr');
    const name = el(doc, 'td', 'col-name');
    name.appendChild(el(doc, 'span', 'item-name', it.name));
    name.appendChild(el(doc, 'span', 'item-qty', formatQty(it.qty) + NBSP + '×' + NBSP + formatMoney(it.price)));
    tr.appendChild(name);
    tr.appendChild(el(doc, 'td', 'col-total', formatMoney(it.total)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  root.appendChild(table);

  // Součty
  const sums = el(doc, 'section', 'sums');
  const discount = r.listTotal - r.paid;
  if (Math.abs(discount) >= 0.005) {
    sums.appendChild(row(doc, 'Součet podle ceníku', formatMoney(r.listTotal)));
    const label = discount > 0 ? 'Sleva' : 'Příplatek';
    const value = discount > 0 ? formatMoney(-discount) : '+' + formatMoney(-discount);
    const dr = row(doc, label, value, 'discount');
    if (r.discountText) dr.firstChild.appendChild(el(doc, 'span', 'discount-text', r.discountText));
    sums.appendChild(dr);
  }
  const total = el(doc, 'div', 'total');
  total.appendChild(el(doc, 'span', 'total-label', 'Celkem zaplaceno'));
  total.appendChild(el(doc, 'span', 'total-value', formatMoney(r.paid)));
  sums.appendChild(total);
  sums.appendChild(row(doc, 'Platba', paymentLabel(r.payment)));
  root.appendChild(sums);

  // EET
  if (r.eet) {
    const eet = el(doc, 'section', 'eet');
    eet.appendChild(el(doc, 'h3', 'eet-title', 'Tržba evidována v EET'));
    const dl = el(doc, 'dl', 'eet-list');
    const add = (k, v) => {
      if (!v) return;
      dl.appendChild(el(doc, 'dt', null, k));
      dl.appendChild(el(doc, 'dd', k === 'POK' ? 'mono' : null, v));
    };
    add('POK', r.eet.pok);
    add('DIČ', r.eet.dic);
    add('Provozovna', r.eet.provozovna);
    add('Pokladna', r.eet.pokladna);
    eet.appendChild(dl);
    root.appendChild(eet);
  }

  root.appendChild(el(doc, 'p', 'note',
    'Elektronický doklad. Údaje jsou jen v tomto odkazu – nikde se neukládají.'));
  return root;
}

// ---------- stránka ----------

const MESSAGES = {
  corrupt: ['Neplatný odkaz', 'Účtenku se nepodařilo načíst – odkaz je neúplný nebo poškozený.'],
  version: ['Neplatný odkaz', 'Účtenku se nepodařilo načíst – odkaz je neúplný nebo poškozený. Pokud je odkaz nový, zkuste stránku obnovit.'],
  unsupported: ['Prohlížeč je příliš starý', 'Tento prohlížeč neumí účtenku zobrazit. Aktualizujte prosím prohlížeč (nebo systém telefonu) a otevřete odkaz znovu.'],
};

function showMessage(doc, kind, title, text) {
  const box = el(doc, 'section', 'message ' + kind);
  box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  box.appendChild(el(doc, 'h1', 'message-title', title));
  for (const t of [].concat(text)) box.appendChild(el(doc, 'p', null, t));
  return box;
}

function landing(doc) {
  return showMessage(doc, 'info', 'Elektronická účtenka', [
    'Tato stránka zobrazuje účtenky z pokladny prodejního stánku. Účtenku otevřete naskenováním QR kódu, který vám ukáže prodávající.',
    'Údaje o nákupu jsou celé uložené jen v samotném odkazu (za znakem #). Stránka je zpracuje přímo ve vašem telefonu – nikam se neodesílají ani neukládají.',
  ]);
}

let renderSeq = 0;

async function showFromHash(win) {
  const doc = win.document;
  const main = doc.getElementById('app');
  const actions = doc.getElementById('actions');
  const seq = ++renderSeq;
  const payload = win.location.hash.replace(/^#/, '');

  let content;
  let ok = false;
  if (!payload) {
    content = landing(doc);
    doc.title = 'Elektronická účtenka';
  } else {
    try {
      const r = await decode(payload);
      if (seq !== renderSeq) return;
      content = renderReceipt(doc, r);
      ok = true;
      doc.title = 'Účtenka č. ' + r.number + (r.seller.name ? ' – ' + r.seller.name : '');
    } catch (e) {
      if (seq !== renderSeq) return;
      const code = e instanceof ReceiptError && MESSAGES[e.code] ? e.code : 'corrupt';
      const [title, text] = MESSAGES[code];
      content = showMessage(doc, 'error', title, text);
      doc.title = 'Účtenka – chyba';
    }
  }
  main.replaceChildren(content);
  main.setAttribute('aria-busy', 'false');
  actions.hidden = !ok;
}

function setStatus(doc, text) {
  const s = doc.getElementById('status');
  s.textContent = text;
  clearTimeout(setStatus.t);
  setStatus.t = setTimeout(() => { s.textContent = ''; }, 4000);
}

async function share(win) {
  const doc = win.document;
  const url = win.location.href;
  if (typeof win.navigator.share === 'function') {
    try {
      await win.navigator.share({ title: doc.title, url });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // uživatel sdílení zrušil
    }
  }
  try {
    await win.navigator.clipboard.writeText(url);
    setStatus(doc, 'Odkaz na účtenku je zkopírovaný.');
  } catch {
    setStatus(doc, 'Odkaz se nepodařilo zkopírovat – zkopírujte prosím adresu stránky ručně.');
  }
}

export function start(win) {
  const doc = win.document;
  doc.getElementById('btn-print').addEventListener('click', () => win.print());
  doc.getElementById('btn-share').addEventListener('click', () => share(win));
  win.addEventListener('hashchange', () => showFromHash(win));
  showFromHash(win);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('app')) {
  start(window);
}
