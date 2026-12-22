import type { Material, Prefab, sp, SpriteFrame } from 'cc';
import type { TerritoryMonsterBoxAuraKey } from '../model/TerritoryMonsterBoxAura';
import type { ITerritorySeaWaveArt } from './TerritorySeaWavesView';
import type { ITerritoryStageRewardArt } from './TerritoryStageRewardView';

export interface ITerritoryMapArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly patrolRedSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    readonly monsterPrefabSizes?: ReadonlyMap<number, number>;
    /**
     * 267 格女主笼子图（`image/territory/rescue_cage`，120×120 正面铁笼）。
     * 只在女主站 267 时叠在她上层；缺省 / 缺帧不画笼子，不阻断地图。
     */
    readonly rescueCageFrame?: SpriteFrame | null;
    readonly heroPrefabs?: ReadonlyMap<number, Prefab>;
    readonly heroPrefabSizes?: ReadonlyMap<number, number>;
    readonly monsterOutlineMaterial?: Material | null;
    readonly background: SpriteFrame | null;
    readonly seaWaves?: ITerritorySeaWaveArt | null;
    readonly tileLocked: SpriteFrame | null;
    readonly tileCleared: SpriteFrame | null;
    readonly tileGray?: SpriteFrame | null;
    readonly tileRoad?: SpriteFrame | null;
    readonly lockIcon: SpriteFrame | null;
    readonly frameBoss: SpriteFrame | null;
    readonly frameStage: SpriteFrame | null;
    readonly frameChest: SpriteFrame | null;
    readonly start: SpriteFrame | null;
    readonly stage: SpriteFrame | null;
    readonly boss: SpriteFrame | null;
    readonly asyncPvp: SpriteFrame | null;
    readonly fixedResource: SpriteFrame | null;
    /** 已不是随机格的外观来源。与 loadTerritoryBattleArt 共享字段，清理时两处一起改，保留建筑表使用的贴图。 */
    readonly randomResource: SpriteFrame | null;
    readonly randomSilverIcon: SpriteFrame | null;
    readonly chestIcon?: SpriteFrame | null;
    readonly staminaIcon?: SpriteFrame | null;
    readonly bonus: SpriteFrame | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    readonly levelBubblePendingFrame?: SpriteFrame | null;
    readonly pvpBubbleAvatarFrame?: SpriteFrame | null;
    readonly pvpBubbleLevelFrame?: SpriteFrame | null;
    readonly pvpClearBubbleFrame?: SpriteFrame | null;
    readonly pvpClearBubbleIcon?: SpriteFrame | null;
    readonly characterEmoteFrames?: readonly SpriteFrame[];
    readonly chestBubbleFrame?: SpriteFrame | null;
    readonly decorationBubbleFrame?: SpriteFrame | null;
    readonly buildFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildBeforeFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildScales?: ReadonlyMap<number, number>;
    readonly seriesBuildings?: ReadonlyMap<number, Prefab>;
    readonly mowerSmokeFrames?: readonly SpriteFrame[];
    readonly buildBubbles?: ReadonlyMap<number, string>;
    readonly patrolChestFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly patrolChestIconScale?: number;
    readonly patrolChestAuras?: ReadonlyMap<TerritoryMonsterBoxAuraKey, Prefab>;
    readonly conditionBubblePrefab?: Prefab | null;
    readonly conditionBubbleCheckFrame?: SpriteFrame | null;
    /**
     * 关卡空格首通奖励展示美术（四色光圈序列帧 + 资源图标）；缺省 / 缺帧只不画对应层，不阻断地图。
     */
    readonly stageRewardArt?: ITerritoryStageRewardArt | null;
    /**
     * 战斗城墙碎片帧（`image/buildings/walls/skins/wallSkin_0_<part>`；键 = 部件名）。
     * 缺省 / 缺帧只不画城墙，不阻断地图（§268）。
     */
    readonly battleWallFrames?: ReadonlyMap<string, SpriteFrame> | null;
}
