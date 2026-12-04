/** ZCGame 手绘 UI 风格主题：配色 / 面板 / 字体常量，集中管理便于换肤。*/

import { Color } from 'cc';
import type { ZCFaction } from '../model/ZCMapConfig';
import { ZC_MONSTER_TINTS, ZCMonsterTintState } from '../model/ZCMonsterPresentation';
import { ZCCombatFloatTextKind, ZCExtraFloatTextKind, type ZCFloatTextKind } from '../model/ZCGameTypes';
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
 * 开局「点击金矿」提示描边（口径「换成绿色，更显眼」）。
     *
     * 原来用 `gold`：金线画在中立格的土黄底上属于同色系，几乎看不出来。绿色在中立土黄底与
     * 己方紫色领地上都跳得出来，是这套配色里唯一两个背景都高对比的色相。
    */
    hint: Object.freeze(new Color(62, 227, 111, 255)),          // #3EE36F
    white: Object.freeze(new Color(255, 255, 255, 255)),
    muted: Object.freeze(new Color(173, 192, 202, 255)),
} as const);

/**
 * 已被击杀的玩家：HUD 左侧玩家行的头像（连同席位圆盘）压黑色。
 * 走 `Sprite.color` 相乘：保留头像原画的明暗与轮廓，只把整体压黑 —— 与单位「阵亡色」
 * 同一套机制，不是盖一层半透明黑块（那会把圆盘席位色也洗成灰）。
 * 取 ~0.28（72/255）：再深就看不出是哪个头像；名字仍按 `zcFactionColor(owner)` 上色，信息不丢。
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
 * 饱和度拉高之后再整体压暗的比例，制造「更深」的观感（`0.78 → 0.90`，每个阵营统一亮约 15%）。
 * 上界不是 1：回正段是「深色 → 阵营当前色」，取到 1 两端同色，回正这一段就看不见了；0.9 留了约 10% 明度差。
 * 想再亮往 0.95 试，别越过 1。
 */
export const ZC_DEEP_DARKEN = 0.9;

/**
 * 同色相的深饱和版阵营色 —— 结算扫场铺底色用（需求：「和阵营颜色一致，但饱和度更深」）。
 * 纯 RGB 两步、不碰 HSV：先用 `lum = 0.299r + 0.587g + 0.114b` 把每通道推离亮度，再整体乘 `ZC_DEEP_DARKEN`。
 * 不用 `Color.toHSV()`：要在没有引擎的纯函数用例里逐点断言（`Color` 桩没有 HSV 接口），且 `h∈[0,360]` 往返在灰度上会丢色相。
 * 实测（`ZC_DEEP_DARKEN = 0.9`）：#7e82ff→#6a70e6、#fb4969→#e62b54、#fbcc49→#e6b80d、#bd49fb→#c32be6、#c4dae5→#aac6d5。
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
 * 废墟地块往「废墟灰」里混的比例（`0` = 完全阵营色、`1` = 完全 `ZC_CLIENT_COLORS.ruins`）。
 * 需求：「形成废墟后，废墟的地块颜色需要和归属玩家一致」—— 要同时满足「一眼看出是谁的地」
 * 与「一眼看出这格废了」。纯阵营色（0）跟完好领地分不开，纯灰（1）就是原来的 bug。
 * 0.45 实测：我方 #7e82ff→#7075bd、敌方 #fb4969→#b4566a、3 号 #fbcc49→#b0a05a、4 号 #bd49fb→#8f56bd。
 */
export const ZC_RUINS_GRAY_MIX = 0.45;

/**
 * 废墟地块的底色：归属方的阵营色往废墟灰里混，是「废墟长什么样」的唯一定义（塞进视图就会各写一份灰）。
 * 单独一个函数是为了能被没有引擎的纯函数用例逐点断言。
 * `neutral` 没有阵营色可混（浅石板色混出来比灰还亮），原样返回废墟灰。
 * `alpha` 只做透传：透明度语义是「这格是不是领地」，由视图按自己的口径给。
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
 * 把任意颜色往白里偏 `amount`（`0` = 原样、`1` = 纯白）—— 结算铺场闪烁用。
 * 逐通道线性插值到 255，纯 RGB、不碰 HSV（理由同 `zcDeepFactionColor`：纯函数用例逐点断言）。
 * 往白里偏天然保持色相（每通道朝同一终点走，通道间比例不变），所以一定是「同色系偏白」。
 * `alpha` 原样带过：闪烁只改颜色，透明度是「这一格是领地还是中立」的语义，不该跟着闪。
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
    [ZCCombatFloatTextKind.Damage]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCCombatFloatTextKind.Critical]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCExtraFloatTextKind.Heal]: ZC_FLOAT_TEXT_COLORS.heal,
    [ZCCombatFloatTextKind.Restraint]: ZC_FLOAT_TEXT_COLORS.normalDamage,
    [ZCCombatFloatTextKind.Resisted]: ZC_FLOAT_TEXT_COLORS.resisted,
    [ZCCombatFloatTextKind.Execute]: ZC_FLOAT_TEXT_COLORS.execute,
    [ZCExtraFloatTextKind.Miss]: ZC_FLOAT_TEXT_COLORS.miss,
    [ZCCombatFloatTextKind.Artifact]: ZC_FLOAT_TEXT_COLORS.artifact,
    [ZCExtraFloatTextKind.Gold]: ZC_FLOAT_TEXT_COLORS.gold,
    [ZCExtraFloatTextKind.GoldIncome]: ZC_FLOAT_TEXT_COLORS.gold,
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
const ZC_GUIDE_INK_COLOR = Object.freeze(new Color(87, 46, 35, 255));
export const ZC_GUIDE_RARITY_COLORS: Readonly<Record<ZCGuideReward['rarity'], Color>> = Object.freeze({
    0: ZC_GUIDE_INK_COLOR,
    1: Object.freeze(new Color(74, 143, 34, 255)),
    2: Object.freeze(new Color(42, 111, 184, 255)),
    3: Object.freeze(new Color(139, 63, 196, 255)),
    4: Object.freeze(new Color(229, 115, 3, 255)),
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
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].r,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].g,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].b,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Sleep].a,
    )),
    awake: Object.freeze(new Color(
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].r,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].g,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].b,
        ZC_MONSTER_TINTS[ZCMonsterTintState.Awake].a,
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


