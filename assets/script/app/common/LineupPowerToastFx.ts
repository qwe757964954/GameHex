/**
 * 「战力变化」缎带横幅的纯函数曲线（零 `cc`，可直接被 `tsx --test` 跑）。
 *
 * 用户 2026-12-10 第 181 批：
 * > 「当游戏内养成、卡牌升级、上下阵容 影响到阵容内攻击力数值变化时，在屏幕中间弹出提示框……
 * >   展示 3s……数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 用户 2026-12-14 第 201 批：
 * > 「战力框增加战力的UI数字没有上下居中，需要相对这个红框部分做上下左右居中」
 * > 「外框还有个椭圆矩形的橙色线，删除掉这个橙色线」
 * > 「UI提示弹出有个展开的生成动效」「数字UI放大1.5倍」
 *
 * 用户 2026-12-16 第 259 批（本轮，附参考录屏《何为仙·战力增加特效》）：
 * > 「根据视频战力增加的效果，优化游戏中 攻击力增加变化的提示动画」
 *
 * 参考视频逐帧拆解（30fps，横幅存活约 2.1s）：
 *   ① 0.0~0.15s 缎带整条从小弹到满大，同时一圈放射暖光爆闪、底图偏热，两侧拖出光带；
 *   ② 0.1~0.6s 当前数字**快速跳数**（23→24→25→26→27→28，每步约 0.085s），
 *      每跳一步数字顶一下、背后星芒一亮、数字右侧甩出一条横向亮光带；
 *   ③ 落定时再顶一下（最大一下）+ 一次落定爆闪；
 *   ④ 增加数字「+5」同时从略小弹大定在缎带右上角（视频里始终留在右上，不退场）；
 *   ⑤ 全程缎带上方有橙色火星点缓缓上浮，3s 收尾。
 *
 * 所有函数只吃 `elapsed`（秒，从起播算），不存状态：掉帧、连点重播都不会漂移。
 */

/** 横幅存活时长（秒）：出现 → 爆闪 / 跳数 → 落定 → 停留 → 收起。 */
export const LINEUP_POWER_TOAST_SECONDS = 3;

/** 浮点边界容差：0.42 / 0.42 这类除法会得到 0.9999999999999999，到点判定统一带这个 epsilon。 */
const EDGE_EPS = 1e-9;

/** 弹出：整条横幅从小长到大的时长（秒）。 */
export const LINEUP_POWER_POP_SECONDS = 0.2;

/** 弹出起手的整条比例（`0.42` = 从四成大小弹出来）。 */
export const LINEUP_POWER_POP_FROM = 0.42;

/** 弹出时的淡入时长（秒）：比缩放短，先见轮廓马上变实。 */
export const LINEUP_POWER_POP_FADE_SECONDS = 0.06;

/** `easeOutBack` 的过冲量：弹出到位时先鼓到约 1.13 倍再收回 1。 */
const POP_BACK = 2;

/** 当前数字由透明变实（略晚于横幅弹出）的时长（秒）。 */
export const LINEUP_POWER_POWER_FADE_SECONDS = 0.08;

/** 入场爆闪（缎带后方 `Burst` 放射光）的时长（秒）。 */
export const LINEUP_POWER_BURST_SECONDS = 0.42;

/** 入场爆闪的起止比例。 */
export const LINEUP_POWER_BURST_FROM = 0.55;
export const LINEUP_POWER_BURST_TO = 1.15;

/** 入场爆闪峰值不透明度（0..1）。 */
export const LINEUP_POWER_BURST_PEAK_ALPHA = 0.95;

/** 落定爆闪的时长（秒）。 */
export const LINEUP_POWER_LAND_BURST_SECONDS = 0.32;

/** 落定爆闪峰值不透明度（比入场弱一档）。 */
export const LINEUP_POWER_LAND_BURST_PEAK_ALPHA = 0.7;

/** 当前数字开始快速跳数的时刻（秒）。 */
export const LINEUP_POWER_COUNT_START = 0.1;

/** 跳数步数（固定 5 步，与参考视频 23→28 一致）。 */
export const LINEUP_POWER_COUNT_STEPS = 5;

/** 每一步的时长（秒）。 */
export const LINEUP_POWER_COUNT_STEP_SECONDS = 0.085;

/** 跳数结束时刻（秒）：此后进入落定弹跳。 */
export const LINEUP_POWER_COUNT_END = LINEUP_POWER_COUNT_START
    + LINEUP_POWER_COUNT_STEPS * LINEUP_POWER_COUNT_STEP_SECONDS;

/** 每步数字「顶一下」的放大量（`0.24` = 1 → 1.24 → 1）。 */
export const LINEUP_POWER_COUNT_POP = 0.24;

/** 落定那一下的放大量（比普通一步大）。 */
export const LINEUP_POWER_LAND_POP = 0.36;

/** 落定弹跳的时长（秒）。 */
export const LINEUP_POWER_LAND_PULSE_SECONDS = 0.24;

/** 数字右侧光带（`Streak`）在跳数结束后的拖尾时长（秒）。 */
export const LINEUP_POWER_STREAK_TAIL_SECONDS = 0.18;

/** 增加数字「+N」弹出延迟（秒）：比横幅晚一点，从右上角弹出来。 */
export const LINEUP_POWER_DELTA_DELAY = 0.07;

/** 增加数字弹出时长（秒）。 */
export const LINEUP_POWER_DELTA_POP_SECONDS = 0.24;

/** 增加数字弹出起手比例（`0.35` = 从三成半大小弹起）。 */
export const LINEUP_POWER_DELTA_POP_FROM = 0.35;

/** 增加数字淡化到实色的时长（秒）。 */
export const LINEUP_POWER_DELTA_FADE_SECONDS = 0.08;

/** `easeOutBack` 的过冲量：`+N` 弹出时鼓到约 1.2 倍再落定。 */
const DELTA_BACK = 2.4;

/** 常驻上浮火星的个数（与 prefab 的 `Embers/Ember0..7` 对应）。 */
export const LINEUP_POWER_EMBER_COUNT = 8;

/** 增加数字（`DeltaLabel`）相对 `Ribbon` 中心的位置：右上角，压着缎带上沿（与参考视频一致）。 */
export const LINEUP_POWER_DELTA_ANCHOR_X = 150;
export const LINEUP_POWER_DELTA_ANCHOR_Y = 56;

/** 数字右侧光带起点相对数字右缘的余白（设计像素）。 */
export const LINEUP_POWER_STREAK_GAP = 6;

/** 底图左侧「星形拳套」占的宽度比例（356×91 的 `zhanli_bg` 约 28%）—— 文字压上去会读不清。 */
export const LINEUP_POWER_ART_SAFE_RATIO = 0.28;

/** 文字块与星形拳套之间至少留的余白（设计像素）。 */
export const LINEUP_POWER_ART_SAFE_PAD = 10;
/**
 * 光效层（`Burst` / `Glow` / `Streak` / 火星）整体放大倍数（2026-12-16：用户要求「特效效果放大2倍」）。
 *
 * prefab 里这些节点的 UITransform 尺寸已按 2 倍序列化；本常量只给纯函数里的位移量
 * （火星出生范围 / 上浮高度 / 摆动）同倍率放大，两边必须一致。
 */
export const LINEUP_POWER_FX_SCALE = 2;

/**
 * 底图**可见橙区**的垂直中心（相对 `Ribbon` 中心，设计像素）。
 *
 * `zhanli_bg` 是 356×91 的 PNG，按 1.517 显示成 540×138；但上下各有约 24 png 像素是透明带，
 * 真正看得见的橙区只有 89.5 高、中心落在 −13.65（不是 0）。
 * 换底图必须重测：取 PNG 中列 `alpha > 128` 的首末行，换算成显示坐标取中点。
 */
export const LINEUP_POWER_ART_CENTER_Y = -13.65;

/**
 * 整个横幅 UI 根节点的整体缩放（2026-12-16 用户：「整个UI节点缩小成70%」）。
 *
 * prefab 根节点 `_lscale` 与它同值；`Ribbon` 的缩放每帧由弹出曲线写（0.42→1），
 * 所以整体比例只能挂在根节点上，不能写进 `Ribbon`。
 */
export const LINEUP_POWER_TOAST_UI_SCALE = 0.7;

/**
 * 当前数字**左缘（起点）**的 x（相对横幅中心，设计像素；0=横幅正中，负数偏左）。
 *
 * 2026-12-16 用户（附截图红框圈住数字起点位置）：「数字的起点挪到红框位置」。
 * 截图里红框在橙区中点（67.6）往左约 72.6 ⇒ −5；数字变宽时从这一点往右长，起点不动。
 */
export const LINEUP_POWER_TEXT_START_X = -5;

/**
 * 当前数字块中心 x（相对横幅中心）。
 *
 * 数字**左缘**固定在 `LINEUP_POWER_TEXT_START_X`（+ 手动偏移 `preferredCenter`），
 * 块中心 = 左缘 + 块宽/2；只有长到左缘压住星形拳套安全线（`safeLeft`）时才整体右推。
 * 没绑 / 未就绪时宽按 540，块宽脏值按 0。
 */
export function lineupPowerTextCenter(blockWidth: number, ribbonWidth: number, preferredCenter = 0): number {
    const width = Number.isFinite(ribbonWidth) && ribbonWidth > 0 ? ribbonWidth : 540;
    const block = Number.isFinite(blockWidth) && blockWidth > 0 ? blockWidth : 0;
    const offset = Number.isFinite(preferredCenter) ? preferredCenter : 0;
    const artLeft = -width / 2 + width * LINEUP_POWER_ART_SAFE_RATIO;
    const safeLeft = artLeft + LINEUP_POWER_ART_SAFE_PAD;
    const start = Math.max(LINEUP_POWER_TEXT_START_X + offset, safeLeft);
    return start + block / 2;
}

/** 战力上涨的「+N」字色（亮草绿）。 */
export const LINEUP_POWER_GAIN_RGB: readonly [number, number, number] = Object.freeze([126, 226, 90] as const);

/** 战力下跌的「-N」字色（珊瑚红）。 */
export const LINEUP_POWER_LOSS_RGB: readonly [number, number, number] = Object.freeze([255, 96, 84] as const);

/** 一帧的弹出状态（整条横幅从小到大）。 */
export interface ILineupPowerPopFx {
    /** 整条横幅的等比缩放（起手 `LINEUP_POWER_POP_FROM`，到位 1 附近略过冲后回 1）。 */
    readonly scale: number;
    /** 整条横幅的不透明度 `0..1`。 */
    readonly alpha: number;
}

/**
 * 弹出动效在 elapsed 秒时的状态；null = 已弹到位（视图该落定 1 / 不透明）。
 *
 * 整条 `Ribbon` 一起从四成大小弹到满大（`easeOutBack`，到位时约 1.13 倍轻过冲再收回 1），
 * 同时 0.06s 内快速淡入。文字跟着横幅一起长大。
 */
export function lineupPowerPopFx(elapsed: number): ILineupPowerPopFx | null {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { scale: LINEUP_POWER_POP_FROM, alpha: 0 };
    if (elapsed >= LINEUP_POWER_POP_SECONDS - EDGE_EPS) return null;
    const t = elapsed / LINEUP_POWER_POP_SECONDS;
    const back = t - 1;
    const eased = 1 + (POP_BACK + 1) * back * back * back + POP_BACK * back * back;
    const fade = Math.min(1, Math.max(0, elapsed / LINEUP_POWER_POP_FADE_SECONDS));
    return {
        scale: LINEUP_POWER_POP_FROM + (1 - LINEUP_POWER_POP_FROM) * eased,
        alpha: fade * fade * (3 - 2 * fade),
    };
}

/** 一帧的爆闪状态（Burst 放射光 + 底图加热）。 */
export interface ILineupPowerBurstFx {
    /** 放射光缩放。 */
    readonly scale: number;
    /** 放射光不透明度 `0..1`。 */
    readonly alpha: number;
    /** 底图「烧热」程度 `0..1`（视图按它把 Bg 往暖黄白拉）。 */
    readonly heat: number;
}

/**
 * 入场爆闪（0 ~ `LINEUP_POWER_BURST_SECONDS`）；null = 没在闪。
 * 起手即峰值不透明度，放射光由小炸大并迅速衰减；`heat` 同步衰减用于底图提亮。
 */
export function lineupPowerPopBurstFx(elapsed: number): ILineupPowerBurstFx | null {
    if (!Number.isFinite(elapsed) || elapsed < -EDGE_EPS) return null;
    if (elapsed >= LINEUP_POWER_BURST_SECONDS - EDGE_EPS) return null;
    const p = Math.max(0, elapsed / LINEUP_POWER_BURST_SECONDS);
    const stay = 1 - p;
    return {
        scale: LINEUP_POWER_BURST_FROM + (LINEUP_POWER_BURST_TO - LINEUP_POWER_BURST_FROM) * (1 - stay * stay * stay),
        alpha: LINEUP_POWER_BURST_PEAK_ALPHA * stay * stay,
        heat: stay * stay,
    };
}

/**
 * 落定爆闪（自 `LINEUP_POWER_COUNT_END` 起 `LINEUP_POWER_LAND_BURST_SECONDS`）；null = 没在闪。
 */
export function lineupPowerLandBurstFx(elapsed: number): ILineupPowerBurstFx | null {
    if (!Number.isFinite(elapsed)) return null;
    const t = elapsed - LINEUP_POWER_COUNT_END;
    if (t < -EDGE_EPS || t >= LINEUP_POWER_LAND_BURST_SECONDS - EDGE_EPS) return null;
    const p = Math.max(0, t / LINEUP_POWER_LAND_BURST_SECONDS);
    const stay = 1 - p;
    return {
        scale: 0.8 + 0.28 * (1 - stay * stay),
        alpha: LINEUP_POWER_LAND_BURST_PEAK_ALPHA * stay * stay,
        heat: 0.55 * stay * stay,
    };
}

/** 一帧的「当前数字跳数」状态。 */
export interface ILineupPowerCountFx {
    /** 这一刻该显示的整数（跳数前 = 旧值，跳完 = 最终值）。 */
    readonly value: number;
    /** 当前数字缩放（每步顶一下，落定再顶一下）。 */
    readonly scale: number;
    /** 是否在 5 步跳数窗口内。 */
    readonly counting: boolean;
    /** 当前步下标：-1 未开始，0..4 在跳，5 已落定。 */
    readonly stepIndex: number;
}

/**
 * 当前数字在 elapsed 秒时的跳数与弹跳状态。
 *
 * 0.10s 起分 5 步从 `from` 跳到 `to`（每步 0.085s，直接换成下一个整数并顶到 1.24 倍再收回）；
 * 跳完瞬间换最终值，再做一次幅度更大的落定弹跳（1 → 约 1.3 → 1，0.24s）。
 * 任何时刻只显示整数，不出现中间小数。
 */
export function lineupPowerCountFx(elapsed: number, from: number, to: number): ILineupPowerCountFx {
    const start = Number.isFinite(from) ? Math.round(from) : 0;
    const end = Number.isFinite(to) ? Math.round(to) : start;
    if (!Number.isFinite(elapsed) || elapsed <= LINEUP_POWER_COUNT_START) {
        return { value: start, scale: 1, counting: false, stepIndex: -1 };
    }
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const step = Math.min(LINEUP_POWER_COUNT_STEPS - 1, Math.floor(raw));
        const phase = raw - step;
        const ratio = (step + 1) / LINEUP_POWER_COUNT_STEPS;
        return {
            value: Math.round(start + (end - start) * ratio),
            scale: 1 + LINEUP_POWER_COUNT_POP * Math.sin(Math.PI * phase),
            counting: true,
            stepIndex: step,
        };
    }
    const settled: ILineupPowerCountFx = { value: end, scale: 1, counting: false, stepIndex: LINEUP_POWER_COUNT_STEPS };
    const landElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (landElapsed >= LINEUP_POWER_LAND_PULSE_SECONDS - EDGE_EPS) return settled;
    const q = Math.max(0, landElapsed / LINEUP_POWER_LAND_PULSE_SECONDS);
    return {
        ...settled,
        scale: 1 + LINEUP_POWER_LAND_POP * Math.sin(Math.PI * q) * (1 - 0.35 * q),
    };
}

/** 一帧的数字星芒状态（`Glow`）。 */
export interface ILineupPowerGlowFx {
    /** 星芒不透明度 `0..1`。 */
    readonly alpha: number;
    /** 星芒缩放（0.6 → 1.4 左右炸开）。 */
    readonly scale: number;
}

/**
 * 当前数字背后的星芒：每跳一步亮一下再衰减，落定那一下更亮更大；其余时刻为 0。
 */
export function lineupPowerGlowFx(elapsed: number): ILineupPowerGlowFx {
    if (!Number.isFinite(elapsed) || elapsed < LINEUP_POWER_COUNT_START) return { alpha: 0, scale: 0.6 };
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const phase = raw - Math.floor(raw);
        const fade = 1 - phase;
        return { alpha: 0.9 * fade * fade, scale: 0.6 + 0.8 * phase };
    }
    const landElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (landElapsed >= LINEUP_POWER_LAND_PULSE_SECONDS) return { alpha: 0, scale: 0.75 };
    const q = landElapsed / LINEUP_POWER_LAND_PULSE_SECONDS;
    const fade = 1 - q;
    return { alpha: 0.95 * fade * fade, scale: 0.75 + 0.9 * q };
}

/** 一帧的横向光带状态（`Streak`）。 */
export interface ILineupPowerStreakFx {
    /** 光带不透明度 `0..1`。 */
    readonly alpha: number;
    /** 光带横向缩放：从数字右缘向右甩出去（scaleX 1 对应 prefab 里的 340px 链长）。 */
    readonly scaleX: number;
}

/**
 * 数字右侧的横向亮光带：跳数每一步从很短甩长、应变亮后衰减，下一步重新甩出；
 * 跳完后再拖一小段尾巴；其余时刻不可见。
 */
export function lineupPowerStreakFx(elapsed: number): ILineupPowerStreakFx {
    if (!Number.isFinite(elapsed) || elapsed < LINEUP_POWER_COUNT_START) return { alpha: 0, scaleX: 0.35 };
    if (elapsed < LINEUP_POWER_COUNT_END - EDGE_EPS) {
        const raw = (elapsed - LINEUP_POWER_COUNT_START) / LINEUP_POWER_COUNT_STEP_SECONDS;
        const phase = raw - Math.floor(raw);
        const appear = Math.min(1, phase / 0.18);
        return {
            alpha: appear * (0.95 - 0.55 * phase),
            scaleX: 0.35 + 0.8 * phase,
        };
    }
    const tailElapsed = elapsed - LINEUP_POWER_COUNT_END;
    if (tailElapsed >= LINEUP_POWER_STREAK_TAIL_SECONDS - EDGE_EPS) return { alpha: 0, scaleX: 1.45 };
    const q = Math.max(0, tailElapsed / LINEUP_POWER_STREAK_TAIL_SECONDS);
    const fade = 1 - q;
    return { alpha: 0.4 * fade * fade, scaleX: 1.15 + 0.3 * q };
}

/** 一帧的「增加数字」弹出状态。 */
export interface ILineupPowerDeltaPopFx {
    /** 增加数字缩放（起手 `0.35`，过冲到约 1.2，落定 1）。 */
    readonly scale: number;
    /** 增加数字不透明度 `0..1`。 */
    readonly alpha: number;
}

/**
 * 右上角「+N」的弹出：延迟 0.07s 起手，0.08s 内淡入并快速弹大过冲再落定，之后一直满大实色。
 */
export function lineupPowerDeltaPopFx(elapsed: number): ILineupPowerDeltaPopFx {
    if (!Number.isFinite(elapsed) || elapsed <= LINEUP_POWER_DELTA_DELAY) {
        return { scale: LINEUP_POWER_DELTA_POP_FROM, alpha: 0 };
    }
    const local = elapsed - LINEUP_POWER_DELTA_DELAY;
    const alpha = Math.min(1, local / LINEUP_POWER_DELTA_FADE_SECONDS);
    if (local >= LINEUP_POWER_DELTA_POP_SECONDS - EDGE_EPS) return { scale: 1, alpha: 1 };
    const t = local / LINEUP_POWER_DELTA_POP_SECONDS;
    const back = t - 1;
    const eased = 1 + (DELTA_BACK + 1) * back * back * back + DELTA_BACK * back * back;
    return { scale: LINEUP_POWER_DELTA_POP_FROM + (1 - LINEUP_POWER_DELTA_POP_FROM) * eased, alpha };
}

/** 一帧的火星状态（相对 `Ribbon` 中心的坐标）。 */
export interface ILineupPowerEmberFx {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly alpha: number;
}

/** 确定性伪随机（同一 index 每次调用返回同一个 0..1 值，不依赖 `Math.random`）。 */
function emberUnit(index: number, salt: number): number {
    const raw = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return raw - Math.floor(raw);
}

/**
 * 第 `index` 颗火星在 elapsed 秒时的位置 / 缩放 / 不透明度。
 *
 * 8 颗各走一条固定循环（周期 1.15~1.65s，错开相位）：从缎带内部随机 x 出发，
 * 向上飘（放大 2 倍后 76~200px）、左右轻摆，中段最亮、两端淡出；起播 0.25s 内整体渐显。
 * 坐标位移统一乘 `LINEUP_POWER_FX_SCALE`（prefab 里 Ember 节点尺寸已同步 ×2）。
 */
export function lineupPowerEmberFx(elapsed: number, index: number): ILineupPowerEmberFx {
    const slot = Number.isFinite(index) ? Math.abs(Math.floor(index)) % LINEUP_POWER_EMBER_COUNT : 0;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { x: 0, y: 0, scale: 0, alpha: 0 };
    const cycle = 1.15 + 0.5 * emberUnit(slot, 1);
    const offset = emberUnit(slot, 2) * cycle;
    const local = (elapsed + offset) % cycle;
    const u = local / cycle;
    const spawnX = (-190 + 420 * emberUnit(slot, 3)) * LINEUP_POWER_FX_SCALE;
    const drift = (emberUnit(slot, 4) * 2 - 1) * 28 * LINEUP_POWER_FX_SCALE;
    const rise = (38 + 62 * emberUnit(slot, 5)) * LINEUP_POWER_FX_SCALE;
    const spawnY = (-34 + 34 * emberUnit(slot, 6)) * LINEUP_POWER_FX_SCALE;
    const appear = Math.min(1, u / 0.12);
    const fade = Math.min(1, (1 - u) / 0.45);
    const entrance = Math.min(1, elapsed / 0.25);
    return {
        x: spawnX + drift * u + Math.sin(u * Math.PI * 2 + slot) * 4 * LINEUP_POWER_FX_SCALE,
        y: spawnY + rise * (u ** 0.85),
        scale: 0.55 + 0.65 * emberUnit(slot, 7),
        alpha: appear * fade * 0.95 * entrance,
    };
}

/**
 * 变化值文本：涨 `+402`、跌 `-402`、没变化返回空串（空串 = 这条横幅不该出现）。
 *
 * 用绝对差值，别指望调用方先取绝对值 —— 漏一次就会出现 `+-402`。
 */
export function lineupPowerDeltaText(delta: number): string {
    if (!Number.isFinite(delta)) return '';
    const rounded = Math.round(Math.abs(delta));
    if (rounded === 0) return '';
    return `${delta > 0 ? '+' : '-'}${rounded}`;
}

/** 变化值的字色（RGB），`delta >= 0` 取绿。 */
export function lineupPowerDeltaRgb(delta: number): readonly [number, number, number] {
    return delta >= 0 ? LINEUP_POWER_GAIN_RGB : LINEUP_POWER_LOSS_RGB;
}
