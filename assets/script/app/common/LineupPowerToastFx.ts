/**
 * 「战力变化」缎带横幅的纯函数曲线（零 `cc`，可直接被 `tsx --test` 跑）。
 *
 * 用户 2026-12-10 第 181 批：
 * > 「当游戏内养成、卡牌升级、上下阵容 影响到阵容内攻击力数值变化时，在屏幕中间弹出提示框……
 * >   展示 3s……同步播放类似战斗中的边缘呼吸脉冲光线（色系和底框相近，边缘粗细约 5px），
 * >   数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 三条时间轴分开成纯函数，视图只负责「把 fx 写进节点」，掉帧不漂移：
 *   ① 数字滚动 `lineupPowerRollFx`（0.55s，弹跳 + 缓出）；
 *   ② 边缘呼吸 `lineupPowerBreathAlpha`（0.9s 一呼一吸，整段 3s 约三拍）；
 *   ③ 变化值文本 `lineupPowerDeltaText`（空串 = 这条提示不该出现）。
 *
 * 与阵容页顶部那条 `CardLineupPowerFx` **同构但不共用常量**：那边是 24 号字压在页头飘带上、
 * 提示 1.5s 就收；这里是大横幅（字号 34），滚动要更长、弹跳要更大才看得清四位数在滚。
 */

/** 横幅存活时长（秒）：出现 → 数字滚完 → 呼吸走几拍 → 收起。 */
export const LINEUP_POWER_TOAST_SECONDS = 3;

/** 数字滚动 + 弹跳的总时长（秒）。 */
export const LINEUP_POWER_ROLL_SECONDS = 0.55;

/** 数字峰值放大比例（`0.14` = 最大到 1.14 倍）。 */
export const LINEUP_POWER_ROLL_POP = 0.14;

/** 弹跳收窄系数：`0.6` ⇒ 前 60% 完成「起 → 峰 → 落」，后 40% 只在滚数字。 */
const ROLL_POP_SPAN = 0.6;

/** 边缘呼吸一个来回的时长（秒）。 */
export const LINEUP_POWER_BREATH_SECONDS = 0.9;

/** 呼吸最暗时的透明度（0..1）：不压到 0，否则读成「闪断」。 */
export const LINEUP_POWER_BREATH_MIN = 0.28;

/** 边框线宽（设计像素）——用户口径「边缘粗细约 5px」。 */
export const LINEUP_POWER_EDGE_WIDTH = 5;

/** 边框圆角半径（相对横幅高度）：缎带是圆角矩形，取高度 42% 最贴底图轮廓。 */
export const LINEUP_POWER_EDGE_CORNER_RATIO = 0.42;

/** 边框色：与 `zhanli_bg` 的亮橙描边同色系（偏亮一档，压在橙底上才看得见）。 */
export const LINEUP_POWER_EDGE_RGB: readonly [number, number, number] = Object.freeze([255, 190, 78] as const);

/** 底图左侧「星形拳套」占的宽度比例（356×91 的 `zhanli_bg` 约 28%）—— 文字压上去会读不清。 */
export const LINEUP_POWER_ART_SAFE_RATIO = 0.28;

/** 文字块与星形拳套之间至少留的余白（设计像素）。 */
export const LINEUP_POWER_ART_SAFE_PAD = 10;

/**
 * 整行文字块的中心 x（相对横幅中心）。
 *
 * 默认就居中在 `preferredCenter`（横幅正中 = 0）—— 用户 2026-12-10 反馈「文字要相对居中」。
 * 只有文字块左缘越过星形拳套的安全线时，才整体右移到刚好躲开：位数多到 6~7 位也不会压到拳套。
 */
export function lineupPowerTextCenter(blockWidth: number, ribbonWidth: number, preferredCenter = 0): number {
    const width = Number.isFinite(ribbonWidth) && ribbonWidth > 0 ? ribbonWidth : 540;
    const block = Number.isFinite(blockWidth) && blockWidth > 0 ? blockWidth : 0;
    const preferred = Number.isFinite(preferredCenter) ? preferredCenter : 0;
    const safeLeft = -width / 2 + width * LINEUP_POWER_ART_SAFE_RATIO + LINEUP_POWER_ART_SAFE_PAD;
    return Math.max(preferred, safeLeft + block / 2);
}

/** 战力上涨的「+N」字色（亮草绿）。 */
export const LINEUP_POWER_GAIN_RGB: readonly [number, number, number] = Object.freeze([126, 226, 90] as const);

/** 战力下跌的「-N」字色（珊瑚红）。 */
export const LINEUP_POWER_LOSS_RGB: readonly [number, number, number] = Object.freeze([255, 96, 84] as const);

/** 一帧的数字滚动状态。 */
export interface ILineupPowerRollFx {
    /** 数字缩放（`1` = 原大，起止都恒 1）。 */
    readonly scale: number;
    /** 滚动进度 `0..1`（调用方按 `from + (to - from) × ratio` 写文本）。 */
    readonly ratio: number;
}

/** 数字滚动在 elapsed 秒时的状态；null = 已滚完（视图该落定最终值）。 */
export function lineupPowerRollFx(elapsed: number): ILineupPowerRollFx | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= LINEUP_POWER_ROLL_SECONDS) return null;
    const progress = elapsed / LINEUP_POWER_ROLL_SECONDS;
    const pop = Math.sin(Math.PI * Math.min(1, Math.max(0, progress / ROLL_POP_SPAN)));
    return {
        scale: 1 + LINEUP_POWER_ROLL_POP * pop,
        ratio: 1 - (1 - progress) * (1 - progress),
    };
}

/**
 * 边缘呼吸的不透明度（0..1）在 elapsed 秒时的值。
 *
 * 用 `(1 - cos)` 而不是 `sin`：呼吸必须从**最暗**起步 —— 横幅刚弹出那一帧若从最亮起，
 * 会和「出现」这个动作抢注意力，看起来像闪了一下。
 */
export function lineupPowerBreathAlpha(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return LINEUP_POWER_BREATH_MIN;
    const phase = (elapsed / LINEUP_POWER_BREATH_SECONDS) * Math.PI * 2;
    const wave = (1 - Math.cos(phase)) / 2;
    return LINEUP_POWER_BREATH_MIN + (1 - LINEUP_POWER_BREATH_MIN) * wave;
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
