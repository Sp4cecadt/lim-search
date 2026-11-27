// Rust tab: Shannon's stubby/stobie pole corrosion spreadsheet ("RUST CALCULATOR.xlsx") plus the pole size chart
// ("POLE SIZES.xlsx"). The spreadsheets are read on the phone and kept in IndexedDB; the private build can also ship
// data/rust.json. The public build contains no section sizes or pole data.
import * as store from './store.js';
import { calc, MODES, MODE_ORDER, sizesFor, chartPct, fmtMM, fmtPct, isErr, cellValue } from './rust_calc.js';
import { readWorkbook } from './rust_xlsx.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SKEY = 'lim.rust';
let CALC = null, POLES = null, loaded = false;
let ST = (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
ST.mode = MODES[ST.mode] ? ST.mode : 'notplated'; ST.inputs = ST.inputs || {}; ST.pick = ST.pick || {};
const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(ST)); } catch (e) {} };

async function load() {
  if (loaded) return;
  try { CALC = await store.get('rustCalc'); POLES = await store.get('rustPoles'); } catch (e) {}
  if (!CALC || !POLES) {
    try { // private build only: pre-built data next to the app
      const r = await fetch('data/rust.json', { cache: 'no-cache' });
      if (r.ok) { const d = await r.json(); if (d && d.calc && !CALC) { CALC = d.calc; await store.set('rustCalc', CALC).catch(() => {}); } if (d && d.poles && !POLES) { POLES = d.poles; await store.set('rustPoles', POLES).catch(() => {}); } }
    } catch (e) {}
  }
  loaded = true;
}
async function addFiles(list) {
  const msgs = [];
  for (const f of list) {
    try {
      const r = await readWorkbook(await f.arrayBuffer());
      if (r.kind === 'calc') { CALC = { ...r.calc, file: f.name, loadedAt: new Date().toISOString() }; await store.set('rustCalc', CALC); msgs.push(`✅ Rust calculator read from “${esc(f.name)}” (${CALC.rows.filter(x => x.flange).length} sizes).`); }
      else { POLES = { ...r.poles, file: f.name, loadedAt: new Date().toISOString() }; await store.set('rustPoles', POLES); msgs.push(`✅ Pole sizes read from “${esc(f.name)}” (${POLES.rows.length} poles).`); }
    } catch (e) { msgs.push(`⚠️ “${esc(f.name)}”: ${esc(e.message || e)}`); }
  }
  await store.persist();
  return msgs.join('<br>');
}

const pick = () => { const p = ST.pick[ST.mode] || (ST.pick[ST.mode] = {}); return p; };
const inputsOf = () => ST.inputs[ST.mode] || (ST.inputs[ST.mode] = {});

// Diagram: H section (flanges left/right, web across) with the sheet's yellow boxes beside it.
function diagram(mode) {
  const M = MODES[mode], inp = inputsOf();
  const side = s => M.inputs.filter(i => i[1] === s);
  const rows = M.inputs.filter(i => i[1] !== 'W').map(i => +i[0].replace(/^[A-Z]+/, ''));
  const r0 = Math.min(...rows), r1 = Math.max(...rows), N = r1 - r0 + 1;
  const box = ([cell, s, tag]) => {
    const r = +cell.replace(/^[A-Z]+/, '') - r0 + 1;
    const isPlate = tag === 1;
    const lab = typeof tag === 'string' ? tag : '';
    return `<label class="rbox${isPlate ? ' onplate' : ''}" style="grid-row:${s === 'W' ? 'auto' : r}">${lab ? `<span class="rtag">${lab}</span>` : ''}<input class="rin" data-cell="${cell}" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${esc(inp[cell] ?? '')}" aria-label="${s === 'L' ? 'Left' : s === 'R' ? 'Right' : 'Web'} ${lab || ''} ${cell}"><span class="rcell">${cell}</span></label>`;
  };
  // plate shapes per sheet (dark), section (light)
  const plates = {
    cchannel: '<path d="M2 52 H10 V92 H90 V52 H98 V100 H2 Z" class="pl"/>',
    flatbar: '<rect x="2" y="4" width="8" height="92" class="pl"/><rect x="90" y="4" width="8" height="92" class="pl"/>',
    replate: '<rect x="2" y="4" width="8" height="92" class="pl"/><rect x="90" y="4" width="8" height="92" class="pl"/>'
  }[mode] || '';
  const webY = mode === 'cchannel' ? 38 : 46;
  const svg = `<svg class="rsvg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${plates}
    <rect x="12" y="0" width="12" height="${mode === 'cchannel' ? 90 : 100}" class="st"/><rect x="76" y="0" width="12" height="${mode === 'cchannel' ? 90 : 100}" class="st"/>
    <rect x="24" y="${webY}" width="52" height="8" class="st"/></svg>`;
  return `<div class="rdiag">
      <div class="rcol l" style="grid-template-rows:repeat(${N},minmax(10px,auto))">${side('L').map(box).join('')}</div>
      <div class="rmid">${svg}</div>
      <div class="rcol r" style="grid-template-rows:repeat(${N},minmax(10px,auto))">${side('R').map(box).join('')}</div>
    </div>
    <div class="rweb"><div class="rwebl muted small">Web ↑</div>${side('W').map(box).join('')}</div>`;
}
const errLine = v => isErr(v) ? `<div class="rerr">${esc(v.code)} ${esc(v.why || '')}</div>` : '';
function results(mode) {
  const p = pick();
  const r = calc(mode, CALC, p.type, p.size, inputsOf());
  if (r.error) return { sec: '', out: `<div class="card"><p class="muted">${esc(r.error)}</p></div>` };
  const kv = [['Depth', r.sec.depth], ['Width', r.sec.width], ['Flange thickness', r.sec.flange], ['Web thickness', r.sec.web]];
  if (r.plateLabel) kv.push([r.plateLabel, r.plate]);
  if (r.extra) kv.push([r.extra.label, r.extra.value]);
  const sec = `<dl class="kv rkv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const keys = r.kind === 'S' ? ['S5', 'S1', 'S2', 'S3', 'S4'] : ['P1', 'P2', 'P3'];
  const names = { P1: 'P1 flange (left)', P2: 'P2 web', P3: 'P3 flange (right)', S1: 'S1 flange (left, lower)', S2: 'S2 web', S3: 'S3 flange (right, lower)', S4: 'S4 flange (right, upper)', S5: 'S5 flange (left, upper)' };
  const errs = new Map();
  for (const k of keys) for (const v of [r.mm[k], r.pct[k]]) if (isErr(v) && v.why) errs.set(v.why, v);
  const out = `<div class="card rres" aria-live="polite">
    <div class="rtot"><span>Total corrosion %</span><b class="${isErr(r.total) ? 'bad' : ''}">${fmtPct(r.total)}</b></div>
    <table class="rtab"><thead><tr><th></th><th>${r.kind === 'P' ? 'PAT entry (mm)' : 'mm'}</th><th>%</th></tr></thead><tbody>
    ${keys.map(k => `<tr><td>${names[k]}</td><td class="n">${fmtMM(r.mm[k])}</td><td class="n">${fmtPct(r.pct[k])}</td></tr>`).join('')}
    </tbody></table>
    ${[...errs.values()].map(errLine).join('')}
  </div>`;
  return { sec, out };
}
function poleChart() {
  if (!POLES) return '';
  const i = Math.min(Math.max(0, ST.pole | 0), POLES.rows.length - 1), p = POLES.rows[i];
  const n = Math.max(POLES.flangeMM.length, POLES.webMM.length);
  const cell = v => isErr(v) ? v.code : v === '' ? '' : Math.round(v * 100) + '%';
  let rows = '';
  for (let k = 0; k < n; k++) {
    const fm = POLES.flangeMM[k], wm = POLES.webMM[k];
    rows += `<tr><td class="n">${fm ?? ''}</td><td class="n">${fm !== undefined ? cell(chartPct(fm, p.flange)) : ''}</td><td class="n sep">${wm ?? ''}</td><td class="n">${wm !== undefined ? cell(chartPct(wm, p.web)) : ''}</td></tr>`;
  }
  return `<details class="card" id="rpoles"${ST.polesOpen ? ' open' : ''}><summary>${esc(POLES.title || 'Pole sizes')}</summary>
    <label class="rsel"><span>Pole</span><select id="rpole">${POLES.rows.map((r, j) => `<option value="${j}"${j === i ? ' selected' : ''}>${esc(r.name)}${r.inch ? ' · ' + esc(r.inch) : ''}</option>`).join('')}</select></label>
    <dl class="kv rkv"><dt>Shape</dt><dd>${esc([p.shape1, p.shape2].filter(Boolean).join(' · '))}</dd><dt>Depth (outer)</dt><dd>${esc(p.depth ?? '')}</dd><dt>Depth (inner)</dt><dd>${esc(p.inner ?? '')}</dd><dt>Flange width</dt><dd>${esc(p.width ?? '')}</dd><dt>Flange thickness</dt><dd>${esc(p.flange ?? '')}</dd><dt>Web thickness</dt><dd>${esc(p.web ?? '')}</dd></dl>
    <table class="rtab rchart"><thead><tr><th colspan="2">Flange steel loss (S1, S3, S4 or S5)</th><th colspan="2" class="sep">Web steel loss (S2)</th></tr><tr><th>mm</th><th>%</th><th class="sep">mm</th><th>%</th></tr></thead><tbody>${rows}</tbody></table>
    ${POLES.source ? `<div class="small muted">${esc(POLES.source)}</div>` : ''}
  </details>`;
}

export async function renderRust(view, msg = '') {
  await load();
  const fileInput = `<input id="rustfile" type="file" multiple accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>`;
  if (!CALC) {
    view.innerHTML = `<div class="card"><div class="docs-heading-row"><h3>Rust calculator</h3><label class="btn pri" for="rustfile">📥 Add spreadsheets</label></div>
      <p>Pick <b>RUST CALCULATOR.xlsx</b> and <b>POLE SIZES.xlsx</b>. They’re read on this phone and never uploaded.</p>${msg ? `<div class="note">${msg}</div>` : ''}${fileInput}</div>`;
    wireFile(view); return;
  }
  const M = MODES[ST.mode], p = pick();
  if (!CALC.types.includes(p.type)) p.type = CALC.types[0];
  const sizes = sizesFor(CALC, p.type);
  if (!sizes.includes(p.size)) p.size = sizes[0];
  const res = results(ST.mode);
  view.innerHTML = `<div class="card rust">
    <div class="docs-heading-row"><h3>Rust calculator</h3><button type="button" class="btn" id="rreset">↺ Reset</button></div>
    <div class="chips rmodes" role="tablist" aria-label="Sheet">${MODE_ORDER.map(m => `<button type="button" class="chip${m === ST.mode ? ' on' : ''}" data-rmode="${m}" role="tab" aria-selected="${m === ST.mode}">${esc(MODES[m].title)}</button>`).join('')}</div>
    ${M.note ? `<div class="small muted rnote">${esc(M.note)}</div>` : ''}
    ${msg ? `<div class="note">${msg}</div>` : ''}
    <div class="rsels">
      <label class="rsel"><span>Steel section</span><select id="rtype">${CALC.types.map(t => `<option${t === p.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="rsel"><span>Size</span><select id="rsize">${sizes.map(s => `<option${s === p.size ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    </div>
    <div id="rsec">${res.sec}</div>
  </div>
  <div class="card rinputs"><div class="small muted">Actual corrosion (mm). Blank or a letter = can’t read it. 0 = no corrosion.</div>${diagram(ST.mode)}</div>
  <div id="rout">${res.out}</div>
  ${poleChart()}
  <details class="card"><summary>Spreadsheets on this phone</summary>
    <div class="small">${CALC.file ? `Rust calculator: ${esc(CALC.file)}` : 'Rust calculator: built in'}<br>${POLES ? (POLES.file ? `Pole sizes: ${esc(POLES.file)}` : 'Pole sizes: built in') : 'Pole sizes: not added'}</div>
    <div class="note-actions"><label class="btn" for="rustfile">📥 Replace spreadsheets</label><button type="button" class="btn danger" id="rdel">Remove</button></div>${fileInput}
  </details>`;
  wireFile(view);
  const recompute = () => { const r = results(ST.mode); view.querySelector('#rsec').innerHTML = r.sec; view.querySelector('#rout').innerHTML = r.out; };
  view.querySelectorAll('[data-rmode]').forEach(b => b.addEventListener('click', () => { ST.mode = b.dataset.rmode; save(); renderRust(view); }));
  view.querySelector('#rtype').addEventListener('change', e => { p.type = e.target.value; p.size = sizesFor(CALC, p.type)[0]; save(); renderRust(view); });
  view.querySelector('#rsize').addEventListener('change', e => { p.size = e.target.value; save(); recompute(); });
  view.querySelectorAll('input.rin').forEach(el => {
    const mark = () => { const v = cellValue(el.value); el.classList.toggle('txt', typeof v === 'string'); };
    mark();
    el.addEventListener('input', () => { const inp = inputsOf(); if (el.value === '') delete inp[el.dataset.cell]; else inp[el.dataset.cell] = el.value; save(); mark(); recompute(); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const all = [...view.querySelectorAll('input.rin')]; const n = all[all.indexOf(el) + 1]; if (n) n.focus(); else el.blur(); } });
  });
  view.querySelector('#rreset').addEventListener('click', () => { ST.inputs[ST.mode] = {}; save(); renderRust(view); });
  const ps = view.querySelector('#rpole'); if (ps) ps.addEventListener('change', e => { ST.pole = +e.target.value; ST.polesOpen = true; save(); renderRust(view); });
  const pd = view.querySelector('#rpoles'); if (pd) pd.addEventListener('toggle', () => { ST.polesOpen = pd.open; save(); });
  view.querySelector('#rdel').addEventListener('click', async () => {
    if (!confirm('Remove the rust calculator and pole size spreadsheets from this phone?')) return;
    await store.del('rustCalc').catch(() => {}); await store.del('rustPoles').catch(() => {}); CALC = null; POLES = null;
    renderRust(view, 'Removed. (A private build reloads its built-in copy next time the app opens.)');
  });
}
function wireFile(view) {
  const f = view.querySelector('#rustfile'); if (!f) return;
  f.addEventListener('change', async e => { const list = [...(e.target.files || [])]; e.target.value = ''; if (!list.length) return; const m = await addFiles(list); if (location.hash.startsWith('#/rust')) renderRust(view, m); });
}
