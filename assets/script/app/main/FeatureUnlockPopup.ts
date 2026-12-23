import type { RgbColor } from '../common/DominantColor';
import type { FeatureLockState, FeatureOpenRow } from './FeatureUnlock';
import { findOpenRowByUrl } from './FeatureUnlock';

export interface FeatureUnlockPopupRow extends FeatureOpenRow {
    readonly isShowOpen?: number;
    readonly name?: string;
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

export const FEATURE_UNLOCK_FLIGHT_SPEED = 230;

export const FEATURE_UNLOCK_FLIGHT_END_SCALE = 0.55;

export const FEATURE_UNLOCK_FALLBACK_TITLE = '新功能';

export const FEATURE_UNLOCK_DEFAULT_GLOW: RgbColor = Object.freeze({ r: 255, g: 255, b: 255 });

export const FEATURE_UNLOCK_GLOW_COLORS: Readonly<Record<string, RgbColor>> = Object.freeze({
    TabRoleMain: Object.freeze({ r: 85, g: 139, b: 28 }),
});

/**
 * 解锁展示的延迟门槛：`url` 在 `open` 表解锁条件达成（`onGuideProgress` 重算）后，
 * 还要等登记的新手引导步骤完成才播展示页。
 *
 * 角色系统（`TabRoleMain`）：5-3 完成卡牌升级只是锁解了，展示页要等
 * 「战斗巡逻宝箱 1001 胜利后回到主界面」（引导主链 `6-1` 完成）才播；
 * 期间目标页签继续按住挂锁，不提前点亮。
 */
export const FEATURE_UNLOCK_REVEAL_AFTER_STEP: Readonly<Record<string, string>> = Object.freeze({
    TabRoleMain: '6-1',
});

export function featureUnlockRevealAfterStepOf(url: string): string {
    const key = typeof url === 'string' ? url.trim() : '';
    return key ? (FEATURE_UNLOCK_REVEAL_AFTER_STEP[key] ?? '') : '';
}

export function featureUnlockGlowColorOf(url: string): RgbColor {
    return FEATURE_UNLOCK_GLOW_COLORS[url] ?? FEATURE_UNLOCK_DEFAULT_GLOW;
}

export function isFeatureUnlockPopupEnabled(row: FeatureUnlockPopupRow | null | undefined): boolean {
    if (!row) return false;
    const value = typeof row.isShowOpen === 'number' ? row.isShowOpen : Number(row.isShowOpen);
    return value === 1;
}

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

export function formatFeatureUnlockMessage(content: Pick<FeatureUnlockPopupContent, 'title' | 'description'>): string {
    const title = content.title.trim();
    const description = content.description.trim();
    if (!description) return `【${title}】`;
    return `【${title}】：${description}`;
}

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

export interface FeatureUnlockSaveOwner {
    readonly roleId?: unknown;
    readonly serverId?: unknown;
}

export function featureUnlockOwnerKeyOf(owner: FeatureUnlockSaveOwner | null | undefined): string {
    if (!owner) return '';
    const roleId = typeof owner.roleId === 'string' || typeof owner.roleId === 'number' ? String(owner.roleId).trim() : '';
    if (!roleId) return '';
    const serverId = typeof owner.serverId === 'string' || typeof owner.serverId === 'number' ? String(owner.serverId).trim() : '';
    return `${serverId || '0'}:${roleId}`;
}

export function featureUnlockAnnouncedStorageKey(ownerKey?: string | null): string {
    const owner = typeof ownerKey === 'string' ? ownerKey.trim() : '';
    return owner
        ? `feature_unlock_popup_announced:${owner}`
        : 'feature_unlock_popup_announced:anonymous';
}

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

export function featureUnlockFlightSeconds(from: FeatureUnlockPoint, to: FeatureUnlockPoint): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    return distance > 0 && Number.isFinite(distance) ? distance / FEATURE_UNLOCK_FLIGHT_SPEED : 0;
}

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
