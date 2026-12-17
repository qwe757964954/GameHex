export const ZC_BULLET_DROP_UNITS: readonly string[] = Object.freeze(['68008', '68024']);

export const ZC_BULLET_DROP_HEIGHT_PX = 84;

export function zcBulletDropHeightOf(unitId: string | null | undefined): number {
    if (unitId == null || !ZC_BULLET_DROP_UNITS.includes(unitId)) return 0;
    return ZC_BULLET_DROP_HEIGHT_PX;
}

export function zcBulletDropOffsetPx(heightPx: number, progress: number): number {
    if (!(heightPx > 0) || !Number.isFinite(heightPx)) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
    return heightPx * (1 - p);
}

export const ZC_BULLET_FLY_UNITS: readonly string[] = Object.freeze(['68030']);

const ZC_BULLET_FLY_SPEED = 600;

export const ZC_BULLET_FLY_MIN_SECONDS = 0.15;
export const ZC_BULLET_FLY_MAX_SECONDS = 0.55;

export const ZC_BULLET_FLY_ARC_PX = 92;

export function zcBulletFlySecondsFor(unitId: string | null | undefined, distance: number): number {
    if (unitId == null || !ZC_BULLET_FLY_UNITS.includes(unitId)) return 0;
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
    const raw = d / ZC_BULLET_FLY_SPEED;
    if (!Number.isFinite(raw)) return ZC_BULLET_FLY_MIN_SECONDS;
    return Math.min(ZC_BULLET_FLY_MAX_SECONDS, Math.max(ZC_BULLET_FLY_MIN_SECONDS, raw));
}

export function zcBulletFlyArcPx(unitId: string | null | undefined): number {
    return unitId != null && ZC_BULLET_FLY_UNITS.includes(unitId) ? ZC_BULLET_FLY_ARC_PX : 0;
}

export function zcBulletFlyProgress(elapsed: number, seconds: number): number {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return 1;
    const t = Number.isFinite(elapsed) ? elapsed : seconds;
    return Math.max(0, Math.min(1, t / seconds));
}

export function zcBulletFlyArcOffsetPx(arcPx: number, progress: number): number {
    if (!(arcPx > 0) || !Number.isFinite(arcPx)) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
    return arcPx * 4 * p * (1 - p);
}

export enum ZCBulletRainChannel {
    Strike = 'strike',
    Aura = 'aura',
    Zone = 'zone',
}

export interface ZCBulletRainStyle {

    channels: readonly ZCBulletRainChannel[];

    count: number;

    arcPx: number;

    swayPx: number;

    spreadRatio: number;

    faceAlongPath: boolean;

    impactPrefabPath: string;

    impactSeconds: number;
}

export const ZC_BULLET_RAIN_UNITS: Readonly<Record<string, ZCBulletRainStyle>> = Object.freeze({

    '68008': {
        channels: [ZCBulletRainChannel.Strike], count: 5, arcPx: 170, swayPx: 46, spreadRatio: 0.85, faceAlongPath: true,
        impactPrefabPath: 'units/projectiles/磁电菇_子弹命中/磁电菇_子弹命中', impactSeconds: 0.5,
    },
    '68024': {
        channels: [ZCBulletRainChannel.Aura], count: 3, arcPx: 180, swayPx: 40, spreadRatio: 0.8, faceAlongPath: true,
        impactPrefabPath: 'units/projectiles/冰法师通用子弹命中/冰法师通用子弹命中', impactSeconds: 1.05,
    },
    '68030': {
        channels: [ZCBulletRainChannel.Zone], count: 3, arcPx: 150, swayPx: 38, spreadRatio: 0.75, faceAlongPath: true,

        impactPrefabPath: 'units/projectiles/镭射飞龙_导弹技能命中/镭射飞龙_导弹技能命中', impactSeconds: 0.7,
    },
});

export function zcBulletRainImpactPathsForUnit(unitId: string | null | undefined): readonly string[] {
    if (unitId == null) return [];
    const style = ZC_BULLET_RAIN_UNITS[unitId];
    return style ? [style.impactPrefabPath] : [];
}

export function zcBulletRainStyleOf(
    unitId: string | null | undefined, channel: ZCBulletRainChannel,
): ZCBulletRainStyle | null {
    if (unitId == null) return null;
    const style = ZC_BULLET_RAIN_UNITS[unitId];
    if (!style || !style.channels.includes(channel)) return null;
    return style;
}

export function zcBulletBezierOffsetPx(apexPx: number, progress: number): number {
    if (!Number.isFinite(apexPx) || apexPx === 0) return 0;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;

    const controlPx = 2 * apexPx;
    return controlPx * 2 * p * (1 - p);
}

export interface ZCBezierPx {
    fromX: number;
    fromY: number;
    ctrlX: number;
    ctrlY: number;
    toX: number;
    toY: number;
}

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

export function zcBezierXAt(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const u = 1 - p;
    return u * u * path.fromX + 2 * u * p * path.ctrlX + p * p * path.toX;
}

export function zcBezierYAt(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const u = 1 - p;
    return u * u * path.fromY + 2 * u * p * path.ctrlY + p * p * path.toY;
}

export function zcBezierTangentDegrees(path: ZCBezierPx, t: number): number {
    const p = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
    const dx = 2 * (1 - p) * (path.ctrlX - path.fromX) + 2 * p * (path.toX - path.ctrlX);
    const dy = 2 * (1 - p) * (path.ctrlY - path.fromY) + 2 * p * (path.toY - path.ctrlY);
    if (dx === 0 && dy === 0) return 0;
    return Math.atan2(dy, dx) * 180 / Math.PI;
}

export interface ZCBulletRainFields {
    flyFromX: number;
    flyFromY: number;
    flyToX: number;
    flyToY: number;
    flyInSeconds: number;
    flyArcPx: number;
    flySwayPx: number;
}

export const ZC_BULLET_RAIN_SPEED = 150;

export const ZC_BULLET_RAIN_SHOT_INTERVAL_SECONDS = 0.1;

export const ZC_BULLET_RAIN_ORIGIN_LIFT_PX = 25;

export const ZC_BULLET_RAIN_MIN_SECONDS = 0.35;
export const ZC_BULLET_RAIN_MAX_SECONDS = 1.6;

export const ZC_BULLET_RAIN_ARC_SPREAD = 0.45;

const ZC_BULLET_RAIN_ARC_STEPS: readonly number[] = [0, 0.8, -0.53, 1, -1, 0.33, -0.8, 0.53];

function zcBulletRainHash(seed: number, index: number, salt: number): number {
    const base = Number.isFinite(seed) ? Math.abs(Math.round(seed)) : 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    const raw = (base * 9301 + slot * 49297 + salt * 233) % 233280;
    return (raw < 0 ? raw + 233280 : raw) / 233280;
}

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

export function zcBulletRainArcPx(
    style: ZCBulletRainStyle, index: number, count: number = style.count, seed = 0,
): number {
    if (!(style.arcPx > 0)) return 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    if (slot <= 0) return style.arcPx;
    const total = Number.isFinite(count) ? Math.round(count) : style.count;

    const steps = ZC_BULLET_RAIN_ARC_STEPS.length - 1;
    const rotation = Math.floor(zcBulletRainHash(seed, total * 53, 5) * steps) % steps;
    const step = 1 + ((slot - 1 + rotation) % steps);
    return Math.round(style.arcPx * (1 + ZC_BULLET_RAIN_ARC_STEPS[step] * ZC_BULLET_RAIN_ARC_SPREAD));
}

export function zcBulletRainSwayPx(
    style: ZCBulletRainStyle, index: number, count: number = style.count, seed = 0,
): number {
    const total = Number.isFinite(count) ? Math.round(count) : style.count;
    if (total <= 1 || !(style.swayPx > 0)) return 0;
    const slot = Number.isFinite(index) ? Math.round(index) : 0;
    const spread = (2 * slot) / (total - 1) - 1;

    const room = Math.max(0, 1 - Math.abs(spread));
    const jitter = (zcBulletRainHash(seed, total * 31 + slot, 4) * 2 - 1) * 0.55 * room;
    return style.swayPx * Math.max(-1, Math.min(1, spread + jitter));
}

export function zcBulletRainOffset(
    seed: number, index: number, radiusWorld: number, spreadRatio: number,
): { dx: number; dy: number } {

    if (index <= 0 || !(radiusWorld > 0) || !Number.isFinite(radiusWorld)) return { dx: 0, dy: 0 };
    const ratio = Number.isFinite(spreadRatio) ? Math.max(0, spreadRatio) : 1;

    const reach = Math.sqrt(zcBulletRainHash(seed, index, 1)) * radiusWorld * ratio;
    const theta = zcBulletRainHash(seed, index, 2) * Math.PI * 2;
    return { dx: Math.cos(theta) * reach, dy: Math.sin(theta) * reach };
}

export interface ZCBulletRainImpactFields {
    effectPrefabPath: string;
    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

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

const ZC_BULLET_RAIN_IMPACT_FALLBACK_SECONDS = 0.5;
