// Rust calculator: exact copies of the formulas in Shannon's "RUST CALCULATOR.xlsx" (five visible sheets) and the
// percentage formula in "POLE SIZES.xlsx". No section sizes are in this file: they come from the spreadsheet loaded on
// the phone (or data/rust.json in the private build). Cell references in comments are the spreadsheet's own cells.

export class XErr { constructor(code, why) { this.code = code; this.why = why; } toString() { return this.code; } }
const isErr = v => v instanceof XErr;
const DIV0 = why => new XErr('#DIV/0!', why);
const VALUE = why => new XErr('#VALUE!', why);

// What a typed cell holds in Excel: a number when it reads as one, otherwise text (ignored by AVERAGE), blank = null.
export function cellValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return raw;
  const s = String(raw).trim();
  if (!s) return null;
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? parseFloat(s) : s;
}
// Excel AVERAGE over cell references: numbers only; text and blanks are skipped; none left = #DIV/0!
export function avgCells(vals, why) {
  const n = vals.filter(v => typeof v === 'number');
  if (!n.length) return DIV0(why);
  let s = 0; for (const x of n) s += x;
  return s / n.length;
}
// Excel AVERAGE over computed arguments (each must be a number; an error passes straight through).
function avgArgs(...a) { for (const x of a) if (isErr(x)) return x; let s = 0; for (const x of a) s += x; return s / a.length; }
// arithmetic with Excel error/text rules: text operand = #VALUE!, divide by 0 or blank = #DIV/0!
function num(v, why) { if (isErr(v)) return v; if (v === null || v === undefined || v === '') return 0; if (typeof v === 'number') return v; return VALUE(why); }
function div(a, b, why) { a = num(a, why); b = num(b, why); if (isErr(a)) return a; if (isErr(b)) return b; return b === 0 ? DIV0(why) : a / b; }
function mul(a, b, why) { a = num(a, why); b = num(b, why); if (isErr(a)) return a; if (isErr(b)) return b; return a * b; }
function add(...a) { for (const x of a) if (isErr(x)) return x; return a.reduce((s, x) => s + x, 0); }

// A blank cell picked by INDEX reads as 0 in Excel (shown as 0, and dividing by it gives #DIV/0!).
// Section lookup: INDEX(col, MATCH(type&size, A:A&B:B, 0)) on 'data for drop down calculator'
export function lookup(data, type, size) {
  const r = data.rows.find(x => String(x.type) + String(x.size) === String(type) + String(size));
  return r || null;
}
// Size list for a type = the named range of that type (data validation INDIRECT(type))
export const sizesFor = (data, type) => (data.lists[type] || []);

// Input boxes for each sheet, in the spreadsheet's cells. side: L = left flange, R = right flange, W = web.
// plate: true where the sheet draws that box against the plate.
export const MODES = {
  notplated: { title: 'Not plated', sheet: 'not plated', note: 'For a normal unplated Stobie pole: a help tool. S1–S5 as in LIM §3.5, p.68.',
    inputs: [['L8', 'L', 'S5'], ['L12', 'L', 'S5'], ['L16', 'L', 'S1'], ['L20', 'L', 'S1'], ['X8', 'R', 'S4'], ['X12', 'R', 'S4'], ['X16', 'R', 'S3'], ['X20', 'R', 'S3'], ['P24', 'W', 'S2'], ['R24', 'W', 'S2'], ['T24', 'W', 'S2']] },
  cchannel: { title: 'C channel plating', sheet: 'C channel plating', plateType: 'Channel', note: 'S1, S2 and S3 are on the plating. S4 and S5 are the exposed flange (LIM §3.5, p.72–73).',
    inputs: [['H6', 'L'], ['H9', 'L'], ['H13', 'L', 1], ['H17', 'L', 1], ['T6', 'R'], ['T9', 'R'], ['T13', 'R', 1], ['T18', 'R', 1], ['L21', 'W', 1], ['N21', 'W', 1], ['P21', 'W', 1]] },
  flatbar: { title: 'Flat bar plating', sheet: 'Flat bar plating', plateType: 'Flat Bar', note: 'S1, S3, S4 and S5 are on the repair plate. S2 is on the web, outside the original corrosion zone (LIM §3.5, p.73–75).',
    inputs: [['H8', 'L', 1], ['H13', 'L', 1], ['H18', 'L', 1], ['T8', 'R', 1], ['T13', 'R', 1], ['T18', 'R', 1], ['L21', 'W'], ['N21', 'W'], ['P21', 'W']] },
  replate: { title: 'Re-plating', sheet: 'Re-plating', plateType: 'Replate', note: 'S1, S3, S4 and S5 are on the repair plate. S2 is on the web plate, outside the original corrosion zone (LIM §3.5, p.76–77).',
    inputs: [['H8', 'L', 1], ['H12', 'L', 1], ['H16', 'L', 1], ['T8', 'R', 1], ['T12', 'R', 1], ['T16', 'R', 1], ['L19', 'W'], ['N19', 'W'], ['P19', 'W']] },
  above: { title: 'Above / below the plate', sheet: 'above the plate', note: 'If the pole is plated, but corrosion is above or below the plate. S1–S5 are the same five points as an unplated joist.',
    inputs: [['H6', 'L'], ['H9', 'L'], ['H13', 'L'], ['H17', 'L'], ['T6', 'R'], ['T9', 'R'], ['T13', 'R'], ['T18', 'R'], ['L21', 'W'], ['N21', 'W'], ['P21', 'W']] }
};
export const MODE_ORDER = ['notplated', 'cchannel', 'flatbar', 'replate', 'above'];

// Main calculation. inp = { cellRef: raw typed value }. Returns section info, mm results and % results (fractions, 0.19 = 19%).
export function calc(mode, data, type, size, inp) {
  const r = lookup(data, type, size);
  if (!r) return { error: 'Pick a steel section and size.' };
  const v = k => cellValue(inp[k]);
  const A = (keys, why) => avgCells(keys.map(v), why);
  const flange = r.flange, web = r.web;
  const sec = { depth: r.depth, width: r.width, flange, web };
  const needL = 'Needs at least one mm value on the left side', needR = 'Needs at least one mm value on the right side', needW = 'Needs at least one mm value on the web';
  if (mode === 'notplated') {
    const S5mm = A(['L8', 'L12'], needL + ' (S5)'), S1mm = A(['L16', 'L20'], needL + ' (S1)');
    const S2mm = A(['P24', 'R24', 'T24'], needW + ' (S2)');
    const S3mm = A(['X16', 'X20'], needR + ' (S3)'), S4mm = A(['X8', 'X12'], needR + ' (S4)');
    const p = (mm, t) => div(div(mm, t), 5);                 // I12 = I11/C20/5 etc.
    const S5 = p(S5mm, flange), S1 = p(S1mm, flange), S2 = p(S2mm, web), S3 = p(S3mm, flange), S4 = p(S4mm, flange);
    return { sec, kind: 'S', mm: { S1: S1mm, S2: S2mm, S3: S3mm, S4: S4mm, S5: S5mm }, pct: { S1, S2, S3, S4, S5 },
      total: add(S5, S1, S2, S3, S4) };                       // E26 = I12+I20+R29+Z20+Z12
  }
  let P1, P2, P3, plate = null, plateLabel = null, extra = null;
  if (mode === 'cchannel') {
    plate = r.I ?? 0; plateLabel = 'Plate thickness';             // C24 (C15 "Channel" is not "Flat Bar", so column I)
    P1 = avgArgs(A(['H6', 'H9'], needL + ' (upper pair)'), mul(div(A(['H13', 'H17'], needL + ' (plate pair)'), 6), flange)); // H25
    P2 = mul(div(A(['L21', 'N21', 'P21'], needW), 6), web);                                                                  // N25
    P3 = avgArgs(A(['T6', 'T9'], needR + ' (upper pair)'), mul(div(A(['T13', 'T18'], needR + ' (plate pair)'), 6), flange)); // T25
  } else if (mode === 'flatbar') {
    plate = r.J ?? 0; plateLabel = 'Flange stiffener';            // C24 (C15 "Flat Bar" = 'data…'!S4, so column J)
    const why = 'No flat bar size for this section in the spreadsheet';
    P1 = mul(div(A(['H13', 'H18', 'H8'], needL), plate, why), flange);   // H25 = AVERAGE(H13,H18,H8)/$C24*$C20
    P2 = A(['L21', 'N21', 'P21'], needW);                                 // N25
    P3 = mul(div(A(['T13', 'T18', 'T8'], needR), plate, why), flange);   // T25
  } else if (mode === 'replate') {
    plate = r.K ?? 0; plateLabel = 'Flange stiffener';            // C24 = column K
    extra = { label: 'Web stiffener', value: r.L ?? 0 };          // C25 = column L (shown only; no formula uses it)
    const why = 'No flange stiffener size for this section in the spreadsheet';
    P1 = mul(div(A(['H12', 'H16', 'H8'], needL), plate, why), flange);   // H25
    P2 = A(['L19', 'N19', 'P19'], needW);                                 // N25
    P3 = mul(div(A(['T12', 'T16', 'T8'], needR), plate, why), flange);   // T25
  } else if (mode === 'above') {
    plateLabel = 'Plate thickness'; plate = 'does not matter';
    P1 = A(['H6', 'H9', 'H13', 'H17'], needL);                            // H25
    P2 = mul(div(A(['L21', 'N21', 'P21'], needW), 6), web);               // N25
    P3 = A(['T6', 'T9', 'T13', 'T18'], needR);                            // T25
  } else return { error: 'Unknown sheet' };
  const pc1 = div(div(P1, flange), 3), pc2 = div(div(P2, web), 3), pc3 = div(div(P3, flange), 3); // H27, N27, T27
  return { sec, kind: 'P', plate, plateLabel, extra, mm: { P1, P2, P3 }, pct: { P1: pc1, P2: pc2, P3: pc3 }, total: add(pc1, pc2, pc3) };
}

// POLE SIZES.xlsx: =IF(ROUNDUP(SUM(mm/T*20),0)>20,"",ROUNDUP(SUM(mm/T*20),0)/100)  (T = flange thickness H, or web thickness I)
export function roundUp0(x) { const y = +x.toPrecision(15); return y >= 0 ? Math.ceil(y) : -Math.ceil(-y); }
export function chartPct(mm, t) {
  if (typeof t !== 'number' || t === 0) return t === 0 ? DIV0('No thickness') : VALUE('No thickness');
  const r = roundUp0(mm / t * 20);
  return r > 20 ? '' : r / 100;
}

// Display rounding the way Excel formats 0.0 and 0% (half away from zero)
export function xround(x, d) { const s = x < 0 ? -1 : 1; return s * Number(Math.round(+(Math.abs(x) + 'e' + d)) + 'e-' + d); }
export const fmtMM = v => isErr(v) ? v.code : typeof v === 'number' ? xround(v, 1).toFixed(1) : String(v ?? '');
export const fmtPct = v => isErr(v) ? v.code : typeof v === 'number' ? xround(v * 100, 0).toFixed(0) + '%' : String(v ?? '');
export { isErr };

// v73: five S1–S5 boxes on every sheet, named as in LIM §3.5. Each reading is copied into the spreadsheet
// cells for that point, then the sheet formulas above run unchanged.
// Flat bar / re-plating have 3 yellow cells per flange; the middle cell (H13/T13 or H12/T12) has no distinct
// LIM label, so it is left blank and Excel AVERAGE uses the upper (S5/S4) and lower (S1/S3) readings equally.
export const GROUPS = {
  notplated: [['S5', 'L', ['L8', 'L12']], ['S1', 'L', ['L16', 'L20']], ['S4', 'R', ['X8', 'X12']], ['S3', 'R', ['X16', 'X20']], ['S2', 'W', ['P24', 'R24', 'T24']]],
  cchannel:  [['S5', 'L', ['H6', 'H9']], ['S1', 'L', ['H13', 'H17']], ['S4', 'R', ['T6', 'T9']], ['S3', 'R', ['T13', 'T18']], ['S2', 'W', ['L21', 'N21', 'P21']]],
  flatbar:   [['S5', 'L', ['H8']], ['S1', 'L', ['H18']], ['S4', 'R', ['T8']], ['S3', 'R', ['T18']], ['S2', 'W', ['L21', 'N21', 'P21']]],
  replate:   [['S5', 'L', ['H8']], ['S1', 'L', ['H16']], ['S4', 'R', ['T8']], ['S3', 'R', ['T16']], ['S2', 'W', ['L19', 'N19', 'P19']]],
  above:     [['S5', 'L', ['H6', 'H9']], ['S1', 'L', ['H13', 'H17']], ['S4', 'R', ['T6', 'T9']], ['S3', 'R', ['T13', 'T18']], ['S2', 'W', ['L21', 'N21', 'P21']]]
};
export function expand(mode, vals) {
  const inp = {};
  for (const [key, , cells] of GROUPS[mode]) if (vals[key] !== undefined && vals[key] !== null && vals[key] !== '') for (const c of cells) inp[c] = vals[key];
  return inp;
}
export const calcGroups = (mode, data, type, size, vals) => calc(mode, data, type, size, expand(mode, vals));
