/** ZCGame 手绘 UI 风格主题：配色 / 面板 / 字体常量，集中管理便于换肤。*/

import { Color } from 'cc';
import type { ZCFaction } from '../model/ZCMapConfig';
import { ZC_MONSTER_TINTS } from '../model/ZCMonsterPresentation';
import type { ZCFloatTextKind } from '../model/ZCGameTypes';
import type { ZCGuideReward } from '../model/ZCGuideConfig';

/** 配色（语义用途）。*/
export const ZC_CLIENT_COLORS = Object.freeze({
    ink: Object.freeze(new Color(18, 28, 40, 255)),
    ice: Object.freeze(new Color(218, 235, 244, 255)),
    // 领地填充在 ZCHexView 中统一使用 60% 透明度；同色外轮廓保持 100%。
    player: Object.freeze(new Color(126, 130, 255, 255)),       // #7e82ff
    playerEdge: Object.freeze(new Color(126, 130, 255, 255)),
    enemy: Object.freeze(new Color(251, 73, 105, 255)),         // #fb4969
    enemyEdge: Object.freeze(new Color(251, 73, 105, 255)),
    enemy2: Object.freeze(new Color(251, 204, 73, 255)),        // #fbcc49（3号）
    enemy2Edge: Object.freeze(new Color(251, 204, 73, 255)),
    enemy3: Object.freeze(new Color(189, 73, 251, 255)),        // #bd49fb（4号）
    enemy3Edge: Object.freeze(new Color(189, 73, 251, 255)),
    neutral: Object.freeze(new Color(196, 218, 229, 255)),
    ruins: Object.freeze(new Color(94, 101, 108, 255)),
    paper: Object.freeze(new Color(248, 244, 226, 255)),
    gold: Object.freeze(new Color(255, 198, 45, 255)),
    /**
     * 开局「点击金矿」提示描边（2026-10-26 用户口径「换成绿色，更显眼」）。
     *
     * 原来用 `gold`：金线画在中立格的土黄底上属于同色系，几乎看不出来。绿色在中立土黄底与
     * 己方紫色领地上都跳得出来，是这套配色里唯一两个背景都高对比的色相。
    */
    hint: Object.freeze(new Color(62, 227, 111, 255)),          // #3EE36F
    white: Object.freeze(new Color(255, 255, 255, 255)),
    muted: Object.freeze(new Color(173, 192, 202, 255)),
} as const);

/**
 * 已被击杀的玩家：HUD 左侧玩家行的头像（连同席位圆盘）压黑色（2026-10-27 需求）。
 *
 * 走 `Sprite.color` 相乘：保留头像原画的明暗与轮廓，只把整体压黑 —— 与单位「阵亡色」
 * （`ZCUnitView.UNIT_DEAD_TINT`）同一套机制，不是盖一层半透明黑块（那会同时把圆盘的
 * 席位色洗成灰，且要多挂一个节点/图）。
 *
 * 取值 ~0.28（72/255）：再深就看不出是哪个头像了；名字仍按 `zcFactionColor(owner)` 上色，
 * 所以「这是谁」这条信息不会丢。想调深浅只改这一处。
*/
export const ZC_HUD_DEAD_AVATAR_TINT = Object.freeze(new Color(72, 72, 72, 255));

/** 多人席位填充色（含 neutral 中立色）；穷举阵营，新增席位时编译报错。*/
const FACTION_COLOR_BY_FACTION: Readonly<Record<ZCFaction, Color>> = {
    player: ZC_CLIENT_COLORS.player,
    enemy: ZC_CLIENT_COLORS.enemy,
    enemy2: ZC_CLIENT_COLORS.enemy2,
    enemy3: ZC_CLIENT_COLORS.enemy3,
    neutral: ZC_CLIENT_COLORS.neutral,
};

/** 多人席位色；neutral 走中立色。*/
export function zcFactionColor(owner: ZCFaction): Color {
    return FACTION_COLOR_BY_FACTION[owner];
}

/** 「离灰度」倍数：越大越饱和。1 = 原样。*/
const ZC_DEEP_SATURATION = 1.45;
/**
 * 饱和度拉高之后再整体压暗的比例，制造「更深」的观感。
 *
 * 2026-10-16 反馈「铺场动画的颜色要偏亮」：`0.78 → 0.90`。
 * 压暗是 row8 要的「更深」，但 0.78 在整盘大色块上读起来偏闷；0.9 让每个阵营统一亮约 15%
 * （实测：我方 `#5c61c7 → #6a70e6`、敌方 `#c72549 → #e62b54`、3 号 `#c79f0b → #e6b80d`、
 * 4 号 `#a926c7 → #c32be6`、中立 `#93acb8 → #aac6d5`）。
 *
 * 上界不是 1：回正段是「深色 → 阵营当前色」，取到 1 就等于两端同色，
 * 回正这一段（以及它的方向）就看不见了。0.9 留了约 10% 的明度差，回正仍然读得出来。
 * 想再亮就往 0.95 试，别越过 1。
*/
export const ZC_DEEP_DARKEN = 0.9;

/**
 * 同色相的深饱和版阵营色 —— 结算扫场铺底色用（需求 2026-10-15 row8 原文：
 * 「用和阵营颜色一致，但饱和度更深的颜色填充格子」）。
 *
 * 纯 RGB 的「离灰更远 + 整体压暗」两步，不碰 HSV：
 * - 先用 `lum = 0.299r + 0.587g + 0.114b` 取亮度，把每个通道推离亮度 ⇒ 饱和度↑；
 * - 再整体乘 `ZC_DEEP_DARKEN` ⇒ 明度↓（"更深"）。
 *
 * 为什么不用 `Color.toHSV()`：这条曲线要在没有引擎、没有 `cc` 的纯函数用例里被逐点断言
 * （`tests/helpers` 的 `Color` 桩没有 HSV 接口），而且引擎那套 `h∈[0,360]` 的往返换算在
 * 灰度像素上会丢色相。两步整数算式没有这些边角。
 *
 * 实测（`ZC_CLIENT_COLORS`，可直接对着 `sweepFill` 的 `mix = 0` 验，按当前 `ZC_DEEP_DARKEN = 0.9`）：
 * 我方 #7e82ff → #6a70e6（更浓的靛蓝）、敌方 #fb4969 → #e62b54（更实的砖红）、
 * 3 号 #fbcc49 → #e6b80d（更沉的金黄）、4 号 #bd49fb → #c32be6（更深的紫）、
 * 中立 #c4dae5 → #aac6d5（更实的石板灰）。
*/
export function zcDeepFactionColor(owner: ZCFaction, alpha = 255): Color {
    const base = zcFactionColor(owner);
    const lum = 0.299 * base.r + 0.587 * base.g + 0.114 * base.b;
    const deepen = (channel: number): number => {
        //  顺序不能反：先夹再压暗。拉饱和会把已到顶的通道推过 255（#7e82ff 的蓝 = 305），
        // 先夹掉才是「同色相更饱和」，先压暗则会把那段溢出流成一个偏色的中间值
        //（238 而不是 199），观感上会往蓝紫跑。
        const saturated = Math.max(0, Math.min(255, lum + (channel - lum) * ZC_DEEP_SATURATION));
        return Math.max(0, Math.min(255, Math.round(saturated * ZC_DEEP_DARKEN)));
    };
    return new Color(deepen(base.r), deepen(base.g), deepen(base.b), alpha);
}

/**
 * 废墟地块往「废墟灰」里混的比例（`0` = 完全用阵营色、`1` = 完全用 `ZC_CLIENT_COLORS.ruins`）。
 *
 * 需求 2026-10-29 原话：「战斗中形成废墟后，废墟的地块颜色需要和归属玩家的一致」。
 * 要同时满足两件事 —— 1.一眼看出这是谁的地；2.一眼看出这格已经废了。
 * 纯阵营色（0）会跟旁边完好的领地完全分不开，纯灰（1）就是原来的 bug（拆谁的地都变同一块灰）。
 * 0.45 实测：我方 `#7e82ff → #7075bd`（还是那股靛蓝，但压暗发了灰）、
 * 敌方 `#fb4969 → #b4566a`、3 号 `#fbcc49 → #b0a05a`、4 号 `#bd49fb → #8f56bd`。
 * 想更醒目就往小调，想更"死"就往大调 —— 只改这一处。
*/
export const ZC_RUINS_GRAY_MIX = 0.45;

/**
 * 废墟地块的底色：归属方的阵营色往废墟灰里混（需求 2026-10-29）。
 *
 * 为什么要单独一个函数而不是在 `ZCHexView` 里现算：这条混合要能被没有引擎的纯函数
 * 用例逐点断言（同 `zcDeepFactionColor` / `zcTowardWhite` 的理由），而且它是「废墟长什么样」
 * 的唯一定义 —— 塞进视图里，下一个画废墟的地方（小地图 / 别的模式）就会各写一份灰。
 *
 * `neutral` 没有阵营色可混（`zcFactionColor('neutral')` 是浅石板色，混出来比灰还亮、
 * 反倒像"崭新"），所以原样返回废墟灰 —— 中立废墟就是"没有归属的废墟"。
 *
 * `alpha` 只做透传：透明度的语义是「这格是不是领地」，由视图按自己的口径给
 * （`ZCHexView.TERRITORY_FILL_ALPHA`），不在这里写死。
*/
export function zcRuinsFactionColor(owner: ZCFaction, alpha = 255): Color {
    const ruins = ZC_CLIENT_COLORS.ruins;
    if (owner === 'neutral') return new Color(ruins.r, ruins.g, ruins.b, alpha);
    const base = zcFactionColor(owner);
    const k = Math.min(1, Math.max(0, ZC_RUINS_GRAY_MIX));
    const mix = (channel: number, gray: number): number => Math.round(channel + (gray - channel) * k);
    return new Color(mix(base.r, ruins.r), mix(base.g, ruins.g), mix(base.b, ruins.b), alpha);
}

/**
 * 把任意颜色往白里偏 `amount`（`0` = 原样、`1` = 纯白）—— 结算扫场铺场时的闪烁用
 * （需求 2026-10-16：「颜色在同色系偏白色的范围内快速变化」）。
 *
 * 逐通道线性插值到 255，纯 RGB、不碰 HSV（理由同 `zcDeepFactionColor`：要在没有引擎的
 * 纯函数用例里逐点断言，而且 HSV 往返在灰度像素上会丢色相）。
 *
 * 往白里偏天然保持色相（每个通道都朝同一个终点走，通道间的大小关系与比例不变），
 * 所以偏出来的一定是「同色系偏白」而不是「另一个颜色」—— 这正是需求要的观感。
 *
 * `alpha` 原样带过：闪烁只改颜色不改透明度（透明度是「这一格是领地还是中立」的语义，
 * 不该跟着闪）。
*/
export function zcTowardWhite(color: Color, amount: number): Color {
    if (!(amount > 0)) return new Color(color.r, color.g, color.b, color.a);
    const k = Math.min(1, amount);
    const mix = (channel: number): number => Math.round(channel + (255 - channel) * k);
    return new Color(mix(color.r), mix(color.g), mix(color.b), color.a);
}

/** 领地填充统一透明度（ZCHexView 与阻塞格红调共用）。*/
export const ZC_TERRITORY_FILL_ALPHA = 150;

/** 飘字配色（冻结单一真源）。*/
export const ZC_FLOAT_TEXT_COLORS = Object.freeze({
    normalDamage: Object.freeze(new Color(255, 255, 255, 255)),
    playerLoss: Object.freeze(new Color(255, 72, 62, 255)),
    heal: Object.freeze(new Color(91, 255, 49, 255)),
    resisted: Object.freeze(new Color(150, 150, 150, 255)),
    execute: Object.freeze(new Color(255, 105, 72, 255)),
    miss: Object.freeze(new Color(120, 205, 255, 255)),
    gold: Object.freeze(new Color(255, 198, 45, 255)),
    /** 神器（69001 希瓦的守护）飘字色 `#4495df`。*/
    artifact: Object.freeze(new Color(0x44, 0x95, 0xdf, 255)),
} as const);

/** 飘字按 kind 映射的复用表（不涵盖 dynamic tint 帧插值）。*/
export const ZC_FLOAT_TEXT_COLOR_BY_KIND: Readonly<Record<ZCFloatTextKind, Color>> = Object.freeze({
    damage: ZC_FLOAT_TEXT_COLORS.normalDamage,
    critical: ZC_FLOAT_TEXT_COLORS.normalDamage,
    heal: ZC_FLOAT_TEXT_COLORS.heal,
    restraint: ZC_FLOAT_TEXT_COLORS.normalDamage,
    resisted: ZC_FLOAT_TEXT_COLORS.resisted,
    execute: ZC_FLOAT_TEXT_COLORS.execute,
    miss: ZC_FLOAT_TEXT_COLORS.miss,
    artifact: ZC_FLOAT_TEXT_COLORS.artifact,
    gold: ZC_FLOAT_TEXT_COLORS.gold,
    goldincome: ZC_FLOAT_TEXT_COLORS.gold,
});

/** 棋盘轮廓 / 中立格线配色。*/
export const ZC_OUTLINE_COLORS = Object.freeze({
    selectedHex: Object.freeze(new Color(255, 235, 150, 255)),
    neutralGrid: Object.freeze(new Color(90, 55, 30, 110)),
} as const);

/** 自选主城选点 HUD 配色。*/
export const ZC_SPAWN_SELECTION_COLORS = Object.freeze({
    white: ZC_CLIENT_COLORS.white,
    urgent: Object.freeze(new Color(235, 92, 92, 255)),
    confirmReady: ZC_CLIENT_COLORS.white,
    confirmInvalid: Object.freeze(new Color(176, 96, 96, 255)),
    confirmIdle: Object.freeze(new Color(128, 136, 150, 255)),
} as const);

/** 战斗指南条目的文字与稀有度配色。*/
export const ZC_GUIDE_INK_COLOR = Object.freeze(new Color(87, 46, 35, 255));
export const ZC_GUIDE_RARITY_COLORS: Readonly<Record<ZCGuideReward['rarity'], Color>> = Object.freeze({
    empty: ZC_GUIDE_INK_COLOR,
    green: Object.freeze(new Color(74, 143, 34, 255)),
    blue: Object.freeze(new Color(42, 111, 184, 255)),
    purple: Object.freeze(new Color(139, 63, 196, 255)),
    gold: Object.freeze(new Color(229, 115, 3, 255)),
});

/** 野怪集火与状态配色（数值真源仍在 `model/ZCMonsterPresentation`）。*/
export const ZC_MONSTER_FOCUS_COLORS = Object.freeze({
    locked: Object.freeze(new Color(130, 140, 150)),
    focus: Object.freeze(new Color(45, 120, 225)),
    cancel: Object.freeze(new Color(235, 145, 55)),
    dimTint: Object.freeze(new Color(140, 146, 158, 255)),
} as const);

export const ZC_MONSTER_TINT_STATES = Object.freeze({
    sleep: Object.freeze(new Color(
        ZC_MONSTER_TINTS.sleep.r, ZC_MONSTER_TINTS.sleep.g, ZC_MONSTER_TINTS.sleep.b, ZC_MONSTER_TINTS.sleep.a,
    )),
    awake: Object.freeze(new Color(
        ZC_MONSTER_TINTS.awake.r, ZC_MONSTER_TINTS.awake.g, ZC_MONSTER_TINTS.awake.b, ZC_MONSTER_TINTS.awake.a,
    )),
} as const);

export const ZC_GATE_COOLDOWN_TINT = Object.freeze(new Color(105, 105, 105, 255));

/** 地块脉冲按品阶着色（0/1 绿，2 蓝，3 紫，4 金）。*/
const ZC_PULSE_TINT_GREEN = Object.freeze(new Color(90, 226, 138, 255));
export const ZC_HEX_PULSE_TINTS: readonly Color[] = Object.freeze([
    ZC_PULSE_TINT_GREEN,
    ZC_PULSE_TINT_GREEN,
    Object.freeze(new Color(72, 148, 255, 255)),
    Object.freeze(new Color(178, 108, 255, 255)),
    Object.freeze(new Color(255, 196, 60, 255)),
]);

/** 棋盘格 UI 静态配色。*/
export const ZC_HEX_UI_COLORS = Object.freeze({
    spawnBaseNeighborFill: Object.freeze(new Color(0x1D, 0x24, 0xC8, 170)),
    insufficientGold: Object.freeze(new Color(255, 91, 91, 255)),
    enemyBuilding: Object.freeze(new Color(255, 175, 175, 255)),
    resourceResolved: Object.freeze(new Color(87, 220, 132, 255)),
    blockedFill: Object.freeze(new Color(255, 148, 148, ZC_TERRITORY_FILL_ALPHA)),
    unconfirmedHq: Object.freeze(new Color(255, 255, 255, 205)),
} as const);

/** 特效 / 单位 / 结算面板静态复用配色。*/
export const ZC_EFFECT_COLORS = Object.freeze({
    cardRevealName: ZC_CLIENT_COLORS.white,
    beamFallback: Object.freeze(new Color(150, 240, 255)),
    genericHitStroke: Object.freeze(new Color(255, 248, 216, 230)),
    neutralRewardLabel: Object.freeze(new Color(255, 205, 90, 255)),
    damageTrail: ZC_CLIENT_COLORS.white,
    unitDeadTint: Object.freeze(new Color(135, 135, 135, 190)),
    otherPlayerTint: Object.freeze(new Color(0x82, 0x82, 0x82, 255)),
    idleSeat: Object.freeze(new Color(120, 122, 128, 255)),
    goldDenyLabel: Object.freeze(new Color(255, 91, 91, 255)),
} as const);


