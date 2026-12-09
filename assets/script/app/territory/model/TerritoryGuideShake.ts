import {
    TERRITORY_CHEST_HINT_SECONDS,
    territoryChestHintBounceOffset,
} from './TerritoryChestHint';
import {
    TERRITORY_HOME_FOCUS_TIER,
    isTerritoryActivatableChestCell,
    territoryHomeFocusCell,
    territoryHomeFocusTierOf,
    type ITerritoryHomeFocusInput,
} from './TerritoryHomeFocus';

/**
 * 「镜头居中的那一格」的引导抖动（纯函数采样，零 `cc`）。
 *
 * 需求原话：
 *
 * > 镜头居中时，增加引导抖动动画
 * > 1. 已激活（未通过的关卡），数字 UI 气泡抖动
 * > 2. 已激活（未打开的随机格），整个地块抖动并伴随上下位移（带着 icon 和数字 UI）
 * > 3. 已激活（未打开的固定格宝箱），宝箱原地跳动的动画
 * > 抖动动画播放结束，间歇 4s，再次播放
 * > 只有居中的那个才有引导抖动动画，其他的不播
 *
 * ## 三件事一起钉住
 *
 * | 问题 | 答案 | 在哪 |
 * | :-- | :-- | :-- |
 * | 抖哪一格 | **只有镜头刚居中过的那一格** | `TerritoryMapView.setGuideShakeTarget`（同一时刻只记一个） |
 * | 该不该抖 | 这一格是不是「待激活的关卡 / 未通过的关卡 / 未打开的随机格 / 未打开的固定宝箱」 | {@link territoryGuideShakeModeOf} |
 * | 怎么抖 | 整块位移 / 气泡缩放 / 整块位移 / 宝箱跳 | 下面三条曲线（前两档共用「整块」那一支） |
 *
 * ## 为什么三条曲线共用一个窗口
 *
 * 用户只给了一个「间歇 4s」⇒ 三种形态必须同相：**抖 1.5s → 歇 4s → 再抖**。
 * 相位只算一次（{@link territoryGuideShakeElapsed}），视图侧不需要各自记表，
 * 也不会出现「气泡还在抖、宝箱已经停了」。
 *
 * 1.5s 这个长度不是新定的：它等于既有的 {@link TERRITORY_CHEST_HINT_SECONDS}
 * （「宝箱还没点我」的 3 跳），第 3 种形态**直接复用那条曲线**，两种入口的宝箱跳法一模一样。
 *
 * ## 为什么不用 tween / Animation
 *
 * 同一颗节点上已经有别的曲线在写（`Icon` 的生成挤压、点击抖动、宝箱提示跳动；
 * 地块节点的翻格抬升 / 生成缩放），`cc.tween` 会在被别的通道掰回去之后继续跑
 * —— 与 `TerritoryTapShake` / `TerritoryLockShake` 同一条理由。
 * 这里只出「这一帧的数」，节点由视图每帧写，谁最后写谁赢，不会有两套曲线打架。
 *
 * ## 第 117 批：把「待激活的关卡格」也指上去
 *
 * 用户原话：「引导点击动画的优先级里，加入 已解锁 待激活的关卡地块（优先级最高），
 * 就只有带建筑id的那个地块播放抖动动画即可」。
 *
 * 那一族格身上是「地块 + 银币 icon + 数字」，没有编号气泡可抖 ⇒ 新增
 * {@link TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile}（与随机格**同一条整块曲线**，
 * 不另写一份）。档位判据仍然只在 `TerritoryHomeFocus` 里（`ActivatableStage`）。
 *
 * ## 第 104 批：抖的那一格做完了怎么办
 *
 * 用户原话：「当地块改变状态之后，就不再播放引导抖动动画，切换下一个地块播放，同时自动挪动」。
 * 判据落在 {@link territoryGuideAdvance}（纯函数）：**还该抖 ⇒ 原样继续**（连表都不重起），
 * **不该抖了 ⇒ 立刻停 + 给出七档挑出的下一格**。页面负责「停要当场、挪要等演出空下来」。
 */

/** 一次抖动的时长（秒）。= 既有宝箱跳动的 1.5s，见文件头。 */
export const TERRITORY_GUIDE_SHAKE_SECONDS = TERRITORY_CHEST_HINT_SECONDS;

/** 抖完歇多久再抖（用户原话「间歇 4s」）。 */
export const TERRITORY_GUIDE_SHAKE_GAP_SECONDS = 4;

/** 一个完整周期 = 抖 + 歇。 */
export const TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS =
    TERRITORY_GUIDE_SHAKE_SECONDS + TERRITORY_GUIDE_SHAKE_GAP_SECONDS;

/** 引导抖动的形态。数值只是形态编号（档位 → 形态的映射在 {@link territoryGuideShakeModeOf}），**不要重排**。 */
export enum TERRITORY_GUIDE_SHAKE_MODE {
    /** 未通过的关卡：只抖编号气泡（缩放），建筑与地块不动。 */
    LevelBubble = 1,
    /** 未打开的随机格：整个地块位移（X 抖 + Y 上下），带 icon 与数字 UI 一起走。 */
    RandomTile = 2,
    /** 未打开的固定格宝箱：宝箱原地上下跳（X 不动）。 */
    Chest = 3,
    /**
     * 待激活的关卡承载格（第 117 批）：整块抖，与 {@link RandomTile} 同一支曲线。
     *
     * 这一族格身上没有编号气泡（气泡只在「已激活未通过」时挂），能指的东西就是
     * 地块 + 银币 icon + 数字这一整组 ⇒ 只能整块抖；拿气泡那条曲线会抖一颗不存在的节点。
     */
    ActivatableTile = 4,
    /**
     * 待激活的宝箱格（第 154 批）：前置满足、还没花银币的宝箱格。
     *
     * 用户原话：「前置宝箱可激活时 UI 也跳动提示（伴随镜头移动）」。
     * 这一族格身上**没有实心建筑**（`stationRenderOf` 未解锁分支 `icon: null`），
     * 界面上能指的就是「宝箱图 + 银币 icon + 数字」那块条件标注 ⇒ 只能整块位移；
     * 但形态走宝箱那一支的语言：**只跳不抖**（X 恒 0），曲线直接复用
     * {@link territoryGuideOffsetY}（与「宝箱还没点我」同一条 3 跳）。
     *
     * 与 {@link Chest} 的区别：那个跳的是**已解锁**宝箱的 `Icon`（`setGuideChestOffsetY`），
     * 这个挪的是整个站点节点（`setGuideShift`，条件标注跟着走）。前者写 `Icon` 的偏移字段，
     * 后者写格根的偏移字段 —— 两条通道互不覆盖。
     */
    ActivatableChest = 5,
}

/**
 * 周期时钟 → 这一拍在**抖动窗口内**的 `elapsed`；`-1` = 正在间歇（不抖）。
 *
 * 非法入参（NaN / 负数）按"不抖"处理：视图拿到 -1 只会把偏移归零，
 * 不会把 NaN 写进节点坐标（写进去就是整格消失，且控制台零报错）。
 */
export function territoryGuideShakeElapsed(clock: number): number {
    if (!Number.isFinite(clock) || clock < 0) return -1;
    const phase = clock % TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS;
    return phase < TERRITORY_GUIDE_SHAKE_SECONDS ? phase : -1;
}

/** 气泡缩放的峰值幅度（`0.12` ⇒ 最大 1.12、最小 0.88）。 */
export const TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE = 0.12;

/** 抖动窗口里来回几次（`5` ⇒ 1.5s 里 5 个完整来回 ≈ 3.3Hz）。 */
export const TERRITORY_GUIDE_BUBBLE_HOPS = 5;

/**
 * 关卡编号气泡的**缩放**系数（不是位移）。
 *
 * 为什么是缩放：气泡的位置由 `applyLevelBubblePosition` 每帧按建筑可见顶算，
 * 再加一层位移偏移就得再拆一条"基准 + 偏移"的写入链；而气泡的缩放此前**没有任何通道在用**
 * （视图只写 `active` / 底图 / 图标尺寸），拿它当抖动通道零冲突。
 *
 * 包络 `1 − u` 让幅度线性收敛，`u = 1` 时正弦与包络同时归零 ⇒ 末帧正好回到 1，
 * 不会留下一个"永远小一圈"的气泡（池化复用后会带到下一格）。
 */
export function territoryGuideBubbleScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS) return 1;
    const t = elapsed / TERRITORY_GUIDE_SHAKE_SECONDS;
    const envelope = 1 - t;
    const wave = Math.sin(2 * Math.PI * TERRITORY_GUIDE_BUBBLE_HOPS * t);
    return 1 + TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE * envelope * wave;
}

/** 整块抖动的横向单边幅度（地图像素，与 `TERRITORY_TAP_SHAKE_AMPLITUDE_PX` 同一把尺子）。 */
export const TERRITORY_GUIDE_TILE_OFFSET_PX = 4;

/** 横向抖动的半周期数（`20` ⇒ 1.5s 里 10 个来回 ≈ 6.7Hz，读作"嗡嗡抖"）。 */
export const TERRITORY_GUIDE_TILE_HALF_CYCLES = 20;

/**
 * 随机格整块的**横向**偏移（地图像素，右为正）。
 *
 * 形状与点击抖动同族：`A · sin(π·HALF·t) · (1 − t)`——起手与收尾都恰好 0，
 * 中间越来越小。`HALF` 取偶数 ⇒ `sin(HALF·π) = 0`，收完不需要"补一帧归位"。
 */
export function territoryGuideTileOffsetX(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS) return 0;
    const t = elapsed / TERRITORY_GUIDE_SHAKE_SECONDS;
    const wave = Math.sin(Math.PI * TERRITORY_GUIDE_TILE_HALF_CYCLES * t);
    return TERRITORY_GUIDE_TILE_OFFSET_PX * wave * (1 - t);
}

/**
 * **纵向**偏移（地图像素，上为正）：随机格整块的上下位移、固定宝箱的原地跳，
 * 用的是同一条曲线 —— 都是"连续跳几下、一次比一次低"（3 跳，14 / 10.5 / 7px）。
 *
 * 直接复用 `territoryChestHintBounceOffset`（点击被前置宝箱挡住时那条 1.5s 跳动）：
 * 两种入口跳的是同一只宝箱，用两条曲线会读成"两个不同的东西在跳"。
 * 那个函数自己就处理了非法入参（回 0），这里只做语义收口，不再写一遍。
 */
export function territoryGuideOffsetY(elapsed: number): number {
    return territoryChestHintBounceOffset(elapsed);
}

/** 峰值纵向偏移（第一跳），给用例与调参用。 */
export const TERRITORY_GUIDE_OFFSET_Y_PEAK = territoryChestHintBounceOffset(
    TERRITORY_GUIDE_SHAKE_SECONDS / 6,
);

/**
 * 这一格该用哪种抖动形态；`null` = **不抖**。
 *
 * 需求只列了三种：未通过的关卡（气泡）、未打开的随机格（整块）、未打开的固定宝箱（跳）。
 * **异步据点 / 巡逻野怪 / 初始建筑不抖** —— 用户点名的那几条之外一个都不加
 * （异步据点点开是打玩家，巡逻野怪点开是打野怪，抖它们等于多指了两条路）。
 *
 * 第 117 批加了一档 {@link TERRITORY_HOME_FOCUS_TIER.ActivatableStage}（前置满足、
 * 还没花银币的关卡承载格）⇒ 整块抖。判据全在 `TerritoryHomeFocus` 那一处，
 * 这里只做「档位 → 形态」的翻译，不自己看 `isPrerequisitePending`。
 *
 * 第 154 批再加一档 {@link TERRITORY_HOME_FOCUS_TIER.ActivatableChest}（前置满足、
 * 还没花银币的宝箱格）⇒ {@link TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest}（只跳不抖）。
 * 同样只在 `TerritoryHomeFocus` 判，这里照样只翻译。
 *
 * 档位判据与「进领地镜头落点」完全同源（`territoryHomeFocusTierOf`），
 * 所以「镜头停哪一格」与「哪一格在抖」永远不会分叉。
 */
export function territoryGuideShakeModeOf(
    input: ITerritoryHomeFocusInput,
    cellId: number,
): TERRITORY_GUIDE_SHAKE_MODE | null {
    const tier = territoryHomeFocusTierOf(input, cellId);
    switch (tier) {
        case TERRITORY_HOME_FOCUS_TIER.ActivatableStage:
            return TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile;
        case TERRITORY_HOME_FOCUS_TIER.Stage:
            return TERRITORY_GUIDE_SHAKE_MODE.LevelBubble;
        case TERRITORY_HOME_FOCUS_TIER.RandomCell:
            return TERRITORY_GUIDE_SHAKE_MODE.RandomTile;
        case TERRITORY_HOME_FOCUS_TIER.FixedChest:
            return TERRITORY_GUIDE_SHAKE_MODE.Chest;
        default:
            break;
    }
    // 待激活宝箱（第 154 批）：**不在七档里**（用户那张优先级表不插新档），
    // 只有"前置满足、还没付钱"这一种状态额外给一支「原地跳」。
    // 判据在 `TerritoryHomeFocus.isTerritoryActivatableChest`，这里照样只翻译。
    return isTerritoryActivatableChestCell(input, cellId)
        ? TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest
        : null;
}

/**
 * 「这一格做完了没有」的复核结果（第 104 批）。
 *
 * 用户原话：
 *
 * > 当地块改变状态之后，就不再播放引导抖动动画，切换下一个地块播放，同时自动挪动
 *
 * 两件事必须分开返回：
 *
 * | 字段 | 语义 | 为什么不能合成一个 |
 * | :-- | :-- | :-- |
 * | `keepShaking` | 这一格还要不要继续抖 | **停**必须当场做（让玩家看着已经做完的事继续抖是纯错），不能等演出结束 |
 * | `nextCellId` | 镜头该挪到哪一格 | **挪**要等开箱 / 云散 / 转场演完（`scrollToOffset` 会把那些演出的落点全带走） |
 */
export interface ITerritoryGuideAdvance {
    /** `true` = 还在候选里，**别挪镜头**。形态没变时**尤其不许重起表**（否则动画永远停在第一帧）。 */
    readonly keepShaking: boolean;
    /** 下一个该抖的格；`null` = 不挪（没有目标，或者挑回来的就是这一格）。 */
    readonly nextCellId: number | null;
    /**
     * 这一格**现在**该播的形态；`null` = 停。
     *
     * 第 117 批新增：待激活的关卡格被玩家买下来之后，它仍然是"该抖的那一格"（`keepShaking` 依旧是
     * `true`），但形态要从**整块**换成**编号气泡** —— 页面必须拿这一份和「当前正在播的形态」比，
     * 变了就原地重挂一次（重挂会重起表，那正是这里要的：新形态从第一帧开始）。
     * 只看 `keepShaking` 会一直播着旧的整块抖，而那颗价格 icon 已经换成了编号气泡。
     */
    readonly mode: TERRITORY_GUIDE_SHAKE_MODE | null;
}

/**
 * 「打赢回城」那一趟，镜头在战果格上停多久再去下一格（秒）。
 *
 * 第 104 批：回城本来就该先让玩家看见"这一格打下来了"（收地 / 地皮换色 / 宝箱起飞），
 * 立刻把镜头挪走等于把战果演出掐掉。停 1.2s 刚好盖住那段收地动画。
 *
 * 只作用于 {@link territoryGuideAdvance} 里"从战果格前进"这一条路；
 * 开箱 / 随机格那种"当场就做完"的场景不加延迟（用户当场就想看下一格）。
 */
export const TERRITORY_GUIDE_ADVANCE_HOLD_SECONDS = 1.2;

/**
 * 状态刷新后复核「正在抖的那一格」：还该抖 ⇒ 原样继续（形态可能换代）；不该抖了 ⇒ 立刻停，并给出下一格。
 *
 * 「下一格」直接走 `territoryHomeFocusCell` 的七档（§105）—— 与「进领地的镜头落点」同一个口径，
 * 所以「打完一关之后镜头去哪儿」和「重新进领地会停在哪」永远是同一格，不会出现两套答案。
 *
 * 已经不在抖（`currentCellId === null`）时返回 `{ false, null, null }`：页面据此**什么都不做**，
 * 免得状态每刷新一次就把镜头拽走一次（那正是 §105 明确否掉的「每帧算」）。
 */
export function territoryGuideAdvance(
    input: ITerritoryHomeFocusInput,
    currentCellId: number | null,
): ITerritoryGuideAdvance {
    const current = typeof currentCellId === 'number' && Number.isFinite(currentCellId)
        ? currentCellId
        : null;
    if (current === null) return { keepShaking: false, nextCellId: null, mode: null };
    const mode = territoryGuideShakeModeOf(input, current);
    if (mode !== null) {
        return { keepShaking: true, nextCellId: null, mode };
    }
    const next = territoryHomeFocusCell(input).cellId;
    // 挑回来还是同一格 ⇒ 只停不挪（挪过去只会把玩家刚拖开的镜头再拽回这一格）。
    return { keepShaking: false, nextCellId: next === current ? null : next, mode: null };
}
