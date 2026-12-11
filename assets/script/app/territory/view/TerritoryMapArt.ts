import type { Material, Prefab, SpriteFrame } from 'cc';
import type { TerritoryMonsterBoxAuraKey } from '../model/TerritoryMonsterBoxAura';
import type { ITerritorySeaWaveArt } from './TerritorySeaWavesView';

/** 领地地图表现层所需预制体、帧贴图、材质与体型表。 */
export interface ITerritoryMapArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly monsterPrefabSizes?: ReadonlyMap<number, number>;
    readonly heroPrefabs?: ReadonlyMap<number, Prefab>;
    readonly heroPrefabSizes?: ReadonlyMap<number, number>;
    readonly monsterOutlineMaterial?: Material | null;
    readonly background: SpriteFrame | null;
    /**
     * 海面波光两层（大波浪 / 细碎波光）+ UV 滚动 effect，叠在 {@link background} 之上。
     *
     * 可选：老夹具与只关心站点渲染的用例不写它 ⇒ 只有静态底图，逐像素与引入海面之前一致。
     * 缺帧 / 缺 effect 时 `TerritorySeaWavesView` 只藏那一层，不阻断地图。
     */
    readonly seaWaves?: ITerritorySeaWaveArt | null;
    /** 未通关格橙色台面（128×126）。 */
    readonly tileLocked: SpriteFrame | null;
    /** 已通关格草地台面（128×126）。 */
    readonly tileCleared: SpriteFrame | null;
    /** 被锁住格子的半透明灰面（126×95），叠在 Frame 节点之上。 */
    readonly frameLocked?: SpriteFrame | null;
    readonly lockIcon: SpriteFrame | null;
    readonly frameBoss: SpriteFrame | null;
    readonly frameStage: SpriteFrame | null;
    readonly frameAsyncPvp: SpriteFrame | null;
    readonly frameChest: SpriteFrame | null;
    readonly start: SpriteFrame | null;
    readonly stage: SpriteFrame | null;
    readonly boss: SpriteFrame | null;
    /** 保留以对齐 ResourceLoader 中的 69002 引用，无渲染消费。 */
    readonly asyncPvp: SpriteFrame | null;
    readonly fixedResource: SpriteFrame | null;
    /** 保留以对齐 ResourceLoader 中的 69006 引用，随机格改由 buildFrames 按格子查。 */
    readonly randomResource: SpriteFrame | null;
    readonly randomSilverIcon: SpriteFrame | null;
    /** 固定宝箱格可激活时价格行上方的宝箱图标。 */
    readonly chestIcon?: SpriteFrame | null;
    readonly staminaIcon?: SpriteFrame | null;
    readonly bonus: SpriteFrame | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    readonly levelBubblePendingFrame?: SpriteFrame | null;
    readonly pvpBubbleAvatarFrame?: SpriteFrame | null;
    readonly pvpBubbleLevelFrame?: SpriteFrame | null;
    readonly pvpClearBubbleFrame?: SpriteFrame | null;
    readonly pvpClearBubbleIcon?: SpriteFrame | null;
    readonly chestBubbleFrame?: SpriteFrame | null;
    readonly decorationBubbleFrame?: SpriteFrame | null;
    readonly buildFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildScales?: ReadonlyMap<number, number>;
    readonly seriesBuildings?: ReadonlyMap<number, Prefab>;
    readonly buildBubbles?: ReadonlyMap<number, string>;
    readonly patrolChestFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly patrolChestOpenFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly patrolChestIconScale?: number;
    readonly patrolChestAuras?: ReadonlyMap<TerritoryMonsterBoxAuraKey, Prefab>;
    /**
     * 锁住地块头顶那颗「解锁条件」气泡（`ui/territory/TerritoryConditionBubble.prefab`）。
     *
     * 2026-12-11 第 186 批：用户口径「不要现在的进度条了」—— 182d 那条九宫格进度条整层撤掉，
     * 条件统一走这颗水滴气泡（地块 icon + 数字，没有进度底；达成只画对号）。
     * 由 `model/TerritoryConditionBubble` 决定挂哪几格、显示多少；缺这张预制时视图整层不画。
     */
    readonly conditionBubblePrefab?: Prefab | null;
    /** 条件气泡达成后那颗居中对号（`image/territory/icon_gou`）。 */
    readonly conditionBubbleCheckFrame?: SpriteFrame | null;
}
