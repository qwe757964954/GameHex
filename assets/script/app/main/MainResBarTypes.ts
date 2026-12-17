/** 资源栏数据层（纯函数、零引擎依赖）：槽位顺序固定，体力为 当前/上限。 */
import { formatResourceAmount } from '../../core/math/CompactNumber';
import { FALLBACK_RES_ICON_ART } from '../common/ResTypes';
import { toCount, toIdString } from '../net/RequestGuard';

/**
 * 资源栏兜底顺序（银币 / 晶石 / 体力）；只服务 buildResBarView 的默认参数。
 * HUD 实际格数以嵌套 ResBar 实例覆盖的 resKeys 为准（现为 gold,end），改 prefab 才需同步测试断言。
 */
export const RES_BAR_KEYS: readonly string[] = Object.freeze(['gold', 'gem', 'end']);

/** 资源键 → 图标名兜底表；真源是 roleProperty.json 的 icon 列，运行期读表优先。 */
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
    /** 显示文本（已过 {@link formatResBarAmountText}）；读数滚动/扣除比对**不能**拿它反解析。 */
    readonly valueText: string;
    /** 原始数量（滚动与涨扣比对用）；体力为当前值（已夹到 0 以上）。 */
    readonly amount: number;
    /** 体力上限（`end` 拼 `/上限`）；其余资源为 `0`。 */
    readonly cap: number;
    readonly showPlus: boolean;
}

export interface PlayerInfoView {
    readonly name: string;
    readonly levelText: string;
    readonly uidText: string;
    readonly avatarId: string;
    readonly expRatio: number;
}

export interface ResBarView extends PlayerInfoView {
    readonly slots: readonly ResBarSlot[];
}

/** 资源格显示文本：体力为 当前/上限（不缩写），其余走 formatResourceAmount 大数换算。 */
export function formatResBarAmountText(key: string, amount: number, cap = 0): string {
    if (key === 'end') {
        const current = Math.max(Math.floor(toCount(amount)), 0);
        return `${current}/${Math.floor(toCount(cap))}`;
    }
    return formatResourceAmount(toCount(amount));
}

/** 一格的原始数量 + 体力上限；体力当前值夹到 0，其余照原值。 */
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

/** 资源数值文本。体力为 当前/上限，可为负时当前值归零、上限不变。 */
export function formatResValue(role: ResBarRoleRow | null | undefined, key: string): string {
    if (!role) return '';
    if (key === 'end') return formatResBarAmountText('end', toCount(role.end), toCount(role.endMax));
    const raw = (role as Record<string, unknown>)[key];
    if (typeof raw === 'string') {
        // 空串按 0（服务端偶发空字段）；非数字的脏串原样显示，别硬换算成 0。
        if (raw === '') return formatResBarAmountText(key, 0);
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? formatResBarAmountText(key, parsed) : raw;
    }
    if (typeof raw === 'number') return formatResBarAmountText(key, raw);
    if (raw && typeof raw === 'object') return formatResBarAmountText(key, toCount(raw));
    return '';
}

/** 当前等级经验进度：取下一级那一行；满级/表缺失返回 0。 */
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

/**
 * 只按 keys 产出槽位骨架（数值一律 0）；格数、图标、加号是静态配置，
 * 缓存未落地时也必须保持同样格数，不能退回 prefab 默认。
 */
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

/** CmdRole + 等级表 → 玩家信息块数据（不含货币槽，供 MainResBar 单独使用）。 */
export function buildPlayerInfoView(
    role: ResBarRoleRow | null | undefined,
    levelRows?: readonly LevelRow[] | null,
): PlayerInfoView | null {
    if (!role) return null;
    return {
        name: typeof role.name === 'string' ? role.name : '',
        // 只显示等级数字（不带 LV 前缀）
        levelText: `${toCount(role.lv)}`,
        uidText: `uid:${toIdString(role.id)}`,
        avatarId: toIdString(role.img),
        expRatio: computeExpRatio(role.lv, role.exp, levelRows),
    };
}

/** 按 keys 从角色行产出全部货币槽位；无角色行时按 0 值骨架兜底。 */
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

/** CmdRole + 等级表 → 资源栏数据；无角色行返回 null，不抛。 */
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
