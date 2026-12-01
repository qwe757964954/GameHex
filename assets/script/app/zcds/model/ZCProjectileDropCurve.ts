/**
 * 区域洒弹表现曲线纯函数计算（无 Cocos 依赖）。
 *
 * 按单位名单分流两种纯表现通道（不改变区域判定坐标与伤害结算）：
 * ZC_BULLET_DROP_UNITS 为区域上方垂直下落（杰克藕、急冻瓜）；
 * ZC_BULLET_FLY_UNITS 为从施法者飞向区域圆心（篮球天才）。
 */

/**
 * 使用区域上方垂直下落表现的单位名单（杰克藕、急冻瓜）。
 */
export const ZC_BULLET_DROP_UNITS: readonly string[] = Object.freeze(['68008', '68024']);

/**
 * 垂直下落的起始竖直高度（屏幕像素），加在视图投影之后，仅作用于表现位置。
 */
export const ZC_BULLET_DROP_HEIGHT_PX = 84;

/** 这个单位要不要「从上方落下」；不在名单里返回 0（= 保持原地播，存量逐字不变）。*/
export function zcBulletDropHeightOf(unitId: string | null | undefined): number {
    if (unitId == null || !ZC_BULLET_DROP_UNITS.includes(unitId)) return 0;
    return ZC_BULLET_DROP_HEIGHT_PX;
}

/**
 * 计算指定播放进度的竖直偏移（height 乘以 1 减 progress，落地归 0）。
 * 越界或非有限进度统一钳制到 [0, 1]。
 */
export function zcBulletDropOffsetPx(heightPx: number, progress: number): number {
    if (!(heightPx > 0) || !Number.isFinite(heightPx)) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
    return heightPx * (1 - p);
}

/* 飞入段 */

/**
 * 使用从施法者飞向区域圆心表现的单位名单（篮球天才）。
 *
 * 仅插值表现位置，区域判定坐标与第一波伤害结算时机保持在目标坐标不变。
 */
export const ZC_BULLET_FLY_UNITS: readonly string[] = Object.freeze(['68030']);

/**
 * 飞入段的世界移动速度（世界像素每秒），用于换算飞行表现时长。
 */
const ZC_BULLET_FLY_SPEED = 600;

/**
 * 飞入段时长夹取范围（秒）。
 *
 * 下限 0.15：贴脸时也别一帧到位（`0.02s` 看起来就是「直接出现在那」）；
 * 上限 0.55：远距离也别飞太久，区域寿命只有 3 秒，飞太长得占掉三分之一。
 */
export const ZC_BULLET_FLY_MIN_SECONDS = 0.15;
export const ZC_BULLET_FLY_MAX_SECONDS = 0.55;

/**
 * 飞入段的抛物线峰高（屏幕像素），加在视图投影之后沿屏幕竖直方向抬升。
 */
export const ZC_BULLET_FLY_ARC_PX = 92;

/** 判断单位区域表现是否从施法者坐标飞入；不在名单内返回 0。*/
export function zcBulletFlySecondsFor(unitId: string | null | undefined, distance: number): number {
    if (unitId == null || !ZC_BULLET_FLY_UNITS.includes(unitId)) return 0;
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
    const raw = d / ZC_BULLET_FLY_SPEED;
    if (!Number.isFinite(raw)) return ZC_BULLET_FLY_MIN_SECONDS;
    return Math.min(ZC_BULLET_FLY_MAX_SECONDS, Math.max(ZC_BULLET_FLY_MIN_SECONDS, raw));
}

/** 这个单位的飞入弧线峰高；不在名单里返回 0（= 直线飞，不加抬升）。*/
export function zcBulletFlyArcPx(unitId: string | null | undefined): number {
    return unitId != null && ZC_BULLET_FLY_UNITS.includes(unitId) ? ZC_BULLET_FLY_ARC_PX : 0;
}

/**
 * 飞入进度 `[0, 1]`：`elapsed` 秒经过 `seconds` 秒后到 1（之后一直停在 1 = 钉在圆心）。
 *
 * 非数字 / 非正时长一律退 1（= 已经落地），避免 `NaN` 泄进插值。
 */
export function zcBulletFlyProgress(elapsed: number, seconds: number): number {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return 1;
    const t = Number.isFinite(elapsed) ? elapsed : seconds;
    return Math.max(0, Math.min(1, t / seconds));
}

/**
 * 飞入段的抛物线竖直抬升（arc 乘以 4p 乘以 1 减 p），用于一维峰高基准计算。
 */
export function zcBulletFlyArcOffsetPx(arcPx: number, progress: number): number {
    if (!(arcPx > 0) || !Number.isFinite(arcPx)) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
    return arcPx * 4 * p * (1 - p);
}

/* 弹道雨 */

/**
 * 弹道雨纯表现计算：从施法者发射多颗子弹，沿二次贝塞尔曲线落向区域内散布点。
 *
 * 使用独立的表现落点 flyToX 与 flyToY，不改动区域判定圆心 to 与伤害结算逻辑。
 * 控制点取起终点连线中点加上 (2 乘以 sway, 2 乘以 arc)，保证进度 0.5 处偏移等于 (sway, arc)。
 */
/**
 * 弹道雨适用的技能通道，按单位与通道共同分流（避免影响同单位其他技能）。
 */
export type ZCBulletRainChannel = 'strike' | 'aura' | 'zone';

export interface ZCBulletRainStyle {
    /** 这份口径作用在哪几条通道上（见 {@link ZCBulletRainChannel}）。 */
    channels: readonly ZCBulletRainChannel[];
    /**
     * 每次技能发射的子弹数量基准值。
     * strike 通道优先读取配表 strikeCount，其余通道读取本配置。
     */
    count: number;
    /** 弧线峰高（屏幕像素）：控制点竖直偏移的一半，各颗子弹在此基准上浮动。*/
    arcPx: number;
    /** 单侧最大横向摆动（屏幕 px）：按颗序号摊开 + 确定性抖动，让同批弹道不重叠且各不相同。 */
    swayPx: number;
    /** 落点散布半径与区域半径的比值；1 表示覆盖整圆，大于 1 会超出区域边界。*/
    spreadRatio: number;
    /** 子弹姿态是否跟着弹道转（`true`）还是固定用事件 `angleDegrees`（`false`）。 */
    faceAlongPath: boolean;
    /**
     * 命中特效预制体路径：子弹抵达表现落点消失后在原地播放该受击特效。
     */
    impactPrefabPath: string;
    /** 命中特效播放时长（秒），需与预制体序列帧时长匹配。*/
    impactSeconds: number;
}

/**
 * 弹道雨单位配置表（杰克藕戈壁箭雨、急冻瓜冰山陨落、篮球天才篮球火）。
 */
export const ZC_BULLET_RAIN_UNITS: Readonly<Record<string, ZCBulletRainStyle>> = Object.freeze({
    // 控制基准峰高与最大浮动倍率下的抬升上限，避免子弹弧顶超出镜头可视范围。
    '68008': {
        channels: ['strike'], count: 5, arcPx: 170, swayPx: 46, spreadRatio: 0.85, faceAlongPath: true,
        impactPrefabPath: 'units/projectiles/磁电菇_子弹命中/磁电菇_子弹命中', impactSeconds: 0.5,
    },
    '68024': {
        channels: ['aura'], count: 3, arcPx: 180, swayPx: 40, spreadRatio: 0.8, faceAlongPath: true,
        impactPrefabPath: 'units/projectiles/冰法师通用子弹命中/冰法师通用子弹命中', impactSeconds: 1.05,
    },
    '68030': {
        channels: ['zone'], count: 3, arcPx: 150, swayPx: 38, spreadRatio: 0.75, faceAlongPath: true,
        // 复用通用导弹命中爆炸预制体，避免使用绑定特定卡牌强化技的专属特效。
        impactPrefabPath: 'units/projectiles/镭射飞龙_导弹技能命中/镭射飞龙_导弹技能命中', impactSeconds: 0.7,
    },
});

/** 这一批命中特效要加载的 prefab（缺了它就会「子弹消失、原地什么都没有」且不报错）。 */
export function zcBulletRainImpactPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (unitId == null) return [];
    const style = ZC_BULLET_RAIN_UNITS[unitId];
    return style ? [style.impactPrefabPath] : [];
}

/**
 * 查询指定单位在给定通道下是否启用弹道雨；未匹配返回 null。
 */
export function zcBulletRainStyleOf(
    unitId: string | null | undefined, channel: ZCBulletRainChannel,
): ZCBulletRainStyle | null {
    if (unitId == null) return null;
    const style = ZC_BULLET_RAIN_UNITS[unitId];
    if (!style || !style.channels.includes(channel)) return null;
    return style;
}

/**
 * 二次贝塞尔一维偏移：控制点偏移为 ctrlOffset 时，进度 t 的位移值。
 * 非有限数按端点 0 处理。
 */
export function zcBulletBezierOffsetPx(apexPx: number, progress: number): number {
    if (!Number.isFinite(apexPx) || apexPx === 0) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
    // 控制点偏移取峰高两倍，使进度 0.5 处的曲线中点恰好达到设定峰高。
    const controlPx = 2 * apexPx;
    return controlPx * 2 * p * (1 - p);
}

/**
 * 屏幕空间二次贝塞尔曲线（起点、唯一控制点与终点），纯函数便于单测轨迹端点与峰高。
 */
export interface ZCBezierPx {
    fromX: number;
    fromY: number;
    ctrlX: number;
    ctrlY: number;
    toX: number;
    toY: number;
}

/**
 * 根据起点、终点、峰高与侧摆构造屏幕空间二次贝塞尔曲线（单位均为屏幕像素）。
 */
export function zcBulletRainPath(
    fromX: number, fromY: number, toX: number, toY: number, apexPx: number, swayPx: number,
): ZCBezierPx {
    const safeApex = Number.isFinite(apexPx) ? apexPx : 0;
    const safeSway = Number.isFinite(swayPx) ? swayPx : 0;
    return {
        fromX, fromY, toX, toY,
        ctrlX: (fromX + toX) / 2 + 2 * safeSway,
        ctrlY: (fromY + toY) / 2 + 2 * safeApex,
    };
}

/** 进度 `t` 处的 x；`t` 越界夹到 `[0,1]`、非数字退 1（= 已落地）。 */
export function zcBezierXAt(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const u = 1 - p;
    return u * u * path.fromX + 2 * u * p * path.ctrlX + p * p * path.toX;
}

/** 进度 `t` 处的 y；规则同 {@link zcBezierXAt}。 */
export function zcBezierYAt(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const u = 1 - p;
    return u * u * path.fromY + 2 * u * p * path.ctrlY + p * p * path.toY;
}

/**
 * 计算进度 t 处的切线方向角（度，逆时针，0 度为正 X 方向），用于子弹朝向旋转。
 * 使用解析导数保证在端点处方向连续且不退化。
 */
export function zcBezierTangentDegrees(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const dx = 2 * (1 - p) * (path.ctrlX - path.fromX) + 2 * p * (path.toX - path.ctrlX);
    const dy = 2 * (1 - p) * (path.ctrlY - path.fromY) + 2 * p * (path.toY - path.ctrlY);
    if (dx === 0 && dy === 0) return 0;
    return Math.atan2(dy, dx) * 180 / Math.PI;
}

/**
 * 单颗弹道雨子弹的纯表现参数集合。
 */
export interface ZCBulletRainFields {
    flyFromX: number;
    flyFromY: number;
    flyToX: number;
    flyToY: number;
    flyInSeconds: number;
    flyArcPx: number;
    flySwayPx: number;
}

/**
 * 弹道雨飞行速度（世界像素每秒），直接用于计算表现飞行时长。
 */
export const ZC_BULLET_RAIN_SPEED = 150;

/**
 * 同一批弹道雨子弹逐颗出手的表现间隔（秒）；仅错开表现时刻，伤害仍在施法拍一次性结算。
 */
export const ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS = 0.1;

/**
 * 子弹起点相对单位逻辑脚点的竖直抬升（屏幕像素），对齐角色身体中心上方位置。
 */
export const ZC_BULLET_RAIN_ORIGIN_LIFT_PX = 25;

/**
 * 弹道雨飞行时长上下限（秒），独立于单颗飞入配置以避免慢速长距离弧线被截断压平。
 */
export const ZC_BULLET_RAIN_MIN_SECONDS = 0.35;
export const ZC_BULLET_RAIN_MAX_SECONDS = 1.6;

/**
 * 逐颗峰高的浮动比例，使同批多颗子弹呈现出差异化的贝塞尔弧高。
 */
export const ZC_BULLET_RAIN_ARC_SPREAD = 0.45;

/**
 * 逐颗峰高的固定浮动阶梯（乘以 ZC_BULLET_RAIN_ARC_SPREAD），保证同批内各颗弧高互不相同，
 * 并随波次种子轮转起始档位。
 */
const ZC_BULLET_RAIN_ARC_STEPS: readonly number[] = [0, 0.8, -0.53, 1, -1, 0.33, -0.8, 0.53];

/**
 * 确定性散列 `[0, 1)`。
 *
 * 不用 `Math.random()`：同一场战斗回放、同一份快照重算必须给出同一组落点 / 同一条曲线，
 * 否则「录像对不上」这类问题永远查不清。`salt` 取不同值让半径、角度、峰高、侧摆互不相关。
 */
function zcBulletRainHash(seed: number, index: number, salt: number): number {
    const base = Number.isFinite(seed) ? Math.abs(Math.round(seed)) : 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    const raw = (base * 9301 + slot * 49297 + salt * 233) % 233280;
    return (raw < 0 ? raw + 233280 : raw) / 233280;
}

/**
 * 生成第 index 颗弹道雨子弹的表现参数。
 *
 * @param style 该单位的弹道雨样式配置
 * @param index 子弹序号（0 起，第 0 颗固定落于散布中心）
 * @param placement 施法者坐标、散布圆心与散布半径（世界坐标）
 * @param seed 本波唯一整数种子
 * @param count 本波实际发射颗数（缺省取 style.count）
 */
export function zcBulletRainFieldsAt(
    style: ZCBulletRainStyle, index: number,
    placement: { originX: number; originY: number; centerX: number; centerY: number; radiusWorld: number },
    seed: number,
    count: number = style.count,
): ZCBulletRainFields {
    const offset = zcBulletRainOffset(seed, index, placement.radiusWorld, style.spreadRatio);
    const toX = placement.centerX + offset.dx;
    const toY = placement.centerY + offset.dy;
    const distance = Math.hypot(toX - placement.originX, toY - placement.originY);
    const seconds = Math.min(
        ZC_BULLET_RAIN_MAX_SECONDS,
        Math.max(ZC_BULLET_RAIN_MIN_SECONDS, distance / ZC_BULLET_RAIN_SPEED),
    );
    return {
        flyFromX: placement.originX,
        flyFromY: placement.originY,
        flyToX: toX,
        flyToY: toY,
        flyInSeconds: seconds,
        flyArcPx: zcBulletRainArcPx(style, index, count, seed),
        flySwayPx: zcBulletRainSwayPx(style, index, count, seed),
    };
}

/**
 * 计算第 index 颗子弹的弧线峰高（屏幕像素）；第 0 颗固定使用基准峰高。
 */
export function zcBulletRainArcPx(
    style: ZCBulletRainStyle, index: number, count: number = style.count, seed = 0,
): number {
    if (!(style.arcPx > 0)) return 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    if (slot <= 0) return style.arcPx;
    const total = Number.isFinite(count) ? Math.round(count) : style.count;
    //  轮转起点随种子走：换一波，最高/最低落在哪一颗也跟着换
    const steps = ZC_BULLET_RAIN_ARC_STEPS.length - 1;
    const rotation = Math.floor(zcBulletRainHash(seed, total * 53, 5) * steps) % steps;
    const step = 1 + ((slot - 1 + rotation) % steps);
    return Math.round(style.arcPx * (1 + ZC_BULLET_RAIN_ARC_STEPS[step] * ZC_BULLET_RAIN_ARC_SPREAD));
}

/**
 * 计算第 index 颗子弹的横向摆动（屏幕像素）；单颗时恒为 0。
 *
 * @param count 本波实际发射颗数（缺省取 style.count），用于按实际颗数均匀摊分横向位置
 */
export function zcBulletRainSwayPx(
    style: ZCBulletRainStyle, index: number, count: number = style.count, seed = 0,
): number {
    const total = Number.isFinite(count) ? Math.round(count) : style.count;
    if (total <= 1 || !(style.swayPx > 0)) return 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    const spread = (2 * slot) / (total - 1) - 1;
    // 边缘子弹收缩随机摆动幅度，避免钳制后与相邻弹道重叠。
    const room = Math.max(0, 1 - Math.abs(spread));
    const jitter = (zcBulletRainHash(seed, total * 31 + slot, 4) * 2 - 1) * 0.55 * room;
    return style.swayPx * Math.max(-1, Math.min(1, spread + jitter));
}

/**
 * 计算第 index 颗子弹的确定性落点偏移（世界坐标，相对区域圆心）；第 0 颗固定为 (0, 0)。
 *
 * @param seed 本波唯一整数种子
 * @param index 子弹序号（0 起）
 * @param radiusWorld 区域半径（世界像素）
 * @param spreadRatio 散布比例
 */
export function zcBulletRainOffset(
    seed: number, index: number, radiusWorld: number, spreadRatio: number,
): { dx: number; dy: number } {
    // 校验半径有限性，防止无上限搜索模式算出无穷大导致节点坐标变为 NaN。
    if (index <= 0 || !(radiusWorld > 0) || !Number.isFinite(radiusWorld)) return { dx: 0, dy: 0 };
    const ratio = Number.isFinite(spreadRatio) ? Math.max(0, spreadRatio) : 1;
    //  开方让落点在圆面上均匀分布；不开方会全挤在圆心附近
    const reach = Math.sqrt(zcBulletRainHash(seed, index, 1)) * radiusWorld * ratio;
    const theta = zcBulletRainHash(seed, index, 2) * Math.PI * 2;
    return { dx: Math.cos(theta) * reach, dy: Math.sin(theta) * reach };
}

/**
 * 生成单颗子弹抵达落点时刻的独立受击特效 area 事件参数。
 *
 * 到达时刻作为特效 startedAt，子弹事件寿命则截断至 flyInSeconds 以实现命中即消失。
 */
export interface ZCBulletRainImpactFields {
    effectPrefabPath: string;
    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

/**
 * 由「这一颗子弹的表现参数 + 起手时刻」推出命中特效事件的时间与位置。
 *
 * @param style 该单位的弹道雨口径（命中特效 prefab 与时长在这里）
 * @param fields 这一颗子弹的飞行参数（{@link zcBulletRainFieldsAt} 的返回值）
 * @param castAt 起手时刻（`state.elapsedSeconds`）
 */
export function zcBulletRainImpactAt(
    style: ZCBulletRainStyle, fields: ZCBulletRainFields, castAt: number,
): ZCBulletRainImpactFields {
    const seconds = Number.isFinite(fields.flyInSeconds) ? Math.max(0, fields.flyInSeconds) : 0;
    return {
        effectPrefabPath: style.impactPrefabPath,
        x: fields.flyToX,
        y: fields.flyToY,
        startedAt: (Number.isFinite(castAt) ? castAt : 0) + seconds,
        durationSeconds: style.impactSeconds > 0 ? style.impactSeconds : ZC_BULLET_RAIN_IMPACT_FALLBACK_SECONDS,
    };
}

/** 命中特效时长缺失时的兜底：短一点比「永远不消失」好。 */
const ZC_BULLET_RAIN_IMPACT_FALLBACK_SECONDS = 0.5;
