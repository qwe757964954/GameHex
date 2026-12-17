/**
 * 大地图布局编辑器（`/bigmap.html`）。
 *
 * 定位：**只编辑布局**（谁在哪），不碰运行态（归属/积分/快照）。数值仍在 `BigMap-*` 配置表。
 *
 * 三个约束写在这里，改代码前先读：
 * 1. 几何必须与客户端 `core/hex/HexGridLayout` 同口径（36×42、偶列下移 10.5）；
 *    这里是**逻辑坐标**。领地/旧版视图按 92.25×90 分轴放大（`BIGMAP_EDITOR_TO_VIEW_SCALE`），
 *    当前大世界页用 `BIGMAP_TILE_WIDTH=235` 画布，别拿 92.25 去量大地图。
 * 2. 校验只有一份权威实现（`formats/bigmap-format.js`，与 TS 的 parseBigMapLayout 对拍过）。
 * 3. 保存走 PUT，发布走 POST（发布才会写 `assets/resources/config/bigmap-maps/` 并做配置表对账）。
 */
import {
  BIGMAP_LAYOUT_KIND,
  BIGMAP_LAYOUT_VERSION,
  circleHexes,
  deriveAdjacentCities,
  hexDistance,
  hexNeighbors,
  normalizeBigmapLayout,
  poissonSpawnPoints,
} from '/formats/bigmap-format.js';
import { extendStroke, rangeStroke, terrainStroke } from '/formats/bigmap-brush.js';
import { checkLayoutCatalog, findMapTarget, resolveCampId } from '/formats/bigmap-catalog.js';
import { visibleInterval, zoomScrollOffset } from '/formats/bigmap-viewport.js';
import { bindZoomSlider, setDirtyBadge, syncZoomSlider, zoomPercentLabel } from '/formats/ui-kit.js';

const NS = 'http://www.w3.org/2000/svg';
/** 逻辑网格：与 `HEX_GRID_LOGICAL_*` 一致（36 / 42），别改成 √3R —— 那会与客户端差 1%。 */
const X = 36;
const Y = 42;
const R = 24;
const PHASE = Y / 4;
const PAD = 44;
/** 分块行数：100×100 全量挂 DOM 会卡，按块懒建。 */
const CHUNK_ROWS = 8;

const $ = (id) => document.getElementById(id);
const svg = $('map');
const stage = $('stage');
const overview = $('overview');

/**
 * 内嵌到 `<svg>` 里的样式副本。
 *
 * 页面样式在 `<head>`，导出 SVG/截图时**带不走** —— 没有这份，导出的图就是一片没上色的黑块。
 *
 * 🔴 **这份会被 append 进 `<svg>`，文档顺序在 `<head>` 之后 ⇒ 同 specificity 时它赢**。
 * 所以改外观要**两处一起改**（`bigmap.html` 的 `<style>` + 这里），只改 head 是不生效的；
 * 反过来只改这里，页面上看得到、导出也一致，但 head 那份就变成骗人的死代码。
 * 已经踩过两次：`.range`/`.zone` 改名成 `.rangeFill`/`.zoneFill` 时漏了这里（导出是黑块）、
 * `.ent text` 补 `fill` 时也漏了（页面上还是 11px 黑字）。
 */
const SVG_STYLE = `
.cell { stroke:#475569; stroke-width:.6 }
.c-plain { fill:#1b2537 } .c-forest { fill:#16301f } .c-rock { fill:#2b2b31 } .c-water { fill:#123047 }
.c-blocked { fill:#3f1d1d }
.rangeFill { fill:#e2e8f0; fill-opacity:.07; stroke:none; pointer-events:none }
.rangeEdge { fill:none; stroke-width:1.7; stroke-opacity:.95; stroke-linejoin:round; stroke-linecap:round; pointer-events:none }
.rangeConflict { fill:#f97316; fill-opacity:.35; stroke:#fb923c; stroke-width:1.2; pointer-events:none }
.zoneFill { fill:#f472b6; fill-opacity:.08; stroke:none; pointer-events:none }
.zoneEdge { fill:none; stroke-width:1.5; stroke-opacity:.9; stroke-linejoin:round; stroke-linecap:round; pointer-events:none }
.sel { fill:none; stroke:#fde047; stroke-width:2.4 }
.poisson { fill:#facc15; fill-opacity:.92; stroke:#111827; stroke-width:.9 }
.ent text { fill:#f8fafc; font:700 12px ui-monospace, ui-sans-serif, system-ui, sans-serif; text-anchor:middle; font-variant-numeric:tabular-nums; paint-order:stroke; stroke:#0b1220; stroke-width:3; stroke-linejoin:round; stroke-linecap:round }
.ent-city { fill:#2563eb; stroke:#93c5fd; stroke-width:1.2 }
.ent-city.locked { fill:#334155; stroke:#64748b }
.ent-monster { fill:#dc2626; stroke:#fca5a5; stroke-width:1.2 }
.ent-base { fill:#0d9488; stroke:#5eead4; stroke-width:1.2 }
.ent-base.me { fill:#facc15; stroke:#fef08a }
.ent-point { fill:#a855f7; stroke:#d8b4fe; stroke-width:1.2 }
`;

let cfg = { world: null, cities: [], monsters: [] };
let map = null;
let selected = null;
let tool = 'select';
let history = [];
let future = [];
let dirty = false;
let savedLayout = '';
let savedPresetId = '';
let loadVersion = 0;
let saving = false;
let chunks = new Map();
let svgW = 0;
let svgH = 0;
let zoom = 100;
const camps = new Map();
let conflicts = [];
let conflictIndex = 0;
let terrainByHex = new Map();
let blockedHexes = new Set();
/** 最近一次「算能放几个」的结果，只画出来，不进布局。 */
let poissonPoints = [];

// ---------------------------------------------------------------- 基础工具

function toast(text) { $('message').textContent = text; }

function setDirty(value) {
  dirty = value === true;
  setDirtyBadge($('dirtyBadge'), dirty);
  $('undo').disabled = !history.length;
  $('redo').disabled = !future.length;
}

function syncSavedState() {
  setDirty($('mapId').value.trim() !== savedPresetId || JSON.stringify(map) !== savedLayout);
}

function snapshot() { return JSON.parse(JSON.stringify(map)); }

function commit() {
  $('validation').hidden = true;
  history.push(snapshot());
  if (history.length > 60) history.shift();
  future = [];
  setDirty(true);
}

function restore(value) {
  map = value;
  syncSavedState();
  $('background').value = map.background;
  poissonPoints = [];
  if (selected?.kind !== 'city' || !selectedCells().length) selected = null;
  fillPickers();
  relayout();
  syncPanel();
  validate(false);
}

const cols = () => Number(map.columns);
const rows = () => Number(map.rows);
const total = () => cols() * rows();

function centerHexId() {
  return Math.floor((rows() - 1) / 2) * cols() + Math.floor((cols() - 1) / 2);
}

/** 环号 = 到中心的六边距离。距离函数用 format 里那份（与客户端 `bigMapHexDistance` 同式、有对拍）。 */
function ringOf(hexId) { return hexDistance(centerHexId(), hexId, rows(), cols()); }

/** 逻辑格心。偶数列下移 PHASE —— 与客户端 `hexGridLogicalPoint` 的相位一致（y 轴翻转后同向）。 */
function cellCenter(row, column) {
  return { x: PAD + column * X, y: PAD + row * Y + (column % 2 === 0 ? PHASE : -PHASE) };
}

function canvasSize() {
  return {
    w: PAD * 2 + (cols() - 1) * X + R,
    h: PAD * 2 + (rows() - 1) * Y + Y,
  };
}

/** flat-top 六边形：横向半径 R、纵向半高 Y/2（压扁，与 130×119 底图同口径）。 */
function hexPath(cx, cy) {
  const hh = Y / 2;
  const q = R / 2;
  return `M${cx - R},${cy} L${cx - q},${cy - hh} L${cx + q},${cy - hh} L${cx + R},${cy} L${cx + q},${cy + hh} L${cx - q},${cy + hh} Z`;
}

function localPoint(event) {
  const rect = svg.getBoundingClientRect();
  const scale = svgW > 0 ? rect.width / svgW : 1;
  return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
}

function cellAtLocal(x, y) {
  const qf = (x - PAD) / X;
  let best = null;
  let bestDistance = Infinity;
  for (let column = Math.floor(qf) - 1; column <= Math.ceil(qf) + 1; column += 1) {
    if (column < 0 || column >= cols()) continue;
    const phase = column % 2 === 0 ? PHASE : -PHASE;
    const rf = (y - PAD - phase) / Y;
    for (let row = Math.floor(rf) - 1; row <= Math.ceil(rf) + 1; row += 1) {
      if (row < 0 || row >= rows()) continue;
      const center = cellCenter(row, column);
      const dx = x - center.x;
      const dy = y - center.y;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) { bestDistance = distance; best = { row, column }; }
    }
  }
  if (!best) return -1;
  const center = cellCenter(best.row, best.column);
  if (Math.abs(x - center.x) > R || Math.abs(y - center.y) > Y / 2) return -1;
  return best.row * cols() + best.column;
}

// ---------------------------------------------------------------- 占位查询

function occupiedBy() {
  const owner = new Map();
  for (const id of map.blocked ?? []) owner.set(id, { kind: 'blocked', id });
  for (const city of map.cities) for (const id of city.hexIds) owner.set(id, { kind: 'city', id: city.cityId });
  for (const monster of map.monsters) for (const id of monster.hexIds) owner.set(id, { kind: 'monster', id: monster.instanceId });
  for (const base of map.bases) owner.set(base.hexId, { kind: 'base', id: base.baseId });
  for (const point of map.points ?? []) for (const id of point.hexIds) owner.set(id, { kind: 'point', id: point.pointId });
  return owner;
}

/** 撒基地点时不能落脚的格：城/怪/据点/障碍。出生区块本身不算占位。 */
function bannedHexes() {
  const banned = [];
  for (const city of map.cities) banned.push(...city.hexIds);
  for (const monster of map.monsters) banned.push(...monster.hexIds);
  for (const point of map.points) banned.push(...point.hexIds);
  banned.push(...map.blocked);
  return banned;
}

function terrainAt(hexId) {
  return terrainByHex.get(hexId) ?? seedTerrain(hexId);
}

/** 与 `BigMapWorld.terrainAt` 同式：策划手改之前，编辑器显示的就是游戏里那块地。 */
function seedTerrain(hexId) {
  const ring = ringOf(hexId);
  const roll = random01(hexId);
  if (ring <= 2) return 'plain';
  if (ring <= 6) return roll < 0.72 ? 'plain' : roll < 0.9 ? 'forest' : 'rock';
  return roll < 0.5 ? 'plain' : roll < 0.72 ? 'forest' : roll < 0.9 ? 'rock' : 'water';
}

function random01(hexId) {
  const seed = Number(map.terrainSeed) | 0;
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (hexId | 0), 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h ^ 7, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h ^ 0, 0x27d4eb2f) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h / 4294967296;
}

/** 从锚点扩出 size 格连通块（BFS，遇到已占格绕开）。与 `claimFootprint` 同口径。 */
function claimFootprint(anchorHexId, size) {
  const occupied = occupiedBy();
  const claimed = [];
  const queue = [anchorHexId];
  const seen = new Set();
  while (queue.length > 0 && claimed.length < size) {
    const hexId = queue.shift();
    if (hexId === undefined || seen.has(hexId)) continue;
    seen.add(hexId);
    if (occupied.has(hexId)) continue;
    claimed.push(hexId);
    for (const neighbor of hexNeighbors(hexId, rows(), cols())) {
      if (!seen.has(neighbor)) queue.push(neighbor);
    }
  }
  return claimed;
}

// ---------------------------------------------------------------- 渲染

function relayout(recenter = false) {
  cancelStroke();
  const size = canvasSize();
  svgW = size.w;
  svgH = size.h;
  svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
  applyZoom();
  rangeSignature = null;
  zoneSignature = null;
  indexTerrain();
  chunks.clear();
  svg.replaceChildren();

  // 内嵌样式（截图/导出要带走），然后背景垫底。
  const style = document.createElementNS(NS, 'style');
  style.textContent = SVG_STYLE;
  svg.appendChild(style);
  const bg = document.createElementNS(NS, 'image');
  bg.setAttribute('id', 'bg');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', String(svgW));
  bg.setAttribute('height', String(svgH));
  bg.setAttribute('preserveAspectRatio', 'none');
  svg.appendChild(bg);

  // 层序：背景 → 格子（chunk 自己插在 ranges 前）→ 范围 → 区块 → 撒点 → 实体 → 选中框。
  for (const id of ['ranges', 'zones', 'poisson', 'entities', 'overlay']) {
    const layer = document.createElementNS(NS, 'g');
    layer.setAttribute('id', id);
    svg.appendChild(layer);
  }
  const preview = document.createElementNS(NS, 'path');
  preview.id = 'strokePreview';
  svg.appendChild(preview);
  if (recenter) centerMap();
  else refreshViewport();
  render();
}

function applyZoom() {
  svg.setAttribute('width', String(Math.round(svgW * zoom / 100)));
  svg.setAttribute('height', String(Math.round(svgH * zoom / 100)));
  // 大地图的 zoom 直接就是百分数（30~220），不用换算
  $('zoomInfo').textContent = zoomPercentLabel(zoom);
  syncZoomSlider($('zoom'), zoom);
}

function zoomTo(percent, pointerX = stage.clientWidth / 2, pointerY = stage.clientHeight / 2) {
  const slider = $('zoom');
  const next = Math.max(Number(slider.min), Math.min(Number(slider.max), Math.round(percent)));
  if (zoom === next) return;
  const left = zoomScrollOffset(pointerX, stage.scrollLeft, stage.clientWidth, svg.clientWidth, Math.round(svgW * next / 100));
  const top = zoomScrollOffset(pointerY, stage.scrollTop, stage.clientHeight, svg.clientHeight, Math.round(svgH * next / 100));
  zoom = next;
  applyZoom();
  stage.scrollTo(left, top);
  refreshViewport();
}

function refreshViewport() {
  const x = visibleInterval(stage.scrollLeft, stage.clientWidth, svg.clientWidth, svgW);
  const y = visibleInterval(stage.scrollTop, stage.clientHeight, svg.clientHeight, svgH);
  const frame = $('overviewWindow');
  frame.setAttribute('x', x.start);
  frame.setAttribute('y', y.start);
  frame.setAttribute('width', x.size);
  frame.setAttribute('height', y.size);
  ensureChunks();
}

function overviewDot(hexId) {
  const { x, y } = cellCenter(Math.floor(hexId / cols()), hexId % cols());
  const radius = Math.max(R / 2, Math.max(svgW, svgH) / 100);
  return `M${x - radius} ${y - radius}h${radius * 2}v${radius * 2}h-${radius * 2}Z`;
}

function renderOverview() {
  overview.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
  $('overviewCities').setAttribute('d', map.cities.map(city => overviewDot(city.anchorHexId)).join(''));
  $('overviewBases').setAttribute('d', map.bases.map(base => overviewDot(base.hexId)).join(''));
}

function centerMap() {
  stage.scrollTo((svg.clientWidth - stage.clientWidth) / 2, (svg.clientHeight - stage.clientHeight) / 2);
  refreshViewport();
}

function navigateOverview(event) {
  if (event.type === 'pointerdown') {
    if (event.button !== 0) return;
    overview.setPointerCapture(event.pointerId);
  } else if (!overview.hasPointerCapture(event.pointerId)) return;
  const bounds = overview.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  stage.scrollTo(x * svg.clientWidth - stage.clientWidth / 2, y * svg.clientHeight - stage.clientHeight / 2);
}

function handleOverviewKey(event) {
  if (event.key === 'Home') {
    event.preventDefault();
    centerMap();
    return;
  }
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!direction) return;
  event.preventDefault();
  stage.scrollBy(direction[0] * stage.clientWidth / 3, direction[1] * stage.clientHeight / 3);
}

function visibleRowRange() {
  const scale = Math.max(0.05, zoom / 100);
  const top = stage.scrollTop / scale;
  const bottom = top + stage.clientHeight / scale;
  const first = Math.max(0, Math.floor((top - Y) / (CHUNK_ROWS * Y)) - 1);
  const last = Math.min(Math.ceil(rows() / CHUNK_ROWS) - 1, Math.ceil((bottom + Y) / (CHUNK_ROWS * Y)) + 1);
  return { first, last };
}

function ensureChunks() {
  const chunkCount = Math.ceil(rows() / CHUNK_ROWS);
  const { first, last } = visibleRowRange();
  // 视口外的块保持挂载（滚动回来不用重建），但整图很大时删掉远离视口的块。
  for (const [index, group] of chunks) {
    if (index < first - 2 || index > last + 2) { group.remove(); chunks.delete(index); }
  }
  for (let index = first; index <= last; index += 1) {
    if (index < 0 || index >= chunkCount) continue;
    if (!chunks.has(index)) buildChunk(index);
  }
}

function buildChunk(index) {
  const group = document.createElementNS(NS, 'g');
  group.dataset.chunk = String(index);
  const rowStart = index * CHUNK_ROWS;
  const rowEnd = Math.min(rows(), rowStart + CHUNK_ROWS);
  const showGrid = $('showGrid').checked;
  const showRing = $('showRing').checked;
  for (let row = rowStart; row < rowEnd; row += 1) {
    for (let column = 0; column < cols(); column += 1) {
      const hexId = row * cols() + column;
      const center = cellCenter(row, column);
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', hexPath(center.x, center.y));
      path.setAttribute('class', terrainClass(hexId));
      path.dataset.hex = String(hexId);
      if (!showGrid) path.style.stroke = 'none';
      group.appendChild(path);
      if (showRing) {
        const text = document.createElementNS(NS, 'text');
        text.setAttribute('x', String(center.x));
        text.setAttribute('y', String(center.y - 6));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('fill', '#64748b');
        text.setAttribute('font-size', '9');
        text.textContent = String(ringOf(hexId));
        group.appendChild(text);
      }
    }
  }
  // 块要插在 ranges 之前，但 ranges 是后建的 —— 用 firstChild 之前插入顺序无所谓：
  // 只要 chunk 的 DOM 顺序整体在 ranges 之前即可。
  const ranges = svg.querySelector('#ranges');
  svg.insertBefore(group, ranges);
  chunks.set(index, group);
}

function render() {
  renderTerrainClasses();
  renderBackground();
  renderRanges();
  renderZones();
  renderPoisson();
  renderEntities();
  renderSelection();
  renderOverview();
  renderMapInfo();
  renderCityList();
}

function renderBackground() {
  const bg = svg.querySelector('#bg');
  if (!bg) return;
  const name = (map.background ?? '').trim();
  if (!name) { bg.removeAttribute('href'); return; }
  bg.setAttribute('href', `/bg/${name}`);
}

function renderPoisson() {
  const layer = svg.querySelector('#poisson');
  if (!layer) return;
  layer.replaceChildren();
  if (!poissonPoints.length || !$('showPoisson').checked) return;
  for (const hexId of poissonPoints) {
    const center = cellCenter(Math.floor(hexId / cols()), hexId % cols());
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', String(center.x));
    dot.setAttribute('cy', String(center.y));
    dot.setAttribute('r', '5.5');
    dot.setAttribute('class', 'poisson');
    layer.appendChild(dot);
  }
}

function indexTerrain() {
  terrainByHex = new Map(map.terrainOverrides.map(entry => [entry.hexId, entry.terrain]));
  blockedHexes = new Set(map.blocked);
}

function terrainClass(hexId) {
  return 'cell c-' + terrainAt(hexId) + (blockedHexes.has(hexId) ? ' c-blocked' : '');
}

function renderTerrainClasses() {
  indexTerrain();
  for (const group of chunks.values()) {
    for (const path of group.children) {
      if (path.tagName !== 'path') continue;
      const hexId = Number(path.dataset.hex);
      const value = terrainClass(hexId);
      if (path.getAttribute('class') !== value) path.setAttribute('class', value);
    }
  }
}

// 六边形 6 个顶点相对格心的单位偏移（与 `hexPath` 同一套几何，改一处必须一起改）。
const HEX_VERTEX_UNITS = [[-1, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1]];

/** 城池轮廓色：黄金角散色相 —— 相邻序号至少差 137°，同色要隔 3 座城才出现。 */
function rangeColor(index) {
  return `hsl(${((index * 137.508) % 360).toFixed(0)} 88% 62%)`;
}

let rangeSignature = null;

function rangesSignature() {
  return map.cities.map(city => city.cityId + ':' + city.rangeHex.join(',')).join('|');
}

/**
 * 势力范围：每座城一条填充 + 一条**只走外边界**的轮廓。
 *
 * 以前是「每格一个 `<path class="range">`」、所有城同一个颜色、每格各自描 0.8px 边。
 * 实测 `bigMap`（81 城 / 6560 格，占全图 65%）铺下来：同城相邻格的内边全画出来了，
 * 视觉上是一层噪声网格，城的轮廓反而消失 —— 就是"看不清势力范围"。
 *
 * 现在：**同城的内边不画**，只画「邻居不属于本城」的那条边；颜色按城散开，轮廓才是辨识依据。
 * 节点数顺带从 6560 个降到「每城 2 条」。
 */
function renderRanges() {
  const layer = svg.querySelector('#ranges');
  if (!$('showRange').checked) {
    if (rangeSignature !== '') { layer.replaceChildren(); rangeSignature = ''; }
    return;
  }
  // `render()` 在选中 / 缩放 / 每次编辑后都会走到这里，而轮廓要遍历 6560 格 × 6 邻居。
  // 范围没变就整段跳过。
  const signature = rangesSignature();
  if (signature === rangeSignature) return;
  rangeSignature = signature;
  layer.replaceChildren();
  if (!map.cities.length) return;

  const columns = cols(), rowCount = rows(), hh = Y / 2;
  // 归属先到先得；被两座城同时圈住的格单独记下来 —— 那是要人肉裁决的冲突，不替策划挑一边。
  const owner = new Map();
  const contested = new Set();
  map.cities.forEach((city, index) => {
    for (const hexId of city.rangeHex ?? []) {
      if (owner.has(hexId)) contested.add(hexId);
      else owner.set(hexId, index);
    }
  });

  const byCity = new Map();
  for (const [hexId, index] of owner) {
    if (!byCity.has(index)) byCity.set(index, []);
    byCity.get(index).push(hexId);
  }

  for (const [index, hexIds] of byCity) {
    const inside = new Set(hexIds);
    const fillParts = [];
    const edgeParts = [];
    for (const hexId of hexIds) {
      const row = Math.floor(hexId / columns);
      const column = hexId % columns;
      const center = cellCenter(row, column);
      fillParts.push(hexPath(center.x, center.y));
      for (const neighbor of hexNeighbors(hexId, rowCount, columns)) {
        if (inside.has(neighbor)) continue;       // 同城的内边：不画（这条是"看得清"的关键）
        const other = cellCenter(Math.floor(neighbor / columns), neighbor % columns);
        // 共边的两个端点 = 本格 6 个顶点里离邻居中心最近的那两个。
        // 这样写不用维护"边 ↔ 邻居方向"的映射表 —— 那张表依赖奇偶列相位，写错就整片错位。
        let first = null, second = null, firstDistance = Infinity, secondDistance = Infinity;
        for (const [ux, uy] of HEX_VERTEX_UNITS) {
          const x = center.x + ux * R, y = center.y + uy * hh;
          const distance = (x - other.x) ** 2 + (y - other.y) ** 2;
          if (distance < firstDistance) {
            second = first; secondDistance = firstDistance;
            first = [x, y]; firstDistance = distance;
          } else if (distance < secondDistance) {
            second = [x, y]; secondDistance = distance;
          }
        }
        edgeParts.push(`M${first[0].toFixed(1)},${first[1].toFixed(1)}L${second[0].toFixed(1)},${second[1].toFixed(1)}`);
      }
    }
    const fill = document.createElementNS(NS, 'path');
    fill.setAttribute('d', fillParts.join(''));
    fill.setAttribute('class', 'rangeFill');
    fill.dataset.city = String(map.cities[index].cityId);
    layer.appendChild(fill);
    if (edgeParts.length) {
      const edge = document.createElementNS(NS, 'path');
      edge.setAttribute('d', edgeParts.join(''));
      edge.setAttribute('class', 'rangeEdge');
      edge.dataset.city = String(map.cities[index].cityId);
      edge.setAttribute('stroke', rangeColor(index));
      layer.appendChild(edge);
    }
  }

  if (contested.size) {
    const parts = [];
    for (const hexId of contested) {
      const center = cellCenter(Math.floor(hexId / columns), hexId % columns);
      parts.push(hexPath(center.x, center.y));
    }
    const conflict = document.createElementNS(NS, 'path');
    conflict.setAttribute('d', parts.join(''));
    conflict.setAttribute('class', 'rangeConflict');
    layer.appendChild(conflict);
  }
}

/**
 * 出生区块：与势力范围同一套画法（每区块一条填充 + 一条只走外边界的轮廓）。
 *
 * 原来也是「每格一个 path」—— 区块一多（比如给每座城各铺一圈出生区）就会和势力范围一样
 * 糊成一片，看不出每个区块自己的形状。
 */
let zoneSignature = null;

function zonesSignature() {
  return map.spawnZones.map(zone => zone.zoneId + ':' + zone.cells.join(',')).join('|');
}

function renderZones() {
  const layer = svg.querySelector('#zones');
  if (!$('showZone').checked) {
    if (zoneSignature !== '') { layer.replaceChildren(); zoneSignature = ''; }
    return;
  }
  const signature = zonesSignature();
  if (signature === zoneSignature) return;
  zoneSignature = signature;
  layer.replaceChildren();
  const zones = map.spawnZones ?? [];
  if (!zones.length) return;

  const columns = cols(), rowCount = rows(), hh = Y / 2;
  zones.forEach((zone, index) => {
    const cells = zone.cells ?? [];
    if (!cells.length) return;
    const inside = new Set(cells);
    const fillParts = [];
    const edgeParts = [];
    for (const hexId of cells) {
      const row = Math.floor(hexId / columns);
      const column = hexId % columns;
      const center = cellCenter(row, column);
      fillParts.push(hexPath(center.x, center.y));
      for (const neighbor of hexNeighbors(hexId, rowCount, columns)) {
        if (inside.has(neighbor)) continue;
        const other = cellCenter(Math.floor(neighbor / columns), neighbor % columns);
        let first = null, second = null, firstDistance = Infinity, secondDistance = Infinity;
        for (const [ux, uy] of HEX_VERTEX_UNITS) {
          const x = center.x + ux * R, y = center.y + uy * hh;
          const distance = (x - other.x) ** 2 + (y - other.y) ** 2;
          if (distance < firstDistance) {
            second = first; secondDistance = firstDistance;
            first = [x, y]; firstDistance = distance;
          } else if (distance < secondDistance) {
            second = [x, y]; secondDistance = distance;
          }
        }
        edgeParts.push(`M${first[0].toFixed(1)},${first[1].toFixed(1)}L${second[0].toFixed(1)},${second[1].toFixed(1)}`);
      }
    }
    const fill = document.createElementNS(NS, 'path');
    fill.setAttribute('d', fillParts.join(''));
    fill.setAttribute('class', 'zoneFill');
    layer.appendChild(fill);
    if (edgeParts.length) {
      const edge = document.createElementNS(NS, 'path');
      edge.setAttribute('d', edgeParts.join(''));
      edge.setAttribute('class', 'zoneEdge');
      edge.setAttribute('stroke', `hsl(${((index * 137.508 + 300) % 360).toFixed(0)} 85% 66%)`);
      layer.appendChild(edge);
    }
  });
}

function entityLabel(text, center, dy = 0) {
  const label = document.createElementNS(NS, 'text');
  label.setAttribute('x', String(center.x));
  label.setAttribute('y', String(center.y + 4 + dy));
  label.textContent = text;
  return label;
}

function renderEntities() {
  const layer = svg.querySelector('#entities');
  layer.replaceChildren();
  const showLabel = $('showLabel').checked;

  for (const city of map.cities) {
    const row = Math.floor(city.anchorHexId / cols());
    const column = city.anchorHexId % cols();
    const center = cellCenter(row, column);
    const def = cityDef(city);
    const locked = def && Number(def.available) === 0;
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('class', 'ent');
    group.dataset.kind = 'city';
    group.dataset.id = String(city.cityId);
    const shape = document.createElementNS(NS, 'rect');
    const size = 17;
    shape.setAttribute('x', String(center.x - size / 2));
    shape.setAttribute('y', String(center.y - size / 2));
    shape.setAttribute('width', String(size));
    shape.setAttribute('height', String(size));
    shape.setAttribute('rx', '3');
    shape.setAttribute('class', `ent-city${locked ? ' locked' : ''}`);
    group.appendChild(shape);
    // 编号放方块**上方**、等级放下方：`8-1` 这种 3 字符比 17px 的方块还宽，
    // 叠在方块中心会把方块和字一起糊掉。
    if (showLabel) group.appendChild(entityLabel(city.label || String(city.cityId), center, -12));
    group.appendChild(entityLabel(`L${def ? def.cityLevel : '?'}`, center, 15));
    layer.appendChild(group);
  }

  for (const monster of map.monsters) {
    const row = Math.floor(monster.anchorHexId / cols());
    const column = monster.anchorHexId % cols();
    const center = cellCenter(row, column);
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('class', 'ent');
    group.dataset.kind = 'monster';
    group.dataset.id = String(monster.instanceId);
    const shape = document.createElementNS(NS, 'circle');
    shape.setAttribute('cx', String(center.x));
    shape.setAttribute('cy', String(center.y));
    shape.setAttribute('r', '8');
    shape.setAttribute('class', 'ent-monster');
    group.appendChild(shape);
    if (showLabel) group.appendChild(entityLabel(`M${monster.level}`, center, 14));
    layer.appendChild(group);
  }

  for (const base of map.bases) {
    const row = Math.floor(base.hexId / cols());
    const column = base.hexId % cols();
    const center = cellCenter(row, column);
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('class', 'ent');
    group.dataset.kind = 'base';
    group.dataset.id = String(base.baseId);
    const shape = document.createElementNS(NS, 'path');
    const hh = 9;
    shape.setAttribute('d', `M${center.x},${center.y - hh} L${center.x + hh},${center.y + hh * 0.7} L${center.x - hh},${center.y + hh * 0.7} Z`);
    shape.setAttribute('class', `ent-base${base.isPlayer ? ' me' : ''}`);
    group.appendChild(shape);
    if (showLabel) group.appendChild(entityLabel(base.isPlayer ? '我' : 'B', center, 2));
    layer.appendChild(group);
  }

  for (const point of map.points ?? []) {
    const row = Math.floor(point.hexIds[0] / cols());
    const column = point.hexIds[0] % cols();
    const center = cellCenter(row, column);
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('class', 'ent');
    group.dataset.kind = 'point';
    group.dataset.id = String(point.pointId);
    const shape = document.createElementNS(NS, 'circle');
    shape.setAttribute('cx', String(center.x));
    shape.setAttribute('cy', String(center.y));
    shape.setAttribute('r', '7');
    shape.setAttribute('class', 'ent-point');
    group.appendChild(shape);
    layer.appendChild(group);
  }
}

function renderSelection() {
  highlightCity();
  const layer = svg.querySelector('#overlay');
  layer.replaceChildren();
  if (!selected) return;
  const cells = selectedCells();
  for (const hexId of cells) {
    const row = Math.floor(hexId / cols());
    const column = hexId % cols();
    const center = cellCenter(row, column);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', hexPath(center.x, center.y));
    path.setAttribute('class', 'sel');
    layer.appendChild(path);
  }
}

function selectedCells() {
  if (!selected) return [];
  if (selected.kind === 'hex') return [selected.id];
  if (selected.kind === 'city') {
    const city = map.cities.find((item) => item.cityId === selected.id);
    return city ? city.hexIds : [];
  }
  if (selected.kind === 'monster') {
    const monster = map.monsters.find((item) => item.instanceId === selected.id);
    return monster ? monster.hexIds : [];
  }
  if (selected.kind === 'base') {
    const base = map.bases.find((item) => item.baseId === selected.id);
    return base ? [base.hexId] : [];
  }
  if (selected.kind === 'point') {
    const point = (map.points ?? []).find((item) => item.pointId === selected.id);
    return point ? point.hexIds : [];
  }
  if (selected.kind === 'zone') {
    const zone = (map.spawnZones ?? []).find((item) => item.zoneId === selected.id);
    return zone ? zone.cells : [];
  }
  return [];
}

// ---------------------------------------------------------------- 交互

function cityDef(city) {
  return camps.get(resolveCampId(city, camps));
}

function monsterDef(monsterId) {
  return cfg.monsters.find((item) => Number(item.monsterId) === Number(monsterId)) || null;
}

function occupiedMessage(hexId) {
  const owner = occupiedBy().get(hexId);
  if (!owner) return '';
  if (owner.kind === 'city') return `该格属于城池 ${owner.id}`;
  if (owner.kind === 'monster') return `该格属于野怪 ${owner.id}`;
  if (owner.kind === 'base') return `该格是基地 ${owner.id}`;
  if (owner.kind === 'point') return `该格是据点 ${owner.id}`;
  return '该格是障碍';
}

function mutate(fn) {
  commit();
  const message = fn();
  if (message) toast(message);
  render();
  syncPanel();
}

function onCellClick(hexId) {
  if (tool === 'select') {
    const owner = occupiedBy().get(hexId);
    selected = owner && owner.kind !== 'blocked' ? { kind: owner.kind, id: owner.id } : { kind: 'hex', id: hexId };
    renderSelection();
    syncPanel();
    return;
  }
  if (tool === 'city') { placeCity(hexId); return; }
  if (tool === 'monster') { placeMonster(hexId); return; }
  if (tool === 'base') { placeBase(hexId); return; }
  if (tool === 'point') { placePoint(hexId); return; }
  if (tool === 'zone') { addToZone(hexId); return; }
  if (tool === 'blocked') { toggleBlocked(hexId); return; }
  if (tool === 'erase') { eraseAt(hexId); }
}

function placeCity(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker) { toast(blocker); return; }
  const cityId = Number($('cityPick').value);
  if (!cityId) { toast('没有可放置的城池（配置里的城都已放完）'); return; }
  const def = camps.get(cityId);
  const size = Number(def.size);
  const footprint = claimFootprint(hexId, size);
  if (footprint.length < size) { toast(`空间不足：城池要占 ${size} 格，只找到 ${footprint.length} 格`); return; }
  mutate(() => {
    map.cities.push({
      cityId,
      anchorHexId: hexId,
      hexIds: footprint,
      ring: ringOf(hexId),
      rangeHex: [],
      adjacentCityIds: [],
      label: String(cityId),
    });
    selected = { kind: 'city', id: cityId };
    fillPickers();
  });
}

function placeMonster(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker) { toast(blocker); return; }
  const monsterId = Number($('monsterPick').value);
  if (!monsterId) { toast('先选一个野怪配置'); return; }
  const def = monsterDef(monsterId);
  const size = Math.max(1, Number(def?.occupyHex ?? 1));
  const footprint = claimFootprint(hexId, size);
  if (footprint.length < size) { toast(`空间不足：这只野怪要占 ${size} 格`); return; }
  const instanceId = nextInstanceId();
  mutate(() => {
    map.monsters.push({
      instanceId,
      monsterId,
      level: Number(def?.monsterLevel ?? 1),
      anchorHexId: hexId,
      hexIds: footprint,
    });
    selected = { kind: 'monster', id: instanceId };
  });
}

function nextInstanceId() {
  const used = new Set(map.monsters.map((item) => item.instanceId));
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return candidate;
}

function placeBase(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker) { toast(blocker); return; }
  const used = new Set(map.bases.map((item) => item.baseId));
  let index = 1;
  while (used.has(`npc-${String(index).padStart(2, '0')}`)) index += 1;
  const baseId = `npc-${String(index).padStart(2, '0')}`;
  mutate(() => {
    map.bases.push({ baseId, name: `NPC ${index}`, isPlayer: false, hexId, ring: ringOf(hexId), power: 600 + index * 180 });
    selected = { kind: 'base', id: baseId };
  });
}

function placePoint(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker) { toast(blocker); return; }
  const pointType = Number($('pointPick').value);
  const used = new Set((map.points ?? []).map((item) => item.pointId));
  let pointId = 1;
  while (used.has(pointId)) pointId += 1;
  mutate(() => {
    map.points.push({ pointId, pointType, hexIds: [hexId], openCron: '' });
    selected = { kind: 'point', id: pointId };
  });
}

/**
 * 出生区块：没选中区块时新建一个，选中了就继续往里加格。
 *
 * 区块里的格子不能有占位物（城/怪/基地/据点/障碍）—— 区块是"基地可以落在这里"的面积，
 * 不是占地物本身，所以它不进 `occupiedBy`。
 */
function addToZone(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker) { toast(`出生区块里不能有占位物：${blocker}`); return; }
  mutate(() => {
    let zone = selected && selected.kind === 'zone'
      ? map.spawnZones.find((item) => item.zoneId === selected.id)
      : null;
    if (!zone) {
      const used = new Set(map.spawnZones.map((item) => item.zoneId));
      let zoneId = 1;
      while (used.has(zoneId)) zoneId += 1;
      zone = { zoneId, cityId: 0, cells: [], capacity: 0 };
      map.spawnZones.push(zone);
      selected = { kind: 'zone', id: zoneId };
    }
    if (zone.cells.indexOf(hexId) < 0) zone.cells.push(hexId);
    // 容量先按「4 格一个基地」粗估，策划可手改。
    if (zone.capacity < 1) zone.capacity = Math.floor(zone.cells.length / 4);
    poissonPoints = [];
  });
}

/** 旧布局 / 导入的裸 JSON 可能缺字段，统一补齐再交给渲染与校验。 */
function ensureShape(target) {
  target.terrainOverrides = target.terrainOverrides ?? [];
  target.blocked = target.blocked ?? [];
  target.spawnZones = target.spawnZones ?? [];
  target.points = target.points ?? [];
  target.background = target.background ?? '';
  target.bases = target.bases ?? [];
  for (const city of target.cities ?? []) {
    city.rangeHex = city.rangeHex ?? [];
    city.adjacentCityIds = city.adjacentCityIds ?? [];
    city.label = city.label ?? String(city.cityId);
  }
  return target;
}

function toggleBlocked(hexId) {
  const blocker = occupiedMessage(hexId);
  if (blocker && blocker !== '该格是障碍') { toast(blocker); return; }
  mutate(() => {
    const index = map.blocked.indexOf(hexId);
    if (index >= 0) map.blocked.splice(index, 1);
    else map.blocked.push(hexId);
  });
}

let stroke = null;

function usesBrush() {
  return tool === 'terrain' || tool === 'range';
}

function cancelStroke() {
  const current = stroke;
  stroke = null;
  if (current && svg.hasPointerCapture(current.pointer)) svg.releasePointerCapture(current.pointer);
  const preview = $('strokePreview');
  if (preview) preview.removeAttribute('d');
}

function startStroke(event) {
  if (!usesBrush() || event.button !== 0 || stroke) return;
  const city = tool === 'range' && selected?.kind === 'city'
    ? map.cities.find(item => item.cityId === selected.id) : null;
  if (tool === 'range' && !city) {
    toast('从城池索引选择一座城，再绘制势力范围');
    return;
  }
  event.preventDefault();
  svg.setPointerCapture(event.pointerId);
  stroke = {
    pointer: event.pointerId, last: localPoint(event), cells: new Set(), map, city,
    remove: event.shiftKey, terrain: $('terrainPick').value, radius: Number($('brushSize').value),
  };
  updatePointer(event);
}

function updatePointer(event) {
  if (stroke && event.pointerId !== stroke.pointer) return;
  const point = localPoint(event);
  const id = cellAtLocal(point.x, point.y);
  const info = $('pointerInfo');
  const label = id < 0 ? '滚轮缩放 · 右拖平移 · 右击擦除'
    : '格 #' + id + ' · 行 ' + Math.floor(id / cols()) + ' 列 ' + id % cols() + ' · 环 ' + ringOf(id);
  if (!usesBrush()) {
    if (info.textContent !== label) info.textContent = label;
    return;
  }
  const cells = stroke ? stroke.cells : new Set();
  const previousCount = cells.size;
  extendStroke(cells, stroke?.last ?? point, point, R / 2, cellAtLocal,
    stroke?.radius ?? Number($('brushSize').value), rows(), cols());
  if (stroke) {
    stroke.last = point;
    if (previousCount === cells.size) return;
  }
  info.textContent = label + ' · ' + cells.size + ' 格';
  const preview = $('strokePreview');
  preview.classList.toggle('remove', stroke?.remove ?? event.shiftKey);
  let path = '';
  for (const hex of cells) {
    const center = cellCenter(Math.floor(hex / cols()), hex % cols());
    path += hexPath(center.x, center.y);
  }
  preview.setAttribute('d', path);
}

function finishStroke(event) {
  if (!stroke || event.pointerId !== stroke.pointer || event.button !== 0) return;
  updatePointer(event);
  const operation = stroke;
  cancelStroke();
  if (operation.map !== map || !operation.cells.size) return;
  const { city, cells, remove, terrain } = operation;
  if (city) {
    const next = rangeStroke(city.rangeHex, cells, remove);
    if (next === city.rangeHex) return;
    commit();
    city.rangeHex = next;
    renderRanges();
    renderCityList();
    syncPanel();
  } else {
    const next = terrainStroke(map.terrainOverrides, cells, remove ? null : terrain, seedTerrain);
    if (next === map.terrainOverrides) return;
    commit();
    map.terrainOverrides = next;
    indexTerrain();
    for (const hexId of cells) {
      const group = chunks.get(Math.floor(hexId / cols() / CHUNK_ROWS));
      const path = group?.querySelector('[data-hex="' + hexId + '"]');
      if (path) path.setAttribute('class', terrainClass(hexId));
    }
    syncPanel();
  }
  toast('已提交一笔 · 覆盖 ' + cells.size + ' 格 · Ctrl+Z 撤销');
}

function eraseAt(hexId) {
  const owner = occupiedBy().get(hexId);
  if (!owner) {
    // 空格上可能挂着出生区块或地形覆盖。
    const zone = map.spawnZones.find((item) => item.cells.indexOf(hexId) >= 0);
    if (zone) {
      mutate(() => {
        zone.cells = zone.cells.filter((id) => id !== hexId);
        poissonPoints = [];
      });
      return;
    }
    if ((map.terrainOverrides ?? []).some((entry) => entry.hexId === hexId)) {
      mutate(() => { map.terrainOverrides = map.terrainOverrides.filter((entry) => entry.hexId !== hexId); });
      return;
    }
    toast('这一格没有可擦的东西');
    return;
  }
  mutate(() => {
    if (owner.kind === 'city') map.cities = map.cities.filter((item) => item.cityId !== owner.id);
    else if (owner.kind === 'monster') map.monsters = map.monsters.filter((item) => item.instanceId !== owner.id);
    else if (owner.kind === 'base') map.bases = map.bases.filter((item) => item.baseId !== owner.id);
    else if (owner.kind === 'point') map.points = map.points.filter((item) => item.pointId !== owner.id);
    else if (owner.kind === 'blocked') map.blocked = map.blocked.filter((id) => id !== hexId);
    selected = null;
    fillPickers();
  });
}


// ---------------------------------------------------------------- 面板

function syncPanel() {
  $('cityPanel').hidden = !selected || selected.kind !== 'city';
  $('monsterPanel').hidden = !selected || selected.kind !== 'monster';
  $('basePanel').hidden = !selected || selected.kind !== 'base';
  $('zonePanel').hidden = !selected || selected.kind !== 'zone';

  if (!selected) {
    $('cellInfo').textContent = '点击格子或在索引中选择城池';
    return;
  }

  if (selected.kind === 'hex') {
    const hexId = selected.id;
    const owner = occupiedBy().get(hexId);
    $('cellInfo').innerHTML = `格 ${hexId}（行 ${Math.floor(hexId / cols())} / 列 ${hexId % cols()}）<br>`
      + `环 ${ringOf(hexId)} · 地形 ${terrainAt(hexId)} · ${owner ? `占用：${owner.kind}` : '空'}`;
    return;
  }

  if (selected.kind === 'city') {
    const city = map.cities.find((item) => item.cityId === selected.id);
    if (!city) { selected = null; syncPanel(); return; }
    const def = cityDef(city);
    $('cellInfo').textContent = `城池 ${city.cityId} · ${def?.cityName ?? '待核对编号'}`;
    $('cityInfo').innerHTML = `<b>配置</b><span>${def ? `${def.cityName} / L${def.cityLevel} / 第 ${def.chapter} 章${Number(def.available) === 0 ? '（本期不开放）' : ''}` : '不在配置表里'}</span>`
      + `<b>锚点</b><span>${city.anchorHexId}（环 ${city.ring}）</span>`
      + `<b>占格</b><span>${city.hexIds.length} 格：${city.hexIds.join(',')}</span>`
      + `<b>范围</b><span>${city.rangeHex.length} 格</span>`
      + `<b>相邻</b><span>${city.adjacentCityIds.length ? city.adjacentCityIds.join(',') : '（未设置）'}</span>`;
    $('cityLabel').value = city.label ?? '';
    $('cityLabel').readOnly = camps.has(city.cityId);
    return;
  }

  if (selected.kind === 'monster') {
    const monster = map.monsters.find((item) => item.instanceId === selected.id);
    if (!monster) { selected = null; syncPanel(); return; }
    const def = monsterDef(monster.monsterId);
    $('cellInfo').textContent = `野怪实例 ${monster.instanceId}`;
    $('monsterInfo').innerHTML = `<b>配置</b><span>${def ? `${def.monsterName} / L${def.monsterLevel}` : '不在配置表里'}</span>`
      + `<b>锚点</b><span>${monster.anchorHexId}（环 ${ringOf(monster.anchorHexId)}）</span>`
      + `<b>占格</b><span>${monster.hexIds.length} 格</span>`;
    return;
  }

  if (selected.kind === 'base') {
    const base = map.bases.find((item) => item.baseId === selected.id);
    if (!base) { selected = null; syncPanel(); return; }
    $('cellInfo').textContent = `基地 ${base.baseId}`;
    $('baseInfo').innerHTML = `<b>坐标</b><span>${base.hexId}（环 ${base.ring}）</span>`
      + `<b>玩家</b><span>${base.isPlayer ? '是' : '否'}</span>`;
    $('baseName').value = base.name ?? '';
    return;
  }

  if (selected.kind === 'point') {
    const point = (map.points ?? []).find((item) => item.pointId === selected.id);
    $('cellInfo').textContent = point ? `据点 ${point.pointId}（类型 ${point.pointType}）` : '据点';
    return;
  }

  if (selected.kind === 'zone') {
    const zone = map.spawnZones.find((item) => item.zoneId === selected.id);
    if (!zone) { selected = null; syncPanel(); return; }
    $('cellInfo').textContent = `出生区块 ${zone.zoneId}`;
    // 同屏给出「计划容量 vs 实测能放几个」，免得策划填了个放不下的数。
    const gap = Math.max(1, Number($('zoneGap').value) || 2);
    const actual = poissonSpawnPoints(zone.cells, gap, rows(), cols()).length;
    $('zoneInfo').innerHTML = `<b>格数</b><span>${zone.cells.length} 格</span>`
      + `<b>计划容量</b><span>${zone.capacity} 个基地</span>`
      + `<b>实测（间距 ${gap}）</b><span style="color:${actual >= zone.capacity ? '#86efac' : '#fca5a5'}">${actual} 个</span>`
      + (actual < zone.capacity ? '<b></b><span style="color:#fca5a5">容量填大了：按这个间距放不下</span>' : '');
    $('zoneCity').value = String(zone.cityId ?? 0);
    $('zoneCapacity').value = String(zone.capacity ?? 0);
  }
}

// ---------------------------------------------------------------- 校验 / 保存 / 发布

function validate(showWhenClean = true, requireCatalog = true) {
  const box = $('validation');
  try {
    const { layout, warnings } = normalizeBigmapLayout(map);
    const catalog = checkLayoutCatalog(layout, new Set(camps.keys()), new Set(cfg.monsters.map(item => item.monsterId)));
    if (catalog.issues.length) {
      box.hidden = false;
      box.className = 'validation error';
      box.textContent = '发布前请修正：\n' + catalog.issues.join('\n');
      return !requireCatalog;
    }
    warnings.push(...catalog.warnings);
    if (warnings.length > 0) {
      box.hidden = false;
      box.className = 'validation warn';
      box.textContent = `通过，但有 ${warnings.length} 条提醒：\n- ${warnings.join('\n- ')}`;
    } else if (showWhenClean) {
      box.hidden = false;
      box.className = 'validation ok';
      box.textContent = '校验通过';
    } else {
      box.hidden = true;
    }
    return true;
  } catch (error) {
    box.hidden = false;
    box.className = 'validation error';
    box.textContent = `校验失败：\n- ${(error.issues ?? [String(error.message)]).join('\n- ')}`;
    return false;
  }
}

async function loadPresets() {
  const response = await fetch('/api/bigmap-presets');
  const data = await response.json();
  const select = $('presetSelect');
  const current = select.value;
  select.replaceChildren(new Option('选择预设', ''));
  for (const preset of data.presets ?? []) {
    const label = preset.error ? `${preset.id}（坏档：${preset.error.slice(0, 30)}）` : `${preset.id}（${preset.rows}×${preset.columns}，${(preset.cities ?? []).length} 城）`;
    select.appendChild(new Option(label, preset.id));
  }
  if (current) select.value = current;
}

async function doLoad(id) {
  if (!id) { toast('先选一个预设'); return; }
  if (saving) {
    toast('正在保存，完成后可切换预设');
    return;
  }
  if (dirty && !confirm('当前有未保存改动，继续加载会丢掉。继续？')) return;
  const version = ++loadVersion;
  const before = JSON.stringify(map);
  const response = await fetch(`/api/bigmap-presets/${encodeURIComponent(id)}`);
  if (version !== loadVersion) return;
  if (!response.ok) { toast(`加载失败：${(await response.json()).error}`); return; }
  const data = await response.json();
  if (version !== loadVersion) return;
  if (before !== JSON.stringify(map)) {
    toast('加载期间地图有新修改，已保留当前画布');
    return;
  }
  const preset = data.preset;
  delete preset.id;
  delete preset.warnings;
  map = ensureShape(preset);
  $('mapId').value = id;
  $('presetSelect').value = id;
  $('background').value = map.background ?? '';
  $('spawnGap').value = String(Number($('spawnGap').value) || 2);
  poissonPoints = [];
  selected = null;
  history = [];
  future = [];
  savedPresetId = id;
  savedLayout = JSON.stringify(map);
  setDirty(false);
  fillPickers();
  relayout(true);
  syncPanel();
  validate(true);
  toast(`已加载 ${id}`);
}

function undo() {
  if (history.length === 0) return;
  future.push(snapshot());
  restore(history.pop());
}

function redo() {
  if (future.length === 0) return;
  history.push(snapshot());
  restore(future.pop());
}

/** Esc：清掉选中并回到「选择」工具（正在画图时按一下就能停下）。 */
function selectNothing() {
  selected = null;
  if (tool !== 'select') pickTool(0);
  renderSelection();
  syncPanel();
}

/** 按索引切工具（1~9 快捷键），与左侧按钮同一份状态。 */
function pickTool(index) {
  const buttons = [...document.querySelectorAll('#tools button')];
  const button = buttons[index];
  if (!button) return;
  button.click();
}

/** Del：删掉当前选中的实体（城池 / 野怪 / 基地 / 据点 / 出生区块）。 */
function deleteSelected() {
  if (!selected) return;
  if (selected.kind === 'city') $('deleteCity').click();
  else if (selected.kind === 'monster') $('deleteMonster').click();
  else if (selected.kind === 'base') $('deleteBase').click();
  else if (selected.kind === 'zone') $('deleteZone').click();
  else if (selected.kind === 'point') {
    const id = selected.id;
    mutate(() => { map.points = map.points.filter((item) => item.pointId !== id); selected = null; });
  }
}

async function doSave() {
  const id = $('mapId').value.trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) { toast('预设 ID 只允许字母/数字/下划线/连字符'); return; }
  if (!validate(true, false)) { toast('校验没过，先修问题再保存'); return; }
  let payload;
  try { payload = normalizeBigmapLayout(map).layout; }
  catch (error) { toast(`归一化失败：${error.message}`); return; }

  if (saving) return;
  saving = true;
  $('save').disabled = true;
  const before = JSON.stringify(map);
  const version = loadVersion;
  try {
    const response = await fetch(`/api/bigmap-presets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      toast('保存失败：' + data.error);
      return;
    }
    // 请求期间继续画图时只记住已保存的快照，绝不拿服务端旧稿覆盖新笔画。
    if (version !== loadVersion) return;
    savedPresetId = id;
    savedLayout = before;
    syncSavedState();
    toast('已保存 ' + id + (dirty ? '，之后的修改仍未保存' : ''));
    await loadPresets();
    if (version === loadVersion && $('mapId').value.trim() === id) $('presetSelect').value = id;
  } catch (error) {
    toast('保存或刷新列表失败：' + error.message);
  } finally {
    saving = false;
    $('save').disabled = false;
  }
}

async function doPublish() {
  const id = $('mapId').value.trim();
  if (!id) { toast('先填预设 ID'); return; }
  if (saving || dirty) {
    toast('请先完成保存再发布');
    return;
  }
  if (!validate(true)) {
    $('validation').scrollIntoView({ block: 'nearest' });
    toast('校验未通过，请检查右侧面板');
    return;
  }
  const response = await fetch(`/api/bigmap-publish/${encodeURIComponent(id)}`, { method: 'POST' });
  const data = await response.json();
  if (!response.ok) { toast(`发布失败：${data.error}`); return; }
  toast(`已发布到 ${data.target}/${id}.json${data.warnings?.length ? `（${data.warnings.length} 条提醒）` : ''}`);
}

function doExport() {
  const blob = new Blob([JSON.stringify(map, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${$('mapId').value || 'bigmap'}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * 导出当前视图 PNG（2×）。
 *
 * 光栅化前**必须移除 `<image>`**：SVG 里引了外部图片，canvas 会被污染（tainted），
 * `toDataURL` 直接抛 SecurityError。背景图就是 `<image href="/bg/...">`，
 * 移除后截图不带背景，但评审看布局足够。
 */
async function doSnapshot() {
  const clone = svg.cloneNode(true);
  clone.querySelector('#strokePreview')?.remove();
  for (const node of clone.querySelectorAll('image')) node.remove();
  clone.setAttribute('xmlns', NS);
  clone.setAttribute('width', String(svgW));
  clone.setAttribute('height', String(svgH));
  const source = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG 光栅化失败'));
      image.src = url;
    });
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(svgW * scale);
    canvas.height = Math.round(svgH * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#0b1220';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const link = document.createElement('a');
    link.download = `${$('mapId').value || 'bigmap'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    toast('已导出 PNG');
  } catch (error) {
    toast(`截图失败：${error.message}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 城池清单 CSV（给策划对表用）。带 BOM，Excel 打开中文不乱码。 */
function doExportCsv() {
  const header = [
    'cityId', 'cityName', 'cityLevel', 'layer', 'available', 'label',
    'anchorHexId', 'row', 'column', 'ring', 'hexCount', 'rangeHexCount', 'adjacentCityIds',
  ];
  const lines = [header.join(',')];
  for (const city of map.cities) {
    const def = cityDef(city);
    lines.push([
      city.cityId,
      csvCell(def ? def.cityName : '（不在配置表）'),
      def ? def.cityLevel : '',
      def ? def.layer : '',
      def ? def.available : '',
      csvCell(city.label ?? ''),
      city.anchorHexId,
      Math.floor(city.anchorHexId / cols()),
      city.anchorHexId % cols(),
      city.ring,
      city.hexIds.length,
      (city.rangeHex ?? []).length,
      csvCell((city.adjacentCityIds ?? []).join(' ')),
    ].join(','));
  }
  const blob = new Blob(['\ufeff' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${$('mapId').value || 'bigmap'}-cities.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
  toast(`已导出 ${map.cities.length} 座城的清单`);
}

function doImport(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const { layout } = normalizeBigmapLayout(JSON.parse(String(reader.result)));
      commit();
      map = ensureShape(layout);
      selected = null;
      poissonPoints = [];
      $('background').value = map.background;
      fillPickers();
      relayout(true);
      syncPanel();
      validate(true);
      toast('已导入（尚未保存）');
    } catch (error) {
      toast(`导入失败：${error.message}`);
    }
  };
  reader.readAsText(file);
}

// ---------------------------------------------------------------- 初始化

function fillPickers() {
  const usedCities = new Set(map.cities.map(city => resolveCampId(city, camps)));
  const cityPick = $('cityPick');
  cityPick.replaceChildren();
  const candidates = cfg.cities.filter((item) => !usedCities.has(Number(item.cityId)));
  if (candidates.length === 0) cityPick.appendChild(new Option('（配置里的城都放完了）', ''));
  for (const city of candidates) {
    cityPick.appendChild(new Option(`${city.cityId} ${city.cityName}（L${city.cityLevel}）`, String(city.cityId)));
  }

  const monsterPick = $('monsterPick');
  monsterPick.replaceChildren();
  for (const monster of cfg.monsters) {
    monsterPick.appendChild(new Option(`${monster.monsterId} ${monster.monsterName}（L${monster.monsterLevel}，${monster.occupyHex} 格）`, String(monster.monsterId)));
  }
}

function renderMapInfo() {
  $('mapInfo').innerHTML = `<b>worldId</b><span>${map.worldId}</span>`
    + `<b>尺寸</b><span>${map.rows} × ${map.columns}（${total()} 格）</span>`
    + `<b>地形种子</b><span>${map.terrainSeed}</span>`
    + `<b>布局版本</b><span>${map.layoutVersion}</span>`
    + `<b>内容</b><span>城 ${map.cities.length} / 怪 ${map.monsters.length} / 基地 ${map.bases.length}</span>`
    + `<b>生成</b><span>区块 ${map.spawnZones.length} / 据点 ${map.points.length} / 障碍 ${map.blocked.length}</span>`
    + (map.background ? '<b>背景</b><span></span>' : '');
  if (map.background) $('mapInfo').lastElementChild.textContent = map.background;
  const world = cfg.world;
  if (world && (Number(world.rows) !== Number(map.rows) || Number(world.cols) !== Number(map.columns))) {
    const behavior = map.worldId === 1 ? '世界 1 使用布局尺寸' : '与布局不一致，无法加载';
    $('mapInfo').innerHTML += `<b style="color:#fca5a5">注意</b><span>配置表 ${world.rows}×${world.cols}，${behavior}</span>`;
  }
}

function highlightCity() {
  const active = selected?.kind === 'city' ? String(selected.id) : '';
  for (const item of svg.querySelectorAll('#ranges .active')) item.classList.remove('active');
  for (const item of $('cityList').querySelectorAll('[aria-current]')) item.removeAttribute('aria-current');
  if (!active) return;
  for (const path of svg.querySelectorAll('#ranges [data-city="' + active + '"]')) path.classList.add('active');
  const item = $('cityList').querySelector('[data-id="' + active + '"]');
  if (item) item.setAttribute('aria-current', 'true');
}

function renderCityList() {
  const chapter = Number($('chapterFilter').value);
  const cities = map.cities.filter(city => !chapter || cityDef(city)?.chapter === chapter);
  cities.sort((a, b) => (cityDef(a)?.cityId ?? 0) - (cityDef(b)?.cityId ?? 0));
  const items = document.createDocumentFragment();
  const occupied = new Set();
  const overlaps = new Set();
  for (const city of map.cities) {
    for (const id of city.rangeHex) {
      if (occupied.has(id)) overlaps.add(id);
      occupied.add(id);
    }
  }
  conflicts = [...overlaps];
  conflictIndex = 0;
  $('conflict').hidden = conflicts.length === 0;
  $('conflict').textContent = '定位范围重叠 · ' + conflicts.length + ' 格';
  $('campCount').textContent = cities.length + ' / ' + camps.size + ' 城';
  for (const city of cities) {
    const def = cityDef(city);
    const button = document.createElement('button');
    button.dataset.id = String(city.cityId);
    button.classList.toggle('invalid', !def);
    const code = document.createElement('b');
    code.textContent = def ? def.cityId : '?';
    const size = document.createElement('small');
    size.textContent = city.rangeHex.length + ' 格';
    button.append(code, def?.cityName ?? '待核对 ' + city.cityId, size);
    button.title = '编辑器 ID ' + city.cityId + ' · 锚点 #' + city.anchorHexId;
    items.appendChild(button);
  }
  $('cityList').replaceChildren(items);
  highlightCity();
}

function locateTarget(target) {
  if (!target) {
    toast('未找到目标。城池可用名称或编号，格子用 #格号 或 行,列（从 0 开始）');
    return;
  }
  const city = target.kind === 'city' ? map.cities.find(item => item.cityId === target.id) : null;
  const id = city ? city.anchorHexId : target.id;
  const point = cellCenter(Math.floor(id / cols()), id % cols());
  stage.scrollTo(point.x * svg.clientWidth / svgW - stage.clientWidth / 2,
    point.y * svg.clientHeight / svgH - stage.clientHeight / 2);
  if (city && Number($('chapterFilter').value) && cityDef(city)?.chapter !== Number($('chapterFilter').value)) {
    $('chapterFilter').value = '';
    renderCityList();
  }
  selected = target;
  refreshViewport();
  renderSelection();
  syncPanel();
  const owners = map.cities.filter(item => item.rangeHex.includes(id)).map(item => item.label);
  toast('格 #' + id + (owners.length ? ' · 势力 ' + owners.join('、') : ''));
  const row = $('cityList').querySelector('[aria-current]');
  if (row) $('cityList').scrollTop = row.offsetTop - ($('cityList').clientHeight - row.offsetHeight) / 2;
}

function bindAtlas() {
  $('chapterFilter').addEventListener('change', renderCityList);
  $('cityList').addEventListener('click', event => {
    const row = event.target.closest('button');
    if (row) locateTarget({ kind: 'city', id: Number(row.dataset.id) });
  });
  $('locate').addEventListener('submit', event => {
    event.preventDefault();
    locateTarget(findMapTarget($('searchMap').value, map, camps));
    $('searchMap').blur();
  });
  $('conflict').addEventListener('click', () => {
    if (!conflicts.length) return;
    locateTarget({ kind: 'hex', id: conflicts[conflictIndex] });
    conflictIndex = (conflictIndex + 1) % conflicts.length;
  });
}

function bindEvents() {
  bindAtlas();
  const tools = $('tools');
  for (const button of tools.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      cancelStroke();
      tool = button.dataset.mode;
      $('strokeOptions').hidden = !usesBrush();
      svg.classList.toggle('painting', usesBrush());
      for (const other of tools.querySelectorAll('button')) other.classList.toggle('active', other === button);
      $('toolStatus').textContent = `当前：${button.textContent}`;
    });
  }

  // 右键：没移动 = 擦除（对齐领地），移动了 = 平移画布（100×100 靠滚动条太难受）。
  // 用 pointerdown/up 的位移判定，而不是 click —— click 拿不到「拖了多远」。
  let rightDrag = null;
  svg.addEventListener('pointerdown', startStroke);
  svg.addEventListener('pointerup', finishStroke);
  svg.addEventListener('pointercancel', cancelStroke);
  svg.addEventListener('lostpointercapture', cancelStroke);
  window.addEventListener('blur', cancelStroke);
  svg.addEventListener('pointerleave', () => {
    if (!stroke) cancelStroke();
    $('pointerInfo').textContent = '滚轮缩放 · 右拖平移 · 右击擦除';
  });
  svg.addEventListener('contextmenu', (event) => event.preventDefault());
  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 2 || stroke) return;
    event.preventDefault();
    rightDrag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false };
    // 合成事件（探针/自动化）没有 active pointer，capture 会抛 NotFoundError；真实鼠标不受影响。
    try { svg.setPointerCapture?.(event.pointerId); } catch { /* 忽略 */ }
  });
  svg.addEventListener('pointermove', (event) => {
    if (!rightDrag) {
      updatePointer(event);
      return;
    }
    const dx = event.clientX - rightDrag.x;
    const dy = event.clientY - rightDrag.y;
    if (!rightDrag.moved && Math.hypot(dx, dy) < 4) return;
    rightDrag.moved = true;
    stage.scrollLeft = rightDrag.left - dx;
    stage.scrollTop = rightDrag.top - dy;
  });
  svg.addEventListener('pointerup', (event) => {
    if (!rightDrag) return;
    const moved = rightDrag.moved;
    rightDrag = null;
    try { svg.releasePointerCapture?.(event.pointerId); } catch { /* 忽略 */ }
    if (moved) return;
    const point = localPoint(event);
    const hexId = cellAtLocal(point.x, point.y);
    if (hexId >= 0) eraseAt(hexId);
  });
  svg.addEventListener('click', (event) => {
    if (usesBrush()) return;
    const entity = event.target.closest('.ent');
    if (entity) {
      selected = { kind: entity.dataset.kind, id: entity.dataset.kind === 'base' ? entity.dataset.id : Number(entity.dataset.id) };
      renderSelection();
      syncPanel();
      return;
    }
    const cell = event.target.closest('.cell');
    const point = localPoint(event);
    const hexId = cell ? Number(cell.dataset.hex) : cellAtLocal(point.x, point.y);
    if (hexId < 0) return;
    onCellClick(hexId);
  });

  svg.addEventListener('pointercancel', () => {
    rightDrag = null;
  });
  stage.addEventListener('scroll', refreshViewport);
  // 收放面板时保留视口中心对应的地图位置。
  let previousWidth = stage.clientWidth;
  let previousHeight = stage.clientHeight;
  new ResizeObserver(() => {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    stage.scrollBy((previousWidth - width) / 2, (previousHeight - height) / 2);
    previousWidth = width;
    previousHeight = height;
    refreshViewport();
  }).observe(stage);
  $('centerMap').addEventListener('click', centerMap);
  overview.addEventListener('pointerdown', navigateOverview);
  overview.addEventListener('pointermove', navigateOverview);
  overview.addEventListener('keydown', handleOverviewKey);
  stage.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY) return;
    event.preventDefault();
    if (rightDrag || stroke) return;
    cancelStroke();
    const rect = stage.getBoundingClientRect();
    zoomTo(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  bindZoomSlider($('zoom'), zoomTo);

  for (const id of ['showGrid', 'showRing']) {
    $(id).addEventListener('change', () => relayout());
  }
  for (const id of ['showRange', 'showZone', 'showLabel']) {
    $(id).addEventListener('change', () => render());
  }

  $('mapId').addEventListener('input', syncSavedState);
  $('load').addEventListener('click', () => doLoad($('presetSelect').value));
  $('save').addEventListener('click', () => doSave());
  $('validate').addEventListener('click', () => {
    validate(true);
    $('validation').scrollIntoView({ block: 'nearest' });
  });
  $('validateRight').addEventListener('click', () => validate(true));
  $('publish').addEventListener('click', () => doPublish());
  $('export').addEventListener('click', () => doExport());
  $('snapshot').addEventListener('click', () => doSnapshot());
  $('csv').addEventListener('click', () => doExportCsv());
  $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (event) => { const file = event.target.files?.[0]; if (file) doImport(file); });
  $('undo').addEventListener('click', () => undo());
  $('redo').addEventListener('click', () => redo());

  $('cityLabel').addEventListener('change', () => {
    if (!selected || selected.kind !== 'city') return;
    const city = map.cities.find((item) => item.cityId === selected.id);
    if (!city || city.label === $('cityLabel').value.trim()) return;
    commit();
    city.label = $('cityLabel').value.trim();
    fillPickers();
    render();
    syncPanel();
    validate(true);
  });

  $('applyRange').addEventListener('click', () => {
    if (!selected || selected.kind !== 'city') { toast('先选一座城'); return; }
    const radius = Math.max(1, Math.min(12, Number($('rangeRadius').value) || 3));
    mutate(() => {
      const city = map.cities.find((item) => item.cityId === selected.id);
      if (!city) return;
      const cells = circleHexes(city.anchorHexId, radius, rows(), cols());
      const merged = new Set([...city.rangeHex, ...cells]);
      city.rangeHex = [...merged];
    });
  });

  $('clearRange').addEventListener('click', () => {
    if (!selected || selected.kind !== 'city') return;
    mutate(() => {
      const city = map.cities.find((item) => item.cityId === selected.id);
      if (city) city.rangeHex = [];
    });
  });

  $('deleteCity').addEventListener('click', () => {
    if (!selected || selected.kind !== 'city') return;
    const id = selected.id;
    mutate(() => { map.cities = map.cities.filter((item) => item.cityId !== id); selected = null; fillPickers(); });
  });

  $('deleteMonster').addEventListener('click', () => {
    if (!selected || selected.kind !== 'monster') return;
    const id = selected.id;
    mutate(() => { map.monsters = map.monsters.filter((item) => item.instanceId !== id); selected = null; });
  });

  $('deleteBase').addEventListener('click', () => {
    if (!selected || selected.kind !== 'base') return;
    const id = selected.id;
    mutate(() => { map.bases = map.bases.filter((item) => item.baseId !== id); selected = null; });
  });

  $('baseName').addEventListener('change', () => {
    if (!selected || selected.kind !== 'base') return;
    const base = map.bases.find((item) => item.baseId === selected.id);
    if (base) { commit(); base.name = $('baseName').value; render(); }
  });

  $('bulkRange').addEventListener('click', () => {
    const radius = Math.max(1, Math.min(12, Number($('bulkRadius').value) || 3));
    if (!confirm(`给全部 ${map.cities.length} 座城按半径 ${radius} 铺势力范围（会合并进已有范围）？`)) return;
    mutate(() => {
      for (const city of map.cities) {
        const merged = new Set([...city.rangeHex, ...circleHexes(city.anchorHexId, radius, rows(), cols())]);
        city.rangeHex = [...merged];
      }
    });
  });

  $('deriveAdjacent').addEventListener('click', () => {
    mutate(() => {
      const result = deriveAdjacentCities(map.cities, rows(), cols());
      for (const city of map.cities) city.adjacentCityIds = result.get(city.cityId) ?? [];
    });
  });

  $('applyBackground').addEventListener('click', () => {
    mutate(() => { map.background = $('background').value.trim(); });
    renderBackground();
  });

  $('showPoisson').addEventListener('change', () => renderPoisson());
  $('zoneGap').addEventListener('change', () => syncPanel());

  $('zoneCity').addEventListener('change', () => {
    if (!selected || selected.kind !== 'zone') return;
    const zone = map.spawnZones.find((item) => item.zoneId === selected.id);
    if (!zone) return;
    commit();
    zone.cityId = Math.max(0, Number($('zoneCity').value) || 0);
    syncPanel();
  });

  $('zoneCapacity').addEventListener('change', () => {
    if (!selected || selected.kind !== 'zone') return;
    const zone = map.spawnZones.find((item) => item.zoneId === selected.id);
    if (!zone) return;
    commit();
    zone.capacity = Math.max(0, Number($('zoneCapacity').value) || 0);
    syncPanel();
  });

  $('zonePreview').addEventListener('click', () => {
    if (!selected || selected.kind !== 'zone') return;
    const zone = map.spawnZones.find((item) => item.zoneId === selected.id);
    if (!zone) return;
    const gap = Math.max(1, Number($('zoneGap').value) || 2);
    poissonPoints = poissonSpawnPoints(zone.cells, gap, rows(), cols(), bannedHexes());
    renderPoisson();
    syncPanel();
    toast(`区块 ${zone.zoneId}：${zone.cells.length} 格，间距 ${gap} → 能放 ${poissonPoints.length} 个基地`);
  });

  $('deleteZone').addEventListener('click', () => {
    if (!selected || selected.kind !== 'zone') return;
    const id = selected.id;
    mutate(() => {
      map.spawnZones = map.spawnZones.filter((item) => item.zoneId !== id);
      selected = null;
      poissonPoints = [];
    });
  });

  $('bulkPoisson').addEventListener('click', () => {
    const gap = Math.max(1, Number($('spawnGap').value) || 2);
    const banned = bannedHexes();
    poissonPoints = [];
    let planned = 0;
    const lines = [];
    for (const zone of map.spawnZones) {
      const points = poissonSpawnPoints(zone.cells, gap, rows(), cols(), banned);
      poissonPoints.push(...points);
      planned += zone.capacity;
      lines.push(`区块 ${zone.zoneId}：${zone.cells.length} 格 → ${points.length} 个（计划 ${zone.capacity}）`);
    }
    renderPoisson();
    const box = $('validation');
    box.hidden = false;
    box.className = poissonPoints.length >= planned ? 'validation ok' : 'validation warn';
    box.textContent = `出生容量（间距 ${gap}）：实测 ${poissonPoints.length} 个 / 计划 ${planned} 个`
      + (lines.length ? `\n- ${lines.join('\n- ')}` : '\n（还没有出生区块）');
    toast(`全图能放 ${poissonPoints.length} 个基地（计划 ${planned}）`);
  });

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const ctrl = event.ctrlKey || event.metaKey;
    if (stroke) {
      if (event.key === 'Escape') {
        cancelStroke();
        toast('已取消当前笔画');
      }
      if (ctrl) event.preventDefault();
      return;
    }
    if (ctrl && key === 'f') {
      event.preventDefault();
      $('searchMap').focus();
      $('searchMap').select();
      return;
    }
    if (event.isComposing) return;
    if (ctrl && key !== 's' && event.target.closest('input,textarea,[contenteditable]')) return;
    // Ctrl 组合与领地编辑器保持一致（同一套肌肉记忆，切编辑器不用重新学）
    if (ctrl && key === 's') {
      event.preventDefault();
      if (event.target === $('cityLabel')) event.target.blur();
      doSave();
      return;
    }
    if (ctrl && key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); return; }
    if (ctrl && (key === 'y' || (key === 'z' && event.shiftKey))) { event.preventDefault(); redo(); return; }
    // 输入框里按 Esc / Delete / 数字不该动编辑器
    const tag = document.activeElement?.tagName ?? '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (event.key === 'Escape') { selectNothing(); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
    if (/^[1-9]$/.test(event.key)) { pickTool(Number(event.key) - 1); }
  });

  window.addEventListener('beforeunload', (event) => {
    if (dirty) { event.preventDefault(); event.returnValue = ''; }
  });
}

async function init() {
  const response = await fetch('/api/bigmap-config');
  const data = await response.json();
  cfg = {
    world: data.world,
    cities: data.cities ?? [],
    monsters: (data.monsters ?? []).map(monster => ({
      ...monster,
      occupyHex: Number(monster.monsterSize ?? monster.occupyHex ?? 1),
    })),
  };
  for (const city of cfg.cities) camps.set(city.cityId, city);
  for (const chapter of new Set(cfg.cities.map(city => city.chapter))) {
    $('chapterFilter').appendChild(new Option('第 ' + chapter + ' 章', String(chapter)));
  }
  await loadPresets();

  const first = [...$('presetSelect').options].find(option => option.value === 'bigMap')?.value
    ?? $('presetSelect').options[1]?.value ?? '';
  if (first) {
    await doLoad(first);
  } else {
    // 一张预设都没有：按配置表尺寸开一张空白图。
    const rowsCount = Number(cfg.world?.rows ?? 40);
    const columns = Number(cfg.world?.cols ?? 40);
    $('mapId').value = 'world_01';
    map = ensureShape({
      kind: BIGMAP_LAYOUT_KIND,
      version: BIGMAP_LAYOUT_VERSION,
      layoutVersion: 1,
      worldId: Number(cfg.world?.worldId ?? 1),
      worldName: '植物大地图',
      rows: rowsCount,
      columns,
      terrainSeed: 20261017,
      terrainOverrides: [],
      cities: [],
      monsters: [],
      bases: [],
      blocked: [],
      spawnZones: [],
      points: [],
      background: '',
    });
    $('background').value = '';
    setDirty(false);
    fillPickers();
    relayout(true);
    validate(false);
  }
  bindEvents();
}

init().catch((error) => {
  toast(`初始化失败：${error.message}`);
  console.error(error);
});
