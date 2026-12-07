/** 地图 JSON 校验、分区 / 镜像配对与六边形棋盘构建；不依赖对局规则。*/
import { hexGridLogicalPoint } from '../../../core/hex/HexGridLayout';
import type { ZCMatchMap } from './ZCMatchConfig';
import { isZCTowerResourceGroup } from './ZCNeutralResourceGroup';

export const ZC_OWNER_ORDER = ['player', 'enemy', 'enemy2', 'enemy3'] as const;
export type ZCOwner = typeof ZC_OWNER_ORDER[number];
/** 阵营取值的具名常量：业务里比较阵营一律写 `ZCOwner.Player` 这类具名成员，不写裸字符串
 * —— 与 `ZCCardType` 同一套约定（常量对象 + 同名派生类型）。*/
export const ZCOwner = {
    Player: ZC_OWNER_ORDER[0],
    Enemy: ZC_OWNER_ORDER[1],
    Enemy2: ZC_OWNER_ORDER[2],
    Enemy3: ZC_OWNER_ORDER[3],
} as const;
export type ZCFaction = ZCOwner | 'neutral';

/** 地图席位号（1~4）与运行时阵营 id 的唯一映射。*/
export function ownerForSection(section: number): ZCOwner | null {
    return section >= 1 && section <= ZC_OWNER_ORDER.length ? ZC_OWNER_ORDER[section - 1] : null;
}

/** 返回本局实际启用的席位；第 1 席固定为本机玩家，其余席位由本地 AI 驱动。*/
export function ownersForPlayerCount(playerCount: ZCPlayerCount): readonly ZCOwner[] {
    return ZC_OWNER_ORDER.slice(0, playerCount);
}

/**
 * 对局人数 = 地图在开局时划分出的分区数（每块归一名玩家，见《自选主城需求文档》3.5）。
 * 与敌我无关：谁是「我方」由玩家视角决定。缺省 2。
*/
export type ZCPlayerCount = 2 | 3 | 4;

/**
 * 主城模式：fixed 为地图内指定各方主城坐标，开局就位；
 * select 为开局先选点，玩家在本方分区内自选，地图不产出主城坐标。缺省 fixed。
*/
export enum ZCCityMode {
    Fixed = 'fixed',
    Select = 'select',
}

/**
 * 分区编号：0 = 不属于任何分区（可通行时即中立格）；1~4 = 第 N 分区。
 * 按象限编码（0-based bit0 = 上下、bit1 = 左右）：1 下左、2 上左、3 下右、4 上右。
 * 编码让「镜像后落到哪个分区」退化成一次异或，见 buildSectionMirrorTable。
*/
export type ZCSection = 0 | 1 | 2 | 3 | 4;

/**
 * 自选主城地图的默认半区划分（只在选点阶段起作用）。
 * 2/4 人上下二分再左右分；3 人上带归 2 区、其余按列分左右。与地图编辑器 sectionAt() 同步。
 * 地图自己画了 1~4 区就以地图数据为准。
*/
export function defaultZCSectionAt(
    playerCount: ZCPlayerCount, rows: number, columns: number, row: number, column: number,
): ZCSection {
    if (playerCount === 3) {
        const band = Math.max(1, Math.round(rows / 3));
        return (row < band ? 2 : (column >= Math.ceil(columns / 2) ? 3 : 1)) as ZCSection;
    }
    const section = row < rows - Math.ceil(rows / 2) ? 2 : 1;
    return (playerCount === 4 && column >= Math.ceil(columns / 2) ? section + 2 : section) as ZCSection;
}

/** 分区内的纵深片（前 / 中 / 后）。*/
export enum ZCDepth {
    Front = 'front',
    Mid = 'mid',
    Back = 'back',
}

/** 打法倾向；选点阶段以气泡展示给玩家。*/
export enum ZCTendency {
    Rush = 'rush',
    Control = 'control',
    Develop = 'develop',
}

export interface ZCMapHome {
    row: number;
    column: number;
}

/** 分区内按纵深划出的一片区域；未圈画时地图不产出 regions。*/
export interface ZCMapRegion {
    /** 所属分区（1 ~ playerCount）。*/
    section: number;
    depth: ZCDepth;
    /** 该片覆盖的格 id。*/
    cells: number[];
    /** 打法倾向；缺省按纵深取 ZC_DEPTH_TENDENCY。*/
    tendency?: ZCTendency;
    /** 气泡文案；缺省取 ZC_TENDENCY_TEXT。*/
    text?: string;
}

export interface ZCMapHomeCandidates {
    section: number;
    cells: number[];
}

/**
 * 中立资源点位定义：通过 groupId 索引 neutralResourceGroup 配置表按权重抽取开局资源。
*/
export interface ZCMapResourcePoint {
    row: number;
    column: number;
    /** 固定为 0；省略时由中立格归属推导。*/
    section?: number;
    /** 所在纵深片；缺省由 regions 反查。*/
    depth?: ZCDepth;
    /** 中立资源组合 id（`neutralResourceGroup.groupId`）；开局在组内按权重抽一个资源项。*/
    groupId: number;
    /** 野怪唤醒后的巡逻格；缺省/空数组保持固定野怪。*/
    patrolCells?: number[];
}

/** 选点结束时由点位所属组合抽出的本局中立资源项。*/
export interface ZCMapResolvedResource {
    hexId: number;
    section: number;
    depth?: ZCDepth;
    /** 抽中的资源项 id（`neutralResourceGroup.id`）；组内权重全 0 的点位不会出现在本表。*/
    itemId: number;
}

/** 六边形最短路径可调间距参数（单位为格）。*/
export interface ZCMapSpacing {
    /** R4：后确定方的主城与其他主城的最小格距；缺省 2。*/
    homeMinDistance?: number;
    /** 任意两个点位之间的最小格距；缺省 3，下限 3。*/
    resourceMinDistance?: number;
}

/** 不绑定六边格、只参与地图美术表现的自由装饰。坐标与尺寸使用棋盘局部视图单位。*/
export interface ZCMapFreeDecor {
    /** 编辑器内稳定标识；客户端不将它解释为玩法实体。*/
    id?: string | number;
    art: string;
    x: number;
    y: number;
    /** 贴图最大显示框；渲染时按资源原始宽高等比适配。*/
    width: number;
    height: number;
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
    /** 编辑器状态，渲染不读取。*/
    locked?: boolean;
}

export interface ZCMapArt {
    /** 背景图资源名（衬在棋盘之下）；可留空。*/
    background?: string;
    /** 地块贴图。键为分区号 '1'~'4' / 'neutral' / 'void'，值为资源名。*/
    tiles?: Record<string, string>;
    /** 自由摆放的纯表现装饰；没有格占位，不受虚空约束。*/
    freeDecor?: ReadonlyArray<ZCMapFreeDecor>;
}

export interface ZCHexConfig {
    id: number;
    column: number;
    row: number;
    q: number;
    r: number;
    x: number;
    y: number;
    mirrorId: number;
    neighbors: number[];
    playable: boolean;
}

export interface ZCMapLayout {
    id: string;
    /**
     * v1: #/./- ；v2 增加 N（可通行、开局无主）；v3 增加 0~4（分区归属），
     * 支持 playerCount / cityMode / homes / regions / resourcePoints / spacing / art。省略按 v1。
    */
    version?: number;
    rows: number;
    columns: number;
    mirror180?: boolean;
    mirrorHorizontal?: boolean;
    mirrorVertical?: boolean;
    /**
     * 字符画：`.` 为虚空，0~4 为可通行格的分区归属（0 = 中立）。
     * 开镜像时只存 1 区所在象限，其余推导；mirror180 存上半场且行序反转。
    */
    ascii: string[];
    /** 对局人数（2/3/4），同时决定地图分区数；省略时按 2 处理。*/
    playerCount?: number;
    /** 主城模式；省略时按 'fixed' 处理。'select' 时不产出主城坐标。*/
    cityMode?: ZCCityMode;
    /** v1/v2：固定主城模式的两座主城（我方 / 敌方）。*/
    playerHome?: ZCMapHome;
    /** v1/v2：固定主城模式的两座主城（我方 / 敌方）。*/
    enemyHome?: ZCMapHome;
    /** v3：固定主城模式每方一座，下标 0 = 1 区；给出时优先于 playerHome / enemyHome。*/
    homes?: ZCMapHome[];
    /** v3：各分区的前 / 中 / 后区域；未圈画时省略。*/
    regions?: ZCMapRegion[];
    /** 备用自选主城候选格；仅在地图缺少前中后区域配置时使用。*/
    homeCandidates?: ZCMapHomeCandidates[];
    /** v3：中立格资源点位；无点位时省略。*/
    resourcePoints?: ZCMapResourcePoint[];
    /** v3：可调间距参数。*/
    spacing?: ZCMapSpacing;
    /** v3：美术配置。*/
    art?: ZCMapArt;
    /**
     * 局内镜头最小/最大倍率（缺省 0.6 / 1.2），只配一半时另一半走默认。
     * 改字段要同步地图编辑器的 passthrough 白名单。
    */
    zoomMin?: number;
    zoomMax?: number;
}

/**
 * 这张地图能否进「随机选图」池；2/3/4 人固定主城与自选主城图都可参与。
 * 判定只此一处，`ZCGameLoader` 与 `ZCGame` 两条随机路径都调它。
*/
export function getZCLocalPlayerCountOverride(): ZCPlayerCount | null {
    const runtime = globalThis as typeof globalThis & {
        __ZCDS_PLAYER_COUNT__?: unknown;
        localStorage?: { getItem(key: string): string | null };
    };
    let raw = runtime.__ZCDS_PLAYER_COUNT__;
    try {
        raw ??= runtime.localStorage?.getItem('zcds.playerCount');
    } catch {
        // 隐私模式 / 原生容器可能禁止访问 localStorage；无覆盖时继续走全人数随机。
    }
    const count = Number(raw);
    return count === 2 || count === 3 || count === 4 ? count : null;
}

export function isRandomMapCandidate(
    layout: { playerCount?: number; cityMode?: string } | null | undefined,
    requestedPlayerCount?: ZCPlayerCount | null,
): boolean {
    if (!layout) return false;
    const count = layout.playerCount ?? 2;
    return (count === 2 || count === 3 || count === 4)
        && (!requestedPlayerCount || count === requestedPlayerCount)
        && (layout.cityMode === undefined || layout.cityMode === 'fixed' || layout.cityMode === 'select');
}

export const ZC_DEFAULT_HOME_MIN_DISTANCE = 2;
export const ZC_DEFAULT_RESOURCE_MIN_DISTANCE = 3;
/** 点位最小间距的下限：不足 3 格时两点位会存在共同相邻格。*/
export const ZC_RESOURCE_MIN_DISTANCE_FLOOR = 3;
/**
 * 地图没写 zoomMin / zoomMax 时的兜底倍率（R22 相机）。
 * 0.6 / 1.2 沿用旧工程 NodeMoveScale 的手感；对局初始机位取两者**中点**（0.9，
 * 见 `ZCGameViewUtil.zcMapSettleScaleOf`）—— 1 只是设计基准与 NaN 兜底，不再是初始机位（2026-12-04）。
*/
export const ZC_MAP_ZOOM_MIN_DEFAULT = 0.6;
export const ZC_MAP_ZOOM_MAX_DEFAULT = 1.2;
/**
 * 倍率的硬边界：任何地图都不许配到范围外。
 *
 * 下界 `0.3`：再小就连整盘都糊成一片（且小于多数地图的全景倍率，没有意义）；
 * 上界 `1.5`：地块贴图按 1 倍出图，放到 1.5 已经能看出像素块。
*/
const ZC_MAP_ZOOM_HARD_MIN = 0.3;
const ZC_MAP_ZOOM_HARD_MAX = 1.5;
const ZC_MAP_MIN_SIZE = 4;
const ZC_MAP_MAX_ROWS = 60;
const ZC_MAP_MAX_COLUMNS_V2 = 30;
const ZC_MAP_MAX_COLUMNS_V3 = 60;

/** 一局地图的镜头倍率范围（已补默认值、已过校验）。*/
export interface IZCMapZoom {
    readonly min: number;
    readonly max: number;
}

/**
 * 解析地图声明的镜头倍率范围，configureZCMap 与地图编辑器共用这一处口径。
 * 缺省整体走默认；只配一半时另一半走默认；越界（NaN / 非数字 / 上下限颠倒）直接抛，
 * 不静默夹取 —— 否则「配错了」会表现成「缩放偶尔不动」。
*/
export function resolveZCMapZoom(
    layout: { zoomMin?: unknown; zoomMax?: unknown } | null | undefined,
): IZCMapZoom {
    const pick = (value: unknown, fallback: number, label: string): number => {
        if (value === undefined || value === null) return fallback;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`地图镜头倍率 ${label} 必须是数字`);
        }
        if (value < ZC_MAP_ZOOM_HARD_MIN || value > ZC_MAP_ZOOM_HARD_MAX) {
            throw new Error(`地图镜头倍率 ${label} 必须在 ${ZC_MAP_ZOOM_HARD_MIN} ~ ${ZC_MAP_ZOOM_HARD_MAX} 之间`);
        }
        return value;
    };
    const min = pick(layout ? layout.zoomMin : undefined, ZC_MAP_ZOOM_MIN_DEFAULT, 'zoomMin');
    const max = pick(layout ? layout.zoomMax : undefined, ZC_MAP_ZOOM_MAX_DEFAULT, 'zoomMax');
    if (min > max) throw new Error(`地图镜头倍率下限（${min}）不能大于上限（${max}）`);
    return { min, max };
}

export const ZC_DEPTH_ORDER: readonly ZCDepth[] = Object.freeze([ZCDepth.Front, ZCDepth.Mid, ZCDepth.Back]);
/** 纵深 → 默认打法倾向（前区速攻、中区控场、后区发育）。*/
export const ZC_DEPTH_TENDENCY: Readonly<Record<ZCDepth, ZCTendency>> = Object.freeze({
    [ZCDepth.Front]: ZCTendency.Rush,
    [ZCDepth.Mid]: ZCTendency.Control,
    [ZCDepth.Back]: ZCTendency.Develop,
});
export const ZC_TENDENCY_TEXT: Readonly<Record<ZCTendency, string>> = Object.freeze({
    [ZCTendency.Rush]: '速攻',
    [ZCTendency.Control]: '控场',
    [ZCTendency.Develop]: '发育',
});

// 棋盘状态只由本局载入的地图 JSON 设置。
export let ZC_MAP_COLUMNS = 0;
export let ZC_MAP_ROWS = 0;
export let ZC_INITIAL_TERRITORY = 0;
export let ZC_MAP_ID = '';
/** 每格的分区归属；0 = 不属于任何分区。*/
export let ZC_MAP_SECTIONS: readonly ZCSection[] = Object.freeze([]);
/** 固定主城模式下各方主城格 id（下标 0 = 1 区）；自选主城模式为空数组。*/
export let ZC_MAP_HOMES: readonly number[] = Object.freeze([]);
/** 各方前 / 中 / 后区域；未圈画时为空数组。*/
export let ZC_MAP_REGIONS: readonly ZCMapRegion[] = Object.freeze([]);
export let ZC_MAP_HOME_CANDIDATES: readonly ZCMapHomeCandidates[] = Object.freeze([]);
/** 资源点位；无点位时为空数组。*/
export let ZC_MAP_RESOURCE_POINTS: readonly ZCMapResourcePoint[] = Object.freeze([]);
/** 可调间距参数（已补默认值）。*/
export let ZC_MAP_SPACING: Readonly<Required<ZCMapSpacing>> = Object.freeze({
    homeMinDistance: ZC_DEFAULT_HOME_MIN_DISTANCE,
    resourceMinDistance: ZC_DEFAULT_RESOURCE_MIN_DISTANCE,
});
/** 美术配置；未配置时为空对象。*/
export let ZC_MAP_ART: Readonly<ZCMapArt> = Object.freeze({});

let mapOwners: readonly ZCFaction[] = [];

/**
 * 邻居方向（offset 坐标：dq = column、dr = row）。
 * 竖直矩形摆法里奇偶列垂直相位不同（相差半行 21），相邻列落在同 row 还是上下半行取决于当前列奇偶，
 * 必须按奇偶各用一套方向表。
*/
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
    [0, -1], [1, 0], [1, 1], [0, 1], [-1, 0], [-1, 1],
];
/** 奇列（相位 +10.5）的邻居方向集。*/
const DIRECTIONS_ODD: ReadonlyArray<readonly [number, number]> = [
    [0, -1], [1, -1], [1, 0], [0, 1], [-1, -1], [-1, 0],
];

/**
 * 地图分区 → 战斗阵营。战斗侧仍是两方：1 区＝本局玩家视角的己方，2~4 区＝敌方。
 * 分区（谁在哪一块地）与敌我（谁是队友）是两件事，地图层只负责前者。
*/
function factionOfSection(section: ZCSection): ZCFaction {
    if (section === 0) return 'neutral';
    return ownerForSection(section) ?? 'neutral';
}

/** 字符画 token → 可通行性 + 分区。`#` / `-` / `N` 是 v1/v2 的分区别名。*/
function parseSectionToken(token: string): { playable: boolean; section: ZCSection } {
    switch (token) {
        case '.': return { playable: false, section: 0 };
        case 'N': case '0': return { playable: true, section: 0 };
        case '#': case '1': return { playable: true, section: 1 };
        case '-': case '2': return { playable: true, section: 2 };
        case '3': return { playable: true, section: 3 };
        case '4': return { playable: true, section: 4 };
        default: throw new Error(`地图字符画出现非法字符：${token}`);
    }
}

/**
 * 分区镜像配对表：索引 = 分区号，值 = 镜像后的分区号（-1 = 本局无伙伴）。
 * 2/3 人只有上下镜像（3 人地图不做旋转对称，3 区无伙伴）；4 人按开启的镜像位翻转象限：
 * 上下 1↔2 / 3↔4，左右 1↔3 / 2↔4，180° 1↔4 / 2↔3。
*/
function buildSectionMirrorTable(
    playerCount: ZCPlayerCount, vertical: boolean, horizontal: boolean, rotate180: boolean,
): number[] {
    if (playerCount === 2) return [0, 2, 1];
    if (playerCount === 3) return [0, 2, 1, -1];
    const mask = (vertical || rotate180 ? 1 : 0) | (horizontal || rotate180 ? 2 : 0);
    const table = [0];
    for (let section = 1; section <= 4; section += 1) table.push(((section - 1) ^ mask) + 1);
    return table;
}

function createHexConfig(rows: number, columns: number, playable: readonly boolean[]): ZCHexConfig[] {
    const byAxial = new Map<string, number>();
    const configs: ZCHexConfig[] = [];
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const id = row * columns + column;
            const q = column;
            const r = row;
            const point = hexGridLogicalPoint(row, column, rows, columns);
            byAxial.set(`${q},${r}`, id);
            configs.push({
                id, column, row, q, r,
                // 旧快照保存连续逻辑坐标，沿用取整口径；视图在布局入口补偿固定原点偏移。
                x: Math.round(point.x),
                y: Math.round(point.y),
                mirrorId: (rows - 1 - row) * columns + (columns - 1 - column),
                neighbors: [],
                playable: playable[id] === true,
            });
        }
    }
    for (const config of configs) {
        const dirs = (config.column & 1) ? DIRECTIONS_ODD : DIRECTIONS;
        config.neighbors = config.playable ? dirs
            .map(([dq, dr]) => byAxial.get(`${config.q + dq},${config.r + dr}`))
            .filter((id): id is number => id !== undefined && playable[id]) : [];
    }
    return configs;
}

export let ZC_HEX_CONFIG: readonly ZCHexConfig[] = Object.freeze([]);
export let ZC_PLAYER_HOME_ID = -1;
export let ZC_ENEMY_HOME_ID = -1;
/** 本局地图声明的对局人数（分区数）；缺省 2。*/
export let ZC_MAP_PLAYER_COUNT: ZCPlayerCount = 2;
/** 本局地图的主城模式；缺省 'fixed'。*/
export let ZC_MAP_CITY_MODE: ZCCityMode = ZCCityMode.Fixed;
/** 本局地图的镜头倍率范围（R22 相机）；缺省 `0.6 / 1.2`。*/
export let ZC_MAP_ZOOM_MIN = ZC_MAP_ZOOM_MIN_DEFAULT;
export let ZC_MAP_ZOOM_MAX = ZC_MAP_ZOOM_MAX_DEFAULT;

/** 载入编辑器地图；格子 id 仍按 row * columns + column，虚空保留 id 但不可通行。*/
export function parseZCMap(
    layout: ZCMapLayout,
    isTowerGroup: (groupId: number) => boolean = isZCTowerResourceGroup,
): ZCMatchMap {
    if (!layout) throw new Error('缺少地图数据');
    const rows = layout.rows;
    const columns = layout.columns;
    const version = layout.version ?? 1;
    if (!Number.isInteger(version) || version < 1 || version > 3) throw new Error('地图版本只支持 1、2 或 3');
    // v1/v2 的镜像语义是「存一半」，要求偶数行；v3 起允许奇数行，中线行镜像到自身。
    const requireEvenRows = version <= 2;
    const maxColumns = version >= 3 ? ZC_MAP_MAX_COLUMNS_V3 : ZC_MAP_MAX_COLUMNS_V2;
    if (!Number.isInteger(rows) || rows < ZC_MAP_MIN_SIZE || rows > ZC_MAP_MAX_ROWS || (requireEvenRows && rows % 2)
        || !Number.isInteger(columns) || columns < ZC_MAP_MIN_SIZE || columns > maxColumns) {
        throw new Error(version >= 3
            ? `地图尺寸必须为 ${ZC_MAP_MIN_SIZE}~${ZC_MAP_MAX_COLUMNS_V3} 列、${ZC_MAP_MIN_SIZE}~${ZC_MAP_MAX_ROWS} 行`
            : `地图尺寸必须为 ${ZC_MAP_MIN_SIZE}~${ZC_MAP_MAX_COLUMNS_V2} 列、${ZC_MAP_MIN_SIZE}~${ZC_MAP_MAX_ROWS} 偶数行`);
    }
    const playerCount = layout.playerCount ?? 2;
    if (playerCount !== 2 && playerCount !== 3 && playerCount !== 4) {
        throw new Error('地图对局人数必须是 2、3 或 4');
    }
    const cityMode: ZCCityMode = layout.cityMode ?? ZCCityMode.Fixed;
    if (cityMode !== ZCCityMode.Fixed && cityMode !== ZCCityMode.Select) {
        throw new Error('地图主城模式必须是 fixed（固定主城）或 select（自选主城）');
    }
    // 镜头倍率范围：越界 / 非数字 / 上下限颠倒都在这里抛（口径见 resolveZCMapZoom）。
    const zoom = resolveZCMapZoom(layout);
    /** 自选主城模式不产出主城坐标：主城由选点结果决定。*/
    const hasHome = cityMode === ZCCityMode.Fixed;
    const mirror180 = layout.mirror180 === true;
    const mirrorVertical = layout.mirrorVertical === true;
    const mirrorHorizontal = layout.mirrorHorizontal === true;
    if (mirror180 && (mirrorVertical || mirrorHorizontal)) {
        throw new Error('地图不能同时使用 180° 旋转镜像与上下 / 左右镜像');
    }
    if (mirror180 && (columns % 2 || rows % 2)) throw new Error('180° 旋转镜像要求偶数行与偶数列');

    /** 字符画行数：镜像时只存 1 区那一侧的半场。*/
    const storedRows = mirror180 ? rows / 2 : mirrorVertical ? Math.ceil(rows / 2) : rows;
    /** 镜像侧的行数（= 下半场起点）。不开行镜像时为 0。*/
    const topRows = rows - storedRows;
    /** 列压缩自 v3 起生效：镜像时只存左半场。*/
    const halfColumns = mirrorHorizontal && version >= 3 ? Math.ceil(columns / 2) : columns;

    const invalidToken = version <= 1 ? /[^.#-]/ : version === 2 ? /[^.#N-]/ : /[^.#N01234-]/;
    const allowedTokens = version <= 1 ? '.#-' : version === 2 ? '.#N-' : '.01234（#/-/N 为别名）';
    if (!Array.isArray(layout.ascii) || layout.ascii.length !== storedRows
        || layout.ascii.some((line) => typeof line !== 'string' || line.length !== halfColumns || invalidToken.test(line))) {
        throw new Error(`地图字符画必须有 ${storedRows} 行，每行 ${halfColumns} 个 ${allowedTokens} 字符`);
    }
    // v1/v2 的上下镜像只存我方半场，{敌方 token 不该出现} 是格式约束而非玩法约束。
    if (version <= 2 && mirrorVertical && layout.ascii.some((line) => line.includes('-'))) {
        throw new Error(`上下镜像地图的我方字符画只能包含 ${version >= 2 ? '#、N 和 .' : '# 和 .'}`);
    }

    const sectionMirrorTable = buildSectionMirrorTable(playerCount, mirrorVertical, mirrorHorizontal, mirror180);
    /** 镜像后落到哪个分区；无伙伴（-1）说明该分区不能被镜像生成。*/
    const mirrorSection = (section: ZCSection): number => sectionMirrorTable[section];

    const playable: boolean[] = [];
    const sections: ZCSection[] = [];
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            let sourceRow: number;
            let sourceColumn: number;
            /**
             * 该格相对存储侧翻掉的位：bit0 = 上下、bit1 = 左右。必须逐格算：
             * 四象限只存 1/4 时，同一半场的格只翻了上下一位（1→2），两个方向都翻才是对角（1→4）。
            */
            let flip: number;
            if (mirror180) {
                // v1/v2 口径：字符画存上半场原样，下半场由 180° 旋转推出。
                const lower = row >= rows / 2;
                sourceRow = lower ? rows - 1 - row : row;
                sourceColumn = lower ? columns - 1 - column : column;
                flip = lower ? 3 : 0;
            } else {
                const rowMirrored = mirrorVertical && row < topRows;
                sourceRow = rowMirrored ? rows - 1 - row - topRows : row - topRows;
                const columnMirrored = mirrorHorizontal && version >= 3 && column >= halfColumns;
                sourceColumn = columnMirrored ? columns - 1 - column : column;
                flip = (rowMirrored ? 1 : 0) | (columnMirrored ? 2 : 0);
            }
            const raw = parseSectionToken(layout.ascii[sourceRow][sourceColumn]);
            // 2 / 3 人只有上下是分区维度（3 人地图不做旋转对称），列位只影响几何。
            const effectiveFlip = playerCount <= 3 ? (flip & 1) : flip;
            const section = raw.section > 0 && effectiveFlip
                ? (((raw.section - 1) ^ effectiveFlip) + 1) as ZCSection
                : raw.section;
            if (section > playerCount) {
                throw new Error(`${playerCount} 人镜像地图里 ${raw.section} 区没有镜像伙伴，不能只画在一侧`);
            }
            playable.push(raw.playable);
            sections.push(section);
        }
    }
    if (sections.some((section) => section > playerCount)) {
        throw new Error(`地图出现了超出对局人数的分区：本图只允许 1~${playerCount} 区`);
    }
    if (layout.mirrorHorizontal === true && version <= 2) {
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const id = row * columns + column;
                const mirrorId = row * columns + columns - 1 - column;
                if (sections[id] !== sections[mirrorId] || playable[id] !== playable[mirrorId]) {
                    throw new Error('左右镜像地图同一行的格子必须一致');
                }
            }
        }
    }

    const owners: ZCFaction[] = sections.map(factionOfSection);
    const homeId = (home: ZCMapHome | undefined, section: ZCSection): number => {
        if (!home || !Number.isInteger(home.row) || !Number.isInteger(home.column)
            || home.row < 0 || home.row >= rows || home.column < 0 || home.column >= columns) {
            throw new Error('主城坐标不在地图内');
        }
        const id = home.row * columns + home.column;
        if (!playable[id]) throw new Error('主城不能落在虚空上');
        if (section !== 0 && sections[id] !== section) throw new Error('主城必须位于本方地块');
        return id;
    };
    /** 分区所在侧：bit0 = 0 在下半场、1 在上半场（中线行归下半场）。*/
    const lowerStartRow = Math.floor(rows / 2);
    const homes: number[] = [];
    // select 模式的 homes 是可选默认主城（含 null 占位）；坐标合法即可，不要求落在分区格 / 中线己方一侧。
    if (cityMode === ZCCityMode.Select) {
        const list = Array.isArray(layout.homes) ? layout.homes : [];
        if (list.length !== 0 && list.length !== playerCount) {
            throw new Error(`自选主城模式的默认主城应为 ${playerCount} 座（或留空）`);
        }
        for (let index = 0; index < list.length; index += 1) {
            const home = list[index];
            if (home === null || home === undefined) { homes.push(-1); continue; }
            const id = homeId(home, 0);
            homes.push(id);
        }
    }
    if (hasHome) {
        const list = Array.isArray(layout.homes) && layout.homes.length
            ? layout.homes
            : (layout.playerHome && layout.enemyHome ? [layout.playerHome, layout.enemyHome] : null);
        if (!list) throw new Error('固定主城模式必须给出各方主城坐标');
        if (list.length !== playerCount) {
            throw new Error(`固定主城模式每方恰好一座主城，本图应为 ${playerCount} 座`);
        }
        for (let index = 0; index < list.length; index += 1) {
            const section = (index + 1) as ZCSection;
            const id = homeId(list[index], section);
            const upperSide = ((section - 1) & 1) === 1;
            const onOwnSide = upperSide ? list[index].row < lowerStartRow : list[index].row >= lowerStartRow;
            if (!onOwnSide) throw new Error(`第 ${section} 区的主城必须位于地图中线己方一侧`);
            homes.push(id);
        }
    }

    const neighborsOf = (id: number): number[] => {
        const column = id % columns;
        const row = Math.floor(id / columns);
        const dirs = column & 1 ? DIRECTIONS_ODD : DIRECTIONS;
        return dirs.flatMap(([dc, dr]) => {
            const nc = column + dc;
            const nr = row + dr;
            const next = nr * columns + nc;
            return nc >= 0 && nc < columns && nr >= 0 && nr < rows && playable[next] ? [next] : [];
        });
    };
    /** 六边形最短路径步数；不可达返回 -1。*/
    const hexDistance = (startId: number, targetId: number): number => {
        if (startId === targetId) return 0;
        const seen = new Set<number>([startId]);
        const queue = [{ id: startId, distance: 0 }];
        for (let head = 0; head < queue.length; head += 1) {
            const cell = queue[head];
            for (const next of neighborsOf(cell.id)) {
                if (seen.has(next)) continue;
                if (next === targetId) return cell.distance + 1;
                seen.add(next);
                queue.push({ id: next, distance: cell.distance + 1 });
            }
        }
        return -1;
    };

    // ---- 间距参数（《地图编辑器需求文档》5.5）------------------------------------
    const spacing = layout.spacing;
    const homeMinDistance = spacing && spacing.homeMinDistance !== undefined ? spacing.homeMinDistance : ZC_DEFAULT_HOME_MIN_DISTANCE;
    const resourceMinDistance = spacing && spacing.resourceMinDistance !== undefined ? spacing.resourceMinDistance : ZC_DEFAULT_RESOURCE_MIN_DISTANCE;
    if (!Number.isInteger(homeMinDistance) || homeMinDistance < 0) {
        throw new Error('主城最小间距必须是非负整数');
    }
    if (!Number.isInteger(resourceMinDistance) || resourceMinDistance < ZC_RESOURCE_MIN_DISTANCE_FLOOR) {
        throw new Error(`资源点位最小间距必须是不小于 ${ZC_RESOURCE_MIN_DISTANCE_FLOOR} 的整数`);
    }

    // ---- 区域（5.4）------------------------------------------------------------
    const regions: ZCMapRegion[] = [];
    const regionDepthByCell = new Map<number, ZCDepth>();
    const configuredRegionDepths = new Set<string>();
    if (layout.regions !== undefined) {
        if (!Array.isArray(layout.regions)) throw new Error('区域配置必须是数组');
        for (const region of layout.regions) {
            if (!region || !Number.isInteger(region.section) || region.section < 1 || region.section > playerCount) {
                throw new Error(`区域必须属于 1~${playerCount} 区`);
            }
            if (ZC_DEPTH_ORDER.indexOf(region.depth) < 0) throw new Error('区域纵深必须是 front / mid / back');
            if (!Array.isArray(region.cells) || !region.cells.length) throw new Error('区域至少要圈进一格');
            if (region.tendency !== undefined
                && !Object.prototype.hasOwnProperty.call(ZC_TENDENCY_TEXT, region.tendency)) {
                throw new Error('打法倾向必须是 rush / control / develop');
            }
            const regionKey = `${region.section}:${region.depth}`;
            if (configuredRegionDepths.has(regionKey)) throw new Error('同一分区的纵深区域不能重复配置');
            configuredRegionDepths.add(regionKey);
            const cells: number[] = [];
            for (const cell of region.cells) {
                if (!Number.isInteger(cell) || cell < 0 || cell >= rows * columns) throw new Error('区域包含地图外的格');
                if (!playable[cell]) throw new Error('区域不能圈进虚空');
                // select 模式地图全是中立格，区域只作为位置标注（前/中/后区提示），
                // 不校验分区归属；fixed 模式区域必须位于声明的分区。
                if (cityMode !== ZCCityMode.Select && sections[cell] !== region.section) {
                    throw new Error(`第 ${region.section} 区的区域不能圈进别的分区`);
                }
                const owner = regionDepthByCell.get(cell);
                if (owner !== undefined) throw new Error('同一分区内的前 / 中 / 后区域不能重叠');
                regionDepthByCell.set(cell, region.depth);
                cells.push(cell);
            }
            regions.push({
                section: region.section,
                depth: region.depth,
                cells,
                tendency: region.tendency ?? ZC_DEPTH_TENDENCY[region.depth],
                text: typeof region.text === 'string' ? region.text : ZC_TENDENCY_TEXT[region.tendency ?? ZC_DEPTH_TENDENCY[region.depth]],
            });
        }
    }

    // ---- 资源点位（5.3 / 7.1）--------------------------------------------------
    const homeCandidates: ZCMapHomeCandidates[] = [];
    const configuredHomeCandidateSections = new Set<number>();
    if (layout.homeCandidates !== undefined) {
        if (!Array.isArray(layout.homeCandidates)) throw new Error('主城可选格配置必须是数组');
        for (const entry of layout.homeCandidates) {
            if (!entry || !Number.isInteger(entry.section) || entry.section < 1 || entry.section > playerCount) {
                throw new Error(`主城候选范围必须属于 1~${playerCount} 区`);
            }
            if (configuredHomeCandidateSections.has(entry.section)) throw new Error(`第 ${entry.section} 区主城候选范围重复`);
            if (!Array.isArray(entry.cells) || !entry.cells.length) throw new Error('主城候选范围至少要包含一格');
            configuredHomeCandidateSections.add(entry.section);
            const seen = new Set<number>();
            const cells = entry.cells.map((cell) => {
                if (!Number.isInteger(cell) || cell < 0 || cell >= rows * columns) throw new Error('主城候选范围包含地图外的格');
                if (!playable[cell]) throw new Error('主城候选范围不能包含虚空格');
                if (cityMode !== ZCCityMode.Select && sections[cell] !== entry.section) {
                    throw new Error(`第 ${entry.section} 区主城候选范围不能包含别区格`);
                }
                if (seen.has(cell)) throw new Error('主城候选范围不能重复包含同一格');
                seen.add(cell);
                return cell;
            });
            homeCandidates.push({ section: entry.section, cells });
        }
    }
    if (homeCandidates.length > 0 && configuredHomeCandidateSections.size !== playerCount) {
        throw new Error('主城候选范围必须覆盖所有分区');
    }

    const resourcePoints: ZCMapResourcePoint[] = [];
    if (layout.resourcePoints !== undefined) {
        if (!Array.isArray(layout.resourcePoints)) throw new Error('资源点位必须是数组');
        const occupied = new Map<number, number>();
        for (const point of layout.resourcePoints) {
            if (!point || !Number.isInteger(point.row) || !Number.isInteger(point.column)
                || point.row < 0 || point.row >= rows || point.column < 0 || point.column >= columns) {
                throw new Error('资源点位的坐标不在地图内');
            }
            const id = point.row * columns + point.column;
            if (!playable[id]) throw new Error('资源点位不能落在虚空上');
            if (sections[id] !== 0) throw new Error('资源点位只能落在中立格上');
            if (point.section !== undefined && point.section !== 0) throw new Error('中立资源点的分区必须为 0');
            if (homes.indexOf(id) >= 0) throw new Error('资源点位不能落在主城上');
            if (occupied.has(id)) throw new Error('资源点位不能重复');
            // 点位只认组合号（组内权重在 neutralResourceGroup 表里）。
            // 旧 `pool` 地图必须用地图编辑器另存一次迁移 —— 静默兼容两套会让
            // 「点位抽了什么」有两处真源。
            if ((point as ZCMapResourcePoint & { pool?: unknown }).pool !== undefined) {
                throw new Error('资源点位已改为引用组合 ID（groupId），请用地图编辑器重存该点');
            }
            const groupId = point.groupId;
            if (!Number.isInteger(groupId) || (groupId as number) <= 0) {
                throw new Error('资源点位必须配置正整数组合 ID（groupId）');
            }
            occupied.set(id, resourcePoints.length);
            resourcePoints.push({
                row: point.row,
                column: point.column,
                section: 0,
                depth: point.depth ?? regionDepthByCell.get(id),
                groupId: groupId as number,
                ...(point.patrolCells !== undefined ? { patrolCells: point.patrolCells } : {}),
            });
        }
        for (const point of resourcePoints) {
            if (point.patrolCells === undefined) continue;
            if (!Array.isArray(point.patrolCells)) throw new Error('野怪巡逻范围必须是格子数组');
            if (!point.patrolCells.length) { delete point.patrolCells; continue; }
            const origin = point.row * columns + point.column;
            const cells = new Set<number>();
            for (const id of point.patrolCells) {
                if (!Number.isInteger(id) || id < 0 || id >= rows * columns || !playable[id]
                    || homes.includes(id) || (occupied.has(id) && id !== origin) || cells.has(id)) {
                    throw new Error('野怪巡逻范围含重复、越界、虚空、主城或其他资源点');
                }
                cells.add(id);
            }
            if (!cells.has(origin)) throw new Error('野怪巡逻范围必须包含出生格');
            const seen = new Set<number>([origin]);
            const queue = [origin];
            for (let head = 0; head < queue.length; head += 1) {
                for (const id of neighborsOf(queue[head])) {
                    if (cells.has(id) && !seen.has(id)) { seen.add(id); queue.push(id); }
                }
            }
            if (seen.size !== cells.size) throw new Error('野怪巡逻范围必须连通');
            point.patrolCells = Array.from(cells).sort((a, b) => a - b);
        }
        const towerFlags = resourcePoints.map(point => isTowerGroup(point.groupId));
        for (let i = 0; i < resourcePoints.length; i += 1) {
            for (let j = i + 1; j < resourcePoints.length; j += 1) {
                const from = resourcePoints[i].row * columns + resourcePoints[i].column;
                const to = resourcePoints[j].row * columns + resourcePoints[j].column;
                const distance = hexDistance(from, to);
                if (distance < 0) throw new Error('资源点位之间必须可达');
                // 塔位是"可选建造点"，彼此可以相邻；与普通资源之间仍守最小间距。
                if (!(towerFlags[i] && towerFlags[j]) && distance < resourceMinDistance) {
                    throw new Error(towerFlags[i] || towerFlags[j]
                        ? `资源点与防御塔位之间间距必须不小于 ${resourceMinDistance} 格`
                        : `资源点位间距必须不小于 ${resourceMinDistance} 格`);
                }
            }
        }
    }

    // ---- 美术（3.9）------------------------------------------------------------
    const art: ZCMapArt = {};
    if (layout.art !== undefined) {
        if (!layout.art || typeof layout.art !== 'object' || Array.isArray(layout.art)) {
            throw new Error('美术配置必须是对象');
        }
        if (layout.art.background !== undefined) {
            if (typeof layout.art.background !== 'string') throw new Error('背景图必须是资源名');
            art.background = layout.art.background;
        }
        if (layout.art.tiles !== undefined) {
            if (!layout.art.tiles || typeof layout.art.tiles !== 'object' || Array.isArray(layout.art.tiles)) {
                throw new Error('地块贴图必须是 { 键: 资源名 } 对象');
            }
            const tiles: Record<string, string> = {};
            for (const [key, value] of Object.entries(layout.art.tiles)) {
                if (/^\d+,\d+$/.test(key)) continue;
                if (typeof value !== 'string') throw new Error(`地块贴图 ${key} 必须是资源名`);
                tiles[key] = value;
            }
            art.tiles = tiles;
        }
        if (layout.art.freeDecor !== undefined) {
            if (!Array.isArray(layout.art.freeDecor)) throw new Error('自由装饰必须是数组');
            const items: ZCMapFreeDecor[] = [];
            for (let index = 0; index < layout.art.freeDecor.length; index += 1) {
                const value = layout.art.freeDecor[index];
                if (!value || typeof value !== 'object' || Array.isArray(value)) {
                    throw new Error(`自由装饰 ${index} 必须是对象`);
                }
                const item = value as ZCMapFreeDecor;
                if (typeof item.art !== 'string' || !item.art.trim()) throw new Error(`自由装饰 ${index} 缺少资源名`);
                if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) throw new Error(`自由装饰 ${index} 坐标无效`);
                if (!Number.isFinite(item.width) || item.width <= 0 ||
                    !Number.isFinite(item.height) || item.height <= 0) {
                    throw new Error(`自由装饰 ${index} 尺寸无效`);
                }
                if (item.rotation !== undefined && !Number.isFinite(item.rotation)) {
                    throw new Error(`自由装饰 ${index} 角度无效`);
                }
                if (item.id !== undefined && (
                    (typeof item.id === 'string' && !item.id.trim()) ||
                    (typeof item.id === 'number' && !Number.isFinite(item.id)) ||
                    (typeof item.id !== 'string' && typeof item.id !== 'number')
                )) throw new Error(`自由装饰 ${index} id 无效`);
                if ((item.flipX !== undefined && typeof item.flipX !== 'boolean') ||
                    (item.flipY !== undefined && typeof item.flipY !== 'boolean')) {
                    throw new Error(`自由装饰 ${index} 翻转值无效`);
                }
                items.push({
                    ...(item.id !== undefined ? { id: item.id } : {}),
                    art: item.art.trim(), x: item.x, y: item.y,
                    width: item.width, height: item.height,
                    ...(item.rotation !== undefined ? { rotation: item.rotation } : {}),
                    ...(item.flipX !== undefined ? { flipX: item.flipX } : {}),
                    ...(item.flipY !== undefined ? { flipY: item.flipY } : {}),
                });
            }
            art.freeDecor = items;
        }
    }

    // ---- 分区非空（7.1 可选格）-------------------------------------------------
    // select 模式地图全是中立格（玩家可在任意格建主城），不存在固定分区，跳过。
    if (cityMode !== ZCCityMode.Select) {
        for (let section = 1; section <= playerCount; section += 1) {
            const count = sections.reduce<number>((total, value, id) => (
                value === section && playable[id] ? total + 1 : total
            ), 0);
            if (!count) throw new Error(`第 ${section} 区至少要有 1 个可通行格`);
        }
    }

    // ---- 连通性（7.1）----------------------------------------------------------
    // 固定主城模式以 1 区主城为起点；自选主城模式此时主城尚未产生，取任意可通行格即可。
    const connectivityStartId = hasHome ? homes[0] : playable.indexOf(true);
    if (connectivityStartId < 0) throw new Error('地图至少需要一个可通行格');
    const visited = new Set<number>([connectivityStartId]);
    const queue = [connectivityStartId];
    for (let head = 0; head < queue.length; head += 1) {
        for (const next of neighborsOf(queue[head])) {
            if (visited.has(next)) continue;
            visited.add(next);
            queue.push(next);
        }
    }
    const playableCount = playable.filter(Boolean).length;
    if (visited.size !== playableCount) throw new Error('地图可用格必须全部连通');

    const playerIds = owners.flatMap((owner, id) => owner === ZCOwner.Player ? [id] : []);
    const enemyIds = owners.flatMap((owner, id) => owner === ZCOwner.Enemy ? [id] : []);

    let resolvedPlayerHomeId = -1;
    let resolvedEnemyHomeId = -1;
    const mirrorIds = Array.from({ length: owners.length }, (_, id) => id);
    const mirrorCellId = (row: number, column: number): number => {
        const mirrorRow = mirrorVertical || mirror180 ? rows - 1 - row : row;
        const mirrorColumn = mirrorHorizontal || mirror180 ? columns - 1 - column : column;
        return mirrorRow * columns + mirrorColumn;
    };
    if (version <= 2 && playerCount === 2) {
        // ---- v1/v2 两方图：沿用主城锚点配对 + 更严的对称校验，存量地图行为不变 ----
        if (!playerIds.length || playerIds.length !== enemyIds.length) throw new Error('地图双方可用格数必须相等');
        const playerHomeId = hasHome ? homeId(layout.playerHome, 1) : -1;
        const enemyHomeId = hasHome ? homeId(layout.enemyHome, 2) : -1;
        const freeEnemy = new Set(enemyIds);
        const freePlayer = new Set(playerIds);
        const pair = (enemy: number, player: number): void => {
            if (!freeEnemy.has(enemy) || !freePlayer.has(player)) return;
            mirrorIds[enemy] = player;
            mirrorIds[player] = enemy;
            freeEnemy.delete(enemy);
            freePlayer.delete(player);
        };
        if (mirror180) {
            for (const enemy of enemyIds) {
                const row = Math.floor(enemy / columns);
                const column = enemy % columns;
                const candidate = (rows - 1 - row) * columns + columns - 1 - column;
                if (!freePlayer.has(candidate)) throw new Error('180° 镜像地图的阵营或水域不对称');
                pair(enemy, candidate);
            }
            if (hasHome && mirrorIds[enemyHomeId] !== playerHomeId) throw new Error('双方主城必须互为 180° 镜像');
        } else if (hasHome) {
            pair(enemyHomeId, playerHomeId);
            const enemyNeighbors = neighborsOf(enemyHomeId).filter((id) => owners[id] === ZCOwner.Enemy).sort((a, b) => a % columns - b % columns);
            const playerNeighbors = neighborsOf(playerHomeId).filter((id) => owners[id] === ZCOwner.Player).sort((a, b) => a % columns - b % columns);
            if (enemyNeighbors.length !== playerNeighbors.length) throw new Error('双方主城的相邻地块数必须相同');
            for (let index = 0; index < enemyNeighbors.length; index += 1) pair(enemyNeighbors[index], playerNeighbors[index]);
            // `freeEnemy` / `freePlayer` 是 Set：release 构建会把 `[...set]` 降级成
            // `[].concat(set)`，而 concat 不展开迭代器 → 直接拿到 Set 对象本身。
            // 统一走 `Array.from`。
            for (const enemy of Array.from(freeEnemy)) {
                const row = Math.floor(enemy / columns);
                const column = enemy % columns;
                const candidate = (rows - 1 - row) * columns + column;
                if (freePlayer.has(candidate)) pair(enemy, candidate);
            }
        } else {
            // 自选主城模式没有主城做锚点：直接按上下几何镜像配对。
            for (const enemy of Array.from(freeEnemy)) {
                const row = Math.floor(enemy / columns);
                const column = enemy % columns;
                const candidate = (rows - 1 - row) * columns + column;
                if (freePlayer.has(candidate)) pair(enemy, candidate);
            }
        }
        const remainingEnemy = Array.from(freeEnemy);
        const remainingPlayer = Array.from(freePlayer).reverse();
        for (let index = 0; index < remainingEnemy.length; index += 1) pair(remainingEnemy[index], remainingPlayer[index]);
        // 无主可用格也要成对，保证双方看到相同的随机地块类型；虚空无需参与地块生成。
        if (mirror180 || mirrorVertical) {
            for (let id = 0; id < owners.length; id += 1) {
                if (!playable[id] || owners[id] !== 'neutral') continue;
                const row = Math.floor(id / columns);
                const column = id % columns;
                const candidate = (rows - 1 - row) * columns + (mirror180 ? columns - 1 - column : column);
                if (!playable[candidate] || owners[candidate] !== 'neutral') {
                    throw new Error('镜像地图的中立格必须互为镜像');
                }
                mirrorIds[id] = candidate;
            }
        }
        resolvedPlayerHomeId = hasHome ? homeId(layout.playerHome, 1) : -1;
        resolvedEnemyHomeId = hasHome ? homeId(layout.enemyHome, 2) : -1;
    } else {
        // ---- v3 / 多人图：几何镜像 + 分区配对 ------------------------------------
        for (let id = 0; id < owners.length; id += 1) {
            const row = Math.floor(id / columns);
            const column = id % columns;
            const target = mirrorCellId(row, column);
            mirrorIds[id] = target;
            if (playable[target] !== playable[id]) throw new Error('镜像地图的水域必须对称');
            if (target === id || !playable[id]) continue;
            const partner = mirrorSection(sections[id]);
            if (partner >= 0 && sections[target] !== partner) {
                throw new Error('镜像地图的分区归属必须按镜像关系成对');
            }
        }
        resolvedPlayerHomeId = hasHome ? homes[0] : -1;
        resolvedEnemyHomeId = hasHome && homes.length > 1 ? homes[1] : -1;
    }

    const hexes = createHexConfig(rows, columns, playable);
    for (const hex of hexes) hex.mirrorId = mirrorIds[hex.id];
    return {
        id: typeof layout.id === 'string' && layout.id ? layout.id : 'custom',
        rows, columns, playerHomeId: resolvedPlayerHomeId, enemyHomeId: resolvedEnemyHomeId,
        playerCount, cityMode, sections, homes, regions, homeCandidates, resourcePoints,
        spacing: { homeMinDistance, resourceMinDistance }, art,
        zoomMin: zoom.min, zoomMax: zoom.max, hexes, owners,
    };
}

/** 旧离线工具入口；正式 Loader 直接消费 parseZCMap 的返回值。*/
export function configureZCMap(layout: ZCMapLayout): void {
    const map = parseZCMap(layout);
    mapOwners = map.owners;
    ZC_MAP_ROWS = map.rows;
    ZC_MAP_COLUMNS = map.columns;
    ZC_INITIAL_TERRITORY = map.owners.filter(owner => owner === ZCOwner.Player).length;
    ZC_MAP_ID = map.id;
    ZC_MAP_PLAYER_COUNT = map.playerCount;
    ZC_MAP_CITY_MODE = map.cityMode;
    ZC_MAP_ZOOM_MIN = map.zoomMin;
    ZC_MAP_ZOOM_MAX = map.zoomMax;
    ZC_MAP_SECTIONS = map.sections;
    ZC_MAP_HOMES = map.homes;
    ZC_MAP_REGIONS = map.regions;
    ZC_MAP_HOME_CANDIDATES = map.homeCandidates;
    ZC_MAP_RESOURCE_POINTS = map.resourcePoints;
    ZC_MAP_SPACING = map.spacing;
    ZC_MAP_ART = map.art;
    ZC_PLAYER_HOME_ID = map.playerHomeId;
    ZC_ENEMY_HOME_ID = map.enemyHomeId;
    ZC_HEX_CONFIG = map.hexes;
}

export function getZCMapOwner(id: number): ZCFaction {
    return mapOwners[id];
}

/** 该格的分区归属；0 = 不属于任何分区。*/
export function getZCMapSection(id: number): ZCSection {
    return ZC_MAP_SECTIONS[id];
}
