/**
 * 巡逻宝箱的序列帧光环（3 级紫 / 4 级金）。
 *
 * 只有常量与纯映射，不碰 `cc`：视图负责挂节点，用例可以直接 import。
 * 数值统一收在 {@link TERRITORY_MONSTER_BOX_AURA}：预制 / 动画 / 素材的事实由
 * `tests/territory-monster-box-aura.test.ts` 与本表逐项对账，改素材必须同步改这里。
 *
 * 素材：`assets/resources/image/territory/effect_pic/aura_purple`（30 帧，
 * `023 SLBLJS aura_rare_foreground-3_00..29`）与 `aura_gold`（30 帧，
 * `021 SLBLJS aura_rare_foreground-1_00..29`），每帧 320×320 画布、逐帧 trim 不一。
 *
 * 预制：`ui/territory/TerritoryMonsterBoxAuraLv3` / `...Lv4`（详情弹窗，320 素材，
 * 位于 `image/territory/effect_pic/aura_*`），以及 `...Lv3Map` / `...Lv4Map`（地图低配，
 * 128 素材，平铺在独立图集目录 `image/territory-aura/` 下与 `auto-atlas.pac` 同级、单页 1024² 合批）；
 * 两套结构完全一致，只有帧贴图不同。
 * 与 `TerritoryCampfire` 同一套 cc 序列化结构（`cc.UITransform` + `cc.Sprite` + `cc.Animation`，`wrapMode` Loop）。
 */

/** 序列帧张数（两套素材都是 30 帧，命名 `_00.._29`）。 */
const FRAMES = 30;

/** 帧率；30 帧 ÷ 20fps = 1.5s 一圈。`.anim` 里的 `sample` 必须与本值一致。 */
const SAMPLE = 20;

/** 两种光环档位。 */
export enum TerritoryMonsterBoxAuraKey {
    Lv3 = 'lv3',
    Lv4 = 'lv4',
}

/** 预制路径（相对 `resources` bundle 根，与升级字特效同一目录）。 */
const PREFAB_PATH: Readonly<Record<TerritoryMonsterBoxAuraKey, string>> = Object.freeze({
    [TerritoryMonsterBoxAuraKey.Lv3]: 'ui/territory/TerritoryMonsterBoxAuraLv3',
    [TerritoryMonsterBoxAuraKey.Lv4]: 'ui/territory/TerritoryMonsterBoxAuraLv4',
});

/**
 * 地图专用低配预制。
 *
 * 地图上光环最终只画到约 111px（`Icon 128 × 128/192 × 0.49`），却一直吃 320×320×30 帧
 * （单档约 12.3MB）。这张表指向 128×128×30 的低配副本（单档约 1.97MB），
 * 详情弹窗仍用 {@link PREFAB_PATH} 的 320 版本，两边互不影响。
 */
const MAP_PREFAB_PATH: Readonly<Record<TerritoryMonsterBoxAuraKey, string>> = Object.freeze({
    [TerritoryMonsterBoxAuraKey.Lv3]: 'ui/territory/TerritoryMonsterBoxAuraLv3Map',
    [TerritoryMonsterBoxAuraKey.Lv4]: 'ui/territory/TerritoryMonsterBoxAuraLv4Map',
});

/**
 * 30 帧可见范围的**并集**（素材画布坐标，y 轴向上、`right/top` 开区间，与
 * `tests/helpers/png-alpha.ts` 的 `readPngAlphaBox` 同向）。
 *
 * 素材是「漂浮星屑 + 几颗小球」的前景层，**不是闭合圆环**：每帧 `trim` 都不同，
 * 30 帧合起来才铺满画布（`_00` 只占中间一条，`_20` 一直铺到画布最下沿）。
 * ⇒ 「光环有多大」只能按并集算：按第 0 帧算会小一半，按单帧 `trim` 算会逐帧胀缩。
 *
 * 实测（2026-12-04，**alpha > 40** 量，≈16%：星屑外面还有一层 1/255 的软过渡，
 * 按 `alpha > 0` 量出来的并集直接顶到画布边缘 320 ⇒ 按它缩放等于按透明边缩，光环会缩过头）：
 * 紫 / 金两档 30 帧并集都是 274×308（`left 27 / right 301 / bottom 1 / top 309`）。
 * 两档共用一套缩放，换档不会一大一小。
 */
const ART_BOX = Object.freeze({
    left: 27,
    right: 301,
    bottom: 1,
    top: 309,
});

/**
 * 光环的素材事实与换算比例。
 *
 * 这不是第二真源：`tests/territory-monster-box-aura.test.ts` 会读 prefab / `.anim` /
 * PNG alpha 并集，与本表双向对账；生产侧只消费 `prefabPath` / `mapPrefabPath` / `name`，
 * 其余数值由 {@link territoryMonsterBoxAuraKey} / {@link territoryMonsterBoxAuraMapPose} 使用。
 */
export const TERRITORY_MONSTER_BOX_AURA = Object.freeze({
    /** 序列帧张数与帧率；`seconds = frames / sample`，等于 `.anim` 的 `_duration`。 */
    frames: FRAMES,
    sample: SAMPLE,
    seconds: FRAMES / SAMPLE,

    /**
     * 光环节点的 contentSize（逻辑像素）。
     *
     * 宝箱本体（`ChestModel`）是 192×192，光环外扩到 340（≈1.77 倍）才能露出一圈边缘；
     * 素材是 320 见方、`trim=false` + `sizeMode CUSTOM` ⇒ 整张画布缩进 340，逐帧不跳。
     */
    size: 340,

    /** 开始发光环的等级。 */
    firstLv: 3,

    /** 换成金色的等级（也是当前等级上限）。 */
    goldLv: 4,

    /** 运行时节点名（挂在 `ChestModel` 下，便于反复取用/清掉）。 */
    name: 'ChestAura',

    /**
     * 详情弹窗里宝箱本体的边长（`Panel/ChestModel` 的 `contentSize`）。
     *
     * 地图侧要按这个数换算光环节点的局部缩放 —— 见 {@link territoryMonsterBoxAuraMapScale}。
     */
    chestPx: 192,

    prefabPath: PREFAB_PATH,

    /** 地图专用 128×128 低配预制（详情弹窗仍用 {@link prefabPath} 的 320 版本）。 */
    mapPrefabPath: MAP_PREFAB_PATH,

    /** 地图低配素材的画布边长（128）。 */
    mapArtCanvas: 128,

    /**
     * 光环素材的画布边长（320）。`_sizeMode CUSTOM` + `_isTrimmedMode false` ⇒
     * **整张画布**铺进 340 的节点，素材 px 与节点 px 之间只有这一个比例。
     */
    artCanvas: 320,

    artBox: ART_BOX,

    /**
     * 巡逻宝箱图在 `Icon` 局部空间里的**可见底边**（负 = 向下），单位 = px ÷ `Icon` 边长。
     *
     * 实测（alpha > 40）：`territory_monsterBox_L1..L4` 四档**共用**同一条底边
     * （212 画布第 **177** 行 ⇒ `Icon` 128 时 -42.87），所以换等级时箱底不动。
     * 再淡的那圈阴影（到第 190 行左右）不算「箱底」，否则光环会跟着沉下去。
     *
     * 🔴 2026-12-11 16:30 美术换了一版闭合图（可见框从 41..173 / 181 收到 45..169 / 177），
     * 开盖版 `...Open_L1..L4` 同时**停用**（第 186g 批：通过后模型整张撤掉），
     * 所以这条基准只跟四档闭合走 —— 换图后必须按新图重测（守卫见
     * `tests/territory-monster-box-aura.test.ts`「四档闭合共用底边」）。
     */
    chestBottomRatio: -42.87 / 128,

    /** 宝箱可见中心的横向偏移（+0.6px @128）：新图 45..169 的画布中心在 107（偏右 1px）。 */
    chestCenterXRatio: 0.6 / 128,

    /**
     * 地图侧光环在「`icon / 192`」之上**再缩到 0.49**。
     *
     * 起因（2026-12-03 用户）：「巡逻宝箱的特效对齐，缩小，并且轻微压缩宽度，
     * 初始位置上移和宝箱底部对齐」。原来照弹窗比例缩 2/3 后，可见范围 ≈ **195×219**
     * （`Icon` 局部）＝ 宝箱（80×76）的 **2.4 × 2.9 倍**，下沿还比箱底低 67px
     * ⇒ 星屑糊到下半个格子，读成「特效没对准箱子」。
     * 缩到 0.49 后 ≈ **88×107**＝ 宝箱的 1.10 × 1.42 倍，底边与箱底平齐。
     */
    mapShrink: 0.49,

    /**
     * 横向**再压 8%**（`scaleX = scaleY × 0.92`）。
     *
     * 并集本身是 391×440（宽高比 0.89），等比缩完仍比箱子「胖」一圈；
     * 压 8% 后宽高比 ≈ 0.82，星屑收在箱子两侧之内，读起来是「绕着这只箱子」而不是「铺满格子」。
     */
    mapSquashX: 0.92,
});

/**
 * 等级 → 光环档位。`< 3` 不挂；`3` 紫；`>= 4` 金（上限就是 4，多出来的按金处理）。
 *
 * 非法等级（`NaN` / `Infinity`）返回 `null`——否则 `NaN < 3` 为 `false`，
 * 会被判成最高档，宝箱没等级也发光。
 */
export function territoryMonsterBoxAuraKey(lv: number): TerritoryMonsterBoxAuraKey | null {
    if (!Number.isFinite(lv)) return null;
    const level = Math.floor(lv);
    if (level < TERRITORY_MONSTER_BOX_AURA.firstLv) return null;
    return level >= TERRITORY_MONSTER_BOX_AURA.goldLv ? TerritoryMonsterBoxAuraKey.Lv4 : TerritoryMonsterBoxAuraKey.Lv3;
}

/**
 * 地图侧光环节点的**局部缩放** = `Icon` 节点边长 ÷ 192。
 *
 * 地图上那只宝箱把整张 212 画布铺进 `Icon`（128 见方 + `sizeMode CUSTOM` + `trim=false`），
 * 所以在 **`Icon` 局部空间**里它就是 128 宽；弹窗里是 192 ⇒ 缩 128/192 = 2/3，
 * 两处才是「同一颗光圈套同一个箱子」。
 *
 * 🔴 不逐帧反算 `trim`：`Icon` 的基准缩放已经把「可见宽归一」（`BUILDING_VISIBLE_WIDTH`）
 * 做掉了，这里再乘一次可见宽就是**两层归一互相抵消**，光环会随等级图一档大一小。
 * `buildSize` / `patrolChestIconScale` 同理 —— 它们作用在 `Icon` 这一层，父子一起缩放，比例不变。
 */
export function territoryMonsterBoxAuraMapScale(iconSizePx: number): number {
    if (!Number.isFinite(iconSizePx) || iconSizePx <= 0) return 1;
    return iconSizePx / TERRITORY_MONSTER_BOX_AURA.chestPx;
}

/** 地图侧光环节点的落位（`Icon` 局部空间）。 */
export interface ITerritoryMonsterBoxAuraMapPose {
    readonly x: number;
    readonly y: number;
    readonly scaleX: number;
    readonly scaleY: number;
}

/**
 * 地图侧光环的落位：**缩到箱子的 ~1.4 倍、横向压一点、可见底边贴箱底**。
 *
 * 三个量都是从「可见范围」倒推的，不是拍脑袋的像素：
 * ① `scaleY` = `territoryMonsterBoxAuraMapScale(icon) × SHRINK`；
 * ② `scaleX` = `scaleY × SQUASH_X`；
 * ③ `x / y` 把并集的**中心**与**底边**换算到 `Icon` 局部，再和箱子的可见中心 / 可见底边对齐。
 *
 * 🔴 为什么底边对齐要算、不能「往上挪 10px 了事」：`Icon` 边长一变（换 prefab / 改可见宽归一），
 * 写死的 10px 立刻错位；按「可见底边相等」算出来的偏移是成比例的，箱子怎么缩放都贴得住。
 *
 * 非法 `iconSizePx` 按弹窗尺寸（192）算 —— 与 `territoryMonsterBoxAuraMapScale` 同一条兜底，
 * 不产 `NaN`（`setPosition(NaN)` 会让节点整块消失，控制台零报错）。
 */
export function territoryMonsterBoxAuraMapPose(iconSizePx: number): ITerritoryMonsterBoxAuraMapPose {
    const aura = TERRITORY_MONSTER_BOX_AURA;
    const icon = Number.isFinite(iconSizePx) && iconSizePx > 0 ? iconSizePx : aura.chestPx;
    const scaleY = territoryMonsterBoxAuraMapScale(icon) * aura.mapShrink;
    const scaleX = scaleY * aura.mapSquashX;
    // 素材 px → 节点局部 px：320 画布铺进 340 的节点，再乘节点缩放（X / Y 各自算）。
    // 地图 128 低配是 320 的等比 0.4 缩放、节点仍 340，并集坐标不变 ⇒ 落位与高清一致。
    const artToNode = aura.size / aura.artCanvas;
    const perArtPxY = artToNode * scaleY;
    const perArtPxX = artToNode * scaleX;
    const box = aura.artBox;
    const half = aura.artCanvas / 2;
    const centerX = ((box.left + box.right) / 2 - half) * perArtPxX;
    const bottom = (box.bottom - half) * perArtPxY;
    return {
        scaleX,
        scaleY,
        x: aura.chestCenterXRatio * icon - centerX,
        y: aura.chestBottomRatio * icon - bottom,
    };
}
