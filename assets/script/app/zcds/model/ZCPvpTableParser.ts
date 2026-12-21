import {
    readConfigArray as array, readConfigInteger, readConfigNumber, readConfigObject as object, readConfigText as text,
} from '../../../core/config/ConfigValue';
import { zcSkillDefaultPenetrateRange } from './ZCCombatDefaults';
import type {
    ZCAttackProfile,
    ZCAttackTrait, ZCBondRule, ZCCampTrait, ZCCardTraits,
    ZCCounterRule, ZCDeckCard,
    ZCUnitDefinition, ZCUnitId,
} from './ZCCombatCatalog';
import {
    isZCCardType,
    ZC_CARD_TYPE_NAMES,
    ZC_CARD_TYPES,
    ZC_CARD_RARITIES,
    ZC_ATTACK_TRAITS,
    ZC_CAMP_TRAITS,
    ZCCardRarity,
    ZCCardType,
    ZCCombatEventType,
    ZCSkillTrigger,
} from './ZCCombatCatalog';
import type { ZCPvpQualityBonusRule } from './ZCPvpQualityBonus';
import type { ZCPvpTileConfig, ZCPvpTileType, ZCPvpTileTypeWeight } from './ZCPvpTileRules';
import {
    ZC_PVP_TILE_TYPES,
} from './ZCPvpTileRules';

function optionalText(value: unknown): string | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    return value as string;
}

export function number(value: unknown, field: string, min = 0, allowZero = false): number {
    const parsed = readConfigNumber(value, field);
    if (allowZero ? parsed < min : parsed <= min) {
        throw new Error(field + ' 必须是' + (allowZero ? '不小于' : '大于') + ' ' + min + ' 的数字，收到 ' + parsed);
    }
    return parsed;
}

function optionalNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    return value as number;
}

function assetPath(value: unknown): string | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    return text(value, 'assetPath').replace(/\\/g, '/');
}

function optionalTrigger(value: unknown): ZCSkillTrigger | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    if (value === ZCSkillTrigger.everyNAttacks || value === ZCSkillTrigger.everySeconds) return value;
    throw new Error(`pvpSkill.trigger 只能是 ${ZCSkillTrigger.everyNAttacks} / ${ZCSkillTrigger.everySeconds}，收到 ${String(value)}`);
}

function parseImpactAnchor(value: unknown, skillId: number): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const field = `pvpSkill[skillId=${skillId}].impactEffectAnchor`;
    const parsed = readConfigNumber(value, field);
    if (parsed < 0 || parsed > 1) throw new Error(`${field} 必须位于 [0, 1]，收到 ${parsed}`);
    return parsed;
}

function optionalPositiveNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '' || value === 0) return undefined;
    return value as number;
}

export function parsePrefabSize(value: unknown, field = 'pvpCard.prefabSize'): number {
    if (value === null || value === undefined || value === '') return 1;
    return number(value, field);
}

export const GAME_END_PREFAB_SIZE_LIMIT = 1.2;

export function parseGameEndPrefabSize(value: unknown, prefabSize: number, field: string): number {
    const limit = value === null || value === undefined || value === ''
        ? GAME_END_PREFAB_SIZE_LIMIT
        : number(value, field);
    return Math.min(prefabSize, limit);
}

export function globalNumber(global: Record<string, unknown>, field: string, min = 0, allowZero = false): number {
    return number(global[field], 'global.' + field, min, allowZero);
}

export function globalNumberOr(global: Record<string, unknown>, field: string, fallback: number, min = 0, allowZero = false): number {
    return global[field] === undefined ? fallback : globalNumber(global, field, min, allowZero);
}

function parseTraits(value: unknown): ZCCardTraits | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as Record<string, unknown>;
    const blankAttack = raw.attack === null || raw.attack === undefined || raw.attack === '';
    if (blankAttack) return undefined;
    return {
        attack: raw.attack as ZCAttackTrait,
        camp: raw.camp as ZCCampTrait,
    };
}

function traitValue<T extends number>(value: unknown, field: string, options: readonly T[]): T {
    const raw = typeof value === 'number' ? value : Number(String(value).trim());
    if (!Number.isInteger(raw) || !options.includes(raw as T)) {
        throw new Error(`${field} 必须是 ${options.join('/')}，收到 ${JSON.stringify(value)}`);
    }
    return raw as T;
}

function parseCardRarity(value: unknown): ZCCardRarity {
    const rarity = ZC_CARD_RARITIES.find((entry) => entry === value);
    if (rarity === undefined) throw new Error(`cards[].rarity 必须是 ${ZC_CARD_RARITIES.join('/')}，收到 ${String(value)}`);
    return rarity;
}

const DECK_CARD_TYPES = ZC_CARD_TYPES.filter((type) => type !== ZCCardType.Captain);
const CARD_TYPE_DIGITS = new RegExp('^[' + DECK_CARD_TYPES.join('') + ']$');
const CARD_TYPE_RANGE_HINT = DECK_CARD_TYPES
    .map((type) => `${type}=${ZC_CARD_TYPE_NAMES[type] ?? String(type)}`)
    .join(' ');

function parseDeckCardType(value: unknown, errorPrefix: string): ZCCardType {
    if (isZCCardType(value) && value !== ZCCardType.Captain) return value;
    if (typeof value === 'string' && CARD_TYPE_DIGITS.test(value.trim())) return Number(value) as ZCCardType;
    throw new Error(`${errorPrefix} ${CARD_TYPE_RANGE_HINT}，当前是 ${JSON.stringify(value)}`);
}

function parseCardType(value: unknown, cardName: string): ZCCardType {
    return parseDeckCardType(value, `卡【${cardName}】的 type 必须是`);
}

function parseCardCycleSeconds(raw: Record<string, unknown>, type: ZCCardType): number {
    if (raw.cycleSeconds !== null && raw.cycleSeconds !== undefined) return raw.cycleSeconds as number;
    const fields: Partial<Record<ZCCardType, string>> = {
        [ZCCardType.Mine]: 'goldDigTime',
        [ZCCardType.Barracks]: 'soilderAddTime',
        [ZCCardType.Tower]: 'buildAttackTime',
        [ZCCardType.Wall]: 'buildAttackTime',
        [ZCCardType.Hq]: 'goldDigTime',
    };
    const preferredField = fields[type];
    return (preferredField ? raw[preferredField] : undefined) as number;
}

function parseSkillIds(value: unknown): number[] {
    return Array.isArray(value) ? value as number[] : [];
}

function parseCardTypeList(value: unknown, field: string): ZCCardType[] {
    if (value === null || value === undefined || value === '') return [];
    return array(value, field).map((entry) => parseDeckCardType(entry, `${field} 只能是`));
}

export function isCaptainCardRow(row: unknown): boolean {
    if (!row || typeof row !== 'object') return false;
    return Number((row as { readonly type?: unknown }).type) === ZCCardType.Captain;
}

export function isHqCard(card: { type: ZCCardType }): boolean {
    return card.type === ZCCardType.Hq;
}

export function parseCard(value: unknown): ZCDeckCard & { enabled: boolean } {
    const raw = object(value, 'cards[]');
    const field = `pvpCard[id=${String(raw.id)}]`;
    const unitId = raw.unitId === null || raw.unitId === undefined ? undefined : String(raw.unitId);
    const name = text(raw.name, field + '.name');
    const type = parseCardType(raw.type, name);
    return {
        enabled: raw.enabled === true,
        id: text(String(raw.id), field + '.id'),
        name,
        type,
        rarity: parseCardRarity(raw.rarity),
        unitId,
        unitPrefabPath: assetPath(raw.unitPrefabPath),

        prefabSize: parsePrefabSize(raw.prefabSize, field + '.prefabSize'),
        traits: parseTraits(raw.traits),
        cycleSeconds: parseCardCycleSeconds(raw, type),

        baseHp: number(raw.baseHp, field + '.baseHp'),
        cyclePerTierValue: number(raw.cyclePerTierValue, field + '.cyclePerTierValue', 0, true),
        buildDigGoldNum: number(raw.buildDigGoldNum, field + '.buildDigGoldNum', 0, true),
        cycleBaseValue: number(raw.cycleBaseValue, field + '.cycleBaseValue', 0, true),
        buildSeconds: number(raw.buildSeconds, field + '.buildSeconds', 0, true),

        headIcon: optionalText(raw.headIcon),

        buildIcon: optionalText(raw.buildIcon),

        skillIds: parseSkillIds(raw.skillList),
    };
}

export function parseCardCatalogRow(value: unknown): ZCDeckCard & { enabled: boolean } {
    const normalized = normalizeCardRow(value);
    return parseCard(normalized);
}

export function parseAttackProfiles(value: unknown): ReadonlyMap<number, ZCAttackProfile> {
    const result = new Map<number, ZCAttackProfile>();
    for (const item of array(value, 'skills')) {
        const raw = object(item, 'skills[]');
        const skillId = raw.skillId as number;
        if (result.has(skillId)) throw new Error(`skills[].skillId 重复：${skillId}`);
        result.set(skillId, {
            skillId,
            name: raw.name as string,
            mode: raw.mode as ZCCombatEventType,
            effectKey: optionalText(raw.effectKey),
            projectileKey: optionalText(raw.projectileKey),
            projectileSpeed: optionalPositiveNumber(raw.projectileSpeed),
            collisionRadius: optionalPositiveNumber(raw.collisionRadius),
            areaRadius: optionalPositiveNumber(raw.areaRadius),
            empoweredEvery: optionalPositiveNumber(raw.empoweredEvery),
            empoweredSkillId: optionalPositiveNumber(raw.empoweredSkillId),

            secondarySkillId: optionalPositiveNumber(raw.secondarySkillId),

            trigger: optionalTrigger(raw.trigger),
            cooldown: optionalPositiveNumber(raw.cooldown),

            damageRate: optionalPositiveNumber(raw.damageRate),
            effectPrefabPath: assetPath(raw.effectPrefabPath),

            chargeDistance: optionalPositiveNumber(raw.chargeDistance),
            chargeSpeedScale: optionalPositiveNumber(raw.chargeSpeedScale),
            impactEffectPrefabPath: assetPath(raw.impactEffectPrefabPath),

            impactEffectAnchor: parseImpactAnchor(raw.impactEffectAnchor, skillId),
            durationSeconds: optionalNumber(raw.durationSeconds),
            penetrateRange: optionalPositiveNumber(raw.penetrateRange)
                ?? zcSkillDefaultPenetrateRange(skillId),
            waves: optionalPositiveNumber(raw.waves),
            slowRatio: optionalNumber(raw.slowRatio),
            onHitStatusId: optionalText(raw.onHitStatusId),
        });
    }
    return result;
}

export function parseUnits(
    cardRows: unknown,
    skills: ReadonlyMap<number, ZCAttackProfile>,
): Map<ZCUnitId, ZCUnitDefinition> {
    const result = new Map<ZCUnitId, ZCUnitDefinition>();
    for (const item of array(cardRows, 'pvpCard')) {
        const raw = object(item, 'pvpCard[]');
        const label = raw.name == null ? raw.id : raw.name;
        const prefabPath = assetPath(raw.unitPrefabPath);
        const skillId = optionalNumber(raw.unitSkillId);

        if (!prefabPath && skillId === undefined) continue;
        if (!prefabPath) throw new Error(`pvpCard.${label}.unitPrefabPath 缺失（已配 unitSkillId=${skillId}）`);
        if (skillId === undefined) throw new Error(`pvpCard.${label}.unitSkillId 缺失（已配 unitPrefabPath=${prefabPath}）`);
        const unitId = text(String(raw.unitId ?? raw.id), `pvpCard.${label}.unitId`);
        if (result.has(unitId)) throw new Error(`pvpCard[].unitId 重复：${unitId}`);
        const prefabSize = parsePrefabSize(raw.prefabSize);
        const profile = skills.get(skillId);
        if (!profile) throw new Error(`pvpCard.${label}.unitSkillId 未在 PVP 技能表中定义：${skillId}`);

        const captain = isCaptainCardRow(raw);
        const attackProfile = captain ? {
            ...profile, empoweredEvery: undefined, empoweredSkillId: undefined, secondarySkillId: undefined,
            legacyEffectKeys: undefined,
        } : profile;

        const empoweredProfile = attackProfile.empoweredSkillId
            ? skills.get(attackProfile.empoweredSkillId)
            : undefined;
        if (attackProfile.empoweredSkillId && !empoweredProfile) {
            throw new Error(
                `pvpCard.${label} 的普攻技能 ${skillId} 配了 empoweredSkillId=${attackProfile.empoweredSkillId}，`
                + '但 PVP 技能表里没有这一行',
            );
        }

        const secondaryProfile = attackProfile.secondarySkillId
            ? skills.get(attackProfile.secondarySkillId)
            : undefined;
        if (attackProfile.secondarySkillId && !secondaryProfile) {
            throw new Error(
                `pvpCard.${label} 的普攻技能 ${skillId} 配了 secondarySkillId=${attackProfile.secondarySkillId}，`
                + '但 PVP 技能表里没有这一行',
            );
        }
        result.set(unitId, {
            unitId,
            ...(captain ? { captain: true } as const : {}),
            name: text(raw.name, `pvpCard.${label}.name`),

            headIcon: optionalText(raw.headIcon),

            rarity: raw.rarity == null || raw.rarity === '' ? undefined : parseCardRarity(raw.rarity),
            maxHp: number(raw.unitMaxHp, `pvpCard.${label}.unitMaxHp`),
            attack: number(raw.unitAttack, `pvpCard.${label}.unitAttack`),
            moveSpeed: number(raw.unitMoveSpeed, `pvpCard.${label}.unitMoveSpeed`),
            attackRange: number(raw.unitAttackRange, `pvpCard.${label}.unitAttackRange`),
            attackInterval: number(raw.unitAttackInterval, `pvpCard.${label}.unitAttackInterval`),
            attackDuration: number(raw.unitAttackDuration, `pvpCard.${label}.unitAttackDuration`),
            attackHitTime: number(raw.unitAttackHitTime, `pvpCard.${label}.unitAttackHitTime`),
            bodyRadius: optionalNumber(raw.unitBodyRadius) ?? 0,
            valueFactor: number(raw.unitValueFactor === '' ? 1 : raw.unitValueFactor ?? 1, `pvpCard.${label}.unitValueFactor`),
            spawnSeconds: optionalNumber(raw.soilderAddTime) ?? 0,
            flying: refBool(raw.unitFlying) ?? false,
            canAttackAir: refBool(raw.unitCanAttackAir) ?? false,
            hero: refBool(raw.unitHero) ?? false,
            prefabPath,

            prefabSize,

            gameEndPrefabSize: parseGameEndPrefabSize(
                raw.gameEndPrefabSize, prefabSize, `pvpCard.${label}.gameEndPrefabSize`),
            attackProfile,
            empoweredProfile,
            secondaryProfile,
        });
    }
    if (result.size === 0) {
        throw new Error('pvpCard 里没有可上场的单位（需要同时具备「单位预设」与「普攻技能ID」）');
    }
    return result;
}

export function parseTileConfigs(value: unknown): Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>> {
    const result = {} as Record<ZCPvpTileType, ZCPvpTileConfig>;
    for (const item of array(value, 'pvpTiles.configs')) {
        const raw = object(item, 'pvpTiles.configs[]');
        const type = number(raw.id, 'pvpTiles.configs[].id') as ZCPvpTileType;
        if (!ZC_PVP_TILE_TYPES.includes(type)) throw new Error(`未知地块类型：${type}`);
        const weights = object(raw.rarityWeights, `pvpTiles.configs.${type}.rarityWeights`);
        result[type] = {
            type,
            name: text(raw.name, `pvpTiles.configs.${type}.name`),
            price: number(raw.price, `pvpTiles.configs.${type}.price`),
            rarityWeights: {
                0: number(weights[0] ?? weights.empty, `${type}.rarityWeights[0]`, 0, true),
                1: number(weights[1] ?? weights.green, `${type}.rarityWeights[1]`, 0, true),
                2: number(weights[2] ?? weights.blue, `${type}.rarityWeights[2]`, 0, true),
                3: number(weights[3] ?? weights.purple, `${type}.rarityWeights[3]`, 0, true),
                4: number(weights[4] ?? weights.gold, `${type}.rarityWeights[4]`, 0, true),
            },
            eligibleCardTypes: parseCardTypeList(raw.eligibleCardTypes, `${type}.eligibleCardTypes`),

            weight: number(raw.weight, `pvpTiles.configs.${type}.weight`, 0, true),
            initialCountLimit: number(raw.initialCountLimit, `pvpTiles.configs.${type}.initialCountLimit`, 0, true),
            setCountLimit: number(raw.setCountLimit, `pvpTiles.configs.${type}.setCountLimit`, 0, true),
        };
    }
    for (const type of ZC_PVP_TILE_TYPES) {
        if (!result[type]) throw new Error(`缺少地块类型：${type}`);
    }
    return result;
}

export function parseTileWeights(
    configs: Readonly<Record<ZCPvpTileType, ZCPvpTileConfig>>,
): ZCPvpTileTypeWeight[] {
    return ZC_PVP_TILE_TYPES.map((type) => ({
        type,
        weight: configs[type].weight,
        initialCountLimit: configs[type].initialCountLimit,
        setCountLimit: configs[type].setCountLimit,
    }));
}

export function parsePvpQualityBonuses(rows: readonly unknown[]): readonly ZCPvpQualityBonusRule[] {
    const result: ZCPvpQualityBonusRule[] = [];
    const seen = new Set<string>();
    rows.forEach((item, index) => {
        const field = `pvpQualityBonus[${index}]`;
        const raw = object(item, field);
        const rarity = readConfigInteger(raw.rarity, `${field}.rarity`, 1) as ZCCardRarity;
        if (rarity !== ZCCardRarity.Purple && rarity !== ZCCardRarity.Gold) {
            throw new Error(`${field}.rarity 只能是 ${ZCCardRarity.Purple}（史诗/紫）或 ${ZCCardRarity.Gold}（传说/金），收到 ${String(raw.rarity)}`);
        }
        const requireCount = readConfigInteger(raw.requireCount, `${field}.requireCount`, 1);
        const bonusRate = number(raw.bonusRate, `${field}.bonusRate`, 0);
        const sort = raw.sort === undefined || raw.sort === null || raw.sort === ''
            ? requireCount
            : readConfigInteger(raw.sort, `${field}.sort`, 0);
        const key = `${rarity}:${requireCount}`;
        if (seen.has(key)) {
            throw new Error(`${field} 重复档位：rarity=${rarity} requireCount=${requireCount}`);
        }
        seen.add(key);
        result.push({ rarity, requireCount, bonusRate, sort });
    });
    return result.sort((left, right) => left.rarity - right.rarity || left.requireCount - right.requireCount);
}

export function parseCounterRules(value: unknown): ZCCounterRule[] {
    const traits: Record<string, keyof ZCCardTraits> = { 攻击: 'attack', 阵营: 'camp' };
    return array(value, 'combat.counters').map((item) => {
        const raw = object(item, 'combat.counters[]');
        const dimension = text(raw.dimension, 'combat.counters[].dimension');
        const trait = traits[dimension];
        if (!trait) throw new Error(`未知克制维度：${dimension}`);
        const traitOptions: readonly (ZCAttackTrait | ZCCampTrait)[] = trait === 'attack' ? ZC_ATTACK_TRAITS : ZC_CAMP_TRAITS;
        return {
            trait,
            attacker: traitValue(raw.attacker, 'combat.counters[].attacker', traitOptions),
            defender: traitValue(raw.defender, 'combat.counters[].defender', traitOptions),
            damageMultiplier: number(raw.damageMultiplier, 'combat.counters[].damageMultiplier'),
        };
    });
}

function parseBondModifierIds(value: unknown): readonly number[] {
    const list = array(value, 'combat.bonds[].modifierId');
    if (!list.length) throw new Error('combat.bonds[].modifierId 至少要有一个修改器 id');
    return list.map((id, index) => readConfigInteger(id, `combat.bonds[].modifierId[${index}]`, 1));
}

export function parseBondRules(value: unknown): ZCBondRule[] {
    const bondTraits: ReadonlySet<string> = new Set(['attack', 'camp']);
    return array(value, 'combat.bonds').map((item) => {
        const raw = object(item, 'combat.bonds[]');
        const trait = text(raw.trait, 'combat.bonds[].trait');
        if (!bondTraits.has(trait)) throw new Error(`未知羁绊维度：${trait}`);
        const rawTarget = raw.target;
        const traitOptions: readonly (ZCAttackTrait | ZCCampTrait)[] = trait === 'attack' ? ZC_ATTACK_TRAITS : ZC_CAMP_TRAITS;
        const target = String(rawTarget).trim() === 'any'
            ? 'any'
            : traitValue(rawTarget, 'combat.bonds[].target', traitOptions);
        return {
            id: readConfigInteger(raw.id, 'combat.bonds[].id', 1),
            name: text(raw.name, 'combat.bonds[].name'),
            trait: trait as keyof ZCCardTraits,
            target,
            threshold: number(raw.threshold, 'combat.bonds[].threshold'),

            modifierIds: parseBondModifierIds(raw.modifierId),

            effect: text(raw.effect, 'combat.bonds[].effect'),
        };
    });
}

export function refBool(value: unknown): boolean | undefined {
    if (value === 1 || value === '1' || value === true) return true;
    if (value === 0 || value === '0' || value === false) return false;
    return undefined;
}

export function refNullable(value: unknown): unknown {
    return value === '' ? null : value;
}

export function kvToObject(kv: Array<{ key: string; value: unknown }> | undefined): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const entry of kv ?? []) result[entry.key] = entry.value;
    return result;
}

export function normalizeCardRow(row: unknown): Record<string, unknown> {
    const raw = object(row, 'pvpCard[]');

    const id = refNullable(raw.id) ?? raw.name;
    return {
        ...raw,

        id: id == null ? id : String(id),
        unitId: refNullable(raw.unitId) == null ? null : String(raw.unitId),
        description: refNullable(raw.description),
        enabled: refBool(raw.enabled) ?? false,
    };
}
