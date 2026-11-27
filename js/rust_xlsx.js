// Reads Shannon's two spreadsheets on the phone (nothing is uploaded): a tiny .xlsx (zip + XML) reader with no libraries.
// RUST CALCULATOR.xlsx -> section sizes and drop-down lists; POLE SIZES.xlsx -> the stobie pole joist chart.

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
export async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not an .xlsx file');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const files = new Map(), td = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
    files.set(name, { method, csize, off });
    p += 46 + nl + xl + cl;
  }
  return {
    names: [...files.keys()],
    async text(name) {
      const f = files.get(name); if (!f) return null;
      const lnl = dv.getUint16(f.off + 26, true), lxl = dv.getUint16(f.off + 28, true);
      const data = u8.subarray(f.off + 30 + lnl + lxl, f.off + 30 + lnl + lxl + f.csize);
      return td.decode(f.method === 0 ? data : await inflateRaw(data));
    }
  };
}
const unx = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const attr = (tag, a) => { const m = tag.match(new RegExp('\\s' + a + '="([^"]*)"')); return m ? unx(m[1]) : null; };
const tText = x => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unx(m[1])).join('');

async function openBook(buf) {
  const z = await unzip(buf);
  const wb = await z.text('xl/workbook.xml'), rels = await z.text('xl/_rels/workbook.xml.rels');
  if (!wb) throw new Error('Not an Excel workbook');
  const relMap = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const t = relMap.get(attr(m[0], 'r:id')) || ''; return { name: attr(m[0], 'name'), path: t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '') };
  });
  const names = new Map([...wb.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)].map(m => [attr('<x ' + m[1] + '>', 'name'), unx(m[2])]));
  const ssx = await z.text('xl/sharedStrings.xml');
  const ss = ssx ? [...ssx.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => tText(m[1])) : [];
  async function sheet(name) {
    const s = sheets.find(x => x.name === name); if (!s) return null;
    const x = await z.text(s.path); const cells = new Map();
    for (const m of x.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = '<c ' + m[1] + '>', ref = attr(a, 'r'), t = attr(a, 't'), body = m[2] || '';
      const vm = body.match(/<v>([\s\S]*?)<\/v>/);
      let v = null;
      if (t === 's') v = vm ? ss[+vm[1]] : null;
      else if (t === 'inlineStr') v = tText(body);
      else if (t === 'str' || t === 'e') v = vm ? unx(vm[1]) : null;
      else if (t === 'b') v = vm ? vm[1] === '1' : null;
      else v = vm ? +vm[1] : null;
      if (v !== null && v !== '') cells.set(ref, v);
    }
    return cells;
  }
  return { sheets: sheets.map(s => s.name), names, sheet };
}
// "'data for drop down calculator'!$B$3:$B$10" -> { sheet, c1, r1, c2, r2 }
function parseRange(s) {
  const m = s.match(/^'?(.*?)'?!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/); if (!m) return null;
  return { sheet: m[1].replace(/''/g, "'"), c1: m[2], r1: +m[3], c2: m[4] || m[2], r2: +(m[5] || m[3]) };
}
const colN = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colL = n => { let s = ''; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - 1 - r) / 26; } return s; };

const CALC_SHEET = 'data for drop down calculator';
export async function readCalculator(cellsOf, names) {
  const d = await cellsOf(CALC_SHEET);
  const g = (c, r) => d.has(c + r) ? d.get(c + r) : null;
  const rows = [];
  // the INDEX/MATCH formulas look down whole columns A:L; every row with a type and size is a candidate
  let last = 0; for (const k of d.keys()) { const r = +k.replace(/^[A-Z]+/, ''); if (r > last) last = r; }
  for (let r = 3; r <= last; r++) {
    const type = g('A', r), size = g('B', r);
    if (type === null || size === null) continue;
    rows.push({ row: r, type: String(type), size: String(size), desc: g('C', r), inch: g('D', r), depth: g('E', r), width: g('F', r), flange: g('G', r), web: g('H', r), I: g('I', r), J: g('J', r), K: g('K', r), L: g('L', r) });
  }
  // Type list = unique values of the named range SteelSelection, in order (formula in R3:R6); size lists = named ranges.
  const rng = n => { const p = names.get(n) ? parseRange(names.get(n)) : null; return p && p.sheet === CALC_SHEET ? p : null; };
  const ssel = rng('SteelSelection');
  const types = [];
  if (ssel) for (let r = ssel.r1; r <= ssel.r2; r++) { const v = g(ssel.c1, r); if (v !== null && !types.includes(String(v))) types.push(String(v)); }
  const lists = {};
  for (const t of types) { const p = rng(t); lists[t] = []; if (p) for (let r = p.r1; r <= p.r2; r++) { const v = g(p.c1, r); if (v !== null) lists[t].push(String(v)); } }
  const flatBar = g('S', 4);
  if (!rows.length || !types.length) throw new Error('Couldn’t find the section sizes in this spreadsheet');
  return { types, lists, rows, flatBarLabel: flatBar };
}
export async function readPoleSizes(cells) {
  const g = (c, r) => cells.has(c + r) ? cells.get(c + r) : null;
  const flangeCols = [], webCols = [];
  for (let c = colN('J'); c <= colN('AG'); c++) { const v = g(colL(c), 3); if (typeof v === 'number') flangeCols.push(v); }
  for (let c = colN('AH'); c <= colN('AW'); c++) { const v = g(colL(c), 3); if (typeof v === 'number') webCols.push(v); }
  const rows = [];
  for (let r = 5; r <= 400; r++) {
    const name = g('A', r); if (name === null) continue;
    if (typeof g('H', r) !== 'number' && typeof g('I', r) !== 'number') continue;
    rows.push({ row: r, name: String(name), shape1: g('B', r), shape2: g('C', r), inch: g('D', r), depth: g('E', r), inner: g('F', r), width: g('G', r), flange: g('H', r), web: g('I', r) });
  }
  if (!rows.length) throw new Error('Couldn’t find the pole sizes in this spreadsheet');
  return { title: g('A', 1), source: g('A', 53), flangeMM: flangeCols, webMM: webCols, rows };
}
// Reads one picked file and says which of the two it is.
export async function readWorkbook(buf) {
  const b = await openBook(buf);
  if (b.sheets.includes(CALC_SHEET)) return { kind: 'calc', calc: await readCalculator(n => b.sheet(n), b.names) };
  for (const s of b.sheets) {
    const c = await b.sheet(s);
    if (c && /stobie pole/i.test(String(c.get('A1') || '')) && /flange steel loss/i.test(String(c.get('J1') || ''))) return { kind: 'poles', poles: await readPoleSizes(c) };
  }
  throw new Error('This isn’t the rust calculator or the pole sizes spreadsheet');
}
