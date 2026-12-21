/**
 * 功能解锁弹窗：配置解析、去重、飞行曲线与本地已播记录（纯函数，零引擎依赖）。
 *
 * 数据口径（`G-功能开启.xlsx` → `open` 表）：
 *   · `isShowOpen`（U 列「开启动画」1 开 0 关）—— 只有配 1 的行解锁时才弹弹窗；
 *   · `name`（V 列「系统名字描述」）—— 弹窗文案，支持「功能名称：功能描述」用冒号拆成两段；
 *   · `condition` 判锁走既有 `FeatureUnlock`，这里只消费「刚解锁」的结果。
 *
 * 弹窗视觉：
 *   · 背景光用通用 icon 底光图（`image/featureUnlock/feat_unlock_glow.png`，212×212 白底光），
 *     普通 Alpha 混合下按图标主体色染色（`dominantColorOfRgba` 对 `nav_role.png` 离线统计得到 85/139/28）；
 *   · 关闭后图标以 220px/s 匀速直线飞向底栏**对应页签的图标中心**（`featureUnlockFlightAt`），
 *     落点缩放匹配底栏图标实际显示宽度；落到那一拍才放行底栏锁态（置灰图标变亮 + 锁抖动消失 ≤0.5s）。
 */
import type { RgbColor } from '../common/DominantColor';
import type { FeatureLockState, FeatureOpenRow } from './FeatureUnlock';
import { findOpenRowByUrl } from './FeatureUnlock';

/** `open` 表里与解锁弹窗有关的行字段（其余字段见 `FeatureOpenRow`）。 */
export interface FeatureUnlockPopupRow extends FeatureOpenRow {
    /** 开启动画：1 开 / 0 关。 */
    readonly isShowOpen?: number;
    /** 系统名字描述：`功能名称：功能描述`（无冒号时整段当名称）。 */
    readonly name?: string;
    /** 图标名（T-图标 key）；未填时弹窗用底栏目标页签自身图标。 */
    readonly icon?: string;
}

export interface FeatureUnlockPopupContent {
    readonly refId: number;
    readonly url: string;
    readonly title: string;
    readonly description: string;
    readonly glowColor: RgbColor;
}

export interface FeatureUnlockPoint {
    readonly x: number;
    readonly y: number;
}

export interface FeatureUnlockFlightFrame {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly glowAlpha: number;
}

/** 关闭后图标飞向底栏的固定速度（设计像素/秒；与距离无关，飞得远就飞得久）。 */
export const FEATURE_UNLOCK_FLIGHT_SPEED = 220;

/** 无目标宽度时的兜底终点缩放（正常由调用方传底栏图标实际宽度换算）。 */
export const FEATURE_UNLOCK_FLIGHT_END_SCALE = 0.55;

/** 兜底名称：表里 `name` 没填时不能让弹窗空白。 */
export const FEATURE_UNLOCK_FALLBACK_TITLE = '新功能';

/** 兜底光色（纯白）：未登记主色的图标按普通白色光晕播。 */
export const FEATURE_UNLOCK_DEFAULT_GLOW: RgbColor = Object.freeze({ r: 255, g: 255, b: 255 });

/**
 * 功能图标主体色表（键 = `open` 表 `url`）。
 *
 * 角色：`resources/image/main/city/nav_role.png`（86×86 RGBA）按 `dominantColorOfRgba` 的同一口径
 * 统计（滤掉透明 / 近白 / 近黑 / 低饱和灰阶，8 级/通道取最多桶）⇒ `rgb(85, 139, 28)`。
 * 新增弹窗功能时用同一算法采样对应图标再登记。
 */
export const FEATURE_UNLOCK_GLOW_COLORS: Readonly<Record<string, RgbColor>> = Object.freeze({
    TabRoleMain: Object.freeze({ r: 85, g: 139, b: 28 }),
});

export function featureUnlockGlowColorOf(url: string): RgbColor {
    return FEATURE_UNLOCK_GLOW_COLORS[url] ?? FEATURE_UNLOCK_DEFAULT_GLOW;
}

/** `isShowOpen` 是否开启（兼容数字与数字字符串）。 */
export function isFeatureUnlockPopupEnabled(row: FeatureUnlockPopupRow | null | undefined): boolean {
    if (!row) return false;
    const value = typeof row.isShowOpen === 'number' ? row.isShowOpen : Number(row.isShowOpen);
    return value === 1;
}

/** 把「系统名字描述」拆成 名称 / 描述（全角或半角冒号均可）。 */
export function splitFeatureUnlockName(name: string | undefined | null): { readonly title: string; readonly description: string } {
    const text = typeof name === 'string' ? name.trim() : '';
    if (!text) return { title: '', description: '' };
    const match = /[：:]/.exec(text);
    if (!match) return { title: text, description: '' };
    return {
        title: text.slice(0, match.index).trim(),
        description: text.slice(match.index + 1).trim(),
    };
}

/** 由表行生成弹窗内容；行不存在 / 开关没开返回 null。 */
export function resolveFeatureUnlockPopup(
    row: FeatureUnlockPopupRow | null | undefined,
    url: string,
): FeatureUnlockPopupContent | null {
    if (!row || !isFeatureUnlockPopupEnabled(row)) return null;
    const refId = Number(row.refId);
    if (!Number.isFinite(refId) || refId <= 0) return null;
    const parsed = splitFeatureUnlockName(row.name);
    return {
        refId,
        url,
        title: parsed.title || FEATURE_UNLOCK_FALLBACK_TITLE,
        description: parsed.description,
        glowColor: featureUnlockGlowColorOf(url),
    };
}

/** 弹窗主文案：`【功能名称】：功能描述`（没有描述就只留名称）。 */
export function formatFeatureUnlockMessage(content: Pick<FeatureUnlockPopupContent, 'title' | 'description'>): string {
    const title = content.title.trim();
    const description = content.description.trim();
    if (!description) return `【${title}】`;
    return `【${title}】：${description}`;
}

/**
 * 当前这一拍该弹哪些解锁弹窗：
 * `locksByUrl` 里「未锁」且 `isShowOpen=1` 且还没播过（不在 `announced`）的行。
 * 按 `refId` 升序，保证多行同时解时顺序稳定。
 */
export function planFeatureUnlockPopups(
    rows: readonly FeatureOpenRow[] | null | undefined,
    locksByUrl: ReadonlyMap<string, FeatureLockState>,
    announced: ReadonlySet<number>,
): FeatureUnlockPopupContent[] {
    const out: FeatureUnlockPopupContent[] = [];
    locksByUrl.forEach((lock, url) => {
        if (lock.locked) return;
        const row = findOpenRowByUrl(rows as readonly FeatureUnlockPopupRow[] | null | undefined, url);
        const content = resolveFeatureUnlockPopup(row as FeatureUnlockPopupRow | null, url);
        if (!content || announced.has(content.refId)) return;
        out.push(content);
    });
    out.sort((a, b) => a.refId - b.refId);
    return out;
}

/** 已播记录（localStorage 存逗号分隔的 refId）。读坏按空集合：宁可重播一次也别卡死。 */
export function parseAnnouncedFeatureUnlocks(raw: string | null): Set<number> {
    const out = new Set<number>();
    if (!raw) return out;
    for (const part of raw.split(',')) {
        const value = Number(part.trim());
        if (Number.isInteger(value) && value > 0) out.add(value);
    }
    return out;
}

export function serializeAnnouncedFeatureUnlocks(refIds: Iterable<number>): string {
    return Array.from(new Set(refIds)).filter(value => Number.isInteger(value) && value > 0)
        .sort((a, b) => a - b).join(',');
}

/** 账号归属对象（`readTerritorySaveOwner()` 的形状）；只要两个 id。 */
export interface FeatureUnlockSaveOwner {
    readonly roleId?: unknown;
    readonly serverId?: unknown;
}

/**
 * 账号归属键：`serverId:roleId`；读不到角色返回空串。
 * 角色 id 只在同服内唯一，所以 key 里必须带 serverId。
 */
export function featureUnlockOwnerKeyOf(owner: FeatureUnlockSaveOwner | null | undefined): string {
    if (!owner) return '';
    const roleId = typeof owner.roleId === 'string' || typeof owner.roleId === 'number' ? String(owner.roleId).trim() : '';
    if (!roleId) return '';
    const serverId = typeof owner.serverId === 'string' || typeof owner.serverId === 'number' ? String(owner.serverId).trim() : '';
    return `${serverId || '0'}:${roleId}`;
}

/**
 * 已播记录的存储键。
 *
 * 2026-12-18：必须按**账号**隔离。原先固定键 `feature_unlock_popup_announced` 整机共享，
 * 同一浏览器开新账号会继承上一个账号的已播记录 ⇒ 新账号刚解锁的功能永远不弹（用户实测）。
 * 现在键尾缀 `serverId:roleId`；归属未知（角色行还没就绪）用独立的 `:anonymous`，
 * 绝不读写旧的整机键，免得老数据继续压住新账号。
 */
export function featureUnlockAnnouncedStorageKey(ownerKey?: string | null): string {
    const owner = typeof ownerKey === 'string' ? ownerKey.trim() : '';
    return owner
        ? `feature_unlock_popup_announced:${owner}`
        : 'feature_unlock_popup_announced:anonymous';
}

/** 端上存储（不 import cc：本模块与单测都要能直接跑，Cocos 原生已把 sys.localStorage 挂到全局）。 */
export interface FeatureUnlockPopupStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export function featureUnlockPopupStorage(): FeatureUnlockPopupStorage | null {
    try {
        return (globalThis as { localStorage?: FeatureUnlockPopupStorage }).localStorage ?? null;
    } catch {
        return null;
    }
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value > 0 ? (value >= 1 ? 1 : value) : 0;
}

/** 关闭后图标从 `from` 直线飞到 `to` 需要多久（秒）：距离 ÷ 220px/s。 */
export function featureUnlockFlightSeconds(from: FeatureUnlockPoint, to: FeatureUnlockPoint): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    return distance > 0 && Number.isFinite(distance) ? distance / FEATURE_UNLOCK_FLIGHT_SPEED : 0;
}

/**
 * 关闭后图标飞行的逐帧状态（纯函数，`elapsed` 由调用方按 `dt` 累加）：
 * 沿起点→终点的直线以 `FEATURE_UNLOCK_FLIGHT_SPEED`（220px/s）**匀速**前进，不做弧线/缓动；
 * 缩放 1 → `endScale`（默认 `FEATURE_UNLOCK_FLIGHT_END_SCALE`，由调用方按底栏图标实宽传入）；
 * 光晕与遮罩透明度随进度 1 → 0。
 */
export function featureUnlockFlightAt(
    elapsed: number,
    from: FeatureUnlockPoint,
    to: FeatureUnlockPoint,
    endScale: number = FEATURE_UNLOCK_FLIGHT_END_SCALE,
): FeatureUnlockFlightFrame {
    const seconds = featureUnlockFlightSeconds(from, to);
    const progress = seconds > 0 ? clamp01(elapsed / seconds) : 1;
    const scaleEnd = Number.isFinite(endScale) && endScale > 0 ? endScale : FEATURE_UNLOCK_FLIGHT_END_SCALE;
    return {
        x: from.x + (to.x - from.x) * progress,
        y: from.y + (to.y - from.y) * progress,
        scale: 1 + (scaleEnd - 1) * progress,
        glowAlpha: 1 - progress,
    };
}
