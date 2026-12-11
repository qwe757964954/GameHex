import { cellCoords, hexIdAt, hexNeighbors } from './hex-grid.js';

// 几何统一到 `hex-grid.js`（与客户端 `hexGridNeighborIds` 逐格一致）。
// ⚠️ 这里原来有一套**自己的** offsets，与客户端 400/400 格全不一致 —— 表现为
// 「编辑器刷的笔刷是另一组格子」「编辑器校验说的连通和 python 发布校验说的不一样」。
export { cellCoords, hexNeighbors } from './hex-grid.js';
/** 旧名保留：`cellIdAt` 与 `hexIdAt` 是同一个实现，改名只为三套编辑器同名。 */
export const cellIdAt = hexIdAt;

export const TERRITORY_MAP_KIND = 'territoryChapter';
export const TERRITORY_VERSION = 1;
export const TERRITORY_SITE_TYPES = Object.freeze(['stage', 'boss', 'asyncPvp', 'fixedResource', 'bonus', 'patrolChest']);

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const SITE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export class TerritoryValidationError extends Error {
  constructor(issues) {
    const normalized = Array.isArray(issues) ? issues : [String(issues)];
    super(normalized.join('; '));
    this.name = 'TerritoryValidationError';
    this.issues = normalized;
    this.statusCode = 400;
  }
}

export function cellCount(rows, columns) {
  return rows * columns;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function integer(value, label, issues, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) issues.push(`${label} must be an integer in [${min}, ${max}]`);
  return Number.isInteger(value) ? value : min;
}

function nonNegative(value, label, issues, fallback = 0) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0) issues.push(`${label} must be a non-negative integer`);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function stringValue(value, label, issues, { required = false, pattern } = {}) {
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string' || (required && !value.trim())) {
    issues.push(`${label} must be a non-empty string`);
    return '';
  }
  if (pattern && !pattern.test(value)) issues.push(`${label} contains unsupported characters`);
  return value;
}

function uniqueIntegers(value, label, total, issues, { required = false } = {}) {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value)) {
    issues.push(`${label} must be an array`);
    return [];
  }
  const result = [];
  const seen = new Set();
  for (const item of value) {
    if (!Number.isInteger(item) || item < 0 || item >= total) issues.push(`${label} contains an out-of-bounds cell`);
    else if (seen.has(item)) issues.push(`${label} contains duplicate cell ${item}`);
    else { seen.add(item); result.push(item); }
  }
  return result;
}

function connected(footprint, rows, columns) {
  if (footprint.length <= 1) return true;
  const target = new Set(footprint);
  const seen = new Set([footprint[0]]);
  const queue = [footprint[0]];
  while (queue.length) {
    const current = queue.shift();
    for (const next of hexNeighbors(current, rows, columns)) {
      if (target.has(next) && !seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return seen.size === target.size;
}

/**
 * 同一片巡逻区（同 `site.id`）里 `battleId` 必须整片一致。
 *
 * 2026-11-18 口径：一片巡逻区 = 同一个 `site.id`，整片共用一个战斗 ID。
 * 组里有一格数值写歪，那片战斗与停巡判据就按两场算 ⇒ 表现错乱且零报错。
 * 这是**警告**不是错误：旧地图仍能读；保存前照抄一遍即可。
 */
function patrolRegionWarnings(sites) {
  const byId = new Map();
  for (const site of sites) {
    if (site.type !== 'patrolChest') continue;
    const list = byId.get(site.id);
    if (list) list.push(site);
    else byId.set(site.id, [site]);
  }
  const warnings = [];
  for (const [siteId, members] of byId) {
    const battleIds = new Set(members.map((site) => site.battleId));
    if (battleIds.size > 1) {
      warnings.push(`patrol group ${siteId} mixes ${battleIds.size} battleId values; `
        + 'every cell in one group must share the same battleId');
    }
  }
  return warnings;
}

function normalizeUnlock(unlock, siteLabel, issues, defaults) {
  if (unlock === undefined) unlock = {};
  if (!isRecord(unlock)) { issues.push(`${siteLabel}.unlock must be an object`); unlock = {}; }
  const requiredCells = uniqueIntegers(unlock.requiredCells ?? [], `${siteLabel}.unlock.requiredCells`, defaults.total, issues);
  const requiredOpenedCellCount = unlock.requiredOpenedCellCount === undefined ? undefined
    : integer(unlock.requiredOpenedCellCount, `${siteLabel}.unlock.requiredOpenedCellCount`, issues,
      { min: 1, max: defaults.total - 1 });
  return {
    requiredCells,
    ...(requiredOpenedCellCount === undefined ? {} : { requiredOpenedCellCount }),
    combatPower: nonNegative(unlock.combatPower, `${siteLabel}.unlock.combatPower`, issues, defaults.combatPower),
    silverCost: nonNegative(unlock.silverCost, `${siteLabel}.unlock.silverCost`, issues, defaults.silverCost),
    exploreSeconds: nonNegative(unlock.exploreSeconds, `${siteLabel}.unlock.exploreSeconds`, issues, defaults.exploreSeconds),
    staminaCost: nonNegative(unlock.staminaCost, `${siteLabel}.unlock.staminaCost`, issues, defaults.staminaCost),
  };
}

function validateOpenedCellCounts(sites, playableCount, issues) {
  const groups = new Map();
  for (const [index, site] of sites.entries()) {
    const key = site.type === 'patrolChest' ? `patrol:${site.id}`
      : ['stage', 'boss', 'asyncPvp'].includes(site.type) && /^\d+$/.test(site.configId)
        ? `battle:${site.configId}` : index;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ site, index });
  }
  for (const members of groups.values()) {
    const gated = members.find(({ site }) => site.unlock.requiredOpenedCellCount !== undefined);
    if (!gated) continue;
    const { requiredCells, requiredOpenedCellCount } = gated.site.unlock;
    const groupCells = members.reduce((count, { site }) => count + site.footprint.length, 0);
    for (const { site, index } of members) {
      const label = `sites[${index}].unlock.requiredOpenedCellCount`;
      if (site.unlock.requiredOpenedCellCount !== requiredOpenedCellCount
        || site.unlock.requiredCells.length !== requiredCells.length
        || !requiredCells.every(cell => site.unlock.requiredCells.includes(cell))) {
        issues.push(`${label}: sites unlocked together must share both unlock conditions`);
      } else if (requiredOpenedCellCount > playableCount - groupCells) {
        issues.push(`${label} exceeds the chapter's other playable cells`);
      }
    }
  }
}

export function normalizeTerritoryMap(data, fallbackId) {
  const issues = [];
  if (!isRecord(data)) throw new TerritoryValidationError('territory map must be an object');
  const id = stringValue(data.id ?? fallbackId, 'id', issues, { required: true, pattern: ID_PATTERN });
  if (data.mapKind !== TERRITORY_MAP_KIND) issues.push(`mapKind must be ${TERRITORY_MAP_KIND}`);
  if (data.version !== TERRITORY_VERSION) issues.push(`version must be ${TERRITORY_VERSION}`);
  const rows = integer(data.rows, 'rows', issues, { min: 4, max: 60 });
  const columns = integer(data.columns, 'columns', issues, { min: 4, max: 60 });
  const total = rows * columns;
  const startCellId = integer(data.startCellId, 'startCellId', issues, { min: 0, max: Math.max(0, total - 1) });
  const chapterId = integer(data.chapterId, 'chapterId', issues, { min: 1, max: 9999 });
  const defaultsInput = isRecord(data.defaults) ? data.defaults : {};
  if (!isRecord(data.defaults)) issues.push('defaults must be an object');
  const defaults = {
    combatPower: nonNegative(defaultsInput.combatPower, 'defaults.combatPower', issues),
    silverCost: nonNegative(defaultsInput.silverCost, 'defaults.silverCost', issues, 10),
    exploreSeconds: nonNegative(defaultsInput.exploreSeconds, 'defaults.exploreSeconds', issues, 2),
    staminaCost: nonNegative(defaultsInput.staminaCost, 'defaults.staminaCost', issues, 5),
  };
  defaults.total = total;
  const background = stringValue(data.background, 'background', issues) ?? '';
  if (!Array.isArray(data.sites)) issues.push('sites must be an array');
  const sites = [];
  const siteIds = new Map();
  const occupied = new Map();
  for (const [index, raw] of (Array.isArray(data.sites) ? data.sites : []).entries()) {
    const label = `sites[${index}]`;
    if (!isRecord(raw)) { issues.push(`${label} must be an object`); continue; }
    const siteId = stringValue(raw.id, `${label}.id`, issues, { required: true, pattern: SITE_ID_PATTERN });
    if (siteIds.has(siteId) && !(raw.type === 'patrolChest' && siteIds.get(siteId) === 'patrolChest')) {
      issues.push(`duplicate site id ${siteId}`);
    }
    siteIds.set(siteId, raw.type);
    const type = raw.type;
    if (!TERRITORY_SITE_TYPES.includes(type)) issues.push(`${label}.type must be one of ${TERRITORY_SITE_TYPES.join(', ')}`);
    const cellId = integer(raw.cellId, `${label}.cellId`, issues, { min: 0, max: Math.max(0, total - 1) });
    const footprint = uniqueIntegers(raw.footprint ?? [cellId], `${label}.footprint`, total, issues, { required: true });
    if (!footprint.includes(cellId)) issues.push(`${label}.footprint must include cellId`);
    if (!connected(footprint, rows, columns)) issues.push(`${label}.footprint must be contiguous`);
    for (const occupiedCell of footprint) {
      if (occupied.has(occupiedCell)) issues.push(`site ${siteId} overlaps site ${occupied.get(occupiedCell)}`);
      occupied.set(occupiedCell, siteId);
      if (occupiedCell === startCellId) issues.push(`site ${siteId} cannot occupy startCellId`);
    }
    const unlock = normalizeUnlock(raw.unlock, label, issues, defaults);
    if (unlock.requiredCells.includes(cellId)) issues.push(`${label}.unlock.requiredCells cannot contain its own cellId`);
    const hasRewardId = raw.rewardId !== undefined;
    if (raw.patrolId !== undefined) {
      if (type !== 'patrolChest') issues.push(`${label}.patrolId is only valid for patrolChest sites`);
      if (!Number.isSafeInteger(raw.patrolId) || raw.patrolId <= 0) issues.push(`${label}.patrolId must be a positive integer`);
    }
    if (type === 'patrolChest') {
      // 2026-11-18 起是单值（`battleId`）：一片巡逻区（同 `site.id`）共用这一个战斗 ID。
      // 旧数组字段 `battleIds` 直接判错，别让它悄悄退回「按下标摊分」那套。
      if (!Number.isSafeInteger(raw.battleId) || raw.battleId <= 0) {
        issues.push(`${label}.battleId must be a positive integer`);
      }
      if (raw.battleIds !== undefined) issues.push(`${label}.battleIds is deprecated, use battleId`);
    } else {
      if (raw.battleId !== undefined) issues.push(`${label}.battleId is only valid for patrolChest sites`);
      if (raw.battleIds !== undefined) issues.push(`${label}.battleIds is only valid for patrolChest sites`);
    }
    if (hasRewardId && type !== 'fixedResource') issues.push(`${label}.rewardId is only valid for fixedResource sites`);
    if (hasRewardId && (!Number.isInteger(raw.rewardId) || raw.rewardId <= 0)) {
      issues.push(`${label}.rewardId must be a positive integer`);
    }
    sites.push({
      id: siteId,
      type,
      cellId,
      footprint,
      ...(type === 'patrolChest' && Number.isSafeInteger(raw.battleId) && raw.battleId > 0 ? { battleId: raw.battleId } : {}),
      ...(type === 'patrolChest' && raw.patrolId !== undefined ? { patrolId: raw.patrolId } : {}),
      ...(stringValue(raw.configId, `${label}.configId`, issues) !== undefined ? { configId: raw.configId } : {}),
      ...(stringValue(raw.buildingId, `${label}.buildingId`, issues) !== undefined ? { buildingId: raw.buildingId } : {}),
      ...(hasRewardId && type === 'fixedResource' && Number.isInteger(raw.rewardId) && raw.rewardId > 0 ? { rewardId: raw.rewardId } : {}),
      unlock,
    });
  }
  const fixedCells = new Set([startCellId, ...occupied.keys()]);
  for (const [id, type] of siteIds) {
    if (type !== 'patrolChest') continue;
    const cells = sites.filter(site => site.type === 'patrolChest' && site.id === id).flatMap(site => site.footprint);
    if (!connected(cells, rows, columns)) issues.push(`patrol site ${id} must be contiguous`);
  }
  const siteByCell = new Map(sites.map((site) => [site.cellId, site]));
  const dependencyState = new Map();
  const visitSite = (site) => {
    const state = dependencyState.get(site.cellId) || 0;
    if (state === 1) { issues.push(`unlock dependency cycle at ${site.id}`); return false; }
    if (state === 2) return true;
    dependencyState.set(site.cellId, 1);
    for (const requiredCell of site.unlock.requiredCells) {
      if (requiredCell === startCellId) continue;
      const dependency = siteByCell.get(requiredCell);
      if (!dependency) issues.push(`site ${site.id} requires cell ${requiredCell}, but no fixed site owns it`);
      else visitSite(dependency);
    }
    dependencyState.set(site.cellId, 2);
    return true;
  };
  for (const site of sites) visitSite(site);
  const randomInput = data.randomSites;
  let randomSites;
  if (randomInput !== undefined) {
    if (!isRecord(randomInput)) issues.push('randomSites must be an object');
    const random = isRecord(randomInput) ? randomInput : {};
    const candidates = uniqueIntegers(random.candidateCells ?? [], 'randomSites.candidateCells', total, issues, { required: true });
    for (const cell of candidates) if (fixedCells.has(cell)) issues.push(`randomSites.candidateCells cannot use fixed cell ${cell}`);
    const maxActive = integer(random.maxActive ?? 1, 'randomSites.maxActive', issues, { min: 1, max: 999 });
    const rewardPoolId = stringValue(random.rewardPoolId, 'randomSites.rewardPoolId', issues, { required: true });
    // 可选：逐格建筑 ID —— `buildingIds: { "<cellId>": "<建筑 ID>" }`。
    // ⚠️ 建筑 ID 是**针对单个随机据点**的（不是整张图一个），所以是 cellId → 建筑 的映射，
    // key 必须是候选格之一，否则那一格永远不会出现、这条配置等于静默失效。
    // 空串/纯空格 =「这一格没指定」，不写进产物（与 Python 侧 `strip()` 后再判的口径一致）。
    const buildingIds = {};
    const rawBuildingIds = random.buildingIds;
    if (rawBuildingIds !== undefined) {
      if (!isRecord(rawBuildingIds)) issues.push('randomSites.buildingIds must be an object');
      else {
        for (const key of Object.keys(rawBuildingIds)) {
          // ⚠️ `Number('')` 是 0、`Number(' 12 ')` 是 12、`Number('1.5')` 非整数 ——
          // 只接受十进制非负整数字符串（与 Python 侧 `str.isdigit()` 同一口径）。
          if (!/^\d+$/.test(key)) {
            issues.push(`randomSites.buildingIds.${key} must be a cell in [0, ${total - 1}]`);
            continue;
          }
          const cell = Number(key);
          if (cell >= total) {
            issues.push(`randomSites.buildingIds.${key} must be a cell in [0, ${total - 1}]`);
            continue;
          }
          if (!candidates.includes(cell)) {
            issues.push(`randomSites.buildingIds.${key} is not a candidate cell`);
            continue;
          }
          const value = rawBuildingIds[key];
          if (typeof value !== 'string') {
            issues.push(`randomSites.buildingIds.${key} must be a string`);
            continue;
          }
          const trimmed = value.trim();
          if (trimmed !== '') buildingIds[String(cell)] = trimmed;
        }
      }
    }
    randomSites = {
      triggerSilver: nonNegative(random.triggerSilver, 'randomSites.triggerSilver', issues),
      rewardPoolId,
      candidateCells: candidates,
      maxActive,
      // 按 cellId 升序输出，让同一份配置在不同机器上产物字节一致。
      ...(Object.keys(buildingIds).length
        ? { buildingIds: Object.fromEntries(Object.keys(buildingIds).sort((a, b) => Number(a) - Number(b)).map((k) => [k, buildingIds[k]])) }
        : {}),
    };
  }
  const decorations = [];
  if (data.decorations !== undefined) {
    if (!Array.isArray(data.decorations)) issues.push('decorations must be an array');
    else for (const [index, raw] of data.decorations.entries()) {
      const label = `decorations[${index}]`;
      if (!isRecord(raw)) { issues.push(`${label} must be an object`); continue; }
      const cellId = integer(raw.cellId, `${label}.cellId`, issues, { min: 0, max: Math.max(0, total - 1) });
      const artId = stringValue(raw.artId, `${label}.artId`, issues, { required: true });
      decorations.push({ cellId, artId });
    }
  }
  const name = stringValue(data.name, 'name', issues) ?? id;
  validateOpenedCellCounts(sites, occupied.size + (randomSites?.candidateCells.length ?? 0), issues);
  const warnings = [];
  if (issues.length) throw new TerritoryValidationError(issues);
  if (sites.length !== 10) warnings.push(`chapter ${chapterId} has ${sites.length} fixed sites; expected 10 levels`);
  if (sites.length > Math.floor(total * 0.5)) warnings.push('fixed site occupancy exceeds half of the chapter map');
  warnings.push(...patrolRegionWarnings(sites));
  const normalized = {
    version: TERRITORY_VERSION,
    mapKind: TERRITORY_MAP_KIND,
    id,
    name,
    chapterId,
    rows,
    columns,
    startCellId,
    background,
    defaults: { ...defaults, total: undefined },
    sites,
    ...(randomSites ? { randomSites } : {}),
    ...(decorations.length ? { decorations } : {}),
  };
  delete normalized.defaults.total;
  return { map: normalized, warnings };
}

export function validateTerritoryMap(data, fallbackId) {
  return normalizeTerritoryMap(data, fallbackId);
}
