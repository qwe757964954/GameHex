import type { Material, Prefab, sp, SpriteFrame } from 'cc';
import type { TerritoryMonsterBoxAuraKey } from '../model/TerritoryMonsterBoxAura';
import type { ITerritorySeaWaveArt } from './TerritorySeaWavesView';

/** 领地地图表现层所需预制体、帧贴图、材质与体型表。 */
export interface ITerritoryMapArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly patrolRedSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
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
    /** 未通关格红色台面（`img_land_02`，128×126；2026-12-14 第 209 批由橙换红）。 */
    readonly tileLocked: SpriteFrame | null;
    /** 已通关格草地台面（`img_land_01`，128×126）。 */
    readonly tileCleared: SpriteFrame | null;
    /**
     * **被前置卡住**格的整块灰地皮（`img_land_03`，128×126，带 31px 侧壁）。
     *
     * 2026-12-14 第 209 批美术交了**完整灰地皮**（含侧壁）⇒「置灰」从
     * 「往格面框层压一张 126×95 半透明灰 `frame_04`」回到**地皮槽位**：
     * 灰是这一格自己的地皮，与邻居同高同厚度，不再靠一张覆盖层假装。
     *
     * 取不到 ⇒ 退回 {@link tileLocked}（红台面）+ 仍不叠框：宁可少一层灰，
     * 也不能让被卡住的格读成「能打」。
     */
    readonly tileGray?: SpriteFrame | null;
    /**
     * 主线连接路橙色地皮（`img_land_04`，128×126，素材即占城玩法 `img_land_02` 橙色版）：
     * 初始生成点 + 已通过的主线关卡（战斗 id 10001 起）+ 其间的连接路。
     * 可选：老夹具不传 ⇒ 退回原绿色 / 红色地皮规则。
     */
    readonly tileRoad?: SpriteFrame | null;
    readonly lockIcon: SpriteFrame | null;
    readonly frameBoss: SpriteFrame | null;
    readonly frameStage: SpriteFrame | null;
    readonly frameChest: SpriteFrame | null;
    readonly start: SpriteFrame | null;
    readonly stage: SpriteFrame | null;
    readonly boss: SpriteFrame | null;
    /** 保留以对齐 ResourceLoader 中的 69002 引用，无渲染消费。 */
    readonly asyncPvp: SpriteFrame | null;
    readonly fixedResource: SpriteFrame | null;
    /**
     * 保留以对齐 ResourceLoader 中的 69006 引用，**已不是随机格的外观来源**
     * （随机格改由 `buildFrames` 按格子查）。
     *
     * ⚠️ 清理这个字段要**两处一起改**：字段声明 + `loadTerritoryBattleArt` 那条
     * `territory_random_resource_v1` 的 `loadFrame`，否则 `build.json` 的 69006 贴图来源
     * 会在下一次导表后被判成"无引用"清掉。
     */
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
    /**
     * 「未通过」那张建筑图（`buildId → 帧`，目前只有 `69004` 据点帐篷的暗版）。
     *
     * 与 {@link buildFrames} 同键同形，两态外观的**未通过**一档；查不到就退回 {@link buildFrames}。
     * 判据只有一条：这一格的关卡**还没通过**（`station.areaPassed === false`）。
     * 两张图同尺寸同可见框 ⇒ 换图不动几何（抬升 / 倍率 / 气泡锚点全照旧）。
     */
    readonly buildBeforeFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildScales?: ReadonlyMap<number, number>;
    readonly seriesBuildings?: ReadonlyMap<number, Prefab>;
    /**
     * 原地割草机（随机格装饰 `69023`）间歇冒的浓烟 8 帧（`image/territory/mower_smoke`，池化复用每帧取）。
     * 缺省 / 空数组 ⇒ 只做原地抖动、不冒烟（不建烟节点），不阻断地图。
     */
    readonly mowerSmokeFrames?: readonly SpriteFrame[];
    readonly buildBubbles?: ReadonlyMap<number, string>;
    readonly patrolChestFrames?: ReadonlyMap<number, SpriteFrame | null>;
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
