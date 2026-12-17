import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
import type { ZCCaptainSkinDefinition, ZCTowerDefinition } from './ZCPvpConfigCompiler';
import { ZCBuildingType } from './ZCGameTypes';
import {
    ZCAttackTrait, ZCCampTrait, ZCCardRarity, ZCCardType,
    ZCCombatEventType, ZCSkillTrigger,
} from '../../generated/refGen/ZCConfigEnums';
import { zcNumericEnumValues } from './ZCEnumValues';
import { getZCModifierCatalogs, type ZCModifierCatalogs } from './ZCModifierRuntime';
import {
    ZC_ATTACK_TRAIT_NAMES, ZC_CAMP_TRAIT_NAMES, ZC_CARD_RARITY_META, ZC_CARD_TYPE_NAMES,
} from '../../generated/refGen/ZCConfigEnumMeta';

export type ZCUnitId = string;

const ZC_ATTACK_TRAITS: readonly ZCAttackTrait[] = zcNumericEnumValues<ZCAttackTrait>(ZCAttackTrait);
const ZC_CAMP_TRAITS: readonly ZCCampTrait[] = zcNumericEnumValues<ZCCampTrait>(ZCCampTrait);
const ZC_CARD_RARITIES: readonly ZCCardRarity[] = zcNumericEnumValues<ZCCardRarity>(ZCCardRarity);
const ZC_CARD_TYPES: readonly ZCCardType[] = zcNumericEnumValues<ZCCardType>(ZCCardType);
export {
    ZCAttackTrait, ZC_ATTACK_TRAITS,
    ZCCampTrait, ZC_CAMP_TRAITS,
    ZCCardRarity, ZC_CARD_RARITIES,
    ZCCardType, ZC_CARD_TYPES,
    ZCCombatEventType, ZCSkillTrigger,
    ZC_ATTACK_TRAIT_NAMES, ZC_CAMP_TRAIT_NAMES, ZC_CARD_TYPE_NAMES,
};

export const ZC_EMPOWERED_FX_SCALE = 1.2;

export interface ZCAttackProfile {
    skillId: number;
    name: string;
    mode: ZCCombatEventType;
    effectKey?: string;
    projectileKey?: string;
    projectileSpeed?: number;
    collisionRadius?: number;
    areaRadius?: number;
    empoweredEvery?: number;
    empoweredSkillId?: number;

    secondarySkillId?: number;

    trigger?: ZCSkillTrigger;

    cooldown?: number;

    damageRate?: number;
    effectPrefabPath?: string;

    chargeDistance?: number;

    chargeSpeedScale?: number;

    impactEffectPrefabPath?: string;

    impactEffectAnchor?: number;

    durationSeconds?: number;

    penetrateRange?: number;
    waves?: number;
    slowRatio?: number;

    onHitStatusId?: string;

    legacyEffectKeys?: readonly string[];
}

export interface ZCUnitDefinition {
    unitId: ZCUnitId;
    captain?: true;
    name: string;

    headIcon?: string;

    rarity?: ZCCardRarity;
    maxHp: number;
    attack: number;
    moveSpeed: number;
    attackRange: number;
    attackInterval: number;
    attackDuration: number;
    attackHitTime: number;
    bodyRadius: number;

    valueFactor?: number;
    spawnSeconds: number;
    flying: boolean;
    canAttackAir: boolean;
    hero: boolean;
    prefabPath: string;

    prefabSize: number;

    gameEndPrefabSize: number;
    attackProfile: ZCAttackProfile;

    empoweredProfile?: ZCAttackProfile;

    secondaryProfile?: ZCAttackProfile;
}

const ZC_CARD_TYPE_VALUES: ReadonlySet<number> = new Set(ZC_CARD_TYPES);

export function isZCCardType(value: unknown): value is ZCCardType {
    return typeof value === 'number' && ZC_CARD_TYPE_VALUES.has(value);
}

export function cardTypeToBuilding(type: ZCCardType): ZCBuildingType | null {
    if (type === ZCCardType.Mine) return ZCBuildingType.Mine;
    if (type === ZCCardType.Barracks) return ZCBuildingType.Barracks;
    if (type === ZCCardType.Tower) return ZCBuildingType.Tower;
    if (type === ZCCardType.Hq) return ZCBuildingType.Hq;
    return null;
}

export interface ZCCardTraits {
    attack: ZCAttackTrait;
    camp: ZCCampTrait;
}

export interface ZCDeckCard {
    id: string;
    name: string;
    type: ZCCardType;
    rarity: ZCCardRarity;

    unitId?: ZCUnitId;

    unitPrefabPath?: string;

    prefabSize: number;
    traits?: ZCCardTraits;

    buildSeconds: number;

    cycleSeconds: number;

    baseHp: number;

    cycleBaseValue: number;

    cyclePerTierValue: number;

    buildDigGoldNum: number;

    headIcon?: string;

    buildIcon?: string;

    skillIds: readonly number[];
}

export function getPlayerDeck(): readonly ZCDeckCard[] {
    return ZC_RUNTIME_CONFIG.snapshot.playerDeck ?? [];
}

export function getEnemyDeck(): readonly ZCDeckCard[] {
    return ZC_RUNTIME_CONFIG.snapshot.enemyDeck ?? [];
}

const EMPTY_MINE_INCOMES: Readonly<Record<string, Readonly<Record<string, number>>>> = {};

export function getZCMineIncomes(): Readonly<Record<string, Readonly<Record<string, number>>>> {
    return ZC_RUNTIME_CONFIG.snapshot.mineIncomes ?? EMPTY_MINE_INCOMES;
}

const EMPTY_TOWER_DEFINITIONS: Readonly<Record<string, ZCTowerDefinition>> = {};
const EMPTY_ATTACK_SKILLS: Readonly<Record<string, ZCAttackProfile>> = {};
const EMPTY_CAPTAIN_SKINS: Readonly<Record<string, ZCCaptainSkinDefinition>> = {};

export function getZCTowerDefinitions(): Readonly<Record<string, ZCTowerDefinition>> {
    return ZC_RUNTIME_CONFIG.snapshot.towerDefinitions ?? EMPTY_TOWER_DEFINITIONS;
}

export function getZCAttackSkills(): Readonly<Record<string, ZCAttackProfile>> {
    return ZC_RUNTIME_CONFIG.snapshot.attackSkills ?? EMPTY_ATTACK_SKILLS;
}

export function getZCCaptainSkins(): Readonly<Record<string, ZCCaptainSkinDefinition>> {
    return ZC_RUNTIME_CONFIG.snapshot.captainSkins ?? EMPTY_CAPTAIN_SKINS;
}

export function getCardBuildIcon(cardId: string | null | undefined): string {
    if (!cardId) return '';
    for (const card of getPlayerDeck()) {
        if (card.id === cardId) return card.buildIcon ?? '';
    }
    for (const card of getEnemyDeck()) {
        if (card.id === cardId) return card.buildIcon ?? '';
    }
    return '';
}

export interface ZCCardRarityMeta {
    readonly id: ZCCardRarity;
    readonly name: string;
    readonly sort: number;
}

const DEFAULT_CARD_RARITY_META: readonly ZCCardRarityMeta[] = ZC_CARD_RARITY_META;

function rarityMetadata(): readonly ZCCardRarityMeta[] {
    return ZC_RUNTIME_CONFIG.snapshot.rarityMeta ?? DEFAULT_CARD_RARITY_META;
}

export function setCardRarityMeta(source: readonly ZCCardRarityMeta[]): void {
    if (source.length === 0) {
        ZC_RUNTIME_CONFIG.updateCatalogs({ rarityMeta: DEFAULT_CARD_RARITY_META });
        return;
    }
    const merged = new Map<ZCCardRarity, ZCCardRarityMeta>(DEFAULT_CARD_RARITY_META.map((meta) => [meta.id, meta]));
    for (const meta of source) if (meta.name) merged.set(meta.id, meta);
    ZC_RUNTIME_CONFIG.updateCatalogs({ rarityMeta: Array.from(merged.values()).sort((a, b) => a.sort - b.sort) });
}

export function cardRarityMeta(): readonly ZCCardRarityMeta[] {
    return rarityMetadata();
}

export function rarityDisplayName(rarity: ZCCardRarity): string {
    const meta = rarityMetadata().find((item) => item.id === rarity);
    return meta ? meta.name : '';
}

export function rarityRank(rarity: ZCCardRarity): number {
    const metadata = rarityMetadata();
    const index = metadata.findIndex((meta) => meta.id === rarity);
    return index < 0 ? 0 : metadata.length - index;
}

export function rarityOfTier(tier: number): ZCCardRarity | undefined {
    const metadata = rarityMetadata();
    const index = metadata.length - tier;
    return index >= 0 && index < metadata.length ? metadata[index].id : undefined;
}

export function rarityNameOfTier(tier: number): string {
    const rarity = rarityOfTier(tier);
    return rarity ? rarityDisplayName(rarity) : '';
}

const ZC_LUCK_TEXTS: Readonly<Record<number, string>> = {
    1: '小有收获',
    3: '大吉大利',
    4: '欧皇降临',
};

export function luckTextOfTier(tier: number): string {
    return ZC_LUCK_TEXTS[tier] ?? '';
}

type ZCTraitKey = keyof ZCCardTraits;
export interface ZCCounterRule {
    trait: ZCTraitKey;
    attacker: ZCAttackTrait | ZCCampTrait;
    defender: ZCAttackTrait | ZCCampTrait;
    damageMultiplier: number;
}

export function getCounterRules(): readonly ZCCounterRule[] {
    return ZC_RUNTIME_CONFIG.snapshot.counters ?? [];
}

export function cardCounterMultiplier(attacker?: ZCDeckCard, defender?: ZCDeckCard, rules = getCounterRules()): number {
    if (!attacker || !defender || !attacker.traits || !defender.traits) return 1;
    const a = attacker.traits;
    const d = defender.traits;
    return rules.reduce((multiplier, rule) => (
        a[rule.trait] === rule.attacker && d[rule.trait] === rule.defender
            ? Math.max(multiplier, rule.damageMultiplier)
            : multiplier
    ), 1);
}

export interface ZCDeckBonuses {
    activeBonds: string[];
    unitHpMultiplier: number;
    unitAttackMultiplier: number;
    moveSpeedMultiplier: number;
    towerAttackMultiplier: number;
    incomeBonus: number;
    spawnIntervalMultiplier: number;

    unitRangeMultiplier: number;

    attackSpeedMultiplier: number;

    damageTakenMultiplier: number;
}

export interface ZCBondRule {
    id: number;
    name: string;
    trait: keyof ZCCardTraits;

    target: ZCAttackTrait | ZCCampTrait | 'any';
    threshold: number;

    modifierIds: readonly number[];

    effect: string;
}

export interface ZCBond {
    readonly id: number;
    readonly name: string;
    readonly trait: keyof ZCCardTraits;
    readonly target: ZCAttackTrait | ZCCampTrait | 'any';
    readonly tiers: readonly ZCBondTier[];
}

export interface ZCBondTier {
    readonly threshold: number;

    readonly text: string;
}

export function getBondRules(): readonly ZCBondRule[] {
    return ZC_RUNTIME_CONFIG.snapshot.bonds ?? [];
}

type ZCBondMultiplierField =
    | 'unitHpMultiplier'
    | 'unitAttackMultiplier'
    | 'moveSpeedMultiplier'
    | 'unitRangeMultiplier'
    | 'attackSpeedMultiplier'
    | 'spawnIntervalMultiplier'
    | 'damageTakenMultiplier';

const BOND_MULTIPLIER_STATS: Readonly<Record<string, { field: ZCBondMultiplierField; sign: 1 | -1 }>> = {
    attack: { field: 'unitAttackMultiplier', sign: 1 },
    maxHp: { field: 'unitHpMultiplier', sign: 1 },
    moveSpeed: { field: 'moveSpeedMultiplier', sign: 1 },
    attackRange: { field: 'unitRangeMultiplier', sign: 1 },
    attackSpeed: { field: 'attackSpeedMultiplier', sign: 1 },
    recruitCd: { field: 'spawnIntervalMultiplier', sign: -1 },
    damageTaken: { field: 'damageTakenMultiplier', sign: -1 },
};

function applyBondModifier(
    bonuses: ZCDeckBonuses,
    modifierId: number,
    catalogs: ZCModifierCatalogs,
): void {
    const record = catalogs.modifiers.get(modifierId);
    if (!record) throw new Error(`[bonds] 找不到羁绊修改器 ${modifierId}`);
    for (const operation of record.modify) {
        if (operation.type !== '修改属性' && operation.type !== '替换属性') continue;
        if (!operation.data || typeof operation.data !== 'object' || Array.isArray(operation.data)) continue;
        for (const [legacyKey, rawValue] of Object.entries(operation.data as Record<string, unknown>)) {
            const statId = catalogs.adapters.attrMap.get(legacyKey)?.statId;
            const effect = statId ? BOND_MULTIPLIER_STATS[statId] : undefined;

            if (!effect) throw new Error(`[bonds] 修改器 ${modifierId} 的属性「${legacyKey}」没有阵容乘数落点`);
            const value = Number(rawValue);
            if (!Number.isFinite(value)) throw new Error(`[bonds] 修改器 ${modifierId} 的「${legacyKey}」不是数字`);
            bonuses[effect.field] += effect.sign * value / 100;
        }
    }
}

export function calculateDeckBonuses(
    deck: readonly ZCDeckCard[],
    rules = getBondRules(),
    catalogs: ZCModifierCatalogs = getZCModifierCatalogs(),
): ZCDeckBonuses {
    const cards = deck.filter((card): card is ZCDeckCard & { traits: ZCCardTraits } => card.traits != null);
    const count = (key: keyof ZCCardTraits, value: ZCAttackTrait | ZCCampTrait) =>
        cards.filter((card) => card.traits[key] === value).length;
    const result: ZCDeckBonuses = {
        activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1,
        moveSpeedMultiplier: 1, towerAttackMultiplier: 1,
        incomeBonus: 0, spawnIntervalMultiplier: 1,
        unitRangeMultiplier: 1, attackSpeedMultiplier: 1, damageTakenMultiplier: 1,
    };
    const activated = new Set<number>();
    for (const rule of rules) {
        const matched = rule.target === 'any'
            ? Math.max(0, ...Array.from(new Set(cards.map((card) => card.traits[rule.trait])), (value) => count(rule.trait, value)))
            : count(rule.trait, rule.target);
        if (matched < rule.threshold) continue;

        if (!activated.has(rule.id)) {
            activated.add(rule.id);
            result.activeBonds.push(rule.name);
        }
        for (const modifierId of rule.modifierIds) applyBondModifier(result, modifierId, catalogs);
    }
    return result;
}

export function listBonds(rules = getBondRules()): ZCBond[] {
    const byId = new Map<number, ZCBond>();
    for (const rule of rules) {
        let bond = byId.get(rule.id);
        if (!bond) {
            bond = { id: rule.id, name: rule.name, trait: rule.trait, target: rule.target, tiers: [] };
            byId.set(rule.id, bond);
        }
        const tiers = bond.tiers as ZCBondTier[];
        if (!tiers.some((tier) => tier.threshold === rule.threshold)) {
            tiers.push({ threshold: rule.threshold, text: rule.effect });
        }
    }
    for (const bond of byId.values()) (bond.tiers as ZCBondTier[]).sort((a, b) => a.threshold - b.threshold);
    return Array.from(byId.values());
}

export function findCatalogCard(cardId: string | null | undefined): ZCDeckCard | null {
    if (!cardId) return null;
    const catalog = ZC_RUNTIME_CONFIG.snapshot.cardCatalog;
    return catalog ? (catalog.get(String(cardId)) ?? null) : null;
}

export function hasUnitDefinition(unitId: ZCUnitId): boolean {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    return units ? units.has(unitId) : false;
}

export function resolveUnitDefinition(unitId: ZCUnitId): ZCUnitDefinition {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    const definition = units ? units.get(unitId) : undefined;
    if (!definition || definition.maxHp == null || definition.attack == null || !definition.prefabPath || !definition.attackProfile) {
        throw new Error(`[ZCCombatCatalog] 单位 ${unitId} 的 PVP 配置不完整`);
    }
    return definition;
}

export function getAllUnitDefinitions(): ZCUnitDefinition[] {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    return units ? Array.from(units.values()) : [];
}
