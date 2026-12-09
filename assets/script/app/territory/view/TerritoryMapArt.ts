import type { Material, Prefab, SpriteFrame } from 'cc';
import type { TerritoryMonsterBoxAuraKey } from '../model/TerritoryMonsterBoxAura';

/** 领地地图表现层所需预制体、帧贴图、材质与体型表。 */
export interface ITerritoryMapArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly monsterPrefabSizes?: ReadonlyMap<number, number>;
    readonly heroPrefabs?: ReadonlyMap<number, Prefab>;
    readonly heroPrefabSizes?: ReadonlyMap<number, number>;
    readonly monsterOutlineMaterial?: Material | null;
    readonly background: SpriteFrame | null;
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
}
