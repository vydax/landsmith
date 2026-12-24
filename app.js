// Landsmith in the browser. The painting, tools, templates and share codes all run as the mod's own Java code,
// compiled to WebAssembly (painter.wasm); this file draws the screen and passes input to it.
import { CATALOG } from './catalog.js';
import { ICONS, iconURL, drawIcon } from './icons.js';

// The download (one landsmith.html) carries the module and the worker script inside itself, because a page opened from
// disk may not load other files; the online page loads them as files. Both come from the same build.
const WASM_SOURCE = globalThis.LANDSMITH_WASM ? Uint8Array.from(atob(globalThis.LANDSMITH_WASM), c => c.charCodeAt(0)) : 'painter.wasm';
const WORKER_URL = globalThis.LANDSMITH_WORKER || 'worker.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = n => '#' + (n & 0xffffff).toString(16).padStart(6, '0');

// ---- GUI scale: the game's Auto GUI scale (the largest whole scale that leaves at least 320 x 240 GUI pixels), one step
// smaller from 4 up as the painter does (LandsmithUi). Every size on the page is in GUI pixels of G CSS pixels.
let G = 3, GW = 640, toolsEl = null;
const measureCtx = document.createElement('canvas').getContext('2d');
function guiScale() {
  const w = innerWidth, h = innerHeight;
  let s = 1;
  while (w / (s + 1) >= 320 && h / (s + 1) >= 240) s++;
  if (s >= 4) s--;
  if (matchMedia('(pointer:coarse)').matches) s = Math.max(2, s); // phones: big enough to touch
  G = s; GW = Math.floor(w / s);
  const r = document.documentElement.style;
  r.setProperty('--g', s + 'px');
  // PainterScreen.layout: the layer list 104 wide (101 under 400), the settings 174 / 136 / 112, toolbar buttons 18 (17 under 420).
  r.setProperty('--lw', (GW >= 400 ? 104 : 101) * s + 'px');
  r.setProperty('--rw', (GW >= 900 ? 174 : GW >= 520 ? 136 : 112) * s + 'px');
  r.setProperty('--tb', (GW >= 420 ? 18 : 17) * s + 'px');
  r.setProperty('--tgap', (GW >= 420 ? 2 : 1) * s + 'px');
  measureCtx.font = 8 * s + "px 'Landsmith Pixel'";
}
/** Narrow windows: the header drops the name and uses short button labels when the full ones would overlap or clip. */
function fitHeader() {
  const t = $('top'); if (!t) return;
  t.classList.remove('tight', 'tighter');
  const over = el => el.scrollWidth > el.clientWidth + 1;
  const bad = () => over(t) || [...t.querySelectorAll('.brand, button')].some(over);
  if (bad()) t.classList.add('tight');
  if (bad()) t.classList.add('tighter'); // phones: the logo goes too
}
/** As in game: on short windows a setting's name and slider share one line (the body under 260 GUI px). */
function tightPanel() {
  const r = $('right'); if (!r) return;
  const tight = r.clientHeight / G < 260, iw = Math.round(r.clientWidth / G) - 12; // PainterScreen.tight(): bodyH < 260
  $('panel').classList.toggle('tight', tight);
  const lab = t => Math.min(Math.floor(iw * 2 / 3), textW(t) + 4) * G + 'px';
  $('panel').style.setProperty('--lab', lab('Strength 16'));
  $('panel').style.setProperty('--labB', lab('Stretch 1:4.0'));
  $('panel').style.setProperty('--labL', lab('Below Y 320'));
}
/** Text width in GUI pixels, in the page font. */
const textW = t => Math.ceil(measureCtx.measureText(t).width / G);
/** The game's word wrap (TemplatesScreen.wrap): lines of at most w GUI pixels. */
function wrapLines(t, w) {
  const out = []; let line = '';
  for (const word of t.split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (textW(next) <= w || !line) line = next; else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}
guiScale();

// ---- constants mirrored from the game's PainterScreen --------------------------------------------------------------
const T = { BRUSH: 0, FILL: 1, ERASER: 2, RAISE: 3, LOWER: 4, SMOOTH: 5, ROAD: 6, PICKER: 7, PAN: 8, ERODE: 9, SELECT: 10, STAMP: 11, FLATTEN: 12, OUTLINE: 13 };
const V = { BIOMES: 0, HEIGHT: 1, WATER: 2, FLOOR: 3, TREES: 4, ROADS: 5, ORES: 6, CAVES: 7, CAVE_SIZE: 8, SHORE: 9,
  FROST: 10, TREE_TYPE: 11, COVER_DEPTH: 12, CAVERNS: 13, CHASMS: 14, CLIFFS: 15, REGIONS: 16 };
const WATER = 0x5B8FD6, LAND = 0xD8CCB6, LAVA = 0xE8641E, DRY = 0xB89A6A, VOIDC = 0x100C16, ROAD = 0x8C7B6B, RIVER = 0x3F7FD0, RIVER_DRAFT = 0x7FB8F0, SKY_RIVER = 0x6FB4F2;
const LAVA_RIVER = 0xE8641E, LAVA_DRAFT = 0xFFA460, WARN = 0xF0D8C0;
const INK = 0x3A2A22, BACKDROP = 0x2A211D, ACCENT = 0x8E5B3A;
// The game's one layer list: Set up, then the ground and the sky islands, each painted in the same four steps.
const STEPS = ['Terrain', 'Surface', 'Places', 'Underground'];
const SECTIONS = ['SET UP', 'GROUND', 'SKY ISLANDS'];
const SKY_INK = 0x34506E, SKY_CHIP = 0xB8D4F0;
const SETUP_PAGES = [['Templates', 0x7FD1AE, "Start from a ready-made world, or load a friend's share code"],
  ['Images', 0x9ED3EE, 'Import a picture as biomes or heights, trace over it, or export this painting'],
  ['Map & edges', 0xC4A57E, 'Canvas size, what lies outside it, edge blend, height limit, smoothness, clear']];
let ENTRIES = [];   // the game's ENTRIES, from the engine: {sky, step, name, color, view, mode, tip}
let TOOL_BUTTONS = {}; // id -> {name, tip}
const MAP_TOOLS = ['SELECT', 'STAMP', 'PICKER', 'PAN'];
const TOOL_ICON = { BRUSH: 'BRUSH', FILL: 'FILL', ERASER: 'ERASER', RAISE: 'RAISE', LOWER: 'LOWER', SMOOTH: 'SMOOTH', FLATTEN: 'FLATTEN', ERODE: 'ERODE',
  POINTS: 'POINTS', FREEHAND: 'FREEHAND', PLACE: 'PLACE', ARCH: 'PLACE', NAME: 'PLACE', OUTLINE: 'OUTLINE', SELECT: 'SELECT', STAMP: 'STAMP', PICKER: 'PICKER', PAN: 'PAN' };
/** Shorter words for buttons on the narrowest windows, where the full label would be cut (PainterScreen.SHORT). */
const SHORT = { Invert: 'Swap', Mirror: 'Flip', Lower: 'Cut', Landforms: 'Land', 'My stamps': 'Mine', Sandstone: 'Sand', 'Red sandstone': 'Red',
  Terracotta: 'Clay', Deepslate: 'Slate', Gentle: 'Low', Steep: 'Mid', Sheer: 'Full', Normal: 'Mid', 'By height': 'Height' };
const ARCH_BLOCKS = [['minecraft:stone', 'Stone'], ['minecraft:sandstone', 'Sandstone'], ['minecraft:red_sandstone', 'Red sandstone'],
  ['minecraft:terracotta', 'Terracotta'], ['minecraft:deepslate', 'Deepslate'], ['minecraft:calcite', 'Calcite']];
const TURN_NAMES = ['North', 'East', 'South', 'West'];
const SHORES = [['Natural', 0], ['Sand beach', 0xF0DC9A, 'A wide sandy beach, flat at the water and ramping up into the land'],
  ['Gravel beach', 0xA59E97, 'A narrow pebble beach of gravel'], ['Stony shore', 0x7E8088, 'Rough rock at the water, with boulders in the shallows'],
  ['Low cliffs', 0xB9805A, 'The land ends in a 10-block rock wall straight into the water'],
  ['Tall cliffs', 0x7B4B33, 'The land ends in a 24-block rock wall straight into the water']];
const AUTO_ID = 'cozyworldpainter:auto';
const ROAD_BLOCKS = ['minecraft:dirt_path', 'minecraft:gravel', 'minecraft:cobblestone', 'minecraft:stone_bricks', 'minecraft:mud_bricks',
  'minecraft:smooth_sandstone', 'minecraft:packed_mud', 'minecraft:spruce_planks'];
const OUTSIDE = [['Vanilla terrain', 'Vanilla'], ['Endless ocean', 'Ocean'], ['Repeat painting', 'Repeat'], ['Mirror painting', 'Mirror'], ['Endless void', 'Void']];
const SIZES = [256, 512, 1024, 2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 49152, 65536, 98304, 131072];
const DETAILS = [1, 2, 4, 8, 16, 32];
const PRESETS = [['Island', 2048, 2048, 2], ['Region', 8192, 8192, 4], ['Continent', 32768, 32768, 8], ['Coastline', 32768, 8192, 8],
  ['Huge', 65536, 65536, 16], ['Largest', 131072, 131072, 32]];
const MAX_SIDE_PX = 4096, MAX_TREE = 3000, MAX_UNDER = 4000, ROAD_MAX = 16, MAX_EROSION = 10;
const sizeText = b => (b >= 1024 && b % 1024 === 0) ? (b / 1024) + 'k' : String(b);

let E;          // the wasm exports
// Settings go to the engine as text (its set() takes strings; a JS number there is an illegal cast in WebAssembly).
const setv = (key, value) => E.set(key, String(value));
let S = {};     // engine state, refreshed after each change
const ui = { infoDirty: true, biomeQuery: '', blockQuery: '', roadQuery: '', treeQuery: '', panelKey: '', clearArmed: 0, busy: null, stamps: [], masks: [] };
const biomeColor = {};

// ---- start-up -----------------------------------------------------------------------------------------------------
drawIcon($('logo'), ICONS.LOGO); drawIcon($('logoBig'), ICONS.LOGO);
start().catch(err => {
  console.error(err);
  $('loadText').textContent = 'The painter could not start: ' + (err && err.message || err) + '. It needs a browser from 2024 or newer (WebAssembly GC).';
});

async function start() {
  if (typeof WebAssembly !== 'object') throw new Error('this browser has no WebAssembly');
  $('loadBar').style.width = '20%';
  const t = await TeaVM.wasmGC.load(WASM_SOURCE);
  E = t.exports;
  globalThis.cwpDebug = { state: () => JSON.parse(E.state()), describe: (x, y) => E.describe(x, y), cwpm: () => Array.from(E.exportCwpm()), template: () => ({ seed: ui.seed, kind: ui.kind, values: TPL && TPL.values.slice(), defs: TPL && TPL.settings.map(st => st.def), outside: TPL && TPL.outside, climate: TPL && TPL.climate && clText(TPL.climate) }),
    pixel: (l, x, y) => E.pixel(l, x, y), stamps: () => ui.stamps.map(e => ({ id: e.id, name: e.name, w: e.w, h: e.h })), masks: () => ui.masks.map(m => m.name), view: () => ({ x: view.x, y: view.y, zoom: view.zoom, w: view.w, h: view.h }),
    entries: () => ENTRIES, entry: i => call(() => E.selectEntry(i)), page: i => call(() => E.openSetup(i)) }; // for automated checks
  $('loadBar').style.width = '70%';
  for (const [id, name] of CATALOG.biomes) { E.addBiomeName(id, name); biomeColor[id] = E.biomeColor(id); }
  biomeColor[AUTO_ID] = E.biomeColor(AUTO_ID);
  for (const [id, col] of Object.entries(CATALOG.allBlocks)) E.addBlock(id, col, CATALOG.blockNames[id] || id);
  await restoreAutosave();
  await loadLibrary();
  ENTRIES = JSON.parse(E.entries()); TOOL_BUTTONS = JSON.parse(E.toolButtons());
  E.openSetup(0); // the page opens on Templates, the first step of a new world
  $('undo').querySelector('img').src = iconURL(ICONS.UNDO); $('redo').querySelector('img').src = iconURL(ICONS.REDO);
  tightPanel();
  bindInput();
  refresh(true);
  $('app').classList.remove('loading');
  requestAnimationFrame(frame);
}

function refresh(force) {
  S = JSON.parse(E.state());
  if (S.toast) toast(S.toast);
  if (S.tool !== ui.lastTool) { ui.lastTool = S.tool; ui.selPick = null; } // as in game: a tool change closes the area picker
  $('undo').disabled = !S.canUndo; $('redo').disabled = !S.canRedo;
  layout();
  renderToolbar();
  renderLeft();
  const key = [S.setup, S.entry, S.view, S.sky, S.thickness, S.voidMode, S.roadsMode, S.archMode, S.archSelected, S.lavaRiver,
    S.structureGameTab, S.placeSel ? (S.placeSel.building ? 2 : 1) : 0, S.selection ? S.selection.kind : '', S.spawn ? 1 : 0, S.oreMix,
    S.tool, S.tool === T.SELECT && S.areaCount > 0, S.view === V.REGIONS ? [!!S.region, S.regionCount > 0].join() : '', S.view === V.ROADS && S.roadsMode === 5 && S.structureGameTab ? S.randomStructures : '', ui.selPick || '', ui.brushColumn, hasFolds(), brushOpen(), S.limitPanel,
    S.tip.shape, S.tip.spray, S.sym.mode, S.limit.heightOn, S.limit.slopeOn, S.stamp.mine, S.stamp.kind, S.stamp.hasClip, S.stamp.entry,
    S.stamp.board, S.stamp.isBoard, ui.stamps.length, ui.masks.length, S.biomeId === AUTO_ID, S.freehand, S.trace ? 1 : 0, ui.trace ? 1 : 0].join('|');
  if (force || key !== ui.panelKey) { ui.panelKey = key; renderPanel(); } else updatePanel();
  updateChips();
  ui.vecDirty = true;
  scheduleSave();
}

/**
 * PainterScreen.layout: on ultrawide windows (at least 660 GUI px, wider than twice the height) the brush and the
 * limits get a column of their own between the map and the settings, while a pixel layer is open.
 */
function layout() {
  const H = Math.floor(innerHeight / G);
  const col = innerWidth > 640 && GW >= 660 && GW > 2 * H && S.setup < 0 && !S.vector;
  if (col !== ui.brushColumn) { ui.brushColumn = col; $('app').classList.toggle('bcol', col); $('brushcol').hidden = !col; }
}
/** The game's hasFolds: Brush and Limits fold open under the layer's settings when there is no brush column. */
const hasFolds = () => S.setup < 0 && !S.vector && !ui.brushColumn && S.limitable;
/** On ultrawide the brush has a column of its own and is open unless the limits are. */
const brushOpen = () => ui.brushColumn ? !S.limitPanel : S.brushPanel;

// ---- the toolbar: the picked layer's tools, the brush size, what the tool does, and the map tools at the right end ----
function toolButton(id) {
  const b = TOOL_BUTTONS[id], tip = b.name + ': ' + b.tip;
  return `<button class="tool" data-tb="${id}" title="${esc(tip)}" aria-label="${esc(b.name)}"><img alt="" src="${iconURL(ICONS[TOOL_ICON[id]])}"></button>`;
}
function renderToolbar() {
  const ids = S.setup >= 0 ? [] : JSON.parse(E.layerTools()), pixels = S.setup < 0 && !S.vector, tb = $('toolbar');
  const key = ids.join() + '|' + pixels;
  if (tb.dataset.k !== key) {
    tb.dataset.k = key;
    tb.innerHTML = `<div class="ltools">${ids.map(toolButton).join('')}</div>` + (pixels
      ? `<i class="tsep"></i><span id="sizeVal"></span><input type="range" id="size" min="0" max="1000" value="400">`
      : '<i class="tgap"></i>') + `<span id="thint"></span><i class="tsep map"></i><div class="mtools">${MAP_TOOLS.map(toolButton).join('')}</div>`;
  }
  let shown = null;
  for (const b of tb.querySelectorAll('.tool')) { const on = S.toolOn.includes(b.dataset.tb); b.classList.toggle('on', on); if (on) shown = b.dataset.tb; }
  const roomy = GW >= 420, btn = roomy ? 18 : 17, gap = roomy ? 2 : 1, w = Math.round(tb.offsetWidth / G);
  let bx = 3 + ids.length * (btn + gap), right = w - 3 - MAP_TOOLS.length * (btn + gap) + gap - 8;
  if (pixels) {
    // The size slider is quadratic, as in game: fine steps at small sizes, big ones at the top.
    const sz = $('size');
    if (document.activeElement !== sz) sz.value = Math.round(Math.sqrt(Math.min(S.brush, S.maxBrush) / S.maxBrush) * 1000);
    sz.title = `Brush radius in canvas pixels, up to ${S.maxBrush} on this canvas ([ and ], Shift+wheel)`;
    bind('sizeVal', roomy ? 'Size ' + S.brush : String(S.brush));
    bx += 7;
    const lw = textW(roomy ? 'Size ' + S.maxBrush : String(S.maxBrush)) + 5, sw = Math.max(24, Math.min(110, right - bx - lw));
    $('sizeVal').style.width = lw * G + 'px'; sz.style.width = sw * G + 'px';
    bx += lw + sw + 10;
  } else bx += 6;
  const th = $('thint'), b = shown && TOOL_BUTTONS[shown];
  let hint = '';
  if (GW >= 560 && right - bx > 60) {
    hint = !b ? 'Pick a layer in the list to paint' : b.name + ': ' + b.tip;
    if (b && textW(hint) > right - bx) hint = b.name;
  }
  bind('thint', hint); th.style.maxWidth = Math.max(0, right - bx) * G + 'px';
}

// ---- the layer list: Set up, the ground and the sky islands, each world in the same four steps ----------------------
/** PainterScreen.listRows: the lines of the list as laid out (sections, set-up pages, steps, layers). */
function listRows(both) {
  const out = [];
  for (let sec = 0; sec < 3; sec++) {
    out.push({ sec, step: -1 });
    const open = ui.showAll || sec === ui.openSection || both && sec > 0;
    if (!open) continue;
    if (sec === 0) { SETUP_PAGES.forEach((p, i) => out.push({ sec: 0, step: -1, page: i })); continue; }
    for (let st = 0; st < STEPS.length; st++) {
      out.push({ sec, step: st });
      if (!ui.showAll && (sec !== ui.openSection || st !== ui.openStep)) continue;
      ENTRIES.forEach((e, i) => { if (e.sky === (sec === 2) && e.step === st) out.push({ sec, step: st, entry: i }); });
    }
  }
  return out;
}

/**
 * The one list on the left (PainterScreen.leftPanel). One step is unfolded at a time, and on short windows only one
 * world, so it needs no scrolling; "Show all layers" unfolds everything and the list then scrolls by whole rows.
 */
function renderLeft() {
  const left = $('left'), cur = ENTRIES[S.entry], sel = S.setup >= 0 ? 'p' + S.setup : 'e' + S.entry;
  const reveal = sel !== ui.shownFor;
  if (reveal) { // a newly picked layer (by a key, an undo, another screen) unfolds its step once; folding is free after that
    ui.shownFor = sel;
    ui.openSection = S.setup >= 0 ? 0 : S.sky ? 2 : 1;
    if (S.setup < 0) ui.openStep = cur.step;
  }
  const bodyH = Math.round(left.offsetHeight / G), w = Math.round(left.offsetWidth / G);
  const foot = 13, room = bodyH - 3 - 2 - foot;
  let longest = 0;
  for (let st = 0; st < STEPS.length; st++) longest = Math.max(longest, ENTRIES.filter(e => !e.sky && e.step === st).length);
  // Rows as tall as fits both worlds with the longest step open; else the other world folds to its header.
  const full = 3 + 2 * STEPS.length + longest;
  let rowH = 11;
  for (let h = 13; h >= 11; h--) if (full * h + 3 <= room) { rowH = h; break; }
  const rows = listRows(full * rowH + 3 <= room), fit = Math.max(1, Math.floor((room - 3) / rowH)), scrolls = rows.length > fit;
  ui.layerMax = Math.max(0, rows.length - fit);
  ui.layerScroll = ui.layerScroll || 0;
  if (reveal && scrolls) rows.forEach((r, i) => {
    if ((r.entry !== undefined ? 'e' + r.entry : r.page !== undefined ? 'p' + r.page : '') !== sel) return;
    if (i <= ui.layerScroll) ui.layerScroll = i - 1;
    if (i >= ui.layerScroll + fit) ui.layerScroll = i - fit + 1;
  });
  ui.layerScroll = Math.max(0, Math.min(ui.layerMax, ui.layerScroll));
  ui.layerFit = fit; ui.layerRows = rows.length;
  const ty = ((rowH - 8) >> 1) + 1, x1w = w - 4 - (scrolls ? 5 : 0); // row width: x+2 .. x+w-2 (x+w-7 beside the scroll bar)
  let h = '';
  for (let i = ui.layerScroll; i < Math.min(rows.length, ui.layerScroll + fit); i++) {
    const r = rows[i];
    if (r.entry !== undefined || r.page !== undefined) {
      const e = r.entry !== undefined ? ENTRIES[r.entry] : null, p = e ? null : SETUP_PAGES[r.page];
      const on = (e ? 'e' + r.entry : 'p' + r.page) === sel, paint = e && S.painted[r.entry];
      h += `<button class="lrow${on ? ' on' : ''}" ${e ? `data-entry="${r.entry}"` : `data-page="${r.page}"`} title="${esc(e ? e.tip + (paint ? ' (has paint)' : '') : p[2])}">` +
        (paint ? '<i class="dot"></i>' : '') + `<i class="sw" style="background:${hex(e ? e.color : p[1])}"></i><span class="t">${esc(e ? e.name : p[0])}</span></button>`;
      continue;
    }
    if (r.step < 0) { // a section: a dark band, blue for the sky
      const open = ui.showAll || i + 1 < rows.length && rows[i + 1].sec === r.sec;
      h += `<button class="lsec${r.sec === 2 ? ' sky' : ''}${open ? ' open' : ''}" data-sec="${r.sec}" title="${esc(['Set up: start from a template or a picture, and what counts for the whole map',
        'Ground: the land itself, in the order it is best painted (L jumps to the sky and back)',
        'Sky: islands that float above the ground, painted in the same steps (L jumps to the ground and back)'][r.sec])}"><span class="t">${SECTIONS[r.sec]}</span>${open ? '' : '<b>+</b>'}</button>`;
      continue;
    }
    const open = ui.showAll || r.sec === ui.openSection && r.step === ui.openStep;
    const holds = S.setup < 0 && S.sky === (r.sec === 2) && cur.step === r.step;
    const mine = ENTRIES.map((e, k) => [e, k]).filter(([e]) => e.sky === (r.sec === 2) && e.step === r.step);
    const any = mine.some(([, k]) => S.painted[k]);
    h += `<button class="lstep${holds && !open ? ' holds' : ''}" data-sec="${r.sec}" data-step="${r.step}" title="${esc(STEPS[r.step] + ' (' + (r.step + 1) + '): ' +
      mine.map(([e]) => e.name).join(', ') + (any && !open ? '. The dot: something is painted' : ''))}"><b>${r.step + 1}</b><span class="t">${STEPS[r.step]}</span>` +
      (any && !open ? '<i class="dot"></i>' : '') + (ui.showAll ? '' : `<em>${open ? '-' : '+'}</em>`) + '</button>';
  }
  const lr = $('lrows');
  lr.style.setProperty('--rh', rowH * G + 'px'); lr.style.setProperty('--ty', ty * G + 'px'); lr.style.width = x1w * G + 'px';
  if (lr.dataset.h !== h) { lr.dataset.h = h; lr.innerHTML = h; }
  const bar = $('lbar');
  bar.hidden = !scrolls;
  if (scrolls) {
    const trackH = fit * rowH, thumbH = Math.max(8, Math.floor(trackH * fit / rows.length));
    const thumbY = Math.floor((trackH - thumbH) * ui.layerScroll / Math.max(1, ui.layerMax));
    bar.style.height = trackH * G + 'px';
    bar.firstChild.style.cssText = `top:${thumbY * G}px;height:${thumbH * G}px`;
  }
  bind('lfoot', ui.showAll ? 'Show one step' : 'Show all layers');
  $('lfoot').title = ui.showAll ? 'Fold the list again: only the step you work on is open' : 'Unfold every step of both worlds (the list then scrolls)';
}

/** A section header clicked (PainterScreen.openSectionRow). */
function openSectionRow(sec) {
  if (ui.showAll) return;
  if (ui.openSection === sec && sec !== 0) return;
  if (ui.openSection === sec) { if (S.setup < 0) ui.openSection = S.sky ? 2 : 1; return; } // folding Set up goes back to the layer painted
  ui.openSection = sec;
  ui.openStep = sec > 0 && S.setup < 0 && S.sky === (sec === 2) ? ENTRIES[S.entry].step : 0;
}


function slider(id, min, max, step, value, tip) {
  return `<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"${tip ? ` title="${esc(tip)}"` : ''}>`;
}
const bind = (id, text) => { const el = $(id); if (el && el.textContent !== text) el.textContent = text; };
const setVal = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };

/** The game's buttonLabel: a shorter word when the full one would be cut, then an ellipsis. */
const buttonLabel = (l, w) => textW(l) > w && SHORT[l] ? SHORT[l] : l;
/** PainterScreen.toggle: a swatch and a name; a narrow one drops its swatch before it cuts its name. */
function toggleBtn(attrs, label, color, tip, on) {
  return `<button class="toggle${on ? ' on' : ''}" ${attrs} data-label="${esc(label)}" title="${esc(tip || '')}"><i class="sw" style="background:${hex(color)}"></i><span class="t">${esc(label)}</span></button>`;
}
/** Fits every toggle and button label in the panel as the game does (swatch dropped first, then SHORT words, then "..."). */
function fitButtons(root) {
  for (const b of root.querySelectorAll('button.toggle[data-label]')) {
    const w = Math.round(b.offsetWidth / G), l = b.dataset.label, sw = b.querySelector('.sw'), t = b.querySelector('.t');
    if (!w) continue;
    const short = SHORT[l] || l, drop = textW(l) > w - 18 && textW(short) <= w - 4;
    sw.hidden = drop; b.classList.toggle('nosw', drop);
    const text = drop ? buttonLabel(l, w - 4) : buttonLabel(l, w - 18);
    if (t.textContent !== text) t.textContent = text;
  }
  for (const b of root.querySelectorAll('button[data-short]')) {
    const w = Math.round(b.offsetWidth / G), l = b.dataset.short;
    if (!w) continue;
    const text = buttonLabel(l, w - (b.dataset.pad ? +b.dataset.pad : 4));
    const t = b.querySelector('.t') || b;
    if (t.textContent !== text) t.textContent = text;
  }
}
/** A button whose label shortens as the game's (rowButton, preset buttons). */
const sbtn = (attrs, label, tip, cls = '') => `<button ${attrs} class="${cls}" data-short="${esc(label)}" title="${esc(tip || '')}"><span class="t">${esc(label)}</span></button>`;
const help = t => `<p class="soft help">${esc(t)}</p>`;
const whole = () => '<div class="lbl whole">Whole layer</div>';
const nudge = (attr, what) => `<div class="grid4 nudge">${[-10, -1, 1, 10].map(d => `<button ${attr}="${d}"${what ? ` title="${esc(what)}"` : ''}>${d > 0 ? '+' : ''}${d}</button>`).join('')}</div>`;
/** Two buttons side by side, or under each other when a label would not fit (PainterScreen.buttonPair). */
function buttonPair(pw, a, b) {
  const half = Math.floor((pw - 12 - 4) / 2), side = textW(a[1]) + 4 <= half && textW(b[1]) + 4 <= half;
  const one = ([attrs, label, tip, off]) => `<button ${attrs}${off ? ' disabled' : ''} title="${esc(tip)}"><span class="t">${esc(label)}</span></button>`;
  return `<div class="${side ? 'grid2 pair' : 'stack pair'}">${one(a)}${one(b)}</div>`;
}

/**
 * The right panel (PainterScreen.rightPanel): where you are and what it is on its first two lines, then the settings of
 * the set-up page, the tool (Select, Stamp) or the layer; under a pixel layer the Brush and Limits fold open, with the
 * layer's help text under them.
 */
function renderPanel() {
  const p = $('panel'), pw = Math.round($('right').offsetWidth / G), cur = ENTRIES[S.entry];
  const toolPanel = S.setup < 0 && (S.tool === T.SELECT || S.tool === T.STAMP);
  let crumb = S.setup >= 0 ? 'Set up' : toolPanel ? 'Tool' : (S.sky ? 'Sky islands' : 'Ground') + ' > ' + STEPS[cur.step];
  if (textW(crumb) > pw - 12) crumb = (S.sky ? 'Sky' : 'Ground') + ' > ' + STEPS[cur.step];
  if (textW(crumb) > pw - 12) crumb = STEPS[cur.step];
  const name = S.setup >= 0 ? SETUP_PAGES[S.setup][0] : S.tool === T.SELECT ? 'Select' : S.tool === T.STAMP ? 'Stamp' : cur.name;
  let h;
  if (S.setup === 0) h = templatesSetup(pw);
  else if (S.setup === 1) h = imagesSetup(pw);
  else if (S.setup === 2) h = mapSetup(pw);
  else if (S.tool === T.SELECT) h = areaPanel();
  else if (S.tool === T.STAMP) h = stampPanel();
  else h = layerPanel(pw);
  const oldKey = p.dataset.scrollKey, scrollKey = [S.setup, toolPanel ? S.tool : '', S.view, S.sky, S.entry, S.lavaRiver, S.structureGameTab].join('/');
  const top = p.scrollTop;
  p.innerHTML = `<div class="phead"><div class="crumb">${esc(crumb)}</div><div class="pname"><span>${esc(name)}</span><span class="soft" id="pside"></span></div></div>` + h;
  if (hasFolds()) {
    // The layer's help text moves under the folds.
    const hp = p.querySelector(':scope > p.help');
    const f = document.createElement('div'); f.className = 'folds'; f.innerHTML = foldSections(false);
    p.append(f); if (hp) p.append(hp);
  }
  p.dataset.scrollKey = scrollKey;
  p.scrollTop = oldKey === scrollKey ? top : 0; // as in game: a new layer or tool starts at the top of its settings
  renderBrushColumn();
  fitLabels(p); fitButtons(p);
  fillList();
  drawPanelIcons();
  updatePanel();
  if (ui.showFold) { ui.showFold = false; const f = p.querySelector('.folds .fbody'); if (f) f.scrollIntoView({ block: 'nearest' }); }
}

/** Brush and Limits as two foldable sections, one open at a time (PainterScreen.foldSections). */
function foldSections(col) {
  let h = '';
  if (S.usesTip) {
    const t = S.tip, i = LAND_SHAPES.indexOf(t.shape), tip = SHAPE_TIPS[i];
    const shape = t.shape === 9 ? 'Image' : tip.includes(':') ? tip.slice(0, tip.indexOf(':')) : tip;
    const open = brushOpen();
    h += foldHeader(col ? 'foldBrushCol' : 'foldBrush', 'Brush', shape, open, 'Brush shape, edge, rotation, stretch, spray and symmetry (K)');
    if (open) h += `<div class="fbody brush${(col ? S.limitPanel && Math.round($('brushcol').offsetHeight / G) < 290 : isTight()) ? ' tight' : ''}">${brushFold()}</div>`;
  }
  h += foldHeader('foldLimits', 'Limits', S.limit.active ? 'on' : 'none', S.limitPanel, 'Paint limits: only paint at some heights, slopes, biomes or floors, or outside the selection (J)');
  if (S.limitPanel) h += `<div class="fbody limits${col || isTight() ? ' tight' : ''}">${limitFold()}</div>`;
  return h;
}
const isTight = () => $('panel').classList.contains('tight');
function foldHeader(act, name, info, open, tip) {
  return `<button class="fold${open ? ' open' : ''}" data-act="${act}" title="${esc(tip)}"><span>${name}</span>` +
    (open ? '' : `<span class="fi${info === 'on' ? ' lit' : ''}">${esc(info)}</span>`) + `<em>${open ? '-' : '+'}</em></button>`;
}

/** Ultrawide windows: the brush and the limits in a column of their own, between the map and the settings. */
function renderBrushColumn() {
  const c = $('bpanel'); if (!ui.brushColumn) { c.innerHTML = ''; return; }
  let h;
  if (S.limitable) {
    if (!S.usesTip) h = `<div class="bctitle">Brush</div>${help(S.tool === T.FILL ? 'Fill has no brush: it fills the whole connected area.'
      : S.tool === T.ERODE ? 'Erode always uses a soft round brush.' : 'A stamp has its own shape and size.')}<div class="folds">${foldSections(true)}</div>`;
    else h = `<div class="folds first">${foldSections(true)}</div>`;
  } else h = `<div class="bctitle">Brush</div>${help('Pick a painting tool to set its brush and its limits here.')}`;
  c.innerHTML = h;
  fitButtons(c);
}

/** The settings of the layer being painted (PainterScreen.rightContent). */
function layerPanel(pw) {
  switch (S.view) {
    case V.BIOMES: return biomePanel(pw);
    case V.FLOOR: return `<input class="search" id="q" placeholder="Search..." value="${esc(ui.blockQuery)}"><div class="list" id="list"></div>`;
    case V.HEIGHT: return S.sky ? islandPanel(pw) : heightPanel(pw);
    case V.WATER:
      if (S.sky) return `<div class="grid2 tg">${toggleBtn('data-water="1"', 'Lake', WATER, 'Paint a lake on an island')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land: dry island ground')}</div>` +
        help("A lake lies level, a block below the ground around it, with banks that hold it in. Within 40 blocks of the island's edge it spills over as a waterfall.");
      if (S.voidMode) return `<div class="grid2 tg">${toggleBtn('data-water="2"', 'Void', VOIDC, 'Paint void: nothing at all generates there')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land: fills void back in')}</div>` +
        help('Void leaves nothing at all: the land around it ends in island edges with rocky undersides. Eraser = back to normal.');
      return `<div class="grid2 tg">${toggleBtn('data-water="1"', 'Water', WATER, 'Paint water: lakes and seas')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land: lifts ground out of the water')}
        ${toggleBtn('data-water="3"', 'Lava', LAVA, 'Paint lava: lakes and seas of lava on a scorched basalt bed. Painted on high ground (a crater, a mountain hollow) it becomes a pool at the level of its rim')}
        ${toggleBtn('data-water="4"', 'Dry', DRY, 'Dry basin (sponge): ground below sea level stays dry, the sea does not pour in')}</div>
        <div class="lbl">Fill tool</div><div class="grid2 tg">${toggleBtn('data-basin="false"', 'Area', 0xF4E8D2, 'Fill paints the connected area of the same paint')}${toggleBtn('data-basin="true"', 'Basin', WATER, 'Flood basin: Fill pours water (or lava) into all connected painted ground below sea level')}</div>` +
        help('Water and lava carve beds below sea level. Land lifts the seabed out. Dry keeps a basin below sea level empty: give it a rim of land where it meets the sea. Void has its own layer.');
    case V.TREES:
      return `<div class="swrow"><i class="sw" id="trSw"></i><span class="val" id="trV"></span></div>${slider('tr', 0, MAX_TREE, 100, S.tree, "0% to 300% of the biome's own trees")}
        <div class="grid3 presets3">${[[0, 'None'], [1000, '100%'], [3000, 'Lush']].map(([v, l]) => sbtn(`data-tree="${v}"`, l, v / 10 + '%')).join('')}</div>` +
        help("Thins or thickens each biome's own trees, modded ones too. Eraser = biome default.");
    case V.ORES: case V.CAVES: case V.CAVE_SIZE: case V.CAVERNS: case V.CHASMS: return amountPanel();
    case V.CLIFFS: return cliffPanel(pw);
    case V.FROST:
      return `<div class="stack tg">${[[1, 'Frost', 'A snow cover on the ground and the trees, and ice on still water'], [2, 'Deep snow', 'Drifts of deep snow (2 to 5 layers) and ice'],
        [0, 'Thaw', 'No snow or ice at all, even in a snowy biome']].map(([v, l, tip]) => toggleBtn(`data-frost="${v}"`, l, frostColor(v), tip)).join('')}</div>` +
        help('Frost and deep snow work in any biome, warm ones too: the snow stays as the world is made. Thaw clears snow and surface ice from cold biomes. Eraser = the biome\'s own.');
    case V.COVER_DEPTH:
      return `<div class="swrow"><i class="sw" id="cdSw"></i><span class="val" id="cdV"></span></div>${slider('cd', 1, 16, 1, S.coverDepth, '1 to 16 blocks')}
        <div class="grid3 tg presets3">${[[1, 'Thin'], [4, 'Normal'], [10, 'Deep']].map(([v, l]) => toggleBtn(`data-cover="${v}"`, l, coverColor(v), v + (v === 1 ? ' block' : ' blocks'))).join('')}</div>` +
        help('How many blocks deep the top block goes: grass over that much dirt, or that much sand, snow, or any painted ground block. Thin soil shows rock right below. Eraser = normal.');
    case V.TREE_TYPE:
      return `<input class="search" id="q" placeholder="Search..." value="${esc(ui.treeQuery)}"><div class="list" id="list"></div>` +
        help("Swaps the trees a biome grows for this one. Tree density still sets how many; treeless biomes stay treeless. Eraser = the biome's own.");
    case V.SHORE:
      return `<div class="shorelist">${SHORES.slice(1).map(([n, c, tip], k) => toggleBtn(`data-shore="${k + 1}"`, n, c, tip)).join('')}</div>${whole()}
        <button id="autoShores" title="Give every unpainted coast a style that fits its land: sandy beaches on low ground, stony shores in the cold, cliffs where the land is high. Ctrl+Z undoes it">Auto shores</button>` +
        help('Paint along the waterline: the style shapes the land behind it and the bed in front. Eraser = natural coast.');
    case V.ROADS: return roadsPanel(pw);
    case V.REGIONS: return regionPanel(pw);
  }
  return '';
}

const FROM_BIOMES_TIP = 'Fill unpainted height from the painted biomes: mountains rise, plains roll, coasts slope to the water. Click again for another shape; Ctrl+Z undoes it';
function biomePanel(pw) {
  const edges = 'Edges: ' + S.biomeEdgesLabel.toLowerCase(), roomy = Math.round($('right').offsetHeight / G) >= 200;
  let h = `<input class="search" id="q" placeholder="Search..." value="${esc(ui.biomeQuery)}"><div class="list" id="list"></div>
    <div id="autoBox" class="autobox"${S.biomeId === AUTO_ID ? '' : ' hidden'}><button id="climate" title="Which biomes Auto uses: lowlands, hills and highlands of this climate (click for the next)"></button>
      <div class="hl" id="snV"></div>${slider('sn', 20, 250, 1, S.snowline, 'Where Auto turns to snowy slopes and peaks')}</div>
    <div class="grid2 pair"><button id="bNew" title="Design a biome: colors, sky, trees and flowers (as many as you like), floor">+ New</button><button id="bEdit">Edit</button></div>`;
  if (roomy) h += whole();
  if (S.sky) return h + `<button id="fromBiomes" title="${esc(FROM_BIOMES_TIP)}"><span class="t">Heights from biomes</span></button>`;
  return h + buttonPair(pw, ['id="climGrad"', 'Climate...', 'Hot to cold across the map: straight, hot centre or cold centre, filled with biomes that suit each band'],
    ['id="bEdges"', edges, 'How painted biomes meet: Sharp (on the pixel line), Natural (a small wobble), Wavy (winding borders), Blended (patches mix across the border)']);
}

/** Strength, erosion and (with Flatten) which way it works: the shaping tools' settings (PainterScreen.shapingRows). */
function shapingRows() {
  let h = '';
  if (S.tool === T.FLATTEN) h += `<div class="grid3 flat">${[['Level', 'Flatten both ways: fill hollows and cut bumps'], ['Raise', 'Raise only: fill hollows up to the height, never cut'],
    ['Lower', 'Lower only: cut bumps down to the height, never fill']].map(([l, tip], i) => sbtn(`data-set="flatten" data-v="${i}" data-flat="${i}"`, l, tip)).join('')}</div>`;
  h += setting('st', 1, 16, 1, 'Strength: blocks each dab of Raise, Lower or Flatten moves at the brush\'s highest point', 'strength');
  if (!S.thickness) h += setting('er', 1, MAX_EROSION, 1, 'How much rain falls: light weathering to deep gullies', 'erosion');
  return h;
}
function heightPanel(pw) {
  return `<div class="hrow"><span class="val" id="hY"></span><span class="soft" id="hSea"></span></div>
    ${slider('hS', S.minY, S.heightLimit, 1, Math.min(S.height, S.heightLimit), 'The height the Brush and Fill paint, up to the height limit (set in Map & edges)')}
    ${nudge('data-dh')}${shapingRows()}${whole()}` +
    buttonPair(pw, ['id="erAll"', 'Erode all', 'Erode all painted height at once (one undo step)'], ['id="fromBiomes"', 'From biomes', FROM_BIOMES_TIP]) +
    help('Brush sets an exact height. Raise and Lower push it, Smooth evens it out, Erode weathers it. Unpainted land stays vanilla.');
}
function islandPanel() {
  const thick = S.thickness;
  return `<div class="val" id="iV"></div>${thick ? slider('iS', 4, 160, 1, S.thicknessValue, 'How deep the Brush and Fill make islands hang')
    : slider('iS', S.minY, S.maxY, 1, S.skyHeight, 'How high the top of the island is that the Brush and Fill paint')}${nudge('data-di')}${shapingRows()}` +
    (thick ? '' : whole() + '<button id="erAll" title="Erode all island tops at once (one undo step)">Erode all</button>') +
    help(thick ? 'Thick islands hang deep in a rocky cone; thin ones are flat rafts. Unpainted: 40 blocks.'
      : 'Brush where an island should float: its top height. Raise a mountain on it, Lower a valley. Eraser removes island.');
}

function amountPanel() {
  const v = S.view;
  const presets = v === V.CAVE_SIZE ? [[400, 'Small'], [1000, '100%'], [2500, 'Huge']] : v === V.CAVERNS ? [[500, 'Few'], [1000, 'Some'], [3000, 'Vast']]
    : v === V.CHASMS ? [[500, 'Few'], [1000, 'Some'], [3000, 'Many']] : [[0, 'None'], [1000, '100%'], [3000, v === V.ORES ? 'Rich' : 'Many']];
  let h = `<div class="swrow"><i class="sw" id="amSw"></i><span class="val" id="amV"></span></div>
    ${slider('am', 0, MAX_UNDER, 250, amount(), '0% to 400% of normal, in steps of 25%')}
    <div class="grid3 presets3">${presets.map(([pv, l]) => sbtn(`data-amount="${pv}"`, l, pv / 10 + '%')).join('')}</div>`;
  if (v === V.ORES && S.sky) h += `<div class="lbl">Which ores</div><div class="grid2 mix">
    ${sbtn('data-mix="false"', 'By height', 'Islands get the ores that occur at their height: mostly coal, iron and copper')}
    ${sbtn('data-mix="true"', 'Full mix', 'Islands get every ore, deep ones (diamonds, redstone, gold) near their undersides')}</div>`;
  const hint = v === V.ORES ? (S.sky ? (S.oreMix ? 'How much ore the islands hold, modded ores too. Full mix: every ore, squeezed into each island, deepest ores near the underside. Eraser = normal.'
    : 'How much ore the islands hold, modded ores too. By height: each ore keeps its usual heights, so high islands mostly get coal, iron and copper. Eraser = normal.')
    : 'How much ore lies underground: every ore, modded ones too, and the big copper and iron veins. Each ore keeps its usual depths. Eraser = normal.')
    : v === V.CAVERNS ? "Huge halls between Y -50 and 28, tens of blocks wide and tall, under vanilla's caves. 100% = some; more joins them into vast open depths. Eraser = none."
    : v === V.CHASMS ? 'Long cracks a few blocks wide that open at the surface and drop 30 to 100 blocks, narrowing to the bottom. 100% = a few; 300% = a crack along every line. Eraser = none.'
    : v === V.CAVES ? (S.sky ? 'How many caves wind through the islands, kept well inside the rock so none opens through the top or the underside. Eraser = normal.'
      : "How many caves run underground: fewer fills vanilla's caves in, more adds tunnels and caverns. The surface itself is left as it is. Eraser = normal.")
      : (S.sky ? "How wide the islands' caves are. Eraser = normal." : "How wide caves are: small pinches vanilla's caves into narrow cracks, huge opens them into wide halls. Eraser = normal.");
  return h + help(hint);
}

/** Cliffs: how steep for painting cliffs; Arches: the arch settings, for the next arch or the selected one. */
function cliffPanel(pw) {
  if (!S.archMode) return `<div class="swrow"><i class="sw" id="clSw"></i><span class="val" id="clV"></span></div>
    ${slider('cl', 0, 1000, 1, S.cliff, '10% (gentle steps) to 100% (sheer walls with overhangs)')}
    <div class="grid3 presets3">${[[300, 'Gentle'], [650, 'Steep'], [1000, 'Sheer']].map(([v, l]) => sbtn(`data-cliff="${v}"`, l, v / 10 + '%')).join('')}</div>` +
    help('Paint over slopes: the land climbs in rock steps 9 to 17 blocks high, steeper the higher the %, with overhanging lips from 20% up. Flat ground stays flat. Eraser = no cliffs.');
  const bw = Math.floor((pw - 12 - 4) / 2), full = ARCH_BLOCKS.every(([, n]) => textW(n) <= bw - 18);
  let h = `<div class="lbl">${S.archSelected ? 'Selected arch' : 'New arch'}</div>
    <div class="hl" id="arV"></div>${slider('ar', 6, 120, 1, S.archRise, "How high the arch's middle stands over the ground")}
    <div class="hl" id="atV"></div>${slider('at', 3, 24, 1, S.archThickness, 'How thick the rock is at the top (the legs are thicker)')}
    <div class="grid2 tg arches">${ARCH_BLOCKS.map(([id, n]) => toggleBtn(`data-arch="${id}"`, full ? n : SHORT[n] || n, archColor(id), 'Arch made of ' + n.toLowerCase())).join('')}</div>`;
  if (S.archSelected) h += `<button id="archRemove" class="small14" title="Delete this arch (Ctrl+Z brings it back)">Remove arch</button>`;
  return h + help('Drag from one foot to the other (12 to 400 blocks). Click an arch to change it; the eraser removes one. Its legs reach down to the ground wherever it ends up.');
}
function archColor(id) {
  return { 'minecraft:sandstone': 0xE3D39A, 'minecraft:red_sandstone': 0xC0662A, 'minecraft:terracotta': 0x9A5A41, 'minecraft:deepslate': 0x4D4D52, 'minecraft:calcite': 0xE6E6E0 }[id] ?? 0x8F8F8F;
}

function roadsPanel(pw) {
  switch (S.roadsMode) {
    case 5: return structurePanel(pw);
    case 4: {
      const sel = S.selection;
      let h = '';
      if (sel) h += `<div class="lbl">${sel.kind === 'village' ? 'Village name' : sel.kind === 'river' ? 'River name' : 'Road name'}</div>
        <div class="namebox"><input id="nameIn" maxlength="24" placeholder="Type a name"><button id="dice" class="dice18" title="A random name"><i></i></button></div>`;
      const sbw = Math.max(textW('Off') + 10, Math.floor((pw - 12 - textW('Signposts') - 6) / 2)); // as in game
      h += `<div class="signs" style="--sbw:${sbw * G}px"><span>Signposts</span>
        <button data-sign="true" title="Wooden signposts at road junctions and village entrances, pointing the way to named villages">On</button>
        <button data-sign="false" title="No signposts in the world">Off</button></div>
        <button id="namesBtn" title="See, add and remove the words and shapes that random names are made of">Name parts...</button>`;
      return h + help(!sel ? 'Click a road, river or village on the canvas to name it. New villages get a name of their own; the dice gives a random one.'
        : sel.kind === 'village' ? 'Shown on the map, on signposts that point the way, and as a title when a player walks in.'
          : sel.kind === 'river' ? 'Shown on the map.' : 'Shown on the map, on junction signposts, and above the hotbar when a player steps onto it.');
    }
    case 3: return `<div class="val" id="spV"></div>${S.spawn ? '<button id="spRemove" class="small14" title="Back to the automatic spawn">Remove</button>' : ''}` +
      help(S.sky ? 'Click on an island: players first appear on its top, on the nearest safe block.'
        : !S.spawn ? 'Click where players should first appear. Unset, they start on painted land near the middle.'
          : 'Click to move it. Players appear on the nearest safe block: dry land, never in water or on leaves.');
    case 2: return `<div class="val" id="vlV"></div>` + help(S.sky
      ? 'Click on an island to place a village there. It needs an island about 200 blocks across. Eraser removes one.'
      : 'Click to place a village. Eraser removes one. Its style follows the biome: desert, snowy, taiga, savanna or plains, modded villages too.');
    case 1: {
      const lava = S.lavaRiver, how = S.freehand ? 'Drag from the source ' + (lava ? 'downhill' : 'to the sea') + '; the line is smoothed into curves.'
        : 'Click from the source ' + (lava ? 'downhill' : 'to the sea') + ', double-click or Enter to finish.';
      return `<div class="grid2 rkind">${[['false', 'Water', RIVER, 'Water river: flows downhill to the sea or into another river'],
        ['true', 'Lava', LAVA, 'Lava river: a shallow channel of lava stepping downhill, with scorched rock banks; no trees, villages or bridges near it']].map(([v, l, c, tip]) =>
        `<button data-lava="${v}" title="${esc(tip)}"><i class="sw" style="background:${hex(c)}"></i><span class="t">${l}</span></button>`).join('')}</div>
        <div class="lbl">${lava ? 'Lava width' : 'River width'}</div><div class="val" id="rwV"></div>${slider('rw', 3, ROAD_MAX, 1, S.riverWidth)}${snapToggle()}<div class="soft" id="rvN"></div>` +
        help(lava ? how + ' Lava steps down the slope in a shallow channel with scorched rock banks. Nothing grows beside it; roads stop at it and villages keep away. End it on another lava river to join it.'
          : S.sky ? how + ' It flows downhill across the island and pours off the edge as a waterfall.'
            : how + ' End it on another river and it joins it as a tributary. ' + (S.freehand ? 'Start on a node to branch off it (Click points moves nodes).' : 'Drag a node to move it.') + ' Eraser removes one.');
    }
    default: return `<div class="val" id="rdV"></div>${slider('rd', 1, ROAD_MAX, 1, S.roadWidth)}${snapToggle()}
      ${toggleBtn('id="hairT"', S.switchbacks ? 'Hairpins: on' : 'Hairpins: off', ACCENT, 'Roads drawn straight up a steep slope wind up it in hairpin bends (1 in 8 at most); gentle parts stay as drawn. Roads through a hill they cannot climb get a tunnel by themselves.', S.switchbacks)}
      <div class="lbl">Paving</div><input class="search" id="q" placeholder="Search..." value="${esc(ui.roadQuery)}"><div class="list" id="list"></div>`;
  }
}
const snapToggle = () => toggleBtn('id="snapT"', S.snap ? 'Snap to nodes' : 'Snapping off', ACCENT, 'Lines snap to nodes, to other lines (adding a junction), to villages and the spawn point. N switches it; hold Alt to skip it once', S.snap);

/** Structures: your own buildings or the game's structures to place, then the settings of the next one or the picked one. */
function structurePanel(pw) {
  const game = S.structureGameTab, sel = S.placeSel, building = sel ? sel.building : !game, tight = isTight();
  const hlp = tight ? 'Click the map to place it. Drag one to move it, the eraser removes it.' : game
    ? 'Click the map to place the structure picked. It is built as the game builds it, there, whatever the biome. Drag one to move it, click one to change it, the eraser removes one.'
    : 'Click the map to place the building picked. Add .nbt, .schem or .litematic files (or drop them on this page) to keep them in your library. Drag one to move it, click one to change it, the eraser removes one.';
  let h = `<div class="grid2 tabs">${sbtn('data-stab="false"', 'Buildings', 'Your own buildings: .nbt, .schem and .litematic files')}${sbtn('data-stab="true"', 'Game', 'Structures of the game: villages, temples, ruins')}</div>
    <input class="search" id="q" placeholder="Search..." value="${esc(game ? ui.structureQuery || '' : ui.buildingQuery || '')}"><div class="list" id="list"></div>`;
  // Stacked when the two do not fit side by side (the game's own panel has one Open folder button here).
  if (!game) h += buttonPair(pw, ['id="bAdd"', 'Add files...', 'Your building library, kept in this browser: add .nbt, .schem or .litematic files (or drop them on this page)'],
    ['id="bDel"', 'Delete', 'Take the picked building file out of your library (buildings already placed stay in the painting)']);
  else h += `<button id="rsCycle" title="${esc(randomTip(S.randomStructures) + '. Click for the next choice (also under Map & edges)')}">${esc(randomOnes(pw))}</button>`;
  h += `<div class="lbl">${sel ? 'Selected' : 'Next one'}</div>
    <button id="pTurn" title="${building ? 'Turn it a quarter clockwise' : 'Turn it a quarter clockwise (structures that pick their own turn may ignore it)'}"></button>`;
  if (building) h += `<div class="grid2 tg">${toggleBtn('id="pMirror"', 'Mirror', ACCENT, 'Flip it front to back', S.placeMirror)}${toggleBtn('id="pLevel"', 'Level', 0x8FB36A, 'Level the ground under it into a pad that blends into the land (off: it stands on the land as it lies)', S.placeFlatten)}</div>
    <div class="hl" id="plV"></div>${slider('pl', -32, 32, 1, S.placeLift, 'Raise it, or sink it into the ground (a cellar, a ship in the sand)')}`;
  if (sel) h += `<button id="pRemove" title="Delete it (Ctrl+Z brings it back)">Remove</button>`;
  return h + help(hlp);
}

// ---- the set-up pages ------------------------------------------------------------------------------------------------
const KIND_COLORS = [0x7FD1AE, 0x5B8FD6, 0x8FC866, 0xE3C98A, 0x9ACD6B, 0x5B8FD6, 0xA5D67B, 0xCFDBE6, 0x8C8279, 0xD87C43,
  0x3F7FD0, 0xE0642A, 0xEFDCA4, 0x3EA04A, 0x6FB4F2, 0xC9B6E8, 0xB8D4F0];
function templatesSetup(pw) {
  return `<div class="list" id="tlist"></div>
    <button id="pgBuild" class="go" title="Starter worlds: tune the picked template with a live preview, then build it">${textW('Settings & build...') + 4 <= pw - 12 ? 'Settings &amp; build...' : 'Build...'}</button>
    <div class="lbl">Share code</div>` + buttonPair(pw, ['id="pgCopy"', 'Copy', 'Copy this painting as a code to send to a friend'],
    ['id="pgLoad"', 'Load', 'Load the painting code you copied (Ctrl+Z brings yours back)']) +
    `<div class="lbl">Painting file</div>` + buttonPair(pw, ['id="pgSave"', 'Save file', "Download this painting as a .landpaint file. To open it in game, drop it on the painter's window (or on Saves to keep it there); this page opens it too"],
    ['id="pgOpen"', 'Open...', 'Open a .landpaint painting file (or an older .cwpm), or a text file holding a share code (you can also drop one on the page)']);
}
function imagesSetup(pw) {
  let h = `<button id="sImport" title="Height and biome maps as PNG images: a drawn map becomes biomes, a height map becomes land, with its rivers and lakes">Import a picture...</button>` +
    help('Or drop a PNG on this page.') + '<div class="lbl">Trace</div>';
  if (!ui.trace) h += help('An imported picture can lie faintly over the map, to paint along.');
  else h += `<div class="grid2 trace">${sbtn('data-trace="false"', 'Off', 'Hide the picture (T)')}${sbtn('data-trace="true"', 'Show', 'Show ' + (ui.trace.name || 'the picture') + ' faintly over the map, to trace it by hand (T)')}</div>`;
  return h + '<div class="lbl">Export as PNG</div>' + buttonPair(pw, ['id="sExpH"', 'Heights', 'Save the heights as a grey PNG'],
    ['id="sExpB"', 'Biomes', 'Save the biomes as a coloured PNG', !S.biomes.length]);
}
const RULES = [['Vanilla', 'normal Minecraft terrain, blended into yours'], ['Ocean', 'endless ocean'], ['Repeat', 'the painting again and again, blended where copies meet'],
  ['Mirror', 'the painting mirrored, so its edges always meet'], ['Void', 'nothing at all']];
function mapSetup(pw) {
  const iw = pw - 12, size = sizeText(S.w * S.bpp) + ' × ' + sizeText(S.h * S.bpp);
  return `<button id="mSize" title="Painted area and detail: any width and height up to 131k blocks">${esc(textW('Size: ' + size + '...') + 4 <= iw ? 'Size: ' + size + '...' : size)}</button>
    <div class="lbl">Outside the map</div><div class="grid2 rules">${RULES.map(([n, t], i) => `<button data-rule="${i}" title="${esc('Outside the map: ' + t)}"${i === 4 ? ' class="span2"' : ''}>${n}</button>`).join('')}</div>
    <div class="lbl">Random structures</div><div class="grid2 rstr">${[0, 2, 1].map(i => `<button data-rs="${i}" title="${esc(randomTip(i))}"${i === 1 ? ' class="span2"' : ''}>${RANDOM_LABELS[i]}</button>`).join('')}</div>
    <div class="hl" id="egV"></div>${slider('eg', 0, 512, 1, Math.min(512, S.edge), 'How far past the canvas your land runs on while it blends into what lies outside, in blocks; tall edges get more room. 0 is a hard cut')}
    <div class="hl" id="hlL"></div>${slider('hl', S.minHeightLimit, S.maxY, 1, S.heightLimit, "Height limit: no tool paints land above this Y and peaks round off just under it. Vanilla's mountains reach about Y 250; up to the build limit")}
    <div class="hl" id="smV"></div>${slider('sm', 0, 100, 1, S.smooth, '0% keeps pixel steps sharp, 100% rounds hills and coasts')}
    <button id="mClear" class="clear" title="Erase everything and go back to Templates (Ctrl+Z brings it back)"></button>`;
}

/** As the game's Ui.fit: a button's name that is too long ends in an ellipsis instead of running out of the button. */
const RANDOM_LABELS = ['All', 'Underground only', 'None'], RANDOM_WORDS = ['all', 'underground', 'none'];
function randomTip(r) {
  return 'Random structures on painted land: ' + ['all, wherever the game or a mod puts them, as in a normal world',
    'only hidden ones (mineshafts, trial chambers, ancient cities, dungeons). Nothing on the surface but what you place',
    'none but what you place. Strongholds stay in every setting: they are the way to the End'][r];
}
function randomOnes(pw) {
  const full = 'Random ones: ' + RANDOM_WORDS[S.randomStructures];
  return textW(full) + 4 <= pw - 12 ? full : 'Random: ' + RANDOM_WORDS[S.randomStructures];
}

// ---- named regions (the game's regionPanel) -----------------------------------------------------------------------
const REGION_COLORS = [0xFFD54F, 0xFF8A65, 0xF48FB1, 0xB39DDB, 0x81D4FA, 0x80CBC4, 0xAED581, 0xFFF3C4];
function regionPanel(pw) {
  let h = '';
  const sel = S.region;
  if (sel) {
    h += `<div class="lbl">Name</div><div class="namebox"><input id="rgName" maxlength="32" placeholder="Type a name"><button id="rgDice" class="dice18" title="A random name"><i></i></button></div>
      <div class="lbl">Second line</div><input id="rgLine" class="rgline" maxlength="40" placeholder="Optional">
      <div class="rcolors">${REGION_COLORS.map(c => `<button data-rcolor="${c}" title="Colour on the map and of the name in game" style="--c:${hex(c)}"></button>`).join('')}</div>
      <button id="rgDel" title="Delete this region (Ctrl+Z brings it back)">Delete</button>`;
  }
  if (S.regionCount) h += `<div class="list rlist" id="rlist"></div>`;
  h += `<button id="namesBtn" title="See, add and remove the words and shapes that random names are made of">Name parts...</button>`;
  return h + help(!S.regionCount
    ? 'Drag around an area to make it a region, then type its name. The name pops up in game when a player walks in. The land itself does not change.'
    : !sel ? 'Drag around an area for a new region, or click one to change it.'
      : 'Shift-drag adds to it, Ctrl-drag cuts from it. The brush paints more of it.');
}
/** The list of regions: "+ New region", then each one; rows change in place, so typing a name keeps its box. */
function fillRegions() {
  const l = $('rlist'); if (!l) return;
  const rows = [['0', '+ New region', 0xFFFFFF, 'The brush and Fill start a new region'],
    ...S.regions.map((r, i) => [String(i + 1), r.name, r.color, r.name + (r.here ? ': change it, or paint more of it with the brush' : ': not on this map yet, paint it with the brush')])];
  const key = JSON.stringify([rows, S.pickedRegion]);
  if (l.dataset.k === key) return;
  l.dataset.k = key;
  // As many rows as fit, 4 at least (as in game).
  l.style.flex = `0 1 ${rows.length * 12 * G}px`;
  l.innerHTML = rows.map(([v, n, c, tip]) => `<button class="row${+v === S.pickedRegion ? ' on' : ''}" data-rpick="${v}" title="${esc(tip)}"><i class="sw" style="background:${hex(c)}"></i><span class="t">${esc(n)}</span></button>`).join('');
}
function updateRegionPanel() {
  const r = S.region;
  if (r) {
    for (const [id, v] of [['rgName', r.name], ['rgLine', r.line]]) {
      const el = $(id);
      // As the game: what is typed stays (give or take a space being typed).
      if (el && document.activeElement !== el && el.value !== v) el.value = v;
    }
    for (const b of document.querySelectorAll('[data-rcolor]')) b.classList.toggle('on', +b.dataset.rcolor === r.color);
  }
  fillRegions();
  if (S.focusRegion) { const n = $('rgName'); if (n) { n.value = r ? r.name : n.value; n.focus(); n.select(); if (innerWidth <= 640) $('right').classList.add('open'); } }
}

function fitLabels(root) {
  for (const b of root.querySelectorAll('button.toggle')) for (const n of [...b.childNodes]) if (n.nodeType === 3 && n.textContent.trim()) { const t = document.createElement('span'); t.className = 't'; n.replaceWith(t); t.textContent = n.textContent.trim(); }
}



const amount = () => S.view === V.ORES ? S.ore : S.view === V.CAVES ? S.cave : S.view === V.CAVERNS ? S.cavern : S.view === V.CHASMS ? S.chasm : S.caveSize;



function updatePanel() {
  const pw = Math.round($('right').offsetWidth / G);
  const at = 'Height Y ' + S.height, rel = S.height - S.sea, sea = rel < 0 ? 'sea ' + rel : 'sea +' + rel;
  bind('hY', at); bind('hSea', textW(at) + 6 + textW(sea) <= pw - 12 ? sea : '');
  setVal('hS', S.height);
  const hs = $('hS'); if (hs && +hs.max !== S.heightLimit) { hs.max = S.heightLimit; hs.value = Math.min(S.height, S.heightLimit); }
  setLabel('st', 'Strength ' + S.strength, S.strength); setLabel('er', 'Erosion ' + S.erosion, S.erosion);
  for (const b of document.querySelectorAll('[data-flat]')) b.classList.toggle('on', +b.dataset.flat === S.flatten);
  bind('iV', S.thickness ? S.thicknessValue + ' blocks deep' : 'Top Y ' + S.skyHeight); setVal('iS', S.thickness ? S.thicknessValue : S.skyHeight);
  for (const b of document.querySelectorAll('[data-water]')) b.classList.toggle('on', waterOn(+b.dataset.water));
  bind('trV', S.tree / 10 + '% of normal'); setVal('tr', S.tree); if ($('trSw')) $('trSw').style.background = hex(treeColor(S.tree));
  for (const b of document.querySelectorAll('[data-tree]')) b.classList.toggle('on', +b.dataset.tree === S.tree);
  const a = amount(); bind('amV', a / 10 + '% of normal'); setVal('am', a); if ($('amSw')) $('amSw').style.background = hex(amountColor(S.view, a));
  for (const b of document.querySelectorAll('[data-amount]')) b.classList.toggle('on', +b.dataset.amount === a);
  bind('clV', S.cliff / 10 + '% steep'); setVal('cl', S.cliff); if ($('clSw')) $('clSw').style.background = hex(amountColor(V.CLIFFS, S.cliff));
  for (const b of document.querySelectorAll('[data-cliff]')) b.classList.toggle('on', +b.dataset.cliff === S.cliff);
  bind('arV', 'Rise ' + S.archRise + ' blocks'); setVal('ar', S.archRise); bind('atV', 'Thickness ' + S.archThickness); setVal('at', S.archThickness);
  for (const b of document.querySelectorAll('[data-arch]')) b.classList.toggle('on', b.dataset.arch === S.archBlock);
  for (const b of document.querySelectorAll('[data-mix]')) b.classList.toggle('on', (b.dataset.mix === 'true') === S.oreMix);
  for (const b of document.querySelectorAll('[data-sign]')) b.classList.toggle('on', (b.dataset.sign === 'true') === S.signposts);
  const ni = $('nameIn'); if (ni && S.selection && document.activeElement !== ni && ni.value !== S.selection.name) ni.value = S.selection.name;
  bind('spV', S.spawn ? S.spawn.x + ', ' + S.spawn.z + (S.spawn.sky ? ' on an island' : '') : 'Not set');
  bind('vlV', S.villages + ' placed');
  const rwt = S.riverWidth + ' blocks at the source';
  bind('rwV', textW(rwt) <= pw - 12 ? rwt : S.riverWidth + ' blocks'); setVal('rw', S.riverWidth);
  const nr = S.lavaRiver ? S.lavaRivers : S.rivers;
  bind('rvN', nr + (S.lavaRiver ? (nr === 1 ? ' lava river' : ' lava rivers') : (nr === 1 ? ' river' : ' rivers')));
  for (const b of document.querySelectorAll('[data-lava]')) b.classList.toggle('on', (b.dataset.lava === 'true') === S.lavaRiver);
  bind('rdV', S.roadWidth + ' blocks'); setVal('rd', S.roadWidth);
  const ab = $('autoBox'); if (ab) ab.hidden = S.biomeId !== AUTO_ID;
  const be = $('bEdit');
  if (be) {
    const c = S.biomes.find(b => b.custom && b.id === S.biomeId);
    be.disabled = !c; be.title = c ? 'Edit ' + c.name : 'Pick one of your custom biomes to edit it';
  }
  bind('climate', 'Climate: ' + S.climateName); bind('snV', 'Snow from Y ' + (S.sea + S.snowline)); setVal('sn', S.snowline);
  for (const b of document.querySelectorAll('[data-shore]')) b.classList.toggle('on', +b.dataset.shore === S.shore);
  for (const b of document.querySelectorAll('[data-basin]')) b.classList.toggle('on', (b.dataset.basin === 'true') === S.floodBasin);
  for (const b of document.querySelectorAll('[data-frost]')) b.classList.toggle('on', +b.dataset.frost === S.frost);
  for (const b of document.querySelectorAll('[data-cover]')) b.classList.toggle('on', +b.dataset.cover === S.coverDepth);
  bind('cdV', S.coverDepth + (S.coverDepth === 1 ? ' block' : ' blocks')); setVal('cd', S.coverDepth); if ($('cdSw')) $('cdSw').style.background = hex(coverColor(S.coverDepth));
  // Structures.
  for (const b of document.querySelectorAll('[data-stab]')) b.classList.toggle('on', (b.dataset.stab === 'true') === S.structureGameTab);
  bind('pTurn', 'Faces ' + TURN_NAMES[S.placeRotation]);
  const lift = S.placeLift === 0 ? 'On the ground' : S.placeLift > 0 ? S.placeLift + ' above the ground' : -S.placeLift + ' sunk in';
  bind('plV', lift); setVal('pl', S.placeLift);
  if (S.view === V.ROADS && S.roadsMode === 5 && S.setup < 0) {
    let count = S.placements + ' placed';
    if (textW(count) > pw - 18 - textW('Structures')) count = String(S.placements);
    bind('pside', count);
  }
  const bd = $('bDel'); if (bd) { const f = S.nextBuilding.startsWith('file:') ? S.nextBuilding.slice(5) : ''; bd.disabled = !f; bd.dataset.file = f; }
  // Map & edges.
  for (const b of document.querySelectorAll('[data-rule]')) b.classList.toggle('on', +b.dataset.rule === S.outside);
  for (const b of document.querySelectorAll('[data-rs]')) b.classList.toggle('on', +b.dataset.rs === S.randomStructures);
  if (S.view === V.REGIONS && S.setup < 0) updateRegionPanel();
  bind('rsCycle', randomOnes(pw)); if ($('rsCycle')) $('rsCycle').title = randomTip(S.randomStructures) + '. Click for the next choice (also under Map & edges)';
  const eb = 'Edge blend ' + S.edge; bind('egV', textW(eb + ' blocks') <= pw - 12 ? eb + ' blocks' : eb); setVal('eg', Math.min(512, S.edge));
  if ($('hlL')) { // "Height limit Y 250 (vanilla)", else without "(vanilla)"
    let lt = 'Height limit Y ' + S.heightLimit + (S.heightLimit === S.vanillaLimit ? ' (vanilla)' : '');
    if (textW(lt) > pw - 12) lt = 'Height limit Y ' + S.heightLimit;
    bind('hlL', lt); setVal('hl', S.heightLimit);
  }
  bind('smV', 'Smoothness ' + S.smooth + '%'); setVal('sm', S.smooth);
  const mc = $('mClear');
  if (mc) {
    const armed = Date.now() < ui.clearArmed;
    let cl = armed ? 'Sure? Click again' : 'Clear painting...';
    if (textW(cl) + 4 > pw - 12) cl = armed ? 'Sure?' : 'Clear...';
    bind('mClear', cl); mc.classList.toggle('armed', armed);
  }
  for (const b of document.querySelectorAll('[data-trace]')) b.classList.toggle('on', (b.dataset.trace === 'true') === !!(ui.trace && ui.trace.on));
  if (S.tool === T.SELECT) updateAreaPanel();
  updateToolPanels();
  for (const r of document.querySelectorAll('#list .row')) r.classList.toggle('on', r.dataset.id === selectedListId());
  for (const r of document.querySelectorAll('#tlist .row')) r.classList.toggle('on', +r.dataset.tkind === ui.kind);
  for (const id of ['snapT', 'hairT']) { const b = $(id); if (b) b.classList.toggle('on', id === 'snapT' ? S.snap : S.switchbacks); }
  relabel('snapT', S.snap ? 'Snap to nodes' : 'Snapping off'); relabel('hairT', S.switchbacks ? 'Hairpins: on' : 'Hairpins: off');
  for (const b of document.querySelectorAll('#pMirror,#pLevel')) b.classList.toggle('on', b.id === 'pMirror' ? S.placeMirror : S.placeFlatten);
}
/** A toggle's name changed (Snap, Hairpins): fit it again. */
function relabel(id, l) { const b = $(id); if (b && b.dataset.label !== l) { b.dataset.label = l; fitButtons(b.parentElement); } }
/** A named slider (the game's setting()): its name with the value, and the slider. */
function setLabel(id, text, v) { bind(id + 'V', text); setVal(id, v); }

// The water toggles: which one is lit, as in game (Water vs Land; Void vs Land; Lake vs Land).
function waterOn(v) {
  if (S.sky) return v === 1 ? S.water === 1 : S.water !== 1;
  if (S.voidMode) return v === 2 ? S.water === 2 : S.water !== 2;
  return S.water === v;
}


const selectedListId = () => S.view === V.FLOOR ? S.blockId : S.view === V.ROADS ? (S.roadsMode === 5 ? (S.structureGameTab ? S.nextStructure : S.nextBuilding) : S.roadBlock)
  : S.view === V.TREE_TYPE ? S.treeType : S.biomeId;

/** The entry lists of the panel (PainterScreen.entryList): rows 12 high, swatch, name, and a mod's name where there is room. */
function fillList() {
  const tl = $('tlist');
  if (tl) { // Set up > Templates: the kinds, as long as fits (4 rows at least)
    const kinds = tplInit().kinds;
    tl.style.flex = `0 1 ${kinds.length * 12 * G}px`;
    tl.innerHTML = kinds.map((k, i) => `<button class="row${i === ui.kind ? ' on' : ''}" data-tkind="${i}" title="${esc('template:' + k.title + ' ' + k.description)}">` +
      `<i class="sw" style="background:${hex(KIND_COLORS[i % KIND_COLORS.length])}"></i><span class="t">${esc(k.title)}</span></button>`).join('');
    return;
  }
  const list = $('list'); if (!list) return;
  let items, q;
  if (S.view === V.BIOMES) {
    q = ui.biomeQuery;
    const custom = S.biomes.filter(b => b.custom).map(b => [b.id, b.name, b.color, 'custom']);
    const known = new Set(CATALOG.biomes.map(b => b[0]));
    const modded = S.biomes.filter(b => !b.custom && !known.has(b.id)).map(b => [b.id, b.name, b.color, b.id.split(':')[0]]);
    items = [[AUTO_ID, 'Auto (by height)', biomeColor[AUTO_ID], ''], ...custom, ...CATALOG.biomes.map(([id, n]) => [id, n, biomeColor[id], '']), ...modded];
  } else if (S.view === V.FLOOR) {
    q = ui.blockQuery; items = CATALOG.blocks.map(([id, n, c]) => [id, n, c, '']);
  } else if (S.view === V.TREE_TYPE) {
    q = ui.treeQuery; items = CATALOG.trees.map(([id, n]) => [id, n, treeTypeColor(id), id.startsWith('minecraft:') ? '' : id.split(':')[0]]);
  } else if (S.roadsMode === 5 && S.structureGameTab) {
    q = ui.structureQuery || ''; items = CATALOG.structures.map(([id, n, c]) => [id, n, c, '']);
  } else if (S.roadsMode === 5) {
    q = ui.buildingQuery || ''; items = JSON.parse(E.buildings()).map(b => [b.id, b.name, b.color, '', b.file]);
  } else {
    q = ui.roadQuery;
    items = [...ROAD_BLOCKS.map(id => [id, CATALOG.blockNames[id] || id, CATALOG.allBlocks[id] || 0x888888, '']),
      ...CATALOG.blocks.filter(b => !ROAD_BLOCKS.includes(b[0])).map(([id, n, c]) => [id, n, c, ''])];
  }
  const qq = (q || '').trim().toLowerCase();
  if (qq) items = items.filter(([id, n]) => n.toLowerCase().includes(qq) || id.includes(qq));
  // Structures: as long as the list, at least 8 rows where there is room, so the settings stay close under a short one.
  list.style.flex = S.roadsMode === 5 && S.view === V.ROADS ? `0 1 ${Math.max(8, items.length) * 12 * G}px` : '';
  list.classList.toggle('short3', S.roadsMode === 5 && S.view === V.ROADS);
  const sel = selectedListId();
  list.innerHTML = items.length ? items.map(([id, n, c, tag, file]) => `<button class="row${id === sel ? ' on' : ''}" data-id="${esc(id)}"${file ? ` data-file="${esc(file)}"` : ''} title="${esc(id)}">` +
    `<i class="sw" style="background:${hex(c)}"></i><span class="t">${esc(n)}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</button>`).join('')
    : '<div class="soft empty">Nothing found</div>';
  // As in game: the mod's name shows only where the whole name and it both fit.
  const lw = Math.round(list.clientWidth / G) - 4 - 20;
  for (const r of list.querySelectorAll('.row .tag')) if (textW(r.previousElementSibling.textContent) + textW(r.textContent) + 4 > lw) r.remove();
  // As in game the list keeps its scroll: it starts at the top for each layer and never jumps to the picked entry.
}

function treeColor(p) { return p <= 1000 ? mix(0xD9C49A, 0x7DBE5A, p / 1000) : mix(0x7DBE5A, 0x2F5E2A, (p - 1000) / 2000); }
function amountColor(v, p) {
  const [none, normal, most] = v === V.ORES ? [0xCFC6B8, 0xE0A93A, 0x8A3FC8] : v === V.CAVES ? [0xE9E1D2, 0x8C7E96, 0x231B2B]
    : v === V.CAVERNS ? [0xE9E1D2, 0x8A6FA0, 0x2A1838] : v === V.CHASMS ? [0xE9E1D2, 0x9A7458, 0x2B1A12]
    : v === V.CLIFFS ? [0xE9E1D2, 0x6E655E, 0x6E655E] : [0xE3EEF7, 0x7C9CC0, 0x1F3E66];
  return p <= 1000 ? mix(none, normal, p / 1000) : mix(normal, most, Math.min(1, (p - 1000) / (MAX_UNDER - 1000)));
}
function frostColor(v) { return v === 2 ? 0xFFFFFF : v === 1 ? 0xCFE6F5 : 0xE0B070; }
function coverColor(d) { return mix(0xE7D5B5, 0x5E3E26, Math.max(0, Math.min(1, (d - 1) / 15))); }
const treeTypeColors = {};
function treeTypeColor(id) { return treeTypeColors[id] ??= E.biomeColor(id); }
function mix(a, b, t) {
  const c = s => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return c(16) << 16 | c(8) << 8 | c(0);
}






let toastTimer;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; ui.infoDirty = true; }, 2800);
  $('coords').hidden = true; // as in game: the map's coordinates give way to a message
}

// ---- input --------------------------------------------------------------------------------------------------------
function call(fn) { fn(); refresh(); }

function bindInput() {
  $('undo').onclick = () => call(() => E.action('undo'));
  $('redo').onclick = () => call(() => E.action('redo'));
  $('saves').onclick = () => openSaves();
  $('clearAll').onclick = () => clearAll($('clearAll'), 'Clear all');
  $('preview3d').onclick = () => openPreview(view.x, view.y);
  // The list fits its rows to its height, which a closed drawer does not have: lay it out again once it is open.
  $('panelsL').onclick = () => { $('left').classList.toggle('open'); $('right').classList.remove('open'); renderLeft(); };
  $('panelsR').onclick = () => { $('right').classList.toggle('open'); $('left').classList.remove('open'); };
  $('toolbar').addEventListener('click', e => { const b = e.target.closest('.tool'); if (b) call(() => E.pickTool(b.dataset.tb)); });
  $('toolbar').addEventListener('input', e => { if (e.target.id === 'size') { const f = e.target.value / 1000; call(() => setv('brush', Math.round(f * f * S.maxBrush))); } });
  // The layer list: a layer, a set-up page, a section or a step folds open; "Show all layers" under it.
  $('left').addEventListener('click', e => {
    const r = e.target.closest('[data-entry]');
    if (r) { call(() => E.selectEntry(+r.dataset.entry)); if (innerWidth <= 640) $('left').classList.remove('open'); return; }
    const pg = e.target.closest('[data-page]'); if (pg) { call(() => E.openSetup(+pg.dataset.page)); if (innerWidth <= 640) $('left').classList.remove('open'); return; }
    const st = e.target.closest('[data-step]');
    if (st) { const sec = +st.dataset.sec, s = +st.dataset.step, was = !ui.showAll && ui.openSection === sec && ui.openStep === s;
      ui.showAll = false; ui.openSection = sec; ui.openStep = was ? -1 : s; return renderLeft(); }
    const sc = e.target.closest('[data-sec]'); if (sc) { openSectionRow(+sc.dataset.sec); return renderLeft(); }
    if (e.target.closest('#lfoot')) { ui.showAll = !ui.showAll; ui.shownFor = null; return renderLeft(); }
  });
  $('left').addEventListener('wheel', e => {
    if (!ui.layerMax || !e.target.closest('#lrows,#lbar')) return;
    e.preventDefault(); ui.layerScroll = Math.max(0, Math.min(ui.layerMax, ui.layerScroll + Math.sign(e.deltaY))); renderLeft();
  }, { passive: false });
  $('lbar').addEventListener('pointerdown', e => {
    const bar = $('lbar'); bar.setPointerCapture(e.pointerId);
    const go = ev => { const r = bar.getBoundingClientRect(); ui.layerScroll = Math.round(Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)) * ui.layerMax); renderLeft(); };
    go(e); bar.onpointermove = ev => { if (ev.buttons & 1) go(ev); };
  });
  for (const side of [$('right'), $('brushcol')]) {
    side.addEventListener('click', e => panelClick(e));
    side.addEventListener('input', e => panelInput(e));
    side.addEventListener('change', e => { const t = e.target; if (t.dataset.aden) call(() => E.areaDensity(t.dataset.aden, +t.value)); });
    // Sliders that edit the selected arch or building apply when let go: one undo step per drag (as in game).
    side.addEventListener('pointerup', () => { if (S.archSelected || S.placeSel) call(() => E.action('endStroke')); });
  }
  $('right').addEventListener('keydown', e => {
    if (/^(nameIn|stampName|rgName|rgLine)$/.test(e.target.id) && (e.key === 'Enter' || e.key === 'Escape')) { e.target.blur(); if (e.target.id.startsWith('rg')) e.target.setSelectionRange(0, 0); $('map').focus(); }
  });
  $('chipOverlay').onclick = () => call(() => E.action('overlay'));
  $('chipImage').onclick = toggleTrace;
  $('chipOverlay').title = 'How strongly the other layers show under this one: biome colours and borders, water edges (O)';
  $('busyStop').onclick = () => ui.busy && ui.busy.stop();
  bindMap();
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', e => { if (e.key === 'Alt') { ui.alt = false; ui.snap = E.setAlt(false); } });
  addEventListener('blur', () => { if (ui.alt) { ui.alt = false; ui.snap = E.setAlt(false); } });
  document.addEventListener('keyup', e => { if (e.code === 'Space') ui.space = false; });
  addEventListener('resize', () => { guiScale(); tightPanel(); fitHeader(); refresh(true); });
  fitHeader(); document.fonts.ready.then(() => { fitHeader(); refresh(true); });
  // Files dropped anywhere: building files go to the library, else a .landpaint painting, a share code, a stamp or a picture.
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault();
    const fs = [...e.dataTransfer.files]; if (!fs.length) return;
    if (fs.some(f => /\.(nbt|schem|schematic|litematic)$/i.test(f.name))) return addBuildings(fs);
    openFile(fs[0]);
  });
  $('pngIn').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) loadImage(f); };
  $('fileIn').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
    if (fs.some(f => /\.(nbt|schem|schematic|litematic)$/i.test(f.name))) return addBuildings(fs); openFile(fs[0]); };
}

function panelClick(e) {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  const d = t.dataset;
  if (d.aid !== undefined) { const g = ui.selPick === 'ground'; ui.selPick = null; return call(() => E.areaPick(g, d.aid)); }
  if (d.set !== undefined) return call(() => setv(d.set, d.v));
  if (d.act !== undefined) {
    if (d.act.startsWith('fold')) ui.showFold = true;
    return call(() => E.action(d.act));
  }
  if (d.js !== undefined) return PANEL_JS[d.js](t, e);
  if (d.basin) return call(() => setv('floodBasin', d.basin));
  if (d.frost) return call(() => setv('frost', d.frost));
  if (d.cover) return call(() => setv('coverDepth', d.cover));
  if (d.selpick) { ui.selPick = d.selpick; ui.areaQuery = ''; refresh(); const q = $('aq'); if (q) q.focus(); return; }
  if (d.ash) return call(() => E.areaShift(+d.ash));
  if (d.tkind) { ui.kind = +d.tkind; return updatePanel(); }
  if (d.lava) return call(() => setv('lavaRiver', d.lava));
  if (d.stab) { return call(() => setv('structureGameTab', d.stab)); }
  if (d.cliff) return call(() => setv('cliff', d.cliff));
  if (d.arch) return call(() => setv('archBlock', d.arch));
  if (d.rule) return call(() => setv('outsideRule', d.rule));
  if (d.rs) return call(() => setv('randomStructures', d.rs));
  if (d.rpick !== undefined) return call(() => setv('pickRegion', d.rpick));
  if (d.rcolor) return call(() => setv('regionColor', d.rcolor));
  if (d.trace) { if (ui.trace && ui.trace.on !== (d.trace === 'true')) toggleTrace(); return; }
  if (t.id === 'selBack') { ui.selPick = null; return refresh(); }
  if (d.id) {
    if (S.view === V.ROADS && S.roadsMode === 5) {
      if (d.id.startsWith("Can't use")) return toast(d.id);
      return call(() => setv(S.structureGameTab ? 'nextStructure' : 'nextBuilding', d.id));
    }
    const key = S.view === V.FLOOR ? 'block' : S.view === V.ROADS ? 'roadBlock' : S.view === V.TREE_TYPE ? 'treeType' : 'biome';
    return call(() => setv(key, d.id));
  }
  if (d.dh) return call(() => setv('height', S.height + +d.dh));
  if (d.di) return call(() => setv(S.thickness ? 'thicknessValue' : 'skyHeight', (S.thickness ? S.thicknessValue : S.skyHeight) + +d.di));
  if (d.water) return call(() => setv('water', d.water));
  if (d.tree) return call(() => setv('tree', d.tree));
  if (d.amount) return call(() => setv('amount', d.amount));
  if (d.mix) return call(() => setv('oreMix', d.mix));
  if (d.sign) return call(() => setv('signposts', d.sign));
  if (d.shore) return call(() => setv('shore', d.shore));
  switch (t.id) {
    case 'snapT': return call(() => E.action('snap'));
    case 'hairT': return call(() => setv('switchbacks', !S.switchbacks));
    case 'bEdges': return call(() => E.action('biomeEdges'));
    case 'erAll': return erodeAll();
    case 'fromBiomes': return heightsFromBiomes();
    case 'climGrad': return openClimate(null);
    case 'bNew': return openBiomeEditor(null);
    case 'bEdit': return openBiomeEditor(S.biomeId);
    case 'autoShores': return call(() => E.action('autoShores'));
    case 'climate': return call(() => setv('climate', S.climate + 1));
    case 'spRemove': return call(() => E.action('removeSpawn'));
    case 'rgDice': return call(() => { E.action('regionDice'); $('rgName').value = JSON.parse(E.state()).region.name; });
    case 'rgDel': return call(() => E.action('deleteRegion'));
    case 'rsCycle': return call(() => E.action('nextRandomStructures'));
    case 'mkRegion': return call(() => E.action('regionFromArea'));
    case 'namesBtn': return openNameParts();
    case 'dice': return call(() => { $('nameIn').value = E.action('randomName'); });
    case 'archRemove': return call(() => E.action('removeArch'));
    case 'pTurn': return call(() => E.action('turnPlacement'));
    case 'pMirror': return call(() => E.action('mirrorPlacement'));
    case 'pLevel': return call(() => E.action('flattenPlacement'));
    case 'pRemove': return call(() => E.action('removePlacement'));
    case 'bAdd': return $('buildIn').click();
    case 'bDel': return d.file && removeBuildingFile(d.file);
    case 'pgBuild': return openTemplates();
    case 'pgCopy': return copyCode();
    case 'pgLoad': return loadCopiedCode();
    case 'pgSave': return saveCwpm();
    case 'pgOpen': return $('fileIn').click();
    case 'sImport': return openImages();
    case 'sExpH': openImages(); return $('iExpH').click(); // as in game: the Images screen opens and saves the file
    case 'sExpB': openImages(); return $('iExpB').click();
    case 'mSize': return openCanvasSize();
    case 'mClear':
      if (Date.now() < ui.clearArmed) { ui.clearArmed = 0; call(() => E.action('clearAll')); }
      else { ui.clearArmed = Date.now() + 3000; updatePanel(); setTimeout(updatePanel, 3100); }
      return;
  }
}

function panelInput(e) {
  const t = e.target, v = t.value;
  const map = { hS: 'height', tr: 'tree', am: 'amount', rw: 'riverWidth', rd: 'roadWidth', sm: 'smooth', eg: 'edge', hl: 'heightLimit', sn: 'snowline', cd: 'coverDepth',
    ar: 'archRise', at: 'archThickness', pl: 'placeLift' };
  if (t.dataset.in) return PANEL_IN[t.dataset.in](+v, t);
  if (t.id === 'q') {
    if (S.view === V.FLOOR) ui.blockQuery = v; else if (S.view === V.ROADS && S.roadsMode === 5) { if (S.structureGameTab) ui.structureQuery = v; else ui.buildingQuery = v; }
    else if (S.view === V.ROADS) ui.roadQuery = v; else if (S.view === V.TREE_TYPE) ui.treeQuery = v; else ui.biomeQuery = v;
    return fillList();
  }
  if (t.id === 'iS') return call(() => setv(S.thickness ? 'thicknessValue' : 'skyHeight', v));
  if (t.id === 'cl') return call(() => setv('cliff', Math.max(100, Math.round(v / 100) * 100))); // 10% steps, 10% at least
  if (t.id === 'aq') { ui.areaQuery = v; return fillAreaList(); }
  if (t.id === 'selTol') return call(() => setv('selectTolerance', v));
  if (t.dataset.aden) { const r = t.closest('.aden'); if (r) r.querySelector('.val').textContent = v / 10 + '%'; return; } // applied on release, as in game
  if (t.id === 'nameIn') return call(() => setv('name', v));
  if (t.id === 'rgName') return call(() => setv('regionName', v));
  if (t.id === 'rgLine') return call(() => setv('regionLine', v));
  if (map[t.id]) call(() => setv(map[t.id], v));
}

/** Share code > Load: the code you copied (the game's pasteAndReturn); the box to paste it in when the browser won't read the clipboard. */
async function loadCopiedCode() {
  let text = '';
  try { text = (await navigator.clipboard.readText()).trim(); } catch { return openShare('paste'); }
  if (!/^(LAND1|CWP1)-/.test(text)) return openShare('paste');
  const m = E.loadCode(text);
  toast(m.replace(/^!/, '')); refresh();
}

function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' && e.target.type !== 'range' || tag === 'textarea' || $('dlg').open) {
    if (e.key === 'Escape' && $('dlg').open && !ui.busy) $('dlg').close();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && /^(nameIn|rgName|rgLine)$/.test(e.target.id)) { e.preventDefault(); call(() => E.action(e.shiftKey ? 'redo' : 'undo')); }
    return;
  }
  if (ui.busy) { if (e.key === 'Escape') ui.busy.stop(); return; }
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'z') { e.preventDefault(); return call(() => E.action(e.shiftKey ? 'redo' : 'undo')); }
  if (ctrl && k === 'y') { e.preventDefault(); return call(() => E.action('redo')); }
  if (ctrl && !e.shiftKey && (k === 'c' || k === 'x')) { e.preventDefault(); return call(() => E.action(k === 'x' ? 'cut' : 'copy')); }
  if (ctrl && !e.shiftKey && k === 'v') { e.preventDefault(); return call(() => E.action('paste')); }
  if (ctrl && k === 'a') { e.preventDefault(); return call(() => E.action('selectAll')); }
  if (ctrl) return;
  if (e.key === 'Escape' && S.outlining) return call(() => E.action('cancelOutline'));
  if (e.key === 'Escape' && ui.selPick) { ui.selPick = null; return refresh(); }
  if (e.key === 'Escape' && S.areaCount > 0) return call(() => E.action('clearArea'));
  if (e.key === 'Escape' && (S.draft || S.freeDrawing)) return call(() => E.action('cancelRoad'));
  if (e.key === 'Alt') { e.preventDefault(); ui.alt = true; ui.snap = E.setAlt(true); return; }
  if (k === 'n') return call(() => E.action('snap'));
  if (k === 'd' && S.setup < 0 && S.view === V.REGIONS) return call(() => E.selectTool(T.OUTLINE));
  if (k === 'd') { if (S.setup < 0 && S.view === V.ROADS && S.roadsMode <= 1) call(() => { E.action('freehand'); if (S.tool !== T.ROAD) E.selectTool(T.ROAD); }); return; }
  if (e.key === 'Enter') return call(() => E.action('finishRoad'));
  if (e.code === 'Space') { ui.space = true; e.preventDefault(); return; }
  const byKey = { b: T.BRUSH, f: T.FILL, e: T.ERASER, r: T.ROAD, i: T.PICKER, s: T.SELECT, m: T.STAMP, g: T.FLATTEN };
  if (k in byKey) return call(() => E.selectTool(byKey[k]));
  if (k === 'y') return call(() => E.action('symmetry'));
  if (k === 'j') return call(() => E.action('limitKey'));
  if (k === 'k') return call(() => E.action(ui.brushColumn ? 'brushKeyCol' : 'brushKey'));
  if (k === 'o') return call(() => E.action('overlay'));
  if (k === 't') return toggleTrace();
  if (k === 'p') return hover ? openPreview(hover[0] + 0.5, hover[1] + 0.5) : openPreview(view.x, view.y);
  if (k === 'l') return call(() => E.action('sky'));
  if (k === '[') return call(() => setv('brush', Math.max(0, Math.min(S.brush - 1, Math.round(S.brush / 1.15)))));
  if (k === ']') return call(() => setv('brush', Math.min(S.maxBrush, Math.max(S.brush + 1, Math.round(S.brush * 1.15)))));
  const digit = /^Digit([1-4])$/.exec(e.code); // by physical key, as in game (AZERTY too)
  if (digit) return call(() => E.stepKey(+digit[1] - 1));
}


// ---- Name parts (the game's NamesScreen; kept in this browser, as names.txt is kept in the game folder) -------------
ui.namesPart = 0; ui.namesText = '';
function saveNames() {
  ui.namesText = E.namesText();
  dbDo('kv', st => st.put(ui.namesText, 'names')).catch(() => {});
}
function openNameParts() {
  let flashT = 0, examples = null, examplesFor = '';
  dialog('Name parts', `<div class="nparts"><div class="nlists" id="npLists"></div><div class="nright">
      <div class="nhead"><span id="npTitle"></span><span class="soft" id="npCount"></span></div><div class="soft nabout" id="npAbout"></div>
      <div class="nadd"><input id="npBox" maxlength="1000" autocomplete="off"><button id="npAdd" class="go">Add</button></div>
      <div class="nslots" id="npSlots"></div><div class="nentries" id="npEntries"></div>
      <div class="nexhead"><span class="lbl">Examples</span><button id="npMore" title="Other examples">More</button></div><div class="nex" id="npEx"></div></div></div>`,
    `<button id="npUndo" title="Take back the last change (Ctrl+Z)">Undo</button><button id="npReset">Reset list</button>
     <button id="npCopy" title="Copy every list as text, to share with other players or keep">Copy all</button>
     <button id="npPaste" title="Paste copied lists in place of these, or a plain list of words into the open list">Paste</button><span class="grow"></span>`,
    { w: 460, h: 290, back: 'Done', head: '<span class="grow"></span><span class="soft" id="npSub">for every painting</span><span class="npmsg" id="npMsg" hidden></span>' });
  const flash = m => {
    if (!m) return;
    const e = $('npMsg'); e.textContent = m; e.hidden = false; $('npSub').hidden = true;
    clearTimeout(flashT); flashT = setTimeout(() => { if ($('npMsg')) { $('npMsg').hidden = true; $('npSub').hidden = false; } }, 3000);
  };
  const changed = m => { saveNames(); flash(m); draw(true); };
  const box = $('npBox');
  const draw = keepScroll => {
    if (!$('npLists')) return;
    const part = ui.namesPart, v = JSON.parse(E.namesView(part, box.value)), cur = v.lists[part];
    $('npLists').innerHTML = v.lists.map((l, i) => (i === 0 ? '<div class="lbl">Words</div>' : i === 9 ? '<div class="lbl">Name shapes</div>' : '') +
      `<button class="row${i === part ? ' on' : ''}" data-np="${i}" title="${esc(l.about + (l.changed ? '. Changed by you' : ''))}"><span class="t">${esc(l.title)}</span>${l.changed ? '<i class="chg"></i>' : ''}</button>`).join('');
    $('npTitle').textContent = cur.title; $('npCount').textContent = v.count + (cur.shapes ? ' shapes' : ' words'); $('npAbout').textContent = cur.about;
    box.placeholder = cur.shapes ? 'New name shape' : 'Add or find a word';
    const add = $('npAdd'); add.disabled = !v.addOk; add.title = v.addTip;
    const slots = cur.shapes ? [...v.lists.slice(0, 9).map(l => SLOT_OF[l.title]), ...(part === 10 ? ['village'] : [])] : [];
    $('npSlots').innerHTML = slots.map(sl => `<button data-slot="${sl}" title="${esc('Put [' + sl + '] into the shape: ' + (sl === 'village' ? 'the village the road leads to' : 'a word from ' + v.lists.find(l => SLOT_OF[l.title] === sl).title))}">${sl}</button>`).join('');
    $('npSlots').hidden = !cur.shapes;
    const en = $('npEntries'), top = en.scrollTop;
    en.classList.toggle('shapes', cur.shapes);
    en.innerHTML = v.entries.length ? v.entries.map(x => cur.shapes
      ? `<div class="nshape${x.own ? ' own' : ''}"><span class="st">${shapeHtml(x.shown)}</span><button class="often o${x.often}" data-often="${esc(x.e)}" title="How often this shape comes up. Click to change">${['rare', 'normal', 'often'][x.often]}</button><button class="x" data-rm="${esc(x.e)}" title="${esc('Remove ' + x.shown)}"></button></div>`
      : `<span class="chip${x.own ? ' own' : ''}">${esc(x.e)}<button class="x" data-rm="${esc(x.e)}" title="${esc('Remove ' + x.shown)}"></button></span>`).join('')
      : `<div class="nempty">${v.count === 0 ? 'Empty: the built-in names step in' : 'Not in the list yet. Enter adds it'}</div>`;
    en.scrollTop = keepScroll ? top : 0;
    $('npUndo').disabled = !v.canUndo;
    const rs = $('npReset'); rs.disabled = v.builtIn; rs.title = 'Back to the built-in ' + cur.title.toLowerCase() + '. Undo brings yours back';
    const key = part + '|' + ui.namesText;
    if (examplesFor !== key) { examplesFor = key; examples = E.namesExamples(part).split('\n').filter(Boolean); }
    $('npEx').innerHTML = examples.length ? examples.map(x => `<span>${esc(x)}</span>`).join('') : '<span class="soft">No name shape uses this list</span>';
  };
  const addTyped = () => {
    const r = E.namesAdd(ui.namesPart, box.value);
    if (r.startsWith('+')) { box.value = ''; changed(r.slice(1)); } else { flash(r); draw(true); }
  };
  const paste = text => { const m = E.namesPaste(ui.namesPart, text); box.value = ''; saveNames(); flash(m); draw(); };
  box.oninput = () => draw();
  box.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); return $('npUndo').click(); }
    if (e.key === 'Enter' && box.value.trim()) { e.preventDefault(); addTyped(); }
  };
  // Lines and whole lists go in as such; the box itself would run them together.
  box.onpaste = e => { const t = e.clipboardData.getData('text'); if (/[\r\n]/.test(t.trim())) { e.preventDefault(); paste(t); } };
  $('npAdd').onclick = addTyped;
  $('npMore').onclick = () => { examplesFor = ''; draw(true); };
  $('npUndo').onclick = () => { const m = E.namesUndo(); if (m) changed(m); };
  $('npReset').onclick = () => changed(E.namesReset(ui.namesPart));
  $('npCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(E.namesCopy()); flash('Copied. Others can paste it here'); } catch (x) { flash('Could not copy: the browser said no'); }
  };
  $('npPaste').onclick = async () => {
    let t;
    try { t = await navigator.clipboard.readText(); } catch (x) { box.focus(); return flash('Press Ctrl+V in the box: the browser keeps the clipboard to itself'); }
    paste(t);
  };
  dlg.onclick = e => {
    const b = e.target.closest('button'); if (!b || !dlg.contains(b)) return;
    if (b.dataset.np !== undefined) { ui.namesPart = +b.dataset.np; box.value = ''; examplesFor = ''; draw(); box.focus(); }
    else if (b.dataset.slot) { const at = box.selectionStart ?? box.value.length; box.value = box.value.slice(0, at) + '[' + b.dataset.slot + ']' + box.value.slice(box.selectionEnd ?? at); box.focus(); draw(true); }
    else if (b.dataset.rm !== undefined) changed(E.namesRemove(ui.namesPart, b.dataset.rm));
    else if (b.dataset.often !== undefined) changed(E.namesOften(ui.namesPart, b.dataset.often));
  };
  dlg.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.target !== box) { e.preventDefault(); $('npUndo').click(); } };
  draw();
  box.focus();
}
const SLOT_OF = { 'Name starts': 'start', Endings: 'ending', 'Front words': 'front', Moods: 'mood', People: 'person', Places: 'place', 'Road words': 'road', 'River words': 'river', 'Land words': 'land' };
/** A shape with its slots as little tags (NamesScreen.drawShape). */
const shapeHtml = t => esc(t).replace(/\[([a-z]+)\]/g, '<b>$1</b>');

// ---- the map ------------------------------------------------------------------------------------------------------
const map = $('map'), ctx = map.getContext('2d');
const view = { x: 256, y: 256, zoom: 1, w: 1, h: 1 };
const tiles = new Map(); // key "level:tx:ty" -> {c: canvas, ok: boolean}
const TILE = 128;
let hover = null, pointers = new Map(), pan = null, painting = false, pinch = null, repeatTimer = 0, lastDown = [0, 0, 0];
ui.vecDirty = true; let vec = { roads: [], villages: [], draft: [] };

function fitView() {
  view.zoom = Math.min(view.w / S.w, view.h / S.h);
  view.x = S.w / 2; view.y = S.h / 2;
  ui.fitFor = S.w + 'x' + S.h + 'x' + S.bpp;
}
const ox = () => view.w / 2 - view.x * view.zoom, oy = () => view.h / 2 - view.y * view.zoom;
const toCanvas = (sx, sy) => [(sx - ox()) / view.zoom, (sy - oy()) / view.zoom];
function clampView() { view.x = Math.max(0, Math.min(S.w, view.x)); view.y = Math.max(0, Math.min(S.h, view.y)); }
function zoomAt(sx, sy, f) {
  const [cx, cy] = toCanvas(sx, sy), fit = Math.min(view.w / S.w, view.h / S.h);
  view.zoom = Math.max(fit * 0.5, Math.min(32, view.zoom * f));
  view.x = cx - (sx - view.w / 2) / view.zoom; view.y = cy - (sy - view.h / 2) / view.zoom; clampView();
}

function localXY(e) { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

function bindMap() {
  map.addEventListener('contextmenu', e => e.preventDefault());
  map.addEventListener('pointerdown', e => {
    if (ui.busy) return;
    map.setPointerCapture(e.pointerId); map.focus({ preventScroll: true });
    const [sx, sy] = localXY(e);
    pointers.set(e.pointerId, [sx, sy]);
    if (pointers.size === 2) { // two fingers: pinch and pan; any stroke in progress is ended first
      if (painting) { E.release(); painting = false; refresh(); }
      const [[ax, ay], [bx, by]] = [...pointers.values()];
      pinch = { d: Math.hypot(ax - bx, ay - by), mx: (ax + bx) / 2, my: (ay + by) / 2 }; pan = null; return;
    }
    if (pointers.size > 2) return;
    if (e.button === 1 || (e.button === 0 && (S.tool === T.PAN || ui.space))) { pan = [sx, sy]; return; }
    if (e.button === 2) { if (S.tool === T.ROAD && S.draft) call(() => E.action('finishRoad')); else pan = [sx, sy]; return; }
    if (e.button !== 0) return;
    const [cx, cy] = toCanvas(sx, sy);
    const now = performance.now(), dbl = now - lastDown[0] < 400 && Math.hypot(sx - lastDown[1], sy - lastDown[2]) < 6; lastDown = [now, sx, sy];
    const r = E.press(cx, cy, view.zoom / G, dbl, (e.shiftKey ? 1 : 0) | (e.ctrlKey || e.metaKey ? 2 : 0) | (e.altKey ? 4 : 0));
    ui.selBox = S.tool === T.SELECT && S.selectShape > 0 ? [Math.floor(cx), Math.floor(cy), Math.floor(cx), Math.floor(cy)] : null;
    ui.vecDirty = true;
    painting = true;
    refresh();
    if (r === 1) { const ni = $('nameIn'); if (ni) { ni.focus(); ni.select(); } if (innerWidth <= 640) $('right').classList.add('open'); }
    clearInterval(repeatTimer);
    repeatTimer = setInterval(() => { if (painting) E.repeat(); }, 200);
  });
  map.addEventListener('pointermove', e => {
    const [sx, sy] = localXY(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [sx, sy]);
    if (pinch && pointers.size >= 2) {
      const [[ax, ay], [bx, by]] = [...pointers.values()];
      const d = Math.hypot(ax - bx, ay - by), mx = (ax + bx) / 2, my = (ay + by) / 2;
      view.x -= (mx - pinch.mx) / view.zoom; view.y -= (my - pinch.my) / view.zoom; clampView();
      if (pinch.d > 0) zoomAt(mx, my, d / pinch.d);
      pinch = { d, mx, my }; return;
    }
    const [cx, cy] = toCanvas(sx, sy);
    const px = Math.floor(cx), py = Math.floor(cy);
    hover = px >= 0 && py >= 0 && px < S.w && py < S.h ? [px, py] : null;
    if (pan) { view.x -= (sx - pan[0]) / view.zoom; view.y -= (sy - pan[1]) / view.zoom; pan = [sx, sy]; clampView(); return; }
    ui.snap = E.hover(cx, cy, view.zoom / G, e.altKey);
    if (painting && (e.buttons & 1)) {
      E.drag(cx, cy); if (E.draggingNodes() || S.freeDrawing || S.outlining) ui.vecDirty = true;
      if (ui.selBox) { ui.selBox[2] = Math.max(-1, Math.min(S.w, Math.floor(cx))); ui.selBox[3] = Math.max(-1, Math.min(S.h, Math.floor(cy))); }
    }
    ui.infoDirty = true;
  });
  const up = e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    pan = null;
    ui.selBox = null;
    if (painting) { painting = false; clearInterval(repeatTimer); E.release(); refresh(); }
  };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
  map.addEventListener('pointerleave', () => { hover = null; ui.snap = null; E.hoverOut(); ui.infoDirty = true; });
  map.addEventListener('wheel', e => {
    e.preventDefault();
    const d = e.deltaY || e.deltaX, up = d < 0; // Shift turns the wheel sideways in some browsers
    if (!d) return;
    if (e.shiftKey) return call(() => setv('brush', up ? Math.min(S.maxBrush, Math.max(S.brush + 1, Math.round(S.brush * 1.15))) : Math.max(0, Math.min(S.brush - 1, Math.round(S.brush / 1.15)))));
    if (e.ctrlKey || e.metaKey) {
      if (S.tool === T.STAMP && S.stamp.mine) return call(() => setv('clipTurns', S.stamp.turns + (up ? 1 : -1)));
      if (S.tool === T.STAMP) return call(() => setv('stampTurn', S.stamp.turn + (up ? 15 : -15)));
      if (S.usesTip) return call(() => setv('tipRotation', S.tip.rotation + (up ? 15 : -15)));
    }
    const [sx, sy] = localXY(e); zoomAt(sx, sy, up ? 1.25 : 0.8);
  }, { passive: false });
}

// Tiles are rendered by the engine at a level: 1 = every canvas pixel, 2/4/8... = every n-th (zoomed far out).
function levelFor(z) { let l = 1; while (l < 16 && z * l < 0.5) l *= 2; return l; }

function invalidate(d) {
  if (d[0]) { for (const t of tiles.values()) t.ok = false; return; }
  if (d[1] > d[3]) return;
  for (const [k, t] of tiles) {
    const [l, tx, ty] = k.split(':').map(Number), span = TILE * l;
    if (tx * span <= d[3] && (tx + 1) * span > d[1] && ty * span <= d[4] && (ty + 1) * span > d[2]) t.ok = false;
  }
}

function renderTile(l, tx, ty) {
  const span = TILE * l, n = TILE;
  const w = Math.min(n, Math.ceil((S.w - tx * span) / l)), h = Math.min(n, Math.ceil((S.h - ty * span) / l));
  if (w <= 0 || h <= 0) return null;
  const key = l + ':' + tx + ':' + ty;
  let t = tiles.get(key);
  if (!t) { t = { c: document.createElement('canvas') }; tiles.set(key, t); }
  t.c.width = w; t.c.height = h;
  const px = l === 1 ? E.render(tx * span, ty * span, w, h) : E.renderStep(tx * span, ty * span, w, h, l);
  t.c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * h * 4), w, h), 0, 0);
  t.ok = true; t.used = performance.now();
  return t;
}

function frame() {
  requestAnimationFrame(frame);
  syncRanges();
  const dpr = devicePixelRatio || 1, cw = map.clientWidth, ch = map.clientHeight;
  if (map.width !== Math.round(cw * dpr) || map.height !== Math.round(ch * dpr)) { map.width = Math.round(cw * dpr); map.height = Math.round(ch * dpr); }
  view.w = cw; view.h = ch;
  if (ui.fitFor !== S.w + 'x' + S.h + 'x' + S.bpp) { tiles.clear(); fitView(); }
  invalidate(E.takeDirty());
  if (ui.vecDirty) { vec = JSON.parse(E.vectors()); ui.vecDirty = false; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = hex(BACKDROP); ctx.fillRect(0, 0, cw, ch);
  const l = levelFor(view.zoom), span = TILE * l, z = view.zoom, X = ox(), Y = oy();
  const tx0 = Math.max(0, Math.floor(-X / z / span)), ty0 = Math.max(0, Math.floor(-Y / z / span));
  const tx1 = Math.min(Math.ceil(S.w / span) - 1, Math.floor((cw - X) / z / span)), ty1 = Math.min(Math.ceil(S.h / span) - 1, Math.floor((ch - Y) / z / span));
  const budget = performance.now() + 9;
  let missing = 0;
  // Nearest tiles to the middle first, so the part you look at sharpens first.
  const order = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) order.push([tx, ty]);
  const mcx = (view.x / span), mcy = (view.y / span);
  order.sort((a, b) => Math.hypot(a[0] + .5 - mcx, a[1] + .5 - mcy) - Math.hypot(b[0] + .5 - mcx, b[1] + .5 - mcy));
  for (const [tx, ty] of order) {
    let t = tiles.get(l + ':' + tx + ':' + ty);
    if ((!t || !t.ok) && performance.now() < budget) t = renderTile(l, tx, ty) || t;
    else if (!t || !t.ok) missing++;
    if (!t) { // fall back on a coarser level while this one renders
      const cl = l * 2, ct = tiles.get(cl + ':' + Math.floor(tx / 2) + ':' + Math.floor(ty / 2));
      if (ct) {
        const sx = (tx % 2) * TILE / 2, sy = (ty % 2) * TILE / 2;
        ctx.drawImage(ct.c, sx, sy, TILE / 2, TILE / 2, X + tx * span * z, Y + ty * span * z, span * z, span * z);
      }
      continue;
    }
    ctx.drawImage(t.c, X + tx * span * z, Y + ty * span * z, t.c.width * l * z, t.c.height * l * z);
  }
  if (tiles.size > 2500) pruneTiles();
  drawTrace(X, Y, z);
  drawVectors(X, Y, z);
  const mineStamp = S.tool === T.STAMP && S.stamp.mine;
  if (S.paintsPixels && S.tool !== T.PICKER && !mineStamp) symmetryGuides(X, Y, z);
  if (hover && S.paintsPixels) {
    brushOutline(X, Y, z, hover[0], hover[1]);
    if (S.sym.mode && S.tool !== T.PICKER && !mineStamp) {
      const q = E.symPixels(hover[0], hover[1]);
      for (let i = 2; i < q.length; i += 2) brushOutline(X, Y, z, q[i], q[i + 1]);
    }
  }
  ctx.strokeStyle = hex(INK); ctx.lineWidth = G; ctx.strokeRect(X - G / 2, Y - G / 2, S.w * z + G, S.h * z + G);
  const ck = Math.round(z / G * 100) + ':' + map.clientWidth + ':' + map.clientHeight;
  if (ui.infoDirty || ck !== ui.chipKey) { ui.infoDirty = false; ui.chipKey = ck; updateChips(); }
}

/** The map's chips, as PainterScreen draws them: layer top left (blue for the sky), zoom top right, Other layers and
 *  Image beside it (a second row when short of room), the no-islands hint, and where the cursor is, bottom left. */
function updateChips() {
  const vpW = Math.floor(map.clientWidth / G), vpH = Math.floor(map.clientHeight / G), px = n => n * G + 'px';
  const place = (el, x, y, w) => { el.style.left = px(x); el.style.top = px(y); if (w !== undefined) el.style.width = px(w); };
  const scale = Math.round(view.zoom / G * 100) + '%', zw = textW(scale) + 8;
  const setup = S.setup >= 0, cur = ENTRIES[S.entry];
  let layer = setup ? 'Set up: ' + SETUP_PAGES[S.setup][0] : (S.sky ? 'Sky: ' : 'Ground: ') + (cur ? cur.name : '');
  const world = setup ? 'Set up' : S.sky ? 'Sky' : 'Ground';
  if (textW(layer) + 8 + 3 + zw + 6 > vpW) layer = world;
  const lw = textW(layer) + 8, cl = $('chipLayer');
  let lx1 = 3 + lw;
  cl.hidden = !(lw + 3 + zw + 6 <= vpW);
  if (cl.hidden) lx1 = 0;
  else { bind('chipLayer', layer); place(cl, 3, 3, lw); cl.classList.toggle('sky', !setup && S.sky); }
  const cz = $('chipZoom'); bind('chipZoom', scale); place(cz, vpW - zw - 3, 3, zw);
  const pct = S.overlay === 0 ? 'off' : S.overlay + '%';
  let ov = 'Other layers ' + pct;
  if (textW(ov) + 14 > vpW) ov = 'Others ' + pct;
  const ow = textW(ov) + 8, co = $('chipOverlay');
  let oxr = vpW - zw - 6 - ow, oy2 = 3;
  if (oxr < lx1 + 3) { oxr = vpW - 3 - ow; oy2 = 17; }
  co.hidden = oxr < 3;
  if (!co.hidden) { bind('chipOverlay', ov); place(co, oxr, oy2, ow); }
  const ci = $('chipImage');
  ci.hidden = true;
  if (ui.trace && !co.hidden) {
    const tl = 'Image ' + (ui.trace.on ? 'on' : 'off'), tw = textW(tl) + 8;
    let txr = oxr - 3 - tw, ty = oy2;
    if (txr < (ty === 3 ? lx1 + 3 : 3)) { txr = vpW - 3 - tw; ty += 14; }
    if (txr >= 3) { ci.hidden = false; bind('chipImage', tl); place(ci, txr, ty, tw); ci.classList.toggle('on', ui.trace.on); }
  }
  // No islands yet: a hint under the chips, wrapped to the view's width.
  const hint = $('hint'), noIsles = !setup && S.sky && !S.hasIslands;
  hint.hidden = !noIsles;
  if (noIsles) {
    const lines = wrapLines(S.view === V.HEIGHT ? 'Brush where an island should float' : 'No islands yet: paint them in the Island shape layer', Math.max(40, vpW - 14));
    hint.innerHTML = lines.map(l => `<div>${esc(l)}</div>`).join('');
    place(hint, 3, vpW < 220 ? 31 : 17, Math.max(...lines.map(textW)) + 8);
  }
  // Where the cursor is, bottom left; one line when it fits. Without a cursor on the map: how to move it.
  const c = $('coords');
  c.hidden = !$('toast').hidden;
  if (c.hidden) return;
  const d = hover ? E.describe(hover[0], hover[1]) : '', m = /^X (\S+)  Z (\S+)  ?(.*)$/.exec(d);
  let c1 = m ? 'X ' + m[1] + '  Z ' + m[2] : '', c2 = m ? m[3] : '';
  if (m && textW(c1) > vpW - 14) c1 = m[1] + ', ' + m[2];
  const one = m ? c1 + '  ' + c2 : 'Wheel: zoom, right-drag: move';
  c.classList.toggle('soft', !m);
  if (textW(one) <= vpW - 14) {
    bind('coords1', one); $('coords2').hidden = true;
    c.style.left = px(3); c.style.top = px(vpH - 14); c.style.width = px(textW(one) + 8);
  } else if (m) {
    bind('coords1', c1); bind('coords2', fitText(c2, vpW - 14)); $('coords2').hidden = false;
    const cw = Math.min(vpW - 6, Math.max(textW(c1), textW(fitText(c2, vpW - 14))) + 8);
    c.style.left = px(3); c.style.top = px(vpH - 26); c.style.width = px(cw);
  } else c.hidden = true;
}
/** Ui.fit: the text cut with "..." to fit w GUI pixels. */
function fitText(t, w) {
  if (textW(t) <= w) return t;
  while (t.length && textW(t + '...') > w) t = t.slice(0, -1);
  return t + '...';
}

/** Sliders draw the game's accent line up to the knob: --p is the value's share of the track. */
function syncRanges() {
  for (const r of document.querySelectorAll('input[type=range]')) {
    const p = (r.max - r.min ? (r.value - r.min) / (r.max - r.min) * 100 : 0).toFixed(2) + '%';
    if (r.style.getPropertyValue('--p') !== p) r.style.setProperty('--p', p);
  }
}

function pruneTiles() {
  const all = [...tiles.entries()].sort((a, b) => (a[1].used || 0) - (b[1].used || 0));
  for (let i = 0; i < all.length - 1500; i++) tiles.delete(all[i][0]);
}

function bxToScreen(bx, X, z) { return X + (bx - minBX() + 0.5) / S.bpp * z; }
function bzToScreen(bz, Y, z) { return Y + (bz - minBZ() + 0.5) / S.bpp * z; }
const minBX = () => -Math.floor(S.w / 2) * S.bpp, minBZ = () => -Math.floor(S.h / 2) * S.bpp;

function drawLine(pts, widthBlocks, color, X, Y, z) {
  if (pts.length < 4) return;
  const size = Math.max(2 * G, widthBlocks * z / S.bpp); // as in game: squares stamped along the line, 1 GUI px outline
  ctx.lineCap = 'square'; ctx.lineJoin = 'miter'; ctx.miterLimit = 2;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    const x = bxToScreen(pts[i], X, z), y = bzToScreen(pts[i + 1], Y, z);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.strokeStyle = hex(INK); ctx.lineWidth = size + 2 * G; ctx.stroke();
  ctx.strokeStyle = hex(color); ctx.lineWidth = size; ctx.stroke();
}

const scaleC = (c, f) => (Math.min(255, Math.round((c >> 16 & 255) * f)) << 16) | (Math.min(255, Math.round((c >> 8 & 255) * f)) << 8) | Math.min(255, Math.round((c & 255) * f));
/** Arches over the canvas: a band from foot to foot, darker ends for the legs, the selected one outlined (as in game). */
function drawArches(X, Y, z) {
  const LEG = 0.12;
  for (const a of vec.arches || []) {
    let c = a.c;
    if (S.sky || S.view !== V.CLIFFS) c = mix(c, BACKDROP, 0.35);
    const [x1, z1, x2, z2] = a.p;
    if (a.sel && S.view === V.CLIFFS) drawLine(a.p, a.t * 2 + 6, ACCENT, X, Y, z);
    drawLine(a.p, a.t * 2, c, X, Y, z);
    const lx = Math.round(x1 + (x2 - x1) * LEG), lz = Math.round(z1 + (z2 - z1) * LEG), rx = Math.round(x2 - (x2 - x1) * LEG), rz = Math.round(z2 - (z2 - z1) * LEG), dark = scaleC(c, 0.6);
    drawLine([x1, z1, lx, lz], a.t * 2 + 2, dark, X, Y, z);
    drawLine([rx, rz, x2, z2], a.t * 2 + 2, dark, X, Y, z);
  }
  const d = vec.archDrag;
  if (d) drawLine(d.p, S.archThickness * 2, d.bad ? WARN : mix(d.c, ACCENT, 0.4), X, Y, z);
}

const argb = c => `rgba(${c >> 16 & 255},${c >> 8 & 255},${c & 255},${((c >>> 24) / 255).toFixed(3)})`;
/** A building's top seen from above, turned and mirrored like the building (cached per id, turn and mirror). */
function placeThumb(id, rot, mirror) {
  const key = id + '|' + rot + '|' + mirror;
  ui.thumbs = ui.thumbs || new Map();
  if (ui.thumbs.has(key)) return ui.thumbs.get(key);
  const th = E.thumb(id), cx = th[0], cz = th[1];
  if (!cx || !cz) { ui.thumbs.set(key, null); return null; }
  const turn = rot === 1 || rot === 3, wcx = turn ? cz : cx, wcz = turn ? cx : cz;
  const cv = document.createElement('canvas'); cv.width = wcx; cv.height = wcz;
  const g = cv.getContext('2d');
  for (let j = 0; j < cz; j++)
    for (let i = 0; i < cx; i++) {
      let c = th[2 + i + j * cx]; if (c === 0) c = 0x55000000;
      const mi = mirror ? cx - 1 - i : i;
      const [wx, wz] = rot === 1 ? [cz - 1 - j, mi] : rot === 2 ? [cx - 1 - mi, cz - 1 - j] : rot === 3 ? [j, cx - 1 - mi] : [mi, j];
      g.fillStyle = argb(c); g.fillRect(wx, wz, 1, 1);
    }
  ui.thumbs.set(key, cv);
  return cv;
}

/** Placed buildings (their footprint, the top drawn in) and game structures (a diamond facing its way), as in game. */
function drawPlacements(X, Y, z) {
  const per = z / S.bpp, active = S.view === V.ROADS && S.roadsMode === 5, P = 0x8A72B8;
  for (const p of vec.places || []) {
    const other = p.sky !== S.sky, sel = p.sel && active;
    if (p.r) {
      const x0 = Math.floor(X + (p.r[0] - minBX()) * per), z0 = Math.floor(Y + (p.r[1] - minBZ()) * per);
      const x1 = Math.max(x0 + 2 * G, Math.ceil(X + (p.r[0] + p.r[2] - minBX()) * per)), z1 = Math.max(z0 + 2 * G, Math.ceil(Y + (p.r[1] + p.r[3] - minBZ()) * per));
      if (x1 < 0 || z1 < 0 || x0 > view.w || z0 > view.h) continue;
      ctx.fillStyle = hex(sel ? ACCENT : INK); ctx.fillRect(x0 - G, z0 - G, x1 - x0 + 2 * G, z1 - z0 + 2 * G);
      const cv = x1 - x0 < 6 * G || other ? null : placeThumb(p.id, p.rot, p.mirror);
      if (!cv) { ctx.fillStyle = hex(other ? mix(P, BACKDROP, 0.5) : P); ctx.fillRect(x0, z0, x1 - x0, z1 - z0); continue; }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cv, x0, z0, x1 - x0, z1 - z0);
      if (!active) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x0, z0, x1 - x0, z1 - z0); }
    } else {
      const hx = Math.round(X + (p.x - minBX() + 0.5) * per), hz = Math.round(Y + (p.z - minBZ() + 0.5) * per);
      if (hx < -8 * G || hz < -8 * G || hx > view.w + 8 * G || hz > view.h + 8 * G) continue;
      const c = other ? mix(P, BACKDROP, 0.5) : P, g = G;
      const diamond = (r, col) => { ctx.fillStyle = hex(col); for (let k = 0; k <= r; k++) { ctx.fillRect(hx - k * g, hz + (-r + k - 1) * g, (2 * k + 1) * g, g); ctx.fillRect(hx - k * g, hz + (r - k) * g, (2 * k + 1) * g, g); } };
      diamond(5, sel ? ACCENT : INK); diamond(4, c);
      const d = [[0, -3], [3, 0], [0, 3], [-3, 0]][p.rot];
      ctx.fillStyle = hex(INK); ctx.fillRect(hx + (d[0] - 1) * g, hz + (d[1] - 1) * g, 2 * g, 2 * g);
    }
  }
}

function drawVectors(X, Y, z) {
  for (let pass = 0; pass < 2; pass++)
    for (const r of vec.roads) {
      const mine = r.sky === S.sky; if (mine !== (pass === 1)) continue;
      let c = r.lava ? LAVA_RIVER : r.river ? RIVER : S.view === V.ROADS ? 0x6E5E50 : ROAD;
      if (r.sky) c = r.lava ? LAVA_RIVER : r.river ? SKY_RIVER : mix(c, 0xB8D4F0, 0.45);
      if (!mine) c = mix(c, BACKDROP, 0.6);
      drawLine(r.p, r.river ? Math.round(r.w * 1.3) : r.w, r.sel ? 0xFFD54F : c, X, Y, z);
    }
  const draftC = S.roadsMode === 1 ? (S.lavaRiver ? LAVA_DRAFT : RIVER_DRAFT) : ACCENT;
  if (vec.draft.length >= 2) {
    const pts = [...vec.draft];
    if (ui.snap && ui.snap.length === 2) pts.push(ui.snap[0], ui.snap[1]);
    else if (hover) pts.push(minBX() + hover[0] * S.bpp + Math.floor(S.bpp / 2), minBZ() + hover[1] * S.bpp + Math.floor(S.bpp / 2));
    drawLine(pts, S.roadsMode === 1 ? S.riverWidth : S.roadWidth, draftC, X, Y, z);
  }
  if (vec.free) drawLine(vec.free, S.roadsMode === 1 ? S.riverWidth : S.roadWidth, draftC, X, Y, z);
  drawOutline(X, Y, z);
  drawArches(X, Y, z);
  drawPlacements(X, Y, z);
  drawArea(X, Y, z);
  // Nodes of the lines being edited, and where the cursor snaps to (as in game). Freehand lines have a node every few
  // blocks: the ends show, inner nodes only where they stand at least 12 GUI pixels apart (every node still snaps).
  if (S.view === V.ROADS && S.roadsMode <= 1) { // not in Villages, Spawn, Names or Structures (as in game)
    const perBlock = z / G / S.bpp;
    for (const r of vec.roads) {
      if (r.sky !== S.sky) continue;
      const p = r.p, n = p.length / 2;
      let lx = 0, lz = 0;
      for (let i = 0; i < n; i++) {
        const end = i === 0 || i === n - 1, x = p[2 * i], y = p[2 * i + 1];
        if (!end && Math.hypot(x - lx, y - lz) * perBlock < 12) continue;
        if (!end && Math.hypot(p[2 * n - 2] - x, p[2 * n - 1] - y) * perBlock < 12) continue;
        node(bxToScreen(x, X, z), bzToScreen(y, Y, z), false);
        lx = x; lz = y;
      }
    }
    if (ui.snap && ui.snap.length === 2) node(bxToScreen(ui.snap[0], X, z), bzToScreen(ui.snap[1], Y, z), true);
  }
  for (const v of vec.villages) house(Math.round(X + (Math.floor((v.x - minBX()) / S.bpp) + .5) * z), Math.round(Y + (Math.floor((v.z - minBZ()) / S.bpp) + .5) * z), v.sky, v.sky !== S.sky, v.sel);
  drawNames(X, Y, z);
  if (S.spawn) flag(Math.round(X + (Math.floor((S.spawn.x - minBX()) / S.bpp) + .5) * z), Math.round(Y + (Math.floor((S.spawn.z - minBZ()) / S.bpp) + .5) * z), S.spawn.sky, S.spawn.sky !== S.sky);
}

function node(x, y, target) {
  x = Math.round(x); y = Math.round(y);
  if (x < -5 * G || y < -5 * G || x > view.w + 5 * G || y > view.h + 5 * G) return;
  const f = (a, b, w, h, c) => rect(x + a * G, y + b * G, w * G, h * G, c); // game pixels
  if (target) { f(-4, -4, 9, 9, INK); f(-3, -3, 7, 7, ACCENT); f(-1, -1, 3, 3, INK); }
  else { f(-2, -2, 5, 5, INK); f(-1, -1, 3, 3, 0xFFF8EA); }
}

// The Select tool's area: an outline of dark line with light dashes that march, so it reads on every colour.
let areaEdges = null, areaKey = '';
function drawArea(X, Y, z) {
  const sb = ui.selBox;
  if (sb && painting) {
    const x0 = Math.floor(X + Math.min(sb[0], sb[2]) * z), y0 = Math.floor(Y + Math.min(sb[1], sb[3]) * z);
    const x1 = Math.floor(X + (Math.max(sb[0], sb[2]) + 1) * z), y1 = Math.floor(Y + (Math.max(sb[1], sb[3]) + 1) * z);
    if (S.selectShape === 2) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, n = Math.max(24, Math.floor((rx + ry) / 2 / G));
      for (let i = 0; i < n; i++) { const t = i * 2 * Math.PI / n; rect(Math.round(cx + Math.cos(t) * rx), Math.round(cy + Math.sin(t) * ry), G, G, i & 1 ? '#1e1a17' : '#fff4d6'); }
    } else {
      rect(x0, y0, x1 - x0, G, '#fff4d6'); rect(x0, y1 - G, x1 - x0, G, '#fff4d6'); rect(x0, y0, G, y1 - y0, '#1e1a17'); rect(x1 - G, y0, G, y1 - y0, '#1e1a17');
    }
  }
  if (!S.areaCount) return;
  const vx0 = Math.max(0, Math.floor(-X / z) - 1), vy0 = Math.max(0, Math.floor(-Y / z) - 1);
  const vx1 = Math.min(S.w - 1, Math.ceil((view.w - X) / z) + 1), vy1 = Math.min(S.h - 1, Math.ceil((view.h - Y) / z) + 1);
  if (vx0 > vx1 || vy0 > vy1) return;
  const key = [S.areaVersion, vx0, vy0, vx1, vy1].join(',');
  if (key !== areaKey) { areaEdges = E.areaOutline(vx0, vy0, vx1, vy1); areaKey = key; }
  const e = areaEdges, phase = Math.floor(performance.now() / 120) % 8;
  ctx.save(); ctx.lineWidth = G;
  ctx.beginPath();
  for (let i = 0; i < e.length; i += 4) { ctx.moveTo(X + e[i] * z, Y + e[i + 1] * z); ctx.lineTo(X + e[i + 2] * z, Y + e[i + 3] * z); }
  ctx.strokeStyle = '#1e1a17'; ctx.setLineDash([]); ctx.stroke();
  ctx.strokeStyle = '#fff4d6'; ctx.setLineDash([4 * G, 4 * G]); ctx.lineDashOffset = -phase * G; ctx.stroke();
  ctx.restore();
}

// ---- Select panel (the game's areaPanel) ---------------------------------------------------------------------------
const AREA_DEN = [['trees', 'Trees', MAX_TREE, 100, "Trees over the whole area: 0% to 300% of the biome's own"],
  ['ores', 'Ores', MAX_UNDER, 250, 'Ores under the whole area: 0% to 400% of normal'],
  ['caves', 'Caves', MAX_UNDER, 250, 'Caves under the whole area: 0% to 400% of normal'],
  ['caveSize', 'Cave size', MAX_UNDER, 250, 'Cave size under the whole area: 0% to 400% of normal']];
function areaPanel() {
  if (!S.areaCount) {
    const heightLike = S.view === V.HEIGHT;
    return `${selectModeRows()}<div>Nothing selected</div>` + (heightLike
      ? `<div>Match height <span class="val" id="tolV"></span></div>${slider('selTol', 0, 20, 1, 2, 'How far a height may differ from the one you click and still be selected')}` : '') +
      `<p class="soft">Click an area on the canvas: it selects every connected pixel of the same value on the layer you see (a biome, a lake, a plateau). Shift adds, Ctrl removes, Esc clears. Then set its biome, ground and densities here; brushes paint only inside it.</p>`;
  }
  const head = '';
  if (ui.selPick) return head + `<input class="search" id="aq" placeholder="Search..." value="${esc(ui.areaQuery || '')}"><div class="list" id="alist"></div>
    <button id="selBack" title="Back to the selection's settings (Esc)">Back</button>`;
 return head + selectModeRows() + areaActions() + `<button class="pick" data-selpick="biome" id="aBiome" title="Change the biome of the whole area"></button>
    <button class="pick" data-selpick="ground" id="aGround" title="Change the floor block of the whole area"></button>
    <button id="mkRegion" title="Give this area a name that pops up in game when a player walks in">Make a region</button>` +
    AREA_DEN.map(([k, n, max, step, tip]) => `<div class="aden"><span>${n}</span><span class="val" id="aV_${k}"></span>
      <input type="range" data-aden="${k}" id="aS_${k}" min="0" max="${max}" step="${step}" title="${esc(tip)}"></div>`).join('') +
    `<div id="aH"></div><div class="grid4">${[-10, -1, 1, 10].map(d => `<button data-ash="${d}" title="Raise or lower the painted height of the whole area by ${Math.abs(d)} ${Math.abs(d) === 1 ? 'block' : 'blocks'}">${d > 0 ? '+' : ''}${d}</button>`).join('')}</div>
    <p class="soft">Brushes paint only inside the selection. Shift-click adds, Ctrl-click removes, Esc clears.</p>`;
}
function updateAreaPanel() {
  const a = JSON.parse(E.areaInfo());
  bind('tolV', '±' + a.tolerance); setVal('selTol', a.tolerance);
  if (!a.count) return;
  bind('pside', a.blocks >= 10000 ? (a.blocks / 1e6).toFixed(2) + ' km²' : a.blocks + ' m²');
  bind('aBiome', 'Biome: ' + a.biome); bind('aGround', 'Ground: ' + a.ground);
  for (const [k] of AREA_DEN) {
    const u = a[k], mixed = u === -2, shown = mixed || u === -1 ? 1000 : u;
    const el = $('aV_' + k); if (el) { el.textContent = mixed ? 'mixed' : shown / 10 + '%'; el.classList.toggle('soft', mixed || u === -1); }
    setVal('aS_' + k, shown);
  }
  bind('aH', a.hLo === undefined ? 'Height: not painted' : a.hLo === a.hHi ? 'Height Y ' + a.hLo : `Height Y ${a.hLo} to ${a.hHi}`);
  ui.areaInfo = a;
}
function fillAreaList() {
  const list = $('alist'); if (!list) return;
  const ground = ui.selPick === 'ground';
  let items = ground ? [['', "Biome's own floor", 0x9A8A78], ...CATALOG.blocks.map(([id, n, c]) => [id, n, c])]
    : [['', S.sky ? 'Same as below' : 'Vanilla (unpainted)', 0x9A8A78], [AUTO_ID, 'Auto (by height)', biomeColor[AUTO_ID]],
      ...S.biomes.filter(b => b.custom).map(b => [b.id, b.name, b.color]), ...CATALOG.biomes.map(([id, n]) => [id, n, biomeColor[id]])];
  const qq = (ui.areaQuery || '').trim().toLowerCase();
  if (qq) items = items.filter(([id, n]) => n.toLowerCase().includes(qq) || id.includes(qq));
  const a = JSON.parse(E.areaInfo()), cur = ground ? a.groundId : a.biomeId;
  list.innerHTML = items.length ? items.map(([id, n, c]) => `<button class="row${id === cur ? ' on' : ''}" data-aid="${esc(id)}" title="${esc(id || n)}"><i class="sw" style="background:${hex(c)}"></i>${esc(n)}</button>`).join('')
    : '<div class="soft" style="padding:6px">Nothing found</div>';
}

function rect(x, y, w, h, c) { ctx.fillStyle = typeof c === 'number' ? hex(c) : c; ctx.fillRect(x, y, w, h); }
const dim = (c, d) => d ? mix(c, BACKDROP, 0.55) : c;

function house(cx, cy, sky, d, sel) {
  const s = G, x = cx - 4 * s, y = cy - 4 * s, ink = dim(INK, d), roof = dim(sky ? 0x5B9BD5 : 0xD9534F, d), wall = dim(0xFFF3D6, d);
  const f = (a, b, w, h, c) => rect(x + a * s, y + b * s, w * s, h * s, c);
  for (let r = 0; r < 4; r++) { f(3 - r, r, 3 + 2 * r, 1, r === 0 ? ink : roof); f(2 - r, r, 1, 1, ink); f(6 + r, r, 1, 1, ink); }
  f(-1, 4, 11, 1, ink); f(0, 5, 9, 4, wall); f(-1, 5, 1, 5, ink); f(9, 5, 1, 5, ink); f(-1, 9, 11, 1, ink); f(4, 6, 2, 3, d ? mix(0x8C5A3C, BACKDROP, .55) : 0x8C5A3C);
  if (sel) { const c = 0xFFD54F, q = (a, b, w, h) => rect(cx + a * G, cy + b * G, w * G, h * G, c); q(-8, -8, 17, 2); q(-8, 8, 17, 2); q(-8, -6, 2, 14); q(7, -6, 2, 14); }
}

function flag(cx, cy, sky, d) {
  const s = G, ink = dim(INK, d), cloth = dim(sky ? 0x7FC8F8 : 0xF2C14E, d), pole = dim(0xFFF3D6, d);
  const f = (a, b, w, h, c) => rect(cx + a * s, cy + b * s, w * s, h * s, c);
  f(-2, -1, 5, 3, ink); f(-1, 0, 3, 1, pole); f(-1, -11, 3, 10, ink); f(0, -10, 1, 9, pole);
  f(1, -11, 7, 6, ink); f(2, -10, 5, 4, cloth); f(7, -9, 2, 3, ink); f(7, -8, 1, 1, cloth);
}

/** The outline being dragged (canvas pixels), with a dotted line that shows how it will close (PainterScreen.drawOutline). */
function drawOutline(X, Y, z) {
  const o = vec.outline; if (!o || o.length < 4) return;
  const pts = [];
  for (let i = 0; i < o.length; i += 2) pts.push(Math.floor(minBX() + o[i] * S.bpp), Math.floor(minBZ() + o[i + 1] * S.bpp));
  const c = vec.outlineColor;
  drawLine(pts, 0, c, X, Y, z);
  const n = o.length, ax = X + o[n - 2] * z, ay = Y + o[n - 1] * z, bx = X + o[0] * z, by = Y + o[1] * z, len = Math.hypot(bx - ax, by - ay);
  for (let d = 4 * G; d < len; d += 5 * G) rect(Math.round(ax + (bx - ax) * d / len) - G, Math.round(ay + (by - ay) * d / len) - G, 2 * G, 2 * G, c);
}
/** Region names on the map, the picked one first so it always shows (PainterScreen.drawRegionNames). */
function drawRegionNames(X, Y, z, taken) {
  for (const l of vec.labels || []) {
    const w = Math.ceil(ctx.measureText(l.name).width / G) * G + 6 * G, x = Math.round(X + (l.x + 0.5) * z - w / 2);
    let y = Math.round(Y + (l.y + 0.5) * z) - 5 * G, overlaps = true;
    for (const step of [0, -13, 26]) { // in the middle, or just above or below it
      y += step * G;
      overlaps = taken.some(t => x < t[2] && x + w > t[0] && y < t[3] && y + 11 * G > t[1]);
      if (!overlaps) break;
    }
    if (overlaps) continue;
    taken.push([x, y, x + w, y + 11 * G]);
    if (l.picked) rect(x - G, y - G, w + 2 * G, 13 * G, INK);
    rect(x, y, w, 11 * G, mix(l.color, 0xFFF8EA, l.picked ? 0.2 : 0.55));
    ctx.fillStyle = hex(INK); ctx.fillText(l.name, x + 3 * G, y + 9 * G);
  }
}

function drawNames(X, Y, z) {
  ctx.font = 8 * G + "px 'Landsmith Pixel'"; ctx.textBaseline = 'alphabetic';
  const taken = [], order = [];
  if (S.view === V.REGIONS) drawRegionNames(X, Y, z, taken);
  const sel = vec.villages.find(v => v.sel) || vec.roads.find(r => r.sel);
  if (sel) order.push(sel);
  for (const v of vec.villages) if (v !== sel) order.push(v);
  if (S.view === V.ROADS) for (const r of vec.roads) if (r !== sel && r.name) order.push(r);
  for (const o of order) {
    if (!o.name) continue;
    let cx, cy, river = false, d = o.sky !== S.sky;
    if (o.p) {
      river = o.river; let best = -1;
      for (let i = 0; i + 3 < o.p.length; i += 2) {
        const ax = bxToScreen(o.p[i], X, z), ay = bzToScreen(o.p[i + 1], Y, z), bx = bxToScreen(o.p[i + 2], X, z), by = bzToScreen(o.p[i + 3], Y, z);
        const sx = Math.max(0, Math.min(view.w, ax)), ex = Math.max(0, Math.min(view.w, bx));
        const len = Math.hypot(bx - ax, by - ay);
        if ((ax < 0 && bx < 0) || (ax > view.w && bx > view.w) || (ay < 0 && by < 0) || (ay > view.h && by > view.h)) continue;
        if (len > best) { best = len; cx = (ax + bx) / 2; cy = (ay + by) / 2 - 5 * G; }
      }
      if (best < 0 || (o !== sel && best < ctx.measureText(o.name).width * 0.6)) continue;
    } else {
      cx = X + (Math.floor((o.x - minBX()) / S.bpp) + .5) * z; cy = Y + (Math.floor((o.z - minBZ()) / S.bpp) + .5) * z + 7 * G;
    }
    const w = Math.ceil(ctx.measureText(o.name).width / G) * G + 6 * G, x0 = Math.round(cx - w / 2), y0 = Math.round(cy);
    if (o !== sel && taken.some(t => x0 < t[2] && x0 + w > t[0] && y0 < t[3] && y0 + 11 * G > t[1])) continue;
    taken.push([x0, y0, x0 + w, y0 + 11 * G]);
    const bg = o === sel ? 'rgba(255,233,168,.95)' : 'rgba(255,248,234,.85)';
    rect(x0, y0, w, 11 * G, d ? 'rgba(150,135,120,.85)' : bg);
    ctx.fillStyle = hex(dim(river ? 0x2E6DA4 : INK, d)); ctx.fillText(o.name, x0 + 3 * G, y0 + 9 * G);
  }
}

let outlineKey = '', outlineSegs = null;
function brushOutline(X, Y, z, cx, cy) {
  ctx.beginPath();
  if (S.tool === T.STAMP && S.stamp.mine && S.stamp.hasClip) { // the piece's box, with a tick on its top edge as copied
    const b = E.clipBox(cx, cy); if (b.length < 4) return;
    const x0 = Math.round(X + b[0] * z), y0 = Math.round(Y + b[1] * z), x1 = Math.max(x0 + 1, Math.round(X + (b[2] + 1) * z)), y1 = Math.max(y0 + 1, Math.round(Y + (b[3] + 1) * z));
    ctx.rect(x0 + G / 2, y0 + G / 2, x1 - x0 - G, y1 - y0 - G);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, t = S.stamp.turns;
    const tick = [[mx - G, y0, 3 * G, 4 * G], [x1 - 4 * G, my - G, 4 * G, 3 * G], [mx - G, y1 - 4 * G, 3 * G, 4 * G], [x0, my - G, 4 * G, 3 * G]][t];
    ctx.strokeStyle = '#fff'; ctx.lineWidth = G; ctx.stroke(); rect(tick[0], tick[1], tick[2], tick[3], '#fff');
    return;
  }
  const r = S.tool === T.FILL || S.tool === T.PICKER ? 0 : S.tool === T.ERODE ? Math.min(S.brush, 96) : S.brush;
  if (r > 0 && (S.usesTip || S.tool === T.STAMP)) {
    const key = [S.tool, JSON.stringify(S.tip), S.stamp.turn, S.stamp.stretch10, S.stamp.kind, r, ui.masks.length].join('|');
    if (key !== outlineKey) { outlineKey = key; outlineSegs = E.tipOutline(r); }
    const g = outlineSegs;
    if (g.length) {
      for (let i = 0; i < g.length; i += 4) { ctx.moveTo(X + (cx + g[i]) * z, Y + (cy + g[i + 1]) * z); ctx.lineTo(X + (cx + g[i + 2]) * z, Y + (cy + g[i + 3]) * z); }
      ctx.strokeStyle = '#fff'; ctx.lineWidth = G; ctx.stroke();
      return;
    }
  }
  for (let dy = -r; dy <= r; dy++) {
    const span = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    const y0 = Y + (cy + dy) * z, y1 = Y + (cy + dy + 1) * z, xl = X + (cx - span) * z, xr = X + (cx + span + 1) * z;
    ctx.moveTo(xl, y0); ctx.lineTo(xl, y1); ctx.moveTo(xr, y0); ctx.lineTo(xr, y1);
    if (dy === -r) { ctx.moveTo(xl, y0); ctx.lineTo(xr, y0); }
    if (dy === r) { ctx.moveTo(xl, y1); ctx.lineTo(xr, y1); }
  }
  // the sides between rows
  for (let dy = -r; dy < r; dy++) {
    const a = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy))), b = Math.floor(Math.sqrt(Math.max(0, r * r - (dy + 1) * (dy + 1))));
    const y = Y + (cy + dy + 1) * z;
    ctx.moveTo(X + (cx - a) * z, y); ctx.lineTo(X + (cx - b) * z, y);
    ctx.moveTo(X + (cx + a + 1) * z, y); ctx.lineTo(X + (cx + b + 1) * z, y);
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = G; ctx.stroke();
}

// ---- background jobs: templates and Erode all run in a worker on a copy, so the page stays responsive ------------
function runJob(title, msg, onDone, onProgress) {
  const w = new Worker(WORKER_URL);
  const started = performance.now();
  if (!onProgress) { $('busy').hidden = false; $('busyText').textContent = title + '… 0%  (Esc stops)'; $('busyBar').style.width = '0'; }
  ui.busy = { stop: () => { w.terminate(); finish(); toast('Stopped: nothing changed'); } };
  const finish = () => { ui.busy = null; $('busy').hidden = true; };
  w.onmessage = e => {
    const d = e.data;
    if (d.progress !== undefined && onProgress) { onProgress(d.progress / 1000); return; }
    if (d.progress !== undefined) { $('busyBar').style.width = d.progress / 10 + '%'; $('busyText').textContent = `${title}… ${Math.floor(d.progress / 10)}%  (Esc stops)`; return; }
    w.terminate(); finish();
    if (d.error) return toast(title + ' failed: ' + d.error);
    onDone(new Int8Array(d.result), (performance.now() - started) / 1000, d.extra);
  };
  w.onerror = e => { w.terminate(); finish(); toast(title + ' failed: ' + (e.message || 'error')); };
  w.postMessage(msg);
}

function erodeAll() {
  if (!E.canErodeAll()) return refresh();
  const cwpm = E.exportCwpm();
  runJob('Eroding', { op: 'erode', cwpm: cwpm.buffer, sky: S.sky, strength: S.erosion, seed: String(Math.floor(Math.random() * 2 ** 52)) },
    (res, sec) => { toast(E.applyErosion(res, S.sky, sec)); refresh(); });
}

function heightsFromBiomes() {
  const cwpm = E.exportCwpm();
  runJob('Shaping land from biomes', { op: 'fromBiomes', cwpm: cwpm.buffer, seed: String(Math.floor(Math.random() * 2 ** 52)) },
    res => { const m = E.applyFromBiomes(res); toast(m.startsWith('!') ? m.slice(1) : m); refresh(); });
}

// ---- images: the game's Images screen (export PNG maps, import heights or biomes with water) ------------------------
const IMG_SIZES = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];
const RIVER_COUNT_NAMES = ['None', 'Few', 'Normal', 'Many'];
const IMG_WATER = -2, IMG_AROUND = -3;
let img = null; // the loaded file: {name, bytes, a (analysis), rows, biomes, low, high, size, grow, riverCount, riverWidth, url}
function openImages(file, bytes) {
  E.action('endStroke');
  if (file) return loadImage(file, bytes);
  drawImages();
}
async function loadImage(f, buf) {
  buf = buf || new Uint8Array(await f.arrayBuffer());
  const r = E.imageOpen(new Int8Array(buf.buffer, buf.byteOffset, buf.length), f.name);
  if (r.startsWith('!')) { img = null; imgError = r.slice(1); imgSel = f.name; addImgFile(f.name, buf); return drawImages(); }
  imgError = null; imgSel = f.name;
  const a = JSON.parse(r);
  if (img && img.url && !(ui.trace && ui.trace.url === img.url)) URL.revokeObjectURL(img.url);
  addImgFile(f.name, buf);
  // River count, width, grow and the height range stay as last set, as the game's screen keeps them.
  img = { name: f.name, bytes: buf, a, size: 0, grow: IMG_OPT.grow, riverCount: IMG_OPT.riverCount, riverWidth: IMG_OPT.riverWidth, picking: -1, query: '',
    url: URL.createObjectURL(new Blob([buf], { type: 'image/png' })) };
  // As the Images screen sets up a file: our own exports come back exactly; colour maps become biomes, grey ones heights.
  img.low = IMG_OPT.low ?? Math.max(S.minY, S.sea - 40); img.high = IMG_OPT.high ?? Math.min(S.maxY, S.sea + 160);
  const legend = a.swatches.some(s => s.legend);
  if (a.range) { img.biomes = false; img.low = Math.max(S.minY, a.range[0]); img.high = Math.min(S.maxY, a.range[1]); }
  else if (legend) img.biomes = true;
  else img.biomes = !a.grey && a.swatches.some(s => { const r = s.rgb >> 16 & 255, g = s.rgb >> 8 & 255, b = s.rgb & 255; return Math.max(r, g, b) - Math.min(r, g, b) > 12; });
  const known = id => id === AUTO_ID || CATALOG.biomes.some(b => b[0] === id) || S.biomes.some(b => b.id === id);
  img.rows = a.swatches.map(sw => {
    const row = { rgb: sw.rgb, pixels: sw.pixels, biome: null, missing: null, water: false, around: false };
    if (sw.legend) { if (known(sw.legend)) row.biome = sw.legend; else row.missing = sw.legend; }
    else {
      row.biome = E.guessBiome(sw.rgb) || null;
      row.water = E.looksLikeWater(sw.rgb);
      if (!row.water && sw.thin > 0.6 && sw.pixels < a.opaque / 20) row.around = true;
    }
    return row;
  });
  drawImages();
}
// The game's ImagesScreen (420 x 280): export buttons, the image files on the left (here: those opened, dropped or
// saved in this visit, as the game lists its images folder), the chosen image's details on the right, Back and Import.
const IMG_OPT = { grow: true, riverCount: 0, riverWidth: 0, low: null, high: null };
let imgFiles = [], imgSel = null, imgError = null, imgStatus = '', imgStatusT = 0;
const IMG_LAKE = 0x4A7FD0, IMG_SEA = 0x2D5AA8, IMG_RIVER = 0x1FE0FF;
function addImgFile(name, bytes) {
  imgFiles = imgFiles.filter(f => f.name !== name); imgFiles.push({ name, bytes });
  imgFiles.sort((a, b) => a.name.localeCompare(b.name));
}
function imgFlash(m) { imgStatus = m; clearTimeout(imgStatusT); const e = $('iStat'); if (e) e.textContent = m; imgStatusT = setTimeout(() => { imgStatus = ''; const el = $('iStat'); if (el) el.textContent = ''; }, 3500); }
function imgName(r) {
  if (r.water) return 'Water'; if (r.around) return 'Same as around';
  if (r.biome) { const c = S.biomes.find(b => b.id === r.biome); if (c) return c.name; const k = CATALOG.biomes.find(b => b[0] === r.biome); return k ? k[1] : r.biome; }
  return r.missing ? 'Missing: ' + r.missing : 'Choose a biome...';
}
function imgColour(id) { const c = S.biomes.find(b => b.id === id); return c ? c.color : biomeColor[id] ?? E.biomeColor(id); }
const waterSw = (sz = 9) => `<i class="sw wsw" style="background:${hex(IMG_LAKE)}"></i>`;
const aroundSw = () => `<i class="sw asw"></i>`;
/** The game's [<] value [>] stepper, 13 high. */
const stepperHtml = (key, value, down, up, tip) => `<span class="istep" title="${esc(tip)}"><button data-st="${key},-1"${down ? '' : ' disabled'}>&lt;</button><b>${esc(value)}</b><button data-st="${key},1"${up ? '' : ' disabled'}>&gt;</button></span>`;
const imgSizeName = b => b <= 0 ? 'Fit canvas' : b + (b === 1 ? ' block' : ' blocks') + ' / px';
function drawImages() {
  if (!(dlg.open && dlg.querySelector('.imgs'))) {
    dialog('Images', `<div class="imgs"><div class="iexp"><button id="iExpH" title="Save the painted heights as a 16-bit PNG (exact, loads back 1:1)"></button><button id="iExpB" title="Save the painted biomes as a colour PNG with every biome named inside"></button><button id="iOpen" title="Open a PNG from this device: it joins the list on the left (you can also drop PNG files on the page)"></button></div><div class="imain" id="iMain"></div></div>`,
      `<span class="istat" id="iStat"></span><span class="grow"></span>`,
      { w: 420, h: 280, head: '<span class="grow"></span><span class="soft ihint">Drop PNG files on this page</span>', main: '<button class="go" id="iImport">Import</button>' });
    dlg.querySelector('[data-close]').title = 'Back to the painter';
    $('iExpH').onclick = () => { const b = E.exportPng(false); addImgFile('painting-height.png', b); saveBytes(b, 'painting-height.png', 'image/png'); imgFlash('Saved painting-height.png'); drawImages(); };
    $('iExpB').onclick = () => { const b = E.exportPng(true); addImgFile('painting-biomes.png', b); saveBytes(b, 'painting-biomes.png', 'image/png'); imgFlash('Saved painting-biomes.png'); drawImages(); };
    $('iOpen').onclick = () => $('pngIn').click();
    $('iImport').onclick = () => { if (!$('iImport').disabled) runImport(); };
    wireImages();
    dlg.addEventListener('close', () => { if (img) { img.checking = false; img.picking = -1; } }, { once: true });
  }
  const pw = Math.round(dlg.getBoundingClientRect().width / G), narrow = pw < 340;
  $('iExpH').textContent = narrow ? 'Save height' : 'Export height';
  $('iExpB').textContent = narrow ? 'Save biomes' : 'Export biomes';
  $('iExpB').disabled = !S.biomes.length;
  $('iOpen').textContent = narrow ? 'Open' : 'Open PNG...';
  $('iStat').textContent = imgStatus;
  const ok = !!img && (!img.biomes || img.rows.some(r => r.biome || r.water || r.around));
  const ib = $('iImport'); ib.disabled = !ok;
  ib.title = ok ? (img.biomes ? (img.rows.some(r => r.water) ? 'Paint these biomes, rivers, lakes and sea onto the canvas (one undo step)' : 'Paint these biomes onto the canvas (one undo step)')
    : img.riverCount > 0 ? 'Set these heights on the canvas, with rivers (one undo step)' : 'Set these heights on the canvas (one undo step)')
    : !img ? 'Pick an image first' : 'Give at least one colour a biome or make it water';
  const main = $('iMain');
  if (img && img.checking && img.picking < 0) { main.className = 'imain checking'; return drawCheck(); }
  main.className = 'imain';
  const listW = Math.max(96, Math.floor((pw - 12) * 2 / 5));
  main.style.setProperty('--lw', listW * G + 'px');
  const files = imgFiles.length ? imgFiles.map(f => `<button class="${f.name === imgSel ? 'on' : ''}" data-file="${esc(f.name)}" title="${esc(f.name)}">${esc(f.name)}</button>`).join('')
    : '<p class="soft">No images yet.<br>Export one above,<br>drop PNG files here<br>or open one.</p>';
  main.innerHTML = `<div class="ifiles">${files}</div><div class="idet" id="iDet"></div>`;
  const det = $('iDet'), dw = listW ? pw - 12 - listW : 0, dh = Math.round(main.clientHeight / G);
  if (imgError) { det.innerHTML = `<p class="ierr">${esc(imgError)}</p>`; return; }
  if (!img) { det.innerHTML = '<p class="soft">Pick an image on the left.</p>'; return; }
  if (img.picking >= 0) return drawPicker(det);
  const a = img.a, ts = Math.min(56, Math.max(28, Math.floor(dh / 4))), si = JSON.parse(E.imageSize(img.size));
  const tw = a.w >= a.h ? ts : Math.max(1, Math.round(ts * a.w / a.h)), th = a.h >= a.w ? ts : Math.max(1, Math.round(ts * a.h / a.w));
  const facts = [`${a.sw} × ${a.sh} px`, `${a.bits}-bit ${a.grey ? 'grey' : 'colour'}${a.scale > 1 ? ', read at 1/' + a.scale : ''}`,
    `Covers ${si.cw} × ${si.ch} of ${si.mw} × ${si.mh} canvas px`, a.range ? 'Height map from this painter' : a.swatches.some(x => x.legend) ? 'Biome map from this painter' : ''].filter(Boolean);
  let h = `<div class="ihead" style="--ts:${ts}"><button class="ithumb" id="iThumb" title="${img.biomes
      ? 'Open the image large: see what becomes rivers, lakes and sea, and click colours to make them water'
      : 'Open the image large: see the rivers routed down its valleys'}"><img src="${img.url}" alt="" style="width:${tw * G}px;height:${th * G}px"><canvas id="iHl" hidden style="width:${tw * G}px;height:${th * G}px"></canvas></button><div class="ifacts soft">${facts.map(esc).join('<br>')}</div></div>
    <div class="imode"><button data-imode="0" class="${img.biomes ? '' : 'on'}" title="Brightness becomes height: black low, white high">As height</button><button data-imode="1" class="${img.biomes ? 'on' : ''}" title="Each colour becomes a biome you choose">As biomes</button></div>
    <div class="irow"><span class="lbl">Size</span>${stepperHtml('size', imgSizeName(IMG_SIZES[img.size]), img.size > 0, img.size < IMG_SIZES.length - 1, 'How big the image becomes in the world: blocks per pixel of the file, or fitted to the canvas')}</div>`;
  const info = `${si.wb} × ${si.hb} blocks`;
  if (si.over) {
    const gs = si.grown;
    h += `<div class="isize"><span class="${img.grow ? 'soft' : 'warn'}">${info}</span><button class="igrow" id="iGrow" title="${img.grow
      ? `The canvas grows to ${gs[0] * gs[2]} × ${gs[1] * gs[2]} blocks (${gs[2]} blocks per pixel)${si.capped ? ', the largest there is: the rest is cut' : ''}. Click to cut the image at the canvas edge instead`
      : 'Only the middle of the image fits the canvas. Click to grow the canvas to hold all of it'}">${img.grow ? '[x]' : '[ ]'} Grow canvas</button></div>`;
  } else h += `<div class="isize"><span class="soft">${info}${IMG_SIZES[img.size] <= 0 ? '' : ', fits the canvas'}</span></div>`;
  const widthRow = () => `<div class="iwrow"><span class="lbl">Width</span>${stepperHtml('width', img.riverWidth ? img.riverWidth + ' blocks' : 'Auto', img.riverWidth > 0, img.riverWidth < ROAD_MAX, 'River width: Auto follows each river\'s width in the image')}<button id="iCheck" title="Check water: the image large, with what becomes rivers, lakes and sea">Check</button></div>`;
  if (!img.biomes) {
    const span = S.maxY - S.minY, lo = Math.min(img.low, img.high), hi = Math.max(img.low, img.high);
    const sea = img.low < S.sea && img.high > S.sea ? `Sea level (Y ${S.sea}) is at ${Math.round(100 * (S.sea - img.low) / (img.high - img.low))}% grey`
      : img.low === img.high ? 'Flat: every pixel Y ' + img.low : 'Sea level Y ' + S.sea;
    h += `<div class="iheights"><span class="lbl">Black = Y ${img.low}</span><input type="range" id="iLow" min="${S.minY}" max="${S.maxY}" value="${img.low}" title="Height of black pixels">
      <span class="lbl">White = Y ${img.high}</span><input type="range" id="iHigh" min="${S.minY}" max="${S.maxY}" value="${img.high}" title="Height of white pixels">
      <span class="soft">${esc(sea)}</span>
      <div class="irivers"><span class="lbl">Rivers</span>${RIVER_COUNT_NAMES.map((n, i) => `<button data-rc="${i}" class="${img.riverCount === i ? 'on' : ''}" title="${i === 0 ? 'No rivers' : 'Rivers run where water would flow down these heights, out at the image edge or into the sea'}">${n}</button>`).join('')}</div>
      ${img.riverCount > 0 ? widthRow() + `<span class="soft" id="iSum">${esc(waterSummary())}</span>` : ''}</div>`;
    void lo; void hi; void span;
  } else {
    const blanks = img.rows.some(r => !r.biome && !r.missing && !r.water && !r.around);
    const head = a.approx ? `Picture: ${img.rows.length} colour groups` : a.distinct > img.rows.length ? `${img.rows.length} of ${a.distinct} colours` : img.rows.length + (img.rows.length === 1 ? ' colour' : ' colours');
    const total = Math.max(1, a.opaque);
    const water = img.rows.some(r => r.water);
    h += `<div class="icols"><div class="ichead"><span class="lbl">${esc(head)}</span><button id="iGuess"${blanks ? '' : ' disabled'} title="Give every blank colour the biome whose map colour is closest (you can change each one)">Guess all</button></div>
      <div class="irows">${img.rows.map((r, i) => {
        const share = 100 * r.pixels / total, pct = share >= 10 ? share.toFixed(0) + '%' : share.toFixed(1) + '%';
        const sw2 = r.water ? waterSw() : r.around ? aroundSw() : r.biome ? `<i class="sw" style="background:${hex(imgColour(r.biome))}"></i>` : '';
        return `<button class="irow2" data-pick="${i}" title="${pct} of the image. Click to choose its biome"><i class="sw" style="background:${hex(r.rgb)}"></i><span class="gt">&gt;</span>${sw2}<span class="nm${r.water || r.around || r.biome ? '' : ' warn'}">${esc(imgName(r))}</span><span class="pct">${pct}</span></button>`;
      }).join('')}${!water && img.rows.length < 12 ? '<p class="soft itip">Tip: a colour set to Water becomes rivers, lakes and sea</p>' : ''}</div>
      ${water ? `<div class="iwater"><span class="soft" id="iSum">${esc(waterSummary() ? 'Water: ' + waterSummary() : 'Water')}</span>${widthRow()}</div>` : ''}</div>`;
  }
  det.innerHTML = h;
  syncRanges();
  pollCheck();
}
/** The picker: what a colour becomes (Leave as is, Water, Same as around, every biome), with a search box. */
function drawPicker(det) {
  const r = img.rows[img.picking], q = img.query.trim().toLowerCase();
  const opts = [null];
  if (!q || 'water river lake sea ocean'.includes(q)) opts.push('W');
  if (!q || 'same as around road border label line'.includes(q)) opts.push('A');
  for (const [id, n] of [...S.biomes.filter(b => b.custom).map(b => [b.id, b.name]), ...CATALOG.biomes])
    if (!q || n.toLowerCase().includes(q) || id.includes(q)) opts.push([id, n]);
  const focus = document.activeElement && document.activeElement.id === 'iQ';
  det.innerHTML = `<div class="ipick"><div class="iphead"><i class="sw" style="background:${hex(r.rgb)}"></i><span>becomes...</span><span class="grow"></span><button id="iPBack" title="Keep the current choice">Back</button></div>
    <input id="iQ" placeholder="Search..." value="${esc(img.query)}"><div class="iplist">${opts.map((o, i) => {
      const sel = o === 'W' ? r.water : o === 'A' ? r.around && !r.water : !r.water && !r.around && (o === null ? !r.biome : o[0] === r.biome);
      const sw2 = o === 'W' ? waterSw() : o === 'A' ? aroundSw() : o ? `<i class="sw" style="background:${hex(imgColour(o[0]))}"></i>` : '<i class="sw none0"></i>';
      const label = o === 'W' ? 'Water: rivers, lakes, sea' : o === 'A' ? 'Same as around (roads, labels)' : o ? o[1] : 'Leave as is';
      const tip = o === 'W' ? 'Thin lines of this colour become rivers, wide areas lakes and sea' : o === 'A' ? 'This colour takes the land around it: for roads, borders and labels printed on a map' : o ? o[0] : 'Leave this colour unpainted';
      return `<button class="${sel ? 'on' : ''}" data-opt="${i}" title="${esc(tip)}">${sw2}<span>${esc(label)}</span></button>`;
    }).join('')}</div></div>`;
  det._opts = opts;
  const qi = $('iQ'); qi.oninput = () => { img.query = qi.value; drawPicker(det); };
  if (focus || !img.query) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
}
function wireImages() {
  const d = dlg.querySelector('.db');
  // Hovering a colour row shows where that colour is in the picture, as in game.
  d.onmouseover = e => {
    const row = e.target.closest('[data-pick]'), hl = $('iHl'); if (!hl || !img) return;
    if (!row) { hl.hidden = true; return; }
    const rgb = img.rows[+row.dataset.pick].rgb;
    if (hl.dataset.rgb !== String(rgb)) {
      const a = E.imageHighlight(new Int32Array(img.rows.map(r => r.rgb)), rgb), w = a[0], h = a[1], px = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) { const v = a[2 + i]; px[i * 4] = v >> 16 & 255; px[i * 4 + 1] = v >> 8 & 255; px[i * 4 + 2] = v & 255; px[i * 4 + 3] = 255; }
      hl.width = w; hl.height = h; hl.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0); hl.dataset.rgb = rgb;
    }
    hl.hidden = false;
  };
  d.onmouseleave = () => { const hl = $('iHl'); if (hl) hl.hidden = true; };
  d.onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const ds = b.dataset;
    if (ds.file) { const f = imgFiles.find(x => x.name === ds.file); if (f) loadImage({ name: f.name }, f.bytes); return; }
    if (!img) return;
    if (b.id === 'iThumb' || b.id === 'iCheck') { img.checking = true; return drawImages(); }
    if (b.id === 'ckDone') { img.checking = false; return drawImages(); }
    if (b.id === 'iPBack') { img.picking = -1; return drawImages(); }
    if (b.id === 'iGrow') { img.grow = IMG_OPT.grow = !img.grow; return drawImages(); }
    if (b.id === 'iGuess') { for (const r of img.rows) if (!r.biome && !r.water && !r.around && !r.missing) r.biome = E.guessBiome(r.rgb) || null; return drawImages(); }
    if (ds.imode) { img.biomes = ds.imode === '1'; img.checking = false; return drawImages(); }
    if (ds.rc) { img.riverCount = IMG_OPT.riverCount = +ds.rc; return drawImages(); }
    if (ds.pick) { img.picking = +ds.pick; img.query = ''; return drawImages(); }
    if (ds.opt) {
      const o = $('iDet')._opts[+ds.opt], r = img.rows[img.picking];
      r.water = o === 'W'; r.around = o === 'A';
      if (o !== 'W' && o !== 'A') r.biome = o ? o[0] : null;
      r.missing = null; img.picking = -1; return drawImages();
    }
    if (ds.st) {
      const [k, dir] = ds.st.split(','), n = +dir;
      if (k === 'size') img.size = Math.max(0, Math.min(IMG_SIZES.length - 1, img.size + n));
      else { const w = img.riverWidth; img.riverWidth = IMG_OPT.riverWidth = n > 0 ? (w === 0 ? 3 : Math.min(ROAD_MAX, w + 1)) : (w <= 3 ? 0 : w - 1); }
      return drawImages();
    }
  };
  d.oninput = e => {
    const t = e.target; if (!img) return;
    if (t.id === 'iLow' || t.id === 'iHigh') {
      if (t.id === 'iLow') img.low = IMG_OPT.low = +t.value; else img.high = IMG_OPT.high = +t.value;
      t.previousElementSibling.textContent = (t.id === 'iLow' ? 'Black = Y ' : 'White = Y ') + t.value;
    }
  };
  d.onchange = e => { if (img && (e.target.id === 'iLow' || e.target.id === 'iHigh')) drawImages(); };
  d.onwheel = e => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    e.preventDefault(); r.value = +r.value + (e.deltaY < 0 ? 1 : -1); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
  };
}
// The water check: what the import will make (ImagesScreen's preview and check view), worked out in a worker.
function checkKey() {
  if (!img) return '';
  const k = [img.name, img.biomes, img.size, img.grow, S.w, S.h, S.bpp];
  if (img.biomes) k.push(img.rows.filter(r => r.water).map(r => r.rgb.toString(16)).join(','));
  else k.push(Math.min(img.low, img.high), Math.max(img.low, img.high), img.riverCount, img.riverWidth);
  return k.join('|');
}
function waterSummary() {
  const c = img && img.check;
  if (!c || c.key !== checkKey()) return img && img.checkJob ? 'Finding water…' : '';
  return c.summary;
}
function pollCheck() {
  if (!img) return;
  const wanted = img.biomes ? img.rows.some(r => r.water) : img.riverCount > 0;
  if (!wanted && !img.checking) return;
  const key = checkKey();
  if ((img.check && img.check.key === key) || (img.checkJob && img.checkJob.key === key)) return;
  if (img.checkJob) img.checkJob.w.terminate();
  const w = new Worker(WORKER_URL), job = img;
  img.checkJob = { key, w };
  w.onmessage = e => {
    const d = e.data;
    if (d.progress !== undefined) return;
    w.terminate();
    if (job.checkJob && job.checkJob.w === w) job.checkJob = null;
    if (d.error) return toast('Could not work out the water: ' + d.error);
    const info = JSON.parse(d.extra);
    job.check = { key, argb: new Int32Array(d.result), w: info.w, h: info.h, summary: info.summary };
    if (img !== job || !dlg.open) return;
    if (job.checking && $('ck')) drawCheck(); else imgSum();
  };
  w.onerror = () => { w.terminate(); if (job.checkJob && job.checkJob.w === w) job.checkJob = null; };
  const cwpm = E.exportCwpm();
  w.postMessage({ op: 'check', cwpm: cwpm.buffer, png: img.bytes.slice().buffer, name: img.name, biomes: img.biomes,
    low: Math.min(img.low, img.high), high: Math.max(img.low, img.high), size: img.size, grow: img.grow,
    wet: img.biomes ? img.rows.filter(r => r.water).map(r => r.rgb) : [], riverCount: img.biomes ? 0 : img.riverCount, riverWidth: img.riverWidth });
  imgSum();
}
function imgSum() { const el = $('iSum'); if (el) el.textContent = img.biomes ? (waterSummary() ? 'Water: ' + waterSummary() : 'Water') : waterSummary(); }
const LEGEND = (c, t) => `<span class="lg"><i style="background:${hex(c)}"></i>${t}</span>`;
/** The game's check view: the image large with what becomes rivers, lakes and sea; in biome mode a click on a colour toggles water. */
function drawCheck() {
  pollCheck();
  const c = img.check && img.check.key === checkKey() ? img.check : null, main = $('iMain');
  if (!main.querySelector('#ck')) {
    const head = img.biomes ? 'Click a colour on the map to make it water, or land again' : 'Rivers routed down the height map\'s valleys';
    const legend = img.biomes ? LEGEND(IMG_RIVER, 'River') + LEGEND(IMG_LAKE, 'Lake') + LEGEND(IMG_SEA, 'Sea') : LEGEND(IMG_RIVER, 'River');
    main.innerHTML = `<div class="ckhead"><span>${head}</span><button class="go" id="ckDone" title="Back to the colour list">Done</button></div><div class="cklegend soft">${legend}<span id="ckSum"></span></div>
      <div class="ckwrap"><canvas id="ck" class="ck"></canvas><div id="ckTip" class="cktip" hidden></div><div id="ckBusy" class="ckbusy" hidden>Finding water...</div></div>`;
    const cv = $('ck'), tip = $('ckTip');
    const at = e => {
      const r = cv.getBoundingClientRect(), W = E.imageWidth(), H = E.imageHeight();
      return [Math.min(W - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * W))), Math.min(H - 1, Math.max(0, Math.floor((e.clientY - r.top) / r.height * H)))];
    };
    const rowIndex = rgb => E.imageRowFor(new Int32Array(img.rows.map(r => r.rgb)), rgb);
    cv.onpointermove = e => {
      if (!img.biomes) { tip.hidden = true; cv.title = 'Rivers start where enough land drains together and run out at the image edge or the sea'; return; }
      const [x, y] = at(e), rgb = E.imagePixel(x, y);
      if (rgb < 0) { tip.hidden = true; return; }
      const i = rowIndex(rgb), water = i >= 0 && img.rows[i].water;
      tip.hidden = false;
      tip.innerHTML = `<i class="sw" style="background:${hex(rgb)}"></i>${water ? 'water: click for land' : 'click: make this colour water'}`;
      const wr = cv.parentElement.getBoundingClientRect();
      tip.style.left = Math.min(e.clientX - wr.left + 8 * G, wr.width - tip.offsetWidth) + 'px'; tip.style.top = Math.max(0, e.clientY - wr.top - 14 * G) + 'px';
    };
    cv.onpointerleave = () => { tip.hidden = true; };
    cv.onclick = e => {
      if (!img.biomes) return;
      const [x, y] = at(e), rgb = E.imagePixel(x, y);
      if (rgb < 0) return;
      const i = rowIndex(rgb);
      let msg;
      if (i < 0) { img.rows.push({ rgb, pixels: 0, biome: null, missing: null, water: true, around: false }); msg = 'Added this colour as water'; }
      else {
        const r = img.rows[i];
        r.water = !r.water;
        if (r.water) r.around = false;
        if (!r.water && !r.around && !r.biome && !r.missing) r.biome = E.guessBiome(r.rgb) || null;
        msg = r.water ? 'This colour is water now' : 'This colour is land again';
      }
      imgFlash(msg);
      cv.onpointermove(e);
      drawCheck();
    };
  }
  $('ckSum').textContent = waterSummary();
  $('ckBusy').hidden = !(img.checkJob && !c);
  const cv = $('ck');
  if (c && cv.dataset.key !== c.key) {
    cv.dataset.key = c.key; cv.width = c.w; cv.height = c.h;
    const px = new Uint8ClampedArray(c.w * c.h * 4);
    for (let i = 0; i < c.argb.length; i++) { const v = c.argb[i]; px[i * 4] = v >> 16 & 255; px[i * 4 + 1] = v >> 8 & 255; px[i * 4 + 2] = v & 255; px[i * 4 + 3] = 255; }
    cv.getContext('2d').putImageData(new ImageData(px, c.w, c.h), 0, 0);
  }
  // Fit the view to the space under the legend (bigger or smaller than the picture), as the game's check view does.
  const cw = +cv.width || E.imageWidth(), chh = +cv.height || E.imageHeight(), wrap = cv.parentElement;
  const f = Math.min((wrap.clientWidth - 2 * G) / cw, (wrap.clientHeight - 2 * G) / chh);
  cv.style.width = Math.max(1, Math.floor(cw * f)) + 'px'; cv.style.height = Math.max(1, Math.floor(chh * f)) + 'px';
}
function runImport() {
  const keys = [], values = [];
  let ocean = -1;
  if (img.biomes) {
    for (const r of img.rows) {
      let v = r.water ? IMG_WATER : r.around ? IMG_AROUND : r.biome ? E.biomeValue(r.biome) : -1;
      if (!r.water && !r.around && r.biome && v < 0) return refresh(); // palette full: the painter said so
      keys.push(r.rgb); values.push(v);
    }
    if (img.rows.some(r => r.water)) ocean = E.biomeValue('minecraft:ocean');
  }
  const cwpm = E.exportCwpm(), job = { ...img };
  dlg.close();
  runJob('Importing ' + img.name, { op: 'image', cwpm: cwpm.buffer, png: img.bytes.slice().buffer, name: img.name, biomes: img.biomes, low: Math.min(img.low, img.high), high: Math.max(img.low, img.high),
    size: img.size, grow: img.grow, keys, values, ocean, riverWidth: img.riverWidth, riverCount: img.riverCount }, (res, sec, extra) => {
    const st = JSON.parse(extra);
    if (st.written === 0 && st.rivers === 0) { toast(job.name + (job.biomes ? ': no colour was given a biome or water' : ': nothing to import (all see-through)')); return refresh(); }
    const before = [S.w, S.h, S.bpp].join();
    E.imageApply(res, job.biomes);
    refresh();
    // The trace image, in world blocks so it stays put when the canvas changes (as in game).
    const bpp = S.bpp;
    ui.trace = { url: job.url, x: minBX() + st.offX * bpp, z: minBZ() + st.offY * bpp, per: st.scale * bpp * job.a.w / job.a.sw, on: false, name: job.name };
    const bm = new Image(); bm.src = job.url; ui.trace.img = bm;
    $('chipImage').hidden = false; updateTraceChip();
    let m = (job.biomes ? 'Biomes' : 'Heights') + ' from ' + job.name;
    if (st.rivers > 0) m += `, ${st.rivers} ${st.rivers === 1 ? 'river' : 'rivers'}`;
    if (st.lakes > 0) m += `, ${st.lakes} ${st.lakes === 1 ? 'lake' : 'lakes'}`;
    if (st.seas > 0) m += ', sea';
    if ([S.w, S.h, S.bpp].join() !== before) m += `; canvas now ${S.w * S.bpp} x ${S.h * S.bpp} blocks`;
    toast(m + '. T shows the image to trace over; Ctrl+Z undoes it all');
  });
}
function toggleTrace() {
  if (!ui.trace) return toast('Import an image first (Images): T then shows it to trace over');
  ui.trace.on = !ui.trace.on; updateTraceChip();
}
function updateTraceChip() { $('chipImage').title = 'Show ' + (ui.trace && ui.trace.name || 'the picture') + ' faintly over the canvas, to trace rivers and coasts by hand (T)'; ui.infoDirty = true; updatePanel(); }
function drawTrace(X, Y, z) {
  const t = ui.trace; if (!t || !t.on || !t.img.complete) return;
  const x = X + (t.x - minBX()) / S.bpp * z, y = Y + (t.z - minBZ()) / S.bpp * z;
  ctx.save(); ctx.globalAlpha = 0.55; ctx.imageSmoothingEnabled = true;
  ctx.drawImage(t.img, x, y, t.img.naturalWidth * t.per / S.bpp * z, t.img.naturalHeight * t.per / S.bpp * z);
  ctx.restore();
}
async function saveBytes(bytes, name, type) {
  try {
    const dl = window.claude && await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 1500))]);
    if (dl) { await dl.save({ filename: name, data: new Blob([bytes], { type }) }); return toast('Saved ' + name); }
  } catch (e) { return toast('Saving was cancelled'); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Saved ' + name);
}

// ---- 3D preview: the game's own picture (height-field ray caster), fed by the painted terrain ----------------------
// ---- 3D preview: PreviewScreen, TerrainPreview and PreviewPainter -------------------------------------------------
// Width of the square of land for each area choice, in blocks (PreviewScreen.AREAS).
const PREVIEW_AREAS = [512, 1024, 2048, 4096, 8192];
ui.previewStep = 1; ui.previewSeed = '20261215';
// Relief's camera limits and opening view.
const RELIEF = { minPitch: 0.12, maxPitch: 1.55, yaw: 35 * Math.PI / 180, pitch: 0.72, minZoom: 0.05, maxZoom: 1.8, passes: 8 };
// TerrainPreview: at most 1024 samples a side; coarse to fine, every 16th sample first.
const PV_MAX_N = 1024, PV_PASSES = [16, 8, 4, 2, 1], PV_TO_BASE = -32768, PV_NONE = -32767, PV_PLANES = 9;
// PreviewPainter: one ray for up to 6x6 pixels while the view moves, a picture of at most 24 ms then; the sharp one
// after the view rests 90 ms.
const PV_COARSEST = 6, PV_MOVING_MS = 24, PV_REST_MS = 90;
// Workers that stay for the next preview: sampling ones (the generator's threads) and drawing ones (the picture's).
const PV_WORKERS = { samplers: [], drawers: [] };
function pvWorkers(list, count) {
  while (list.length < count) {
    const slot = { w: new Worker(WORKER_URL), queue: [], cb: null, key: null, scene: null };
    const next = () => {
      if (slot.cb || !slot.queue.length) return;
      const [msg, cb] = slot.queue.shift();
      slot.cb = cb;
      slot.w.postMessage(msg);
    };
    slot.send = (msg, cb) => { slot.queue.push([msg, cb || (() => {})]); next(); };
    slot.w.onmessage = e => {
      if (e.data.progress !== undefined) return;
      const cb = slot.cb; slot.cb = null;
      try { cb(e.data); } finally { next(); }
    };
    slot.w.onerror = e => { const cb = slot.cb; slot.cb = null; if (cb) cb({ error: e.message || 'error' }); next(); };
    list.push(slot);
  }
  return list.slice(0, count);
}
// Quality of the preview (PreviewScreen's Quality button): most samples along a side, picture passes, and whether the
// workers take only half of the processor.
const PV_QUALITY = [{ name: 'Low', n: 256, passes: 2, half: true }, { name: 'Medium', n: 512, passes: 4, half: false },
  { name: 'High', n: PV_MAX_N, passes: 8, half: false }];
ui.previewQuality = 2;
const pvQuality = () => PV_QUALITY[ui.previewQuality] || PV_QUALITY[2];
// Samples along a side for an area this many blocks wide, and centres on the grid of samples (TerrainPreview.snap).
const pvSamplesFor = area => Math.min(pvQuality().n, area);
const pvSnap = (c, area) => { const grid = Math.max(4, area / pvSamplesFor(area)); return Math.round(c / grid) * grid; };

// PreviewScreen: the whole window. Header (title; Seed, which the game takes from Create New World; Reset view, Area,
// Back), the picture, and a footer with the status.
function openPreview(px, py) {
  E.action('endStroke');
  const area = () => PREVIEW_AREAS[ui.previewStep];
  let [cx, cz] = E.blockAt(px, py);
  cx = pvSnap(cx, area()); cz = pvSnap(cz, area());
  // panX/panZ: where the view looks, in blocks from the sampled centre; dragging moves it, and once far enough off the
  // land is sampled again around it (PreviewScreen.pan / settlePan).
  const cam = { yaw: RELIEF.yaw, pitch: RELIEF.pitch, zoom: 1, panX: 0, panZ: 0 };
  dlg.innerHTML = `<div class="panel spanel shead"><span class="st" id="pvTitle"></span>
    <label class="seed" title="The seed you will type into Create New World: it shapes the natural hills on painted land">Seed <input id="pvSeed" value="${esc(ui.previewSeed)}"></label>
    <button id="pvReset" title="Back to the starting angle">Reset view</button><button id="pvQuality" title="How fine the preview is: Low loads fastest and uses half of your processor, High shows the most detail"></button><button id="pvArea" title="How much land the preview shows (bigger is coarser)"></button><button data-close title="Back to the painter (Esc)">Back</button></div>
    <div class="panel spanel sview"><canvas id="pv" class="pv"></canvas><span class="pvwait" id="pvWait" hidden>Sampling the generator...</span></div>
    <div class="panel spanel sfoot"><span id="pvNote"></span></div>`;
  dlg.className = 'screen';
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  if (!dlg.open) { dlg.showModal(); document.activeElement?.blur(); }
  const cv = $('pv'), g = cv.getContext('2d');
  const note = $('pvNote');
  note.title = 'Painted land is shaped exactly as in game: height, hills, water, shores, rivers, roads, void and islands. '
    + 'Where nothing is painted the game uses Minecraft\'s own terrain, which the browser does not have: that land shows grey here. '
    + 'Caves, trees and buildings only show in game.';
  const cores = navigator.hardwareConcurrency || 4;
  let samplers, drawers;
  // Low quality leaves half of the processor alone.
  const workers = () => {
    const half = Math.max(1, Math.floor(cores / 2)), q = pvQuality();
    samplers = pvWorkers(PV_WORKERS.samplers, q.half ? half : Math.max(1, Math.min(6, cores - 1)));
    drawers = pvWorkers(PV_WORKERS.drawers, q.half ? Math.min(4, half) : Math.max(1, Math.min(4, cores - 1)));
  };
  workers();
  let closed = false;
  const open = () => !closed && cv.isConnected;
  let error = null, gen = 0, land = null, scene = null, hasPicture = false;
  const painting = { cwpm: E.exportCwpm(), key: null };
  const blocks = Object.entries(CATALOG.allBlocks), climate = Object.entries(CATALOG.climate || {});
  const st = cwpDebug.state(), sea = st.sea, minY = st.minY;

  // ---- status (PreviewScreen's footer) ----
  const status = () => {
    let t;
    if (error) t = error;
    else if (!land) t = 'Starting...';
    else if (!land.finished) t = `Shaping the terrain... ${Math.round(land.done / (land.n * land.n) * 100)}%`;
    else {
      // The controls matter more than the seed: a narrow window keeps those and drops the rest.
      const how = 'drag to turn, right-drag or WASD to move, scroll to zoom', dot = '  ·  ', room = innerWidth / G - 2 * 4 - 12;
      t = `Painted terrain, seed ${ui.previewSeed}${dot}unpainted land grey (no Minecraft terrain here)${dot}${how}`;
      if (textW(t) > room) t = `Seed ${ui.previewSeed}${dot}${how}`;
      if (textW(t) > room) t = `Drag: turn${dot}right-drag or WASD: move${dot}scroll: zoom`;
    }
    note.textContent = t;
    $('pvWait').hidden = hasPicture || !!error;
  };
  const header = () => {
    $('pvTitle').textContent = `3D preview  ·  X ${cx}  Z ${cz}`;
    // A narrow window (under 420 GUI px, as in game) shows short labels; one that still overflows, the level's name only.
    const narrow = innerWidth / G < 420, qb = $('pvQuality'), head = qb.parentElement;
    $('pvArea').textContent = narrow ? sizeText(area()) : 'Area: ' + sizeText(area()) + ' blocks';
    $('pvReset').textContent = narrow ? 'Reset' : 'Reset view';
    qb.textContent = narrow ? pvQuality().name : 'Quality: ' + pvQuality().name;
    if (head.scrollWidth > head.clientWidth) qb.textContent = pvQuality().name;
  };

  // ---- sampling (TerrainPreview) ----
  // The square of samples around (cx, cz); what another square of the same area (before) has made already is taken over.
  const restart = before => {
    gen++;
    error = null;
    const a = area(), n = pvSamplesFor(a), step = a / n, nn = n * n;
    const planes = new Int32Array(PV_PLANES * nn);
    planes.fill(PV_TO_BASE, 3 * nn, 4 * nn); planes.fill(PV_NONE, 4 * nn, 5 * nn); planes.fill(PV_TO_BASE, 7 * nn, 8 * nn);
    const L = { gen, cx, cz, n, step, planes, have: new Uint8Array(nn), done: 0, spacing: Infinity, shown: Infinity, finished: false };
    if (before && before.step === step && before.n === n) {
      const dx = (cx - before.cx) / step, dz = (cz - before.cz) / step;
      for (let z = Math.max(0, -dz); z < Math.min(n, n - dz); z++)
        for (let x = Math.max(0, -dx); x < Math.min(n, n - dx); x++) {
          const i = z * n + x, q = (z + dz) * n + x + dx;
          if (!before.have[q]) continue;
          for (let k = 0; k < PV_PLANES; k++) planes[k * nn + i] = before.planes[k * nn + q];
          L.have[i] = 1;
          L.done++;
        }
    }
    land = L;
    if (!before) { scene = null; hasPicture = false; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); }
    header(); status(); settled(false);
    const passes = PV_PASSES.filter(sp => !(sp === 2 && step === 1)); // side by side, every other block costs as much as every block
    let pass = 0;
    const nextPass = () => {
      if (L.gen !== gen || !open()) return;
      if (pass >= passes.length) { L.finished = true; status(); maybeSettled(); return; }
      const sp = passes[pass++], chunks = [];
      let cur = [];
      for (let z = 0; z < n; z += sp)
        for (let x = 0; x < n; x += sp) {
          const i = z * n + x;
          if (L.have[i]) continue;
          cur.push(i);
          if (cur.length >= 4096) { chunks.push(Int32Array.from(cur)); cur = []; }
        }
      if (cur.length) chunks.push(Int32Array.from(cur));
      let left = chunks.length;
      const passDone = () => { L.spacing = sp; handOver(L); nextPass(); };
      if (!left) return passDone();
      const work = slot => {
        if (L.gen !== gen || !open() || error) return;
        const idx = chunks.shift();
        if (!idx) return;
        if (slot.key !== painting.key) {
          slot.key = painting.key;
          slot.send({ op: 'pvinit', cwpm: painting.cwpm.buffer.slice(0), seed: ui.previewSeed, blocks, climate },
            d => { if (d.error) { error = 'Preview could not start: ' + d.error; slot.key = null; status(); } });
        }
        slot.send({ op: 'pvsamples', cx: L.cx, cz: L.cz, n, step, indexes: idx.buffer }, d => {
          if (L.gen !== gen) return;
          if (d.error) { error = d.error; status(); return; }
          const out = new Int32Array(d.result);
          for (let k = 0; k < idx.length; k++) {
            const i = idx[k], o = k * PV_PLANES;
            for (let p = 0; p < PV_PLANES; p++) planes[p * nn + i] = out[o + p];
            L.have[i] = 1;
          }
          L.done += idx.length;
          status();
          if (--left === 0) passDone(); else work(slot);
        });
      };
      for (const slot of samplers) work(slot);
    };
    nextPass();
  };
  painting.key = Math.random();
  // PreviewScreen: land that moved keeps its old, finer picture until the new samples are about as fine.
  const handOver = L => {
    const sp = L.spacing;
    if (!(sp < L.shown && (L.shown !== Infinity || !hasPicture || sp <= 2))) return;
    L.shown = sp;
    // The scene of every sp-th sample (Relief's every): those samples alone, sp times as far apart.
    const n = L.n, m = Math.ceil(n / sp), nn = n * n, mm = m * m, planes = new Int32Array(PV_PLANES * mm);
    for (let z = 0; z < m; z++)
      for (let x = 0; x < m; x++) {
        const i = z * sp * n + x * sp, j = z * m + x;
        for (let k = 0; k < PV_PLANES; k++) planes[k * mm + j] = L.planes[k * nn + i];
      }
    const sc = { id: (scene ? scene.id : 0) + 1, cx: L.cx, cz: L.cz };
    for (const d of drawers) d.send({ op: 'pvscene', planes: planes.buffer, n: m, step: L.step * sp, sea, minY },
      r => { if (r.error) { error = r.error; status(); } });
    scene = sc;
    picture.want(false);
  };

  // ---- picture (PreviewPainter) ----
  const picture = (() => {
    let job = 0, moved = -1e9, nsPerPixel = 60, finished = -1, timer = 0;
    const tmp = document.createElement('canvas');
    const want = moving => { if (moving) moved = performance.now(); job++; clearTimeout(timer); settled(false); start(); };
    const start = () => {
      if (!scene || !open()) return;
      const my = job, sc = scene, W = cv.width, H = cv.height;
      const moving = performance.now() - moved < PV_REST_MS;
      let div = 1;
      while (moving && div < PV_COARSEST && nsPerPixel * W * H / (div * div) > PV_MOVING_MS * 1e6) div++;
      const w = Math.max(1, Math.floor(W / div)), h = Math.max(1, Math.floor(H / div));
      const view = [w, h, cam.yaw, cam.pitch, cam.zoom, cx + cam.panX - sc.cx, cz + cam.panZ - sc.cz];
      const img = new ImageData(w, h), px = new Uint32Array(img.data.buffer);
      const passes = div > 1 ? 1 : pvQuality().passes, D = drawers.length;
      // Bands of rows: band b always goes to drawer b % D, so every pass averages into that drawer's own rows.
      const rows = Math.max(1, Math.ceil(h / (D * 8))), bands = Math.ceil(h / rows);
      const mine = drawers.map((_, k) => { const l = []; for (let b = k; b < bands; b += D) l.push(b); return l; });
      const at = drawers.map(() => ({ pass: 0, band: 0, viewSent: false }));
      const doneBy = new Array(passes).fill(0);
      const t0 = performance.now();
      const publish = () => {
        if (div > 1) {
          tmp.width = w; tmp.height = h; tmp.getContext('2d').putImageData(img, 0, 0);
          g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, W, H);
        } else g.putImageData(img, 0, 0);
        if (!hasPicture) { hasPicture = true; status(); }
      };
      const passFinished = p => {
        if (p === 0) nsPerPixel = nsPerPixel * 0.7 + 0.3 * (performance.now() - t0) * 1e6 / (w * h);
        if (p === 0 || p === 2 || p === passes - 1) publish();
        if (p < passes - 1) return;
        if (div > 1) { // nothing newer: rest a moment, then the sharp picture
          timer = setTimeout(() => { if (job === my) start(); }, Math.max(0, moved + PV_REST_MS - performance.now()));
          return;
        }
        finished = my;
        maybeSettled();
      };
      const work = k => {
        if (job !== my || !open()) return;
        const a = at[k];
        if (a.pass >= passes) return;
        const b = mine[k][a.band], y0 = b * rows, y1 = Math.min(h, y0 + rows);
        const msg = { op: 'pvrender', view: a.viewSent ? null : view, y0, y1, pass: a.pass };
        a.viewSent = true;
        drawers[k].send(msg, d => {
          if (job !== my) return;
          if (d.error) { error = d.error; status(); return; }
          px.set(new Uint32Array(d.result), y0 * w);
          const p = a.pass;
          if (++a.band >= mine[k].length) {
            a.band = 0; a.pass++;
            if (++doneBy[p] === D) passFinished(p);
          }
          work(k);
        });
      };
      for (let k = 0; k < D; k++) {
        if (!mine[k].length) { for (let p = 0; p < passes; p++) if (++doneBy[p] === D) passFinished(p); continue; }
        work(k);
      }
    };
    return { want, isFinished: () => finished === job };
  })();
  const maybeSettled = () => settled(!!land && land.finished && land.shown === 1 && picture.isFinished());
  // For automated checks: all samples made and the sharp picture of this view on the screen.
  const settled = on => { cv.dataset.settled = on ? '1' : '0'; };

  // ---- size: the picture at the screen's own resolution ----
  const size = () => {
    const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  };

  // ---- input (PreviewScreen) ----
  $('pvArea').onclick = () => {
    ui.previewStep = (ui.previewStep + 1) % PREVIEW_AREAS.length;
    cx = pvSnap(cx + cam.panX, area()); cz = pvSnap(cz + cam.panZ, area());
    cam.panX = cam.panZ = 0;
    restart(null);
  };
  // Quality: the same land sampled again, the view kept.
  $('pvQuality').onclick = () => {
    ui.previewQuality = (ui.previewQuality + 1) % PV_QUALITY.length;
    dbDo('kv', st => st.put(ui.previewQuality, 'previewQuality')).catch(() => {});
    workers();
    const look = [cx + cam.panX, cz + cam.panZ];
    cx = pvSnap(look[0], area()); cz = pvSnap(look[1], area());
    cam.panX = look[0] - cx; cam.panZ = look[1] - cz;
    restart(null);
  };
  $('pvReset').onclick = () => { Object.assign(cam, { yaw: RELIEF.yaw, pitch: RELIEF.pitch, zoom: 1 }); picture.want(true); };
  $('pvSeed').onchange = e => {
    const v = e.target.value.trim(); ui.previewSeed = /^-?\d{1,19}$/.test(v) ? v : String(hashSeed(v));
    painting.key = Math.random(); restart(null);
  };
  const vp = () => { const r = cv.getBoundingClientRect(); return [Math.max(1, r.width / G), Math.max(1, r.height / G)]; };
  // PreviewScreen.pan: a drag of (dx, dy) GUI pixels moves the view so the land under the cursor follows it.
  const pan = (dx, dy) => {
    const a = area(), [vw, vh] = vp(), k = E.previewBlocksPerPixel(a, Math.round(vw), Math.round(vh), cam.zoom);
    const ky = k / Math.max(0.35, Math.sin(cam.pitch));
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
    const lim = a * 0.42; // stay over sampled land while dragging
    cam.panX = Math.max(-lim, Math.min(lim, cam.panX - rx * dx * k + fx * dy * ky));
    cam.panZ = Math.max(-lim, Math.min(lim, cam.panZ - rz * dx * k + fz * dy * ky));
  };
  // PreviewScreen.settlePan: a little way off (or always, with force), sample the land again around where the view looks.
  const settle = force => {
    const a = area();
    if (!land || (!force && Math.hypot(cam.panX, cam.panZ) < a * 0.12)) return;
    const x = pvSnap(cx + cam.panX, a), z = pvSnap(cz + cam.panZ, a);
    cam.panX += cx - x; cam.panZ += cz - z; // what the snapping left over stays in the pan: the view does not jump
    cx = x; cz = z;
    restart(land);
  };
  const turn = (dYaw, dPitch) => { cam.yaw += dYaw; cam.pitch = Math.max(RELIEF.minPitch, Math.min(RELIEF.maxPitch, cam.pitch + dPitch)); };
  let drag = null;
  cv.oncontextmenu = e => e.preventDefault();
  cv.onpointerdown = e => {
    // Right or middle button, or Shift with the left, moves the view; the left button turns it.
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey) };
    if (e.button === 1) e.preventDefault();
    cv.setPointerCapture(e.pointerId);
  };
  cv.onpointermove = e => {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / G, dy = (e.clientY - drag.y) / G;
    if (drag.pan) pan(dx, dy);
    else turn(-dx * 0.012, dy * 0.008); // grab and turn: the land under the cursor follows it sideways
    drag.x = e.clientX; drag.y = e.clientY;
    picture.want(true);
  };
  cv.onpointerup = cv.onpointercancel = () => { const p = drag && drag.pan; drag = null; if (p) settle(false); };
  cv.onwheel = e => {
    e.preventDefault();
    cam.zoom = Math.max(RELIEF.minZoom, Math.min(RELIEF.maxZoom, cam.zoom * Math.pow(0.88, e.deltaY < 0 ? 1 : -1)));
    picture.want(true);
  };
  dlg.onkeydown = e => {
    if (document.activeElement === $('pvSeed')) return;
    const t = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.06], ArrowDown: [0, -0.06] }[e.key];
    if (t) { e.preventDefault(); turn(t[0], t[1]); picture.want(true); return; }
    // WASD moves the view (a tenth of the picture's width a press).
    const k = e.key.toLowerCase();
    if (!e.ctrlKey && !e.metaKey && !e.altKey && 'wasd'.includes(k) && k.length === 1) {
      e.preventDefault();
      const step = vp()[0] * 0.1, up = step * Math.max(0.35, Math.sin(cam.pitch));
      if (k === 'w') pan(0, up);
      if (k === 's') pan(0, -up);
      if (k === 'a') pan(step, 0);
      if (k === 'd') pan(-step, 0);
      picture.want(true); settle(false);
    }
  };
  const onR = () => { if (!open()) return removeEventListener('resize', onR); if (size()) picture.want(true); status(); header(); };
  addEventListener('resize', onR);
  const stop = () => { closed = true; gen++; picture.want(false); };
  dlg.addEventListener('close', stop, { once: true });
  size();
  restart(null);
}
// ---- custom biome editor: BiomeEditorScreen ------------------------------------------------------------------------
const PALETTE = [0x78A7FF, 0xFFB7C9, 0xB8A6FF, 0xFFD59E, 0x9EE6FF, 0xC4F0C2, 0xFFF3A6, 0xFF9E7A,
  0x5A7BD6, 0x7F5AA8, 0x3E8E7E, 0xC96B5A, 0xE8E1D0, 0x8E8E8E, 0x3A3550, 0x1E1E2E,
  0xA6D67A, 0x7DBE5A, 0x5BA04A, 0x3F7A3A, 0xC9D66B, 0xE3C25A, 0xD98C4E, 0xB3E0C9];
const COLOR_KEYS = [['sky', 'Sky'], ['fog', 'Fog'], ['water', 'Water'], ['grass', 'Grass'], ['leaves', 'Leaves']];
const BE_TABS = [['base', 'Base'], ['floor', 'Floor'], ['trees', 'Trees'], ['flowers', 'Flowers']];
// No limit on how many blocks, trees or flowers a biome mixes (BiomeEditorScreen, December 2026); the base is one biome.
const BE_MAX = { base: 1, floor: Infinity, trees: Infinity, flowers: Infinity };
// Trees and flower patches per chunk: the slider covers the usual range, a typed amount goes up to the game's limit.
const BE_SLIDER = { trees: 32, flowers: 16 }, BE_LIMIT = 256;

function openBiomeEditor(editId) {
  E.action('endStroke');
  let ed;
  if (editId) {
    const d = JSON.parse(E.biomeGet(editId));
    if (!d) return;
    ed = { id: d.id, name: d.name, base: d.base, colors: COLOR_KEYS.map(([k]) => d[k]), floor: d.floor, trees: d.trees, flowers: d.flowers,
      treeDensity: d.treeDensity, flowerDensity: d.flowerDensity, tab: 'trees' };
  } else {
    if (S.biomes.length >= 250) return toast('Too many different biomes on one canvas');
    const base = CATALOG.biomes.some(b => b[0] === S.biomeId) ? S.biomeId : 'minecraft:plains';
    ed = { id: '', name: 'My Biome', base, colors: [-1, -1, -1, -1, -1], floor: [], trees: [], flowers: [], treeDensity: 4, flowerDensity: 4, tab: 'base' };
  }
  ed.colorRow = 0; ed.q = { base: '', floor: '', trees: '', flowers: '' };
  // BiomeEditorScreen: the whole window. Header with Cancel and Save; left panel (name, base biome, five colours,
  // palette, Default/Lighter/Darker); right panel (tabs, search, list, note and density slider).
  const W = innerWidth / G, leftW = Math.max(150, Math.min(190, Math.floor((W - 12) * 2 / 5))), cell = Math.min(12, Math.floor((leftW - 12) / 8));
  dlg.innerHTML = `<div class="panel spanel shead behead"><canvas id="beLogo" width="16" height="16"></canvas><span class="st">${editId ? 'Edit custom biome' : 'New custom biome'}</span>
      <button id="beCancel">Cancel</button><button id="beSave" class="go" title="Saved with the painting; the game makes it a real biome of the world">Save</button></div>
    <div class="bescr" style="--lw:${leftW * G}px;--cell:${cell * G}px">
      <div class="panel beL"><span class="lbl" style="top:${5 * G}px">Name</span><input id="beName" maxlength="32" value="${esc(ed.name)}">
        <span class="lbl" style="top:${32 * G}px">Based on</span><button id="beBase" title="Climate, animals, ores, caves, grass and other plants come from this biome"></button>
        <span class="lbl" style="top:${60 * G}px">Colors</span><div id="beColors"></div>
        <div class="bePal" id="bePal" style="top:${132 * G}px">${PALETTE.map(c => `<button data-pal="${c}" title="#${c.toString(16).toUpperCase().padStart(6, '0')}" style="--c:${hex(c)}"></button>`).join('')}</div>
        <div class="beBtns" style="top:${(135 + 3 * cell) * G}px"><button id="beDef" title="Keep the base biome's color">Default</button><button id="beLight">Lighter</button><button id="beDark">Darker</button></div>
      </div>
      <div class="panel beR">
        <div class="beTabs" id="beTabs">${BE_TABS.map(([k, n]) => `<button data-betab="${k}">${n}</button>`).join('')}</div>
        <input id="beQ" placeholder="Search...">
        <div class="beList" id="beList"></div>
        <div class="beFoot" id="beFoot"><span class="soft" id="beNote"></span><div class="beAmt" id="beAmtRow" hidden><input id="beAmt" maxlength="6" inputmode="decimal" title="Type any amount, up to ${BE_LIMIT}"><span id="beUnit"></span></div><input type="range" id="beDen" min="0" max="64" step="1"></div>
      </div></div>`;
  dlg.className = 'screen';
  if (!dlg.open) { dlg.showModal(); document.activeElement?.blur(); }
  drawIcon($('beLogo'), ICONS.LOGO);
  const names = {
    base: CATALOG.biomes.map(([id, n]) => [id, n, biomeColor[id]]),
    floor: CATALOG.blocks.map(([id, n, c]) => [id, n, c]),
    trees: CATALOG.trees.map(([id, n]) => [id, n, E.biomeColor(id)]), // the game's tree swatch: BiomeColors.of(tree id)
    flowers: CATALOG.flowers.map(([id, n, c]) => [id, n, c]),
  };
  const picked = () => ed.tab === 'base' ? [ed.base] : ed[ed.tab];
  const draw = () => {
    $('beSave').disabled = !ed.name.trim();
    const be = names.base.find(b => b[0] === ed.base);
    $('beBase').innerHTML = `<i class="sw" style="background:${hex(be ? be[2] : 0x888888)}"></i>${esc(be ? be[1] : ed.base)}`;
    $('beBase').classList.toggle('on', ed.tab === 'base');
    $('beColors').innerHTML = COLOR_KEYS.map(([, n], i) => {
      const c = ed.colors[i];
      return `<button class="${i === ed.colorRow ? 'on' : ''}" data-crow="${i}" style="top:${(70 + i * 12) * G}px"><i class="sw${c < 0 ? ' unset' : ''}" style="background:${c < 0 ? '' : hex(c)}"></i><span>${n}</span>` +
        `<span class="tag">${c < 0 ? 'default' : '#' + c.toString(16).toUpperCase().padStart(6, '0')}</span></button>`;
    }).join('');
    for (const b of $('bePal').children) b.classList.toggle('on', +b.dataset.pal === ed.colors[ed.colorRow]);
    for (const b of $('beTabs').children) b.classList.toggle('on', b.dataset.betab === ed.tab);
    const q = ed.q[ed.tab].trim().toLowerCase(), sel = picked(), multi = BE_MAX[ed.tab] > 1;
    const match = e => !q || e[1].toLowerCase().includes(q) || e[0].includes(q);
    const all = names[ed.tab];
    // Picked entries first so they are easy to find and unpick.
    const items = [...all.filter(e => sel.includes(e[0]) && match(e)), ...all.filter(e => !sel.includes(e[0]) && match(e))];
    $('beList').innerHTML = items.length ? items.map(([id, n, c]) => { const ns = id.startsWith('minecraft:') || !id.includes(':') ? '' : id.slice(0, id.indexOf(':'));
      return `<button class="${sel.includes(id) ? 'on' : ''}" data-beid="${esc(id)}" title="${esc(id)}">` +
      (multi ? `<i class="sw chk${sel.includes(id) ? ' on' : ''}"></i>` : '') + `<i class="sw" style="background:${hex(c)}"></i><span class="nm">${esc(n)}</span>${ns ? `<span class="ns">${esc(ns)}</span>` : ''}</button>`; }).join('')
      : '<p class="soft">Nothing found</p>';
    const den = $('beDen'), note = $('beNote'), foot = $('beFoot');
    den.hidden = true; foot.className = 'beFoot ' + ed.tab; $('beAmtRow').hidden = true; note.hidden = false;
    if (ed.tab === 'base') note.textContent = '';
    else if (ed.tab === 'floor') note.textContent = ed.floor.length ? ed.floor.length + ' picked, mixed in patches' : 'None picked: the base biome\'s ground';
    else {
      const key = ed.tab === 'trees' ? 'treeDensity' : 'flowerDensity', max = BE_SLIDER[ed.tab];
      if (!ed[ed.tab].length) note.textContent = `None picked: the base biome's ${ed.tab}`;
      else { // BiomeEditorScreen.amountRow: a box to type in, its unit, a warning far past normal, then the slider
        const v = ed[key], unit = ed.tab === 'trees' ? 'trees per chunk' : 'flower patches per chunk', box = $('beAmt');
        note.hidden = true; $('beAmtRow').hidden = false;
        if (document.activeElement !== box) box.value = v === Math.floor(v) ? String(v) : v.toFixed(1);
        const u = $('beUnit');
        u.textContent = v >= BE_LIMIT ? unit + " (the game's most)" : v > max * 2 ? unit + ' (slow to generate)' : unit;
        u.classList.toggle('warn', v > max * 2);
        den.hidden = false; den.max = max * 2; den.value = Math.min(max * 2, Math.round(v * 2));
      }
    }
  };
  $('beName').oninput = e => { ed.name = e.target.value; $('beSave').disabled = !ed.name.trim(); };
  $('beQ').oninput = e => { ed.q[ed.tab] = e.target.value; draw(); };
  $('beAmt').oninput = e => { // numbers only, one decimal at most; past the game's limit the box shows the most it takes
    const b = e.target; let v = b.value.replace(/[^0-9.,]/g, '').replace(',', '.');
    const dot = v.indexOf('.');
    if (dot >= 0) { v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, ''); if (v.length > dot + 2) v = v.slice(0, dot + 2); }
    if (v !== b.value) b.value = v;
    if (!v || v === '.') return;
    let f = parseFloat(v); if (!isFinite(f)) return;
    if (f > BE_LIMIT) { f = BE_LIMIT; b.value = String(BE_LIMIT); }
    ed[ed.tab === 'trees' ? 'treeDensity' : 'flowerDensity'] = f; draw();
  };
  $('beAmt').onfocus = e => setTimeout(() => e.target.select(), 0); // a first click selects the number, so typing replaces it
  $('beAmt').onkeydown = e => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); e.target.blur(); draw(); } };
  $('beDen').oninput = e => { ed[ed.tab === 'trees' ? 'treeDensity' : 'flowerDensity'] = +e.target.value / 2; draw(); };
  const setTab = t => { ed.tab = t; $('beQ').value = ed.q[t]; $('beList').scrollTop = 0; draw(); };
  dlg.querySelector('.bescr').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (b.id === 'beBase') return setTab('base');
    if (d.betab) return setTab(d.betab);
    if (d.crow) { ed.colorRow = +d.crow; return draw(); }
    if (d.pal) { ed.colors[ed.colorRow] = +d.pal; return draw(); }
    if (b.id === 'beDef') { ed.colors[ed.colorRow] = -1; return draw(); }
    if (b.id === 'beLight' || b.id === 'beDark') {
      const c = ed.colors[ed.colorRow];
      if (c >= 0) ed.colors[ed.colorRow] = E.shade(c, b.id === 'beLight');
      return draw();
    }
    if (d.beid) {
      if (ed.tab === 'base') ed.base = d.beid;
      else {
        const list = ed[ed.tab], i = list.indexOf(d.beid);
        if (i >= 0) list.splice(i, 1); else if (list.length < BE_MAX[ed.tab]) list.push(d.beid);
        else toast(`Up to ${BE_MAX[ed.tab]} ${ed.tab} per biome`);
      }
      const top = $('beList').scrollTop; draw(); $('beList').scrollTop = top;
    }
  };
  $('beCancel').onclick = () => dlg.close();
  $('beSave').onclick = () => {
    const c = ed.colors;
    const id = E.biomeSave(ed.id, ed.name, ed.base, c[0], c[1], c[2], c[3], c[4], ed.floor.join('\n'), ed.trees.join('\n'), ed.flowers.join('\n'),
      ed.treeDensity, ed.flowerDensity);
    if (!id) return refresh();
    dlg.close();
    refresh(true);
  };
  draw();
}
// Text seeds as Minecraft reads them: String.hashCode.
function hashSeed(t) { let h = 0; for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0; return h; }

// ---- dialogs ------------------------------------------------------------------------------------------------------
const dlg = $('dlg');
/**
 * One of the game's screens: a panel of at most w x h GUI pixels in the middle of the window, its title at the top
 * left, its buttons in the footer with the way back ({@code back}: Back, Done or Cancel) just left of the main one.
 */
function dialog(title, body, foot, o = {}) {
  const back = o.back || 'Back';
  dlg.innerHTML = `<div class="dh"><h2>${title}</h2>${o.head || ''}</div><div class="db">${body}</div><div class="df">${foot || ''}<button data-close>${back}</button>${o.main || ''}</div>`;
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.onkeydown = null; dlg.onclick = null;
  dlg.style.setProperty('--dw', (o.w || 420) + '');
  dlg.style.setProperty('--dh', (o.h || 0) + '');
  dlg.className = o.h ? 'fixed' : '';
  // The game's screens open with nothing focused: a key that opened one must not type into its first box.
  if (!dlg.open) { dlg.showModal(); document.activeElement?.blur(); }
}

function newSeed() { return String(BigInt.asIntN(64, BigInt(Math.floor(Math.random() * 2 ** 32)) << 32n | BigInt(Math.floor(Math.random() * 2 ** 32)))); }
ui.seed = newSeed(); ui.kind = 2;

// The game's Templates screen: pick a template, tune its settings (each with a dice), shuffle the seed or randomize
// everything, watch the live preview (every template small, the chosen one big with rivers and villages), build it.
// Settings and template stay as left until the page closes, as they do until the game closes.
let TPL = null; // {kinds, settings, values, outside}
const TPL_BIG = 144, TPL_MINI = 40;
const OUTSIDE_NAMES = { '': null, VANILLA: 'Vanilla terrain', OCEAN: 'Ocean', VOID: 'Void', MIRROR: 'Mirror', REPEAT: 'Repeat' };
function tplInit() {
  if (TPL) return TPL;
  const settings = JSON.parse(E.templateSettings());
  TPL = { kinds: JSON.parse(E.templateKinds()), settings, values: settings.map(s => s.def), outside: '', climate: null, faces: settings.map(() => 1 + Math.floor(Math.random() * 6)) };
  return TPL;
}
/** The outside rule, with the template's climate after a '|' (WebMain.params). */
const tplOutside = () => TPL.outside + (TPL.climate ? '|' + clText(TPL.climate) : '');
const tplIsDefault = () => TPL.outside === '' && !TPL.climate && TPL.settings.every((s, i) => TPL.values[i] === s.def);
/** The game's die (TemplatesScreen.drawDice): 2-pixel pips on a 12-pixel button, drawn in its pixels. */
function diceSvg(face) {
  const c = 5, m = 5, l = 3, r = 7, t = 3, b = 7;
  const at = { 1: [[c, m]], 2: [[l, t], [r, b]], 3: [[l, t], [c, m], [r, b]], 4: [[l, t], [r, t], [l, b], [r, b]],
    5: [[l, t], [r, t], [c, m], [l, b], [r, b]], 6: [[l, t], [r, t], [l, m], [r, m], [l, b], [r, b]] }[face];
  return `<svg viewBox="1 1 10 10" aria-hidden="true" shape-rendering="crispEdges">${at.map(([x, y]) => `<rect x="${x}" y="${y}" width="2" height="2" fill="#3a2a22"/>`).join('')}</svg>`;
}
// Previews run in their own worker; the newest request wins, and they follow once the input has been still for 120 ms.
let tplWorker = null, tplBusy = false, tplPending = null, tplTimer = 0, tplClimate = null;
function tplRequest() {
  clearTimeout(tplTimer);
  const busy = $('tBusy'); if (busy) busy.hidden = false;
  tplTimer = setTimeout(() => {
    tplTimer = 0;
    tplPending = { op: 'tpreview', names: ui.namesText, kind: ui.kind, values: TPL.values.slice(), outside: tplOutside(), w: S.w, h: S.h, bpp: S.bpp,
      minY: S.minY, maxY: S.maxY, sea: S.sea, seed: ui.seed, big: TPL_BIG, mini: TPL_MINI };
    tplPump();
  }, 120);
}
function tplPump() {
  if (tplBusy || !tplPending) return;
  if (!tplWorker) {
    tplWorker = new Worker(WORKER_URL);
    tplWorker.onmessage = e => {
      tplBusy = false;
      if (!e.data.error && !tplPending) (e.data.tag === 'cpreview' ? tplClimate || (() => {}) : tplShow)(new Int32Array(e.data.result));
      else if (e.data.error) toast('Template preview failed: ' + e.data.error);
      tplPump();
    };
    tplWorker.onerror = () => { tplBusy = false; tplWorker.terminate(); tplWorker = null; };
  }
  tplBusy = true;
  const msg = tplPending; tplPending = null;
  tplWorker.postMessage(msg);
}
function tplShow(px) {
  if (!dlg.open || !$('tBig')) return;
  let at = 0;
  const put = c => {
    const w = px[at], h = px[at + 1];
    if (c) { c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset + (at + 2) * 4, w * h * 4), w, h), 0, 0); }
    at += 2 + w * h;
  };
  TPL.kinds.forEach((_, i) => put(dlg.querySelector(`[data-mini="${i}"]`)));
  put($('tBig'));
  if (!tplPending && !tplTimer) $('tBusy').hidden = true;
}
// The game's Templates screen (TemplatesScreen): 640 x 340 GUI pixels at most; templates and the big preview on the
// left, the settings on the right, share codes and Back / Build in the footer.
function openTemplates() {
  tplInit();
  const { kinds, settings } = TPL;
  const seedText = () => '#' + (BigInt(ui.seed) & 0xFFFFFFn).toString(16).toUpperCase();
  // This template's own settings first (the island group's count and mix), then the ones every template has.
  const owns = i => settings[i].only.includes(ui.kind);
  const shownSettings = () => settings.map((st, i) => i).filter(i => !settings[i].only.length || owns(i))
    .sort((a, b) => (owns(a) ? 0 : 1) - (owns(b) ? 0 : 1) || a - b);
  const settingRows = () => {
  let rows = '', section = '';
  shownSettings().forEach(i => {
    const st = settings[i];
    if (st.section !== section) { section = st.section; rows += `<h4>${esc(section)}</h4>`; }
    rows += `<div class="tsr" data-i="${i}" title="${esc(st.title + ': ' + st.tip + ' (right-click: back to the template\'s own)')}">
      <label for="ts${i}">${esc(st.title)}</label>
      <span class="tsl" style="--def:${st.def}"><input type="range" id="ts${i}" min="0" max="100" step="1" value="${TPL.values[i]}"></span>
      <span class="tsv" id="tv${i}"></span>
      <button class="dice" data-roll="${i}" title="Roll ${esc(st.title)}" aria-label="Roll ${esc(st.title)}">${diceSvg(TPL.faces[i])}</button></div>`;
  });
  return rows;
  };
  let rowsKind = ui.kind;
  dialog('Templates', `
    <div class="tleft">
      <div class="tkinds">${kinds.map((k, i) => `<button class="tk${i === ui.kind ? ' on' : ''}" data-kind="${i}" title="${esc(k.description)}"><canvas data-mini="${i}" width="8" height="8"></canvas><span class="t">${esc(k.title)}</span></button>`).join('')}</div>
      <div class="tbig" title="Preview of the template with these settings: rivers in blue, villages in yellow (coarse; Build makes it in full detail)"><canvas id="tBig" width="8" height="8"></canvas><span id="tBusy">...</span></div>
      <p class="soft" id="tDesc"></p>
    </div>
    <div class="tright">
      <div class="trh"><span class="lbl">Settings</span><button id="tReset" title="Reset settings: every setting back to the template's own">Reset</button></div>
      <div class="tset"><div class="tsrows">${settingRows()}</div><div class="tsr out"><label>Climate</label><button id="tClim"><span class="t"></span></button></div><div class="tsr out"><label>Outside</label><button id="tOut" title="What lies past the painted canvas (click for the next choice)"></button></div></div>
    </div>`,
    `<button id="sCopy" title="Copy this painting as a code to send to a friend"></button>
     <button id="sLoad" title="Load a painting code you copied (replaces this painting; Ctrl+Z brings it back)"></button><span class="grow"></span>`,
    { w: 640, h: 340, head: `<span class="grow"></span><span class="soft" id="tSeed"></span>
      <button id="tShuffle" title="Shuffle: new shapes for the same settings (another seed)">Shuffle</button>
      <button id="tRandom" title="Randomize all: new seed and every setting rolled (the template stays)"></button>`,
      main: `<button id="tBuild" class="go" title="Replace the painting with this template at the current canvas size (Ctrl+Z brings it back)"></button>` });
  dlg.classList.add('tplscreen');
  let rowW = 0, valW = 56;
  const layout = () => {
    // TemplatesScreen's sizes: the list 2/5 of the width (120..230), rows 12..16 high, the preview as big as fits.
    const w = Math.round(dlg.clientWidth / G), h = Math.round(dlg.clientHeight / G);
    // Narrower than any game window (a phone): one column that scrolls, list, preview, then the settings.
    const narrow = w < 300;
    dlg.classList.toggle('tnarrow', narrow);
    const lw = narrow ? w - 8 : Math.max(120, Math.min(230, Math.floor(w * 2 / 5))), top = 20, bottom = h - 33;
    // The templates: a scrolling list about half the height (at least 3 rows), the preview below (as in game).
    const kr = 16, content = kinds.length * kr, kh = Math.min(content, Math.max(kr * 3, Math.floor((bottom - top) * 45 / 100)));
    // The preview gives up height so the whole description shows under it (down to a 48 px preview).
    const descLines = wrapLines(kinds[ui.kind].description, lw).length;
    const py = top + kh + 3, ps = narrow ? Math.min(lw, 160) : Math.max(16, Math.min(lw, Math.max(Math.min(48, bottom - py - 20), bottom - py - 4 - descLines * 9)));
    dlg.style.setProperty('--kh', kh * G + 'px');
    const list = dlg.querySelector('.tkinds');
    list.classList.toggle('scrolls', content > kh);
    if (!list.dataset.shown) { // the picked template scrolled into view once, on open
      list.dataset.shown = '1';
      const at = ui.kind * kr * G;
      if (at < list.scrollTop) list.scrollTop = at;
      if (at + kr * G > list.scrollTop + kh * G) list.scrollTop = at + kr * G - kh * G;
    }
    for (const [k, v] of [['--lw', lw], ['--kr', kr], ['--ps', ps]]) dlg.style.setProperty(k, v * G + 'px');
    rowW = narrow ? w - 8 : w - 4 - (4 + lw + 8);
    cols();
    bind('tRandom', w < 360 ? 'Random' : 'Randomize all');
    bind('sCopy', w < 460 ? 'Copy code' : 'Copy share code'); bind('sLoad', w < 460 ? 'Paste code' : 'Load code');
    $('tSeed').hidden = w < 260;
  };
  addEventListener('resize', layout);
  dlg.addEventListener('close', () => { removeEventListener('resize', layout); dlg.classList.remove('tplscreen'); clearTimeout(tplTimer); tplTimer = 0; tplPending = null; }, { once: true });
  // As in game: names and values get the room they need, the slider takes the rest (at least 30 px).
  const isleIdx = settings.findIndex(st => st.name === 'ISLE_COUNT');
  const isleNum = () => E.templateShow(isleIdx, TPL.values[isleIdx], new Int32Array(TPL.values)).replace(/\D.*$/, '');
  /** TemplatesScreen.widestValue: the widest value text a setting can show anywhere on its slider. */
  const widest = new Map();
  const widestValue = i => {
    if (!widest.has(i)) {
      const n = settings[i].name;
      let most = n === 'VOLCANOES' || n === 'PEAKS' ? textW('88 of 88') : 0;
      if (!most) {
        if (n === 'VILLAGES') most = Math.max(textW('none here'), textW('up to 8888'));
        for (const t of E.templateShows(i).split('\n')) most = Math.max(most, textW(t));
      }
      widest.set(i, most);
    }
    return widest.get(i);
  };
  function cols() {
    if (!rowW) return;
    let longest = textW('Outside'), valNeed = 0;
    for (const i of shownSettings()) {
      longest = Math.max(longest, textW(settings[i].title));
      valNeed = Math.max(valNeed, i === isleIdx && rowW < 240 ? textW('88') : widestValue(i)); // sliders keep their width while dragged
    }
    valW = Math.max(24, Math.min(Math.max(56, Math.floor(rowW / 5)), valNeed + 2));
    dlg.style.setProperty('--nw', Math.max(30, Math.min(longest + 4, rowW - valW - 12 - 8 - 30)) * G + 'px');
    dlg.style.setProperty('--vw', valW * G + 'px');
  }
  layout();
  const outsideText = () => TPL.outside ? OUTSIDE_NAMES[TPL.outside] : `Template's own (${OUTSIDE_NAMES[kinds[ui.kind].outside]})`;
  const showValue = i => {
    const v = TPL.values[i], el = $('tv' + i);
    let t = E.templateShow(i, v, new Int32Array(TPL.values));
    if (i === isleIdx && textW(t) > valW) t = isleNum();
    el.textContent = t;
    el.classList.toggle('changed', v !== settings[i].def);
  };
  const sync = () => {
    cols();
    if (rowsKind !== ui.kind) { rowsKind = ui.kind; dlg.querySelector('.tsrows').innerHTML = settingRows(); dlg.querySelector('.tset').scrollTop = 0; layout(); }
    shownSettings().forEach(i => { $('ts' + i).value = TPL.values[i]; showValue(i); });
    $('tReset').disabled = tplIsDefault();
    $('tSeed').textContent = seedText();
    $('tDesc').textContent = kinds[ui.kind].description;
    $('tBuild').textContent = 'Build ' + kinds[ui.kind].title;
    $('tOut').textContent = outsideText(); $('tOut').classList.toggle('own', !TPL.outside);
    const cn = climateName(TPL.climate);
    $('tClim').firstChild.textContent = cn; $('tClim').classList.toggle('own', !TPL.climate);
    $('tClim').title = 'Climate: ' + cn + '. Click for a hot-to-cold gradient (straight, hot centre or cold centre) filled with fitting biomes';
    dlg.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', +b.dataset.kind === ui.kind));
  };
  const changed = () => { sync(); tplRequest(); };
  const setValue = (i, v) => { v = Math.max(0, Math.min(100, Math.round(v))); if (TPL.values[i] === v) return; TPL.values[i] = v; changed(); };
  const roll = i => { const st = settings[i]; TPL.values[i] = st.lo + Math.floor(Math.random() * (st.hi - st.lo + 1)); TPL.faces[i] = 1 + Math.floor(Math.random() * 6); dlg.querySelector(`[data-roll="${i}"]`).innerHTML = diceSvg(TPL.faces[i]); changed(); };
  dlg.querySelector('.tset').addEventListener('input', e => { const m = /^ts(\d+)$/.exec(e.target.id); if (m) setValue(+m[1], +e.target.value); });
  dlg.querySelector('.tset').addEventListener('contextmenu', e => {
    const row = e.target.closest('.tsr[data-i]');
    if (row && e.target.closest('.tsl')) { e.preventDefault(); setValue(+row.dataset.i, settings[+row.dataset.i].def); }
  });
  dlg.querySelector('.tset').addEventListener('click', e => { const d = e.target.closest('[data-roll]'); if (d) roll(+d.dataset.roll); });
  // Outside: a button that steps through the choices, as in game (the template's own first).
  $('tOut').onclick = () => { const ks = Object.keys(OUTSIDE_NAMES); TPL.outside = ks[(ks.indexOf(TPL.outside) + 1) % ks.length]; changed(); };
  dlg.querySelector('.tkinds').onclick = e => { const b = e.target.closest('[data-kind]'); if (b && +b.dataset.kind !== ui.kind) { ui.kind = +b.dataset.kind; changed(); } };
  $('tShuffle').onclick = () => { ui.seed = newSeed(); changed(); };
  $('tRandom').onclick = () => {
    ui.seed = newSeed();
    settings.forEach((st, i) => { TPL.values[i] = st.lo + Math.floor(Math.random() * (st.hi - st.lo + 1)); TPL.faces[i] = 1 + Math.floor(Math.random() * 6); });
    dlg.querySelectorAll('[data-roll]').forEach(d => { d.innerHTML = diceSvg(TPL.faces[+d.dataset.roll]); });
    changed();
  };
  $('tReset').onclick = () => { TPL.values = settings.map(s => s.def); TPL.outside = ''; TPL.climate = null; changed(); };
  // Climate: the gradient window over the template's latest preview, then back here.
  $('tClim').onclick = () => openClimate({ current: TPL.climate, kind: ui.kind, values: TPL.values.slice(), outside: TPL.outside, seed: ui.seed,
    onUse: cl => { TPL.climate = cl; } });
  const build = () => {
    dlg.close();
    const k = ui.kind, seed = ui.seed, values = TPL.values.slice(), outside = tplOutside();
    runJob('Building ' + kinds[k].title, { op: 'template', names: ui.namesText, kind: k, values, outside, w: S.w, h: S.h, bpp: S.bpp, minY: S.minY, maxY: S.maxY, sea: S.sea, seed },
      (res, sec) => { const m = E.applyTemplate(res, k, new Int32Array(values), outside, seed, sec); toast(m.replace(/^!/, '')); refresh(); });
  };
  $('tBuild').onclick = build;
  dlg.onkeydown = e => { if (e.key === 'Enter' && !/^(TEXTAREA|SELECT|BUTTON|INPUT)$/.test(e.target.tagName)) { e.preventDefault(); build(); } };
  sync();
  tplRequest();
  $('sCopy').onclick = () => copyCode();
  $('sLoad').onclick = async () => {
    // As in game the code comes from the clipboard; where the browser won't hand it over, the Share screen takes it pasted.
    let text = '';
    try { text = (await navigator.clipboard.readText()).trim(); } catch { /* not allowed here */ }
    if (!/^(LAND1|CWP1)-/.test(text)) return openShare('paste');
    const m = E.loadCode(text);
    if (m.startsWith('!')) return toast(m.slice(1));
    dlg.close(); toast(m); refresh();
  };
}

// ---- the game's Climate gradient window (ClimateScreen) ------------------------------------------------------------
// Hot to cold across the map: shape, angle or centre, coldest and hottest band, lean, wavy band edges, biome mix, rain,
// colder mountains. A live picture shows the biomes it would paint. In the painter it paints the Biomes layer (whole
// map, unpainted biomes or the selection) as one undo step; for a template it becomes the template's climate.
const CL_BANDS = ['Frozen', 'Cold', 'Mild', 'Warm', 'Hot'];
const CL_SHAPES = [['Straight', 'Line', 'Cold on one side, hot on the other, at any angle'], ['Hot centre', 'Hot', 'Hot in the middle, colder towards the edges'],
  ['Cold centre', 'Cold', 'Cold in the middle, hotter towards the edges']];
const CL_COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const CL_COMPASS_LONG = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** A gradient's text form for the painter: shape, angle, cx, cy, coldest, hottest, lean, wobble, wetness, wetBias, heightCools, seed. */
const clText = c => [c.shape, c.angle, c.cx, c.cy, c.coldest, c.hottest, c.lean, c.wobble, c.wetness, c.wetBias, c.heightCools ? 1 : 0, c.seed].join(',');
function clParse(t) {
  const f = t.split(',');
  return { shape: +f[0], angle: +f[1], cx: +f[2], cy: +f[3], coldest: +f[4], hottest: +f[5], lean: +f[6], wobble: +f[7], wetness: +f[8], wetBias: +f[9], heightCools: f[10] !== '0', seed: f[11] };
}
const clCopy = c => ({ ...c });
const clSame = (a, b) => a && b && clText(a) === clText(b);
/** What the painter remembers between openings (ClimateScreen.last / lastTarget). */
let clLast = null, clLastTarget = 0;
const clDeg = a => ((a % 360) + 360) % 360;
/** TemplatesScreen.climateName: the Climate row's text. */
function climateName(c) {
  if (!c) return "template's own";
  const range = CL_BANDS[c.coldest] + ' to ' + CL_BANDS[c.hottest].toLowerCase();
  if (c.shape === 1) return range + ', hot centre';
  if (c.shape === 2) return range + ', cold centre';
  const a = clDeg(c.angle), d = Math.round(a / 45) % 8;
  return Math.abs(a - d * 45) < 0.5 ? range + ', hot ' + CL_COMPASS_LONG[d] : range + ', hot at ' + Math.round(a) + '°';
}

/**
 * Opens the climate window. {@code tpl} null = the painter's; else {current, kind, values, outside, seed, onUse(c|null)}
 * for a template (the preview paints over the template's latest preview map, with its seed, Rain and Warmth on top).
 */
function openClimate(tpl) {
  if (!clLast) clLast = clParse(E.climateDefault());
  const c = clCopy(tpl ? tpl.current || clLast : clLast);
  let target = !tpl && clLastTarget === 2 && !S.areaCount ? 0 : tpl ? 0 : clLastTarget;
  const hasSel = () => S.areaCount > 0;
  const title = tpl ? 'Climate gradient for this template' : 'Climate gradient: hot to cold';
  const foot = tpl ? '' : `<div class="ctg">${['Whole map', 'Unpainted', 'Selection'].map((l, i) =>
    `<button data-tg="${i}" title="${['Paint every pixel of the map', 'Only where no biome is painted yet: your own biomes stay', 'Only inside the selection'][i]}"><span class="t">${l}</span></button>`).join('')}</div><span class="grow"></span>`;
  const main = tpl ? `<button id="cOwn" title="No gradient: the template's own climate">Template's own</button><button id="cUse" class="go" title="Build the template with this climate">Use</button>`
    : `<button id="cPaint" class="go" title="Paint these biomes into the Biomes layer (one undo step)">Paint biomes</button>`;
  // Over another screen (Templates): that one closes first, then this opens.
  if (dlg.open) { dlg.addEventListener('close', () => openClimate(tpl), { once: true }); dlg.close(); return; }
  dialog(`<span class="t">${title}</span>`, `<div class="cpv"><div class="cbox"><canvas id="cPic" width="8" height="8"></canvas><canvas id="cMark"></canvas></div></div>
    <div class="ccol" id="cCol"></div>`, foot, { w: 560, h: 330, back: 'Cancel', main });
  dlg.classList.add('climscreen');
  if (tpl) { // as in game: Cancel on the left, Template's own and Use on the right
    const df = dlg.querySelector('.df'), back = df.querySelector('[data-close]');
    df.prepend(back); back.insertAdjacentHTML('afterend', '<span class="grow"></span>');
  }
  let pw = 8, ph = 8, drawn = null, drawnTarget = -1, frame = 0;
  const side = () => [S.w, S.h, Math.max(S.w, S.h)];
  const layout = () => {
    // ClimateScreen: the column takes 132..230 on the right, the picture as big as fits on the left.
    const w = Math.round(dlg.clientWidth / G), h = Math.round(dlg.clientHeight / G), footer = 22;
    const colW = Math.max(132, Math.min(230, w - 16 - (h - footer - 20)));
    const colX = w - colW - 4, top = 18, bottom = h - footer - 2;
    const box = Math.min(colX - 10, bottom - top), [mw, mh, s] = side();
    pw = Math.max(8, Math.floor(box * mw / s)); ph = Math.max(8, Math.floor(box * mh / s));
    dlg.style.setProperty('--cw', colW * G + 'px');
    dlg.style.setProperty('--cpw', pw * G + 'px'); dlg.style.setProperty('--cph', ph * G + 'px');
    const m = $('cMark'); m.width = pw * G; m.height = ph * G;
    footLabels(w);
    marks();
  };
  // Footer buttons at the game's widths: Cancel and the main button 4 apart at the right (a template's Cancel on the left).
  function footLabels(w) {
    const px = (sel, v) => { const e = dlg.querySelector(sel); if (e) e.style.width = v * G + 'px'; };
    px('.df [data-close]', textW('Cancel') + 12);
    if (tpl) { px('#cOwn', textW("Template's own") + 12); px('#cUse', textW('Use') + 14); return; }
    px('#cPaint', textW('Paint biomes') + 14);
    const aw = textW('Paint biomes') + 14, cw = textW('Cancel') + 12, room = w - 12 - aw - cw - 4;
    const tw = Math.max(30, Math.floor((room - 4) / 3));
    const labels = tw * 3 + 4 > room ? ['All', 'Blank', 'Sel.'] : ['Whole map', 'Unpainted', 'Selection'];
    dlg.querySelectorAll('[data-tg]').forEach((b, i) => { b.style.width = tw * G + 'px'; b.firstChild.textContent = labels[i]; });
  }
  // The arrow (straight) or the centre mark over the picture.
  function marks() {
    const cv = $('cMark'); if (!cv) return;
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(G, 0, 0, G, 0, 0);
    const box = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    if (c.shape === 0) {
      const a = c.angle * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
      const cx = Math.floor(pw / 2), cy = Math.floor(ph / 2), len = Math.floor(Math.min(pw, ph) / 3);
      for (let k = -len; k <= len; k++) box(Math.round(cx + dx * k) - 1, Math.round(cy + dy * k) - 1, 3, 3, 'rgba(58,42,34,.8)');
      box(Math.round(cx + dx * len) - 3, Math.round(cy + dy * len) - 3, 7, 7, '#e0703a'); // hot end
      box(Math.round(cx - dx * len) - 3, Math.round(cy - dy * len) - 3, 7, 7, '#9cc8f0'); // cold end
    } else {
      const cx = Math.round(c.cx * pw), cy = Math.round(c.cy * ph);
      box(cx - 5, cy - 1, 11, 3, '#3a2a22'); box(cx - 1, cy - 5, 3, 11, '#3a2a22');
      box(cx - 2, cy - 2, 5, 5, c.shape === 1 ? '#e0703a' : '#9cc8f0');
    }
    cv.title = c.shape === 0 ? 'Click or drag on the map: the side you point at gets the heat' : 'Click or drag on the map to move the centre';
  }
  // The picture: page side over the painting; a template's in the preview worker over its latest preview map.
  function picture() {
    if (clSame(c, drawn) && target === drawnTarget) return;
    drawn = clCopy(c); drawnTarget = target;
    if (tpl) {
      tplPending = { op: 'cpreview', names: ui.namesText, cfg: clText(c), kind: tpl.kind, values: tpl.values, outside: tpl.outside, seed: tpl.seed,
        w: S.w, h: S.h, bpp: S.bpp, minY: S.minY, maxY: S.maxY, sea: S.sea };
      tplClimate = show;
      tplPump();
    } else if (!frame) frame = requestAnimationFrame(() => { frame = 0; drawn = null; if (dlg.open && $('cPic')) { drawn = clCopy(c); drawnTarget = target; show(E.climatePreview(clText(c), target)); } });
  }
  function show(px) {
    const cv = $('cPic'); if (!cv || !dlg.open) return;
    const w = px[0], h = px[1];
    cv.width = w; cv.height = h;
    cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset + 8, w * h * 4), w, h), 0, 0);
    cv.dataset.ready = clText(c) + '/' + target;
  }
  const snap = v => Math.abs(v) < 0.04 ? 0 : v;
  const row = (id, label, min, max, value, tip) => `<div class="cl" id="${id}L"></div><input type="range" id="${id}" min="${min}" max="${max}" step="1" value="${value}" title="${esc(tip)}">`;
  let colShape = -1;
  function column() {
    const col = $('cCol'), w = Math.round(col.clientWidth / G) - 5;
    if (colShape !== c.shape) {
      colShape = c.shape;
      const top = col.scrollTop;
      const sw = Math.floor((w - 4) / 3), full = CL_SHAPES.every(s => textW(s[0]) + 4 <= sw);
      const cw = Math.floor((w - 7) / 8);
      col.innerHTML = `<div class="lbl">Shape</div><div class="cg3">${CL_SHAPES.map((s, i) => `<button data-shape="${i}" title="${s[2]}"><span class="t">${full ? s[0] : s[1]}</span></button>`).join('')}</div>
        ${c.shape === 0 ? `<div class="cl" id="cHeat"></div><div class="cg8">${CL_COMPASS.map((d, i) => `<button data-dir="${i}" title="Hot in the ${CL_COMPASS_LONG[i]}, cold in the ${CL_COMPASS_LONG[(i + 4) % 8]}">${textW(d) + 2 <= cw ? d : d[0]}</button>`).join('')}</div>
          <input type="range" id="cAng" min="0" max="359" step="1" value="0" title="Any angle: drag, or point at the map">`
        : `<div class="cl">Centre: click the map</div><button id="cMid" class="c13" title="Put the centre in the middle of the map"><span class="t">Back to the middle</span></button>`}
        ${row('cCold', 'Coldest', 0, 4, c.coldest, 'The cold end: frozen (snow, ice spikes), cold (taiga), mild, warm (savanna) or hot (desert, jungle)')}
        ${row('cHot', 'Hottest', 0, 4, c.hottest, 'The hot end of the gradient')}
        ${row('cLean', 'Lean', 0, 1000, 500, 'More of the map cold or more of it hot; both ends stay')}
        ${row('cWob', 'Band edges', 0, 1000, 0, 'How far the bands reach into each other: straight lines, or tongues and islands of the next band')}
        ${row('cMix', 'Biome mix', 0, 1000, 0, 'How much dry and wet biomes mix inside a band (desert with jungle, plains with forest)')}
        ${row('cRain', 'Rain', 0, 1000, 500, 'Drier (plains, desert, savanna) or wetter (forest, jungle, swamp)')}
        <button id="cHC" class="c14" title="High ground gets colder: snowy slopes and peaks on cold mountains, bare rock on warm ones"><span class="t"></span></button>
        ${tpl ? '' : `<button id="cNew" class="c14" title="Shuffle where the dry and wet patches and the band edges fall"><span class="t">New patches</span></button>`}
        <button id="cReset" class="c14" title="Back to the starting settings"><span class="t">Reset</span></button>`;
      col.scrollTop = top;
    }
    const a = clDeg(c.angle), dir = Math.round(a / 45) % 8, exact = Math.abs(a - dir * 45) < 0.5;
    dlg.querySelectorAll('[data-shape]').forEach(b => b.classList.toggle('on', +b.dataset.shape === c.shape));
    dlg.querySelectorAll('[data-dir]').forEach(b => b.classList.toggle('on', exact && +b.dataset.dir === dir));
    bind('cHeat', 'Heat from the ' + (exact ? CL_COMPASS_LONG[dir] : Math.round(c.angle) + '°'));
    setVal('cAng', Math.round(a));
    const mid = Math.abs(c.cx - 0.5) < 1e-3 && Math.abs(c.cy - 0.5) < 1e-3, mb = $('cMid');
    if (mb) { mb.classList.toggle('on', mid); mb.disabled = mid; }
    bind('cColdL', 'Coldest: ' + CL_BANDS[c.coldest]); setVal('cCold', c.coldest);
    bind('cHotL', 'Hottest: ' + CL_BANDS[c.hottest]); setVal('cHot', c.hottest);
    bind('cLeanL', 'Lean: ' + (Math.abs(c.lean) < 0.03 ? 'even' : c.lean < 0 ? 'colder ' + Math.round(-c.lean * 100) + '%' : 'hotter ' + Math.round(c.lean * 100) + '%'));
    setVal('cLean', Math.round((c.lean + 1) / 2 * 1000));
    bind('cWobL', 'Band edges: ' + (c.wobble < 0.05 ? 'straight' : Math.round(c.wobble * 100) + '% wavy')); setVal('cWob', Math.round(c.wobble * 1000));
    bind('cMixL', 'Biome mix: ' + Math.round(c.wetness * 100) + '%'); setVal('cMix', Math.round(c.wetness * 1000));
    bind('cRainL', 'Rain: ' + (Math.abs(c.wetBias) < 0.03 ? 'normal' : c.wetBias < 0 ? 'drier' : 'wetter')); setVal('cRain', Math.round((c.wetBias + 1) / 2 * 1000));
    const hc = $('cHC'); hc.classList.toggle('on', c.heightCools); hc.firstChild.textContent = 'Mountains colder: ' + (c.heightCools ? 'on' : 'off');
    dlg.querySelectorAll('[data-tg]').forEach(b => { const i = +b.dataset.tg; b.classList.toggle('on', target === i); b.disabled = i === 2 && !hasSel(); if (i === 2) b.title = hasSel() ? 'Only inside the selection' : 'Nothing selected (Select tool, S)'; });
    syncRanges();
  }
  const changed = () => { column(); marks(); picture(); };
  $('cCol').addEventListener('input', e => {
    const t = e.target, f = +t.value / 1000;
    if (t.id === 'cAng') c.angle = +t.value;
    else if (t.id === 'cCold') { c.coldest = +t.value; if (c.coldest > c.hottest) c.hottest = c.coldest; }
    else if (t.id === 'cHot') { c.hottest = +t.value; if (c.hottest < c.coldest) c.coldest = c.hottest; }
    else if (t.id === 'cLean') c.lean = snap(f * 2 - 1);
    else if (t.id === 'cWob') c.wobble = f;
    else if (t.id === 'cMix') c.wetness = f;
    else if (t.id === 'cRain') c.wetBias = snap(f * 2 - 1);
    else return;
    changed();
  });
  $('cCol').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.shape) c.shape = +b.dataset.shape;
    else if (b.dataset.dir) c.angle = +b.dataset.dir * 45;
    else if (b.id === 'cMid') { c.cx = 0.5; c.cy = 0.5; }
    else if (b.id === 'cHC') c.heightCools = !c.heightCools;
    else if (b.id === 'cNew') c.seed = E.climateNextSeed(c.seed);
    else if (b.id === 'cReset') { const fresh = clParse(E.climateDefault()); fresh.seed = c.seed; Object.assign(c, fresh); }
    else return;
    changed();
  });
  dlg.querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { if (!b.disabled) { target = +b.dataset.tg; changed(); } });
  // Aim on the picture: the heat side for a straight gradient, the centre for a circle.
  const mark = $('cMark');
  const aim = e => {
    const r = mark.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), v = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    if (c.shape === 0) {
      const dx = (u - 0.5) * pw, dy = (v - 0.5) * ph;
      if (Math.hypot(dx, dy) < 3) return;
      c.angle = Math.round(clDeg(Math.atan2(dx, -dy) * 180 / Math.PI));
    } else { c.cx = u; c.cy = v; }
    changed();
  };
  mark.onpointerdown = e => { if (e.button !== 0) return; mark.setPointerCapture(e.pointerId); aim(e); };
  mark.onpointermove = e => { if (mark.hasPointerCapture(e.pointerId)) aim(e); };
  const paint = () => {
    if (tpl) return;
    clLast = clCopy(c); clLastTarget = target;
    const m = E.climatePaint(clText(c), target);
    dlg.close();
    if (m) toast(m);
    refresh(true);
  };
  const use = () => { clLast = clCopy(c); tpl.onUse(clCopy(c)); dlg.close(); };
  if (tpl) { $('cUse').onclick = use; $('cOwn').onclick = () => { tpl.onUse(null); dlg.close(); }; } else $('cPaint').onclick = paint;
  dlg.onkeydown = e => { if (e.key === 'Enter' && !/^(BUTTON|INPUT)$/.test(e.target.tagName)) { e.preventDefault(); tpl ? use() : paint(); } };
  addEventListener('resize', layout);
  dlg.addEventListener('close', () => {
    removeEventListener('resize', layout); dlg.classList.remove('climscreen');
    if (frame) cancelAnimationFrame(frame);
    if (tpl) { tplClimate = null; tplPending = null; setTimeout(openTemplates); } // back to the Templates screen
  }, { once: true });
  layout();
  changed();
}

/** Clear all (header): a second click within 3 seconds clears everything as one undo step and opens Templates. */
function clearAll(b, label) {
  if (Date.now() < (b.armedUntil || 0)) { b.armedUntil = 0; b.textContent = label; b.classList.remove('armed'); call(() => E.action('clearAll')); return; }
  b.armedUntil = Date.now() + 3000; b.textContent = 'Sure?'; b.classList.add('armed');
  setTimeout(() => { if (Date.now() >= b.armedUntil) { b.textContent = label; b.classList.remove('armed'); } }, 3100);
}

/** Copies the painting's share code; returns a line saying how it went. */
async function copyCode() {
  const code = E.shareCode();
  const size = code.length < 10000 ? code.length + ' characters' : Math.round(code.length / 1024) + ' KB';
  try {
    await navigator.clipboard.writeText(code);
    toast(code.length > 2000 ? `Code copied (${size}): too long for a chat message, send it as a text file or a .landpaint` : `Code copied (${size})`);
    return code;
  } catch { openShare('copy', code); return code; }
}

// Sharing in the browser: the code as text (when the browser won't use the clipboard) and the .landpaint painting file.
function openShare(mode, code) {
  dialog('Share', `
    <div class="lbl">Share code</div>
    <p class="soft">A code holds the whole painting. Load it in the painter in game (Templates, Load code) or here.</p>
    <textarea id="sText" placeholder="Paste a LAND1- or CWP1- code here (Ctrl+V)"></textarea>
    <div class="grid2"><button id="sCopy">Copy share code</button><button id="sLoad">Load pasted code</button></div>
    <div class="soft" id="sMsg"></div>
    <div class="lbl">Painting file (.landpaint)</div>
    <p class="soft">The same file the mod keeps in each world's landsmith folder. Better than a code for big paintings. In game, drop it on the painter's window to open it.</p>
    <div class="grid2"><button id="sSave">Save .landpaint</button><button id="sOpen">Open file...</button></div>`, '', { w: 320 });
  const msg = t => { $('sMsg').textContent = t; };
  if (code) { $('sText').value = code; setTimeout(() => $('sText').select(), 0); msg('The browser blocked copying: the code is selected above, press Ctrl+C.'); }
  if (mode === 'paste') { setTimeout(() => $('sText').focus(), 0); msg('Paste the code above (Ctrl+V), then Load pasted code.'); }
  $('sCopy').onclick = async () => {
    const c = E.shareCode(); $('sText').value = c;
    try { await navigator.clipboard.writeText(c); msg('Copied (' + (c.length < 10000 ? c.length + ' characters' : Math.round(c.length / 1024) + ' KB') + ')'); }
    catch { $('sText').select(); msg('The browser blocked copying: the code is selected above, press Ctrl+C.'); }
  };
  $('sLoad').onclick = () => { const m = E.loadCode($('sText').value.trim()); if (m.startsWith('!')) return msg(m.slice(1)); dlg.close(); toast(m); refresh(); };
  $('sSave').onclick = () => saveCwpm();
  $('sOpen').onclick = () => $('fileIn').click();
}

async function saveCwpm() {
  const bytes = E.exportCwpm(), name = 'painting.landpaint';
  try {
    const dl = window.claude && await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 1500))]);
    if (dl) { await dl.save({ filename: name, data: new Blob([bytes], { type: 'application/octet-stream' }) }); return toast('Saved ' + name); }
  } catch (e) { return toast('Saving was cancelled'); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Saved ' + name);
}

async function openFile(f) {
  const buf = new Uint8Array(await f.arrayBuffer());
  let m;
  if (buf[0] === 0x43 && buf[1] === 0x57 && buf[2] === 0x50 && buf[3] === 0x43) return addStampFile(buf); // "CWPC": a stamp
  if (buf[0] === 0x1f && buf[1] === 0x8b) m = E.importCwpm(new Int8Array(buf.buffer), f.name);
  else if (/^\s*(LAND1|CWP1)-/.test(new TextDecoder().decode(buf.subarray(0, 64)))) m = E.loadCode(new TextDecoder().decode(buf));
  else if (buf[0] === 0x89 && buf[1] === 0x50) return openImages(f, buf);
  else m = '!That is not a painting: open a .landpaint or .cwpm file, or a text file with a share code';
  if (dlg.open && !m.startsWith('!')) dlg.close();
  toast(m.replace(/^!/, '')); refresh();
}

// CanvasSizeScreen: 300 x 226. Presets in 2 rows of 3, Width and Height steppers over the size steps, Square,
// detail buttons (too fine for the size = off), the size in blocks and km, then Cancel and Apply.
function openCanvasSize() {
  let w = S.w * S.bpp, h = S.h * S.bpp, d = S.bpp;
  const minDetail = b => DETAILS.find(x => b / x <= MAX_SIDE_PX) || 32;
  const MIN_PX = 16;
  const fit = () => {
    d = Math.max(d, minDetail(w), minDetail(h));
    while (d > 1 && Math.min(w, h) / d < MIN_PX && Math.max(w, h) / (d / 2) <= MAX_SIDE_PX) d /= 2;
  };
  const step = (b, dir) => {
    let i = 0; while (i < SIZES.length - 1 && SIZES[i] < b) i++;
    return dir > 0 ? SIZES[SIZES[i] > b ? i : Math.min(SIZES.length - 1, i + 1)] : SIZES[Math.max(0, SIZES[i] >= b ? i - 1 : i)];
  };
  const km = b => (b / 1000).toFixed(1);
  const abs = (x, y, wd, ht) => `style="left:${x * G}px;top:${y * G}px;width:${wd * G}px${ht ? `;height:${ht * G}px` : ''}"`;
  const btn = (id, x, y, wd, ht, label, sel, on, tip, cls = '') => `<button ${id} class="${sel ? 'on ' : ''}${cls}" ${abs(x, y, wd, ht)}${on ? '' : ' disabled'} title="${esc(tip)}">${esc(label)}</button>`;
  const txt = (x, y, t, cls = '') => `<span class="${cls}" style="left:${x * G}px;top:${y * G}px">${esc(t)}</span>`;
  const draw = () => {
    const pw = Math.round(dlg.getBoundingClientRect().width / G) || 300, rowW = pw - 8;
    let cy = 0, o = '';
    const pre = Math.floor((rowW - 2 * 2) / 3);
    o += txt(6, cy, 'Presets', 'lbl'); cy += 10;
    PRESETS.forEach(([n, a, b2, dd], i) => {
      o += btn(`data-p="${a},${b2},${dd}"`, 4 + (i % 3) * (pre + 2), cy + Math.floor(i / 3) * 16, pre, 14, n, a === w && b2 === h && dd === d, true,
        `${sizeText(a)} × ${sizeText(b2)} blocks, 1 px = ${dd} blocks`);
    });
    cy += 34;
    const stepper = (label, v, k) => {
      o += txt(6, cy, label, 'lbl');
      const by = cy + 10, t = sizeText(v) + ' blocks';
      o += btn(`data-s="${k},-1"`, 4, by, 18, 14, '-', false, v > SIZES[0], 'Smaller');
      o += txt(30, by + 3, t);
      o += btn(`data-s="${k},1"`, 26 + Math.max(textW(t) + 10, 70), by, 18, 14, '+', false, v < SIZES[SIZES.length - 1], 'Bigger');
      cy = by + 20;
    };
    stepper('Width (east-west)', w, 'w'); stepper('Height (north-south)', h, 'h');
    const sq = w === h;
    o += btn('id="cSq"', pw - 64, cy - 30, 56, 12, sq ? 'Square' : 'Make square', sq, !sq, 'Set the height to the width');
    o += txt(6, cy, 'Detail: blocks per painted pixel', 'lbl'); cy += 10;
    const need = Math.max(minDetail(w), minDetail(h)), dw = Math.floor((rowW - 2 * (DETAILS.length - 1)) / DETAILS.length);
    DETAILS.forEach((x, i) => {
      const ok = x >= need && Math.min(w, h) / x >= MIN_PX;
      o += btn(`data-d="${x}"`, 4 + i * (dw + 2), cy, dw, 14, String(x), x === d, ok,
        ok ? (x === 1 ? 'Finest: every block can be painted' : `One painted pixel covers ${x} × ${x} blocks`) : `Too fine for this size: at most ${sizeText(MAX_SIDE_PX * x)} blocks a side at ${x}`);
    });
    cy += 18;
    fit();
    const px = Math.max(1, Math.floor(w / d)), py = Math.max(1, Math.floor(h / d));
    o += txt(6, cy, `${sizeText(w)} × ${sizeText(h)} blocks  (${km(w)} × ${km(h)} km)`, 'fit'); cy += 10;
    o += txt(6, cy, `${px} × ${py} painted pixels. What is painted stays put.`, 'soft fit');
    $('csz').innerHTML = o;
    $('cApply').disabled = px === S.w && py === S.h && d === S.bpp;
  };
  dialog('Canvas size', `<div class="csz" id="csz"></div>`, '', { w: 300, h: 226, back: 'Cancel', main: '<button id="cApply" class="go" title="Resize the canvas">Apply</button>' });
  $('csz').onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.p) [w, h, d] = b.dataset.p.split(',').map(Number);
    else if (b.dataset.s) { const [k, dir] = b.dataset.s.split(','); if (k === 'w') w = step(w, +dir); else h = step(h, +dir); }
    else if (b.dataset.d) d = +b.dataset.d;
    else if (b.id === 'cSq') h = w;
    draw();
  };
  const apply = () => { fit(); const px = Math.max(1, Math.floor(w / d)), py = Math.max(1, Math.floor(h / d)); if (px === S.w && py === S.h && d === S.bpp) return; dlg.close(); call(() => E.resize(px, py, d)); };
  $('cApply').onclick = apply;
  dlg.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } };
  const onR = () => { if (!$('csz')) return removeEventListener('resize', onR); draw(); };
  addEventListener('resize', onR);
  draw();
}

// ---- autosave: the painting stays in this browser between visits ---------------------------------------------------
let saveTimer;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 1500); }
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('cozy-world-painter', 3);
    r.onupgradeneeded = () => { for (const n of ['kv', 'stamps', 'masks', 'saves', 'buildings']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function autosave() {
  if (painting) return scheduleSave();
  try {
    const bytes = E.exportCwpm(), db = await idb();
    db.transaction('kv', 'readwrite').objectStore('kv').put(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 'painting');
  } catch (e) { /* private mode or storage off: painting just isn't kept */ }
}
async function restoreAutosave() {
  try {
    const db = await idb();
    const buf = await new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get('painting'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    if (buf) E.restore(new Int8Array(buf));
    const q = await new Promise(res => { const r = db.transaction('kv').objectStore('kv').get('previewQuality'); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); });
    if (q >= 0 && q < PV_QUALITY.length) ui.previewQuality = q;
    const nm = await new Promise(res => { const r = db.transaction('kv').objectStore('kv').get('names'); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); });
    if (typeof nm === 'string') { E.namesLoad(nm); ui.namesText = nm; }
  } catch (e) { /* nothing kept */ }
}

// ---- tool panels: brush, stamp, my stamps, limits (the game's brushPanel, stampPanel, clipPanel, limitPanel) ---------
const PAINT_SHAPES = [0, 1, 2, 8, 9], LAND_SHAPES = [0, 1, 2, 8, 9, 3, 4, 5, 6, 7]; // BrushTip.Shape ordinals, in the game's order
const PROFILE_SHAPES = [3, 4, 5, 6, 7];
const SHAPE_TIPS = ['Circle', 'Square', 'Ring: a band with an open middle', 'Noise: patchy blobs, one pattern across the canvas',
  'Own image: grayscale PNG brushes you add (white paints)', 'Dome: round top', 'Cone: straight sides to a point',
  'Plateau: flat top, soft sides', 'Mountain: a peak with ridges (new every click)', 'Pyramid: square, straight sides'];
const STAMP_KINDS = ['Volcano', 'Crater', 'Mesa', 'Canyon', 'Fjord'];
const STAMP_TIPS = ['Volcano, shaped like Mount Fuji: concave slopes, a summit crater, gullies down the sides',
  'Crater, shaped like Meteor Crater in Arizona: a deep bowl, a raised rim, an apron of debris',
  'Mesa, shaped like Monument Valley: flat top, sheer cliffs with ledges, scree at the foot. Squash it for a butte',
  'Canyon, shaped like the Grand Canyon: a winding cut with cliffs and benches and side canyons',
  'Fjord, shaped like Geirangerfjord: a sea-filled valley between high cliffs. Put its mouth on the sea'];
const STAMP_BIOME = [['Stony peaks'], null, ['Badlands'], ['Badlands'], null];
const SYM_LABELS = ['Symmetry: off', 'Mirror L | R', 'Mirror T | B', 'Mirror 4 ways', 'Radial'];
const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const DEG = '\u00B0';

const stretchLabel = st => st === 1 ? '1:1' : st > 1 ? st.toFixed(1) + ':1' : '1:' + (1 / st).toFixed(1);
const stretchPos = st => Math.round((Math.log(st) / Math.log(4) + 1) / 2 * 1000);
const stretchAt = f => Math.max(0.25, Math.min(4, Math.round(Math.pow(4, f * 2 - 1) * 10) / 10));
const brushPos = () => Math.round(Math.sqrt(Math.min(S.brush, S.maxBrush) / S.maxBrush) * 1000);
/** A named slider row (the game's setting()): label above, range below. */
function setting(id, min, max, step, tip, key) {
  return `<div class="set"><div id="${id}V"></div><input type="range" id="${id}" data-in="${key || id}" min="${min}" max="${max}" step="${step}"${tip ? ` title="${esc(tip)}"` : ''}></div>`;
}

/** The Brush fold (PainterScreen.brushSettings): shapes five to a row, edge, turn, stretch, pencil or spray, symmetry. */
function brushFold() {
  const land = S.shapesLand, shapes = land ? LAND_SHAPES : PAINT_SHAPES, t = S.tip;
  let h = `<div class="shapes">${shapes.map(o => `<button class="shape" data-js="shape" data-shape="${o}" title="${esc(SHAPE_TIPS[LAND_SHAPES.indexOf(o)])}"><canvas data-icon="${o}" data-profile="${land && PROFILE_SHAPES.includes(o) ? 1 : 0}" width="12" height="12"></canvas></button>`).join('')}</div>`;
  if (t.shape === 9) h += `<div class="maskrow"><button id="maskNext" data-js="maskNext" title="Next brush image (${ui.masks.length} added)"></button><button data-js="maskAdd" title="Add grayscale PNG files as brushes (white paints, black does not); they stay in this browser">Add PNG</button></div>`;
  if (!(land && PROFILE_SHAPES.includes(t.shape)) && t.shape !== 9)
    h += setting('tHard', 0, 100, 5, land ? 'Edge hardness: soft fades over the whole brush, hard lifts it all evenly' : 'Edge hardness: soft edges paint a ragged, natural border', 'tipHardness');
  h += setting('tRot', 0, 355, 5, 'Rotation (Ctrl+wheel over the canvas)', 'tipRotation');
  h += setting('tStr', 0, 1000, 1, 'Stretch: squash the brush into an ellipse (same area); turn it to lay it any way', 'tipStretch');
  if (!land) {
    h += `<div class="grid2 pencil"><button data-set="tipSpray" data-v="false" id="tPencil" title="Pencil: covers the brush's shape at once">Pencil</button><button data-set="tipSpray" data-v="true" id="tSpray" title="Spray: paint builds up while you hold or drag the brush">Spray</button></div>`;
    if (t.spray) h += setting('tFlow', 5, 100, 1, 'Flow: how much each spray dab covers', 'tipFlow');
  }
  h += symmetryRows();
  return h + `<button data-set="tipReset" data-v="1" title="${land ? 'Back to the soft round brush' : 'Back to the hard round pencil'}">Reset brush</button>`;
}

function symmetryRows() {
  const m = S.sym.mode;
  let h = `<div class="symrow"><button id="symB" data-act="symmetry" title="Symmetry (Y): every dab, fill and stamp also lands at its mirror images or around the centre"></button>`;
  if (m) h += `<button id="symC" data-js="symCentre" title="Set the centre: click this, then the canvas (Shift-click: back to the canvas middle)"></button>`;
  h += '</div>';
  if (m === 4) h += setting('symN', 2, 12, 1, 'Copies around the centre: 2 to 12', 'symCopies');
  return h;
}

function stampPanel() {
  const st = S.stamp;
  let h = `<div class="grid2">${sbtn('data-set="stampMine" data-v="false" id="smL"', 'Landforms', 'Volcano, crater, mesa, canyon, fjord')}
    ${sbtn('data-set="stampMine" data-v="true" id="smM"', 'My stamps', 'Your own pieces: the copied piece and the stamps you saved')}</div>`;
  if (st.mine) return h + clipPanel();
  h += `<div class="kinds">${STAMP_KINDS.map((k, i) => `<button class="row" data-set="stampKind" data-v="${i}" data-kind="${i}" title="${esc(STAMP_TIPS[i])}">${k}</button>`).join('')}</div>`;
  h += setting('stSize', 0, 1000, 1, "Size: the stamp's radius in canvas pixels (Shift+wheel)", 'stSize');
  h += setting('stH', 5, 300, 5, '', 'stampHeight');
  h += setting('stT', 0, 355, 5, 'Rotation (Ctrl+wheel over the canvas)', 'stampTurn');
  h += setting('stS', 0, 1000, 1, 'Stretch: make it long and narrow (or short and wide)', 'stampStretch');
  const b = STAMP_BIOME[st.kind];
  if (b) h += `<button id="stB" data-js="stampBiome" title="Also paint the biome of the real landform (${b[0]}), or keep the painted biome"></button>`;
  h += `<button data-act="newShape" title="Roll another variation (every click on the canvas also gets a new one)">New shape</button>`;
  if (st.kind === 4) h += `<div class="soft" id="stMouth"></div>`;
  return h + `<div class="pvbox"><canvas id="stampPv" width="62" height="62"></canvas></div>`;
}

function clipPanel() {
  const st = S.stamp, n = ui.stamps.length + (st.board ? 1 : 0);
  if (!n) return `<p class="soft">No stamps yet. Select an area with the Select tool, then Copy (Ctrl+C) to paste it elsewhere, or Save as stamp to keep it. Stamps stay in this browser; Download gives a .landstamp file that loads in the game and in friends' browsers (Add stamps).</p>
    <button data-js="stampAdd" title="Load .landstamp (or older .cwpc) files from the game's stamps folder or from friends">Add stamps</button>`;
  let h = `<div class="list clips" id="clipList">`;
  if (st.board) h += `<button class="row" data-js="clipPick" data-cid="0" title="The piece you copied last (Ctrl+V)">Copied piece<span class="tag">${st.boardW}×${st.boardH}</span></button>`;
  for (const e of ui.stamps) h += `<button class="row" data-js="clipPick" data-cid="${e.id}" title="A saved stamp: click it, then click the canvas">${esc(e.name)}<span class="tag">${e.w}×${e.h}</span></button>`;
  h += `</div><div class="grid2"><button data-js="stampAdd" title="Load .landstamp (or older .cwpc) files from the game's stamps folder or from friends">Add stamps</button>
    <button data-js="stampDownload" id="stDl" title="Download the picked stamp as a .landstamp file (drop it on the painter in game to add it there)">Download</button></div>`;
  if (!st.hasClip) return h + `<p class="soft">Pick a piece, then click the canvas to put it down.</p>`;
  if (st.entry) h += `<input class="search" id="stampName" maxlength="32" placeholder="Stamp name">`;
  h += `<div class="grid3"><button id="cTurn" data-js="clipTurn" title="Turn a quarter clockwise (Ctrl+wheel over the canvas)"></button>
    <button id="cMir" data-js="clipMirror" title="Flip left and right">Mirror</button>
    <button id="cExact" data-js="clipExact" title="Heights: Exact puts them back as copied; On ground sets the piece's lowest point on the ground where it lands"></button></div>`;
  h += setting('cScale', 0, 1000, 1, 'Size: 25% to 400% (heights stay as they are)', 'clipScale');
  h += setting('cFeather', 0, 16, 1, "Edge blend: heights ease into the ground over this many pixels at the piece's edge (0: a sharp edge)", 'clipFeather');
  h += st.entry ? `<div class="grid2"><button data-js="stampRename" title="Type a new name in the box above">Rename</button><button id="stDel" data-js="stampDelete" title="Delete this saved stamp (click twice)">Delete</button></div>`
    : `<button data-js="saveStamp" title="Keep this piece in your stamps">Save as stamp</button>`;
  return h + `<div class="pvbox"><canvas id="clipPv" width="62" height="62"></canvas></div>`;
}

/** The Limits fold (PainterScreen.limitSettings). */
function limitFold() {
  const l = S.limit;
  let h = `<button class="switch" id="lH" data-set="limitHeightOn" title="Only paint between two heights (painted height; unpainted counts as sea level)"><span>Height</span><b></b></button>`;
  if (l.heightOn) h += setting('lMin', S.minY, S.maxY, 1, 'Lowest height painted', 'limitMin') + setting('lMax', S.minY, S.maxY, 1, 'Highest height painted', 'limitMax');
  h += `<button class="switch" id="lS" data-set="limitSlopeOn" title="Only paint on ground flatter than a slope (cliffs stay bare)"><span>Slope</span><b></b></button>`;
  if (l.slopeOn) h += setting('lSl', 1, 89, 1, 'Steepest slope painted', 'limitSlope');
  return h + `<button id="lB" data-act="limitBiome" title="Only paint over one painted biome (click for the next)"></button>
    <button id="lF" data-act="limitFloor" title="Only paint over one painted floor block (click for the next)"></button>
    <button id="lA" data-js="limitArea" title="With an area selected, paint inside it or everywhere but it"></button>
    ${setting('lFe', 0, 32, 1, 'Feather: fade the height and slope limits over this many blocks or degrees', 'limitFeather')}
    <button id="lC" data-act="limitClear" title="Paint everywhere again">Clear limits</button>`;
}

/** Select tool rows: how to pick (wand, box, oval), and select all / invert / clear (the game's selectModeRows). */
function selectModeRows() {
  return `<div class="grid3">${[['Wand', 'Click an area: every connected pixel of the same value on the layer you see'], ['Box', 'Drag a rectangle; Shift adds, Ctrl removes'],
    ['Oval', 'Drag an ellipse; Shift adds, Ctrl removes']].map(([l, tip], i) => `<button data-set="selectShape" data-v="${i}" data-sshape="${i}" title="${tip}">${l}</button>`).join('')}</div>
    <div class="grid3"><button data-act="selectAllHere" title="Select the whole canvas (Ctrl+A)">All</button><button data-act="invert" title="Select everything that is not selected, and nothing that is">Invert</button>
    <button id="selNone" data-act="clearArea" title="Clear the selection (Esc)">None</button></div>`;
}
function areaActions() {
  let h = '';
  if (S.view !== V.ROADS) h += `<div class="grid2"><button data-act="fillArea" title="Paint the layer you see over the whole area with the value set in its panel (one undo step)">Fill area</button>
    <button data-act="eraseArea" title="Erase the layer you see over the whole area: back to normal there (one undo step)">Erase area</button></div>`;
  return h + `<div class="grid3"><button data-act="copy" title="Copy every layer of the area, with its roads and villages (Ctrl+C); paste with Ctrl+V">Copy</button>
    <button data-act="cut" title="Copy the area, then erase its layers (Ctrl+X); roads stay">Cut</button>
    <button data-js="areaStamp" title="Keep the area as one of your stamps (Stamp tool, My stamps)">Save stamp</button></div>`;
}

function updateToolButtons() {
  const b = $('tbBrush'), l = $('tbLimit'); if (!b) return;
  b.disabled = !S.usesTip; b.classList.toggle('on', S.usesTip && S.brushPanel);
  b.title = S.usesTip ? 'Brush shape, edge, rotation, stretch and spray (K)' : 'This tool has no brush settings';
  const key = S.usesTip ? JSON.stringify(S.tip) + ui.masks.length : 'off';
  if (b.dataset.k !== key) { b.dataset.k = key; tipCanvas($('tbTip'), S.usesTip ? -1 : 0, 10, false); }
  l.disabled = !S.limitable; l.classList.toggle('on', S.limitable && S.limitPanel); l.classList.toggle('act', S.limit.active);
  l.title = S.limitable ? 'Paint limits: only paint at some heights, slopes, biomes or floors, or outside the selection (J)' : 'This tool paints no pixels';
}

/** A tip drawn small in ink (the game's tipIcon): shape -1 = the current tip. */
function tipCanvas(c, shape, size, profile, color = INK) {
  c.width = c.height = size;
  const a = E.tipIcon(shape, size, profile), g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let i = 0; i < a.length; i++) { img.data[i * 4] = color >> 16 & 255; img.data[i * 4 + 1] = color >> 8 & 255; img.data[i * 4 + 2] = color & 255; img.data[i * 4 + 3] = a[i]; }
  g.putImageData(img, 0, 0);
}
function rgbaCanvas(c, px, n) {
  c.width = c.height = n;
  if (!px.length) return c.getContext('2d').clearRect(0, 0, n, n);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, n * n * 4), n, n), 0, 0);
}
function drawPanelIcons() {
  for (const c of document.querySelectorAll('#panel canvas[data-icon], #bpanel canvas[data-icon]')) tipCanvas(c, +c.dataset.icon, 12, c.dataset.profile === '1');
  ui.pvKey = '';
}

function updateToolPanels() {
  const t = S.tip, st = S.stamp, l = S.limit, brush = !!document.querySelector('.fbody.brush'), lim = !!document.querySelector('.fbody.limits');
  const mode = S.setup < 0 && S.tool === T.STAMP ? 'stamp' : '';
  if (S.tool === T.SELECT) {
    for (const b of document.querySelectorAll('[data-sshape]')) b.classList.toggle('on', +b.dataset.sshape === S.selectShape);
    const sn = $('selNone'); if (sn) sn.disabled = !S.areaCount;
  }
  if (brush) {
    for (const b of document.querySelectorAll('.shape')) b.classList.toggle('on', +b.dataset.shape === t.shape);
    bind('maskNext', (t.mask || 'none') + ' >'); const mn = $('maskNext'); if (mn) mn.disabled = ui.masks.length < 2;
    bind('tHardV', 'Edge ' + (t.hardness >= 100 ? 'hard' : t.hardness + '%')); setVal('tHard', t.hardness);
    bind('tRotV', 'Turn ' + t.rotation + DEG); setVal('tRot', t.rotation);
    bind('tStrV', 'Stretch ' + stretchLabel(t.stretch10 / 10)); setVal('tStr', stretchPos(t.stretch10 / 10));
    $('tPencil')?.classList.toggle('on', !t.spray); $('tSpray')?.classList.toggle('on', t.spray);
    bind('tFlowV', 'Flow ' + t.flow + '%'); setVal('tFlow', t.flow);
  }
  if (brush || mode === 'stamp') {
    bind('symB', S.sym.mode === 4 ? 'Radial ' + S.sym.copies : SYM_LABELS[S.sym.mode]);
    bind('symC', S.sym.pick ? 'Click' : 'Centre'); $('symC')?.classList.toggle('on', S.sym.pick);
    bind('symNV', 'Copies ' + S.sym.copies); setVal('symN', S.sym.copies);
  }
  if (mode === 'stamp') {
    $('smL').classList.toggle('on', !st.mine); $('smM').classList.toggle('on', st.mine);
    if (!st.mine) {
      for (const b of document.querySelectorAll('[data-kind]')) b.classList.toggle('on', +b.dataset.kind === st.kind);
      const deep = st.kind === 1 || st.kind === 3;
      bind('stSizeV', 'Size ' + S.brush); setVal('stSize', brushPos());
      bind('stHV', (deep ? 'Depth ' : 'Height ') + st.height); setVal('stH', st.height);
      const sh = $('stH'); if (sh) sh.title = deep ? 'Depth: blocks below the ground' : st.kind === 4 ? 'Height: blocks the walls stand above the sea' : 'Height: blocks above the ground';
      bind('stTV', 'Turn ' + st.turn + DEG); setVal('stT', st.turn);
      bind('stSV', 'Stretch ' + stretchLabel(st.stretch10 / 10)); setVal('stS', stretchPos(st.stretch10 / 10));
      const b = STAMP_BIOME[st.kind]; if (b) bind('stB', 'Biome: ' + (st.biome ? b[0] : 'keep'));
      bind('stMouth', 'Mouth faces ' + COMPASS[(((Math.round((st.turn + 180) / 45)) % 8) + 8) % 8]);
      const pv = $('stampPv'), key = [st.kind, st.turn, st.stretch10, st.seed].join('/');
      if (pv && ui.pvKey !== key) { ui.pvKey = key; rgbaCanvas(pv, E.stampPreview(62), 62); }
    } else {
      for (const b of document.querySelectorAll('[data-cid]')) b.classList.toggle('on', st.hasClip && (+b.dataset.cid === 0 ? st.isBoard : +b.dataset.cid === st.entry));
      const dl = $('stDl'); if (dl) dl.disabled = !st.entry;
      const nb = $('stampName'), cur = ui.stamps.find(e => e.id === st.entry);
      if (nb && cur && document.activeElement !== nb && nb.value !== cur.name) nb.value = cur.name;
      bind('cTurn', 'Turn ' + st.turns * 90 + DEG); $('cMir')?.classList.toggle('on', st.mirror); bind('cExact', st.exact ? 'Exact' : 'On ground');
      bind('cScaleV', 'Size ' + st.scale + '%'); setVal('cScale', Math.round((Math.log(st.scale / 100) / Math.log(4) + 1) / 2 * 1000));
      bind('cFeatherV', 'Edge blend ' + st.feather); setVal('cFeather', st.feather);
      bind('stDel', ui.delArmed === st.entry && Date.now() < ui.delUntil ? 'Sure?' : 'Delete');
      const pv = $('clipPv'), key = [st.entry, st.isBoard, st.clipName, st.clipW, st.clipH, st.turns, st.mirror, st.boardVersion].join('/');
      if (pv && ui.pvKey !== key) { ui.pvKey = key; rgbaCanvas(pv, E.clipPreview(62), 62); }
    }
  }
  if (lim) {
    const sw = (id, on) => { const b = $(id); if (!b) return; b.classList.toggle('on', on); b.dataset.v = String(!on); b.querySelector('b').textContent = on ? 'on' : 'off'; };
    sw('lH', l.heightOn); sw('lS', l.slopeOn);
    bind('lMinV', 'Above Y ' + l.minY); setVal('lMin', l.minY); bind('lMaxV', 'Below Y ' + l.maxY); setVal('lMax', l.maxY);
    bind('lSlV', 'Up to ' + l.maxSlope + DEG); setVal('lSl', l.maxSlope);
    bind('lB', 'Biome: ' + l.biome + ' >'); $('lB').disabled = !l.biomes;
    bind('lF', 'Floor: ' + l.floor + ' >'); $('lF').disabled = !l.floors;
    bind('lA', 'Selection: ' + (l.outside ? 'outside' : 'inside'));
    bind('lFeV', 'Feather ' + l.feather); setVal('lFe', l.feather);
    $('lC').disabled = !(l.active || l.feather > 0);
  }
}

// Buttons whose work is more than one setting.
const PANEL_JS = {
  shape: t => call(() => setv('tipShape', t.dataset.shape)),
  maskNext: () => {
    if (ui.masks.length < 2) return;
    const i = ui.masks.findIndex(m => m.name === S.tip.mask);
    call(() => setv('tipMask', ui.masks[(Math.max(0, i) + 1) % ui.masks.length].name));
  },
  maskAdd: () => $('maskIn').click(),
  symCentre: (t, e) => call(() => e.shiftKey ? E.action('symCenterReset') : setv('symPick', !S.sym.pick)),
  stampBiome: () => call(() => setv('stampBiome', !S.stamp.biome)),
  clipPick: t => {
    const id = +t.dataset.cid;
    if (!id) return call(() => E.clipUseBoard());
    const e = ui.stamps.find(x => x.id === id); if (!e) return;
    const m = E.clipLoad(new Int8Array(e.bytes), id);
    if (m.startsWith('!')) toast(m.slice(1));
    refresh();
  },
  clipTurn: () => call(() => setv('clipTurns', S.stamp.turns + 1)),
  clipMirror: () => call(() => setv('clipMirror', !S.stamp.mirror)),
  clipExact: () => call(() => setv('clipExact', !S.stamp.exact)),
  saveStamp: () => saveStamp(),
  areaStamp: () => {
    E.action('copy');
    S = JSON.parse(E.state());
    if (!S.stamp.board) return refresh();
    E.clipUseBoard();
    if (S.tool !== T.STAMP) E.selectTool(T.STAMP);
    saveStamp();
  },
  stampRename: () => { const nb = $('stampName'); if (nb) { nb.focus(); nb.setSelectionRange(nb.value.length, nb.value.length); } },
  stampDelete: async () => {
    const id = S.stamp.entry;
    if (ui.delArmed !== id || Date.now() > ui.delUntil) { ui.delArmed = id; ui.delUntil = Date.now() + 3000; updatePanel(); setTimeout(() => updatePanel(), 3100); return; }
    ui.delArmed = 0;
    const e = ui.stamps.find(x => x.id === id); if (!e) return;
    await dbDo('stamps', st => st.delete(id));
    ui.stamps = ui.stamps.filter(x => x.id !== id);
    E.clipForget(id);
    toast('Deleted ' + e.name); refresh();
  },
  stampAdd: () => $('stampIn').click(),
  stampDownload: () => {
    const e = ui.stamps.find(x => x.id === S.stamp.entry); if (!e) return;
    saveBytes(new Uint8Array(e.bytes), (e.name.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_').toLowerCase().slice(0, 40) || 'stamp') + '.landstamp', 'application/octet-stream');
  },
  limitArea: () => call(() => setv('limitOutside', !S.limit.outside)),
};
// Sliders whose value needs turning into a setting.
const PANEL_IN = {
  tipHardness: v => call(() => setv('tipHardness', v)),
  tipRotation: v => call(() => setv('tipRotation', v)),
  tipStretch: v => call(() => setv('tipStretch', Math.round(stretchAt(v / 1000) * 10))),
  tipFlow: v => call(() => setv('tipFlow', v)),
  strength: v => call(() => setv('strength', v)),
  erosion: v => call(() => setv('erosion', v)),
  symCopies: v => call(() => setv('symCopies', v)),
  stSize: v => { const f = v / 1000; call(() => setv('brush', Math.round(f * f * S.maxBrush))); },
  stampHeight: v => call(() => setv('stampHeight', v)),
  stampTurn: v => call(() => setv('stampTurn', v)),
  stampStretch: v => call(() => setv('stampStretch', Math.round(stretchAt(v / 1000) * 10))),
  clipScale: v => call(() => setv('clipScale', Math.round(Math.max(0.25, Math.min(4, Math.round(Math.pow(4, v / 1000 * 2 - 1) * 20) / 20)) * 100))),
  clipFeather: v => call(() => setv('clipFeather', v)),
  limitMin: v => call(() => setv('limitMin', v)),
  limitMax: v => call(() => setv('limitMax', v)),
  limitSlope: v => call(() => setv('limitSlope', v)),
  limitFeather: v => call(() => setv('limitFeather', v)),
};

/** The mirror axes or radial spokes, faint, with the centre marked (the game's symmetryGuides). */
function symmetryGuides(X, Y, z) {
  const m = S.sym.mode; if (!m) return;
  const cx = Math.round(X + S.sym.cx * z), cy = Math.round(Y + S.sym.cy * z), col = 'rgba(255,255,255,.56)';
  ctx.fillStyle = col;
  if (m === 1 || m === 3) for (let y = 0; y < view.h; y += 6 * G) ctx.fillRect(cx, y, G, Math.min(3 * G, view.h - y));
  if (m === 2 || m === 3) for (let x = 0; x < view.w; x += 6 * G) ctx.fillRect(x, cy, Math.min(3 * G, view.w - x), G);
  if (m === 4) {
    const len = Math.hypot(view.w, view.h) + Math.abs(cx) + Math.abs(cy);
    for (let k = 0; k < S.sym.copies; k++) {
      const a = 2 * Math.PI * (k + 0.5) / S.sym.copies, steps = Math.min(4000, len / (3 * G));
      for (let i = 2; i < steps; i += 2) {
        const x = Math.round(cx + Math.cos(a) * i * 3 * G), y = Math.round(cy + Math.sin(a) * i * 3 * G);
        if (x >= 0 && y >= 0 && x < view.w && y < view.h) ctx.fillRect(x, y, G, G);
      }
    }
  }
  ctx.fillStyle = '#fff'; ctx.fillRect(cx - 3 * G, cy, 7 * G, G); ctx.fillRect(cx, cy - 3 * G, G, 7 * G);
}

// ---- kept in this browser: own stamps (the game's stamps folder), brush images (its brushes folder), named saves ------
function dbDo(store, fn) {
  return idb().then(db => new Promise((res, rej) => {
    const tx = db.transaction(store, 'readwrite'), r = fn(tx.objectStore(store));
    tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  }));
}
const dbAll = store => dbDo(store, st => st.getAll());
const MAX_STAMPS = 200, MAX_SAVES = 500;

async function loadLibrary() {
  try {
    const st = await dbAll('stamps');
    ui.stamps = [];
    for (const r of st || []) {
      const info = JSON.parse(E.clipInfo(new Int8Array(r.bytes)));
      if (info.name !== undefined) ui.stamps.push({ id: r.id, name: info.name, w: info.w, h: info.h, bytes: r.bytes });
    }
    sortStamps();
    for (const r of (await dbAll('masks')) || []) E.maskAdd(r.name, new Int8Array(r.bytes));
    for (const r of (await dbAll('buildings')) || []) E.addBuilding(r.file, new Int8Array(r.bytes));
  } catch (e) { /* storage off: nothing kept */ }
  ui.masks = JSON.parse(E.maskList());
  $('buildIn').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await addBuildings(fs); };
  $('stampIn').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; for (const f of fs) await addStampFile(new Uint8Array(await f.arrayBuffer()), fs.length > 1); refresh(); };
  $('maskIn').onchange = async e => {
    const fs = [...e.target.files]; e.target.value = '';
    for (const f of fs) {
      const bytes = new Uint8Array(await f.arrayBuffer()), name = f.name.replace(/\.png$/i, '');
      const m = E.maskAdd(name, new Int8Array(bytes.buffer));
      if (m.startsWith('!')) { toast(m.slice(1)); continue; }
      try { await dbDo('masks', st => st.put({ name: m, bytes: bytes.buffer }, m)); } catch (x) { /* not kept */ }
      ui.masks = JSON.parse(E.maskList());
      call(() => setv('tipMask', m));
    }
    refresh();
  };
}
/**
 * Building files into the library (the game's structures folder): kept in this browser. As in game, dropping them opens
 * Structures on the Buildings tab and says how many were added.
 */
async function addBuildings(files) {
  let n = 0;
  for (const f of files) {
    if (!/\.(nbt|schem|schematic|litematic)$/i.test(f.name)) continue;
    const bytes = new Uint8Array(await f.arrayBuffer());
    E.addBuilding(f.name, new Int8Array(bytes.buffer)); // one that can't be read shows in the list as "(can't use)", as in game
    n++;
    try { await dbDo('buildings', st => st.put({ file: f.name, bytes: bytes.buffer }, f.name)); } catch (x) { /* not kept */ }
  }
  E.selectEntry(ENTRIES.findIndex(x => x.sky === !!S.sky && x.view === V.ROADS && x.mode === 5));
  setv('structureGameTab', false);
  ui.listQuery = ui.buildingQuery || '';
  refresh(true); // the list shows the library: lay the panel out again even where nothing else changed
  const skipped = files.length - n;
  toast((n === 1 ? '1 building added to your library' : n + ' buildings added to your library')
    + (skipped === 0 ? '' : skipped === 1 ? '; 1 file skipped (not .nbt, .schem or .litematic)' : '; ' + skipped + ' files skipped (not .nbt, .schem or .litematic)'));
}
async function removeBuildingFile(file) {
  E.removeBuilding(file);
  try { await dbDo('buildings', st => st.delete(file)); } catch (x) { /* not kept */ }
  refresh(true);
}
function sortStamps() { ui.stamps.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())); }
const nextStampId = () => ui.stamps.reduce((m, e) => Math.max(m, e.id), 0) + 1;

/** A .landstamp (or .cwpc) file added to the stamps (dropped, or from Add stamps). */
async function addStampFile(buf, quiet) {
  const info = JSON.parse(E.clipInfo(new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength)));
  if (info.name === undefined) return toast('Not a stamp file this can read');
  if (ui.stamps.length >= MAX_STAMPS) return toast('You have ' + MAX_STAMPS + ' stamps: delete some first');
  const id = nextStampId(), bytes = buf.slice().buffer;
  try { await dbDo('stamps', st => st.put({ id, bytes }, id)); } catch (e) { /* kept until the page closes */ }
  ui.stamps.push({ id, name: info.name, w: info.w, h: info.h, bytes }); sortStamps();
  E.clipLoad(new Int8Array(bytes), id);
  if (S.tool !== T.STAMP) E.selectTool(T.STAMP);
  if (!quiet) toast('Added stamp ' + info.name);
  refresh();
}

/** Saves the picked piece as a stamp (the copied piece gets a fresh name, as in game). */
async function saveStamp() {
  if (ui.stamps.length >= MAX_STAMPS) return toast('You have ' + MAX_STAMPS + ' stamps: delete some first');
  S = JSON.parse(E.state());
  let name = S.stamp.clipName;
  if (name === 'Copied piece' || !name) { let i = 1; while (ui.stamps.some(e => e.name.toLowerCase() === ('stamp ' + i))) i++; name = 'Stamp ' + i; }
  const id = nextStampId(), out = E.clipSave(name, id);
  if (!out.length) return refresh();
  const bytes = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  try { await dbDo('stamps', st => st.put({ id, bytes }, id)); } catch (e) { toast('Could not keep the stamp in this browser'); }
  const info = JSON.parse(E.clipInfo(new Int8Array(bytes)));
  ui.stamps.push({ id, name: info.name, w: info.w, h: info.h, bytes }); sortStamps();
  refresh();
  toast('Saved as ' + info.name + ': type a name');
  const nb = $('stampName'); if (nb) { nb.focus(); nb.select(); }
}

/** Typing in the stamp name box renames it right away (the game renames its file). */
document.addEventListener('input', async e => {
  if (e.target.id !== 'stampName') return;
  const id = S.stamp.entry, cur = ui.stamps.find(x => x.id === id), v = e.target.value;
  if (!cur || !v.trim() || E.cleanStampName(v) === cur.name) return;
  const out = E.clipRename(new Int8Array(cur.bytes), v, id), bytes = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  cur.bytes = bytes; cur.name = E.cleanStampName(v);
  try { await dbDo('stamps', st => st.put({ id, bytes }, id)); } catch (x) { /* not kept */ }
  sortStamps();
  const list = $('clipList');
  if (list) { const row = list.querySelector(`[data-cid="${id}"]`); if (row) row.firstChild.textContent = cur.name; }
  S = JSON.parse(E.state());
});

// Named saves: the game's Saves screen, kept in this browser.
const cleanSaveName = n => { let s = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '').trim(); while (s.endsWith('.')) s = s.slice(0, -1).trim(); if (s.length > 40) s = s.slice(0, 40).trim(); return /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$/i.test(s) ? s + ' map' : s; };
let saves = [], savePick = null, savePickId = null, saveArmed = null, saveArmedUntil = 0;
async function openSaves() {
  try { saves = (await dbAll('saves')) || []; } catch (e) { saves = []; }
  saves.sort((a, b) => b.modified - a.modified);
  savePick = saves.find(s => s.id === savePickId) || null;
  // SavesScreen: 320 x 240, name box with Save, the list, Load / Rename / Delete at the bottom left, Done at the right.
  dialog('Saved paintings', `<div class="namebox"><input id="svName" maxlength="40" placeholder="Name this painting"><button id="svSave"></button></div>
    <div class="list saves" id="svList"></div><div class="svfoot"><span class="svmsg" id="svMsg" aria-live="polite"></span><span class="soft" id="svMore"></span></div>`,
    `<button id="svLoad" class="go" title="Load it in place of the painting (Ctrl+Z in the painter brings yours back)">Load</button>
     <button id="svRename" title="Give it the name typed above">Rename</button><button id="svDel" title="Delete this save (click twice)">Delete</button><span class="grow"></span>`,
    { w: 320, h: 240, back: 'Done', head: '<span class="grow"></span><span class="soft" title="Saves live in this browser and work for any painting size. Download a .landpaint (Share) to move one to the game.">in this browser</span>' });
  const up = () => {
    if (!$('svName')) return; // closed meanwhile
    const name = cleanSaveName($('svName').value), ex = saves.find(s => s.name.toLowerCase() === name.toLowerCase());
    const armed = Date.now() < saveArmedUntil ? saveArmed : null;
    const b = $('svSave'); b.disabled = !name; b.classList.toggle('go', !!name); b.textContent = ex ? (armed === ex ? 'Sure?' : 'Replace') : 'Save';
    b.title = ex ? 'Overwrite the save of this name with the painting (click twice)' : 'Save the painting under this name';
    // The game's "d MMM HH:mm" (English month, 24-hour clock, local time).
    const fmt = { format: t => { const d = new Date(t), p2 = n => String(n).padStart(2, '0'); return `${d.getDate()} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[d.getMonth()]} ${p2(d.getHours())}:${p2(d.getMinutes())}`; } };
    $('svList').innerHTML = saves.length ? saves.map(s => `<button class="row${savePick === s ? ' on' : ''}" data-sv="${s.id}"><span class="nm">${esc(s.name)}</span><span class="tag">${sizeText(s.w)} × ${sizeText(s.h)}  ${fmt.format(s.modified)}</span></button>`).join('')
      : '<div class="soft empty">No saves yet: type a name above and press Save</div>';
    const l = $('svList'), rows = Math.max(1, Math.floor(l.clientHeight / (14 * G))), first = Math.floor(l.scrollTop / (14 * G));
    $('svMore').textContent = saves.length > rows ? (first + 1) + '-' + Math.min(saves.length, first + rows) + ' of ' + saves.length : '';
    $('svLoad').disabled = !savePick; $('svDel').disabled = !savePick;
    $('svRename').disabled = !savePick || !name || name === savePick.name;
    $('svDel').textContent = savePick && armed === savePick ? 'Sure?' : 'Delete';
  };
  let msgT = 0;
  const msg = m => { const e = $('svMsg'); e.textContent = m; e.classList.add('on'); clearTimeout(msgT); msgT = setTimeout(() => e.classList.remove('on'), 3500); };
  $('svList').onscroll = up;
  const arm = what => { if (saveArmed === what && Date.now() < saveArmedUntil) { saveArmed = null; return true; } saveArmed = what; saveArmedUntil = Date.now() + 3000; setTimeout(up, 3100); return false; };
  $('svName').oninput = up;
  $('svName').onkeydown = e => { if (e.key === 'Enter') $('svSave').click(); };
  $('svList').onclick = e => { const r = e.target.closest('[data-sv]'); if (!r) return; savePick = saves.find(s => s.id === +r.dataset.sv); savePickId = savePick.id; $('svName').value = savePick.name; up(); };
  $('svSave').onclick = async () => {
    const name = cleanSaveName($('svName').value); if (!name) return;
    const ex = saves.find(s => s.name.toLowerCase() === name.toLowerCase());
    if (ex && !arm(ex)) return up();
    if (!ex && saves.length >= MAX_SAVES) return msg('You have ' + MAX_SAVES + ' saves: delete some first');
    E.action('endStroke');
    const b = E.exportCwpm(), rec = { id: ex ? ex.id : saves.reduce((m, s) => Math.max(m, s.id), 0) + 1, name, w: S.w * S.bpp, h: S.h * S.bpp, modified: Date.now(),
      bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
    try { await dbDo('saves', st => st.put(rec, rec.id)); } catch (x) { return msg('Could not save: this browser keeps no data here'); }
    saves = saves.filter(s => s !== ex); saves.unshift(rec); savePick = rec; savePickId = rec.id; msg('Saved ' + name); up();
  };
  $('svLoad').onclick = () => {
    const p = savePick; if (!p) return;
    const m = E.importCwpm(new Int8Array(p.bytes), p.name);
    if (m.startsWith('!')) return msg('Could not load: ' + m.slice(1));
    dlg.close(); toast(m.startsWith('Loaded a ') ? 'Loaded ' + p.name + ' (Ctrl+Z brings your painting back)' : m); refresh();
  };
  $('svRename').onclick = async () => {
    const p = savePick, name = cleanSaveName($('svName').value); if (!p || !name) return;
    if (saves.some(s => s !== p && s.name.toLowerCase() === name.toLowerCase())) return msg('A save called ' + name + ' already exists');
    const rec = { ...p, name };
    try { await dbDo('saves', st => st.put(rec, rec.id)); } catch (x) { return msg('Could not rename'); }
    saves[saves.indexOf(p)] = rec; savePick = rec; savePickId = rec.id; msg('Renamed to ' + name); up();
  };
  $('svDel').onclick = async () => {
    const p = savePick; if (!p) return;
    if (!arm(p)) return up();
    try { await dbDo('saves', st => st.delete(p.id)); } catch (x) { return msg('Could not delete'); }
    saves = saves.filter(s => s !== p); savePick = null; msg('Deleted ' + p.name); up();
  };
  up(); $('svName').focus();
}
