import { ZCCardType, type ZCDeckCard } from './ZCCombatCatalog';
import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import { ZCNeutralResourceType } from '../../generated/refGen/ZCConfigEnums';

export { ZCNeutralResourceType };

const ZC_NEUTRAL_RESOURCE_TYPE_SET: ReadonlySet<number> = new Set(
    Object.values<unknown>(ZCNeutralResourceType).filter((value): value is number => typeof value === 'number'),
);

function isZCNeutralResourceType(value: unknown): value is ZCNeutralResourceType {
    return typeof value === 'number' && ZC_NEUTRAL_RESOURCE_TYPE_SET.has(value);
}

export enum ZCNeutralResourceVisual {
    Gold = 'gold',
    Mine = 'mine',
    Chest = 'chest',
    UnitCap = 'unit_cap',
    ArtifactCharge = 'artifact_charge',
    Barracks = 'barracks',
    Buff = 'buff',
    Gate = 'gate',
    Extension = 'extension',
    Portal = 'portal',
    Horn = 'horn',
    Monster = 'monster',
    Tower = 'tower',
}

const ZC_NEUTRAL_ICON_KEYS: ReadonlySet<string> = new Set<string>([
    ZCNeutralResourceVisual.Gold,
    ZCNeutralResourceVisual.Mine,
    ZCNeutralResourceVisual.Chest,
]);

export interface IZCNeutralResourceItem {
    readonly feature?: IZCNeutralFeatureConfig;

    readonly id: number;
    readonly groupId: number;
    readonly groupName: string;
    readonly resourceType: ZCNeutralResourceType;

    readonly weight: number;

    readonly gold: number;

    readonly artifactCharge: number;

    readonly cardId: string | null;

    readonly unitCount: number;

    readonly buffKey: string | null;

    readonly territoryIcon?: string;
    readonly visual: ZCNeutralResourceVisual;

    readonly towerId?: number;

    readonly towerCost?: number;

    readonly unlockSeconds?: number;
}

export interface IZCNeutralResourceGroup {
    readonly groupId: number;
    readonly name: string;
    readonly items: readonly IZCNeutralResourceItem[];
}

export interface IZCNeutralResourceCatalog {
    readonly groups: ReadonlyMap<number, IZCNeutralResourceGroup>;
    readonly items: ReadonlyMap<number, IZCNeutralResourceItem>;
}

const EMPTY_CATALOG: IZCNeutralResourceCatalog = { groups: new Map(), items: new Map() };

export function compileZCNeutralResourceCatalog(
    rows: readonly Record<string, unknown>[],
    cards: ReadonlyMap<string, ZCDeckCard>,
    gateRows: readonly Record<string, unknown>[] = [],
    towerIds?: ReadonlySet<number>,
): IZCNeutralResourceCatalog {
    const groupDrafts = new Map<number, { groupId: number; name: string; items: IZCNeutralResourceItem[] }>();
    const items = new Map<number, IZCNeutralResourceItem>();
    for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const where = `neutralResourceGroup[${index}]`;
        const groupId = row.groupId;
        const id = row.id;
        if (!Number.isInteger(groupId) || (groupId as number) <= 0) throw new Error(`${where}.groupId 必须是正整数`);
        if (!Number.isInteger(id) || (id as number) <= 0) throw new Error(`${where}.id 必须是正整数`);
        if (items.has(id as number)) throw new Error(`${where}.id 重复：${id}`);
        const groupName = typeof row.groupName === 'string' ? row.groupName.trim() : '';
        if (!groupName) throw new Error(`${where}.groupName 不能为空`);
        const resourceType = row.resourceType;
        if (!isZCNeutralResourceType(resourceType)) {
            throw new Error(`${where}.resourceType 不支持：${String(resourceType)}`);
        }
        const weight = row.weight;
        if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
            throw new Error(`${where}.weight 必须是非负数`);
        }
        const parsed = parseZCNeutralResourceSpec(resourceType, row.param, where, cards, gateRows, towerIds);
        const icon = typeof row.icon === 'string' && ZC_NEUTRAL_ICON_KEYS.has(row.icon) ? row.icon : null;
        const territoryIcon = resourceType === ZCNeutralResourceType.Monster
            && row.icon !== 0 && row.icon !== '0' && row.icon !== undefined && row.icon !== null
            ? parseMonsterTerritoryIcon(row.icon, where)
            : undefined;
        const item: IZCNeutralResourceItem = {
            id: id as number,
            groupId: groupId as number,
            groupName,
            resourceType,
            weight,
            gold: parsed.gold,
            artifactCharge: parsed.artifactCharge,
            cardId: parsed.cardId,
            unitCount: parsed.unitCount,
            buffKey: parsed.buffKey,
            ...(parsed.feature ? { feature: parsed.feature } : {}),
            ...(parsed.towerId !== undefined ? { towerId: parsed.towerId } : {}),
            ...(parsed.towerCost !== undefined ? { towerCost: parsed.towerCost } : {}),
            ...(parsed.unlockSeconds !== undefined ? { unlockSeconds: parsed.unlockSeconds } : {}),
            ...(territoryIcon !== undefined ? { territoryIcon } : {}),
            visual: neutralVisualOf(resourceType, icon),
        };
        items.set(item.id, item);
        const draft = groupDrafts.get(item.groupId);
        if (draft) {
            if ((draft.items[0].resourceType === ZCNeutralResourceType.Tower) !== (item.resourceType === ZCNeutralResourceType.Tower)) {
                throw new Error(`${where} 防御塔与普通资源不能在同一组合`);
            }
            draft.items.push(item);
        } else {
            groupDrafts.set(item.groupId, { groupId: item.groupId, name: groupName, items: [item] });
        }
    }
    const groups = new Map<number, IZCNeutralResourceGroup>();
    for (const [groupId, draft] of groupDrafts) {
        groups.set(groupId, { groupId: draft.groupId, name: draft.name, items: Object.freeze(draft.items) });
    }
    return { groups, items };
}

export function getZCNeutralResourceCatalog(): IZCNeutralResourceCatalog {
    return ZC_RUNTIME_CONFIG.snapshot.neutralResources ?? EMPTY_CATALOG;
}

const TOWER_PARAM_KEYS: ReadonlySet<string> = new Set(['towerId', 'empty', 'gold', 'unlockSeconds']);

function parseTowerResource(
    param: unknown,
    where: string,
    towerIds?: ReadonlySet<number>,
): Pick<IZCNeutralResourceItem, 'towerId' | 'towerCost' | 'unlockSeconds'> {
    if (!param || typeof param !== 'object' || Array.isArray(param)) throw new Error(`${where}.param 必须配置塔 ID 或空项`);
    const record = param as Record<string, unknown>;
    for (const key of Object.keys(record)) {
        if (!TOWER_PARAM_KEYS.has(key)) throw new Error(`${where}.param 出现未知字段：${key}`);
    }
    const { towerId, empty, gold, unlockSeconds } = record;
    const extra: { towerCost?: number; unlockSeconds?: number } = {};
    if (gold !== undefined) {
        if (typeof gold !== 'number' || !Number.isInteger(gold) || gold < 0) {
            throw new Error(`${where}.param.gold 必须是非负整数`);
        }
        extra.towerCost = gold;
    }
    if (unlockSeconds !== undefined) {
        if (typeof unlockSeconds !== 'number' || !Number.isFinite(unlockSeconds) || unlockSeconds < 0) {
            throw new Error(`${where}.param.unlockSeconds 必须是非负数`);
        }
        extra.unlockSeconds = unlockSeconds;
    }
    if (empty === true && towerId === undefined) return extra;
    if (empty !== undefined) throw new Error(`${where}.param.empty 无效`);
    const id = typeof towerId === 'string' && /^\d+$/.test(towerId) ? Number(towerId) : towerId;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id > 0xffffffff) {
        throw new Error(`${where}.param.towerId 必须是有效的防御塔 ID`);
    }
    if (towerIds && !towerIds.has(id)) {
        throw new Error(`${where}.param.towerId 引用了不存在的防御塔：${id}`);
    }
    return { towerId: id, ...extra };
}

function neutralVisualOf(
    resourceType: ZCNeutralResourceType,
    icon: string | null,
): ZCNeutralResourceVisual {
    switch (resourceType) {
        case ZCNeutralResourceType.Gate: return ZCNeutralResourceVisual.Gate;
        case ZCNeutralResourceType.Extension: return ZCNeutralResourceVisual.Extension;
        case ZCNeutralResourceType.Portal: return ZCNeutralResourceVisual.Portal;
        case ZCNeutralResourceType.Horn: return ZCNeutralResourceVisual.Horn;
        case ZCNeutralResourceType.Monster: return ZCNeutralResourceVisual.Monster;
        case ZCNeutralResourceType.Tower: return ZCNeutralResourceVisual.Tower;
        case ZCNeutralResourceType.Unit: return ZCNeutralResourceVisual.UnitCap;
        case ZCNeutralResourceType.ArtifactCharge: return ZCNeutralResourceVisual.ArtifactCharge;
        case ZCNeutralResourceType.Barracks: return ZCNeutralResourceVisual.Barracks;
        case ZCNeutralResourceType.BattleBuff: return ZCNeutralResourceVisual.Buff;
        case ZCNeutralResourceType.Mine: return icon ? (icon as ZCNeutralResourceVisual) : ZCNeutralResourceVisual.Mine;
        case ZCNeutralResourceType.Chest: return icon ? (icon as ZCNeutralResourceVisual) : ZCNeutralResourceVisual.Chest;
        default: {
            const exhaustive: never = resourceType;
            throw new Error(`未处理的中立资源类型：${String(exhaustive)}`);
        }
    }
}

export enum ZCGateEffect {
    Add = 'add',
    Multiply = 'multiply',
    Shrink = 'shrink',
    Enlarge = 'enlarge',
}
const GATE_EFFECT_BY_TYPE: Readonly<Record<number, ZCGateEffect>> = Object.freeze({
    1: ZCGateEffect.Add,
    2: ZCGateEffect.Multiply,
    3: ZCGateEffect.Enlarge,
    4: ZCGateEffect.Shrink,
});
export const ZC_GATE_EFFECTS: readonly ZCGateEffect[] = Object.freeze(Object.values(GATE_EFFECT_BY_TYPE));

export interface IZCNeutralFeatureConfig {
    readonly id?: number;
    readonly gates?: readonly IZCNeutralFeatureConfig[];
    readonly effect?: ZCGateEffect;
    readonly value?: number;
    readonly cooldownSeconds?: number;
    readonly windowSeconds?: number;
    readonly scale?: number;
    readonly hpRate?: number;
    readonly range?: number;
    readonly uses?: number;
    readonly speed?: number;
    readonly damageRate?: number;
    readonly moveMultiplier?: number;
    readonly attackSpeedMultiplier?: number;
    readonly damageMultiplier?: number;
    readonly resId?: string;
    readonly wakeRange?: number;
    readonly reviveRate?: number;
}

function parseMonsterTerritoryIcon(value: unknown, where: string): string {

    if (typeof value !== 'string' || !/^[A-Za-z0-9\u4e00-\u9fff_-]+$/.test(value)) {
        throw new Error(`${where}.icon 地表资源名无效`);
    }
    return value;
}

function parseNeutralFeature(type: number, param: unknown, where: string,
    cards: ReadonlyMap<string, ZCDeckCard>, gateRows: readonly Record<string, unknown>[]): IZCNeutralFeatureConfig {
    if (!param || typeof param !== 'object' || Array.isArray(param)) throw new Error(`${where}.param 必须是对象`);
    const data = param as Record<string, unknown>;
    const allowed = type === ZCNeutralResourceType.Gate
        ? ['gateIds']
        : type === ZCNeutralResourceType.Portal ? ['range', 'uses', 'cooldownSeconds']
        : type === ZCNeutralResourceType.Extension ? ['damageRate', 'speed']
        : type === ZCNeutralResourceType.Monster ? ['resId', 'wakeRange', 'reviveRate'] : [];
    for (const key of Object.keys(data)) {
        if (!allowed.includes(key)) throw new Error(`${where}.param 出现未知字段：${key}`);
    }
    if (type === ZCNeutralResourceType.Gate) {
        if (!Array.isArray(data.gateIds) || !data.gateIds.length || new Set(data.gateIds).size !== data.gateIds.length) {
            throw new Error(`${where}.param.gateIds 必须是非空且不重复的ID列表`);
        }
        const gates = data.gateIds.map(id => {
            const matches = gateRows.filter(row => row.id === id);
            if (!Number.isSafeInteger(id) || id <= 0 || matches.length !== 1) throw new Error(`${where}.param.gateIds 引用无效：${id}`);
            return parseEnhanceGate(matches[0], `${where}.gate[${id}]`);
        });
        if (new Set(gates.map(gate => gate.effect)).size !== gates.length) throw new Error(`${where}.param.gateIds 效果不可重复`);
        return { gates };
    }
    if (type === ZCNeutralResourceType.Portal || type === ZCNeutralResourceType.Extension) {
        for (const key of allowed) {
            if (typeof data[key] !== 'number' || !Number.isFinite(data[key]) || (data[key] as number) < 0
                || (key !== 'cooldownSeconds' && key !== 'damageRate' && (data[key] as number) === 0)) {
                throw new Error(`${where}.param.${key} 无效`);
            }
        }
        if (type === ZCNeutralResourceType.Portal && (!Number.isSafeInteger(data.range) || !Number.isSafeInteger(data.uses))) {
            throw new Error(`${where}.param.range/uses 必须是正整数`);
        }
    }
    if (type === ZCNeutralResourceType.Monster) {
        if (typeof data.resId !== 'string' || !data.resId.trim()) throw new Error(`${where}.param.resId 必须是卡牌ID字符串`);
        requireCard(data.resId, ZCCardType.Barracks, where, cards, true);
        for (const key of ['wakeRange']) {
            if (!Number.isSafeInteger(data[key]) || (data[key] as number) < 1) throw new Error(`${where}.param.${key} 必须是正整数`);
        }
        if (typeof data.reviveRate !== 'number' || !Number.isFinite(data.reviveRate) || data.reviveRate <= 0) {
            throw new Error(`${where}.param.reviveRate 必须大于0`);
        }
    }
    return data as IZCNeutralFeatureConfig;
}

function parseEnhanceGate(row: Record<string, unknown>, where: string): IZCNeutralFeatureConfig {
    const effectType = row.effectType;
    const effect = typeof effectType === 'number' && Number.isInteger(effectType) ? GATE_EFFECT_BY_TYPE[effectType] : undefined;
    if (!effect) throw new Error(`${where}.effectType 无效`);
    for (const key of ['value', 'scale', 'hpRate', 'windowSeconds', 'cooldownSeconds', 'attackSpeedMultiplier', 'moveMultiplier', 'damageMultiplier']) {
        if (typeof row[key] !== 'number' || !Number.isFinite(row[key]) || (row[key] as number) < 0) throw new Error(`${where}.${key} 必须是非负数`);
    }
    if (((effect === ZCGateEffect.Add || effect === ZCGateEffect.Multiply) && (!Number.isSafeInteger(row.value) || Number(row.value) < 1))
        || (effect === ZCGateEffect.Multiply && Number(row.windowSeconds) <= 0)
        || (effect === ZCGateEffect.Enlarge && (Number(row.scale) <= 1 || Number(row.hpRate) <= 1))
        || (effect === ZCGateEffect.Shrink && (Number(row.scale) <= 0 || Number(row.scale) >= 1 || Number(row.windowSeconds) <= 0
            || Number(row.attackSpeedMultiplier) <= 0 || Number(row.moveMultiplier) <= 0 || Number(row.damageMultiplier) <= 0))) {
        throw new Error(`${where} 效果参数无效`);
    }
    return {
        id: row.id as number,
        effect,
        value: row.value as number,
        scale: row.scale as number,
        hpRate: row.hpRate as number,
        windowSeconds: row.windowSeconds as number,
        cooldownSeconds: row.cooldownSeconds as number,
        attackSpeedMultiplier: row.attackSpeedMultiplier as number,
        moveMultiplier: row.moveMultiplier as number,
        damageMultiplier: row.damageMultiplier as number,
    };
}

interface IZCParsedSpec {
    readonly gold: number;
    readonly artifactCharge: number;
    readonly cardId: string | null;
    readonly unitCount: number;
    readonly buffKey: string | null;
    readonly feature?: IZCNeutralFeatureConfig;
    readonly towerId?: number;
    readonly towerCost?: number;
    readonly unlockSeconds?: number;
}

const NO_PARAM: IZCParsedSpec = {
    gold: 0, artifactCharge: 0, cardId: null, unitCount: 0, buffKey: null,
};

function nonNegativeInt(value: unknown, where: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new Error(`${where} 必须是非负整数：${String(value)}`);
    }
    return value;
}

function parseParamObject(param: unknown, where: string, allowValue: boolean): { resId: string; value: number } {
    if (!param || typeof param !== 'object' || Array.isArray(param)) {
        throw new Error(`${where} 必须是 {"resId":"…"} 形式的对象`);
    }
    const record = param as Record<string, unknown>;
    const resId = record.resId;
    if (typeof resId !== 'string' || !resId.trim()) throw new Error(`${where}.resId 必须是非空字符串`);
    for (const key of Object.keys(record)) {
        if (key !== 'resId' && !(allowValue && key === 'value')) {
            throw new Error(`${where} 出现未知字段：${key}`);
        }
    }
    if (!allowValue) return { resId, value: 0 };
    return { resId, value: nonNegativeInt(record.value, `${where}.value`) };
}

function parseZCNeutralResourceSpec(
    resourceType: ZCNeutralResourceType,
    param: unknown,
    where: string,
    cards: ReadonlyMap<string, ZCDeckCard>,
    gateRows: readonly Record<string, unknown>[],
    towerIds?: ReadonlySet<number>,
): IZCParsedSpec {
    switch (resourceType) {
        case ZCNeutralResourceType.Chest:
            return { ...NO_PARAM, gold: nonNegativeInt(param, `${where}.param（宝箱金币）`) };
        case ZCNeutralResourceType.ArtifactCharge:
            return { ...NO_PARAM, artifactCharge: nonNegativeInt(param, `${where}.param（充能点数）`) };
        case ZCNeutralResourceType.Mine: {
            const { resId } = parseParamObject(param, `${where}.param（金矿）`, false);
            return { ...NO_PARAM, cardId: requireCard(resId, ZCCardType.Mine, where, cards) };
        }
        case ZCNeutralResourceType.Barracks: {
            const { resId } = parseParamObject(param, `${where}.param（兵营）`, false);
            return { ...NO_PARAM, cardId: requireCard(resId, ZCCardType.Barracks, where, cards) };
        }
        case ZCNeutralResourceType.Unit: {
            const { resId, value } = parseParamObject(param, `${where}.param（兵团）`, true);
            if (value <= 0) throw new Error(`${where}.param.value 必须是正整数（兵团数量）`);
            return { ...NO_PARAM, cardId: requireCard(resId, ZCCardType.Barracks, where, cards), unitCount: value };
        }
        case ZCNeutralResourceType.BattleBuff: {
            const { resId } = parseParamObject(param, `${where}.param（战斗Buff）`, false);
            return { ...NO_PARAM, buffKey: resId };
        }
        case ZCNeutralResourceType.Gate:
        case ZCNeutralResourceType.Extension:
        case ZCNeutralResourceType.Portal:
        case ZCNeutralResourceType.Horn:
        case ZCNeutralResourceType.Monster:
            return { ...NO_PARAM, feature: parseNeutralFeature(resourceType, param, where, cards, gateRows) };
        case ZCNeutralResourceType.Tower:
            return { ...NO_PARAM, ...parseTowerResource(param, where, towerIds) };
        default: {
            const exhaustive: never = resourceType;
            throw new Error(`${where}.resourceType 不支持：${String(exhaustive)}`);
        }
    }
}

function requireCard(
    resId: string,
    expected: ZCCardType,
    where: string,
    cards: ReadonlyMap<string, ZCDeckCard>,
    requireUnitId = false,
): string {
    const card = cards.get(resId);
    if (!card) throw new Error(`${where}.param.resId 引用了不存在的卡牌：${resId}`);
    if (card.type !== expected) {
        throw new Error(`${where}.param.resId（${resId}）卡牌类型应为 ${expected}，实际是 ${card.type}`);
    }
    if (requireUnitId && Object.prototype.hasOwnProperty.call(card, 'unitId') && !card.unitId) {
        throw new Error(`${where}.param.resId（${resId}）缺少 unitId`);
    }
    return resId;
}

export function neutralResourceGroupOf(groupId: number | null | undefined): IZCNeutralResourceGroup | null {
    if (!Number.isInteger(groupId)) return null;
    return getZCNeutralResourceCatalog().groups.get(groupId as number) ?? null;
}

export function neutralResourceItemOf(itemId: number | null | undefined): IZCNeutralResourceItem | null {
    if (!Number.isInteger(itemId)) return null;
    return getZCNeutralResourceCatalog().items.get(itemId as number) ?? null;
}

export function neutralResourceVisualOf(itemId: number | null | undefined): ZCNeutralResourceVisual | null {
    return neutralResourceItemOf(itemId)?.visual ?? null;
}

export function drawZCNeutralResourceItem(
    groupId: number | null | undefined,
    random: () => number,
    towerIds?: ReadonlySet<number>,
): IZCNeutralResourceItem | null {
    const group = neutralResourceGroupOf(groupId);
    if (!group) return null;
    const pool = group.items.filter(item => item.weight > 0 && (item.resourceType !== ZCNeutralResourceType.Tower
        || item.towerId === undefined || towerIds === undefined || towerIds.has(item.towerId)));
    if (!pool.length) return null;

    const total = pool.reduce((sum, item) => sum + item.weight, 0);
    let cursor = clampZCNeutralRandom(random) * total;
    for (const item of pool) {
        cursor -= item.weight;
        if (cursor < 0) return item;
    }
    return pool[pool.length - 1];
}

export function previewZCNeutralResourceItem(groupId: number | null | undefined): IZCNeutralResourceItem | null {
    const group = neutralResourceGroupOf(groupId);
    if (!group) return null;
    if (group.items[0]?.resourceType === ZCNeutralResourceType.Tower) return group.items[0];
    let best: IZCNeutralResourceItem | null = null;
    for (const item of group.items) {
        if (item.weight <= 0) continue;
        if (!best || item.weight > best.weight) best = item;
    }
    return best ?? group.items[0] ?? null;
}

export function isZCTowerResourceGroup(groupId: number): boolean {
    return neutralResourceGroupOf(groupId)?.items[0]?.resourceType === ZCNeutralResourceType.Tower;
}

export function isZCNeutralResourceBuilding(item: IZCNeutralResourceItem | null | undefined): boolean {
    return item?.resourceType === ZCNeutralResourceType.Mine || item?.resourceType === ZCNeutralResourceType.Barracks;
}

export function isZCAwakeMonster(
    hex: Readonly<{ neutralResourceId?: number; hp: number; neutralFeature?: Readonly<{ awake?: boolean; claimed?: boolean }> }>,
): boolean {
    return neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Monster
        && hex.neutralFeature?.awake === true && !hex.neutralFeature.claimed && hex.hp > 0;
}

function clampZCNeutralRandom(random: () => number): number {
    const value = random();
    return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999999, value)) : 0;
}
