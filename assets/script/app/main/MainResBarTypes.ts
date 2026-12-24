import { formatResourceAmount } from '../../core/math/CompactNumber';
import { FALLBACK_RES_ICON_ART } from '../common/ResTypes';
import { toCount, toIdString } from '../net/RequestGuard';

export const RES_BAR_KEYS: readonly string[] = Object.freeze(['gold', 'gem', 'end']);

export { FALLBACK_RES_ICON_ART as RES_BAR_ICON_ART };

export interface ResBarRoleRow {
    id?: unknown;
    name?: unknown;
    img?: unknown;
    lv?: unknown;
    exp?: unknown;
    gold?: unknown;
    gem?: unknown;
    coin?: unknown;
    end?: unknown;
    endMax?: unknown;
}

export interface LevelRow {
    level?: unknown;
    exp?: unknown;
}

export interface ResBarSlot {
    readonly key: string;
    readonly iconArt: string;
    readonly valueText: string;
    readonly amount: number;
    readonly cap: number;
    readonly showPlus: boolean;
    /** false = 数值未知（大地图未拉到资源快照）：只显示 `valueText`，不播增减反馈 */
    readonly amountKnown?: boolean;
    /** 滚动/收尾时的文本口径（大地图按 K 缩写 + 体力 `当前/上限`；缺省走 formatResBarAmountText） */
    readonly formatAmount?: (amount: number, cap: number) => string;
}

export interface PlayerInfoView {
    readonly name: string;
    readonly levelText: string;
    readonly avatarId: string;
    readonly expRatio: number;
}

export interface ResBarView extends PlayerInfoView {
    readonly slots: readonly ResBarSlot[];
}

export function formatResBarAmountText(key: string, amount: number, cap = 0): string {
    if (key === 'end') {
        const current = Math.max(Math.floor(toCount(amount)), 0);
        return `${current}/${Math.floor(toCount(cap))}`;
    }
    return formatResourceAmount(toCount(amount));
}

export function resBarAmountOf(
    role: ResBarRoleRow | null | undefined,
    key: string,
): { amount: number; cap: number } {
    if (!role) return { amount: 0, cap: 0 };
    if (key === 'end') {
        return { amount: Math.max(toCount(role.end), 0), cap: toCount(role.endMax) };
    }
    return { amount: toCount((role as Record<string, unknown>)[key]), cap: 0 };
}

export function formatResValue(role: ResBarRoleRow | null | undefined, key: string): string {
    if (!role) return '';
    if (key === 'end') return formatResBarAmountText('end', toCount(role.end), toCount(role.endMax));
    const raw = (role as Record<string, unknown>)[key];
    if (typeof raw === 'string') {
        if (raw === '') return formatResBarAmountText(key, 0);
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? formatResBarAmountText(key, parsed) : raw;
    }
    if (typeof raw === 'number') return formatResBarAmountText(key, raw);
    if (raw && typeof raw === 'object') return formatResBarAmountText(key, toCount(raw));
    return '';
}

export function computeExpRatio(
    lv: unknown,
    exp: unknown,
    levelRows?: readonly LevelRow[] | null,
): number {
    const level = toCount(lv);
    const current = toCount(exp);
    if (level <= 0 || !levelRows) return 0;
    for (const row of levelRows) {
        if (!row) continue;
        if (toCount(row.level) !== level + 1) continue;
        const max = toCount(row.exp);
        if (max <= 0) return 0;
        return Math.min(1, Math.max(0, current / max));
    }
    return 0;
}

export function buildResBarSlots(
    keys: readonly string[],
    iconOf: (key: string) => string = (key) => FALLBACK_RES_ICON_ART[key] ?? '',
): ResBarSlot[] {
    return keys.map((key) => ({
        key,
        iconArt: iconOf(key),
        valueText: '0',
        amount: 0,
        cap: 0,
        showPlus: key === 'end',
    }));
}

export function buildPlayerInfoView(
    role: ResBarRoleRow | null | undefined,
    levelRows?: readonly LevelRow[] | null,
): PlayerInfoView | null {
    if (!role) return null;
    return {
        name: typeof role.name === 'string' ? role.name : '',
        levelText: `${toCount(role.lv)}`,
        avatarId: toIdString(role.img),
        expRatio: computeExpRatio(role.lv, role.exp, levelRows),
    };
}

export function buildRoleResBarSlots(
    role: ResBarRoleRow | null | undefined,
    keys: readonly string[],
    iconOf?: (key: string) => string,
): ResBarSlot[] {
    const base = buildResBarSlots(keys, iconOf);
    if (!role) return base;
    return base.map((slot) => {
        const { amount, cap } = resBarAmountOf(role, slot.key);
        return { ...slot, amount, cap, valueText: formatResValue(role, slot.key) };
    });
}

export function buildResBarView(
    role: ResBarRoleRow | null | undefined,
    levelRows?: readonly LevelRow[] | null,
    keys: readonly string[] = RES_BAR_KEYS,
    iconOf?: (key: string) => string,
): ResBarView | null {
    const player = buildPlayerInfoView(role, levelRows);
    if (!player) return null;
    return {
        ...player,
        slots: buildRoleResBarSlots(role, keys, iconOf),
    };
}
