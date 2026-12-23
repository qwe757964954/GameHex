import { toIdString } from '../../core/value/Coerce';
import { type IRoleGemEntry, type IRoleGemSocket, type RoleGemChangeEvent, type IEquipPartInfo, type IRoleBagEntry, type IRoleNavEntry, RoleBagKind, type RoleBagTabId, type RoleNavId, ROLE_BAG_TAB_IDS, ROLE_EQUIP_PART_COUNT, ROLE_GEM_SOCKET_COUNT, ROLE_NAV_IDS, RoleGemChange } from './RoleTypes';

function numOf(value: unknown, fallback = 0): number {
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value === 'string') {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }
    if (value && typeof (value as { toNumber?: unknown }).toNumber === 'function') {
        const n = Number((value as { toNumber(): unknown }).toNumber());
        return Number.isFinite(n) ? n : fallback;
    }
    return fallback;
}

function strOf(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

const ROLE_NAV_NAMES: Readonly<Record<RoleNavId, string>> = {
    1: '皮肤',
    2: '民兵',
    3: '金矿',
    4: '城墙',
    5: '防御塔',
    6: '宝物',
    7: '主公技',
};

export const ROLE_NAV_READY: ReadonlySet<RoleNavId> = new Set<RoleNavId>([1, 2, 3, 4, 5, 6]);

export function buildRoleNavs(): readonly IRoleNavEntry[] {
    return ROLE_NAV_IDS.map((id) => ({
        id,
        name: ROLE_NAV_NAMES[id],
        ready: ROLE_NAV_READY.has(id),
    }));
}

export const ROLE_BAG_TAB_KINDS: Readonly<Record<RoleBagTabId, RoleBagKind>> = Object.freeze({
    1: RoleBagKind.Gem,
    2: RoleBagKind.Equip,
    3: RoleBagKind.Item,
});

const ROLE_BAG_TAB_READY: ReadonlySet<RoleBagTabId> = new Set<RoleBagTabId>(ROLE_BAG_TAB_IDS);

export function resolveRoleBagTab(id: number | null | undefined): RoleBagTabId | null {
    return ROLE_BAG_TAB_IDS.includes(id as RoleBagTabId) ? (id as RoleBagTabId) : null;
}

export function isRoleBagTabReady(id: number | null | undefined): boolean {
    const tab = resolveRoleBagTab(id);
    return tab != null && ROLE_BAG_TAB_READY.has(tab);
}

export function sortBagEntries(entries: readonly IRoleBagEntry[]): IRoleBagEntry[] {
    return [...entries].sort((a, b) => {
        if (b.quality !== a.quality) return b.quality - a.quality;
        if (a.resId !== b.resId) return a.resId - b.resId;
        return a.id - b.id;
    });
}

/** 宝石背包展示列表：已镶嵌（装备中）的宝石不再列出（2026-12-21 用户要求隐藏，不展示）。 */
export function visibleGemBagEntries(entries: readonly IRoleGemEntry[]): IRoleGemEntry[] {
    return entries.filter(entry => !entry.equipped);
}

export function bagCountText(entry: IRoleBagEntry): string {
    if (entry.kind === RoleBagKind.Equip) return '';
    return entry.count > 1 ? String(entry.count) : '';
}

export function bagRankText(entry: IRoleBagEntry): string {
    if (entry.kind !== RoleBagKind.Equip || entry.rank <= 0) return '';
    return `${entry.rank}阶`;
}

export interface IGemAttrFact {
    readonly type: number;
    readonly quality: number;
    readonly skillId: number;
}

export function gemFactsByOrder(
    entries: readonly { order: number; fact: IGemAttrFact | null }[],
): (IGemAttrFact | null)[] {
    const facts: (IGemAttrFact | null)[] = Array.from({ length: ROLE_GEM_SOCKET_COUNT }, () => null);
    for (const entry of entries) {
        if (entry.order >= 1 && entry.order <= ROLE_GEM_SOCKET_COUNT) {
            facts[entry.order - 1] = entry.fact;
        }
    }
    return facts;
}

export function gemUpMark(
    current: IGemAttrFact | null,
    worn: readonly (IGemAttrFact | null)[] | null,
    wornOnCurrent: boolean,
    count: number,
): boolean {
    if (!current || count <= 0 || wornOnCurrent) return false;
    if (worn === null) return true;
    let qualityBigger = false;
    for (const item of worn) {
        if (!item) return true;
        if (item.type !== current.type) {
            if (item.quality < current.quality) qualityBigger = true;
            continue;
        }
        if (item.skillId) {
            return item.skillId === current.skillId && item.quality < current.quality;
        }
        return item.quality < current.quality;
    }
    return qualityBigger;
}

export function gemSameAttrWorn(
    current: IGemAttrFact | null,
    worn: readonly (IGemAttrFact | null)[] | null,
): boolean {
    if (!current || !worn) return false;
    return worn.some(item => !!item && item.type === current.type && item.quality === current.quality);
}

export interface IEquipAttackFact {
    readonly uniqueId: number;
    readonly attack: number;
}

export function equipUpMark(candidate: IEquipAttackFact, worn: IEquipAttackFact | null): boolean {
    if (!worn) return true;
    if (worn.uniqueId === candidate.uniqueId) return false;
    return worn.attack < candidate.attack;
}

export function equipPartIdOf(cmd: unknown, equipType: number): number {
    const row = cmd as Record<string, unknown> | null;
    const baseId = numOf(row?.baseId, 0);
    if (baseId >= 1 && baseId <= ROLE_EQUIP_PART_COUNT) return baseId;
    return equipType >= 1 && equipType <= ROLE_EQUIP_PART_COUNT ? equipType : 0;
}

export function equipRankAttackOf(rows: readonly unknown[], rank: number, qualityLevel: number): number {
    for (const level of [qualityLevel, qualityLevel - 1]) {
        if (level <= 0) continue;
        for (const raw of rows) {
            const row = raw as Record<string, unknown> | null;
            if (!row) continue;
            if (numOf(row.rank, 0) !== rank || numOf(row.qualityLevel, 0) !== level) continue;
            return numOf(row.attack, 0);
        }
    }
    return 0;
}

export function equipLevelAttackOf(rows: readonly unknown[], level: number): number {
    if (level <= 0) return 0;
    for (const raw of rows) {
        const row = raw as Record<string, unknown> | null;
        if (row && numOf(row.equipLevel, 0) === level) return numOf(row.attack, 0);
    }
    return 0;
}

export interface IEquipRow {
    readonly resId: number;
    readonly equipType: number;
    readonly icon: string;
    readonly quality: number;
}

export function normalizeEquipRows(rows: readonly unknown[]): Map<number, IEquipRow> {
    const out = new Map<number, IEquipRow>();
    for (const row of rows) {
        const r = row as Record<string, unknown> | null;
        if (!r) continue;
        const resId = numOf(r.resId, 0);
        if (resId <= 0) continue;
        out.set(resId, {
            resId,
            equipType: numOf(r.equipType, 0),
            icon: strOf(r.icon),
            quality: numOf(r.quality, 0),
        });
    }
    return out;
}

export function equipPartOf(
    item: unknown,
    equipByResId: ReadonlyMap<number, IEquipRow>,
): IEquipPartInfo | null {
    const r = item as Record<string, unknown> | null;
    if (!r) return null;
    const equipId = numOf(r.equipId, 0);
    const row = equipByResId.get(equipId);
    if (!row || row.equipType <= 0) return null;
    const gems = Array.isArray(r.tlCmdGemInfo) ? r.tlCmdGemInfo : [];
    return {
        equipId,
        type: row.equipType,
        icon: row.icon,
        quality: row.quality,
        gemCount: gems.length,
    };
}

export function equipLevelOf(rows: readonly unknown[] | null | undefined, resId: number): number {
    let level = 0;
    for (const raw of rows ?? []) {
        const row = raw as Record<string, unknown> | null;
        if (!row) continue;
        if (numOf(row.equipId, 0) !== resId) continue;
        const value = numOf(row.level, 0);
        if (value <= 0) continue;
        if (level === 0 || value < level) level = value;
    }
    return level;
}

export interface IEquipSlotPlan {
    readonly partId: number;
    readonly entry: IRoleBagEntry | null;
    readonly level: number;
}

export function equipDisplayQuality(
    rankRows: readonly unknown[],
    rank: number,
    qualityLevel: number,
    fallbackQuality = 1,
): number {
    for (const level of [qualityLevel, qualityLevel - 1]) {
        if (level <= 0) continue;
        for (const raw of rankRows) {
            const row = raw as Record<string, unknown> | null;
            if (!row) continue;
            if (numOf(row.rank, 0) !== rank || numOf(row.qualityLevel, 0) !== level) continue;
            return numOf(row.quality, 0) || fallbackQuality || 1;
        }
    }
    return fallbackQuality || 1;
}

export function buildEquipSlotPlan(
    parts: readonly unknown[],
    pages: readonly unknown[],
    equipRows: readonly unknown[],
    rankRows: readonly unknown[] = [],
): IEquipSlotPlan[] {
    const refByResId = new Map<number, Record<string, unknown>>();
    for (const raw of equipRows) {
        const row = raw as Record<string, unknown> | null;
        if (!row) continue;
        const resId = numOf(row.resId, 0);
        if (resId > 0) refByResId.set(resId, row);
    }

    const equipped = new Map<number, Record<string, unknown>>();
    for (const raw of parts) {
        const p = raw as Record<string, unknown> | null;
        if (!p) continue;
        const partId = numOf(p.equipId, 0);
        const equip = p.equip as Record<string, unknown> | null | undefined;
        if (!equip) continue;
        if (partId >= 1 && partId <= ROLE_EQUIP_PART_COUNT) {
            equipped.set(partId, equip);
        }
    }

    const levels = new Map<number, number>();
    for (const rawPage of pages) {
        const page = rawPage as Record<string, unknown> | null;
        const rows = Array.isArray(page?.tlCmdEquip) ? (page.tlCmdEquip as unknown[]) : [];
        for (const rawRow of rows) {
            const row = rawRow as Record<string, unknown> | null;
            if (!row) continue;
            const resId = numOf(row.equipId, 0);
            const level = numOf(row.level, 0);
            if (resId <= 0 || level <= 0) continue;
            const prev = levels.get(resId);
            if (prev === undefined || level < prev) levels.set(resId, level);
        }
    }

    const out: IEquipSlotPlan[] = [];
    for (let partId = 1; partId <= ROLE_EQUIP_PART_COUNT; partId += 1) {
        const equip = equipped.get(partId);
        const resId = equip ? numOf(equip.resId, 0) : 0;
        const levelKey = equip ? (numOf(equip.baseId, 0) || resId) : 0;
        if (!equip || resId <= 0) {
            out.push({ partId, entry: null, level: 0 });
            continue;
        }
        const ref = refByResId.get(resId);
        const rank = numOf(equip.rank, 0);
        const qualityLevel = numOf(equip.curQuality, 0);
        const quality = qualityLevel > 0
            ? equipDisplayQuality(rankRows, rank, qualityLevel, ref ? numOf(ref.quality, 0) : 1)
            : (ref ? numOf(ref.quality, 0) : 0) || 1;
        out.push({
            partId,
            entry: {
                id: numOf(equip.uniqueId, 0),
                resId,
                kind: RoleBagKind.Equip,
                iconKey: ref ? String(ref.icon ?? '') : '',
                iconPath: '',
                name: ref ? String(ref.name ?? '') : '',
                desc: '',
                quality,
                rank,
                count: 1,
                equipped: true,
                upMark: false,
            },
            level: levels.get(levelKey) ?? 0,
        });
    }
    return out;
}

export function buildGemSockets(
    page: number,
    equipId: number,
    pages: readonly Pick<CmdEquipPage, 'page' | 'tlCmdEquip'>[],
): IRoleGemSocket[] {
    const equipment = pages.find(row => row.page === page)?.tlCmdEquip?.find(row => row.equipId === equipId);
    if (!equipment) return [];

    const gemIds = new Map<number, string>();
    for (const gem of equipment.tlCmdGemInfo ?? []) {
        const id = toIdString(gem.gemId);
        if (/^[1-9]\d*$/.test(id)) gemIds.set(gem.order, id);
    }
    return Array.from({ length: ROLE_GEM_SOCKET_COUNT }, (_, index) => ({
        page, equipId, order: index + 1, gemId: gemIds.get(index + 1) ?? '',
    }));
}

export function getGemChange(
    sockets: readonly IRoleGemSocket[],
    target: IRoleGemSocket,
    gem: IRoleGemEntry | null,
): RoleGemChangeEvent | null {
    const { page, equipId, order, gemId } = target;
    const current = sockets.find(socket => socket.page === page && socket.equipId === equipId && socket.order === order);
    if (!current || current.gemId !== gemId) return null;
    if (!gem) return gemId ? { kind: RoleGemChange.Down, payload: { equipId, page, order } } : null;
    if (gem.equipId !== equipId || gem.count <= 0 || sockets.some(socket => socket.gemId === gem.gemId)) return null;
    return gemId
        ? { kind: RoleGemChange.Replace, payload: { equipId, page, order, id: gem.gemId } }
        : { kind: RoleGemChange.On, payload: { equipId, page, id: gem.gemId } };
}
