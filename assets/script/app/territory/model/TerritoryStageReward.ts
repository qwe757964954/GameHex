/**
 * 关卡空格的首通奖励展示与展示建筑规则（`levelFirstPassReward.firstPassRewardShow` /
 * `firstPassBuildingShow`）。
 *
 * 策划表（`PVP-关卡.xlsx`「章节关卡首通奖励表」C 列 / E 列）为每个关卡写入图标名 / 建筑 id
 * 的 JSON 数组。一张地图按格号升序依次落位：**有建筑 id 的格子优先占前 N 格（一格一个建筑，
 * 不再放奖励图标，通过后仍保留建筑）**；剩余空格再按格号升序依次拿 `firstPassRewardShow`
 * 的奖励图标（位置不够时后面的图标忽略）。图标名对应 `image/territory-stage-reward/` 下同名的图标帧
 * （`奖励_钻石_x档` 由美术原稿 `奖励_幻灵玉_x档` 按游戏内道具名改名）；配置里的
 * `公用_图标_紫宝箱01`（随机装备宝箱）在领地展示时改用新美术 `image/art/公用_图标_随机装备宝箱`
 * （原 `公用_图标_紫宝箱01.png` 仍被礼包 / 商店预制体按 uuid 共用，不覆盖）。
 *
 * 光效颜色按道具品质选：1 绿 / 2 蓝 / 3 紫 / ≥4 金（`task 2026-12-18`）。
 */
const TERRITORY_STAGE_REWARD_ART_ROOT = 'image/territory-stage-reward';
const TERRITORY_STAGE_REWARD_SHARED_ICON_ROOT = 'image/art';
export const TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON = '公用_图标_紫宝箱01';
/** 领地首通奖励「随机装备宝箱」实际美术名（`image/art` 下）；配置图标名仍是 `公用_图标_紫宝箱01`，只换这张图。 */
const TERRITORY_STAGE_REWARD_EQUIP_CHEST_ART = '公用_图标_随机装备宝箱';

/** 光圈序列帧数 / 播放帧率（美术 `奖励光_四色_v3`：24 帧、12fps、2 秒无缝循环）。 */
export const TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT = 24;
export const TERRITORY_STAGE_REWARD_AURA_FPS = 12;
/** 美术画布规格（164×120 = 地块外接框）；显示时按格面高度等比缩放到六边格上。 */
export const TERRITORY_STAGE_REWARD_ART_CANVAS_WIDTH = 164;
export const TERRITORY_STAGE_REWARD_ART_CANVAS_HEIGHT = 120;

/**
 * 关卡**未解锁**时首通奖励图标的不透明度（50%，`UIOpacity` 0~255 取整 128）。
 *
 * 光圈特效层不透明度不变（仍 100%）；关卡激活（`isCellUnlocked || isOwned`）后图标回到 255。
 */
export const TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY = Math.round(255 * 0.5);

export type TerritoryStageRewardColor = 'green' | 'blue' | 'purple' | 'gold';

/** 关卡空格上的一个首通奖励展示位。 */
export interface ITerritoryStageRewardCell {
    readonly cellId: number;
    readonly levelId: number;
    /** 图标名（如 `奖励_钻石_2档` / `公用_图标_紫宝箱01`）。 */
    readonly icon: string;
    /** 道具品质（决定光圈颜色，见 {@link territoryStageRewardColorOfQuality}）。 */
    readonly quality: number;
}

/** 关卡空格上的一个装饰建筑展示位（无奖励光圈，通过后保留）。 */
export interface ITerritoryStageBuildingCell {
    readonly cellId: number;
    readonly levelId: number;
    /** 建筑 id（`build.json` 的 `buildId`；美术/摆放规则在领地视图侧解析）。 */
    readonly buildingId: number;
}

/** 一关空格按格号升序算出的两类展示位：前段展示建筑、剩余格展示首通奖励图标。 */
export interface ITerritoryStageDisplayCells {
    readonly rewards: readonly ITerritoryStageRewardCell[];
    readonly buildings: readonly ITerritoryStageBuildingCell[];
}

/** 七类资源图标 × 3 档（与导入脚本 `tools/art/import_territory_stage_reward_art.py` 同清单）。 */
export const TERRITORY_STAGE_REWARD_ICON_NAMES: readonly string[] = Object.freeze([
    '奖励_体力_1档', '奖励_体力_2档', '奖励_体力_3档',
    '奖励_卡牌碎片_金色_1档', '奖励_卡牌碎片_金色_2档', '奖励_卡牌碎片_金色_3档',
    '奖励_大量铜钱_1档', '奖励_大量铜钱_2档', '奖励_大量铜钱_3档',
    '奖励_钻石_1档', '奖励_钻石_2档', '奖励_钻石_3档',
    '奖励_种族经验球_随机_1档', '奖励_种族经验球_随机_2档', '奖励_种族经验球_随机_3档',
    '奖励_经验值_1档', '奖励_经验值_2档', '奖励_经验值_3档',
    '奖励_铜币_1档', '奖励_铜币_2档', '奖励_铜币_3档',
]);

const ICON_QUALITY_BY_PREFIX: readonly (readonly [string, number])[] = Object.freeze([
    ['奖励_铜币_', 3],
    ['奖励_钻石_', 5],
    ['奖励_种族经验球_随机_', 3],
    ['奖励_卡牌碎片_金色_', 4],
    ['奖励_体力_', 3],
    ['奖励_经验值_', 3],
    ['奖励_大量铜钱_', 3],
    [TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON, 3],
]);

/** 图标名 → 道具品质（用于选光圈颜色）；未知图标按 1（绿）。 */
export function territoryStageRewardQualityOf(icon: string): number {
    const name = typeof icon === 'string' ? icon.trim() : '';
    for (const [prefix, quality] of ICON_QUALITY_BY_PREFIX) {
        if (name === prefix || name.startsWith(prefix)) return quality;
    }
    return 1;
}

/** 品质 → 光圈颜色：绿=1、蓝=2、紫=3、≥4 金。 */
export function territoryStageRewardColorOfQuality(quality: number): TerritoryStageRewardColor {
    if (quality <= 1) return 'green';
    if (quality === 2) return 'blue';
    if (quality === 3) return 'purple';
    return 'gold';
}

export function territoryStageRewardColorOf(icon: string): TerritoryStageRewardColor {
    return territoryStageRewardColorOfQuality(territoryStageRewardQualityOf(icon));
}

export function territoryStageRewardAuraArtPath(color: TerritoryStageRewardColor, frame: number): string {
    const index = ((Math.trunc(frame) % TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT)
        + TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT) % TERRITORY_STAGE_REWARD_AURA_FRAME_COUNT;
    return `${TERRITORY_STAGE_REWARD_ART_ROOT}/reward_aura_${color}_${String(index).padStart(2, '0')}`;
}

/** 图标名 → 美术路径（不含 `/spriteFrame`）；未知 / 非法名返回 `null`。 */
export function territoryStageRewardIconArtPath(icon: string): string | null {
    const name = typeof icon === 'string' ? icon.trim() : '';
    if (!name) return null;
    if (name === TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON) {
        return `${TERRITORY_STAGE_REWARD_SHARED_ICON_ROOT}/${TERRITORY_STAGE_REWARD_EQUIP_CHEST_ART}`;
    }
    if (TERRITORY_STAGE_REWARD_ICON_NAMES.includes(name)) {
        return `${TERRITORY_STAGE_REWARD_ART_ROOT}/${name}`;
    }
    return null;
}

/**
 * 解析 `firstPassRewardShow`：兼容数据行数组与 JSON 字符串（策划表导出为 json 列）。
 *
 * 非数组 / 空串 / 非法 JSON 一律返回空数组（不阻断整章加载）。
 */
export function parseTerritoryStageRewardShow(raw: unknown): readonly string[] {
    let value: unknown = raw;
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text) return [];
        try {
            value = JSON.parse(text);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(value)) return [];
    const icons: string[] = [];
    for (const entry of value) {
        if (typeof entry !== 'string') continue;
        const name = entry.trim();
        if (name) icons.push(name);
    }
    return icons;
}

/** 解析 `firstPassBuildingShow`：兼容数据行数组与 JSON 字符串；非正 / 非数字项跳过，顺序与重复保留。 */
export function parseTerritoryStageBuildingShow(raw: unknown): readonly number[] {
    let value: unknown = raw;
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text) return [];
        try {
            value = JSON.parse(text);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(value)) return [];
    const ids: number[] = [];
    for (const entry of value) {
        if (typeof entry === 'boolean') continue;
        const id = typeof entry === 'number' ? entry : (typeof entry === 'string' && entry.trim() !== '' ? Number(entry) : NaN);
        if (Number.isSafeInteger(id) && id > 0) ids.push(id);
    }
    return ids;
}

/** 站点 / 关卡绑定的最小结构（避免模型层依赖视图与配置模块的完整类型）。 */
export interface ITerritoryStageRewardSite {
    readonly cellId: number;
    readonly type: string;
    readonly buildingId?: string;
}

export interface ITerritoryStageRewardStage {
    readonly levelId: number;
    readonly firstPassRewardShow?: readonly string[];
    readonly firstPassBuildingShow?: readonly number[];
}

/**
 * 把每个关卡的展示建筑与首通奖励图标按**格号升序**依次分给该关的空格子。
 *
 * 空格子 = 关卡类站点（`stage` / `boss` / `asyncPvp`）且 `buildingId` 为空。
 * 优先级：前 `min(建筑数, 空格数)` 格每格 1 个建筑；剩余空格按顺序拿 `firstPassRewardShow` 的图标
 * （图标比剩余格少时后面格无奖励；多出的图标忽略）。建筑数组里的无效 / 非正 id 已被解析层过滤。
 */
export function territoryStageDisplayCells(
    sites: readonly ITerritoryStageRewardSite[],
    stageByCell: ReadonlyMap<number, ITerritoryStageRewardStage>,
): ITerritoryStageDisplayCells {
    const byLevel = new Map<number, { cellIds: number[]; stage: ITerritoryStageRewardStage }>();
    for (const site of sites) {
        if (site.type !== 'stage' && site.type !== 'boss' && site.type !== 'asyncPvp') continue;
        if ((site.buildingId ?? '').trim()) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage) continue;
        const entry = byLevel.get(stage.levelId);
        if (entry) entry.cellIds.push(site.cellId);
        else byLevel.set(stage.levelId, { cellIds: [site.cellId], stage });
    }
    const rewards: ITerritoryStageRewardCell[] = [];
    const buildings: ITerritoryStageBuildingCell[] = [];
    for (const [levelId, { cellIds, stage }] of byLevel) {
        cellIds.sort((a, b) => a - b);
        const buildingIds = (stage.firstPassBuildingShow ?? [])
            .filter((id) => Number.isSafeInteger(id) && id > 0);
        const buildingCount = Math.min(buildingIds.length, cellIds.length);
        for (let i = 0; i < buildingCount; i += 1) {
            buildings.push({ cellId: cellIds[i], levelId, buildingId: buildingIds[i] });
        }
        const icons = stage.firstPassRewardShow ?? [];
        for (let i = 0; i < cellIds.length - buildingCount && i < icons.length; i += 1) {
            const icon = icons[i];
            rewards.push({
                cellId: cellIds[buildingCount + i],
                levelId,
                icon,
                quality: territoryStageRewardQualityOf(icon),
            });
        }
    }
    rewards.sort((a, b) => a.cellId - b.cellId);
    buildings.sort((a, b) => a.cellId - b.cellId);
    return { rewards, buildings };
}

/** 只要首通奖励展示位（兼容既有调用方；建筑格不生成奖励位）。 */
export function territoryStageRewardCells(
    sites: readonly ITerritoryStageRewardSite[],
    stageByCell: ReadonlyMap<number, ITerritoryStageRewardStage>,
): readonly ITerritoryStageRewardCell[] {
    return territoryStageDisplayCells(sites, stageByCell).rewards;
}
