// Landsmith in the browser. The painting, tools, templates and share codes all run as the mod's own Java code,
// compiled to WebAssembly (painter.wasm); this file draws the screen and passes input to it.
import { CATALOG } from './catalog.js';
import { ICONS, iconURL, drawIcon } from './icons.js';
import { SPRITES, SHEET } from './sprites.js';

// The game's pictures (Sprite.java on painter.png), cut out once as data URLs at their own pixel size.
const sheet = new Image(); sheet.src = SHEET;
const spriteCache = {};
function spriteURL(name) {
  if (spriteCache[name]) return spriteCache[name];
  const [u, v, w, h] = SPRITES[name], c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(sheet, u, v, w, h, 0, 0, w, h);
  return spriteCache[name] = c.toDataURL();
}
/** A sprite as an <img> at its own size in GUI pixels. */
const spriteImg = (name, cls = '') => { const [, , w, h] = SPRITES[name]; return `<img class="spr ${cls}" alt="" src="${spriteURL(name)}" style="width:calc(${w}*var(--g));height:calc(${h}*var(--g))">`; };

// ---- The game's look around the panels (Backdrop.java, Ui.turf, the list's bands, the grass on green buttons) ----------
/** By dimension: the sky above and at the horizon, then the hills from far to near (Backdrop.COLORS). */
const BACKDROP_COLORS = [[0xFFC86C, 0xCE5C3A, 0xE2804C, 0xBE563C, 0x923E34], [0x6E2226, 0xE0642A, 0x8E3430, 0x64262A, 0x401A20], [0x1E1830, 0x6E548E, 0x57467A, 0x413460, 0x2C2344]];
const TURFS = ['TURF', 'TURF_NETHER', 'TURF_END'];
const BAND_SPRITES = ['BAND_SETUP', 'BAND_GROUND', 'BAND_SKY', 'BAND_NETHER', 'BAND_NETHER_SKY', 'BAND_END', 'BAND_END_SKY'];
let scene = null, lookDim = -1;
/** Backdrop.make: a banded, dithered sky over three rows of far hills, one picture of the window's size in GUI pixels. */
function makeScene(d, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), px = new Uint32Array(img.data.buffer), col = BACKDROP_COLORS[d];
  const abgr = rgb => (0xFF000000 | (rgb & 255) << 16 | (rgb & 0xFF00) | (rgb >> 16 & 255)) >>> 0;
  for (let y = 0; y < h; y++) {
    const t = y / h * 9, band = Math.floor(t);
    for (let x = 0; x < w; x++) {
      const k = band + (t - band > ((x + y) % 2 === 0 ? 0.85 : 0.5) ? 1 : 0);
      px[y * w + x] = abgr(mix(col[0], col[1], Math.min(1, k / 9)));
    }
  }
  const hills = [[0.52, 0.15, 2], [0.68, 0.11, 5], [0.84, 0.07, 9]];
  for (let i = 0; i < hills.length; i++) {
    const c2 = abgr(col[2 + i]);
    for (let x = 0; x < w; x++) {
      const q = Math.floor(x / 3) * 3, at = hills[i][2];
      const wave = 0.5 * Math.sin(q / 46 + at) + 0.3 * Math.sin(q / 22 + at * 3) + 0.2 * Math.sin(q / 10.6);
      for (let y = Math.max(0, Math.trunc(h * (hills[i][0] - hills[i][1] * wave))); y < h; y++) px[y * w + x] = c2;
    }
  }
  g.putImageData(img, 0, 0);
  return { c, w, h, d, url: c.toDataURL() };
}
/** The blades of grass over a green button's soil (Ui.button): two pixels wide, where ((i * 7 + i / 6) % 5) < 2. */
function grassBlades() {
  const n = 600, c = document.createElement('canvas'); c.width = n; c.height = 1;
  const g = c.getContext('2d'); g.fillStyle = '#5fa544';
  for (let i = 2; i < n; i += 2) if ((i * 7 + Math.floor(i / 6)) % 5 < 2) g.fillRect(i - 2, 0, 2, 1);
  return c.toDataURL();
}
/** Keeps the window's picture, the grass and the bands in step with the window's size and the open dimension. */
function look() {
  const w = Math.ceil(innerWidth / G), h = Math.ceil(innerHeight / G), d = (S && S.dim) || 0;
  if (!sheet.complete) return;
  const style = $('lookStyle') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'lookStyle' }));
  if (!scene || scene.w !== w || scene.h !== h || scene.d !== d) {
    scene = makeScene(d, w, h);
    const bg = `url(${scene.url}) 0 0/${w * G}px ${h * G}px no-repeat`;
    style.textContent = `body{background:${bg},var(--back)}` +
      // FormScreen and the full screens stand on the hills; the cards in the middle on the hills, a little darker (Backdrop.dusk).
      `dialog.form::backdrop,dialog.screen::backdrop{background:${bg},var(--back)}dialog:not(.form):not(.screen)::backdrop{background:linear-gradient(rgba(32,24,20,${0x50 / 255}) 0 0),${bg},var(--back)}`;
  }
  if (lookDim !== d) {
    lookDim = d;
    const r = document.documentElement.style;
    r.setProperty('--turf', `url(${spriteURL(TURFS[d])})`);
    BAND_SPRITES.forEach((b, i) => r.setProperty('--band' + i, `url(${spriteURL(b)})`));
    if (!r.getPropertyValue('--grass-blades')) r.setProperty('--grass-blades', `url(${grassBlades()})`);
  }
  placeTurf();
}
/** Ui.turf: grass, crimson or chorus over the upper edge of the cards, three pixels into them: the painter's panels, a
 * screen's header and cards, the card of a window in the middle. A layer fixed to the window inside the host (the page, or
 * the open dialog, so it shows above it), placed from where the cards stand now. */
function placeTurfs(host, els) {
  let layer = host.querySelector(':scope > .turfs');
  if (!layer) layer = host.appendChild(Object.assign(document.createElement('div'), { className: 'turfs' }));
  els = els.filter(e => e && e.getClientRects().length > 0 && e.offsetWidth > 0);
  const at = els.map(e => { const r = e.getBoundingClientRect(); return [r.left + G, r.top - 3 * G, r.width - 2 * G]; }), key = JSON.stringify(at);
  if (layer.dataset.k === key) return;
  layer.dataset.k = key;
  while (layer.children.length < at.length) layer.appendChild(document.createElement('i'));
  [...layer.children].forEach((t, i) => {
    t.hidden = i >= at.length; if (t.hidden) return;
    Object.assign(t.style, { left: at[i][0] + 'px', top: at[i][1] + 'px', width: at[i][2] + 'px' });
  });
}
function placeTurf() {
  placeTurfs(document.body, ['top', 'left', 'right', 'brushcol'].map($));
  if (!dlg.open) return;
  const kids = [...dlg.children].filter(e => !e.classList.contains('turfs'));
  placeTurfs(dlg, dlg.classList.contains('form') ? [...dlg.querySelectorAll(':scope > .fhead, :scope > .fbody > .fcard')]
    : dlg.classList.contains('screen') ? kids.filter(e => e.classList.contains('panel') && !e.classList.contains('sview')) : [dlg]);
}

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
  t.classList.toggle('narrow', GW < 560); // PainterScreen.header: the wordmark needs 560 GUI pixels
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
const T = { BRUSH: 0, FILL: 1, ERASER: 2, RAISE: 3, LOWER: 4, SMOOTH: 5, ROAD: 6, PICKER: 7, PAN: 8, ERODE: 9, SELECT: 10, STAMP: 11, FLATTEN: 12, OUTLINE: 13, ROUTE: 14, RESTYLE: 15 };
const V = { BIOMES: 0, HEIGHT: 1, WATER: 2, FLOOR: 3, TREES: 4, ROADS: 5, ORES: 6, CAVES: 7, CAVE_SIZE: 8, SHORE: 9,
  FROST: 10, TREE_TYPE: 11, COVER_DEPTH: 12, CAVERNS: 13, CHASMS: 14, CLIFFS: 15, CAVE_BIOME: 16, REGIONS: 17 };
const WATER = 0x5B8FD6, LAND = 0xD8CCB6, LAVA = 0xE8641E, DRY = 0xB89A6A, VOIDC = 0x100C16, ROAD = 0x8C7B6B, RIVER = 0x3F7FD0, RIVER_DRAFT = 0x7FB8F0, SKY_RIVER = 0x6FB4F2;
const LAVA_RIVER = 0xE8641E, LAVA_DRAFT = 0xFFA460, WARN = 0xF0D8C0;
const INK = 0x2A1F1B, BACKDROP = 0x2A211D, ACCENT = 0xA84636;
// The game's one layer list: Set up, then the ground and the sky islands, each painted in the same four steps.
const STEPS = ['Terrain', 'Surface', 'Places', 'Underground'];
const SECTIONS = [['SET UP', 'GROUND', 'SKY ISLANDS'], ['SET UP', 'NETHER GROUND', 'HANGING ISLANDS'], ['SET UP', 'END LAND', 'ISLANDS ABOVE']];
/** The two levels by dimension as the panels name them: [ground, islands], long and short. */
const LEVELS = [['Ground', 'Sky islands'], ['Nether ground', 'Nether islands'], ['End land', 'End islands']];
const LEVELS_SHORT = [['Ground', 'Sky'], ['Nether', 'Islands'], ['End', 'Islands']];
const DIMS = ['Overworld', 'Nether', 'End'], DIM_ICONS = ['GRASS', 'NETHER', 'END'], DIM_SCENES = ['SCENE_OVERWORLD', 'SCENE_NETHER', 'SCENE_END'];
const NO_CAVE_COLOR = 0xCFC6B8;
/** The layer's row is there in the dimension being painted (Entry.in). */
const inDim = e => (e.where & (1 << S.dim)) !== 0;
const level = brief => (brief ? LEVELS_SHORT : LEVELS)[S.dim][S.sky ? 1 : 0];
const nether = () => S.dim === 1;
const SKY_INK = 0x34506E, SKY_CHIP = 0xB8D4F0;
const SETUP_PAGES = [['Templates', 0x7FD1AE, "Start from a ready-made world, or load a friend's share code"],
  ['Images', 0x9ED3EE, 'Turn a picture into biomes or heights, trace over it, or export this painting'],
  ['Map & edges', 0xC4A57E, 'How big the map is, what\'s around it, how high the land can go, and more']];
let ENTRIES = [];   // the game's ENTRIES, from the engine: {sky, step, name, color, view, mode, tip}
let TOOL_BUTTONS = {}; // id -> {name, tip}
const MAP_TOOLS = ['SELECT', 'STAMP', 'PICKER', 'PAN'];
const TOOL_ICON = { BRUSH: 'BRUSH', FILL: 'FILL', ERASER: 'ERASER', RAISE: 'RAISE', LOWER: 'LOWER', SMOOTH: 'SMOOTH', FLATTEN: 'FLATTEN', ERODE: 'ERODE',
  POINTS: 'POINTS', FREEHAND: 'FREEHAND', ROUTE: 'ROUTE', RESTYLE: 'RESTYLE', PLACE: 'PLACE', ARCH: 'PLACE', SCULPT: 'PLACE', NAME: 'PLACE', ARENA: 'PLACE',
  OUTLINE: 'OUTLINE', SELECT: 'SELECT', STAMP: 'STAMP', PICKER: 'PICKER', PAN: 'PAN' };
/** Shorter words for buttons on the narrowest windows, where the full label would be cut (PainterScreen.SHORT). */
const SHORT = { Invert: 'Swap', Mirror: 'Flip', Lower: 'Cut', Landforms: 'Land', 'My stamps': 'Mine', Sandstone: 'Sand', 'Red sandstone': 'Red',
  Terracotta: 'Clay', Deepslate: 'Slate', Gentle: 'Low', Steep: 'Mid', Sheer: 'Full', Normal: 'Mid', 'By height': 'Height' };
const ARCH_BLOCKS = [['minecraft:stone', 'Stone'], ['minecraft:sandstone', 'Sandstone'], ['minecraft:red_sandstone', 'Red sandstone'],
  ['minecraft:terracotta', 'Terracotta'], ['minecraft:deepslate', 'Deepslate'], ['minecraft:calcite', 'Calcite']];
const TURN_NAMES = ['North', 'East', 'South', 'West'];
const SHORES = [['Natural', 0], ['Sand beach', 0xF0DC9A, 'A wide sandy beach that\'s flat at the water and slowly goes up'],
  ['Gravel beach', 0xA59E97, 'A narrow pebble beach of gravel'], ['Stony shore', 0x7E8088, 'Rough rock at the water, with boulders in the shallows'],
  ['Low cliffs', 0xB9805A, 'A rock wall of 10 blocks, straight into the water'],
  ['Tall cliffs', 0x7B4B33, 'A rock wall of 24 blocks, straight into the water']];
const AUTO_ID = 'cozyworldpainter:auto';
/** The paving each dimension lists first (PainterScreen.ROAD_BLOCKS). */
const ROAD_BLOCKS = [['minecraft:dirt_path', 'minecraft:gravel', 'minecraft:cobblestone', 'minecraft:stone_bricks', 'minecraft:mud_bricks',
  'minecraft:smooth_sandstone', 'minecraft:packed_mud', 'minecraft:spruce_planks'],
['minecraft:polished_blackstone_bricks', 'minecraft:blackstone', 'minecraft:nether_bricks', 'minecraft:red_nether_bricks',
  'minecraft:polished_basalt', 'minecraft:gravel', 'minecraft:crimson_planks', 'minecraft:warped_planks'],
['minecraft:end_stone_bricks', 'minecraft:purpur_block', 'minecraft:purpur_pillar', 'minecraft:obsidian',
  'minecraft:smooth_quartz', 'minecraft:quartz_bricks', 'minecraft:polished_diorite', 'minecraft:smooth_sandstone']];
const LAYOUTS = [['Natural', 'A main street with side lanes that follow the land'], ['Grid', 'Straight streets in blocks'],
  ['Round', 'Rings of streets around the centre'], ['One street', 'All houses along one street'], ['My roads', 'Houses line up along the roads you draw through the village']];
const MAX_HOUSES = 150, MAX_GAP = 16;
/** VillageScreen.houseSlider / housesAt: the slider gives the small villages most of its length. */
const houseSlider = h => Math.sqrt((h - 1) / (MAX_HOUSES - 1)), housesAt = f => 1 + Math.round(f * f * (MAX_HOUSES - 1));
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
drawIcon($('logoBig'), ICONS.LOGO);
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
  await sheet.decode();
  for (const list of [CATALOG.biomes, CATALOG.biomesOverworld, CATALOG.biomesNether, CATALOG.biomesEnd]) for (const [id, name] of list) { E.addBiomeName(id, name); biomeColor[id] = E.biomeColor(id); }
  [CATALOG.biomesOverworld, CATALOG.biomesNether, CATALOG.biomesEnd].forEach((list, d) => { for (const [id] of list) E.addDimBiome(d, id); });
  for (const [id, name] of CATALOG.loot) E.addLootName(id, name);
  for (const [id, where, , ground, reach, set, rarity, biomes] of CATALOG.contentStructures) E.addStructureFact(id, where, ground, reach, set, rarity, (biomes || []).join(','));
  for (const [id, b64] of Object.entries(CATALOG.villageKits)) E.addVillageKit(id, b64);
  biomeColor[AUTO_ID] = E.biomeColor(AUTO_ID);
  for (const [id, col] of Object.entries(CATALOG.allBlocks)) E.addBlock(id, col, CATALOG.blockNames[id] || id);
  await restoreAutosave();
  await loadLibrary();
  await loadMakerLibraries();
  ENTRIES = JSON.parse(E.entries()); TOOL_BUTTONS = JSON.parse(E.toolButtons());
  E.openSetup(0); // the page opens on Templates, the first step of a new world
  $('logo').src = spriteURL('LOGO'); $('wordmark').src = spriteURL('WORDMARK');
  look();
  $('undo').querySelector('img').src = spriteURL('TOOL_UNDO'); $('redo').querySelector('img').src = spriteURL('TOOL_REDO');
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
  look();
  layout();
  renderToolbar();
  renderLeft();
  const key = [S.dim, S.second, S.sculptMode, S.lootPicker, S.scatterOpen, S.pickedRoad ? (S.pickedRoad.river ? 2 : 1) : 0, S.villageOwn, S.village.picked, S.village.own,
    S.village.hasType, S.village.planEmpty, S.village.fit > 0, S.arena.set, S.sculpts > 0, S.roads + S.rivers + S.lavaRivers > 1, S.lootOfBuilding, S.setup, S.entry, S.view, S.sky, S.thickness, S.voidMode, S.roadsMode, S.archMode, S.archSelected, S.lavaRiver,
    S.structureGameTab, S.placeSel ? (S.placeSel.building ? 2 : 1) : 0, S.selection ? S.selection.kind : '', S.spawn ? 1 : 0, S.oreMix,
    S.tool, S.tool === T.SELECT && S.areaCount > 0, S.view === V.REGIONS ? [!!S.region, S.regionCount > 0, S.region ? S.region.rules : ''].join() : '', S.view === V.ROADS && S.roadsMode === 5 && S.structureGameTab ? S.randomStructures : '', ui.selPick || '', ui.brushColumn, hasFolds(), brushOpen(), S.limitPanel,
    S.tip.shape, S.tip.spray, S.sym.mode, S.limit.heightOn, S.limit.slopeOn, S.stamp.mine, S.stamp.kind, S.stamp.hasClip, S.stamp.entry,
    S.stamp.board, S.stamp.isBoard, ui.stamps.length, ui.masks.length, S.biomeId === AUTO_ID, S.freehand, S.trace ? 1 : 0, ui.trace ? 1 : 0].join('|');
  if (force || key !== ui.panelKey) { ui.panelKey = key; renderPanel(); } else updatePanel();
  updateChips();
  placeTurf();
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
  return `<button class="tool" data-tb="${id}" title="${esc(tip)}" aria-label="${esc(b.name)}"><img alt="" src="${spriteURL('TOOL_' + TOOL_ICON[id])}"></button>`;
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
      ENTRIES.forEach((e, i) => { if (inDim(e) && e.sky === (sec === 2) && e.step === st) out.push({ sec, step: st, entry: i }); });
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
  // On the shortest windows the tabs and the foot give up a few pixels, so the longest step still fits.
  const low = bodyH < 190, tabH = low ? 12 : 16, foot = low ? 11 : 13, gap = low ? 1 : 2, room = bodyH - 3 - tabH - gap - 2 - foot;
  renderDimTabs(w - 4, tabH, gap);
  $('lfoot').style.height = (foot - 1) * G + 'px';
  let longest = 0;
  for (let st = 0; st < STEPS.length; st++) longest = Math.max(longest, ENTRIES.filter(e => inDim(e) && !e.sky && e.step === st).length);
  // Rows as tall as fits both worlds with the longest step open; else the other world folds to its header.
  const full = 3 + 2 * STEPS.length + longest;
  let rowH = 11;
  for (let h = 13; h >= 11; h--) if (full * h + 3 <= room) { rowH = h; break; }
  const rows = listRows(full * rowH + 3 <= room);
  // A tight fit on the shortest windows: 9 is the game's own line height.
  if (!ui.showAll && rows.length * rowH + 3 > room) for (let hh = 10; hh >= 9; hh--) if (rows.length * hh + 3 <= room) { rowH = hh; break; }
  const fit = Math.max(1, Math.floor((room - 3) / rowH)), scrolls = rows.length > fit;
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
        (paint ? '<i class="dot"></i>' : '') + `<span class="pic">${spriteImg(layerPicture(e, r.page))}</span><span class="t">${esc(e ? e.name : p[0])}</span></button>`;
      continue;
    }
    if (r.step < 0) { // a section: a dark band, blue for the sky
      const open = ui.showAll || i + 1 < rows.length && rows[i + 1].sec === r.sec;
      h += `<button class="lsec${open ? ' open' : ''}" data-sec="${r.sec}" style="--band:var(--band${r.sec === 0 ? 0 : 2 * S.dim + r.sec})" title="${esc(['Set up: start from a template or a picture, and change what counts for the whole map',
        'Ground: the land itself, in the order that works best (L jumps to the sky and back)',
        nether() ? 'Islands that hang between the floor and the roof, with the same steps (L jumps to the ground and back)'
          : 'Sky: islands that float above the ground, with the same steps (L jumps to the ground and back)'][r.sec])}"><span class="t">${SECTIONS[S.dim][r.sec]}</span>${open ? '' : '<b>+</b>'}</button>`;
      continue;
    }
    const open = ui.showAll || r.sec === ui.openSection && r.step === ui.openStep;
    const holds = S.setup < 0 && S.sky === (r.sec === 2) && cur.step === r.step;
    const mine = ENTRIES.map((e, k) => [e, k]).filter(([e]) => inDim(e) && e.sky === (r.sec === 2) && e.step === r.step);
    const any = mine.some(([, k]) => S.painted[k]);
    h += `<button class="lstep${holds && !open ? ' holds' : ''}" data-sec="${r.sec}" data-step="${r.step}" title="${esc(STEPS[r.step] + ' (' + (r.step + 1) + '): ' +
      mine.map(([e]) => e.name).join(', ') + (any && !open ? '. The dot means you\'ve painted something here' : ''))}"><b>${r.step + 1}</b><span class="t">${STEPS[r.step]}</span>` +
      (any && !open ? '<i class="dot"></i>' : '') + (ui.showAll ? '' : `<em>${open ? '-' : '+'}</em>`) + '</button>';
  }
  const lr = $('lrows');
  lr.style.setProperty('--rh', rowH * G + 'px'); lr.style.setProperty('--ty', ty * G + 'px'); lr.style.width = x1w * G + 'px';
  // Where the list leaves room, a piece of the world being painted.
  const [, , scW, scH] = SPRITES[DIM_SCENES[S.dim]], shown = Math.min(rows.length - ui.layerScroll, fit), spare = room - 3 - shown * rowH;
  if (!scrolls && spare > scH) h += `<span class="scene" style="top:${(shown * rowH + Math.floor((spare - scH) / 2)) * G}px;left:${Math.floor((w - 4 - scW) / 2) * G}px">${spriteImg(DIM_SCENES[S.dim])}</span>`;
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
  $('lfoot').title = ui.showAll ? 'Fold the list again, so only the step you\'re working on is open' : 'Unfold all steps of the ground and the islands (you\'ll have to scroll)';
}

/** The worlds of the painting, each with a canvas of its own: Overworld, Nether, End (PainterScreen.dimensionTabs). */
function renderDimTabs(w, tabH, gap) {
  const el = $('dtabs'), tw = Math.floor((w - 2 * 2) / 3);
  let h = '';
  for (let i = 0; i < 3; i++) {
    const on = S.dim === i, ww = i === 2 ? w - 2 * (tw + 2) : tw, named = textW(DIMS[i]) + 12 + 3 + 6 <= ww;
    // As drawn in game, from the tab's corner (less its 1 pixel outline): the block at cx + 1, the name at cx + 15; pressed, both 1 lower.
    const cw = named ? 15 + textW(DIMS[i]) : 12, cx = Math.floor((ww - cw) / 2), dy = on ? 1 : 0, at = (x, y) => `left:${(x - 1) * G}px;top:${(y - 1) * G}px`;
    h += `<button class="dtab${on ? ' on' : ''}" data-dim="${i}" style="width:${ww * G}px" title="${esc(DIMS[i] + (on ? ': this is what you\'re painting now' : ': paint here instead, on its own canvas')
      + (S.dimPaint[i] ? ' (has paint)' : '') + '. U goes to the next one')}">${spriteImg(DIM_ICONS[i]).replace('style="', `style="${at(cx + 1, tabH > 12 ? 3 + dy : 1)};`)}` +
      `${named ? `<span class="t" style="${at(cx + 15, Math.floor((tabH - 8) / 2) + dy)}">${DIMS[i]}</span>` : ''}${!on && S.dimPaint[i] ? '<i class="dot"></i>' : ''}</button>`;
  }
  el.style.height = tabH * G + 'px'; el.style.marginBottom = gap * G + 'px';
  if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
}

/** The picture before a row of the list (PainterScreen.layerPicture). */
function layerPicture(e, page) {
  if (!e) return ['TEMPLATES', 'IMAGES', 'MAP'][page];
  const hot = nether();
  switch (e.view) {
    case V.WATER: return e.mode === 1 ? 'VOID' : e.sky ? (hot ? 'ISLAND_LAVA' : 'ISLAND_LAKE') : hot ? 'LAVA' : 'WATER';
    case V.HEIGHT: return e.mode === 1 ? (hot && !e.sky ? 'ROOF' : 'DEPTH') : e.sky || S.dim === 2 ? 'ISLAND' : 'HEIGHT';
    case V.CLIFFS: return e.mode === 1 ? 'ARCH' : e.mode === 2 ? 'SCULPT' : 'CLIFFS';
    case V.ROADS: return [hot ? 'LAVA_RIVER' : 'RIVER', 'VILLAGE', 'SPAWN', 'SIGN', 'STRUCTURE', 'ARENA'][e.mode - 1] || 'ROAD';
    case V.SHORE: return 'COAST';
    case V.BIOMES: return 'BIOMES';
    case V.FLOOR: return 'GROUND';
    case V.COVER_DEPTH: return 'SOIL';
    case V.TREES: return 'TREES';
    case V.TREE_TYPE: return 'TREE_TYPE';
    case V.FROST: return 'FROST';
    case V.REGIONS: return 'REGION';
    case V.ORES: return 'ORE';
    case V.CAVES: return 'CAVE';
    case V.CAVE_SIZE: return 'CAVE_SIZE';
    case V.CAVE_BIOME: return 'CAVE_BIOME';
    case V.CAVERNS: return 'CAVERN';
    case V.CHASMS: return 'CHASM';
  }
  return 'BIOMES';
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
  let crumb = S.setup >= 0 ? 'Set up' : toolPanel ? 'Tool' : level(false) + ' > ' + STEPS[cur.step];
  if (textW(crumb) > pw - 12) crumb = level(true) + ' > ' + STEPS[cur.step];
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
  h += foldHeader('foldLimits', 'Limits', S.limit.active ? 'on' : 'none', S.limitPanel, 'Paint limits: choose the heights, slopes, biomes or floors where your brush may paint (J)');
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
    if (!S.usesTip) h = `<div class="bctitle">Brush</div>${help(S.tool === T.FILL ? 'Fill doesn\'t use a brush, it fills the whole connected area.'
      : S.tool === T.ERODE ? 'Erode always uses a soft round brush.' : 'A stamp has its own shape and size.')}<div class="folds">${foldSections(true)}</div>`;
    else h = `<div class="folds first">${foldSections(true)}</div>`;
  } else h = `<div class="bctitle">Brush</div>${help('Pick a painting tool, then you can set its brush and limits here.')}`;
  c.innerHTML = h;
  fitButtons(c);
}

/** The settings of the layer being painted (PainterScreen.rightContent). */
function layerPanel(pw) {
  switch (S.view) {
    case V.BIOMES: return biomePanel(pw);
    case V.FLOOR: return `<input class="search" id="q" placeholder="Search..." value="${esc(ui.blockQuery)}"><div class="list" id="list"></div>`;
    case V.HEIGHT: return S.sky || S.second ? islandPanel(pw) : heightPanel(pw);
    case V.CAVE_BIOME: return `<input class="search" id="q" placeholder="Search..." value="${esc(ui.caveQuery || '')}"><div class="list" id="list"></div>` +
      help(S.sky ? "The biome of the caves inside the islands, from 10 blocks below their tops. The eraser gives them the island's own biome again."
        : "The biome of everything from 10 blocks below the ground, with its plants, blocks, mobs, mist and music. The land on top keeps its own. The eraser puts back the game's.");
    case V.WATER:
      if (S.sky) return `<div class="grid2 tg">${toggleBtn('data-water="1"', 'Lake', nether() ? LAVA : WATER, nether() ? 'Paint a lava lake on an island' : 'Paint a lake on an island')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint dry land on the island again')}</div>` +
        help("A lake is always level, a block below the ground around it. If it's within 40 blocks of the island's edge, it spills over as a " + (nether() ? 'lavafall.' : 'waterfall.'));
      if (S.voidMode) return `<div class="grid2 tg">${toggleBtn('data-water="2"', 'Void', VOIDC, 'Paint void, where the game makes nothing at all')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land to fill the void again')}</div>` +
        help(S.dim === 2 ? (S.arena.free
          ? 'Void takes land away, with the game\'s own islands and End cities, and it cuts holes in the dragon\'s arena. The middle and the pillars always stay. The eraser puts it back to normal.'
          : 'Void takes land away, with the game\'s own islands and End cities. The dragon\'s island stays, unless you set the ground of the Dragon arena to "As I paint it". The eraser puts it back to normal.')
          : 'Void leaves nothing at all. The land around it ends like a floating island, with a rocky underside. The eraser puts it back to normal.');
      if (nether()) return `<div class="grid2 tg">${toggleBtn('data-water="1"', 'Lava', LAVA, 'Paint lakes and the lava sea, level with Y ' + (S.sea - 1))}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land, and it comes up out of the lava')}
        ${toggleBtn('data-water="4"', 'Dry', DRY, 'Ground below the lava sea stays dry here, and the lava doesn\'t pour in')}</div>
        <div class="lbl">Fill tool</div><div class="grid2 tg">${toggleBtn('data-basin="false"', 'Area', 0xF4E8D2, 'Fill paints the connected area of the same paint')}${toggleBtn('data-basin="true"', 'Basin', LAVA, "Fill pours lava into all connected painted ground below the level of the lava sea")}</div>` +
        help('Water boils away in the Nether, so the seas and lakes are lava. Lava digs its own bed, Land brings the ground back up, and Dry keeps low ground empty.');
      return `<div class="grid2 tg">${toggleBtn('data-water="1"', 'Water', WATER, 'Paint lakes and seas')}${toggleBtn('data-water="0"', 'Land', LAND, 'Paint land, and it comes up out of the water')}
        ${toggleBtn('data-water="3"', 'Lava', LAVA, 'Paint lakes and seas of lava, on a bed of basalt. On high ground, like in a crater, you get a pool that\'s level with the rim')}
        ${toggleBtn('data-water="4"', 'Dry', DRY, 'Ground below sea level stays dry here, and the sea doesn\'t pour in')}</div>
        <div class="lbl">Fill tool</div><div class="grid2 tg">${toggleBtn('data-basin="false"', 'Area', 0xF4E8D2, 'Fill paints the connected area of the same paint')}${toggleBtn('data-basin="true"', 'Basin', WATER, 'Fill pours water (or lava) into all connected painted ground below sea level')}</div>` +
        help('Water and lava dig their own bed below sea level, and Land brings the ground back up. Dry keeps low ground empty. Leave a rim of land where it meets the sea. Void has its own layer.');
    case V.TREES:
      return `<div class="swrow"><i class="sw" id="trSw"></i><span class="val" id="trV"></span></div>${slider('tr', 0, MAX_TREE, 100, S.tree, "0% to 300% of the biome's own trees")}
        <div class="grid3 presets3">${[[0, 'None'], [1000, '100%'], [3000, 'Lush']].map(([v, l]) => sbtn(`data-tree="${v}"`, l, v / 10 + '%')).join('')}</div>` +
        help("More or fewer of the trees a biome has, also the ones from mods. The eraser puts it back to normal.");
    case V.ORES: case V.CAVES: case V.CAVE_SIZE: case V.CAVERNS: case V.CHASMS: return amountPanel();
    case V.CLIFFS: return S.sculptMode ? sculptPanel() : cliffPanel(pw);
    case V.FROST:
      return `<div class="stack tg">${[[1, 'Frost', 'A snow cover on the ground and the trees, and ice on still water'], [2, 'Deep snow', 'Deep snow (2 to 5 layers) and ice'],
        [0, 'Thaw', 'No snow or ice at all, even in a snowy biome']].map(([v, l, tip]) => toggleBtn(`data-frost="${v}"`, l, frostColor(v), tip)).join('')}</div>` +
        help('Frost and deep snow work in any biome, also in warm ones. The snow is put there when the world is made. Thaw takes snow and ice away from cold biomes. The eraser puts back what the biome normally has.');
    case V.COVER_DEPTH:
      return `<div class="swrow"><i class="sw" id="cdSw"></i><span class="val" id="cdV"></span></div>${slider('cd', 1, 16, 1, S.coverDepth, '1 to 16 blocks')}
        <div class="grid3 tg presets3">${[[1, 'Thin'], [4, 'Normal'], [10, 'Deep']].map(([v, l]) => toggleBtn(`data-cover="${v}"`, l, coverColor(v), v + (v === 1 ? ' block' : ' blocks'))).join('')}</div>` +
        help('How many blocks deep the top layer goes, like dirt under the grass, or sand, or a ground block you painted. With thin soil you see rock right below it. The eraser puts it back to normal.');
    case V.TREE_TYPE:
      return `<input class="search" id="q" placeholder="Search..." value="${esc(ui.treeQuery)}"><div class="list" id="list"></div>` +
        help("Swaps the trees of a biome for this one. How many there are still depends on Tree density, and a biome without trees stays without. The eraser puts back the biome's own.");
    case V.SHORE:
      return `<div class="shorelist">${SHORES.slice(1).map(([n, c, tip], k) => toggleBtn(`data-shore="${k + 1}"`, n, c, tip)).join('')}</div>${whole()}
        <button id="autoShores" title="Gives every coast you haven't painted a kind that fits the land: sand where it's low, stones where it's cold, cliffs where it's high. Ctrl+Z undoes it">Auto shores</button>` +
        help('Paint along the waterline. It changes the land behind it and the seabed in front of it. The eraser gives you a natural coast again.');
    case V.ROADS: return roadsPanel(pw);
    case V.REGIONS: return regionPanel(pw);
  }
  return '';
}

const FROM_BIOMES_TIP = 'Gives land without a painted height one that fits its biome, so mountains go up and plains roll a little. Click again for another shape. Ctrl+Z undoes it';
function biomePanel(pw) {
  const edges = 'Edges: ' + S.biomeEdgesLabel.toLowerCase(), roomy = Math.round($('right').offsetHeight / G) >= 200;
  let h = `<input class="search" id="q" placeholder="Search..." value="${esc(ui.biomeQuery)}"><div class="list" id="list"></div>
    <div id="autoBox" class="autobox"${S.biomeId === AUTO_ID ? '' : ' hidden'}><button id="climate" title="Which biomes Auto uses for low land, hills and high land (click for the next)"></button>
      <div class="hl" id="snV"></div>${slider('sn', 20, 250, 1, S.snowline, 'From this height up, Auto uses snowy slopes and peaks')}</div>
    <div class="grid2 pair"><button id="bNew" title="Make your own biome, with its own colours, sky, trees, flowers and ground">+ New</button><button id="bEdit">Edit</button></div>`;
  if (roomy) h += whole();
  if (S.sky) return h + `<button id="fromBiomes" title="${esc(FROM_BIOMES_TIP)}"><span class="t">Heights from biomes</span></button>`;
  return h + buttonPair(pw, ['id="climGrad"', 'Climate...', 'Make the map go from hot to cold, with biomes that fit. Straight across, or with a hot or cold middle'],
    ['id="bEdges"', edges, 'How two biomes meet: Sharp (on the line you painted), Natural (a small wobble), Wavy (winding borders) or Blended (patches of both)']);
}

/** Strength, erosion and (with Flatten) which way it works: the shaping tools' settings (PainterScreen.shapingRows). */
function shapingRows() {
  let h = '';
  if (S.tool === T.FLATTEN) h += `<div class="grid3 flat">${[['Level', 'Fill the hollows and cut off the bumps'], ['Raise', 'Only fill the hollows, and leave the bumps'],
    ['Lower', 'Only cut off the bumps, and leave the hollows']].map(([l, tip], i) => sbtn(`data-set="flatten" data-v="${i}" data-flat="${i}"`, l, tip)).join('')}</div>`;
  h += setting('st', 1, 16, 1, 'Strength: how many blocks each dab of Raise, Lower or Flatten moves', 'strength');
  if (!S.second) h += setting('er', 1, MAX_EROSION, 1, 'How much it rains. More rain makes deeper gullies', 'erosion');
  return h;
}
function heightPanel(pw) {
  return `<div class="hrow"><span class="val" id="hY"></span><span class="soft" id="hSea"></span></div>
    ${slider('hS', S.bottomFor, S.topFor, 1, S.heightPaint, 'The height that Brush and Fill paint, up to the height limit (you set that in Map & edges)')}
    ${nudge('data-dh')}${shapingRows()}${whole()}` +
    buttonPair(pw, ['id="erAll"', 'Erode all', 'Erode all painted height at once (one undo step)'], ['id="fromBiomes"', 'From biomes', FROM_BIOMES_TIP]) +
    help(S.dim === 2 ? 'Brush where you want land to float. The height is its top. Raise, Lower, Smooth and Erode shape it, and the eraser removes it.'
      : 'The brush sets an exact height. Raise, Lower, Smooth and Erode shape it from there. Land you don\'t paint is left to Minecraft.');
}
/** Island tops, their thickness, the Nether's roof and the End's land depth (PainterScreen.islandShapePanel). */
function islandPanel() {
  const roof = !S.sky && S.second && nether(), thick = S.thickness && !roof;
  return `<div class="val" id="iV"></div>${slider('iS', S.bottomFor, S.topFor, 1, S.heightPaint, roof ? 'How high the roof is that Brush and Fill paint'
    : thick ? 'How deep the Brush and Fill make ' + (S.sky ? 'islands' : 'land') + ' hang' : 'How high the top of the island is that Brush and Fill paint')}${nudge('data-di')}${shapingRows()}` +
    (thick || roof ? '' : whole() + '<button id="erAll" title="Erode all island tops at once (one undo step)">Erode all</button>') +
    help(roof ? 'The roof hangs at about Y 106 if you don\'t paint it. Paint it low for tunnels or high for big halls. If you paint it down to the floor, you get a wall of solid rock. The bedrock on top always stays.'
      : thick && !S.sky ? 'Thin land is a flat raft, and thick land ends in a rocky cone. If you don\'t paint it, it\'s 40 blocks.'
      : thick ? 'A thin island is a flat raft, and a thick one ends in a rocky cone. If you don\'t paint it, it\'s 40 blocks.'
      : 'Brush where you want an island. The height is its top. Use Raise for a mountain on it, Lower for a valley, and the eraser to remove it.');
}

function amountPanel() {
  const v = S.view;
  const presets = v === V.CAVE_SIZE ? [[400, 'Small'], [1000, '100%'], [2500, 'Huge']] : v === V.CAVERNS ? [[500, 'Few'], [1000, 'Some'], [3000, 'Vast']]
    : v === V.CHASMS ? [[500, 'Few'], [1000, 'Some'], [3000, 'Many']] : [[0, 'None'], [1000, '100%'], [3000, v === V.ORES ? 'Rich' : 'Many']];
  let h = `<div class="swrow"><i class="sw" id="amSw"></i><span class="val" id="amV"></span></div>
    ${slider('am', 0, MAX_UNDER, 250, amount(), '0% to 400% of normal, in steps of 25%')}
    <div class="grid3 presets3">${presets.map(([pv, l]) => sbtn(`data-amount="${pv}"`, l, pv / 10 + '%')).join('')}</div>`;
  if (v === V.ORES && S.sky) h += `<div class="lbl">Which ores</div><div class="grid2 mix">
    ${sbtn('data-mix="false"', 'By height', 'Islands get the ores you\'d normally find at that height, so mostly coal, iron and copper')}
    ${sbtn('data-mix="true"', 'Full mix', 'Islands get every ore, with the deep ones (diamonds, redstone, gold) near the underside')}</div>`;
  const hint = v === V.ORES ? (S.sky ? (S.oreMix ? 'How much ore there is in the islands, also from mods. With Full mix every island has every ore, with the deepest ones near the underside. The eraser puts it back to normal.'
    : 'How much ore there is in the islands, also from mods. With By height each ore stays at its usual height, so high islands mostly get coal, iron and copper. The eraser puts it back to normal.')
    : 'How much ore there is underground. It counts for every ore, also from mods, and for the big copper and iron veins. Each ore stays at its usual depth. The eraser puts it back to normal.')
    : v === V.CAVERNS ? "Huge halls between Y -50 and 28, tens of blocks wide and high, below the game's own caves. At 100% you get some, and with more they join up into one big open space. The eraser takes them away."
    : v === V.CHASMS ? 'Long cracks, a few blocks wide, that are open at the surface and drop 30 to 100 blocks. 100% gives you a few and 300% as many as there can be. The eraser takes them away.'
    : v === V.CAVES ? (S.sky ? 'How many caves there are in the islands. They stay well inside the rock, so they don\'t open at the top or the underside. The eraser puts it back to normal.'
      : "How many caves there are underground. Fewer fills in the game's caves, more adds tunnels and caverns. It doesn't touch the surface. The eraser puts it back to normal.")
      : (S.sky ? "How wide the caves in the islands are. The eraser puts it back to normal." : "How wide the caves are. Small squeezes the game's caves into narrow cracks, and huge opens them up into wide halls. The eraser puts it back to normal.");
  return h + help(hint);
}

/** Cliffs: how steep for painting cliffs; Arches: the arch settings, for the next arch or the selected one. */
function cliffPanel(pw) {
  if (!S.archMode) return `<div class="swrow"><i class="sw" id="clSw"></i><span class="val" id="clV"></span></div>
    ${slider('cl', 0, 1000, 1, S.cliff, '10% (gentle steps) to 100% (sheer walls with overhangs)')}
    <div class="grid3 presets3">${[[300, 'Gentle'], [650, 'Steep'], [1000, 'Sheer']].map(([v, l]) => sbtn(`data-cliff="${v}"`, l, v / 10 + '%')).join('')}</div>` +
    help('Paint over a slope and it goes up in rock steps of 9 to 17 blocks. A higher % is steeper, and from 20% up the steps hang over a bit. Flat ground stays flat. The eraser takes the cliffs away.');
  const bw = Math.floor((pw - 12 - 4) / 2), full = ARCH_BLOCKS.every(([, n]) => textW(n) <= bw - 18);
  let h = `<div class="lbl">${S.archSelected ? 'Selected arch' : 'New arch'}</div>
    <div class="hl" id="arV"></div>${slider('ar', 6, 120, 1, S.archRise, "How high the middle of the arch is above the ground")}
    <div class="hl" id="atV"></div>${slider('at', 3, 24, 1, S.archThickness, 'How thick the rock is at the top (the legs are thicker)')}
    <div class="grid2 tg arches">${ARCH_BLOCKS.map(([id, n]) => toggleBtn(`data-arch="${id}"`, full ? n : SHORT[n] || n, archColor(id), 'Arch made of ' + n.toLowerCase())).join('')}</div>`;
  if (S.archSelected) h += `<button id="archRemove" class="small14" title="Delete this arch (Ctrl+Z brings it back)">Remove arch</button>`;
  return h + help('Drag from one foot to the other (12 to 400 blocks). Click an arch to change it, or use the eraser to remove it. The legs always reach the ground, wherever they end up.');
}
function archColor(id) {
  return { 'minecraft:sandstone': 0xE3D39A, 'minecraft:red_sandstone': 0xC0662A, 'minecraft:terracotta': 0x9A5A41, 'minecraft:deepslate': 0x4D4D52, 'minecraft:calcite': 0xE6E6E0 }[id] ?? 0x8F8F8F;
}

const searchList = (q, cls) => `<input class="search" id="q" placeholder="Search..." value="${esc(q || '')}"><div class="list${cls ? ' ' + cls : ''}" id="list"></div>`;
const chestsBtn = (none, tip) => `<button id="chests" title="${esc(tip)}">${esc('Chests: ' + (lootNow() ? E.lootName(lootNow()) : none))}</button>`;
/** The loot tables for the village, building or structure in hand or picked (PainterScreen.lootPanel). */
function lootPanel() {
  const village = S.roadsMode === 2, building = !village && S.lootOfBuilding;
  return `<div class="cnt soft">Chest loot</div>${searchList(ui.lootQuery)}
    <button id="lootMine" title="Make your own loot tables, or change what the game's hold in the whole world">My tables...</button>
    <button id="lootBack" title="${village ? 'Back to the village' : building ? 'Back to the building' : 'Back to the structure'}">Back</button>`;
}
/** Roads, for drawing (Road, Route) or for the one picked with Change road (PlacePanels.roadPanel). */
function roadPanel() {
  const sel = S.tool === T.RESTYLE ? S.pickedRoad : null;
  if (S.tool === T.RESTYLE && !sel) return help('Click a road on the map to change its style or its width. Drag a node to bend it.');
  const all = S.roads + S.rivers + S.lavaRivers;
  let h = `<div class="val" id="rdV"></div>${slider('rd', 1, ROAD_MAX, 1, sel ? sel.width : S.roadWidth)}`;
  if (!sel) {
    h += snapToggle();
    if (S.tool !== T.ROUTE) h += toggleBtn('id="hairT"', S.switchbacks ? 'Hairpins: on' : 'Hairpins: off', ACCENT, 'A road that goes straight up a steep slope gets hairpin bends (1 in 8 at most). The gentle parts stay the way you drew them. If a hill is too steep to climb, the road gets a tunnel.', S.switchbacks);
  }
  h += `<button id="styleEdit" title="Make your own style, with your own paving, lamps, hedges, trees, bridges and tunnels">Edit style</button>`;
  if (sel) h += `<button id="styleAll"${all > 1 ? '' : ' disabled'} title="Gives every road here this style. They keep their widths. Ctrl+Z takes it back">Use for all roads</button>
    <button id="roadRemove" title="Delete this road (Ctrl+Z brings it back)">Remove</button>`;
  else h += `<button id="connect" title="Makes roads between all your villages. They go around mountains, and over a bridge where that's shorter">Connect villages</button>`;
  return h + `<div class="lbl">Style</div>` + searchList(ui.roadQuery);
}
/** The width of a river that is there already (PlacePanels.riverPanel). */
function riverRestylePanel() {
  const sel = S.pickedRoad;
  if (!sel || !sel.river) return help('Click a river on the map to change its width. Drag a node to bend it.');
  return `<div class="val">${sel.width} blocks</div>${slider('rw', 3, ROAD_MAX, 1, sel.width)}
    <button id="roadRemove" title="Delete this river (Ctrl+Z brings it back)">Remove</button>` + help('How wide it is at the source. It gets wider on the way down.');
}
/** Villages: the game's or your own, then the settings of the next one or the picked one (PlacePanels.villagePanel). */
function villagePanel(pw) {
  const v = S.village, bw = Math.floor((pw - 16) / 2);
  let h = `<div class="cnt soft">${S.villages} placed</div><div class="grid2 tabs">${sbtn('data-vown="false"', 'Game', 'The villages of the game and your mods, just as they build them')}${sbtn('data-vown="true"', 'Own', 'Your own villages. You choose the houses, the streets, the wall and who lives there')}</div>`;
  if (!S.villageOwn) {
    h += searchList(ui.villageQuery, 'vlist') + chestsBtn('as usual', 'What\'s in all chests of this village, instead of the usual loot. Pick a table you made, or one from the game or a mod');
    if (v.picked) h += `<button id="vRemove" title="Delete it (Ctrl+Z brings it back)">Remove</button>`;
    return h + help(S.sky ? 'Click on an island to place a village there. The island has to be about 200 blocks across. Click a village to change it, or drag it to move it.'
      : 'Click the map to place a village. Click one to change it, drag it to move it, or use the eraser to remove it.');
  }
  h += searchList(ui.villageQuery, 'vlist') + `<button id="vEdit"${v.hasType ? '' : ' disabled'} title="Open the village maker, where you choose the houses, the streets, the wall and the people">Edit houses</button>`;
  const widest = Math.max(...LAYOUTS.map(([l]) => textW(l) + 6)), per = Math.max(1, Math.min(3, Math.floor((pw - 10) / (widest + 2))));
  h += `<div class="vlay" style="--per:${per}">${LAYOUTS.map(([l, tip], i) => sbtn(`data-vlayout="${i}"`, l, tip)).join('')}</div>
    <div class="hl" id="vhV"></div><input type="range" id="vh" min="0" max="1000" step="1" value="${Math.round(houseSlider(v.houses) * 1000)}" title="How many houses, as far as the land has room: a hamlet of 1 to a town of ${MAX_HOUSES}">
    <div class="hl" id="vgV"></div>${slider('vg', 0, MAX_GAP, 1, v.gap, 'How much room there is between the houses')}` +
    chestsBtn('as usual', 'What\'s in the chests of all its houses, instead of the usual loot. Pick a table you made, or one from the game or a mod');
  if (v.own) h += `<button id="vVariation" title="The same village laid out in another way">Another variation</button>
    <button id="vApart"${v.fit > 0 ? '' : ' disabled'} title="Its houses become buildings and its streets become roads, so you can move, turn and swap each one. It isn't a village any more then, so it has no wall or villagers of its own">Take apart</button>
    <button id="vRemove" title="Delete it (Ctrl+Z brings it back)">Remove</button>`;
  return h + help(v.own && v.planEmpty ? v.layout === 4 ? 'No house fits here. For this layout you need a road that goes past the marker.' : 'No house fits here. It\'s too steep, too wet or too full.'
    : !v.own ? 'Pick a village to start with, then click the map. The houses will stand where you see them on the map.' : 'The houses will stand where you see them on the map. Drag the village to move it.');
}
/** Scatter many's rows: the dimension's structures, or the own buildings that can be used (ScatterPanel.draw). */
function scatterRows() {
  return S.structureGameTab ? dimList('structures').map(([id, n, c]) => [id, n, c])
    : JSON.parse(E.buildings()).filter(b => !b.bad).map(b => [b.id, b.name, b.color]);
}
function scatterShown() {
  const qq = (S.structureGameTab ? ui.structureQuery || '' : ui.buildingQuery || '').trim().toLowerCase();
  const rows = scatterRows();
  return qq ? rows.filter(([id, n]) => n.toLowerCase().includes(qq) || id.includes(qq)) : rows;
}
/** Scatter many: tick what to spread, how dense, then Scatter (ScatterPanel). */
function scatterPanel(pw) {
  const game = S.structureGameTab, half = Math.floor((pw - 16) / 2);
  return `<div class="cnt soft" id="scN"></div><div class="grid2 tabs">${sbtn('data-stab="false"', 'Buildings', 'Your own buildings: .nbt, .schem and .litematic files')}${sbtn('data-stab="true"', 'Game', 'Structures from the game, like villages, temples and ruins')}</div>
    ${searchList(game ? ui.structureQuery : ui.buildingQuery, 'ticks')}
    <div class="grid2"><button id="scAll" title="Tick everything in the list (with a search: only what it found)">All</button><button id="scNone" title="Untick everything in the list (with a search: only what it found)">None</button></div>
    <div class="hl" id="scV"></div><input type="range" id="scS" min="0" max="1000" step="1" value="${S.scatterSlider}" title="How many you get. Move it to the right for more. The game itself builds about 1 per 400 x 400 blocks. Big ones need more room, so you may get fewer of those">
    ${game ? toggleBtn('id="scBiomes"', 'Match biomes', 0x8FB36A, 'If it\'s on, a structure only goes where the game or its mod would put it, so igloos go in the snow. If it\'s off, anything can go anywhere, but ships and sea ruins stay in the water', S.scatterBiomes) : ''}
    <button id="scGo" class="go"></button>
    <div class="grid2"><button id="scShuffle" title="Take the last scatter away and try again with the settings above. If you moved or changed one, it stays">Shuffle</button><button id="scClear" title="Take the last scatter away. If you moved or changed one, it stays">Clear</button></div>
    <button id="scBack" title="Back to placing them one by one">Back</button>` + help(S.scatterHelp);
}
function fillTicks() {
  const list = $('list'); if (!list || !list.classList.contains('ticks')) return false;
  const rows = scatterShown(), all = scatterRows(), on = E.scatterTicked(all.map(r => r[0]).join('\n'));
  const tick = {}; all.forEach((r, i) => { tick[r[0]] = on[i] === '1'; });
  const key = JSON.stringify([rows.map(r => r[0]), on]);
  if (list.dataset.k !== key) {
    list.dataset.k = key;
    list.innerHTML = rows.length ? rows.map(([id, n, c]) => `<button class="row tick${tick[id] ? ' on' : ''}" data-tick="${esc(id)}" title="${esc(id)}"><i class="box"></i>` +
      `<i class="sw" style="background:${hex(c)}"></i><span class="t">${esc(n)}</span></button>`).join('') : '<div class="soft empty">Nothing found</div>';
  }
  const n = all.filter(r => tick[r[0]]).length, pw = Math.round($('right').offsetWidth / G);
  let count = n + ' ticked'; if (textW(count) > pw - 18 - textW('Structures')) count = String(n);
  bind('scN', count);
  const sp = S.scatterSpacing; let every = '1 per ' + sp + ' x ' + sp + ' blocks';
  if (textW(every) > pw - 12) every = '1 per ' + sp + ' x ' + sp; if (textW(every) > pw - 12) every = 'Every ' + sp;
  bind('scV', every);
  const go = $('scGo'); if (go) { go.textContent = 'Scatter'; go.disabled = !n; go.title = !n ? 'Tick at least one in the list'
    : 'Spread the ticked ones over ' + (S.sky ? 'the islands' : 'the painted land') + '. They keep off roads, rivers, villages and each other. Ctrl+Z undoes it'; }
  const sh = $('scShuffle'); if (sh) sh.disabled = !S.scatterLeft || !n;
  const cl = $('scClear'); if (cl) cl.disabled = !S.scatterLeft;
  for (const id of ['scAll', 'scNone']) { const b = $(id); if (b) b.disabled = !rows.length; }
  const bb = $('scBiomes'); if (bb) bb.classList.toggle('on', S.scatterBiomes);
  return true;
}

/** The dragon fight of the End (PainterScreen.arenaPanel). */
function arenaPanel(pw) {
  const a = S.arena, iw = pw - 12, crystals = a.crystals + (a.crystals === 1 ? ' crystal' : ' crystals'), caged = ', ' + a.caged + ' caged';
  return `<div class="val">${esc(a.label)}</div><div class="soft">${a.pillars + (a.pillars === 1 ? ' pillar' : ' pillars')}</div>
    <div class="soft">${esc(textW(crystals + caged) <= iw ? crystals + caged : crystals)}</div><div class="soft">${esc(a.ground)}</div>
    <button id="arenaChange" title="Move, add or remove pillars, or start with a ready-made arena">Change</button>
    ${a.set ? '<button id="arenaRemove" title="Back to the game\'s own arena">Remove</button>' : ''}` +
    help('Click the map or press Change to set up the fight. If you call the dragon back, these pillars come up again.');
}
/** The 3D sculpting row: a way into the 3D view, and what there is so far (PainterScreen.sculptPanel). */
function sculptPanel() {
  const n = S.sculpts;
  return `<button id="sculptOpen" class="first18" title="Sculpt in the 3D view, around the middle of the map view">Open 3D view</button>
    <div class="val">${n === 0 ? 'Nothing yet' : n === 1 ? '1 shape' : n + ' shapes'}</div>
    ${n ? '<button id="sculptClear" title="Take all sculpting away (Ctrl+Z brings it back)">Remove all</button>' : ''}` +
    help('Click the map to open the 3D view there. You can carve caves and tunnels, or build hills, pillars and rock bridges. The world gets exactly the shapes you see.');
}

function roadsPanel(pw) {
  if (S.lootPicker && (S.roadsMode === 2 || S.roadsMode === 5)) return lootPanel();
  switch (S.roadsMode) {
    case 6: return arenaPanel(pw);
    case 5: return S.scatterOpen ? scatterPanel(pw) : structurePanel(pw);
    case 4: {
      const sel = S.selection;
      let h = '';
      if (sel) h += `<div class="lbl">${sel.kind === 'village' ? 'Village name' : sel.kind === 'river' ? 'River name' : 'Road name'}</div>
        <div class="namebox"><input id="nameIn" maxlength="24" placeholder="Type a name"><button id="dice" class="dice18" title="A random name"><i></i></button></div>`;
      const sbw = Math.max(textW('Off') + 10, Math.floor((pw - 12 - textW('Signposts') - 6) / 2)); // as in game
      h += `<div class="signs" style="--sbw:${sbw * G}px"><span>Signposts</span>
        <button data-sign="true" title="Signposts at road junctions and village entrances that point the way to your villages">On</button>
        <button data-sign="false" title="No signposts in the world">Off</button></div>
        <button id="namesBtn" title="See the words that random names are made of, and add or remove some">Name parts...</button>`;
      return h + help(!sel ? 'Click a road, river or village on the map to name it. New villages get a random name, and the dice gives you another one.'
        : sel.kind === 'village' ? 'You\'ll see it on the map, on signposts, and as a title when a player walks in.'
          : sel.kind === 'river' ? 'You\'ll only see it on the map.' : 'You\'ll see it on the map, on signposts, and above the hotbar when a player steps onto the road.');
    }
    case 3: return `<div class="val" id="spV"></div>${S.spawn ? '<button id="spRemove" class="small14" title="Back to the automatic spawn">Remove</button>' : ''}` +
      help(S.sky ? 'Click on an island and players start on top of it, on the nearest safe block.'
        : !S.spawn ? 'Click where you want players to start. If you don\'t, they start on painted land near the middle.'
          : 'Click somewhere else to move it. Players start on the nearest safe block, never in water or in a tree.');
    case 2: return villagePanel(pw);
    case 1: {
      if (S.tool === T.RESTYLE) return riverRestylePanel();
      const lava = S.lavaRiver, how = S.freehand ? 'Drag from the source ' + (lava ? 'downhill' : 'to the sea') + '. The line is smoothed when you let go.'
        : 'Click from the source ' + (lava ? 'downhill' : 'to the sea') + ', double-click or Enter to finish.';
      return (nether() ? '' : `<div class="grid2 rkind">${[['false', 'Water', RIVER, 'A normal river that runs downhill to the sea or into another river'],
        ['true', 'Lava', LAVA, 'A river of lava that runs downhill between banks of scorched rock. No trees, villages or bridges near it']].map(([v, l, c, tip]) =>
        `<button data-lava="${v}" title="${esc(tip)}"><i class="sw" style="background:${hex(c)}"></i><span class="t">${l}</span></button>`).join('')}</div>`) + `
        <div class="lbl">${lava ? 'Lava width' : 'River width'}</div><div class="val" id="rwV"></div>${slider('rw', 3, ROAD_MAX, 1, S.riverWidth)}${snapToggle()}<div class="soft" id="rvN"></div>` +
        help(lava ? how + ' The lava runs down the slope between banks of scorched rock. Nothing grows next to it, roads stop at it and villages keep away. End it on another lava river to join them.'
          : S.sky ? how + ' It runs downhill across the island and falls off the edge.'
            : how + ' End it on another river and it flows into it. ' + (S.freehand ? 'Start on a node to branch off it (Click points moves nodes).' : 'Drag a node to move it.') + ' Eraser removes one.');
    }
    default: return roadPanel();
  }
}
const snapToggle = () => toggleBtn('id="snapT"', S.snap ? 'Snap to nodes' : 'Snapping off', ACCENT, 'Lines snap to bends, to other lines (you get a junction there), to villages and to the spawn point. N switches it; hold Alt to skip it once', S.snap);

/** Structures: your own buildings or the game's structures to place, then the settings of the next one or the picked one. */
function structurePanel(pw) {
  const game = S.structureGameTab, sel = S.placeSel, building = sel ? sel.building : !game, tight = isTight();
  const hlp = tight ? 'Click the map to place it. Drag one to move it, and use the eraser to remove it.' : game
    ? 'Click the map to place it. The game builds it right there, whatever the biome is. Drag one to move it, click one to change it, and use the eraser to remove it.'
    : 'Click the map to place it. Add .nbt, .schem or .litematic files (or drop them on this page) to keep them in your library. Drag one to move it, click one to change it, the eraser removes one.';
  let h = `<div class="grid2 tabs">${sbtn('data-stab="false"', 'Buildings', 'Your own buildings: .nbt, .schem and .litematic files')}${sbtn('data-stab="true"', 'Game', 'Structures from the game, like villages, temples and ruins')}</div>
    <input class="search" id="q" placeholder="Search..." value="${esc(game ? ui.structureQuery || '' : ui.buildingQuery || '')}"><div class="list" id="list"></div>`;
  // Stacked when the two do not fit side by side (the game's own panel has one Open folder button here).
  if (!game) h += buttonPair(pw, ['id="bAdd"', 'Add files...', 'Your building library, kept in this browser: add .nbt, .schem or .litematic files (or drop them on this page)'],
    ['id="bDel"', 'Delete', 'Take the picked building file out of your library (buildings already placed stay in the painting)']);
  else h += `<button id="rsCycle" title="${esc(randomTip(S.randomStructures) + '. Click for the next choice (also under Map & edges)')}">${esc(randomOnes(pw))}</button>`;
  h = h.replace('<div class="list" id="list"></div>', `<div class="list" id="list"></div><button id="scatterOpen" title="${game ? 'Spread lots of structures over the map. You choose which ones, how many, and if they stay in their own biomes' : 'Spread lots of your buildings over the map. You choose which ones and how many'}">Scatter many</button>`);
  h += `<div class="lbl">${sel ? 'Selected' : 'Next one'}</div>
    <button id="pTurn" title="${building ? 'Turn it a quarter clockwise' : 'Turn it a quarter clockwise (structures that pick their own turn may ignore it)'}"></button>`;
  if (building) h += `<div class="grid2 tg">${toggleBtn('id="pMirror"', 'Mirror', ACCENT, 'Flip it front to back', S.placeMirror)}${toggleBtn('id="pLevel"', 'Level', 0x8FB36A, 'Make the ground under it flat, blended into the land around it (off: it stands on the land as it is)', S.placeFlatten)}</div>
    <div class="hl" id="plV"></div>${slider('pl', -32, 32, 1, S.placeLift, 'Raise it, or sink it into the ground, for a cellar or a ship in the sand')}`;
  h += chestsBtn(building ? 'as saved' : 'as usual', building ? 'What\'s in its chests, barrels and shulker boxes. Pick a table you made, or one from the game or a mod. Chests that already have something in them keep that'
    : 'What\'s in all its chests, instead of the usual loot. Pick a table you made, or one from the game or a mod');
  if (sel) h += `<button id="pRemove" title="Delete it (Ctrl+Z brings it back)">Remove</button>`;
  return h + help(hlp);
}

// ---- the set-up pages ------------------------------------------------------------------------------------------------
const KIND_COLORS = [0x7FD1AE, 0x5B8FD6, 0x8FC866, 0xE3C98A, 0x9ACD6B, 0x5B8FD6, 0xA5D67B, 0xCFDBE6, 0x8C8279, 0xD87C43,
  0x3F7FD0, 0xE0642A, 0xEFDCA4, 0x3EA04A, 0x6FB4F2, 0xC9B6E8, 0xB8D4F0];
function templatesSetup(pw) {
  return `<div class="list" id="tlist"></div>
    <button id="pgBuild" class="go" title="Pick a ready-made world, change its settings while you see what happens, and build it">${textW('Settings & build...') + 4 <= pw - 12 ? 'Settings &amp; build...' : 'Build...'}</button>
    <div class="lbl">Share code</div>` + buttonPair(pw, ['id="pgCopy"', 'Copy', 'Copy this painting as a code to send to a friend'],
    ['id="pgLoad"', 'Load', 'Load the painting code you copied (Ctrl+Z brings yours back)']) +
    `<div class="lbl">Painting file</div>` + buttonPair(pw, ['id="pgSave"', 'Save file', "Download this painting as a .landpaint file. To open it in game, drop it on the painter's window (or on Saves to keep it there); this page opens it too"],
    ['id="pgOpen"', 'Open...', 'Open a .landpaint painting file, or a text file holding a share code (you can also drop one on the page)']);
}
function imagesSetup(pw) {
  let h = `<button id="sImport" title="Turn a PNG into land. A map you drew becomes biomes, a height map becomes hills and mountains, both with rivers and lakes">Import a picture...</button>` +
    help('Or drop a PNG on this page.') + '<div class="lbl">Trace</div>';
  if (!ui.trace) h += help('You can see an imported picture faintly over the map and paint along it.');
  else h += `<div class="grid2 trace">${sbtn('data-trace="false"', 'Off', 'Hide the picture (T)')}${sbtn('data-trace="true"', 'Show', 'Show ' + (ui.trace.name || 'the picture') + ' faintly over the map, to trace it by hand (T)')}</div>`;
  return h + '<div class="lbl">Export as PNG</div>' + buttonPair(pw, ['id="sExpH"', 'Heights', 'Save the heights as a grey PNG'],
    ['id="sExpB"', 'Biomes', 'Save the biomes as a coloured PNG', !S.biomes.length]);
}
const RULES = [['Vanilla', 'normal Minecraft land, blended into yours'], ['Ocean', 'endless ocean'], ['Repeat', 'your painting again and again, blended where the copies meet'],
  ['Mirror', 'your painting mirrored, so the edges always fit'], ['Void', 'nothing at all']];
function mapSetup(pw) {
  const iw = pw - 12, size = sizeText(S.w * S.bpp) + ' × ' + sizeText(S.h * S.bpp);
  return `<button id="mSize" title="How big the map is and how fine you can paint, up to 131k blocks a side">${esc(textW('Size: ' + size + '...') + 4 <= iw ? 'Size: ' + size + '...' : size)}</button>
    <div class="lbl">Outside the map</div><div class="grid2 rules">${RULES.map((r, i) => i).filter(i => !(i === 1 && S.dim === 2)).map((i, k) => `<button data-rule="${i}" title="${esc(ruleTip(i))}"${k === 4 ? ' class="span2"' : ''}>${ruleName(i)}</button>`).join('')}</div>
    <div class="lbl nw">Random structures</div><div class="grid2 rstr">${[0, 2, 1].map(i => `<button data-rs="${i}" title="${esc(randomTip(i))}"${i === 1 ? ' class="span2"' : ''}>${RANDOM_LABELS[i]}</button>`).join('')}</div>
    <div class="hl" id="egV"></div>${slider('eg', 0, 512, 1, Math.min(512, S.edge), 'How many blocks your land runs on past the edge while it blends into what\'s outside. High mountains get more room. 0 is a hard cut')}
    <div class="hl" id="hlL"></div>${slider('hl', S.minHeightLimit, S.maxY, 1, S.heightLimit, "Height limit: you can't paint land higher than this Y, and peaks round off just below it. Minecraft's own mountains go up to about Y 250. You can raise it to the build limit")}
    <div class="hl" id="smV"></div>${slider('sm', 0, 100, 1, S.smooth, 'At 0% you keep the sharp edges of your pixels, at 100% hills and coasts are nicely rounded')}
    <button id="mLoot" title="Choose what's in the chests. You make a table once and use it for one structure, one village or the whole world">${textW('Chest loot...') + 4 <= iw ? 'Chest loot...' : 'Loot...'}</button>
    <button id="mClear" class="clear" title="Erase everything and go back to Templates (Ctrl+Z brings it back)"></button>`;
}

/** As the game's Ui.fit: a button's name that is too long ends in an ellipsis instead of running out of the button. */
const RANDOM_LABELS = ['All', 'Underground only', 'None'], RANDOM_WORDS = ['all', 'underground', 'none'];
const ruleName = i => i === 1 && S.dim === 1 ? 'Lava sea' : RULES[i][0];
const ruleTip = i => 'Outside the map: ' + (i === 0 && S.dim ? "the game's own " + ['Overworld', 'Nether', 'End'][S.dim] + ', blended into yours' : i === 1 && S.dim === 1 ? 'endless lava under the roof' : RULES[i][1]);
function randomTip(r) {
  if (S.dim === 1) return 'Random structures on painted land: ' + ['everything, like in a normal Nether (fortresses, bastions, ruined portals and fossils)',
    'only fortresses and hidden things (fossils). You only get the bastions and ruined portals you place yourself',
    'only what you place yourself. Fortresses always stay, because you need blaze rods to get to the End'][r];
  if (S.dim === 2) return 'Random structures on painted land: ' + ['everything, like in a normal End, so End cities with their ships',
    'only hidden ones from other mods. You only get the End cities you place yourself', 'only what you place yourself. The way home and the gateways always stay'][r];
  return 'Random structures on painted land: ' + ['everything the game and your mods would build, like in a normal world',
    'only hidden ones (mineshafts, trial chambers, ancient cities, dungeons). On the surface you only get what you place yourself',
    'only what you place yourself. Strongholds always stay, because you need them to get to the End'][r];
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
      <div class="rcolors">${REGION_COLORS.map(c => `<button data-rcolor="${c}" title="The colour on the map, and of the name in the game" style="--c:${hex(c)}"></button>`).join('')}</div>
      <div class="rgrow"><button id="rgRules" title="Make things different in this region: structures, monsters, animals, single mobs and ores">${sel.rules ? 'Rules (' + sel.rules + ')...' : 'Rules...'}</button><button id="rgDel" title="Delete this region (Ctrl+Z brings it back)">Delete</button></div>`;
  }
  if (S.regionCount) h += `<div class="list rlist" id="rlist"></div>`;
  h += `<button id="namesBtn" title="See the words that random names are made of, and add or remove some">Name parts...</button>`;
  return h + help(!S.regionCount
    ? 'Drag around an area to make it a region, then type its name. The name pops up when a player walks in. The land itself doesn\'t change.'
    : !sel ? 'Drag around an area for a new region, or click one to change it.'
      : 'Shift-drag adds to it, Ctrl-drag cuts from it. The brush paints more of it.');
}
/** The list of regions: "+ New region", then each one; rows change in place, so typing a name keeps its box. */
function fillRegions() {
  const l = $('rlist'); if (!l) return;
  const rows = [['0', '+ New region', 0xFFFFFF, 'The brush and Fill start a new region'],
    ...S.regions.map((r, i) => [String(i + 1), r.name, r.color, r.name + (r.here ? ': change it, or paint more of it with the brush' : ': it isn\'t on this map yet, paint it with the brush')])];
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
  const level = ['sea ', 'lava ', 'lakes '][S.dim], at = 'Height Y ' + S.heightPaint, rel = S.heightPaint - S.sea, sea = rel < 0 ? level + rel : level + '+' + rel;
  bind('hY', at); bind('hSea', textW(at) + 6 + textW(sea) <= pw - 12 ? sea : '');
  for (const id of ['hS', 'iS']) { const r = $(id); if (r && (+r.min !== S.bottomFor || +r.max !== S.topFor)) { r.min = S.bottomFor; r.max = S.topFor; } }
  setVal('hS', S.heightPaint);
  setLabel('st', 'Strength ' + S.strength, S.strength); setLabel('er', 'Erosion ' + S.erosion, S.erosion);
  for (const b of document.querySelectorAll('[data-flat]')) b.classList.toggle('on', +b.dataset.flat === S.flatten);
  const roofing = !S.sky && S.second && nether();
  bind('iV', S.thickness && !roofing ? S.heightPaint + ' blocks deep' : (roofing ? 'Roof Y ' : 'Top Y ') + S.heightPaint); setVal('iS', S.heightPaint);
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
  const nr = nether() ? S.rivers + S.lavaRivers : S.lavaRiver ? S.lavaRivers : S.rivers;
  bind('rvN', nr + (S.lavaRiver ? (nr === 1 ? ' lava river' : ' lava rivers') : (nr === 1 ? ' river' : ' rivers')));
  for (const b of document.querySelectorAll('[data-lava]')) b.classList.toggle('on', (b.dataset.lava === 'true') === S.lavaRiver);
  const rdw = S.tool === T.RESTYLE && S.pickedRoad ? S.pickedRoad.width : S.roadWidth;
  bind('rdV', rdw + (rdw === 1 ? ' block' : ' blocks')); setVal('rd', rdw);
  if (S.view === V.ROADS && S.roadsMode === 2) {
    const v = S.village;
    for (const b of document.querySelectorAll('[data-vown]')) b.classList.toggle('on', (b.dataset.vown === 'true') === S.villageOwn);
    for (const b of document.querySelectorAll('[data-vlayout]')) b.classList.toggle('on', +b.dataset.vlayout === v.layout);
    bind('vhV', v.fit >= 0 && v.fit < v.houses ? v.fit + ' of ' + v.houses + ' fit' : v.houses + (v.houses === 1 ? ' house' : ' houses'));
    const vh = $('vh'); if (vh && document.activeElement !== vh) vh.value = Math.round(houseSlider(v.houses) * 1000);
    bind('vgV', v.gap + (v.gap === 1 ? ' block' : ' blocks') + ' apart'); setVal('vg', v.gap);
  }
  const ab = $('autoBox'); if (ab) ab.hidden = S.biomeId !== AUTO_ID;
  const be = $('bEdit');
  if (be) {
    const c = S.biomes.find(b => b.custom && b.id === S.biomeId);
    be.disabled = !c; be.title = c ? 'Edit ' + c.name : 'Pick one of your custom biomes to edit it';
  }
  bind('climate', 'Climate: ' + S.climateName); bind('snV', 'Snow from Y ' + (S.sea + S.snowline)); setVal('sn', S.snowline);
  // As in game: no climates in the End, a snow line only in the Overworld (the page has no mods, so no mods' biomes share).
  if ($('climate')) $('climate').hidden = S.dim === 2;
  for (const id of ['snV', 'sn']) { const e = $(id); if (e) e.hidden = S.dim !== 0; }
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
  if (!fillTicks()) for (const r of document.querySelectorAll('#list .row')) r.classList.toggle('on', r.dataset.id === selectedListId());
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
  if (nether() && !S.voidMode && v === 1) return S.water === 1 || S.water === 3 && !S.floodBasin;
  if (S.voidMode) return v === 2 ? S.water === 2 : S.water !== 2;
  return S.water === v;
}


/** The open dimension's own list of the game: biomes, trees or structures (Catalog.biomes(dimension)). */
const dimList = kind => CATALOG[kind + ['Overworld', 'Nether', 'End'][S.dim]];
const CAVE_IDS = new Set(CATALOG.contentBiomes.filter(b => b[2]).map(b => b[0]));
/** The cave biome list: the dimension's cave biomes, "No cave biome" (not on islands), own biomes, then the rest (PainterScreen.caveBiomes). */
function caveBiomeItems() {
  const own = dimList('biomes').map(([id, n]) => [id, n, biomeColor[id], '']);
  return [...own.filter(b => CAVE_IDS.has(b[0])), ...(S.sky ? [] : [['', 'No cave biome', NO_CAVE_COLOR, '']]),
    ...S.biomes.filter(b => b.custom).map(b => [b.id, b.name, b.color, 'custom']), ...own.filter(b => !CAVE_IDS.has(b[0]))];
}

/** A block's colour from above, as PainterScreen.topColor: grey for one without, purple for one this browser lacks. */
const blockTop = id => { const c = CATALOG.allBlocks[id]; return c === undefined ? 0xB04CB0 : c === 0x888888 ? 0x8F8F8F : c; };
/** The loot list: "As usual" (or "As saved" for a building), the player's tables, then the game's (PainterScreen.lootPanel). */
function lootItems() {
  const now = lootNow(), mine = JSON.parse(E.lootTables());
  const out = [['', S.roadsMode === 2 || !S.lootOfBuilding ? 'As usual' : 'As saved', 0x9A8A78, ''], ...mine.map(([id, n, c]) => [id, n, c, ''])];
  if (now && !mine.some(t => t[0] === now) && !CATALOG.loot.some(t => t[0] === now)) out.push([now, E.lootName(now), 0xF0D8C0, '']);
  return [...out, ...CATALOG.loot.map(([id, n, c]) => [id, n, c, ''])];
}
const lootNow = () => S.roadsMode === 2 ? S.villageLoot : S.lootOfBuilding ? S.placeLoot : S.structureLoot;
const selectedListId = () => S.view === V.FLOOR ? S.blockId : S.view === V.ROADS ? (S.lootPicker ? lootNow() : S.roadsMode === 2 ? (S.villageOwn ? S.village.typeRow : S.village.game)
  : S.roadsMode === 5 ? (S.structureGameTab ? S.nextStructure : S.nextBuilding) : S.pickedRoad ? S.pickedRoad.row : S.roadRow)
  : S.view === V.TREE_TYPE ? S.treeType : S.view === V.CAVE_BIOME ? S.caveBiome : S.biomeId;

/** The entry lists of the panel (PainterScreen.entryList): rows 12 high, swatch, name, and a mod's name where there is room. */
function fillList() {
  const tl = $('tlist');
  if (tl) { // Set up > Templates: the kinds, as long as fits (4 rows at least)
    const kinds = tplInit().kinds.map((k, i) => [k, i]).filter(([k]) => k.dim === S.dim);
    tl.style.flex = `0 1 ${kinds.length * 12 * G}px`;
    tl.innerHTML = kinds.map(([k, i], n) => `<button class="row${i === ui.kind ? ' on' : ''}" data-tkind="${i}" title="${esc('template:' + k.title + ' ' + k.description)}">` +
      `<i class="sw" style="background:${hex(KIND_COLORS[n % KIND_COLORS.length])}"></i><span class="t">${esc(k.title)}</span></button>`).join('');
    return;
  }
  if (fillTicks()) return;
  const list = $('list'); if (!list) return;
  let items, q;
  if (S.view === V.BIOMES) {
    q = ui.biomeQuery;
    const custom = S.biomes.filter(b => b.custom).map(b => [b.id, b.name, b.color, 'custom']);
    const known = new Set([...CATALOG.biomesOverworld, ...CATALOG.biomesNether, ...CATALOG.biomesEnd].map(b => b[0]));
    const modded = S.biomes.filter(b => !b.custom && !known.has(b.id)).map(b => [b.id, b.name, b.color, b.id.split(':')[0]]);
    items = [[AUTO_ID, 'Auto (by height)', biomeColor[AUTO_ID], ''], ...custom, ...dimList('biomes').map(([id, n]) => [id, n, biomeColor[id], '']), ...modded];
  } else if (S.view === V.CAVE_BIOME) {
    q = ui.caveQuery; items = caveBiomeItems();
  } else if (S.view === V.FLOOR) {
    q = ui.blockQuery; items = CATALOG.ground.map(([id, n, c]) => [id, n, c, '']);
  } else if (S.view === V.TREE_TYPE) {
    q = ui.treeQuery; items = dimList('trees').map(([id, n]) => [id, n, treeTypeColor(id), id.startsWith('minecraft:') ? '' : id.split(':')[0]]);
  } else if (S.roadsMode === 5 && S.structureGameTab) {
    q = ui.structureQuery || ''; items = dimList('structures').map(([id, n, c]) => [id, n, c, '']);
  } else if (S.roadsMode === 5) {
    q = ui.buildingQuery || ''; items = JSON.parse(E.buildings()).map(b => [b.id, b.name, b.color, '', b.file]);
  } else if (S.view === V.ROADS && S.lootPicker) {
    q = ui.lootQuery; items = lootItems();
  } else if (S.view === V.ROADS && S.roadsMode === 2) {
    q = ui.villageQuery;
    items = S.villageOwn ? [...JSON.parse(E.villageTypes()).map(([id, n, c]) => [id, n, c, '']), ...CATALOG.villages.map(([id, n, c]) => [id, n, c, ''])]
      : [['', 'Suits the biome', 0x9ACD6B, ''], ...CATALOG.villages.map(([id, n, c]) => [id, n, c, '']), ['none', 'Only a name', 0xFFE9A8, '']];
  } else {
    q = ui.roadQuery;
    const paving = ROAD_BLOCKS[S.dim];
    items = [...JSON.parse(E.roadStyles()).map(([id, n, c]) => [id, n, c, '']),
      ...paving.filter(id => CATALOG.allBlocks[id] !== undefined).map(id => [id, CATALOG.blockNames[id] || id, blockTop(id), '']),
      ...CATALOG.blocks.filter(b => !paving.includes(b[0])).map(([id, n, c]) => [id, n, c, ''])];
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
    const dt = e.target.closest('[data-dim]'); if (dt) return call(() => setv('dimension', dt.dataset.dim));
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
  $('chipOverlay').title = 'How much you see of the other layers under this one, like biome colours and the edge of the water (O)';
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
  if (d.tick !== undefined) { const on = t.closest('[data-tick]').classList.contains('on'); return call(() => setv('scatterPick', d.tick + '=' + !on)); }
  if (d.vown) return call(() => { setv('villageOwn', d.vown); ui.villageQuery = ''; });
  if (d.vlayout) return call(() => setv('villageLayout', d.vlayout));
  if (d.cliff) return call(() => setv('cliff', d.cliff));
  if (d.arch) return call(() => setv('archBlock', d.arch));
  if (d.rule) return call(() => setv('outsideRule', d.rule));
  if (d.rs) return call(() => setv('randomStructures', d.rs));
  if (d.rpick !== undefined) return call(() => setv('pickRegion', d.rpick));
  if (d.rcolor) return call(() => setv('regionColor', d.rcolor));
  if (d.trace) { if (ui.trace && ui.trace.on !== (d.trace === 'true')) toggleTrace(); return; }
  if (t.id === 'selBack') { ui.selPick = null; return refresh(); }
  if (d.id !== undefined) {
    if (S.view === V.ROADS && S.lootPicker) return call(() => setv('loot', d.id));
    if (S.view === V.ROADS && S.roadsMode === 2) return call(() => setv(S.villageOwn ? 'villageType' : 'villageGame', d.id));
    if (S.view === V.ROADS && S.roadsMode === 5) {
      if (d.id.startsWith("Can't use")) return toast(d.id);
      return call(() => setv(S.structureGameTab ? 'nextStructure' : 'nextBuilding', d.id));
    }
    const key = S.view === V.FLOOR ? 'block' : S.view === V.ROADS ? 'roadStyle' : S.view === V.TREE_TYPE ? 'treeType' : S.view === V.CAVE_BIOME ? 'caveBiome' : 'biome';
    return call(() => setv(key, d.id));
  }
  if (d.dh) return call(() => setv('heightPaint', S.heightPaint + +d.dh));
  if (d.di) return call(() => setv('heightPaint', S.heightPaint + +d.di));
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
    case 'chests': return call(() => setv('lootPicker', true));
    case 'lootBack': return call(() => setv('lootPicker', false));
    case 'lootMine': return openLoot(lootNow());
    case 'styleEdit': return openRoadStyle();
    case 'styleAll': return call(() => E.action('restyleAll'));
    case 'roadRemove': return call(() => E.action('removeRoad'));
    case 'connect': return call(() => E.action('connect'));
    case 'vEdit': return openVillageMaker();
    case 'vVariation': return call(() => E.action('villageVariation'));
    case 'vApart': return call(() => E.action('takeApart'));
    case 'vRemove': return call(() => E.action('removeVillage'));
    case 'arenaChange': return openArena();
    case 'arenaRemove': return call(() => E.action('removeArena'));
    case 'sculptOpen': return openPreview(view.x, view.y, true);
    case 'sculptClear': return call(() => E.action('removeSculpts'));
    case 'scatterOpen': return call(() => setv('scatterOpen', true));
    case 'scBack': return call(() => setv('scatterOpen', false));
    case 'scAll': case 'scNone': { const v = t.id === 'scAll'; return call(() => scatterShown().forEach(([id]) => setv('scatterPick', id + '=' + v))); }
    case 'scBiomes': return call(() => setv('scatterBiomes', !S.scatterBiomes));
    case 'scGo': case 'scShuffle': { const ids = scatterRows().map(r => r[0]).join('\n'); return call(() => E.scatter(ids, t.id === 'scShuffle')); }
    case 'scClear': return call(() => E.action('scatterClear'));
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
    case 'mLoot': return openLoot('');
    case 'rgRules': return openRegionRules();
    case 'mClear':
      if (Date.now() < ui.clearArmed) { ui.clearArmed = 0; call(() => E.action('clearAll')); }
      else { ui.clearArmed = Date.now() + 3000; updatePanel(); setTimeout(updatePanel, 3100); }
      return;
  }
}

function panelInput(e) {
  const t = e.target, v = t.value;
  const map = { vg: 'villageGap', tr: 'tree', am: 'amount', rw: 'riverWidth', rd: 'roadWidth', sm: 'smooth', eg: 'edge', hl: 'heightLimit', sn: 'snowline', cd: 'coverDepth',
    ar: 'archRise', at: 'archThickness', pl: 'placeLift' };
  if (t.dataset.in) return PANEL_IN[t.dataset.in](+v, t);
  if (t.id === 'q') {
    if (S.view === V.FLOOR) ui.blockQuery = v; else if (S.view === V.ROADS && S.lootPicker) ui.lootQuery = v;
    else if (S.view === V.ROADS && S.roadsMode === 2) ui.villageQuery = v; else if (S.view === V.ROADS && S.roadsMode === 5) { if (S.structureGameTab) ui.structureQuery = v; else ui.buildingQuery = v; }
    else if (S.view === V.ROADS) ui.roadQuery = v; else if (S.view === V.TREE_TYPE) ui.treeQuery = v; else if (S.view === V.CAVE_BIOME) ui.caveQuery = v; else ui.biomeQuery = v;
    return fillList();
  }
  if (t.id === 'iS' || t.id === 'hS') return call(() => setv('heightPaint', v));
  if (t.id === 'scS') return call(() => setv('scatterSpacing', v));
  if (t.id === 'vh') return call(() => setv('villageHouses', housesAt(v / 1000)));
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
  if (E.isTemplateCode(text)) return useTemplateCode(text);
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
  if (e.key === 'Escape' && S.freeDrawing) return call(() => E.action('cancelRoad'));
  if (e.key === 'Escape' && E.action('unpick')) return refresh();
  if (e.key === 'Escape' && S.draft) return call(() => E.action('cancelRoad'));
  if (e.key === 'Alt') { e.preventDefault(); ui.alt = true; ui.snap = E.setAlt(true); return; }
  if (k === 'n') return call(() => E.action('snap'));
  if (k === 'd' && S.setup < 0 && S.view === V.REGIONS) return call(() => E.selectTool(T.OUTLINE));
  if (k === 'd') { if (S.setup < 0 && S.view === V.ROADS && S.roadsMode <= 1) call(() => { E.action('freehand'); if (S.tool !== T.ROAD) E.selectTool(T.ROAD); }); return; }
  if (k === 'w') { if (S.setup < 0 && S.view === V.ROADS && S.roadsMode === 0) call(() => E.selectTool(T.ROUTE)); return; }
  if (k === 'c') { if (S.setup < 0 && S.view === V.ROADS && S.roadsMode <= 1) call(() => E.selectTool(T.RESTYLE)); return; }
  if (k === 'u') return call(() => E.action('nextDimension'));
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
     <button id="npCopy" title="Copy all lists as text, to keep or to share with other players">Copy all</button>
     <button id="npPaste" title="Paste lists that someone copied in place of these, or paste a plain list of words into the open one">Paste</button><span class="grow"></span>`,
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
      : `<div class="nempty">${v.count === 0 ? 'It\'s empty, so the built-in names are used' : 'It isn\'t in the list yet. Press Enter to add it'}</div>`;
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
    try { await navigator.clipboard.writeText(E.namesCopy()); flash('Copied. Someone else can paste it here'); } catch (x) { flash('Couldn\'t copy: the browser said no'); }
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
    if (r === 2) { painting = false; return openArena(); }
    if (r === 3) { painting = false; const at = E.action('sculptAt').split(','); return openPreview(S.w / 2 + (+at[0]) / S.bpp, S.h / 2 + (+at[1]) / S.bpp, true); }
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
  if (d[0]) { for (const t of tiles.values()) t.ok = false; for (const t of fineTiles.values()) t.ok = false; return; }
  if (d[1] > d[3]) return;
  for (const [k, t] of tiles) {
    const [l, tx, ty] = k.split(':').map(Number), span = TILE * l;
    if (tx * span <= d[3] && (tx + 1) * span > d[1] && ty * span <= d[4] && (ty + 1) * span > d[2]) t.ok = false;
  }
  for (const [k, t] of fineTiles) { // CanvasRenderer.markRect: the fine tiles over the same pixels
    const [r, tx, ty] = k.split(':').map(Number);
    if (tx * TILE <= d[3] * r + r && (tx + 1) * TILE > d[1] * r && ty * TILE <= d[4] * r + r && (ty + 1) * TILE > d[2] * r) t.ok = false;
  }
}

// ---- what 3D sculpting did, on the flat map (SculptView): workers work it out, a share each ------------------------
const fineTiles = new Map(); // key "ratio:tx:ty" -> {c, ok}
const sculptMap = { workers: [], job: 0 };
function sculptMapStart() {
  const job = E.sculptMapJob();
  if (!job) return;
  const parts = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
  while (sculptMap.workers.length < parts) {
    const w = new Worker(WORKER_URL);
    w.onmessage = e => {
      const d = e.data;
      if (d.progress !== undefined || d.id === undefined) return;
      const [j, part] = d.id;
      if (d.error) { console.warn('sculpted land for the map: ' + d.error); return E.sculptMapFailed(j); }
      E.sculptMapPart(j, part, parts, new Int32Array(d.result), d.names);
    };
    sculptMap.workers.push(w);
  }
  const cwpm = E.sculptMapPainting(), unit = E.sculptMapUnit();
  sculptMap.workers.slice(0, parts).forEach((w, part) => w.postMessage({ op: 'smap', cwpm: cwpm.buffer.slice(cwpm.byteOffset, cwpm.byteOffset + cwpm.byteLength), dim: S.dim, unit, part, parts, id: [job, part] }));
}

/** CanvasRenderer.drawFine: parts of the canvas in more detail than its pixels have, over them when zoomed in. */
function drawFine(X, Y, z, cw, ch, budget) {
  const r = E.fineRatio();
  if (!r) return;
  for (const k of fineTiles.keys()) if (!k.startsWith(r + ':')) fineTiles.delete(k);
  const f = z / r; // CSS pixels a fine pixel
  if (f / G * FINE_MAX < 1) return;
  const w = S.w * r, h = S.h * r;
  const x0 = Math.max(0, Math.floor(-X / f)), y0 = Math.max(0, Math.floor(-Y / f));
  const x1 = Math.min(w - 1, Math.floor((cw - X) / f)), y1 = Math.min(h - 1, Math.floor((ch - Y) / f));
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++)
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
      const px = tx * TILE, py = ty * TILE, tw = Math.min(TILE, w - px), th = Math.min(TILE, h - py), key = r + ':' + tx + ':' + ty;
      if (!E.fineIn(px, py, px + tw - 1, py + th - 1)) { fineTiles.delete(key); continue; }
      let t = fineTiles.get(key);
      if (!t) { t = { c: document.createElement('canvas'), ok: false, drawn: false }; fineTiles.set(key, t); }
      if (!t.ok && performance.now() < budget) {
        t.c.width = tw; t.c.height = th;
        const pxs = E.renderFine(px, py, tw, th);
        t.c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pxs.buffer, pxs.byteOffset, tw * th * 4), tw, th), 0, 0);
        t.ok = t.drawn = true;
      }
      if (!t.drawn) continue;
      const gx0 = Math.round(X + px * f), gy0 = Math.round(Y + py * f), gx1 = Math.round(X + (px + tw) * f), gy1 = Math.round(Y + (py + th) * f);
      ctx.drawImage(t.c, 0, 0, tw, th, gx0, gy0, gx1 - gx0, gy1 - gy0);
    }
  if (fineTiles.size > 300) { const all = [...fineTiles.keys()]; for (let i = 0; i < all.length - 300; i++) fineTiles.delete(all[i]); }
}
const FINE_MAX = 3;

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
  placeTurf();
  const dpr = devicePixelRatio || 1, cw = map.clientWidth, ch = map.clientHeight;
  if (map.width !== Math.round(cw * dpr) || map.height !== Math.round(ch * dpr)) { map.width = Math.round(cw * dpr); map.height = Math.round(ch * dpr); }
  view.w = cw; view.h = ch;
  if (ui.viewDim !== S.dim) { // each dimension keeps its own view, as the game's session parks it
    ui.views = ui.views || {};
    if (ui.viewDim !== undefined) ui.views[ui.viewDim] = { x: view.x, y: view.y, zoom: view.zoom, fitFor: ui.fitFor };
    ui.viewDim = S.dim; tiles.clear();
    const v = ui.views[S.dim];
    if (v && v.fitFor === S.w + 'x' + S.h + 'x' + S.bpp) { view.x = v.x; view.y = v.y; view.zoom = v.zoom; ui.fitFor = v.fitFor; } else ui.fitFor = '';
  }
  if (ui.fitFor !== S.w + 'x' + S.h + 'x' + S.bpp) { tiles.clear(); fitView(); }
  invalidate(E.takeDirty());
  sculptMapStart();
  if (ui.vecDirty) { vec = JSON.parse(E.vectors()); ui.vecDirty = false; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  // As in game: the window's hills behind the map, darkened (0xA0201814).
  if (scene) {
    const mr = map.getBoundingClientRect();
    ctx.setTransform(dpr * G, 0, 0, dpr * G, -(mr.left + map.clientLeft) * dpr, -(mr.top + map.clientTop) * dpr);
    ctx.drawImage(scene.c, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  } else { ctx.fillStyle = hex(BACKDROP); ctx.fillRect(0, 0, cw, ch); }
  ctx.fillStyle = 'rgba(32,24,20,' + 0xA0 / 255 + ')'; ctx.fillRect(0, 0, cw, ch);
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
  drawFine(X, Y, z, cw, ch, budget + 4);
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
  let layer = setup ? 'Set up: ' + SETUP_PAGES[S.setup][0] : level(S.dim === 0) + ': ' + (cur ? cur.name : '');
  const world = setup ? 'Set up' : level(true);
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
    const lines = wrapLines(S.view === V.HEIGHT ? 'Brush where an island should float' : 'No islands yet. Paint some in the Island shape layer', Math.max(40, vpW - 14));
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

/** A building's footprint with its top drawn in (PainterScreen.drawBuilding). */
function drawBuilding(X, Y, z, p, sel, other, active) {
  const per = z / S.bpp, P = 0x8A72B8;
  const x0 = Math.floor(X + (p.r[0] - minBX()) * per), z0 = Math.floor(Y + (p.r[1] - minBZ()) * per);
  const x1 = Math.max(x0 + 2 * G, Math.ceil(X + (p.r[0] + p.r[2] - minBX()) * per)), z1 = Math.max(z0 + 2 * G, Math.ceil(Y + (p.r[1] + p.r[3] - minBZ()) * per));
  if (x1 < 0 || z1 < 0 || x0 > view.w || z0 > view.h) return;
  ctx.fillStyle = hex(sel ? ACCENT : INK); ctx.fillRect(x0 - G, z0 - G, x1 - x0 + 2 * G, z1 - z0 + 2 * G);
  const cv = x1 - x0 < 6 * G || other ? null : placeThumb(p.id, p.rot, p.mirror);
  if (!cv) { ctx.fillStyle = hex(other ? mix(P, BACKDROP, 0.5) : P); ctx.fillRect(x0, z0, x1 - x0, z1 - z0); return; }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv, x0, z0, x1 - x0, z1 - z0);
  if (!active) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x0, z0, x1 - x0, z1 - z0); }
}
/** Streets, walls and houses of own villages; the picked one lit up (PlacePanels.drawPlans). */
function drawPlans(X, Y, z) {
  const active = S.view === V.ROADS && S.roadsMode === 2, per = z / S.bpp;
  for (const q of vec.plans || []) {
    const mine = q.sky === S.sky;
    const street = mine ? q.street : mix(q.street, BACKDROP, 0.6);
    if (q.square) { const [a, b, c, d] = q.square; ctx.fillStyle = hex(street);
      ctx.fillRect(Math.round(X + (a - minBX()) * per), Math.round(Y + (b - minBZ()) * per), Math.round((c - a) * per), Math.round((d - b) * per)); }
    for (const r of q.streets) drawLine(r.p, r.w, street, X, Y, z);
    if (q.wall) drawLine(q.wall, q.wallW, mine ? 0x8A7A6A : mix(0x8A7A6A, BACKDROP, 0.6), X, Y, z);
    for (const h of q.houses) drawBuilding(X, Y, z, h, q.lit, !mine, active);
  }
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
      const lava = r.lava || r.river && nether();
      let c = lava ? LAVA_RIVER : r.river ? RIVER : r.c >= 0 ? r.c : S.view === V.ROADS ? 0x6E5E50 : ROAD;
      if (r.sky) c = lava ? LAVA_RIVER : r.river ? SKY_RIVER : mix(c, 0xB8D4F0, 0.45);
      if (!mine) c = mix(c, BACKDROP, 0.6);
      drawLine(r.p, r.river ? Math.round(r.w * 1.3) : r.w, r.sel ? 0xFFD54F : c, X, Y, z);
    }
  drawPlans(X, Y, z);
  if (vec.picked) { // Change road: the picked one outlined
    const p = vec.picked;
    drawLine(p.p, p.w + Math.ceil(6 / (z / G) * S.bpp), 0xFFD54F, X, Y, z);
    drawLine(p.p, p.w, p.c === -2 ? RIVER : p.c, X, Y, z);
  }
  if (vec.route) { // Route: from the first place clicked to the cursor
    if (hover) drawLine([vec.route[0], vec.route[1], ui.snap && ui.snap.length === 2 ? ui.snap[0] : minBX() + hover[0] * S.bpp + Math.floor(S.bpp / 2),
      ui.snap && ui.snap.length === 2 ? ui.snap[1] : minBZ() + hover[1] * S.bpp + Math.floor(S.bpp / 2)], 1, ACCENT, X, Y, z);
    node(bxToScreen(vec.route[0], X, z), bzToScreen(vec.route[1], Y, z), true);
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
  drawPassages(X, Y, z);
  drawPlacements(X, Y, z);
  drawArenaOnMap(X, Y, z);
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

/** The dragon arena over the canvas: its shaped ground and its pillars; the game's own only while its layer is open (drawArena). */
let arenaCv = null, arenaKey = '';
function drawArenaOnMap(X, Y, z) {
  const active = S.view === V.ROADS && S.roadsMode === 6;
  if (S.dim !== 2 || S.sky || !S.arena.set && !active) return;
  const per = z / S.bpp, side = Math.round(2 * ARENA.HALF * per);
  if (side < 4 * G) return;
  const key = [vec.arenaKey, S.edits, active].join('|');
  if (key !== arenaKey || !arenaCv) { arenaKey = key; arenaCv = argbCanvas(E.arenaPicture(-1, 1, true, active), 2 * ARENA.HALF, arenaCv); }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(arenaCv, Math.round(X + (-ARENA.HALF - minBX()) * per), Math.round(Y + (-ARENA.HALF - minBZ()) * per), side, side);
}
/** Passages and caves under the ground: dots along both walls, or along the middle of a narrow one, and a ring of them for a cave (drawPassages). */
function drawPassages(X, Y, z) {
  const q = E.passages();
  if (!q[0]) return;
  // In GUI pixels, as the game draws them.
  const vw = map.clientWidth / G, vh = map.clientHeight / G, scale = z / G / S.bpp, ox = X / G - (minBX() - 0.5) * scale, oy = Y / G - (minBZ() - 0.5) * scale;
  const light = hex(S.view === V.CLIFFS && S.sculptMode ? 0xFFB347 : 0xF4DDB0);
  const mark = (x, y) => {
    const ix = Math.round(x), iy = Math.round(y);
    ctx.fillStyle = 'rgba(42,31,27,0.753)'; ctx.fillRect((ix - 1) * G, (iy - 1) * G, 3 * G, 3 * G);
    ctx.fillStyle = light; ctx.fillRect(ix * G, iy * G, G, G);
  };
  const clip = (ax, ay, bx, by, x0, y0, x1, y1) => { // Liang-Barsky: the part of a segment inside a box, as t0, t1
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    for (const [p, qq] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (qq < 0) return null; continue; }
      const t = qq / p;
      if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
    return [t0, t1];
  };
  let all = 0, apart = 4;
  // Measured first: however many there are, they take at most so many dots.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < q.length;) {
      const radius = q[i], len = q[i + 1], p = q.subarray(i + 2, i + 2 + len), n = len / 2;
      i += 2 + len;
      const r = Math.max(2, radius * scale);
      let length = 0, gone = 0;
      for (let k = 1; k < n; k++) length += Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]) * scale;
      if (length < 6) {
        const x = ox + p[Math.floor(n / 2) * 2] * scale, y = oy + p[Math.floor(n / 2) * 2 + 1] * scale;
        if (x + r < 0 || y + r < 0 || x - r > vw || y - r > vh) continue;
        if (r < 5) { if (pass === 1) mark(x, y); continue; }
        all += r * Math.PI * 2;
        const dots = pass === 0 ? 0 : Math.floor(Math.max(6, r * Math.PI * 2 / apart));
        for (let d = 0; d < dots; d++) mark(x + Math.cos(d * Math.PI * 2 / dots) * r, y + Math.sin(d * Math.PI * 2 / dots) * r);
        continue;
      }
      const walls = r >= 4;
      for (let k = 1; k < n; k++) {
        const ax = ox + p[k * 2 - 2] * scale, ay = oy + p[k * 2 - 1] * scale, bx = ox + p[k * 2] * scale, by = oy + p[k * 2 + 1] * scale;
        const l = Math.hypot(bx - ax, by - ay);
        const t = l === 0 ? null : clip(ax, ay, bx, by, -r - 2, -r - 2, vw + r + 2, vh + r + 2);
        if (t && pass === 0) all += l * (t[1] - t[0]) * (walls ? 2 : 1);
        else if (t) {
          const nx = walls ? -(by - ay) / l * r : 0, ny = walls ? (bx - ax) / l * r : 0;
          for (let at = Math.ceil((gone + l * t[0]) / apart) * apart - gone; at < l * t[1]; at += apart) {
            const x = ax + (bx - ax) * at / l, y = ay + (by - ay) * at / l;
            mark(x + nx, y + ny);
            if (walls) mark(x - nx, y - ny);
          }
        }
        gone += l;
      }
    }
    apart = Math.max(4, all / 1200);
  }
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
      ? `<div>Match height <span class="val" id="tolV"></span></div>${slider('selTol', 0, 20, 1, 2, 'How much a height may differ from the one you click and still count as the same')}` : '') +
      `<p class="soft">Click an area on the map to select everything connected that has the same value on this layer, like a biome, a lake or a plateau. Shift adds, Ctrl removes, Esc clears it. After that you can change the whole area here, and your brushes only paint inside it.</p>`;
  }
  const head = '';
  if (ui.selPick) return head + `<input class="search" id="aq" placeholder="Search..." value="${esc(ui.areaQuery || '')}"><div class="list" id="alist"></div>
    <button id="selBack" title="Back to the selection's settings (Esc)">Back</button>`;
 return head + selectModeRows() + areaActions() + `<button class="pick" data-selpick="biome" id="aBiome" title="Change the biome of the whole area"></button>
    <button class="pick" data-selpick="ground" id="aGround" title="Change the floor block of the whole area"></button>
    <button id="mkRegion" title="Give this area a name that pops up when a player walks in">Make a region</button>` +
    AREA_DEN.map(([k, n, max, step, tip]) => `<div class="aden"><span>${n}</span><span class="val" id="aV_${k}"></span>
      <input type="range" data-aden="${k}" id="aS_${k}" min="0" max="${max}" step="${step}" title="${esc(tip)}"></div>`).join('') +
    `<div id="aH"></div><div class="grid4">${[-10, -1, 1, 10].map(d => `<button data-ash="${d}" title="Raise or lower the painted height of the whole area by ${Math.abs(d)} ${Math.abs(d) === 1 ? 'block' : 'blocks'}">${d > 0 ? '+' : ''}${d}</button>`).join('')}</div>
    <p class="soft">Your brushes only paint inside the selection. Shift-click adds, Ctrl-click removes, Esc clears.</p>`;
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
      ...S.biomes.filter(b => b.custom).map(b => [b.id, b.name, b.color]), ...dimList('biomes').map(([id, n]) => [id, n, biomeColor[id]])];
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
  ui.busy = { stop: () => { w.terminate(); finish(); toast('Stopped, nothing has changed'); } };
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
    dialog('Images', `<div class="imgs"><div class="iexp"><button id="iExpH" title="Save your heights as a 16-bit PNG. It loads back exactly as it was"></button><button id="iExpB" title="Save your biomes as a colour PNG. The names of the biomes are saved inside it"></button><button id="iOpen" title="Open a PNG from this device: it joins the list on the left (you can also drop PNG files on the page)"></button></div><div class="imain" id="iMain"></div></div>`,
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
    : !img ? 'Pick an image first' : 'Give at least one colour a biome, or make it water';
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
      ? 'See the image large, with what becomes rivers, lakes and sea. Click a colour to turn it into water'
      : 'See the image large, with the rivers in its valleys'}"><img src="${img.url}" alt="" style="width:${tw * G}px;height:${th * G}px"><canvas id="iHl" hidden style="width:${tw * G}px;height:${th * G}px"></canvas></button><div class="ifacts soft">${facts.map(esc).join('<br>')}</div></div>
    <div class="imode"><button data-imode="0" class="${img.biomes ? '' : 'on'}" title="The brightness is the height. Black is low, white is high">As height</button><button data-imode="1" class="${img.biomes ? 'on' : ''}" title="Each colour becomes a biome you choose">As biomes</button></div>
    <div class="irow"><span class="lbl">Size</span>${stepperHtml('size', imgSizeName(IMG_SIZES[img.size]), img.size > 0, img.size < IMG_SIZES.length - 1, 'How big the image gets in the world: a number of blocks per pixel, or fitted to the canvas')}</div>`;
  const info = `${si.wb} × ${si.hb} blocks`;
  if (si.over) {
    const gs = si.grown;
    h += `<div class="isize"><span class="${img.grow ? 'soft' : 'warn'}">${info}</span><button class="igrow" id="iGrow" title="${img.grow
      ? `The canvas grows to ${gs[0] * gs[2]} × ${gs[1] * gs[2]} blocks (${gs[2]} blocks per pixel)${si.capped ? ', the largest there is: the rest is cut' : ''}. Click to cut the image at the canvas edge instead`
      : 'Only the middle of the image fits the canvas. Click to make the canvas big enough for all of it'}">${img.grow ? '[x]' : '[ ]'} Grow canvas</button></div>`;
  } else h += `<div class="isize"><span class="soft">${info}${IMG_SIZES[img.size] <= 0 ? '' : ', fits the canvas'}</span></div>`;
  const widthRow = () => `<div class="iwrow"><span class="lbl">Width</span>${stepperHtml('width', img.riverWidth ? img.riverWidth + ' blocks' : 'Auto', img.riverWidth > 0, img.riverWidth < ROAD_MAX, 'How wide the rivers are. Auto takes the width they have in the image')}<button id="iCheck" title="Check the image large, with what becomes rivers, lakes and sea">Check</button></div>`;
  if (!img.biomes) {
    const span = S.maxY - S.minY, lo = Math.min(img.low, img.high), hi = Math.max(img.low, img.high);
    const sea = img.low < S.sea && img.high > S.sea ? `Sea level (Y ${S.sea}) is at ${Math.round(100 * (S.sea - img.low) / (img.high - img.low))}% grey`
      : img.low === img.high ? 'Flat: every pixel Y ' + img.low : 'Sea level Y ' + S.sea;
    h += `<div class="iheights"><span class="lbl">Black = Y ${img.low}</span><input type="range" id="iLow" min="${S.minY}" max="${S.maxY}" value="${img.low}" title="Height of black pixels">
      <span class="lbl">White = Y ${img.high}</span><input type="range" id="iHigh" min="${S.minY}" max="${S.maxY}" value="${img.high}" title="Height of white pixels">
      <span class="soft">${esc(sea)}</span>
      <div class="irivers"><span class="lbl">Rivers</span>${RIVER_COUNT_NAMES.map((n, i) => `<button data-rc="${i}" class="${img.riverCount === i ? 'on' : ''}" title="${i === 0 ? 'No rivers' : 'Rivers go where the water would run down, to the sea or the edge of the image'}">${n}</button>`).join('')}</div>
      ${img.riverCount > 0 ? widthRow() + `<span class="soft" id="iSum">${esc(waterSummary())}</span>` : ''}</div>`;
    void lo; void hi; void span;
  } else {
    const blanks = img.rows.some(r => !r.biome && !r.missing && !r.water && !r.around);
    const head = a.approx ? `Picture: ${img.rows.length} colour groups` : a.distinct > img.rows.length ? `${img.rows.length} of ${a.distinct} colours` : img.rows.length + (img.rows.length === 1 ? ' colour' : ' colours');
    const total = Math.max(1, a.opaque);
    const water = img.rows.some(r => r.water);
    h += `<div class="icols"><div class="ichead"><span class="lbl">${esc(head)}</span><button id="iGuess"${blanks ? '' : ' disabled'} title="Give every blank colour the biome that looks most like it. You can still change each one">Guess all</button></div>
      <div class="irows">${img.rows.map((r, i) => {
        const share = 100 * r.pixels / total, pct = share >= 10 ? share.toFixed(0) + '%' : share.toFixed(1) + '%';
        const sw2 = r.water ? waterSw() : r.around ? aroundSw() : r.biome ? `<i class="sw" style="background:${hex(imgColour(r.biome))}"></i>` : '';
        return `<button class="irow2" data-pick="${i}" title="${pct} of the image. Click to choose its biome"><i class="sw" style="background:${hex(r.rgb)}"></i><span class="gt">&gt;</span>${sw2}<span class="nm${r.water || r.around || r.biome ? '' : ' warn'}">${esc(imgName(r))}</span><span class="pct">${pct}</span></button>`;
      }).join('')}${!water && img.rows.length < 12 ? '<p class="soft itip">Tip: set a colour to Water and it becomes rivers, lakes and sea</p>' : ''}</div>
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
    if (d.error) return toast('Couldn\'t work out the water: ' + d.error);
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
    const head = img.biomes ? 'Click a colour on the map to turn it into water, or back into land' : 'Rivers that follow the valleys of the height map';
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
      if (!img.biomes) { tip.hidden = true; cv.title = 'Rivers start where enough water comes together, and end in the sea or at the edge of the image'; return; }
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
function updateTraceChip() { $('chipImage').title = 'Show ' + (ui.trace && ui.trace.name || 'the picture') + ' faintly over the canvas, so you can trace rivers and coasts by hand (T)'; ui.infoDirty = true; updatePanel(); }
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
const PV_MAX_N = 1024, PV_PASSES = [16, 8, 4, 2, 1], PV_TO_BASE = -32768, PV_NONE = -32767, PV_PLANES = 10;
// PreviewPainter: one ray for up to 6x6 pixels while the view moves, a picture of at most 24 ms then; the sharp one
// after the view rests 90 ms.
const PV_COARSEST = 6, PV_MOVING_MS = 24, PV_REST_MS = 90, PV_STROKE_MS = 14, PV_RESAMPLE_MS = 1200;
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
function openPreview(px, py, sculptOn) {
  E.action('endStroke');
  ui.previewRoof = false; // as in game, each preview opens with the Nether's roof off
  const area = () => PREVIEW_AREAS[ui.previewStep];
  let [cx, cz] = E.blockAt(px, py);
  cx = pvSnap(cx, area()); cz = pvSnap(cz, area());
  // panX/panZ: where the view looks, in blocks from the sampled centre; dragging moves it, and once far enough off the
  // land is sampled again around it (PreviewScreen.pan / settlePan).
  const cam = { yaw: RELIEF.yaw, pitch: RELIEF.pitch, zoom: 1, panX: 0, panZ: 0 };
  dlg.innerHTML = `<div class="panel spanel shead"><span class="st" id="pvTitle"></span>
    <label class="seed" title="The seed you will type into Create New World: it shapes the natural hills on painted land">Seed <input id="pvSeed" value="${esc(ui.previewSeed)}"></label>
    ${S.dim === 1 ? '<button id="pvRoof" title="Shows the roof of the Nether. Tilt the view to look under it. If it\'s off, you look in from above, and walls that reach the roof are cut open"></button>' : ''}<button id="pvSculpt"></button><button id="pvReset" title="Back to the starting angle">Reset view</button><button id="pvQuality" title="How much detail you see. Low loads fastest and only uses half of your processor, High shows the most"></button><button id="pvArea" title="How much land you see. If it's more, you see less detail"></button><button data-close title="Back to the painter (Esc)">Back</button></div>
    <div class="srow"><div class="panel spanel sculptp" id="pvTools" hidden></div><div class="panel spanel sview"><canvas id="pv" class="pv"></canvas><canvas id="pvOver" class="pvover"></canvas><span class="pvwait" id="pvWait" hidden>Reading the land...</span></div></div>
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
  let error = null, gen = 0, land = null, scene = null, hasPicture = false, sculpting = false;
  const painting = { cwpm: E.exportCwpm(), key: null };
  const blocks = Object.entries(CATALOG.allBlocks), climate = Object.entries(CATALOG.climate || {});
  const st = cwpDebug.state(), sea = st.sea, minY = st.minY, dim = st.dim;

  // ---- status (PreviewScreen's footer) ----
  const status = () => {
    let t;
    if (said && performance.now() < said.until) t = said.line;
    else if (error) t = error;
    else if (!land) t = 'Starting...';
    else if (!land.finished) t = `Shaping the terrain... ${Math.round(land.done / (land.n * land.n) * 100)}%`;
    else if (sculpting) {
      // PreviewScreen: the longest that fits.
      const size = '  ·  Shift+scroll: size', shape = sculptTurnable() ? '  ·  Ctrl+scroll: turn the shape' : '', undo = '  ·  Ctrl+Z: undo', view = 'Right-drag: turn  ·  WASD: move  ·  scroll: zoom';
      for (t of ['Left button: sculpt  ·  right-drag: turn  ·  middle-drag or WASD: move  ·  scroll: zoom' + size + shape + undo, view + size + shape + undo, view + size + shape, view])
        if (textW(t) <= innerWidth / G - 2 * 4 - 12) break;
    } else {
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
    const sb = $('pvSculpt');
    sb.textContent = sculpting ? 'Done' : 'Sculpt';
    sb.title = sculpting ? 'Close the sculpting panel. What you\'ve sculpted stays' : 'Carve caves and tunnels, or build hills, pillars and rock bridges, right here on the land';
    $('pvTitle').textContent = `${dim === 0 ? '3D preview' : '3D preview: ' + DIMS[dim]}  ·  X ${cx}  Z ${cz}`;
    if ($('pvRoof')) $('pvRoof').textContent = ui.previewRoof ? 'Roof: on' : 'Roof: off';
    // A narrow window (under 420 GUI px, as in game) shows short labels; one that still overflows, the level's name only.
    const narrow = innerWidth / G < 420, qb = $('pvQuality'), head = qb.parentElement;
    $('pvArea').textContent = narrow ? sizeText(area()) : 'Area: ' + sizeText(area()) + ' blocks';
    $('pvReset').textContent = narrow ? 'Reset' : 'Reset view';
    qb.textContent = narrow ? pvQuality().name : 'Quality: ' + pvQuality().name;
    if (head.scrollWidth > head.clientWidth) qb.textContent = pvQuality().name;
    // The seed box gives up room (down to 58, room for 8 digits) before the title is shortened: the title says where the view is.
    const si = $('pvSeed'), st = $('pvTitle');
    si.style.width = 90 * G + 'px';
    const short = textW(st.textContent) - st.clientWidth / G;
    if (short > 0) si.style.width = Math.max(58, Math.round(90 - short)) * G + 'px';
  };

  // ---- sampling (TerrainPreview) ----
  // The square of samples around (cx, cz); what another square of the same area (before) has made already is taken over.
  const restart = (before, keep) => {
    gen++;
    error = null;
    resampleAt = 0;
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
    if (!before && !keep) { scene = null; hasPicture = false; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); }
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
          slot.send({ op: 'pvinit', cwpm: painting.cwpm.buffer.slice(0), seed: ui.previewSeed, blocks, climate, dim },
            d => { if (d.error) { error = 'The preview couldn\'t start: ' + d.error; slot.key = null; status(); } });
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
  const handOver = (L, again) => {
    const sp = again ? L.shown : L.spacing;
    if (!again && !(sp < L.shown && (L.shown !== Infinity || !hasPicture || sp <= 2))) return;
    if (again && sp === Infinity) return;
    L.shown = sp;
    // The scene of every sp-th sample (Relief's every): those samples alone, sp times as far apart.
    const n = L.n, m = Math.ceil(n / sp), nn = n * n, mm = m * m, planes = new Int32Array(PV_PLANES * mm);
    for (let z = 0; z < m; z++)
      for (let x = 0; x < m; x++) {
        const i = z * sp * n + x * sp, j = z * m + x;
        for (let k = 0; k < PV_PLANES; k++) planes[k * mm + j] = L.planes[k * nn + i];
      }
    const sc = { id: (scene ? scene.id : 0) + 1, cx: L.cx, cz: L.cz };
    for (const d of drawers) {
      if (d.key !== painting.key) { // the painting, for its sculpted shapes
        d.key = painting.key;
        d.send({ op: 'pvpainting', cwpm: painting.cwpm.buffer.slice(0), blocks, dim }, r => { if (r.error) { error = r.error; d.key = null; status(); } });
      }
      if (sculpting) d.send({ op: 'pvsculpts', text: E.sculptStrokes() }, () => {});
      d.send({ op: 'pvscene', planes: planes.buffer, n: m, step: L.step * sp, sea, minY, dim, roof: ui.previewRoof, cx: L.cx, cz: L.cz },
        r => { if (r.error) { error = r.error; status(); } });
    }
    // The land the sculpting tools pick on: as shown, kept while a stroke is drawn (SculptTools.still).
    last = { planes, m, step: L.step * sp, cx: L.cx, cz: L.cz };
    if (sculpting) pickScene();
    scene = sc;
    picture.want(false);
  };
  let last = null;
  const pickScene = () => {
    if (!last || E.sculptDrawing()) return;
    E.sculptScene(last.planes, last.m, last.step, sea, minY, 1, dim, ui.previewRoof, last.cx, last.cz);
    camToTools();
  };
  // The shapes changed (PreviewPainter.build): the drawers make only the columns they change again, and the picture is
  // drawn again only where it shows them; all of it when there is no sharp picture of this view to draw into.
  let strokesIn = 0, strokesAgain = false, resampleAt = 0;
  const reshape = () => {
    if (!scene) return;
    if (strokesIn) { strokesAgain = true; return; }
    if (resampleAt) resampleAt = performance.now() + PV_RESAMPLE_MS; // not while more is being sculpted
    const text = E.sculptStrokes(), sharp = picture.halt();
    let part = null;
    strokesIn = drawers.length;
    for (const d of drawers) d.send({ op: 'pvstrokes', text }, r => {
      if (r.error) { error = r.error; status(); }
      const p = r.result ? new Int32Array(r.result) : null;
      if (p && p.length === 4) part = part ? [Math.min(part[0], p[0]), Math.min(part[1], p[1]), Math.max(part[2], p[2]), Math.max(part[3], p[3])] : [...p];
      if (--strokesIn) return;
      if (sharp && picture.sharp()) picture.part(part); else picture.want(false);
      if (strokesAgain) { strokesAgain = false; reshape(); }
    });
  };
  // PreviewScreen: a building near what was sculpted moves with its ground; the land is sampled again once the
  // sculpting has rested 1.2 s, the old land shown until then.
  const resample = () => {
    if (!resampleAt || !open()) return;
    if (performance.now() < resampleAt || E.sculptDrawing() || strokesIn) return void setTimeout(resample, 200);
    resampleAt = 0;
    painting.cwpm = E.exportCwpm(); painting.key = Math.random(); restart(null, true);
  };

  // ---- picture (PreviewPainter) ----
  const picture = (() => {
    let job = 0, moved = -1e9, nsPerPixel = 60, finished = -1, timer = 0;
    // The sharp picture of this view (its first pass drawn: sharpJob), kept to draw parts into, and the part of it that
    // still wants its smoothing passes once the strokes rest; restFirst: pass 0 of it was drawn coarse.
    let full = null, sharpJob = -1, rest = null, restFirst = false, stroked = -1e9, restTimer = 0, partJob = 0;
    const tmp = document.createElement('canvas');
    const want = moving => {
      if (moving) moved = performance.now();
      job++; partJob++; rest = null; clearTimeout(timer); clearTimeout(restTimer); settled(false); start();
      if (sculpting) outlines();
    };
    // A stroke: what the full picture still does stops; whether there is a sharp picture of this view to draw parts into.
    const halt = () => {
      if (sharpJob !== job || !full || full.width !== cv.width || full.height !== cv.height) return false;
      if (finished !== job) { rest = [0, 0, full.width, full.height]; restFirst = true; } // its smoothing was not done: all of it again
      job++; sharpJob = job; clearTimeout(timer); settled(false);
      return true;
    };
    const sharp = () => sharpJob === job && !!full;
    const bandsOf = h => { const D = drawers.length, rows = Math.max(1, Math.ceil(h / (D * 8))); return { D, rows, bands: Math.ceil(h / rows) }; };
    // Draws a part of the sharp picture in one pass: each drawer the rows of its own bands, as in start().
    const drawPart = (p, pass, div, done) => {
      const my = partJob, W = full.width, { D, rows } = bandsOf(full.height), px = new Uint32Array(full.data.buffer);
      const pw = p[2] - p[0];
      let left = 0;
      const t0 = performance.now();
      const end = () => { if (--left === 0 && my === partJob) { g.putImageData(full, 0, 0, p[0], p[1], pw, p[3] - p[1]); done((performance.now() - t0) * 1e6 / Math.max(1, pw * (p[3] - p[1]) / (div * div))); } };
      left++;
      for (let b = Math.floor(p[1] / rows); b * rows < p[3]; b++) {
        const y0 = Math.max(p[1], b * rows), y1 = Math.min(p[3], (b + 1) * rows);
        if (y0 >= y1) continue;
        left++;
        drawers[b % D].send({ op: 'pvrender', view: null, x0: p[0], x1: p[2], y0, y1, pass, div }, d => {
          if (my !== partJob) return;
          if (d.error) { error = d.error; status(); return; }
          const out = new Uint32Array(d.result);
          for (let y = y0; y < y1; y++) px.set(out.subarray((y - y0) * pw, (y - y0 + 1) * pw), y * W + p[0]);
          end();
        });
      }
      end();
    };
    // PreviewPainter.paint: the part a stroke changed, coarser while strokes come faster than it can be drawn; once
    // they rest, every pass of all that changed.
    const part = p => {
      stroked = performance.now();
      clearTimeout(restTimer);
      const later = () => { restTimer = setTimeout(smooth, Math.max(0, stroked + PV_REST_MS - performance.now())); };
      if (!p) return later();
      let div = 1;
      while (div < 4 && nsPerPixel * (p[2] - p[0]) * (p[3] - p[1]) / (div * div) > PV_STROKE_MS * 1e6) div++;
      rest = rest ? [Math.min(rest[0], p[0]), Math.min(rest[1], p[1]), Math.max(rest[2], p[2]), Math.max(rest[3], p[3])] : [...p];
      restFirst ||= div > 1;
      drawPart(p, 0, div, ns => { nsPerPixel = nsPerPixel * 0.7 + 0.3 * ns; });
      later();
    };
    const smooth = () => {
      if (!rest || !open()) { finished = job; maybeSettled(); return; }
      if (performance.now() - stroked < PV_REST_MS || strokesIn) return void (restTimer = setTimeout(smooth, 30));
      const r = rest, my = partJob, passes = pvQuality().passes;
      rest = null;
      let pass = restFirst ? 0 : 1;
      restFirst = false;
      const next = () => {
        if (my !== partJob) return;
        if (pass >= passes) { finished = job; maybeSettled(); return; }
        drawPart(r, pass++, 1, next);
      };
      next();
    };
    const start = () => {
      if (!scene || !open()) return;
      const my = job, sc = scene, W = cv.width, H = cv.height;
      const moving = performance.now() - moved < PV_REST_MS;
      let div = 1;
      while (moving && div < PV_COARSEST && nsPerPixel * W * H / (div * div) > PV_MOVING_MS * 1e6) div++;
      const w = Math.max(1, Math.floor(W / div)), h = Math.max(1, Math.floor(H / div));
      const view = [w, h, cam.yaw, cam.pitch, cam.zoom, cx + cam.panX - sc.cx, cz + cam.panZ - sc.cz, div === 1];
      const img = new ImageData(w, h), px = new Uint32Array(img.data.buffer);
      if (div === 1) { full = img; sharpJob = -1; }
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
        if (p === 0 && div === 1 && job === my) sharpJob = my;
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
    return { want, halt, sharp, part, isFinished: () => finished === job };
  })();
  const maybeSettled = () => settled(!!land && land.finished && land.shown === 1 && picture.isFinished());
  // For automated checks: all samples made and the sharp picture of this view on the screen.
  const settled = on => { cv.dataset.settled = on ? '1' : '0'; };
  cv.redrawForTest = () => picture.want(false); // for automated checks: the whole picture again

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
  if ($('pvRoof')) $('pvRoof').onclick = () => { ui.previewRoof = !ui.previewRoof; header(); if (land) handOver(land, true); };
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
  // Where the mouse is on the picture, in GUI pixels, and whether it is over it.
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / G, (e.clientY - r.top) / G]; };
  let mouse = null;
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId);
    if (sculpting && e.button === 0) { // the left button sculpts here, so the right one turns the view
      const [mx, my] = at(e), r = E.sculptPress(mx, my);
      drag = { x: e.clientX, y: e.clientY, sculpt: true };
      if (r.startsWith('!')) say(r.slice(1));
      else if (r === 'draw') reshape();
      else if (r === 'done') sculpted();
      tools(); outlines();
      return;
    }
    // Right or middle button, or Shift with the left, moves the view; the left button turns it. Sculpting, the right
    // button turns it (with Shift, moves it).
    const pan = sculpting ? e.button === 1 || (e.button === 2 && e.shiftKey) : e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey);
    drag = { x: e.clientX, y: e.clientY, pan };
    if (e.button === 1) e.preventDefault();
  };
  cv.onpointermove = e => {
    mouse = at(e);
    if (drag && drag.sculpt) {
      if (E.sculptDrag(mouse[0], mouse[1])) reshape();
      outlines(); // keeps the ring away from what the stroke made (SculptTools.drawOnLand)
      return;
    }
    if (!drag) { if (sculpting) outlines(); return; }
    const dx = (e.clientX - drag.x) / G, dy = (e.clientY - drag.y) / G;
    if (drag.pan) pan(dx, dy);
    else turn(-dx * 0.012, dy * 0.008); // grab and turn: the land under the cursor follows it sideways
    drag.x = e.clientX; drag.y = e.clientY;
    picture.want(true);
  };
  cv.onpointerleave = () => { mouse = null; if (sculpting) outlines(); };
  cv.onpointerup = cv.onpointercancel = () => {
    const d = drag; drag = null;
    if (d && d.sculpt) { if (E.sculptRelease()) sculpted(); tools(); outlines(); return; }
    if (d && d.pan) settle(false);
  };
  cv.onwheel = e => {
    e.preventDefault();
    // Shift + wheel sizes the stroke (some systems scroll sideways with Shift held).
    if (sculpting && e.shiftKey) { E.sculptResize(-Math.sign(e.deltaY || e.deltaX)); tools(); outlines(); return; }
    // Ctrl, Alt and Ctrl+Alt + wheel turn, tilt and roll the shape (SculptTools.scrolled); cancelled, so the page does not zoom.
    if (sculpting && (e.ctrlKey || e.altKey) && sculptTurnable()) {
      if (e.deltaY) { E.sculptSet('step', (e.ctrlKey && e.altKey ? 2 : e.altKey ? 1 : 0) * 2 + (e.deltaY < 0 ? 1 : 0)); tools(); outlines(); }
      return;
    }
    cam.zoom = Math.max(RELIEF.minZoom, Math.min(RELIEF.maxZoom, cam.zoom * Math.pow(0.88, e.deltaY < 0 ? 1 : -1)));
    picture.want(true);
  };

  // ---- sculpting (SculptTools): the panel beside the picture, and the shapes drawn on the land ----
  let said = null, choosing = null;
  const say = line => { said = { line, until: performance.now() + 4000 }; status(); setTimeout(status, 4050); };
  const over = $('pvOver'), og = over.getContext('2d');
  // The view as the page shows it, in GUI pixels, for picks and outlines (PreviewScreen.camera).
  const camToTools = () => {
    const [vw, vh] = vp();
    E.sculptView(Math.round(vw), Math.round(vh), cam.yaw, cam.pitch, cam.zoom, cx + cam.panX, cz + cam.panZ);
  };
  // A finished step: the land shown with it, the painter's list too; a building near moves with its ground.
  const sculpted = () => {
    changed = true;
    E.sculptKept(); // the land picks are made on follows
    if (E.sculptResample() && !resampleAt) { resampleAt = performance.now() + PV_RESAMPLE_MS; setTimeout(resample, PV_RESAMPLE_MS); }
    reshape();
  };
  let changed = false;
  const CARVE = '#ffb347', BUILD = '#8fe08a', GONE = '#ff6b5e', OUTLINE = [CARVE, BUILD, GONE, '#ffffff'];
  // SculptTools.drawOnLand: a ring round each end and dots along the middle, a dot a GUI pixel with a shadow under it.
  const outlines = () => {
    const W = cv.width, H = cv.height;
    if (over.width !== W || over.height !== H) { over.width = W; over.height = H; }
    og.clearRect(0, 0, W, H);
    if (!sculpting || !last) return;
    camToTools();
    const [vw, vh] = vp(), inside = !!mouse && !drag;
    const o = E.sculptOutlines(mouse ? mouse[0] : -1, mouse ? mouse[1] : -1, inside && mouse[0] >= 0 && mouse[1] >= 0 && mouse[0] < vw && mouse[1] < vh, brushHover && !choosing);
    const k = W / vw, dotSize = Math.max(1, Math.round(k));
    const dot = (x, y, c) => {
      const ix = Math.round(x), iy = Math.round(y);
      og.fillStyle = 'rgba(0,0,0,0.565)'; og.fillRect(ix * k, (iy + 1) * k, dotSize, dotSize);
      og.fillStyle = c; og.fillRect(ix * k, iy * k, dotSize, dotSize);
    };
    let budget = 1500; // dots: a painting may be full of shapes; the one about to go and the next one always show
    for (let i = 0; i < o.length;) {
      const c = OUTLINE[o[i]], n = o[i + 1], wires = o[i + 2], hot = o[i] >= 2, at = i + 3, wat = at + 3 * n;
      i = wat + 5 * wires;
      if (!hot && budget <= 0) continue;
      let lastP = null;
      for (let q = 0; q < n; q++) {
        const x = o[at + 3 * q], y = o[at + 1 + 3 * q], r = o[at + 2 + 3 * q];
        if (Number.isNaN(x)) { lastP = null; continue; }
        const near = x > -r && y > -r && x < vw + r && y < vh + r;
        if (near && (q === 0 || q === n - 1) && wires) {
          // Its edges: a body with corners is told by those, not by a ring.
          for (let e = wat; e < wat + 5 * wires; e += 5) {
            if (o[e] !== q || Number.isNaN(o[e + 1])) continue;
            const ax = o[e + 1], ay = o[e + 2], cx = o[e + 3], cy = o[e + 4];
            const dots = Math.floor(Math.max(1, Math.min(90, Math.hypot(cx - ax, cy - ay) / 2)));
            for (let d = 0; d < dots; d++) dot(ax + (cx - ax) * d / dots, ay + (cy - ay) * d / dots, c);
            if (!hot) budget -= dots;
          }
        } else if (near && (q === 0 || q === n - 1)) {
          const dots = Math.floor(Math.max(10, Math.min(140, r * 3.5)));
          for (let d = 0; d < dots; d++) { const a = d * Math.PI * 2 / dots; dot(x + Math.cos(a) * r, y + Math.sin(a) * r, c); }
          if (!hot) budget -= dots;
        }
        if (lastP && near) {
          const dots = Math.floor(Math.min(200, Math.hypot(x - lastP[0], y - lastP[1]) / 4));
          for (let d = 1; d <= dots; d++) dot(lastP[0] + (x - lastP[0]) * d / dots, lastP[1] + (y - lastP[1]) * d / dots, c);
          if (!hot) budget -= dots;
        }
        lastP = [x, y];
      }
    }
  };
  // The panel (SculptTools.drawPanel), as the page's own buttons and sliders.
  const pvTools = $('pvTools');
  function sculptTurnable() { return sculpting && JSON.parse(E.sculptState()).turnable; }
  const tools = () => {
    pvTools.hidden = !sculpting;
    $('pvTools').style.setProperty('--pw', String(Math.max(96, Math.min(150, Math.floor(innerWidth / G / 4))) + 2));
    if (!sculpting) return;
    const t = JSON.parse(E.sculptState());
    if (choosing) return chooser(t);
    const tg = (label, on, act, tip, cls = '') => `<button class="${cls}${on ? ' on' : ''}" data-sc="${act}" title="${esc(tip)}">${esc(label)}</button>`;
    // Sliders as in game: Size and Deeper/Higher go by the square, so the small sizes get most of the track.
    const sl = (label, f, act, tip) => `<div class="scl" title="${esc(tip)}"><span>${esc(label)}</span><input type="range" min="0" max="1000" value="${Math.round(f * 1000)}" data-scs="${act}"></div>`;
    const off = t.carve ? t.deeper : t.raise;
    let h = `<div class="two">${tg('Carve', t.carve, 'carve1', 'Take rock away: caves, tunnels, hollows, notches')}${tg('Build', !t.carve, 'carve0', 'Add rock: hills, overhangs, pillars, bridges, islets')}</div>
      <div class="two">${tg('Brush', t.mode === 0, 'mode0', 'Click or drag over the land')}${tg(t.carve ? 'Tunnel' : 'Bridge', t.mode === 1, 'mode1',
        t.carve ? 'Click one end, then the other, and you get a passage right through the land' : 'Click one end, then the other, and you get an arch of rock across the gap')}</div>
      <div class="two">${tg('Erase', t.mode === 2, 'mode2', 'Click a shape to take it away again')}${tg('Shapes', t.outlines, 'outlines', 'Draws circles around everything you\'ve sculpted, also caves under the ground')}</div><div class="gap3"></div>`;
    if (t.mode === 0 || t.mode === 1 && t.carve) // a bridge has a form of its own
    {
      h += `<div class="scbrush"><div class="four">${SCULPT_SHAPES.map(([name, pic], i) => `<button class="${t.shape === i ? 'on' : ''}" data-sc="shape${i}" title="${esc(name + ': ' + aboutShape(i, t))}">${spriteImg(pic)}</button>`).join('')}</div>`;
      // SculptTools.dial: the angle by 5 degrees over the full circle; Upright stands it up again.
      if (t.turnable) {
        h += SCULPT_DIALS.map(([k, label, tip]) => { const a = ((t[k] % 360) + 360) % 360;
          return `<div class="scl" title="${esc(tip)}"><span>${label} ${a}°</span><input type="range" min="0" max="71" value="${a / 5}" data-scs="${k}"></div>`; }).join('');
        h += `<div class="one">${tg('Upright', !t.turn && !t.tilt && !t.roll, 'upright', 'Stands the shape up straight again')}</div>`;
      }
      h += '</div>';
    }
    if (t.mode !== 2) {
      h += sl('Size ' + t.radius * 2, Math.sqrt((t.radius - t.minR) / (t.maxR - t.minR)), 'radius', 'How wide, in blocks (Shift + mouse wheel)');
      h += sl('Rough ' + t.roughness + '%', t.roughness / 100, 'roughness', '0% is perfectly smooth, 100% as lumpy as natural rock');
      h += sl((t.carve ? 'Deeper ' : 'Higher ') + off, Math.sqrt(off / t.maxOff), 'offset',
        t.carve ? 'How many blocks under the surface, for a cave with no way in or a tunnel deep down' : 'How many blocks above the surface, for rock that floats');
      if (t.mode === 1) h += sl('Bends ' + t.wander + '%', t.wander / 100, 'wander', 'At 0% it runs straight. With more it wanders like a real passage');
      if (t.carve) {
        h += `<div class="one">${tg('Flat floor', t.flatFloor, 'flatFloor', 'A floor to walk on instead of a round bottom')}</div>`;
        if (t.dim !== 2) h += `<div class="one">${tg('Let the sea in', t.flooded, 'flooded', t.dim === 1
          ? 'Fills it with lava up to the lava sea. If it\'s off, the lava stays out' : 'Fills it with water up to sea level, for sea caves and flooded tunnels. If it\'s off, the water stays out')}</div>`;
      } else {
        const name = !t.block ? 'Natural rock' : CATALOG.blockNames[t.block] || t.block;
        h += `<div class="one">${tg(name, false, 'choose', 'What it\'s made of. Natural rock gets the grass, sand or snow of that place on top')}</div>`;
      }
    }
    h += `<div class="gap3"></div><div class="two">${tg('Undo', false, 'undo', 'Take the last step back (Ctrl+Z)')}${tg('Redo', false, 'redo', 'Do it again (Ctrl+Y)')}</div>
      <p class="soft schelp">${esc(t.mode === 2 ? 'Click a shape to remove it.' : t.mode === 1 ? t.from ? 'Click where it ends. Esc starts over.' : 'Click where it starts.' : 'Drag over the land. The right button turns the view.')}</p>`;
    const keep = pvTools.scrollTop;
    pvTools.innerHTML = h;
    pvTools.scrollTop = keep;
    // A rebuilt panel drops the button that had the focus: keep the keys (R, T, G, WASD, Ctrl+Z) on the view.
    if (!dlg.contains(document.activeElement)) { dlg.tabIndex = -1; dlg.focus({ preventScroll: true }); }
  };
  const SCULPT_DIALS = [['turn', 'Turn', 'Turns the shape about, like a compass needle (R, or Ctrl + mouse wheel)'],
    ['tilt', 'Tilt', 'Tips the shape over: 90° lays it down, 180° stands it on its head (T, or Alt + mouse wheel)'],
    ['roll', 'Roll', 'Tips the shape over sideways (G, or Ctrl + Alt + mouse wheel)']];
  // With the mouse at the brush settings, the brush shows in the middle of the view (SculptTools.drawOnLand).
  let brushHover = false;
  const hoverBrush = on => { if (on !== brushHover) { brushHover = on; outlines(); } };
  pvTools.addEventListener('pointermove', e => hoverBrush(!!e.target.closest('.scbrush') || e.buttons !== 0 && brushHover));
  pvTools.addEventListener('pointerleave', e => { if (!e.buttons) hoverBrush(false); });
  pvTools.addEventListener('pointerup', e => { if (!e.target.closest('.scbrush')) hoverBrush(false); });
  // SculptShape, in its order, with its picture (SculptTools.PICTURES) and what it makes (SculptTools.about).
  const SCULPT_SHAPES = [['Ball', 'SHAPE_BALL'], ['Dome', 'SHAPE_DOME'], ['Disc', 'SHAPE_DISC'], ['Cylinder', 'SHAPE_CYLINDER'], ['Cone', 'SHAPE_CONE'],
    ['Pyramid', 'SHAPE_PYRAMID'], ['Cube', 'SHAPE_CUBE'], ['Diamond', 'SHAPE_DIAMOND']];
  const aboutShape = (k, t) => {
    const line = t.mode === 1, c = t.carve;
    return [
      line ? 'a round tunnel' : c ? 'round hollows and caves' : 'round hills and boulders',
      line ? 'a tunnel with a flat floor and a round roof' : c ? 'a hall with a flat floor and a round roof' : 'a round hill that stands flat on the ground',
      line ? 'a low, wide crack' : c ? 'a shallow, flat bowl' : 'a flat slab: ledges, terraces, plateaus',
      line ? 'a tunnel with a flat floor and roof' : c ? 'a shaft with straight walls' : 'a pillar or a table mountain',
      line ? 'a passage that narrows to the bottom' : c ? 'a round pit that narrows down' : 'a peak; dragged, a sharp ridge',
      line ? 'a passage that narrows to the bottom' : c ? 'a square pit that narrows down' : 'a peak with four flat sides',
      line ? 'a square corridor' : c ? 'a pit or room with straight walls' : 'blocks, walls and platforms',
      line ? 'a passage with slanted walls' : c ? 'a hollow with eight flat sides' : 'a crystal with eight flat sides'][k];
  };
  // SculptTools.drawBlocks: a search box, the blocks (Natural rock first), and Back.
  const chooser = t => {
    if (!pvTools.querySelector('#scQ')) {
      pvTools.innerHTML = `<input id="scQ" placeholder="Search..." maxlength="60" spellcheck="false"><div class="beList" id="scList"></div><button data-sc="back" title="Keep the block as it is">Back</button>`;
      $('scQ').oninput = () => chooser(JSON.parse(E.sculptState()));
      $('scQ').focus();
    }
    const q = $('scQ').value.toLowerCase().trim();
    const rows = CATALOG.blocks.filter(([id, n]) => !q || n.toLowerCase().includes(q) || id.includes(q)).map(([id, n, c]) => [id, n, c]);
    if ('natural rock'.includes(q)) rows.unshift(['', 'Natural rock', 0x7F7B77]);
    $('scList').innerHTML = rows.length ? rows.map(([id, n, c]) => `<button class="${id === t.block ? 'on' : ''}" data-scb="${esc(id)}" title="${esc(id ? n + ' (' + id + ')' : 'The rock of the place')}"><i class="sw" style="background:${hex(c)}"></i><span class="nm">${esc(n)}</span></button>`).join('')
      : '<p class="soft">Nothing found</p>';
  };
  const stopChoosing = () => { choosing = null; pvTools.innerHTML = ''; tools(); };
  pvTools.onclick = e => {
    const b = e.target.closest('[data-scb]');
    if (b) { E.sculptBlock(b.dataset.scb); return stopChoosing(); }
    const c = e.target.closest('[data-sc]');
    if (!c) return;
    const a = c.dataset.sc;
    if (a === 'back') return stopChoosing();
    if (a === 'choose') { choosing = true; pvTools.innerHTML = ''; return tools(); }
    if (a === 'undo' || a === 'redo') return undoSculpt(a === 'redo');
    if (a.startsWith('carve')) E.sculptSet('carve', +a.slice(5));
    else if (a.startsWith('mode')) E.sculptSet('mode', +a.slice(4));
    else if (a.startsWith('shape')) E.sculptSet('shape', +a.slice(5));
    else E.sculptSet(a, 0);
    tools(); outlines(); status();
  };
  pvTools.oninput = e => {
    const r = e.target.closest('[data-scs]');
    if (!r) return;
    const f = r.value / 1000, t = JSON.parse(E.sculptState()), a = r.dataset.scs;
    if (a === 'turn' || a === 'tilt' || a === 'roll') {
      const deg = +r.value * 5;
      E.sculptSet(a, deg);
      r.previousElementSibling.textContent = SCULPT_DIALS.find(d => d[0] === a)[1] + ' ' + deg + '°';
      const n = JSON.parse(E.sculptState());
      r.closest('.scbrush').querySelector('[data-sc="upright"]')?.classList.toggle('on', !n.turn && !n.tilt && !n.roll);
      return outlines();
    }
    const v = a === 'radius' ? t.minR + Math.round(f * f * (t.maxR - t.minR)) : a === 'offset' ? Math.round(f * f * t.maxOff) : Math.round(f * 100);
    E.sculptSet(a, v);
    const lab = r.previousElementSibling, off = t.carve ? 'Deeper ' : 'Higher ';
    lab.textContent = a === 'radius' ? 'Size ' + v * 2 : a === 'roughness' ? 'Rough ' + v + '%' : a === 'offset' ? off + v : 'Bends ' + v + '%';
    outlines();
  };
  const undoSculpt = again => {
    const r = E.sculptUndo(again);
    if (r) say(r); else sculpted();
    tools(); outlines();
  };
  const setSculpting = on => {
    if (on === sculpting) return;
    if (!on) { if (E.sculptCancel()) reshape(); E.sculptSet('forget', 0); choosing = null; }
    sculpting = on;
    if (on) { E.sculptOpen(); pickScene(); }
    header(); status(); tools(); size(); picture.want(false); outlines();
  };
  $('pvSculpt').onclick = () => setSculpting(!sculpting);
  let escTaken = false;
  const onCancel = e => { if (escTaken) { e.preventDefault(); escTaken = false; } };
  dlg.addEventListener('cancel', onCancel);
  dlg.onkeydown = e => {
    // Esc while sculpting: the block list closes, a stroke is dropped, a passage starts over; else the view closes.
    if (e.key === 'Escape' && sculpting) {
      const t = JSON.parse(E.sculptState());
      if (choosing || t.drawing || t.from) {
        e.preventDefault(); escTaken = true;
        if (choosing) stopChoosing();
        else if (E.sculptCancel()) { drag = null; reshape(); }
        else E.sculptSet('forget', 0);
        tools(); outlines();
        return;
      }
    }
    if (document.activeElement === $('pvSeed') || document.activeElement === $('scQ')) return;
    if (sculpting && (e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') { e.preventDefault(); return undoSculpt(k === 'y' || e.shiftKey); }
    }
    // R, T and G turn, tilt and roll the shape 15 degrees; Shift goes back (Keys.SHAPE_TURN, SHAPE_TILT, SHAPE_ROLL).
    const tk = e.key.toLowerCase(), way = 'rtg'.indexOf(tk);
    if (sculpting && !choosing && way >= 0 && tk.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && sculptTurnable()) {
      e.preventDefault(); E.sculptSet('step', way * 2 + (e.shiftKey ? 0 : 1)); tools(); outlines(); status(); return;
    }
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
  const onR = () => { if (!open()) return removeEventListener('resize', onR); tools(); if (size()) picture.want(true); status(); header(); };
  addEventListener('resize', onR);
  const stop = () => {
    closed = true; gen++; picture.want(false);
    dlg.removeEventListener('cancel', onCancel);
    // Nothing half done stays when the view closes; what was sculpted shows on the map.
    if (sculpting) { E.sculptCancel(); E.sculptSet('forget', 0); }
    if (changed) refresh();
  };
  dlg.addEventListener('close', stop, { once: true });
  tools();
  if (sculptOn) setSculpting(true);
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
        <span class="lbl" style="top:${32 * G}px">Based on</span><button id="beBase" title="The climate, animals, ores, caves, grass and other plants come from this biome"></button>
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
    else if (ed.tab === 'floor') note.textContent = ed.floor.length ? ed.floor.length + ' picked, mixed in patches' : 'None picked, so you get the base biome\'s ground';
    else {
      const key = ed.tab === 'trees' ? 'treeDensity' : 'flowerDensity', max = BE_SLIDER[ed.tab];
      if (!ed[ed.tab].length) note.textContent = `None picked, so you get the base biome's ${ed.tab}`;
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
const DIALOG_SPRITES = { 'Templates': 'TEMPLATES', 'Saved paintings': 'CHEST', 'Canvas size': 'MAP', 'Images': 'IMAGES', 'Name parts': 'SIGN' };
function dialog(title, body, foot, o = {}) {
  const back = o.back || 'Back';
  // Ui.title: the screen's picture centred in 10 x 10 before its name.
  const pic = o.sprite || DIALOG_SPRITES[title];
  dlg.innerHTML = `<div class="dh">${pic ? `<span class="dtp">${spriteImg(pic)}</span>` : ''}<h2>${title}</h2>${o.head || ''}</div><div class="db">${body}</div><div class="df">${foot || ''}<button data-close>${back}</button>${o.main || ''}</div>`;
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.onkeydown = null; dlg.onclick = null; dlg.oninput = null; dlg.onchange = null;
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
  if (!TPL) {
    const settings = JSON.parse(E.templateSettings()), kinds = JSON.parse(E.templateKinds());
    TPL = { kinds, settings, values: settings.map(s => s.def), outside: '', climate: null, faces: settings.map(() => 1 + Math.floor(Math.random() * 6)), dim: 0, dims: [] };
    // Each dimension keeps its own settings and template (TemplatesScreen.ALL_PARAMS, LAST_KIND).
    TPL.dims = [0, 1, 2].map(d => ({ values: settings.map(s => s.def), outside: '', climate: null, kind: d === 0 ? ui.kind : kinds.findIndex(k => k.dim === d) }));
  }
  if (TPL.dim !== S.dim) {
    TPL.dims[TPL.dim] = { values: TPL.values, outside: TPL.outside, climate: TPL.climate, kind: ui.kind };
    const n = TPL.dims[S.dim];
    TPL.values = n.values; TPL.outside = n.outside; TPL.climate = n.climate; ui.kind = n.kind; TPL.dim = S.dim;
  }
  return TPL;
}
const outsideName = (r, k) => r === 'OCEAN' && TPL.kinds[k].dim === 1 ? 'Lava sea' : OUTSIDE_NAMES[r];
/** A template code: the dimension it is for, its template, settings and seed, then it is built at its canvas size (TemplatesScreen.useTemplateCode). */
function useTemplateCode(text) {
  const r = E.readTemplateCode(text);
  if (r.startsWith('!')) return toast(r.slice(1));
  const c = JSON.parse(r);
  if (dlg.open) dlg.close();
  if (c.dim !== S.dim) { setv('dimension', c.dim); refresh(true); }
  tplInit();
  ui.kind = c.kind; TPL.values = c.values; TPL.outside = c.outside; TPL.climate = c.climate ? clParse(c.climate) : null; ui.seed = c.seed;
  const values = TPL.values.slice(), outside = tplOutside(), k = c.kind, seed = c.seed;
  runJob('Building ' + TPL.kinds[k].title, { op: 'template', names: ui.namesText, kind: k, values, outside, w: c.w, h: c.h, bpp: c.bpp, minY: S.minY, maxY: S.maxY, sea: S.sea, seed },
    (res, sec) => { const m = E.applyTemplate(res, k, new Int32Array(values), outside, seed, sec); toast(m.replace(/^!/, '') + (c.exact ? '' : '. The code is from another version of the templates, so some of it may look different')); refresh(); });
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
    if (c && w) { c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset + (at + 2) * 4, w * h * 4), w, h), 0, 0); }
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
  const { kinds, settings } = TPL, mine = kinds.map((k, i) => [k, i]).filter(([k]) => k.dim === S.dim);
  const seedText = () => '#' + (BigInt(ui.seed) & 0xFFFFFFn).toString(16).toUpperCase();
  // This template's own settings first (the island group's count and mix), then the ones every template has.
  const owns = i => settings[i].only.includes(ui.kind);
  const shownSettings = () => settings.map((st, i) => i).filter(i => settings[i].applies.includes(ui.kind))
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
      <div class="tkinds">${mine.map(([k, i]) => `<button class="tk${i === ui.kind ? ' on' : ''}" data-kind="${i}" title="${esc(k.description)}"><canvas data-mini="${i}" width="8" height="8"></canvas><span class="t">${esc(k.title)}</span></button>`).join('')}</div>
      <div class="tbig" title="Preview of the template with these settings: rivers in ${S.dim === 1 ? 'light orange' : 'blue'}, villages in yellow (coarse; Build makes it in full detail)"><canvas id="tBig" width="8" height="8"></canvas><span id="tBusy">...</span></div>
      <p class="soft" id="tDesc"></p>
    </div>
    <div class="tright">
      <div class="trh"><span class="lbl">Settings</span><button id="tCode" title="Copy this template with its seed and settings as one line for chat. Load code builds the same world from it. If you changed the painting by hand, copy its share code instead">Copy template code</button><button id="tReset" title="Reset settings: every setting back to the template's own">Reset</button></div>
      <div class="tset"><div class="tsrows">${settingRows()}</div><div class="tsr out"><label>Climate</label><button id="tClim"><span class="t"></span></button></div><div class="tsr out"><label>Outside</label><button id="tOut" title="What's around your painting (click for the next choice)"></button></div></div>
    </div>`,
    `<button id="sCopy" title="Copy this painting as a code to send to a friend"></button>
     <button id="sLoad" title="Load a painting code or a template code you copied (replaces this painting; Ctrl+Z brings it back)"></button><span class="grow"></span>`,
    { w: 640, h: 340, head: `<span class="grow"></span><span class="soft" id="tSeed"></span>
      <button id="tShuffle" title="Shuffle: new shapes, same settings (another seed)">Shuffle</button>
      <button id="tRandom" title="Randomize all: new shapes and every slider rolled (the template stays)"></button>`,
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
    const kr = 16, content = mine.length * kr, kh = Math.min(content, Math.max(kr * 3, Math.floor((bottom - top) * 45 / 100)));
    // The preview gives up height so the whole description shows under it (down to a 48 px preview).
    const descLines = wrapLines(kinds[ui.kind].description, lw).length;
    const py = top + kh + 3, ps = narrow ? Math.min(lw, 160) : Math.max(16, Math.min(lw, Math.max(Math.min(48, bottom - py - 20), bottom - py - 4 - descLines * 9)));
    dlg.style.setProperty('--kh', kh * G + 'px');
    const list = dlg.querySelector('.tkinds');
    list.classList.toggle('scrolls', content > kh);
    if (!list.dataset.shown) { // the picked template scrolled into view once, on open
      list.dataset.shown = '1';
      const at = Math.max(0, mine.findIndex(([, i]) => i === ui.kind)) * kr * G;
      if (at < list.scrollTop) list.scrollTop = at;
      if (at + kr * G > list.scrollTop + kh * G) list.scrollTop = at + kr * G - kh * G;
    }
    for (const [k, v] of [['--lw', lw], ['--kr', kr], ['--ps', ps]]) dlg.style.setProperty(k, v * G + 'px');
    rowW = narrow ? w - 8 : w - 4 - (4 + lw + 8);
    cols();
    bind('tRandom', w < 360 ? 'Random' : 'Randomize all');
    bind('tCode', textW('Settings') + textW('Copy template code') + textW('Reset') + 32 <= rowW ? 'Copy template code' : 'Copy');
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
  const outsideText = () => TPL.outside ? outsideName(TPL.outside, ui.kind) : `Template's own (${outsideName(kinds[ui.kind].outside, ui.kind)})`;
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
    $('tClim').title = 'Climate: ' + cn + '. Click to make the map go from hot to cold, straight across or with a hot or cold middle';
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
  $('tOut').onclick = () => {
    const ks = Object.keys(OUTSIDE_NAMES); TPL.outside = ks[(ks.indexOf(TPL.outside) + 1) % ks.length];
    if (TPL.outside === 'OCEAN' && S.dim === 2) TPL.outside = 'VOID'; // no sea in the End
    changed();
  };
  $('tCode').onclick = async () => {
    const code = E.templateCode(ui.kind, new Int32Array(TPL.values), tplOutside(), ui.seed);
    try { await navigator.clipboard.writeText(code); toast('Copied (' + code.length + ' characters, one chat line)'); } catch { openShare('show', code); }
  };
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
    if (E.isTemplateCode(text)) return useTemplateCode(text);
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
    `<button data-tg="${i}" title="${['Paint every pixel of the map', 'Only where you haven\'t painted a biome yet, so yours stay', 'Only inside the selection'][i]}"><span class="t">${l}</span></button>`).join('')}</div><span class="grow"></span>`;
  const main = tpl ? `<button id="cOwn" title="No gradient, just the template's own climate">Template's own</button><button id="cUse" class="go" title="Build the template with this climate">Use</button>`
    : `<button id="cPaint" class="go" title="Paint these biomes into the Biomes layer (one undo step)">Paint biomes</button>`;
  // Over another screen (Templates): that one closes first, then this opens.
  if (dlg.open) { dlg.addEventListener('close', () => openClimate(tpl), { once: true }); dlg.close(); return; }
  dialog(`<span class="t">${title}</span>`, `<div class="cpv"><div class="cbox"><canvas id="cPic" width="8" height="8"></canvas><canvas id="cMark"></canvas></div></div>
    <div class="ccol" id="cCol"></div>`, foot, { w: 560, h: 330, back: 'Cancel', main, sprite: 'FROST' });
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
    cv.title = c.shape === 0 ? 'Click or drag on the map. The side you point at gets the heat' : 'Click or drag on the map to move the centre';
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
        : `<div class="cl">Click the map to set the centre</div><button id="cMid" class="c13" title="Put the centre in the middle of the map"><span class="t">Back to the middle</span></button>`}
        ${row('cCold', 'Coldest', 0, 4, c.coldest, 'How cold the cold end is: frozen (snow, ice spikes), cold (taiga), mild, warm (savanna) or hot (desert, jungle)')}
        ${row('cHot', 'Hottest', 0, 4, c.hottest, 'How hot the hot end is')}
        ${row('cLean', 'Lean', 0, 1000, 500, 'More of the map cold, or more of it hot. Both ends stay')}
        ${row('cWob', 'Band edges', 0, 1000, 0, 'Straight lines between the bands, or edges that reach far into each other')}
        ${row('cMix', 'Biome mix', 0, 1000, 0, 'How much dry and wet biomes mix inside a band (desert with jungle, plains with forest)')}
        ${row('cRain', 'Rain', 0, 1000, 500, 'Drier (plains, desert, savanna) or wetter (forest, jungle, swamp)')}
        <button id="cHC" class="c14" title="High ground gets colder, with snow on cold mountains and bare rock on warm ones"><span class="t"></span></button>
        ${tpl ? '' : `<button id="cNew" class="c14" title="Shuffle the dry and wet patches and the edges of the bands"><span class="t">New patches</span></button>`}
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
    <textarea id="sText" placeholder="Paste a LAND1- painting code or a LANDT- template code here (Ctrl+V)"></textarea>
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
  $('sLoad').onclick = () => { if (E.isTemplateCode($('sText').value)) return useTemplateCode($('sText').value.trim()); const m = E.loadCode($('sText').value.trim()); if (m.startsWith('!')) return msg(m.slice(1)); dlg.close(); toast(m); refresh(); };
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
  else m = '!That is not a painting: open a .landpaint file, or a text file with a share code';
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
        ok ? (x === 1 ? 'As fine as it gets, you can paint every block' : `One painted pixel covers ${x} × ${x} blocks`) : `Too fine for this size: at most ${sizeText(MAX_SIDE_PX * x)} blocks a side at ${x}`);
    });
    cy += 18;
    fit();
    const px = Math.max(1, Math.floor(w / d)), py = Math.max(1, Math.floor(h / d));
    o += txt(6, cy, `${sizeText(w)} × ${sizeText(h)} blocks  (${km(w)} × ${km(h)} km)`, 'fit'); cy += 10;
    o += txt(6, cy, `${px} × ${py} painted pixels. Your painting stays put.`, 'soft fit');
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
const SHAPE_TIPS = ['Circle', 'Square', 'Ring: a band with an open middle', 'Noise: patches, with one pattern across the map',
  'Own image: grayscale PNG brushes you add (white paints)', 'Dome: round top', 'Cone: straight sides to a point',
  'Plateau: flat top, soft sides', 'Mountain: a peak with ridges (new every click)', 'Pyramid: square, straight sides'];
const STAMP_KINDS = ['Volcano', 'Crater', 'Mesa', 'Canyon', 'Fjord'];
const STAMP_TIPS = ['A volcano like Mount Fuji, with a crater at the top and gullies down the sides',
  'A crater like Meteor Crater in Arizona, a deep bowl with a raised rim',
  'A mesa like in Monument Valley, with a flat top and steep cliffs. Make it narrow for a butte',
  'A canyon like the Grand Canyon, winding, with cliffs, ledges and side canyons',
  'A fjord like Geirangerfjord, with sea water between high cliffs. Put its mouth on the sea'];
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
    h += setting('tHard', 0, 100, 5, land ? 'How hard the edge is. Soft fades out, hard is even up to the border' : 'How hard the edge is. A soft one paints a ragged, natural border', 'tipHardness');
  h += setting('tRot', 0, 355, 5, 'Rotation (Ctrl+wheel over the canvas)', 'tipRotation');
  h += setting('tStr', 0, 1000, 1, 'Stretch: squash the brush into an ellipse. Turn it to point it any way you like', 'tipStretch');
  if (!land) {
    h += `<div class="grid2 pencil"><button data-set="tipSpray" data-v="false" id="tPencil" title="Pencil: paints the whole shape at once">Pencil</button><button data-set="tipSpray" data-v="true" id="tSpray" title="Spray: the paint builds up while you hold the button">Spray</button></div>`;
    if (t.spray) h += setting('tFlow', 5, 100, 1, 'Flow: how much each spray dab covers', 'tipFlow');
  }
  h += symmetryRows();
  return h + `<button data-set="tipReset" data-v="1" title="${land ? 'Back to the soft round brush' : 'Back to the hard round pencil'}">Reset brush</button>`;
}

function symmetryRows() {
  const m = S.sym.mode;
  let h = `<div class="symrow"><button id="symB" data-act="symmetry" title="Symmetry (Y): everything you paint also shows up at its mirror image or around the centre"></button>`;
  if (m) h += `<button id="symC" data-js="symCentre" title="Set the centre: click this, then the canvas (Shift-click: back to the canvas middle)"></button>`;
  h += '</div>';
  if (m === 4) h += setting('symN', 2, 12, 1, 'Copies around the centre: 2 to 12', 'symCopies');
  return h;
}

function stampPanel() {
  const st = S.stamp;
  let h = `<div class="grid2">${sbtn('data-set="stampMine" data-v="false" id="smL"', 'Landforms', 'Volcano, crater, mesa, canyon, fjord')}
    ${sbtn('data-set="stampMine" data-v="true" id="smM"', 'My stamps', 'Your own pieces: the one you copied and the stamps you saved')}</div>`;
  if (st.mine) return h + clipPanel();
  h += `<div class="kinds">${STAMP_KINDS.map((k, i) => `<button class="row" data-set="stampKind" data-v="${i}" data-kind="${i}" title="${esc(STAMP_TIPS[i])}">${k}</button>`).join('')}</div>`;
  h += setting('stSize', 0, 1000, 1, "Size: the stamp's radius in canvas pixels (Shift+wheel)", 'stSize');
  h += setting('stH', 5, 300, 5, '', 'stampHeight');
  h += setting('stT', 0, 355, 5, 'Rotation (Ctrl+wheel over the canvas)', 'stampTurn');
  h += setting('stS', 0, 1000, 1, 'Stretch: make it long and narrow (or short and wide)', 'stampStretch');
  const b = STAMP_BIOME[st.kind];
  if (b) h += `<button id="stB" data-js="stampBiome" title="Also paint the biome of the real landform (${b[0]}), or keep the painted biome"></button>`;
  h += `<button data-act="newShape" title="Give me another one (every click on the map also gives a new one)">New shape</button>`;
  if (st.kind === 4) h += `<div class="soft" id="stMouth"></div>`;
  return h + `<div class="pvbox"><canvas id="stampPv" width="62" height="62"></canvas></div>`;
}

function clipPanel() {
  const st = S.stamp, n = ui.stamps.length + (st.board ? 1 : 0);
  if (!n) return `<p class="soft">No stamps yet. Select an area with the Select tool, then Copy (Ctrl+C) to paste it elsewhere, or Save as stamp to keep it. Stamps stay in this browser; Download gives a .landstamp file that loads in the game and in friends' browsers (Add stamps).</p>
    <button data-js="stampAdd" title="Load .landstamp files from the game's stamps folder or from friends">Add stamps</button>`;
  let h = `<div class="list clips" id="clipList">`;
  if (st.board) h += `<button class="row" data-js="clipPick" data-cid="0" title="The piece you copied last (Ctrl+V)">Copied piece<span class="tag">${st.boardW}×${st.boardH}</span></button>`;
  for (const e of ui.stamps) h += `<button class="row" data-js="clipPick" data-cid="${e.id}" title="A stamp you saved. Click it, then click the map">${esc(e.name)}<span class="tag">${e.w}×${e.h}</span></button>`;
  h += `</div><div class="grid2"><button data-js="stampAdd" title="Load .landstamp files from the game's stamps folder or from friends">Add stamps</button>
    <button data-js="stampDownload" id="stDl" title="Download the picked stamp as a .landstamp file (drop it on the painter in game to add it there)">Download</button></div>`;
  if (!st.hasClip) return h + `<p class="soft">Pick a piece, then click the map to put it down.</p>`;
  if (st.entry) h += `<input class="search" id="stampName" maxlength="32" placeholder="Stamp name">`;
  h += `<div class="grid3"><button id="cTurn" data-js="clipTurn" title="Turn a quarter clockwise (Ctrl+wheel over the canvas)"></button>
    <button id="cMir" data-js="clipMirror" title="Flip left and right">Mirror</button>
    <button id="cExact" data-js="clipExact" title="Heights: Exact keeps the heights you copied. On ground puts the lowest point of the piece on the ground where you click"></button></div>`;
  h += setting('cScale', 0, 1000, 1, 'Size: 25% to 400% (the heights stay the same)', 'clipScale');
  h += setting('cFeather', 0, 16, 1, "Edge blend: how many pixels it takes to blend into the land around it (0 is a sharp edge)", 'clipFeather');
  h += st.entry ? `<div class="grid2"><button data-js="stampRename" title="Type a new name in the box above">Rename</button><button id="stDel" data-js="stampDelete" title="Delete this saved stamp (click twice)">Delete</button></div>`
    : `<button data-js="saveStamp" title="Keep this piece in your stamps">Save as stamp</button>`;
  return h + `<div class="pvbox"><canvas id="clipPv" width="62" height="62"></canvas></div>`;
}

/** The Limits fold (PainterScreen.limitSettings). */
function limitFold() {
  const l = S.limit;
  let h = `<button class="switch" id="lH" data-set="limitHeightOn" title="Only paint between two heights (land without a painted height counts as sea level)"><span>Height</span><b></b></button>`;
  if (l.heightOn) h += setting('lMin', S.minY, S.maxY, 1, 'Lowest height painted', 'limitMin') + setting('lMax', S.minY, S.maxY, 1, 'Highest height painted', 'limitMax');
  h += `<button class="switch" id="lS" data-set="limitSlopeOn" title="Only paint where the ground isn't too steep, so cliffs stay bare"><span>Slope</span><b></b></button>`;
  if (l.slopeOn) h += setting('lSl', 1, 89, 1, 'Steepest slope painted', 'limitSlope');
  return h + `<button id="lB" data-act="limitBiome" title="Only paint over one painted biome (click for the next)"></button>
    <button id="lF" data-act="limitFloor" title="Only paint over one painted floor block (click for the next)"></button>
    <button id="lA" data-js="limitArea" title="If you've selected an area, paint only inside it, or everywhere except there"></button>
    ${setting('lFe', 0, 32, 1, 'Feather: fade the height and slope limits out, so there\'s no hard line', 'limitFeather')}
    <button id="lC" data-act="limitClear" title="Paint everywhere again">Clear limits</button>`;
}

/** Select tool rows: how to pick (wand, box, oval), and select all / invert / clear (the game's selectModeRows). */
function selectModeRows() {
  return `<div class="grid3">${[['Wand', 'Click an area to select everything connected that has the same value on this layer'], ['Box', 'Drag a rectangle; Shift adds, Ctrl removes'],
    ['Oval', 'Drag an ellipse; Shift adds, Ctrl removes']].map(([l, tip], i) => `<button data-set="selectShape" data-v="${i}" data-sshape="${i}" title="${tip}">${l}</button>`).join('')}</div>
    <div class="grid3"><button data-act="selectAllHere" title="Select the whole canvas (Ctrl+A)">All</button><button data-act="invert" title="Select everything that isn't selected now">Invert</button>
    <button id="selNone" data-act="clearArea" title="Clear the selection (Esc)">None</button></div>`;
}
function areaActions() {
  let h = '';
  if (S.view !== V.ROADS) h += `<div class="grid2"><button data-act="fillArea" title="Fill the whole area on this layer, with what's set in its panel (one undo step)">Fill area</button>
    <button data-act="eraseArea" title="Erase this layer in the whole area, so it's back to normal there (one undo step)">Erase area</button></div>`;
  return h + `<div class="grid3"><button data-act="copy" title="Copy every layer of the area, with its roads and villages (Ctrl+C); paste with Ctrl+V">Copy</button>
    <button data-act="cut" title="Copy the area, then erase its layers (Ctrl+X); roads stay">Cut</button>
    <button data-js="areaStamp" title="Keep this area as a stamp. You'll find it in the Stamp tool, under My stamps">Save stamp</button></div>`;
}

function updateToolButtons() {
  const b = $('tbBrush'), l = $('tbLimit'); if (!b) return;
  b.disabled = !S.usesTip; b.classList.toggle('on', S.usesTip && S.brushPanel);
  b.title = S.usesTip ? 'Brush shape, edge, rotation, stretch and spray (K)' : 'This tool has no brush settings';
  const key = S.usesTip ? JSON.stringify(S.tip) + ui.masks.length : 'off';
  if (b.dataset.k !== key) { b.dataset.k = key; tipCanvas($('tbTip'), S.usesTip ? -1 : 0, 10, false); }
  l.disabled = !S.limitable; l.classList.toggle('on', S.limitable && S.limitPanel); l.classList.toggle('act', S.limit.active);
  l.title = S.limitable ? 'Paint limits: choose the heights, slopes, biomes or floors where your brush may paint (J)' : 'This tool paints no pixels';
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
    `<button id="svLoad" class="go" title="Load it, instead of the painting you have open (Ctrl+Z in the painter brings yours back)">Load</button>
     <button id="svRename" title="Give it the name typed above">Rename</button><button id="svDel" title="Delete this save (click twice)">Delete</button><button id="svDown"></button><button id="svOpen" title="Add a .landpaint file from your computer to your saves, for example one from the game">Open file...</button><span class="grow"></span>`,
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
    // SavesScreen: Download takes the save picked, or else the painting you have open.
    const dn = $('svDown'); dn.textContent = 'Download';
    dn.title = savePick ? 'Download ' + savePick.name + ' as a file. It also opens in the game' : 'Download the painting you have open as a file. It also opens in the game';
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
    try { await dbDo('saves', st => st.put(rec, rec.id)); } catch (x) { return msg('Couldn\'t save: this browser keeps no data here'); }
    saves = saves.filter(s => s !== ex); saves.unshift(rec); savePick = rec; savePickId = rec.id; msg('Saved ' + name); up();
  };
  $('svLoad').onclick = () => {
    const p = savePick; if (!p) return;
    const m = E.importCwpm(new Int8Array(p.bytes), p.name);
    if (m.startsWith('!')) return msg('Couldn\'t load: ' + m.slice(1));
    dlg.close(); toast(m.startsWith('Loaded a ') ? 'Loaded ' + p.name + ' (Ctrl+Z brings your painting back)' : m); refresh();
  };
  $('svRename').onclick = async () => {
    const p = savePick, name = cleanSaveName($('svName').value); if (!p || !name) return;
    if (saves.some(s => s !== p && s.name.toLowerCase() === name.toLowerCase())) return msg('A save called ' + name + ' already exists');
    const rec = { ...p, name };
    try { await dbDo('saves', st => st.put(rec, rec.id)); } catch (x) { return msg('Couldn\'t rename'); }
    saves[saves.indexOf(p)] = rec; savePick = rec; savePickId = rec.id; msg('Renamed to ' + name); up();
  };
  $('svDel').onclick = async () => {
    const p = savePick; if (!p) return;
    if (!arm(p)) return up();
    try { await dbDo('saves', st => st.delete(p.id)); } catch (x) { return msg('Couldn\'t delete'); }
    saves = saves.filter(s => s !== p); savePick = null; msg('Deleted ' + p.name); up();
  };
  $('svDown').onclick = () => {
    if (savePick) return saveBytes(new Uint8Array(savePick.bytes), cleanSaveName(savePick.name) + '.landpaint', 'application/octet-stream');
    E.action('endStroke'); const b = E.exportCwpm(); saveBytes(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), 'painting.landpaint', 'application/octet-stream');
  };
  // SavesScreen.onFilesDrop: what is not a painting is refused; a name that is taken gets a number.
  $('svOpen').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.landpaint,.cwpm'; inp.multiple = true;
    inp.onchange = async () => {
      let added = 0, last = null, bad = 0;
      for (const f of inp.files) {
        const bytes = await f.arrayBuffer(), size = E.paintingSize(new Int8Array(bytes));
        if (size.startsWith('!') || saves.length >= MAX_SAVES) { bad++; continue; }
        const [w, h] = size.split(',').map(Number);
        let base = cleanSaveName(f.name.replace(/\.(landpaint|cwpm)$/i, '')) || 'painting', name = base;
        for (let i = 2; saves.some(s => s.name.toLowerCase() === name.toLowerCase()); i++) name = base + ' ' + i;
        const rec = { id: saves.reduce((m, s) => Math.max(m, s.id), 0) + 1, name, w, h, modified: Date.now(), bytes };
        try { await dbDo('saves', st => st.put(rec, rec.id)); } catch (x) { bad++; continue; }
        saves.unshift(rec); last = rec; added++;
      }
      if (last) { savePick = last; savePickId = last.id; $('svName').value = last.name; }
      msg(added ? (added === 1 ? 'Added ' + last.name : 'Added ' + added + ' paintings') + (bad ? ', ' + bad + ' skipped' : '') : bad ? 'That isn\'t a painting file' : '');
      up();
    };
    inp.click();
  };
  up(); $('svName').focus();
}

// ---- the game's FormScreen: a full-window screen with a header and cards ---------------------------------------------
// Each screen draws itself from its state into its cards (render()), as the game's draw() does every frame; columns keep
// their scroll. Buttons carry data-f="name" (and data-v) and go to the screen's act(name, value, button).
const F = {
  heading: (name, on, flip, tip) => `<div class="fh"><span>${esc(name)}</span>${on === undefined || on === null ? '' : `<button class="fsw${on ? ' on' : ''}" data-f="${flip}" title="${esc(tip || '')}">${on ? 'On' : 'Off'}</button>`}</div>`,
  btn: (label, act, o = {}) => `<button class="fb${o.on ? ' on' : ''}${o.cls ? ' ' + o.cls : ''}" data-f="${act}"${o.v !== undefined ? ` data-v="${esc(String(o.v))}"` : ''}${o.off ? ' disabled' : ''} title="${esc(o.tip || '')}"${o.style ? ` style="${o.style}"` : ''}>${esc(label)}</button>`,
  /** Buttons beside each other over as many rows as their labels need (FormScreen.choice). */
  choice(w, labels, tips, on, act) {
    const widest = Math.max(...labels.map(l => textW(l) + 6));
    let per = Math.max(1, Math.min(labels.length, Math.floor((w + 2) / (widest + 2))));
    while (per > 2 && labels.length % per === 1) per--;
    return `<div class="fch" style="--per:${per}">${labels.map((l, i) => F.btn(l, act, { v: i, on: i === on, tip: tips && tips[i] })).join('')}</div>`;
  },
  /** A label with its value at the right end and a slider under it (FormScreen.slider), 0..1000. */
  slider: (label, value, v, act, tip) => `<div class="fsl"><div class="fsr"><span class="soft">${esc(label)}</span><span>${esc(value)}</span></div>` +
    `<input type="range" min="0" max="1000" step="1" value="${Math.round(Math.max(0, Math.min(1, v)) * 1000)}" data-fs="${act}" title="${esc(tip || '')}"></div>`,
  hint: t => `<p class="fhint">${esc(t)}</p>`,
  /** A list of rows ([id, name, colour, note]) with the picked one lit (FormScreen.list). */
  list: (rows, picked, act, cls = '', none = 'Nothing found') => `<div class="flist ${cls}">${rows.length ? rows.map(([id, n, c, note]) => `<button class="row${id === picked ? ' on' : ''}" data-f="${act}" data-v="${esc(id)}" title="${esc(id.startsWith('#') ? '' : id)}">` +
    `<i class="sw" style="background:${hex(c)}"></i><span class="t">${esc(n)}</span>${note ? `<span class="tag">${esc(note)}</span>` : ''}</button>`).join('') : `<div class="soft empty">${esc(none)}</div>`}</div>`
};
/**
 * Opens a form screen. o: {title, sprite, head: () => [[label, act, opts]] right to left, cards: () => [{cls, html}],
 * act(name, value, el), slide(name, f, el, done), keys(e), close(), after()}.
 */
function openForm(o) {
  E.action('endStroke');
  dlg.innerHTML = `<div class="panel fhead"><span class="ft"><span class="ftp">${o.sprite ? spriteImg(o.sprite) : ''}</span><span class="ftt"></span></span><span class="fhb"></span></div><div class="fbody"></div><div class="ftoast" hidden></div>`;
  dlg.className = 'form';
  const head = dlg.querySelector('.fhb'), body = dlg.querySelector('.fbody'), title = dlg.querySelector('.ftt');
  let toastT;
  const form = {
    render() {
      head.innerHTML = o.head().map(([l, a, opt]) => F.btn(l, a, opt)).reverse().join('');
      title.textContent = o.title;
      const cards = o.cards();
      // Each card keeps its scroll while it is drawn anew.
      const kept = [...body.children].map(c => c.scrollTop);
      if (body.children.length !== cards.length) body.innerHTML = cards.map(() => '<div class="panel fcard"></div>').join('');
      cards.forEach((c, i) => { const el = body.children[i]; el.className = 'panel fcard ' + (c.cls || ''); if (el.dataset.h !== c.html) { el.innerHTML = c.html; el.dataset.h = c.html; } el.scrollTop = kept[i] || 0; });
      for (const r of body.querySelectorAll('input[type=range]')) r.style.setProperty('--p', r.value / 10 + '%');
      fitButtons(dlg);
      o.after && o.after(body, form);
    },
    toast(t) {
      if (!t) return;
      const el = dlg.querySelector('.ftoast'); el.textContent = t; el.hidden = false;
      clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 4000);
    }
  };
  dlg.onclick = e => {
    const b = e.target.closest('[data-f]'); if (!b || b.disabled) return;
    o.act(b.dataset.f, b.dataset.v, b); form.render();
  };
  dlg.oninput = e => {
    const r = e.target.closest('[data-fs]'); if (!r) return;
    r.style.setProperty('--p', r.value / 10 + '%');
    o.slide(r.dataset.fs, r.value / 1000, r, false); form.render();
  };
  dlg.onchange = e => { const r = e.target.closest('[data-fs]'); if (r && o.slide) { o.slide(r.dataset.fs, r.value / 1000, r, true); form.render(); } };
  dlg.onkeydown = e => { if (o.keys && o.keys(e)) { e.preventDefault(); e.stopPropagation(); form.render(); } };
  dlg.onclose = null;
  dlg.addEventListener('close', () => { dlg.oninput = dlg.onchange = dlg.onkeydown = dlg.onclick = null; o.close && o.close(); refresh(true); }, { once: true });
  if (!dlg.open) { dlg.showModal(); document.activeElement?.blur(); }
  form.render();
  return form;
}

// ---- the dragon arena maker (ArenaScreen) ------------------------------------------------------------------------------
const ARENA_PRESETS = [['The game\'s own', 'The arena you know. Ten pillars in a wide ring, and two of them have a cage.'], ['Tight ring', 'Eight pillars close to the middle. Your shots are short, but there isn\'t much room when the dragon lands.'],
  ['Rising spiral', 'Twelve pillars winding outwards, each one taller than the last.'], ['Two camps', 'Two groups facing each other. While you clear one side, the other heals the dragon.'],
  ['Stone forest', 'Crystals hidden between empty pillars. That\'s cover for you, but it\'s hard to aim.'], ['Iron crown', 'Six tall pillars, and every crystal is in a cage, so you have to climb.'],
  ['Crater', 'You fight down in a bowl, with the pillars up on its rim.'], ['Fortress', 'A keep behind a moat over the void, with four ways across.'],
  ['Broken isles', 'Every pillar has an island of its own, with narrow paths between them.']];
const ARENA_GROUNDS = ['As the game makes it', 'As I paint it', 'Hills', 'Crater', 'Moat', 'Islands'];
const ARENA_GROUND_TIPS = ['The End\'s own island. You can paint on it, but without holes or high ground',
  'Paint hills up to Y 84 and holes right into the arena with the Land height and Void layers. Only the middle and the ground under pillars always stay',
  'Rolling hills to hide behind. The dragon flies higher over them', 'The middle lies in a bowl with a high rim round it',
  'A ring of nothing around the middle, with four ways across', 'One island in the middle and one under every pillar, with nothing in between'];
const ARENA = { HALF: 108, OUTER: 90, RING: 60, RING_POINTS: 12, HEAL: 41, FLIGHT_LOW: 73, FLIGHT_HIGH: 93, MIN_TOP: 70, MAX_TOP: 120, MIN_R: 2, MAX_R: 7, GATE_X: 100,
  OBSIDIAN: '#2b2140', OBSIDIAN_LIT: '#5a4684', CRYSTAL: '#ff7ad9', BARS: '#b9bac8', HEALS: '#ff7ad9', ROUND: '#8c80a4', LOW: 60, HIGH: 124, STEPS: 120 };
/** ARGB pixels into a canvas. */
function argbCanvas(px, n, cv) {
  cv = cv || document.createElement('canvas'); cv.width = n; cv.height = n;
  const g = cv.getContext('2d'), im = g.createImageData(n, n), d = new Uint32Array(im.data.buffer);
  for (let i = 0; i < n * n; i++) { const c = px[i]; d[i] = (c & 0xFF00FF00) | (c & 0xFF) << 16 | (c >> 16 & 0xFF); }
  g.putImageData(im, 0, 0);
  return cv;
}
const arenaSmall = [];
let arenaCrystals = null;
const ARENA_PRESET_CRYSTALS = () => arenaCrystals ??= JSON.parse(E.arenaPresetCrystals());
/** Listeners a screen adds to the dialog, all taken off when it closes (the dialog is shared by every screen). */
function dlgOn(type, fn, opts) {
  dlg.addEventListener(type, fn, opts);
  dlg.addEventListener('close', () => dlg.removeEventListener(type, fn, opts), { once: true });
}
function openArena() {
  E.arenaOpen();
  let A = JSON.parse(E.arenaState()), drag = null;
  const pic = document.createElement('canvas');
  let picKey = '';
  const st = () => { A = JSON.parse(E.arenaState()); if (A.toast) form.toast(A.toast); };
  const doIt = (w, a = 0, b = 0, c = 0, d = 0) => { E.arenaDo(w, a, b, c, d); st(); };
  const wide = () => innerWidth / G >= 420;
  const ready = () => ARENA_PRESETS.map(([l, about], i) => {
    if (!arenaSmall[i]) arenaSmall[i] = argbCanvas(E.arenaPicture(i, 6, false, false), 36).toDataURL();
    return `<button class="fready${A.preset === i ? ' on' : ''}" data-f="preset" data-v="${i}" title="${esc(about)}"><img src="${arenaSmall[i]}" alt=""><span><b>${esc(l)}</b><i>${ARENA_PRESET_CRYSTALS()[i]} crystals</i></span></button>`;
  }).join('');
  const land = w => {
    let h = F.heading('Ground') + ARENA_GROUNDS.map((g, i) => F.btn(g, 'ground', { v: i, on: A.ground === i, tip: ARENA_GROUND_TIPS[i] })).join('');
    if (A.ground >= 2) {
      const s = A.strength, what = ['', '', 'Hill height', 'Depth', 'Moat width', 'Gaps'][A.ground];
      const value = A.ground === 2 ? 6 + Math.trunc(17 * s / 100) + ' blocks' : A.ground === 3 ? 8 + Math.trunc(20 * s / 100) + ' blocks' : A.ground === 4 ? 8 + Math.trunc(16 * s / 100) + ' blocks' : s < 34 ? 'narrow' : s < 67 ? 'wide' : 'widest';
      h += F.slider(what, value, s / 100, 'strength', 'How much of it');
      if (A.ground === 5 || A.ground === 4) h += F.btn(A.paths ? 'Paths: on' : 'Paths: off', 'paths', { on: A.paths, tip: A.ground === 5
        ? 'Narrow paths to every island. Without them you need blocks or ender pearls. The way in always stays' : 'Narrow paths to pillars that stand in the moat. The four ways across always stay' });
    }
    return h;
  };
  const fight = () => {
    const n = A.pillars.length, c = A.crystals, healed = A.healed / 1000;
    let h = `<div class="fv">${n + (n === 1 ? ' pillar' : ' pillars')}</div>` + F.hint(c + (c === 1 ? ' crystal' : ' crystals') + (A.caged === 0 ? ', none caged' : ', ' + A.caged + ' caged')) +
      `<div class="fheal"><i style="width:${healed * 100}%"></i></div>` + F.hint(c === 0 ? 'Nothing heals the dragon, so it\'s a short fight' : healed > 0.995 ? 'Heals all the way round' : 'Heals on ' + Math.round(healed * 100) + '% of its round');
    if (A.chained > 0) h += F.hint(A.chained === 1 ? 'Two crystals are so close that one sets off the other' : A.chained + ' pairs of crystals are so close that one sets off the other');
    return h;
  };
  const pillar = w => {
    let h = F.heading('Pillar');
    if (A.picked < 0) return h + F.hint('Click the map to put one down, drag to move it, right-click to take it away.');
    const [, , r, top, cr, real, heals, lifts] = A.pillars[A.picked];
    h += F.choice(w, ['None', 'Open', 'Caged'], ['An empty pillar to hide behind', 'A crystal in the open. One arrow is enough', 'A crystal behind iron bars, so it\'s hard to hit from below'], cr, 'crystal');
    h += F.slider('Height', 'Y ' + top, (top - ARENA.MIN_TOP) / (ARENA.MAX_TOP - ARENA.MIN_TOP), 'top', 'Where its top is. The game\'s own go from Y 76 to 103. The wheel over the map does this too');
    h += F.slider('Width', 2 * r + 1 + ' blocks', (r - ARENA.MIN_R) / (ARENA.MAX_R - ARENA.MIN_R), 'radius', 'Wide ones hide more of you, slim ones are harder to stand on');
    if (real > top) h += F.hint('The ground there pushes it up to Y ' + real);
    if (cr) h += F.hint('Heals on ' + heals + '% of the dragon\'s round');
    if (lifts) h += F.hint('It\'s in the dragon\'s way, but the dragon just climbs over it');
    h += `<div class="soft fsmall">Repeat round the middle</div><div class="fch" style="--per:5">${[2, 3, 4, 6, 8].map(n => F.btn(n + 'x', 'repeat', { v: n, tip: 'This pillar ' + n + ' times, evenly round the middle' })).join('')}</div>`;
    return h + F.btn('Remove', 'remove', { tip: 'Take this pillar away (Delete, or right-click it)' });
  };
  const form = openForm({
    title: 'Dragon arena', sprite: 'ARENA',
    head: () => [['Done', 'done', { cls: 'go', tip: 'Keep this arena (Esc). You can still undo it in the painter' }],
      ['Surprise me', 'surprise', { tip: 'An arena that nobody made up. You get another one with every click' }],
      ['Undo', 'undo', { off: !A.canUndo, tip: 'Take the last change here back (Ctrl+Z, Ctrl+Y brings it back)' }]],
    cards: () => {
      const rw = Math.round(dlg.clientWidth / G), colR = wide() ? Math.max(118, Math.min(180, Math.round(rw * 0.27))) : Math.max(118, Math.round(rw * 0.42));
      const colL = Math.max(112, Math.min(170, Math.round(rw * 0.26)));
      const out = [];
      if (wide()) out.push({ cls: 'acol', html: `<div class="fv">Ready-made</div>${ready()}` + land(colL - 14) });
      out.push({ cls: 'amid', html: '<div class="abox"><canvas id="arMap"></canvas></div><canvas id="arSide"></canvas>' });
      out.push({ cls: 'acol', html: fight() + pillar(colR - 14) + (wide() ? '' : F.heading('Ready-made') + ready() + land(colR - 14)) });
      dlg.style.setProperty('--acl', colL * G + 'px'); dlg.style.setProperty('--acr', colR * G + 'px');
      return out;
    },
    after: (b, fm) => drawArenaMaker(fm),
    act(f, v) {
      if (f === 'done') return dlg.close();
      if (f === 'undo') return doIt('undo');
      if (f === 'surprise') return doIt('surprise');
      if (f === 'preset') return doIt('preset', +v);
      if (f === 'ground') return doIt('ground', +v);
      if (f === 'paths') return doIt('paths');
      if (f === 'crystal') return doIt('crystal', +v);
      if (f === 'repeat') return doIt('repeat', +v);
      if (f === 'remove') return doIt('remove');
    },
    slide(f, x, el, done) {
      if (!el.dataset.held) { el.dataset.held = '1'; E.arenaDo('hold', 0, 0, 0, 0); }
      if (f === 'strength') E.arenaDo('strength', Math.round(x * 100), 0, 0, 0);
      if (f === 'top') E.arenaDo('top', ARENA.MIN_TOP + Math.round(x * (ARENA.MAX_TOP - ARENA.MIN_TOP)), 0, 0, 0);
      if (f === 'radius') E.arenaDo('radius', ARENA.MIN_R + Math.round(x * (ARENA.MAX_R - ARENA.MIN_R)), 0, 0, 0);
      if (done) { delete el.dataset.held; E.arenaDo('release', 0, 0, 0, 0); }
      st();
    },
    keys(e) {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { doIt(e.shiftKey ? 'redo' : 'undo'); return true; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { doIt('redo'); return true; }
      if (e.key === 'Delete' && A.picked >= 0) { doIt('remove'); return true; }
      return false;
    },
    close() { E.arenaDone(); }
  });
  // The map and the heights: drawn in their own pixels, at the game's scale.
  function drawArenaMaker(form) {
    const mapCv = $('arMap'), side = $('arSide'); if (!mapCv) return;
    const card = mapCv.closest('.fcard'), cw = Math.round(card.clientWidth / G), ch = Math.round(card.clientHeight / G);
    const sh = Math.max(40, Math.min(74, Math.round(ch / 4))), box = Math.max(40, Math.min(cw - 8, ch - sh - 12));
    mapCv.width = box * G; mapCv.height = box * G; mapCv.style.width = box * G + 'px'; mapCv.style.height = box * G + 'px';
    side.width = (cw - 8) * G; side.height = (ch - box - 12) * G; side.style.width = side.width + 'px'; side.style.height = side.height + 'px';
    form.box = box; form.sideW = cw - 8; form.sideH = ch - box - 12;
    const key = JSON.stringify([A.pillars, A.ground, A.strength, A.paths]);
    if (key !== picKey) { picKey = key; argbCanvas(E.arenaPicture(-2, 1, false, false), 2 * ARENA.HALF, pic); }
    const g = mapCv.getContext('2d');
    g.imageSmoothingEnabled = false; g.setTransform(G, 0, 0, G, 0, 0);
    g.drawImage(pic, 0, 0, box, box);
    const sx = b => (b + ARENA.HALF) * box / (2 * ARENA.HALF);
    const dot = (bx, bz, size, col) => { g.fillStyle = col; g.fillRect(Math.round(sx(bx)) - (size >> 1), Math.round(sx(bz)) - (size >> 1), size, size); };
    const boxB = (x0, z0, x1, z1, col) => { g.fillStyle = col; g.fillRect(Math.round(sx(x0)), Math.round(sx(z0)), Math.round(sx(x1)) - Math.round(sx(x0)), Math.round(sx(z1)) - Math.round(sx(z0))); };
    for (let k = 0; k < 90; k++) { const a = 2 * Math.PI * k / 90; dot(ARENA.OUTER * Math.cos(a), ARENA.OUTER * Math.sin(a), 1, 'rgba(255,255,255,.5)'); }
    for (let k = 0; k < ARENA.STEPS; k++) {
      const t = (k + 0.5) / ARENA.STEPS * ARENA.RING_POINTS, i = Math.floor(t), a = 2 * Math.PI * i / ARENA.RING_POINTS, b = 2 * Math.PI * (i + 1) / ARENA.RING_POINTS, f = t - i;
      dot(ARENA.RING * (Math.cos(a) * (1 - f) + Math.cos(b) * f), ARENA.RING * (Math.sin(a) * (1 - f) + Math.sin(b) * f), 2, A.round[k] ? ARENA.HEALS : ARENA.ROUND);
    }
    boxB(-3, -3, 4, 4, '#4a4a4a'); boxB(-2, -2, 3, 3, '#101018'); boxB(ARENA.GATE_X - 2, -2, ARENA.GATE_X + 3, 3, ARENA.OBSIDIAN);
    const frame = (x0, z0, x1, z1, col) => { const a = Math.round(sx(x0)), b = Math.round(sx(z0)), c = Math.round(sx(x1)), d = Math.round(sx(z1)); g.fillStyle = col;
      g.fillRect(a, b, c - a, 1); g.fillRect(a, d - 1, c - a, 1); g.fillRect(a, b + 1, 1, d - b - 2); g.fillRect(c - 1, b + 1, 1, d - b - 2); };
    if (A.picked >= 0) {
      const [x, z, r, , cr] = A.pillars[A.picked];
      if (cr) frame(x - ARENA.HEAL, z - ARENA.HEAL, x + ARENA.HEAL + 1, z + ARENA.HEAL + 1, 'rgba(255,122,217,.56)');
      frame(x - r - 2, z - r - 2, x + r + 3, z + r + 3, '#fff');
    }
    // The heights, in the order the dragon passes them, against where it flies.
    const s = side.getContext('2d'), w = form.sideW, h = form.sideH;
    s.setTransform(G, 0, 0, G, 0, 0); s.fillStyle = '#171120'; s.fillRect(0, 0, w, h);
    const lv = l => h - Math.round((l - ARENA.LOW) * h / (ARENA.HIGH - ARENA.LOW));
    s.fillStyle = 'rgba(176,124,232,.25)'; s.fillRect(0, lv(ARENA.FLIGHT_HIGH), w, lv(ARENA.FLIGHT_LOW) - lv(ARENA.FLIGHT_HIGH));
    s.fillStyle = '#ddDDa2'; s.fillRect(0, lv(ARENA.LOW + 1.5), w, h);
    A.order.forEach((pi, k) => {
      const [, , r, , cr, real] = A.pillars[pi], n = A.order.length;
      const cx = Math.floor((k + 0.5) * w / n), hw = Math.max(1, Math.min(r, Math.floor(w / n / 2) - 1)), t = lv(real), on = pi === A.picked;
      s.fillStyle = on ? '#fff' : ARENA.OBSIDIAN_LIT; s.fillRect(cx - hw, t, 2 * hw + 1, h - t);
      s.fillStyle = ARENA.OBSIDIAN; s.fillRect(cx - hw + 1, t + 1, 2 * hw - (on ? 1 : 0), h - t);
      if (cr) { s.fillStyle = ARENA.CRYSTAL; s.fillRect(cx - 1, t - 4, 3, 3); }
      if (cr === 2) { s.fillStyle = ARENA.BARS; s.fillRect(cx - 3, t - 6, 7, 1); s.fillRect(cx - 3, t - 5, 1, 5); s.fillRect(cx + 3, t - 5, 1, 5); }
    });
    mapCv.title = ''; side.title = 'How high the pillars are, in the order the dragon passes them. Drag one up or down. It flies in the violet band: Y ' + ARENA.FLIGHT_LOW + ' to ' + ARENA.FLIGHT_HIGH;
  }
  const blockAt = e => { const r = $('arMap').getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 * ARENA.HALF - ARENA.HALF, ((e.clientY - r.top) / r.height) * 2 * ARENA.HALF - ARENA.HALF]; };
  const levelAt = e => { const r = $('arSide').getBoundingClientRect(); return ARENA.LOW + (r.bottom - e.clientY) * (ARENA.HIGH - ARENA.LOW) / r.height; };
  const room = () => 3.0 * 2 * ARENA.HALF / (form.box || 200);
  dlgOn('contextmenu', e => { if (e.target.id === 'arMap') e.preventDefault(); });
  dlgOn('pointerdown', e => {
    if (e.target.id === 'arMap') {
      const [bx, bz] = blockAt(e);
      doIt('pressMap', bx, bz, e.button === 2 ? 1 : 0, room());
      if (e.button === 0) { drag = 'map'; e.target.setPointerCapture(e.pointerId); }
      form.render();
    } else if (e.target.id === 'arSide' && e.button === 0 && A.pillars.length) {
      const r = e.target.getBoundingClientRect();
      doIt('pressHeights', (e.clientX - r.left) / r.width, levelAt(e));
      drag = 'side'; e.target.setPointerCapture(e.pointerId); form.render();
    }
  });
  dlgOn('pointermove', e => {
    if (drag === 'map') { const [bx, bz] = blockAt(e); doIt('dragMap', bx, bz); form.render(); }
    else if (drag === 'side') { doIt('dragHeights', levelAt(e)); form.render(); }
    else if (e.target.id === 'arMap') { // the game's tooltip over a pillar or the way in
      const [bx, bz] = blockAt(e);
      const over = A.pillars.some(([x, z, r]) => Math.hypot(x - (bx - 0.5), z - (bz - 0.5)) - r - room() < 0);
      e.target.title = over ? 'Drag to move it, right-click to take it away. The wheel makes it higher or lower' : Math.hypot(bx - ARENA.GATE_X, bz) < 6 ? 'Players arrive here' : '';
    }
  });
  dlgOn('pointerup', () => { if (drag) { drag = null; doIt('release'); form.render(); } });
  dlgOn('wheel', e => {
    if (e.target.id !== 'arMap') return;
    e.preventDefault();
    const [bx, bz] = blockAt(e); doIt('wheel', bx, bz, e.deltaY < 0 ? 1 : -1, room()); form.render();
  }, { passive: false });
  addEventListener('resize', form.render);
  dlg.addEventListener('close', () => removeEventListener('resize', form.render), { once: true });
}

// ---- chest loot (LootScreen): the player's loot tables and which of the game's they stand in for -----------------------
/** Tables saved for every painting (the game's landsmith/loot folder): [{name, items}] kept in this browser. */
async function lootLibrary() {
  if (ui.lootLib) return ui.lootLib;
  ui.lootLib = [];
  try {
    const all = await dbDo('kv', st => st.get('lootLibrary'));
    for (const b of all || []) { const r = E.lootRead(new Int8Array(b)); if (r) { const [name, items] = JSON.parse(r); ui.lootLib.push({ name, items, bytes: b }); } }
  } catch (e) { /* storage off */ }
  return ui.lootLib;
}
async function keepLootLibrary() {
  ui.lootLib.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  try { await dbDo('kv', st => st.put(ui.lootLib.map(e => e.bytes), 'lootLibrary')); } catch (e) { /* kept until the page closes */ }
}
/** .landloot files added to the library: how many could be read. */
async function addLootFiles(files) {
  await lootLibrary();
  let n = 0;
  for (const f of files) {
    const buf = await f.arrayBuffer(), r = E.lootRead(new Int8Array(buf));
    if (!r) continue;
    const [name, items] = JSON.parse(r);
    ui.lootLib = ui.lootLib.filter(e => e.name.toLowerCase() !== name.toLowerCase());
    ui.lootLib.push({ name, items, bytes: buf }); n++;
  }
  if (n) await keepLootLibrary();
  return n;
}
const LOOT_ALWAYS = 1000, LOOT_MAX_COUNT = 64, LOOT_MAX_ITEMS = 100, LOOT_OWN = 0xF2C14E;
const lootChanceAt = f => { const v = f * f * LOOT_ALWAYS, step = v < 20 ? 1 : v < 100 ? 5 : 10; return Math.max(1, Math.round(v / step) * step); };
const lootChanceSlider = c => Math.sqrt(c / LOOT_ALWAYS);
const lootCountAt = f => 1 + Math.round(f * f * (LOOT_MAX_COUNT - 1));
const lootCountSlider = n => Math.sqrt((n - 1) / (LOOT_MAX_COUNT - 1));
const lootChanceText = c => c >= LOOT_ALWAYS ? 'Always' : c >= 100 && c % 10 === 0 ? c / 10 + '%' : (c / 10).toFixed(1).replace('.0', '') + '%';
const lootCountText = ([, , min, max]) => max === 1 ? '' : min === max ? '×' + max + '  ' : '×' + min + '-' + max + '  ';
const prettifyId = p => p.slice(Math.max(p.lastIndexOf('/'), p.indexOf(':')) + 1).replace(/_/g, ' ').replace(/(^| )(.)/g, (m, s, c) => s + c.toUpperCase());
const parseLootItems = s => s ? s.split(';').map(p => { const f = p.split(','); return [f[0], +f[1], +f[2], +f[3], f[4] === '1']; }) : [];
const lootItemsText = l => l.map(([i, c, a, b, e]) => [i, c, a, b, e ? 1 : 0].join(',')).join(';');
function lootItemRow(id) {
  if (!ui.itemMap) ui.itemMap = new Map(CATALOG.items.map(r => [r[0], r]));
  return ui.itemMap.get(id);
}

async function openLoot(ref) {
  const lib = await lootLibrary();
  E.lootOpen();
  let B = JSON.parse(E.lootBook());
  const L = { tab: 'mine', side: 'items', open: '', item: 0, gameId: '', queries: {}, focus: null, lib };
  const first = B.tables.find(t => t.ref === ref) || B.tables[0];
  if (first) L.open = first.id; else L.side = 'start';
  const re = () => { B = JSON.parse(E.lootBook()); };
  const table = () => B.tables.find(t => t.id === L.open);
  const items = t => parseLootItems(t.items);
  const op = (o, id = '', a = '', n = 0, m = 0) => { const r = E.lootOp(o, id, a, n, m); re(); if (r.startsWith('!')) { form.toast(r.slice(1)); return ''; } return r; };
  const query = () => L.tab === 'game' ? 'game' : L.side;
  const q = () => L.queries[query()] || '';
  const show = id => { L.open = id; L.item = 0; L.side = 'items'; };
  const swapOf = id => B.swaps.find(s => s[0] === id);
  const gameRows = () => {
    const out = B.swaps.map(([id]) => CATALOG.loot.find(e => e[0] === id) || [id, prettifyId(id.slice(id.lastIndexOf('/') + 1)) + ' (not installed)', 0x888888]);
    out.sort((a, b) => a[1].toLowerCase().localeCompare(b[1].toLowerCase()));
    return [...out, ...CATALOG.loot.filter(e => !swapOf(e[0]))];
  };
  const find = (rows, s) => { s = s.toLowerCase().trim(); return s ? rows.filter(r => r[1].toLowerCase().includes(s) || r[0].toLowerCase().includes(s)) : rows; };
  const entries = list => list.map((i, k) => {
    const e = lootItemRow(i[0]), name = e ? e[1] : prettifyId(i[0]) + ' (not installed)';
    return ['#' + k, i[4] ? name + ', enchanted' : name, e ? e[2] : 0xF0D8C0, lootCountText(i) + lootChanceText(i[1])];
  });
  const search = () => `<div class="fsearch"><input data-fi="search" placeholder="Search..." maxlength="64" value="${esc(q())}" spellcheck="false" autocomplete="off"></div>`;
  const ownRows = () => B.tables.map(t => {
    const it = items(t), e = it.length ? lootItemRow(it[0][0]) : null, n = B.swaps.filter(s => s[1] === t.id).length;
    return [t.id, t.name, e ? e[2] : LOOT_OWN, n ? String(n) : ''];
  });

  const mine = () => {
    const t = table();
    return F.list(ownRows(), L.side === 'start' ? '-' : L.open, 'pick', 'lgo', 'No tables yet') +
      F.btn('+ New...', 'new', { on: L.side === 'start', tip: 'Make a new loot table. Start empty, with one you saved, or with any table of the game' }) +
      `<div class="fch" style="--per:2">${F.btn('Copy', 'copy', { off: !t || B.full, tip: 'Make a second table with the same items, so you can change it' })}${F.btn('Delete', 'delete', { off: !t, tip: 'Delete this table. Chests that use it get their usual loot again' })}</div>`;
  };
  const startRows = () => [['', 'Empty table', 0xF4E8D2, ''], ...L.lib.map((e, i) => ['#' + i, e.name, LOOT_OWN, 'saved']), ...CATALOG.loot.map(([id, n, c]) => [id, n, c, ''])];
  const begin = () => `<div class="fv">Start a new table from</div>` + F.hint('Nothing, one you saved, or a copy of what the game puts in its chests.') + search() +
    F.list(find(startRows(), q()), '-', 'start') +
    F.btn('Add .landloot files...', 'files', { tip: 'Tables saved in the game (its landsmith/loot folder) or by friends. Dropping them on this window works too' });
  const add = t => {
    const have = new Set(items(t).map(i => i[0])), s = q().toLowerCase().trim();
    let rows = find(CATALOG.items.map(([id, n, c]) => [id, n, c, have.has(id) ? 'in it' : '']), s);
    if (s) rows = rows.map((r, i) => [r, i]).sort((a, b) => { const k = r => { const n = r[0][1].toLowerCase(); return n === s ? 0 : n.startsWith(s) ? 1 : 2; }; return k(a) - k(b) || a[1] - b[1]; }).map(r => r[0]);
    return `<div class="fsr"><span>${esc('Add to ' + t.name)}</span><span class="soft">${items(t).length} in it</span></div>` + search() +
      F.list(rows.slice(0, 400), '-', 'addItem', 'lgo') + (rows.length > 400 ? F.hint(rows.length - 400 + ' more: search to find them') : '') +
      F.btn('Back to the table', 'back', { tip: 'Set how likely each item is, and how many' });
  };
  const itemsCard = t => {
    const list = items(t), avg = t.average;
    L.item = Math.max(0, Math.min(L.item, list.length - 1));
    const about = !list.length ? 'Empty chests so far' : avg < 1.05 && avg > 0.95 ? 'About 1 thing in a chest' : avg < 10 ? 'About ' + avg.toFixed(1) + ' things in a chest' : 'About ' + Math.round(avg) + ' things in a chest';
    let h = `<div class="fsearch"><input data-fi="name" maxlength="32" value="${esc(t.name)}" spellcheck="false" autocomplete="off" title="The table's name"></div>` +
      `<p class="fhint${avg > 27 ? ' warn' : ''}">${esc(about)}</p>` + F.list(entries(list), '#' + L.item, 'item', 'lgo', 'Put something in it first') +
      F.btn('+ Add items...', 'addItems', { tip: 'Any item of the game' });
    if (!list.length) return h;
    const i = list[L.item], e = lootItemRow(i[0]), magic = (e && e[3]) || i[4];
    h += F.slider(e ? e[1] : i[0], i[1] >= LOOT_ALWAYS ? 'every chest' : lootChanceText(i[1]) + ' of chests', lootChanceSlider(i[1]), 'chance', 'How likely it is that a chest has this. Every item has its own chance, whatever else is in there');
    h += `<div class="fch" style="--per:2">${F.slider('At least', i[2], lootCountSlider(i[2]), 'min', 'At least this many, if the chest has this item')}${F.slider('At most', i[3], lootCountSlider(i[3]), 'max', 'At most this many, if the chest has this item')}</div>`;
    return h + `<div class="fch" style="--per:2">${F.btn('Enchanted', 'ench', { on: i[4], off: !magic, tip: magic ? 'With a random enchantment. A book becomes an enchanted book' : 'This item can\'t be enchanted' })}${F.btn('Take out', 'out', { tip: 'Take this item out of the table' })}</div>`;
  };
  const games = () => {
    const rows = find(gameRows(), q()).map(r => { const s = swapOf(r[0]); return [r[0], r[1], r[2], s ? (s[2] ? 'Added' : 'Mine') : '']; });
    const all = rows.length > 1 && rows.some(r => r[0] === L.gameId);
    L.shown = rows.map(r => r[0]);
    return search() + F.list(rows, L.gameId, 'game', 'lgo') +
      F.btn('Same for these ' + rows.length, 'sameAll', { off: !all, tip: all ? 'Gives every table in this list the same setting as this one. Search for "village" first to do all village chests at once' : 'Pick a table first' });
  };
  const swap = () => {
    const e = gameRows().find(r => r[0] === L.gameId);
    if (!e) return `<div class="fv">Chests all over the world</div>` + F.hint('Pick a table on the left. You can put your own in its place, or add yours to it. It counts for every chest in this world that uses it, so also for '
      + 'structures of the game and of mods, villages, mine carts. Chests nobody has opened yet change too.') + F.hint('If it\'s only for one building, structure or village, pick the loot in its own panel in the painter.');
    const s = swapOf(e[0]), own = ownRows();
    let h = `<div class="fv">${esc(e[1])}</div><div class="fch" style="--per:3">` + F.btn('As usual', 'swapKind', { v: 0, on: !s, tip: 'What the game puts in it' }) +
      F.btn('Mine', 'swapKind', { v: 1, on: s && !s[2], off: !own.length, tip: own.length ? 'Your table instead of the usual loot' : 'Make a table first' }) +
      F.btn('Both', 'swapKind', { v: 2, on: s && s[2], off: !own.length, tip: own.length ? 'The usual loot, and yours on top of it' : 'Make a table first' }) + '</div>';
    if (!own.length) h += F.btn('Make a table...', 'makeOne', { tip: 'You have no loot table yet to put here' });
    else h += `<div class="soft fsmall">Which of mine</div>` + F.list(own.map(r => [r[0], r[1], r[2], '']), s ? s[1] : '-', 'which', 'lsm');
    const c = CATALOG.lootContents[e[0]];
    h += `<div class="soft fsmall">Usually in it</div>`;
    if (!c) return h + F.hint('Can\'t be read here.');
    h += F.list(entries(c.items), '-', '', 'lgo lro');
    if (c.left > 0) h += F.hint('and ' + c.left + ' more: maps, potions');
    return h;
  };
  const withTable = () => { const s = swapOf(L.gameId); return s ? s[1] : table() ? L.open : B.tables.length ? B.tables[0].id : ''; };

  const form = openForm({
    title: 'Chest loot', sprite: 'CHEST',
    head: () => {
      const t = table(), out = [['Done', 'done', { cls: 'go', tip: 'Back to the painter (Esc)' }], ['Undo', 'undo', { off: !B.canUndo, tip: 'Take back the last change to the loot (Ctrl+Z)' }]];
      if (L.tab === 'mine' && t && L.side === 'items') {
        out.push(['Save', 'save', { off: !items(t).length, tip: 'Keep this table for your other paintings in this browser: it is under New in every painting now' }]);
        out.push(['Download', 'download', { off: !items(t).length, tip: 'This table as a .landloot file: put it in the game\'s landsmith/loot folder, or give it to a friend' }]);
      }
      return out;
    },
    cards: () => {
      const rw = Math.round(dlg.clientWidth / G), lw = Math.max(118, Math.min(210, Math.round((rw - 12) * 2 / 5)));
      dlg.style.setProperty('--lcl', lw * G + 'px');
      const tabs = `<div class="fch" style="--per:2">${F.btn('Mine', 'tab', { v: 'mine', on: L.tab === 'mine', tip: 'The loot tables you made in this painting' })}${F.btn('The game\'s', 'tab', { v: 'game', on: L.tab === 'game', tip: 'The loot tables of the game: put yours in their place, all over the world' })}</div>`;
      const t = table();
      let left, right;
      if (L.tab === 'mine') {
        left = tabs + mine();
        right = L.side === 'add' && t ? add(t) : L.side === 'start' || !t ? begin() : itemsCard(t);
      } else { left = tabs + games(); right = swap(); }
      return [{ cls: 'lcol', html: left }, { cls: 'lright', html: right }];
    },
    after: body => {
      if (!L.focus) return;
      const el = body.querySelector(`[data-fi="${L.focus.fi}"]`);
      if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(L.focus.pos, L.focus.pos); }
    },
    act(f, v) {
      L.focus = null;
      const t = table();
      switch (f) {
        case 'done': return dlg.close();
        case 'undo': op('undo'); if (!table()) { L.open = B.tables.length ? B.tables[0].id : ''; if (!L.open && L.tab === 'mine') L.side = 'start'; } return;
        case 'save': {
          if (!t) return;
          const bytes = E.lootFile(t.id), buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          L.lib = ui.lootLib = ui.lootLib.filter(e => e.name.toLowerCase() !== t.name.toLowerCase());
          ui.lootLib.push({ name: t.name, items: t.items, bytes: buf });
          keepLootLibrary().then(() => { L.lib = ui.lootLib; form.render(); });
          return form.toast('Saved. You\'ll find it under New in every painting now');
        }
        case 'download': if (t) saveBytes(E.lootFile(t.id), (t.id || 'loot') + '.landloot', 'application/octet-stream'); return;
        case 'tab': L.tab = v; if (v === 'mine' && !table()) L.side = 'start'; return;
        case 'pick': return show(v);
        case 'new': L.side = 'start'; return;
        case 'copy': { const id = op('copy', L.open); if (id) show(id); return; }
        case 'delete': {
          if (!t) return;
          op('delete', t.id);
          L.open = B.tables.length ? B.tables[0].id : '';
          form.toast('Deleted ' + t.name + '. Undo brings it back');
          if (!table()) L.side = 'start'; else show(L.open);
          return;
        }
        case 'start': {
          let name = 'Chest loot', list = '', note = '';
          if (v.startsWith('#')) { const e = L.lib[+v.slice(1)]; if (!e) return; name = e.name; list = e.items; }
          else if (v) {
            const c = CATALOG.lootContents[v], e = CATALOG.loot.find(r => r[0] === v);
            if (!c) return form.toast('This table can\'t be read here');
            name = 'My ' + e[1].toLowerCase(); list = lootItemsText(c.items);
            if (c.left > 0) note = c.left === 1 ? '1 thing left out, because maps and potions can\'t be copied' : c.left + ' things left out, because maps and potions can\'t be copied';
          }
          const id = op('new', list, name); if (!id) return;
          show(id);
          if (!list) L.side = 'add';
          if (note) form.toast(note);
          return;
        }
        case 'files': return lootFileIn(form, L);
        case 'addItems': L.side = 'add'; return;
        case 'back': L.side = 'items'; return;
        case 'addItem': {
          if (!t) return;
          const n = items(t).length;
          if (op('add', t.id, v) !== '' || n === items(table()).length) return;
          L.item = n; form.toast('Added ' + lootItemRow(v)[1]);
          return;
        }
        case 'item': L.item = +v.slice(1); return;
        case 'ench': op('ench', t.id, '', L.item); return;
        case 'out': op('out', t.id, '', L.item); return;
        case 'game': L.gameId = v; return;
        case 'sameAll': {
          const s = swapOf(L.gameId), ids = L.shown || [];
          op('swaps', ids.join('\n'), s ? s[1] : '', s && s[2] ? 1 : 0);
          return form.toast((s ? 'Changed: ' : 'As usual: ') + ids.length + ' tables');
        }
        case 'swapKind': op('swap', L.gameId, v === '0' ? '' : withTable(), v === '2' ? 1 : 0); return;
        case 'which': { const s = swapOf(L.gameId); op('swap', L.gameId, v, s && s[2] ? 1 : 0); return; }
        case 'makeOne': L.tab = 'mine'; L.side = 'start'; return;
      }
    },
    slide(f, v, el, done) {
      const t = table(); if (!t) return;
      if (f === 'chance') op('chance', t.id, '', L.item, lootChanceAt(v));
      else if (f === 'min') op('min', t.id, '', L.item, lootCountAt(v));
      else if (f === 'max') op('max', t.id, '', L.item, lootCountAt(v));
      if (done) op('press');
    },
    keys(e) {
      if (e.target.closest && e.target.closest('input[data-fi]')) {
        if (e.key === 'Escape' || e.key === 'Enter') { e.target.blur(); L.focus = null; return true; }
        return false;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { op('undo'); return true; }
      return false;
    },
    close() { scheduleSave(); }
  });
  dlgOn('input', e => {
    const el = e.target.closest('input[data-fi]'); if (!el) return;
    L.focus = { fi: el.dataset.fi, pos: el.selectionStart };
    if (el.dataset.fi === 'search') L.queries[query()] = el.value;
    else if (table() && el.value.trim()) op('name', L.open, el.value);
    form.render();
  });
  dlgOn('dragover', e => e.preventDefault());
  dlgOn('drop', async e => {
    e.preventDefault();
    const n = await addLootFiles([...e.dataTransfer.files]);
    L.lib = ui.lootLib;
    form.toast(n === 0 ? 'No loot table in there (.landloot)' : n === 1 ? '1 table added. You\'ll find it under New' : n + ' tables added. You\'ll find them under New');
    if (n) { L.tab = 'mine'; L.side = 'start'; }
    form.render();
  });
}
function lootFileIn(form, L) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = '.landloot';
  inp.onchange = async () => {
    const n = await addLootFiles([...inp.files]);
    L.lib = ui.lootLib;
    form.toast(n === 0 ? 'No loot table in there (.landloot)' : n === 1 ? '1 table added. You\'ll find it under New' : n + ' tables added. You\'ll find them under New');
    form.render();
  };
  inp.click();
}

// ---- own road styles and village types kept for every painting (the game's landsmith/roads and /villages folders) ------
async function loadMakerLibraries() {
  for (const [key, add] of [['styleLibrary', b => E.addStyleFile(b)], ['villageLibrary', b => E.addVillageFile(b)]]) {
    try { for (const buf of (await dbDo('kv', st => st.get(key))) || []) add(new Int8Array(buf)); } catch (e) { /* storage off */ }
  }
}
/** Keeps a saved file under its name (a newer one of the same name replaces it). */
async function keepMakerFile(key, name, bytes) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  try {
    const all = (await dbDo('kv', st => st.get(key))) || [], test = key === 'styleLibrary' ? b => E.addStyleFile(new Int8Array(b)) : b => E.addVillageFile(new Int8Array(b));
    const kept = all.filter(b => test(b).toLowerCase() !== name.toLowerCase());
    kept.push(buf);
    for (const b of kept) test(b); // the list in the page ends as it is kept
    await dbDo('kv', st => st.put(kept, key));
  } catch (e) { /* kept until the page closes */ }
}

/** A piece of road seen from the side and above (BlockPicture): map colours, as the page has no block pictures. */
function drawIsoSample(cv, sample, sky) {
  const W = cv.width, H = cv.height, g = cv.getContext('2d');
  g.fillStyle = hex(sky); g.fillRect(0, 0, W, H);
  const b = sample.blocks, n = b.length / 5;
  if (!n) return;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const px = (x, z) => x - z, py = (x, y, z) => (x + z) / 2 - y;
  for (let i = 0; i < n; i++) {
    const x = b[i * 5], y = b[i * 5 + 1], z = b[i * 5 + 2];
    x0 = Math.min(x0, px(x, z + 1)); x1 = Math.max(x1, px(x + 1, z)); y0 = Math.min(y0, py(x, y + 1, z)); y1 = Math.max(y1, py(x + 1, y, z + 1));
  }
  const s = Math.max(1, Math.min((W - 8) / (x1 - x0), (H - 8) / (y1 - y0))), ox = (W - (x1 + x0) * s) / 2, oy = (H - (y1 + y0) * s) / 2;
  const order = [...Array(n).keys()].sort((p, q) => (b[p * 5] + b[p * 5 + 2] - b[q * 5] - b[q * 5 + 2]) || (b[p * 5 + 1] - b[q * 5 + 1]));
  const shade = (c, f) => 'rgb(' + [16, 8, 0].map(k => Math.round(((c >> k) & 255) * f)).join(',') + ')';
  const poly = (pts, f) => { g.fillStyle = f; g.beginPath(); pts.forEach(([x, y, z], i) => { const X = ox + px(x, z) * s, Y = oy + py(x, y, z) * s; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.fill(); };
  for (const i of order) {
    let x = b[i * 5], y = b[i * 5 + 1], z = b[i * 5 + 2], c = b[i * 5 + 3] & 0xFFFFFF, shape = b[i * 5 + 4], w = 1, d = 0;
    if (shape === 1) { d = 0.375; w = 0.25; } else if (shape === 2) { d = 0.3; w = 0.4; }
    const a = x + d, e = z + d, h = shape === 2 ? 0.55 : 1;
    poly([[a, y + h, e], [a + w, y + h, e], [a + w, y + h, e + w], [a, y + h, e + w]], shade(c, 1));
    poly([[a, y + h, e + w], [a + w, y + h, e + w], [a + w, y, e + w], [a, y, e + w]], shade(c, 0.8));
    poly([[a + w, y + h, e], [a + w, y + h, e + w], [a + w, y, e + w], [a + w, y, e]], shade(c, 0.62));
  }
}

const STYLE_SLOTS = { PAVING: 'Paving', EDGE: 'Edge', LAMP: 'Lamp post', LIGHT: 'Light', FENCE: 'Fence or hedge', TREE: 'Trees', BRIDGE: 'Bridge block', LINING: 'Tunnel lining' };
const ROAD_SIDES = ['Both sides', 'Left', 'Right', 'In turn'];
const ROAD_BRIDGES = [['Auto', 'Wood for paths and gravel, stone for paved roads'], ['Beams', 'A flat deck on posts'], ['Arches', 'Arches of the bridge\'s block between piers'],
  ['Covered', 'A flat deck with a roof over it'], ['None', 'The road stops at the bank']];
const LIGHT_IDS = ['glowstone', 'sea_lantern', 'shroomlight', 'jack_o_lantern', 'ochre_froglight', 'verdant_froglight', 'pearlescent_froglight', 'crying_obsidian', 'end_rod'];
function blockRows(ids) { return ids.filter(id => CATALOG.allBlocks[id] !== undefined).map(id => [id, CATALOG.blockNames[id] || prettifyId(id), blockTop(id), '']); }
function styleChoices(slot) {
  ui.styleChoices = ui.styleChoices || {};
  const key = slot + S.dim;
  if (ui.styleChoices[key]) return ui.styleChoices[key];
  const full = CATALOG.blocks.map(([id, n]) => [id, n, blockTop(id), '']), all = Object.keys(CATALOG.allBlocks);
  const paving = () => { const top = blockRows(ROAD_BLOCKS[S.dim]), have = new Set(top.map(r => r[0])); return [...top, ...full.filter(r => !have.has(r[0]))]; };
  const posts = leaves => {
    const out = blockRows(all.filter(id => /(_fence|_wall|_bars)$/.test(id) && !/_wall_(sign|banner|torch|head|skull|fan|hanging_sign)$/.test(id) && !/wall_/.test(id.split(':')[1])));
    if (leaves) out.push(...blockRows(all.filter(id => id.endsWith('_leaves'))));
    const have = new Set(out.map(r => r[0]));
    return [...out, ...full.filter(r => !have.has(r[0]))];
  };
  const r = slot === 'PAVING' || slot === 'EDGE' ? paving() : slot === 'TREE' ? CATALOG.trees.map(([id, n]) => [id, n, 0x4F8A3C, ''])
    : slot === 'BRIDGE' ? [['', 'Goes with the paving', 0x9A8A78, ''], ...paving()] : slot === 'LINING' ? [['', 'Bare rock', 0x7F7F7F, ''], ...full]
    : slot === 'LAMP' ? posts(false) : slot === 'FENCE' ? posts(true)
    : [...blockRows(all.filter(id => /(lantern|torch)$/.test(id) && !/wall_torch$/.test(id) && !id.endsWith('jack_o_lantern') && !id.endsWith('sea_lantern'))), ...blockRows(LIGHT_IDS.map(i => 'minecraft:' + i))];
  return ui.styleChoices[key] = r;
}

function openRoadStyle(village) {
  E.styleOpen(!!village, '');
  let R = JSON.parse(E.styleState());
  const L = { slot: 'PAVING', paving: 0, query: '', focus: null };
  const re = () => { R = JSON.parse(E.styleState()); };
  const op = (o, s = '', n = 0, m = 0) => { E.styleOp(o, s, n, m); re(); };
  const nameOf = id => id ? (CATALOG.blockNames[id] || (CATALOG.allBlocks[id] === undefined ? prettifyId(id) + ' (not installed)' : prettifyId(id))) : '';
  const slotRow = (id, name, color, slot, k, tip) => `<button class="row slot${L.slot === slot && (slot !== 'PAVING' || L.paving === k) ? ' on' : ''}" data-f="slot" data-v="${slot}${k === undefined ? '' : ':' + k}" title="${esc(tip)}"><i class="sw" style="background:${hex(color)}"></i><span class="t">${esc(name)}</span></button>`;
  const block = (id, slot, tip, k) => slotRow(id, nameOf(id), id ? blockTop(id) : 0x9A8A78, slot, k, tip);
  const toggle = (label, on, act, tip) => F.btn(label + ': ' + (on ? 'on' : 'off'), act, { on, tip });
  const rowSettings = (r, which) => F.slider('Every', r[1] + ' blocks', (r[1] - 3) / 61, 'spacing:' + which, 'Blocks from one to the next') + sides(r[2], 4, which);
  const sides = (now, n, which) => F.choice(L.w, ROAD_SIDES.slice(0, n), null, now, 'sides:' + which);
  const settings = () => {
    let h = '<div class="fv">Paving</div>';
    const sum = R.paving.reduce((a, p) => a + p[1], 0), more = R.paving.length > 1;
    R.paving.forEach(([id, w], k) => {
      h += `<div class="pave">${block(id, 'PAVING', 'Click, then pick another block in the list', k)}${more ? F.btn('x', 'paveRemove', { v: k, tip: 'Take this block out of the mix' }) : ''}</div>`;
      if (more) h += F.slider('Share', Math.round(w * 100 / sum) + '%', (w - 1) / 19, 'weight:' + k, 'How much of this block is in the mix');
    });
    if (R.paving.length < 8) h += F.btn('Add a block', 'paveAdd', { tip: 'Mix another block into the paving, up to 8' });
    h += F.slider('Worn', R.wear + '%', R.wear / 100, 'wear', 'How worn the road is. Most of what\'s gone is along the edges');
    h += F.slider('Width here', String(R.road), (R.road - 1) / 15, 'road', 'This is only for the picture, each road has its own width');
    h += toggle('Slabs on slopes', R.steps, 'steps', 'Puts slabs where the road goes up, so nobody has to jump. It needs a block that has slabs');
    h += F.heading('Edge', !!R.edge, 'edgeOn', 'A kerb of another block along both sides');
    if (R.edge) h += block(R.edge, 'EDGE', 'Click, then pick the kerb\'s block in the list');
    h += F.heading('Lamps', !!R.lamps, 'lampsOn', 'Lamp posts beside the road');
    if (R.lamps) h += block(R.lamps[0], 'LAMP', 'Click, then pick what the posts are made of') + block(R.light, 'LIGHT', 'Click, then pick the light on the posts') + rowSettings(R.lamps, 'lamps');
    h += F.heading('Fence or hedge', !!R.fence, 'fenceOn', 'Along the road, with gaps where another road joins or a house has its door');
    if (R.fence) h += block(R.fence[0], 'FENCE', 'Click, then pick a fence, a wall, or leaves for a hedge') + sides(R.fence[2], 3, 'fence');
    h += F.heading('Rows of trees', !!R.trees, 'treesOn', 'Trees beside the road, of any kind');
    if (R.trees) { const t = CATALOG.trees.find(r => r[0] === R.trees[0]); h += slotRow(R.trees[0], t ? t[1] : prettifyId(R.trees[0]), 0x4F8A3C, 'TREE', undefined, 'Click, then pick a tree') + rowSettings(R.trees, 'trees'); }
    h += F.heading('Bridges') + F.choice(L.w, ROAD_BRIDGES.map(b => b[0]), ROAD_BRIDGES.map(b => b[1]), R.bridge, 'bridge');
    if (R.bridge !== 4) {
      h += R.bridgeBlock ? block(R.bridgeBlock, 'BRIDGE', R.nether ? 'Click, then pick what bridges are made of. Wood that burns becomes crimson wood here' : 'Click, then pick what bridges are made of')
        : slotRow('', 'Goes with the paving', 0x9A8A78, 'BRIDGE', undefined, 'Click, then pick what bridges are made of');
      h += toggle('Over lakes and sea', R.overWater, 'overWater', R.nether ? 'If it\'s on, you get a bridge over the lava sea too. If it\'s off, the road goes over a dam of rock' : 'If it\'s on, you get a bridge over open water too. If it\'s off, the road goes over a dam of earth');
    }
    h += F.heading('Tunnels') + (R.lining ? block(R.lining, 'LINING', 'Click, then pick what tunnels are lined with') : slotRow('', 'Bare rock', 0x7F7F7F, 'LINING', undefined, 'Click, then pick what tunnels are lined with'));
    return h + toggle('Lights inside', R.tunnelLights, 'tunnelLights', 'Hang the light of the lamps from the roof');
  };
  const picked = () => ({ PAVING: (R.paving[Math.min(L.paving, R.paving.length - 1)] || [''])[0], EDGE: R.edge, LAMP: R.lamps ? R.lamps[0] : '#', LIGHT: R.light,
    FENCE: R.fence ? R.fence[0] : '#', TREE: R.trees ? R.trees[0] : '#', BRIDGE: R.bridgeBlock, LINING: R.lining })[L.slot];
  const find = (rows, s) => { s = s.toLowerCase().trim(); return s ? rows.filter(r => r[1].toLowerCase().includes(s) || r[0].toLowerCase().includes(s)) : rows; };
  const form = openForm({
    title: '', sprite: '',
    head: () => [['Done', 'done', { cls: 'go', tip: 'Use this style (Esc)' }],
      ['Save', 'save', { tip: 'Keep it under this name for other roads and paintings. You\'ll find it in your list of styles in every painting in this browser. Download gives the .landroad file for the game\'s landsmith/roads folder' }],
      ['Download', 'download', { tip: 'This style as a .landroad file, to share or to put in the game\'s landsmith/roads folder' }]],
    cards: () => {
      const rw = Math.round(dlg.clientWidth / G), lw = Math.max(138, Math.min(230, Math.round((rw - 12) * 46 / 100)));
      L.w = lw - 14;
      dlg.style.setProperty('--lcl', lw * G + 'px');
      const what = STYLE_SLOTS[L.slot] + (L.slot === 'PAVING' && R.paving.length > 1 ? ' ' + (L.paving + 1) : '');
      const rows = find(styleChoices(L.slot), L.query);
      return [{ cls: 'lcol', html: settings() },
        { cls: 'lright', html: `<div class="rpic"><canvas id="rsPic"></canvas></div><div class="fv">${esc('Pick: ' + what)}</div>` +
          `<div class="fsearch"><input data-fi="search" placeholder="Search..." maxlength="64" value="${esc(L.query)}" spellcheck="false" autocomplete="off"></div>` +
          F.list(rows.slice(0, 500), picked(), 'pick', 'lgo') + (rows.length > 500 ? F.hint(rows.length - 500 + ' more: search to find them') : '') }];
    },
    after: body => {
      const cv = body.querySelector('#rsPic'), box = cv && cv.parentElement;
      if (cv) {
        const w = Math.max(40, box.clientWidth), h = Math.max(40, box.clientHeight), key = JSON.stringify(R.sample) + w + 'x' + h;
        if (cv.width !== w || cv.height !== h || cv.dataset.k !== key) { cv.width = w; cv.height = h; cv.dataset.k = key; drawIsoSample(cv, R.sample, 0x9CC8E8); }
      }
      if (L.focus) { const el = body.querySelector(`[data-fi="${L.focus.fi}"]`); if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(L.focus.pos, L.focus.pos); } }
    },
    act(f, v) {
      L.focus = null;
      const [a, b] = f.split(':');
      switch (a) {
        case 'done': return dlg.close();
        case 'save': {
          const bytes = E.styleFile();
          keepMakerFile('styleLibrary', R.name, bytes).then(() => form.render());
          return form.toast('Saved as ' + R.name + ': you\'ll find it in your list of styles in every painting now');
        }
        case 'download': return saveBytes(E.styleFile(), (R.name || 'road').replace(/[^\w .-]+/g, '_') + '.landroad', 'application/octet-stream');
        case 'slot': {
          const [s, k] = v.split(':');
          if (L.slot !== s) L.query = '';
          L.slot = s; if (k !== undefined) L.paving = +k;
          return;
        }
        case 'paveRemove': op('paveRemove', '', +v); L.paving = Math.max(0, Math.min(L.paving, R.paving.length - 1)); return;
        case 'paveAdd': op('paveAdd'); L.slot = 'PAVING'; L.paving = R.paving.length - 1; L.query = ''; return;
        case 'steps': case 'overWater': case 'tunnelLights': return op(a);
        case 'edgeOn': op(a); L.slot = 'EDGE'; L.query = ''; return;
        case 'lampsOn': op(a); L.slot = 'LAMP'; L.query = ''; return;
        case 'fenceOn': op(a); L.slot = 'FENCE'; L.query = ''; return;
        case 'treesOn': op(a); L.slot = 'TREE'; L.query = ''; return;
        case 'sides': return op('sides', b, 0, +v);
        case 'bridge': return op('bridge', '', 0, +v);
        case 'pick': {
          const m = { PAVING: 'pave', EDGE: 'edge', LAMP: 'lamp', LIGHT: 'light', FENCE: 'fence', TREE: 'tree', BRIDGE: 'bridgeBlock', LINING: 'lining' }[L.slot];
          return op(m, v, L.paving);
        }
      }
    },
    slide(f, v) {
      const [a, b] = f.split(':');
      if (a === 'weight') op('paveWeight', '', +b, 1 + Math.round(v * 19));
      else if (a === 'wear') op('wear', '', 0, Math.round(v * 20) * 5);
      else if (a === 'road') op('road', '', 0, 1 + Math.round(v * 15));
      else if (a === 'spacing') op('spacing', b, 0, 3 + Math.round(v * 61));
    },
    keys(e) {
      if (e.target.closest && e.target.closest('input[data-fi]')) {
        if (e.key === 'Escape' || e.key === 'Enter') { e.target.blur(); L.focus = null; return true; }
      }
      return false;
    },
    close() { E.styleDone(); if (village) setTimeout(() => openVillageMaker(true)); }
  });
  // The header holds the style's name to type in, as in game.
  const head = dlg.querySelector('.ftt');
  head.innerHTML = `<input class="fname" data-fi="name" maxlength="24" value="${esc(R.name)}" spellcheck="false" autocomplete="off" title="Name of the style">`;
  dlg.querySelector('.ftp').hidden = true;
  form.render = (r => () => { const n = head.querySelector('input'); r(); if (!head.querySelector('input')) head.replaceChildren(n); })(form.render);
  dlgOn('input', e => {
    const el = e.target.closest('input[data-fi]'); if (!el) return;
    if (el.dataset.fi === 'name') { op('name', el.value); return; }
    L.focus = { fi: el.dataset.fi, pos: el.selectionStart };
    L.query = el.value;
    form.render();
  });
}

// ---- the village maker (VillageScreen) -----------------------------------------------------------------------------------
const VILLAGE_WALLS = [['None', 'No wall'], ['Palisade', 'Pointed logs'], ['Stone wall', 'A wall with a walkway, battlements and gate towers'], ['Fence', 'A low fence or hedge']];
function openVillageMaker(resume) {
  if (!resume && !E.villageOpen()) return toast('Pick a village type first');
  let V = JSON.parse(E.villageState());
  const L = ui.villageMaker && resume ? ui.villageMaker : (ui.villageMaker = { tab: 'houses', pick: 'street', shown: V.houses.length ? V.houses[0].b : '', fromVillage: true, queries: ['', ''], focus: null, skipDone: false });
  L.skipDone = false;
  const re = () => { V = JSON.parse(E.villageState()); };
  const op = (o, b = '', n = 0) => { const r = E.villageOp(o, b, n); re(); if (r.startsWith('!')) form.toast(r.slice(1)); };
  const chosen = b => V.houses.find(h => h.b === b);
  const find = (rows, s) => { s = s.toLowerCase().trim(); return s ? rows.filter(r => r[1].toLowerCase().includes(s) || r[0].toLowerCase().includes(s)) : rows; };
  const search = i => `<div class="fsearch"><input data-fi="search" placeholder="Search..." maxlength="64" value="${esc(L.queries[i])}" spellcheck="false" autocomplete="off"></div>`;
  const chosenHouses = w => {
    const n = V.houses.length, sum = Math.max(1, V.houses.reduce((a, h) => a + h.weight, 0));
    const rows = [];
    if (V.centre) rows.push(['#centre', 'Middle: ' + V.centre.name, 0xF2C14E, '']);
    for (const h of V.houses) rows.push([h.b, h.name, h.c, h.weight === 0 ? h.min + 'x' : Math.round(h.weight * 100 / sum) + '%']);
    const h = L.fromVillage ? chosen(L.shown) : null, centre = L.fromVillage && L.shown === '#centre' && V.centre;
    let out = `<div class="fv">${n === 1 ? '1 kind of house' : n + ' kinds of house'}</div>` + F.list(rows, L.fromVillage ? L.shown : '', 'shownMine', 'lgo');
    if (h) {
      out += F.slider('How often', h.weight === 0 ? 'at least only' : h.weight + ' of 10', h.weight / 10, 'weight', 'Compared to the others: 10 comes ten times as often as 1. At 0 you only get the number under At least');
      out += F.slider('At least', h.min === 0 ? 'none' : String(h.min), Math.sqrt(h.min / 99), 'min', 'You get at least this many, as long as there\'s room');
      out += F.slider('At most', h.max === 0 ? 'any number' : String(h.max), h.max === 0 ? 1 : Math.sqrt(h.max / 100), 'max', 'The most you can get, for when you want one town hall and two smithies');
      out += F.slider('Height', h.lift === 0 ? 'on the ground' : h.lift > 0 ? h.lift + ' up' : -h.lift + ' deep', (h.lift + 16) / 32, 'lift', 'How deep it stands in the ground. It\'s already right for the game\'s houses, and for yours it\'s read from the door');
      out += `<div class="fch" style="--per:3">${F.btn('Turn', 'turn', { tip: 'Turn another side to the street. The front is on the left in the picture' })}${F.btn('Middle', 'toMiddle', { tip: 'Build it in the middle of the village, on a square' })}${F.btn('Remove', 'remove', { tip: 'Take it out of the village' })}</div>`;
    } else if (centre) {
      out += `<div class="fch" style="--per:2">${F.btn('Turn', 'turnCentre', { tip: 'Another side to the main street' })}${F.btn('Open square', 'openSquare', { tip: 'Put nothing in the middle, so it\'s an open square' })}</div>`;
      out += F.btn('Remove all houses', 'removeAll', { off: !n, tip: 'Start with an empty list' });
    } else out += F.btn('Remove all houses', 'removeAll', { off: !n, tip: 'Start with an empty list' });
    return out;
  };
  const otherHouses = () => {
    const id = L.shown === '#centre' && V.centre ? V.centre.b : L.shown, info = id ? JSON.parse(E.villageBuilding(id)) : null;
    let out = '<div class="vpic"><canvas id="vmPic"></canvas>';
    if (info) out += `<span class="vinfo">${esc(info.x + ' x ' + info.z + ', ' + info.y + ' high' + (info.beds <= 0 ? '' : info.beds === 1 ? ', 1 bed' : ', ' + info.beds + ' beds'))}</span>`;
    out += '</div>';
    const can = !L.fromVillage && !!info, inIt = can && !!chosen(id);
    out += `<div class="fch" style="--per:2">${F.btn(inIt ? 'Added' : 'Add', 'add', { off: !can || inIt || V.houses.length >= 100, tip: 'Put this house in the village' })}${F.btn('As the middle', 'asMiddle', { off: !can, tip: 'Build it in the middle of the village, on a square' })}</div>`;
    const rows = find(V.offers.map(([b, n, c, from]) => [b, n, c, chosen(b) ? 'in' : '']), L.queries[0]);
    return out + search(0) + F.list(rows.slice(0, 500), L.fromVillage ? '' : L.shown, 'shownOffer', 'lgo') +
      (rows.length > 500 ? F.hint(rows.length - 500 + ' more: search to find them') : '') + (V.offers.length ? '' : F.hint('No houses to pick: add building files under Structures, Buildings'));
  };
  const streets = w => {
    let h = '<div class="fv">Layout</div>' + F.choice(w, LAYOUTS.map(l => l[0]), LAYOUTS.map(l => l[1]), V.layout, 'layout');
    h += F.slider('Houses', String(V.count), houseSlider(V.count), 'count', 'How many houses it gets, as long as there\'s room');
    h += F.slider('Room between', V.gap + (V.gap === 1 ? ' block' : ' blocks'), V.gap / MAX_GAP, 'gap', 'Blocks between one house and the next');
    h += F.heading('Streets') + F.btn(V.street, 'pickStreet', { on: L.pick === 'street', tip: 'Click, then pick a road style in the list' });
    h += F.btn('Edit this style', 'editStreet', { tip: 'Blocks, lamps, hedges and trees along the streets' });
    h += F.slider('Main street', V.mainWidth + ' wide', (V.mainWidth - 1) / 8, 'mainWidth', 'Side streets are a little narrower');
    h += F.heading('Wall') + F.choice(w, VILLAGE_WALLS.map(x => x[0]), VILLAGE_WALLS.map(x => x[1]), V.wall, 'wall');
    if (V.wall !== 0) h += F.btn(V.wallBlock ? V.wallName : 'Its usual block', 'pickWall', { on: L.pick === 'wall', tip: 'Click, then pick what the wall is made of' });
    h += F.heading('People') + F.slider('Villagers', V.villagers === 0 ? 'abandoned' : V.villagers + '% of the beds', V.villagers / 100, 'villagers', 'At 0 nobody lives there, and it\'s dark and full of cobwebs');
    return h + F.btn('Iron golem: ' + (V.golem ? 'yes' : 'no'), 'golem', { on: V.golem, tip: 'One stands guard from the start' });
  };
  const planAndPicker = () => {
    let h = '<div class="vplan"><canvas id="vmPlan"></canvas></div>' + F.btn('Another variation', 'seed', { tip: 'The same village laid out in another way' });
    if (L.pick === 'wall' && V.wall !== 0) {
      const rows = [['', 'Its usual block', 0x9A8A78, ''], ...styleChoices('FENCE')];
      return h + search(1) + F.list(find(rows, L.queries[1]).slice(0, 500), V.wallBlock, 'wallBlock', 'lgo');
    }
    return h + F.list(V.streets.map(([id, n, c]) => [id, n, c, '']), V.streetNow >= 0 ? '#' + V.streetNow : '', 'street', 'lgo');
  };
  const form = openForm({
    title: '', sprite: '',
    head: () => [['Done', 'done', { cls: 'go', tip: 'Use this village type (Esc)' }],
      ['Save', 'save', { off: !V.houses.length, tip: 'Keep it under this name for other paintings. You\'ll find it in your list of villages in every painting in this browser. Your own buildings are inside it' }],
      ['Download', 'download', { off: !V.houses.length, tip: 'This village type as a .landvillage file, to share or to put in the game\'s landsmith/villages folder' }],
      ['Layout', 'tab', { v: 'streets', off: L.tab === 'streets', tip: 'How it is laid out, its streets, its wall and its people' }],
      ['Houses', 'tab', { v: 'houses', off: L.tab === 'houses', tip: 'Which houses, and how many of each' }]],
    cards: () => {
      const rw = Math.round(dlg.clientWidth / G), lw = Math.max(138, Math.min(240, Math.round((rw - 12) * 44 / 100)));
      dlg.style.setProperty('--lcl', lw * G + 'px');
      return L.tab === 'houses' ? [{ cls: 'lcol', html: chosenHouses(lw - 14) }, { cls: 'lright', html: otherHouses() }]
        : [{ cls: 'lcol', html: streets(lw - 14) }, { cls: 'lright', html: planAndPicker() }];
    },
    after: body => {
      const pic = body.querySelector('#vmPic');
      if (pic) {
        const id = L.shown === '#centre' && V.centre ? V.centre.b : L.shown, h = chosen(id) || (L.shown === '#centre' ? V.centre : null);
        const box = pic.parentElement, w = box.clientWidth, hh = box.clientHeight - 12 * G;
        drawTopDown(pic, id ? E.templateThumb(id) : null, w, hh, h ? h.front : 2);
      }
      const plan = body.querySelector('#vmPlan');
      if (plan) drawVillagePlan(plan, V);
      if (L.focus) { const el = body.querySelector(`[data-fi="${L.focus.fi}"]`); if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(L.focus.pos, L.focus.pos); } }
    },
    act(f, v) {
      L.focus = null;
      const h = L.fromVillage ? chosen(L.shown) : null;
      switch (f) {
        case 'done': return dlg.close();
        case 'tab': L.tab = v; return;
        case 'save': {
          const bytes = E.villageFile();
          keepMakerFile('villageLibrary', V.name, bytes).then(() => form.render());
          return form.toast('Saved as ' + V.name + ': you\'ll find it in your list of villages in every painting now');
        }
        case 'download': return saveBytes(E.villageFile(), (V.name || 'village').replace(/[^\w .-]+/g, '_') + '.landvillage', 'application/octet-stream');
        case 'shownMine': L.shown = v; L.fromVillage = true; return;
        case 'shownOffer': L.shown = v; L.fromVillage = false; return;
        case 'turn': case 'toMiddle': if (h) op(f, h.b); return;
        case 'remove': {
          if (!h) return;
          const at = V.houses.indexOf(h);
          op('remove', h.b);
          L.shown = V.houses.length ? V.houses[Math.min(at, V.houses.length - 1)].b : '';
          return;
        }
        case 'turnCentre': return op(f);
        case 'openSquare': op(f); L.shown = V.houses.length ? V.houses[0].b : ''; return;
        case 'removeAll': return op(f);
        case 'add': case 'asMiddle': return op(f, L.shown);
        case 'layout': case 'wall': return op(f, '', +v);
        case 'pickStreet': L.pick = 'street'; return;
        case 'pickWall': L.pick = 'wall'; return;
        case 'editStreet': L.skipDone = true; dlg.close(); return;
        case 'seed': case 'golem': return op(f);
        case 'street': return op('street', '', +v.slice(1));
        case 'wallBlock': return op('wallBlock', v);
      }
    },
    slide(f, v) {
      const h = L.fromVillage ? chosen(L.shown) : null;
      if (f === 'weight' && h) op('weight', h.b, Math.round(v * 10));
      else if (f === 'min' && h) op('min', h.b, Math.round(v * v * 99));
      else if (f === 'max' && h) { const n = Math.round(v * v * 100); op('max', h.b, n >= 100 ? 0 : Math.max(1, n)); }
      else if (f === 'lift' && h) op('lift', h.b, Math.round(v * 32) - 16);
      else if (f === 'count') op('count', '', housesAt(v));
      else if (f === 'gap') op('gap', '', Math.round(v * MAX_GAP));
      else if (f === 'mainWidth') op('mainWidth', '', 1 + Math.round(v * 8));
      else if (f === 'villagers') op('villagers', '', Math.round(v * 20) * 5);
    },
    keys(e) {
      if (e.target.closest && e.target.closest('input[data-fi]') && (e.key === 'Escape' || e.key === 'Enter')) { e.target.blur(); L.focus = null; return true; }
      return false;
    },
    close() {
      if (L.skipDone) return setTimeout(() => openRoadStyle(true));
      const r = E.villageDone();
      if (r.startsWith('!')) toast(r.slice(1));
      ui.villageMaker = null;
      scheduleSave();
    }
  });
  const head = dlg.querySelector('.ftt');
  head.innerHTML = `<input class="fname" data-fi="name" maxlength="24" value="${esc(V.name)}" spellcheck="false" autocomplete="off" title="Name of the village type">`;
  dlg.querySelector('.ftp').hidden = true;
  form.render = (r => () => { const n = head.querySelector('input'); r(); if (!head.querySelector('input')) head.replaceChildren(n); })(form.render);
  dlgOn('input', e => {
    const el = e.target.closest('input[data-fi]'); if (!el) return;
    if (el.dataset.fi === 'name') { op('name', el.value); return; }
    L.focus = { fi: el.dataset.fi, pos: el.selectionStart };
    L.queries[L.tab === 'houses' ? 0 : 1] = el.value;
    form.render();
  });
}
/** A building from above, turned so its front faces left as in game (the page has no block pictures to show it from the side). */
function drawTopDown(cv, th, w, h, front) {
  cv.width = Math.max(10, w); cv.height = Math.max(10, h);
  const g = cv.getContext('2d');
  g.fillStyle = '#CFE3C0'; g.fillRect(0, 0, cv.width, cv.height);
  if (!th || !th[0] || !th[1]) return;
  const cx = th[0], cz = th[1], turn = (front + 1) & 3; // front 3 (west) already faces left
  const src = document.createElement('canvas'); src.width = cx; src.height = cz;
  const sg = src.getContext('2d'), img = sg.createImageData(cx, cz);
  for (let i = 0; i < cx * cz; i++) { const c = th[2 + i]; if (!c) continue; img.data[i * 4] = (c >> 16) & 255; img.data[i * 4 + 1] = (c >> 8) & 255; img.data[i * 4 + 2] = c & 255; img.data[i * 4 + 3] = 255; }
  sg.putImageData(img, 0, 0);
  const tw = turn & 1 ? cz : cx, tz = turn & 1 ? cx : cz, s = Math.max(1, Math.floor(Math.min((cv.width - 8) / tw, (cv.height - 8) / tz)));
  g.save(); g.imageSmoothingEnabled = false;
  g.translate(cv.width / 2, cv.height / 2); g.rotate(turn * Math.PI / 2);
  g.fillStyle = hex(INK); g.fillRect(-cx * s / 2 - G, -cz * s / 2 - G, cx * s + 2 * G, cz * s + 2 * G);
  g.drawImage(src, -cx * s / 2, -cz * s / 2, cx * s, cz * s);
  g.restore();
}
/** VillageScreen.plan: the village laid out on flat land. */
function drawVillagePlan(cv, V) {
  const box = cv.parentElement, w = box.clientWidth, h = box.clientHeight;
  cv.width = Math.max(10, w); cv.height = Math.max(10, h);
  const g = cv.getContext('2d');
  g.fillStyle = '#A9C98A'; g.fillRect(0, 0, w, h);
  const p = V.plan;
  if (!p) { g.fillStyle = hex(0x6E5444); g.font = 8 * G + "px 'Landsmith Pixel'"; g.textBaseline = 'top'; g.fillText('Add houses first', 6 * G, 6 * G); return; }
  const b = [1e9, 1e9, -1e9, -1e9], grow = (x, z, dx, dz) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x + dx); b[3] = Math.max(b[3], z + dz); };
  for (const q of p.houses) grow(...q.r);
  for (const r of p.streets) for (let i = 0; i < r.p.length; i += 2) grow(r.p[i] - 3, r.p[i + 1] - 3, 6, 6);
  if (p.wall) for (let i = 0; i < p.wall.length; i += 2) grow(p.wall[i] - 2, p.wall[i + 1] - 2, 4, 4);
  if (b[0] > b[2]) return;
  const f = Math.min(4 * G, Math.min((w - 8 * G) / (b[2] - b[0]), (h - 8 * G) / (b[3] - b[1])));
  const ox = w / 2 - (b[0] + b[2]) / 2 * f, oy = h / 2 - (b[1] + b[3]) / 2 * f;
  const fill = (x0, z0, x1, z1, c) => { const ax = Math.round(ox + x0 * f), az = Math.round(oy + z0 * f); g.fillStyle = hex(c); g.fillRect(ax, az, Math.max(1, Math.round(ox + x1 * f) - ax), Math.max(1, Math.round(oy + z1 * f) - az)); };
  const line = (pts, width, c) => {
    const half = Math.max(0.5 / f, width / 2);
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const len = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]), n = Math.max(1, Math.ceil(len / Math.max(half, 0.8 / f)));
      for (let k = 0; k <= n; k++) { const x = pts[i] + 0.5 + (pts[i + 2] - pts[i]) * k / n, z = pts[i + 1] + 0.5 + (pts[i + 3] - pts[i + 1]) * k / n; fill(x - half, z - half, x + half, z + half, c); }
    }
  };
  if (p.square) fill(p.square[0], p.square[1], p.square[2], p.square[3], V.streetColor);
  for (const r of p.streets) line(r.p, r.w, V.streetColor);
  if (p.wall) line(p.wall, 2, 0x6B5A4A);
  for (const q of p.houses) { const [x, z, dx, dz] = q.r; fill(x - 0.6, z - 0.6, x + dx + 0.6, z + dz + 0.6, INK); fill(x + 0.2, z + 0.2, x + dx - 0.2, z + dz - 0.2, q.c); }
  const n = p.count + (p.count === 1 ? ' house' : ' houses');
  g.font = 8 * G + "px 'Landsmith Pixel'"; g.textBaseline = 'top';
  const tw = g.measureText(n).width;
  g.fillStyle = 'rgba(255,248,234,0.9)'; g.fillRect(3 * G, h - 14 * G, tw + 6 * G, 11 * G);
  g.fillStyle = hex(INK); g.fillText(n, 6 * G, h - 12 * G);
}

// ---- region rules (RegionRulesScreen) --------------------------------------------------------------------------------
const rulePercent = p => p === 100 ? 'Normal' : p === 0 ? 'None' : p + '%';
/** 0 to 100% on the left half, 100 to 400% on the right, in steps of 5 and 25. */
const ruleSlider = p => p <= 100 ? p / 200 : 0.5 + (p - 100) / 600;
const ruleAt = f => f <= 0.5 ? Math.round(f * 40) * 5 : 100 + Math.round((f - 0.5) * 24) * 25;
const RULE_STRUCTURES = [['As the painting', 'The same as the setting for the whole painting'], ['All', 'Everything the game and your mods would build, like villages, temples and mineshafts'],
  ['Underground', 'Only what you can\'t see from above, like mineshafts and trial chambers'], ['None', 'Nothing builds itself here. What you place yourself still does']];
const RULE_MOBS = [['Normal', 'Usual', 'As usual for the biome'], ['Never', 'Never', 'Never shows up here by itself, and that includes phantoms and patrols'], ['Rare', 'Rare', 'A quarter as often as usual'],
  ['Often', 'Often', 'Four times as often as usual'], ['Also here', 'Add', 'Lives here even if the biome doesn\'t have it. It still needs a spot where it can stand, like grass, darkness or water']];
function openRegionRules() {
  let R = JSON.parse(E.rulesState());
  if (!R) return;
  const L = { tab: 0, picked: ['', ''], queries: ['', ''], focus: null, order: [null, null] };
  const re = () => { R = JSON.parse(E.rulesState()); };
  const op = (o, id = '', n = 0) => { E.rulesOp(o, id, n); re(); };
  const ruled = (t, id) => (t === 0 ? R.mobs : R.ores)[id] !== undefined;
  /** What has a rule first, then everything else; the order stays while the tab is open, so rows do not jump. */
  const all = t => {
    if (L.order[t]) return L.order[t];
    const from = t === 0 ? CATALOG.mobs : CATALOG.oreKinds, ids = Object.keys(t === 0 ? R.mobs : R.ores);
    const out = ids.map(id => from.find(e => e[0] === id) || [id, prettifyId(id) + ' (not installed)', 0x888888]);
    return L.order[t] = [...out, ...from.filter(e => !ids.includes(e[0]))];
  };
  const amount = (label, v, act, tip) => F.slider(label, rulePercent(v), ruleSlider(v), act, tip).replace('<input', '<input class="mid"');
  const left = () => {
    let h = '<div class="soft fsmall">Random structures</div><div class="fch" style="--per:2">' + RULE_STRUCTURES.map(([n, t], i) => F.btn(n, 'structures', { v: i, on: R.structures === i, tip: t })).join('') + '</div>';
    h += amount('Monsters', R.monsters, 'monsters', 'At 0 there are none, except mobs you set to Also here. Spawners, raids and mobs that belong to a structure stay');
    h += amount('Animals', R.animals, 'animals', 'The herds a new world starts with, and those that come later. Bats too');
    h += amount('Water life', R.water, 'water', 'Fish, squid, dolphins and the like');
    h += F.hint('The rules for mobs work right away. Structures and ores only change in land that\'s made from now on.');
    if (R.others) h += F.btn('Use for all regions', 'all', { tip: 'Every region gets these rules. Ctrl+Z in the painter takes it back' });
    return h;
  };
  const right = () => {
    const t = L.tab, n = k => Object.keys(k).length;
    let h = `<div class="fch" style="--per:2">${F.btn(n(R.mobs) ? 'Mobs (' + n(R.mobs) + ')' : 'Mobs', 'tab', { v: 0, on: t === 0, tip: 'A rule for a single mob' })}${F.btn(n(R.ores) ? 'Ores (' + n(R.ores) + ')' : 'Ores', 'tab', { v: 1, on: t === 1, tip: 'Change how much there is of one ore, on top of what the Ores layer does' })}</div>`;
    h += `<div class="fsearch"><input data-fi="search" placeholder="Search..." maxlength="64" value="${esc(L.queries[t])}" spellcheck="false" autocomplete="off"></div>`;
    const s = L.queries[t].toLowerCase().trim();
    const rows = all(t).filter(r => !s || r[1].toLowerCase().includes(s) || r[0].includes(s)).map(([id, name, c]) => {
      const v = !ruled(t, id) ? '' : t === 0 ? RULE_MOBS[R.mobs[id]][0] : rulePercent(R.ores[id]);
      return [id, name, c, v];
    });
    h += F.list(rows, L.picked[t], 'pick', 'lgo rules');
    const id = L.picked[t], e = all(t).find(r => r[0] === id);
    if (!e) return h + `<div class="rfoot">${F.hint(t === 0 ? 'Click a mob to give it a rule here' : 'Click an ore to set how much there is here')}</div>`;
    if (t === 1) { const v = R.ores[id] !== undefined ? R.ores[id] : 100; return h + `<div class="rfoot">${amount(e[1], v, 'ore', '')}</div>`; }
    const now = R.mobs[id] !== undefined ? R.mobs[id] : 0;
    return h + `<div class="rfoot"><div class="fv">${esc(e[1])}</div><div class="fch" style="--per:5">${RULE_MOBS.map(([a, b, tip], i) => F.btn(L.brief ? b : a, 'mob', { v: i, on: now === i, tip })).join('')}</div></div>`;
  };
  const form = openForm({
    title: R.label + ': rules', sprite: '',
    head: () => [['Done', 'done', { cls: 'go', tip: 'Back to the painter (Esc)' }], ['Clear', 'clear', { off: R.none, tip: 'Make this region the same as the rest of the world again' }]],
    cards: () => {
      const rw = Math.round(dlg.clientWidth / G), lw = Math.max(140, Math.min(200, Math.round((rw - 12) * 2 / 5)));
      dlg.style.setProperty('--lcl', lw * G + 'px');
      return [{ cls: 'lcol', html: left() }, { cls: 'lright', html: right() }];
    },
    after: (body, fm) => {
      for (const b of body.querySelectorAll('.rules .row .tag')) if (b.textContent === 'Never' || b.textContent === 'None') b.classList.add('warn'); else if (b.textContent) b.classList.add('go');
      // As in game: the short words ("Usual", "Add") when a mob button is under 46 pixels wide.
      const mb = body.querySelector('[data-f="mob"]');
      if (mb && (mb.offsetWidth < 46 * G) !== !!L.brief) { L.brief = !L.brief; return queueMicrotask(() => fm.render()); }
      if (L.focus) { const el = body.querySelector(`[data-fi="${L.focus.fi}"]`); if (el && document.activeElement !== el) { el.focus(); el.setSelectionRange(L.focus.pos, L.focus.pos); } }
    },
    act(f, v) {
      L.focus = null;
      switch (f) {
        case 'done': return dlg.close();
        case 'clear': op('clear'); L.order = [null, null]; return;
        case 'structures': return op('structures', '', +v);
        case 'all': return op('all');
        case 'tab': L.tab = +v; L.order[L.tab] = null; return;
        case 'pick': L.picked[L.tab] = v; return;
        case 'mob': return op('mob', L.picked[0], +v);
      }
    },
    slide(f, v) {
      if (f === 'ore') op('ore', L.picked[1], ruleAt(v));
      else op(f, '', ruleAt(v));
    },
    keys(e) {
      if (e.target.closest && e.target.closest('input[data-fi]') && (e.key === 'Escape' || e.key === 'Enter')) { e.target.blur(); L.focus = null; return true; }
      return false;
    }
  });
  const sw = dlg.querySelector('.ftp'); sw.innerHTML = `<i class="sw big" style="background:${hex(R.color)}"></i>`;
  dlgOn('input', e => {
    const el = e.target.closest('input[data-fi]'); if (!el) return;
    L.focus = { fi: 'search', pos: el.selectionStart };
    L.queries[L.tab] = el.value;
    form.render();
  });
}
