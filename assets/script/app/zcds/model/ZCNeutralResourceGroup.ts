/**
 * 中立资源组合表（neutralResourceGroup）：地图点位仅配置 groupId，
 * 开局按 weight（万分比）抽取单个资源项并记录到快照，领取时按 resourceType 与 param 发放。
 */
import { ZCCardType, type ZCDeckCard } from './ZCCombatCatalog';
import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import { ZCNeutralResourceType } from '../../generated/refGen/ZCConfigEnums';

// 取值真源是 neutralResourceGroup.resourceType（登记单 tools/config/config_enums.json）。
export { ZCNeutralResourceType };

/**
 * 资源类型 = `neutralResourceGroup.resourceType` 的同值常量。
 *
 * 1 宝箱     —— `param` 是金币数字，只发金币
 * 2 金矿     —— `param` 是 `{resId}`，领到即在该格盖一座金矿（属性复用卡牌）
 * 3 兵团     —— `param` 是 `{resId, value}`，直接产 `value` 个该卡的兵
 * 4 神器充能 —— `param` 是充能点数，只给充能
 * 5 兵营     —— `param` 是 `{resId}`，领到即在该格盖一座兵营
 * 6 战斗Buff —— `param` 是 `{resId}`，`resId` 是 J 表光环 buff.key
 * 7 强化门   —— `param` 是 `{gateIds}`，引用 `neutralEnhanceGate` 表
 * 8 衍生地块 —— `param` 是 `{damageRate, speed}`（除草机）
 * 9 传送门   —— `param` 是 `{range, uses, cooldownSeconds}`
 * 10 号角    —— `param` 是 `{}`
 * 11 野怪    —— `param` 是 `{resId, wakeRange, reviveRate}`
 * 12 防御塔位 —— `param` 是 `{towerId, gold?, unlockSeconds?}` 或 `{empty: true, gold?, unlockSeconds?}`
 */

/** `resourceType` 的合法值集合；数字枚举的 `Object.values` 含反向名称，按 number 过滤。*/
const ZC_NEUTRAL_RESOURCE_TYPE_SET: ReadonlySet<number> = new Set(
    Object.values<unknown>(ZCNeutralResourceType).filter((value): value is number => typeof value === 'number'),
);

/** 集合判定而非区间：资源类型增减时自动跟随，不在编译处同步上界。*/
function isZCNeutralResourceType(value: unknown): value is ZCNeutralResourceType {
    return typeof value === 'number' && ZC_NEUTRAL_RESOURCE_TYPE_SET.has(value);
}

/**
 * 格子上的表现键（不是业务类型）。
 *
 * 业务类型（`resourceType`）决定发什么，表现键决定画什么：
 * 一个 `type=1` 的资源项既可能画金币图（`gold`）也可能画宝箱图（`chest`），
 * 取决于表里的 `icon` 列。视图只认这个键。
*/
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

/** 表里 `icon` 列允许的静态图键（其它值视为没配图，走类型默认）。*/
const ZC_NEUTRAL_ICON_KEYS: ReadonlySet<string> = new Set<string>([
    ZCNeutralResourceVisual.Gold,
    ZCNeutralResourceVisual.Mine,
    ZCNeutralResourceVisual.Chest,
]);

/** 一个资源项 = 表里的一行（同组多行组成一个抽取池）。*/
export interface IZCNeutralResourceItem {
    readonly feature?: IZCNeutralFeatureConfig;
    /** 资源项 id（表 `id` 列）；全局唯一，快照里存的就是它。*/
    readonly id: number;
    readonly groupId: number;
    readonly groupName: string;
    readonly resourceType: ZCNeutralResourceType;
    /** 组内抽取权重（万分比）；`0` = 不参与抽取。*/
    readonly weight: number;
    /** `resourceType=1` 时的金币数。*/
    readonly gold: number;
    /** `resourceType=4` 时的充能点数。*/
    readonly artifactCharge: number;
    /** `resourceType=2/3/5` 引用的卡牌 id（`pvpCard.id`）。*/
    readonly cardId: string | null;
    /** `resourceType=3` 直接产出的兵数。*/
    readonly unitCount: number;
    /** `resourceType=6` 引用的 J 表光环 buff key。*/
    readonly buffKey: string | null;
    /** 格子上画什么。*/
    readonly territoryIcon?: string;
    readonly visual: ZCNeutralResourceVisual;
    /** 塔位抽到空项时没有塔 ID。 */
    readonly towerId?: number;
    /** 塔位建塔所需对局金币。 */
    readonly towerCost?: number;
    /** 塔位解锁所需对局时间（秒）。 */
    readonly unlockSeconds?: number;
}

/** 一个组合 = 同一 `groupId` 的若干资源项。*/
export interface IZCNeutralResourceGroup {
    readonly groupId: number;
    readonly name: string;
    readonly items: readonly IZCNeutralResourceItem[];
}

/** 编译后的全量组合目录：支持按 groupId 查组合以及按 itemId 直查。*/
export interface IZCNeutralResourceCatalog {
    readonly groups: ReadonlyMap<number, IZCNeutralResourceGroup>;
    readonly items: ReadonlyMap<number, IZCNeutralResourceItem>;
}

const EMPTY_CATALOG: IZCNeutralResourceCatalog = { groups: new Map(), items: new Map() };

/**
 * 将配置表原始行编译为组合目录并执行形状校验。
 *
 * @param rows neutralResourceGroup 表原始行
 * @param cards 本局卡牌目录编译结果，用于引用与类型校验
 * @param gateRows neutralEnhanceGate 表原始行
 * @param towerIds towerDefence 表合法防御塔 ID 集合（可选，传入时校验塔位引用）
 */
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

/** 当前目录（用例断言用，业务代码请用下面的窄接口）。*/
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

/** 表现键：除宝箱与金矿读取 `icon` 外，其余类型均由业务类型固定映射。*/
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

export type ZCGateEffect = 'add' | 'multiply' | 'shrink' | 'enlarge';
const GATE_EFFECT_BY_TYPE: Readonly<Record<number, ZCGateEffect>> = {
    1: 'add',
    2: 'multiply',
    3: 'enlarge',
    4: 'shrink',
};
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
    // Cocos Creator 3.8.8 的 Android V8 无法解析 Unicode 属性转义。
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
    if (((effect === 'add' || effect === 'multiply') && (!Number.isSafeInteger(row.value) || Number(row.value) < 1))
        || (effect === 'multiply' && Number(row.windowSeconds) <= 0)
        || (effect === 'enlarge' && (Number(row.scale) <= 1 || Number(row.hpRate) <= 1))
        || (effect === 'shrink' && (Number(row.scale) <= 0 || Number(row.scale) >= 1 || Number(row.windowSeconds) <= 0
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

/** 数字参数（宝箱金币 / 充能点数）：正整数，允许 0 表示「只占位、不发」。*/
function nonNegativeInt(value: unknown, where: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new Error(`${where} 必须是非负整数：${String(value)}`);
    }
    return value;
}

/** 对象参数：只认 `resId`（可带 `value`），拒绝数组与多余字段。*/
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

/**
 * 引用的卡牌必须存在且类型对得上。
 *
 * 「兵团」（`type=3`）与「野怪」（`type=11`）引用的必须是兵营/怪物卡（`type=2`）而不是建筑卡 ——
 * 它们要 `unitId` 才能产兵或创建野怪；「金矿」「兵营」各自引用同级建筑卡。
 */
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

/** 取组合；未知 groupId 返回 null（地图配错时由编辑器侧拦，运行时不当成崩溃）。*/
export function neutralResourceGroupOf(groupId: number | null | undefined): IZCNeutralResourceGroup | null {
    if (!Number.isInteger(groupId)) return null;
    return getZCNeutralResourceCatalog().groups.get(groupId as number) ?? null;
}

/** 取资源项；`null` / 未知 id 返回 null（调用侧不必判空两层）。*/
export function neutralResourceItemOf(itemId: number | null | undefined): IZCNeutralResourceItem | null {
    if (!Number.isInteger(itemId)) return null;
    return getZCNeutralResourceCatalog().items.get(itemId as number) ?? null;
}

/** 表现键；未知 id 返回 null（视图据此不画图标）。*/
export function neutralResourceVisualOf(itemId: number | null | undefined): ZCNeutralResourceVisual | null {
    return neutralResourceItemOf(itemId)?.visual ?? null;
}

/**
 * 组内按 `weight`（万分比）抽一个资源项。
 *
 * 全部权重为 0（表里标注「草稿」的组合）⇒ 返回 `null`：该点位本局不出资源，
 * 这不是错误，但别把它当成"抽到了空"去发奖。
 * 权重合计不等于 10000 时按实际合计归一（改名中值不抛，避免策划调数值就炸对局）。
 */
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
    // 单项也要消耗一次随机数：整局的随机序列是共享的，这里少抽一次会让后面的
    // 地块类型 / 抽卡序列整体偏移（对局表现会跟改版前不一致，且固定 seed 的用例会莫名变红）。
    const total = pool.reduce((sum, item) => sum + item.weight, 0);
    let cursor = clampZCNeutralRandom(random) * total;
    for (const item of pool) {
        cursor -= item.weight;
        if (cursor < 0) return item;
    }
    return pool[pool.length - 1];
}

/**
 * 选点阶段/未抽签时的预览项：组内权重最高者（并列取靠前的行）。
 *
 * 选点阶段资源还没落地（进游戏才抽），只能按这个"最可能的那个"显示图标；
 * 与旧实现「取 pool 里权重最高的资源 id」同口径。非塔组合若全部 `weight === 0`（草稿池），
 * 为兼容旧预览表现仍回退首行（与正式开局 `drawZCNeutralResourceItem` 返回 `null` 不同）。
 */
export function previewZCNeutralResourceItem(groupId: number | null | undefined): IZCNeutralResourceItem | null {
    const group = neutralResourceGroupOf(groupId);
    if (!group) return null;
    let best: IZCNeutralResourceItem | null = null;
    for (const item of group.items) {
        if (item.weight <= 0 || (item.resourceType === ZCNeutralResourceType.Tower && item.towerId === undefined)) continue;
        if (!best || item.weight > best.weight) best = item;
    }
    return best ?? group.items.find(item => item.resourceType !== ZCNeutralResourceType.Tower) ?? null;
}

/** 塔位组由客户端地图提供，普通资源组合仍可由后端冻结。 */
export function isZCTowerResourceGroup(groupId: number): boolean {
    return neutralResourceGroupOf(groupId)?.items[0]?.resourceType === ZCNeutralResourceType.Tower;
}

/** 该资源项领取后要盖一座建筑（金矿 / 兵营）；其余类型只发资源。*/
export function isZCNeutralResourceBuilding(item: IZCNeutralResourceItem | null | undefined): boolean {
    return item?.resourceType === ZCNeutralResourceType.Mine || item?.resourceType === ZCNeutralResourceType.Barracks;
}

/** 格上当前是否驻守着尚未被击败/归属的觉醒中立野怪。*/
export function isZCAwakeMonster(
    hex: Readonly<{ neutralResourceId?: number; hp: number; neutralFeature?: Readonly<{ awake?: boolean; claimed?: boolean }> }>,
): boolean {
    return neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Monster
        && hex.neutralFeature?.awake === true && !hex.neutralFeature.claimed && hex.hp > 0;
}

/** 抽签用随机数：[0,1) 夹紧，避免 `random()` 返回 1 时游标落在末项之外。*/
function clampZCNeutralRandom(random: () => number): number {
    const value = random();
    return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999999, value)) : 0;
}
