import { TERRITORY_STATION_STATE, type TerritorySiteState } from '../application/TerritoryViewState';
export { TERRITORY_STATION_STATE, type TerritorySiteState } from '../application/TerritoryViewState';
import { Color } from 'cc';
import { type TerritorySiteType, TERRITORY_SITE_TYPE } from '../model/TerritoryMapConfig';
import { TERRITORY_PATROL_DIM_RGB, TERRITORY_PATROL_EDGE_RGB } from '../model/TerritoryMonsterPatrol';

/**
 * 领地模块的配色真源。
 *
 * 原先散在 `TerritoryPage` 顶部的 `COLORS` 里，页面瘦身后由 `TerritoryMapView` /
 * `TerritoryStationView` / 详情弹窗共用 —— 放在一处，改色只改这里。
 * （纯常量 + 纯映射函数；不持有任何节点，也不参与状态判定。）
 */

/** 页面与面板底色（暖棕木质，对齐阵容页风格）。 */
export const TERRITORY_COLORS = Object.freeze({
    page: Object.freeze(new Color(46, 32, 22, 255)),
    panel: Object.freeze(new Color(74, 54, 38, 248)),
    panelLight: Object.freeze(new Color(92, 70, 48, 255)),
    gold: Object.freeze(new Color(245, 201, 92, 255)),
    cream: Object.freeze(new Color(238, 235, 214, 255)),
    muted: Object.freeze(new Color(196, 181, 160, 255)),
    available: Object.freeze(new Color(74, 138, 92, 255)),
    owned: Object.freeze(new Color(122, 158, 78, 255)),
    /** 已通关（奖励已领完、没有奖励可领取）的站点底条色：区别于「可领取 available」与「已占领 owned」。 */
    cleared: Object.freeze(new Color(43, 160, 110, 255)),
    exploring: Object.freeze(new Color(201, 138, 61, 255)),
    danger: Object.freeze(new Color(160, 67, 57, 255)),
    /**
     * 「解锁状态」的底条色 —— **红**（定：「关卡的解锁状态 用红色」，
     * 口径 = **所有站点类型**的不可解锁态：关卡 / 首领 / 资源点 / 异步PVP / 奖励点 / 随机格）。
     *
     * 与下面的 `randomConditionText` **同值** `230,30,24` —— 同一个「条件不满足」语义：
     * 底条是这个红、条上的银币消耗文字也是这个红。改一处要记得改另一处。
     */
    locked: Object.freeze(new Color(230, 30, 24, 255)),
    /**
     * 「已解锁但策划还没绑关卡」的据点底条色 —— **不跟着 `locked` 变红**。
     *
     * 它不是「没解锁」（格子已经开了），缺的是**配置**；用中性灰棕跟真正的「不可解锁」区分开，
     * 否则满屏红会把「还差条件」和「待配表」混成一件事。
     */
    unbound: Object.freeze(new Color(107, 93, 79, 255)),
    /**
     * 「条件不满足 / 资源不够」的**数字文字色**（红）。
     *
     * 两处共用同一个红：
     * · 未解锁格的**银币**消耗数字（银币不够时）；
     * · 宝箱气泡里的**体力**消耗数字（体力不够时，`ITerritoryStationRender.levelBubbleTextColor`）。
     * 判据统一走 `model/TerritoryCostShortfall`（两项各判各的，别在这里按 `isOpenable` 一刀切）。
     */
    randomConditionText: Object.freeze(new Color(230, 30, 24, 255)),
    randomAvailableText: Object.freeze(new Color(255, 255, 255, 255)),
    // 原来的三个**格子底色** `mapNeutral / mapOwned / mapTarget`（米 / 绿 / 金）已于
    // 删除：地图底色改成两张成品美术图二选一（未通关 `img_land_02` 泥土块 /
    // 已通关 `img_land_01` 草地块），不再靠染色区分状态 —— 成品图自带明暗，再乘色会发脏。
    // 状态表达交给「哪张地皮 + 哪个格面框」，见 `TerritoryMapView.paintHexes`。
    mapLabelText: Object.freeze(new Color(62, 43, 30, 255)),
});

/** 弹窗与通用控件复用色彩 Token（纯常量单例，避免重复 new Color）。 */
export const TERRITORY_THEME_TOKENS = Object.freeze({
    buttonDim: Object.freeze(new Color(120, 118, 112, 255)),
});

/** 巡逻怪兽染色 / 描边配色（RGB 真源在 `model/TerritoryMonsterPatrol`）。 */
export const TERRITORY_PATROL_COLORS = Object.freeze({
    dim: Object.freeze(new Color(TERRITORY_PATROL_DIM_RGB[0], TERRITORY_PATROL_DIM_RGB[1], TERRITORY_PATROL_DIM_RGB[2], 255)),
    edge: Object.freeze(new Color(TERRITORY_PATROL_EDGE_RGB[0], TERRITORY_PATROL_EDGE_RGB[1], TERRITORY_PATROL_EDGE_RGB[2], 255)),
} as const);

/** 章节宝箱开箱光条 / 星光 / 彩虹光束配色。 */
export const TERRITORY_CHEST_FX_COLORS = Object.freeze({
    ray: Object.freeze(new Color(255, 226, 138)),
    stars: Object.freeze([
        Object.freeze(new Color(126, 232, 255)),
        Object.freeze(new Color(196, 156, 255)),
        Object.freeze(new Color(255, 226, 128)),
        Object.freeze(new Color(150, 240, 168)),
        Object.freeze(new Color(255, 168, 208)),
    ]),
    rainbow: Object.freeze([
        Object.freeze(new Color(178, 118, 255)),
        Object.freeze(new Color(96, 158, 255)),
        Object.freeze(new Color(96, 232, 236)),
        Object.freeze(new Color(122, 232, 132)),
        Object.freeze(new Color(255, 226, 110)),
        Object.freeze(new Color(255, 150, 200)),
    ]),
} as const);

/** 地块点击反馈：绿色光圈 / 蓝色圆环。 */
export const TERRITORY_TAP_FX_COLORS = Object.freeze({
    glow: Object.freeze(new Color(126, 232, 132, 255)),
    ring: Object.freeze(new Color(126, 206, 255, 255)),
});

const UNBOUND_PVP_TINT = Object.freeze(new Color(148, 92, 60, 255));
const UNBOUND_RESOURCE_TINT = Object.freeze(new Color(167, 126, 46, 255));
const UNBOUND_BONUS_TINT = Object.freeze(new Color(190, 140, 70, 255));

/** 站点底条颜色。 */
export function territoryStationTint(state: TerritorySiteState): Color {
    switch (state) {
        case TERRITORY_STATION_STATE.Owned: return TERRITORY_COLORS.owned;
        case TERRITORY_STATION_STATE.Exploring: return TERRITORY_COLORS.exploring;
        case TERRITORY_STATION_STATE.Available: return TERRITORY_COLORS.available;
        default: return TERRITORY_COLORS.locked;
    }
}

/** 首领站点的图标底条色（比普通关卡更醒目）。 */
export function territoryBossTint(): Color {
    return TERRITORY_COLORS.danger;
}

/** 「地图上有格子、但策划还没绑定关卡」的据点：按据点类型给色，好一眼认出是哪一类待补。 */
export function territoryUnboundTint(type: TerritorySiteType): Color {
    switch (type) {
        case TERRITORY_SITE_TYPE.AsyncPvp: return UNBOUND_PVP_TINT;
        case TERRITORY_SITE_TYPE.FixedResource:
        case TERRITORY_SITE_TYPE.PatrolChest: return UNBOUND_RESOURCE_TINT;
        case TERRITORY_SITE_TYPE.Bonus: return UNBOUND_BONUS_TINT;
        default: return TERRITORY_COLORS.unbound;
    }
}
