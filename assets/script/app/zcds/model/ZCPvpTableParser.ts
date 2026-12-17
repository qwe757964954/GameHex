import {
    readConfigArray as array, readConfigInteger, readConfigNumber, readConfigObject as object, readConfigText as text,
} from '../../../core/config/ConfigValue';
import { zcSkillDefaultPenetrateRange } from './ZCCombatDefaults';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import type {
    ZCAttackProfile,
    ZCAttackTrait, ZCBondRule, ZCCampTrait, ZCCardRarity, ZCCardTraits,
    ZCCounterRule, ZCDeckCard,
    ZCUnitDefinition, ZCUnitId,
} from './ZCCombatCatalog';
import {
    isZCCardType,
    ZC_CARD_TYPE_NAMES,
    ZC_CARD_RARITIES,
    ZC_CARD_TYPES,
    ZC_ATTACK_TRAITS,
    ZC_CAMP_TRAITS,
    ZCCardType,
    ZCCombatEventType,
    ZCSkillTrigger,
} from './ZCCombatCatalog';
import type { ZCPvpTileConfig, ZCPvpTileType, ZCPvpTileTypeWeight } from './ZCPvpTileRules';
import {
    ZC_PVP_TILE_TYPES,
} from './ZCPvpTileRules';

function optionalText(value: unknown, field: string): string | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    if (typeof value !== 'string') throw new Error(field + ' 必须是字符串');
    return value;
}

export function number(value: unknown, field: string, min = 0, allowZero = false): number {
    const parsed = readConfigNumber(value, field);
    if (allowZero ? parsed < min : parsed <= min) {
        throw new Error(field + ' 必须是' + (allowZero ? '不小于' : '大于') + ' ' + min + ' 的数字，收到 ' + parsed);
    }
    return parsed;
}

function optionalNumber(value: unknown, field: string): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    return readConfigNumber(value, field);
}

function assetPath(value: unknown, field: string): string | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    if (typeof value !== 'string') throw new Error(field + ' 必须是资源路径字符串');

    return value.replace(/\\/g, '/');
}

function optionalTrigger(value: unknown, field: string): ZCSkillTrigger | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const raw = typeof value === 'number' ? value : Number(String(value).trim());
    if (raw !== ZCSkillTrigger.everyNAttacks && raw !== ZCSkillTrigger.everySeconds) {
        throw new Error(field + ' 只能是 ' + ZCSkillTrigger.everyNAttacks + ' / ' + ZCSkillTrigger.everySeconds + '，收到 ' + JSON.stringify(value));
    }
    return raw as ZCSkillTrigger;
}

function combatEventType(value: unknown, field: string): ZCCombatEventType {
    if (typeof value === 'number') {
        if (value === ZCCombatEventType.Melee || value === ZCCombatEventType.Projectile || value === ZCCombatEventType.Area) {
            return value as ZCCombatEventType;
        }
        throw new Error(field + ' 非法：' + value);
    }
    const raw = text(value, field);
    if (raw === 'melee') return ZCCombatEventType.Melee;
    if (raw === 'projectile') return ZCCombatEventType.Projectile;
    if (raw === 'area') return ZCCombatEventType.Area;
    const numeric = Number(raw);
    if (numeric === ZCCombatEventType.Melee || numeric === ZCCombatEventType.Projectile || numeric === ZCCombatEventType.Area) {
        return numeric as ZCCombatEventType;
    }
    throw new Error(field + ' 必须是 melee/projectile/area 或 1/2/3，收到 ' + JSON.stringify(raw));
}

function optionalPositiveNumber(value: unknown, field: string): number | undefined {
    if (value === null || value === undefined || value === 0) return undefined;
    return number(value, field);
}

function parseImpactAnchor(value: unknown, field: string): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = number(value, field);
    if (parsed < 0 || parsed > 1) {
        throw new Error(field + ' 必须在 0~1（0=受击点，0.5=双方中点，1=出手点），实际 ' + parsed);
    }
    return parsed;
}

export function parsePrefabSize(value: unknown, field: string): number {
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
    if (value === null || value === undefined || value === '') return undefined;
    const raw = object(value, 'cards[].traits');
    const attack = raw.attack;
    const camp = raw.camp;

    const blankAttack = attack === null || attack === undefined || attack === '';
    const blankCamp = camp === null || camp === undefined || camp === '';
    if (blankAttack && blankCamp) return undefined;
    return {
        attack: traitValue(attack, 'cards[].traits.attack', ZC_ATTACK_TRAITS),
        camp: traitValue(camp, 'cards[].traits.camp', ZC_CAMP_TRAITS),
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
    const raw = typeof value === 'number' ? value : Number(String(value).trim());
    if (Number.isInteger(raw) && ZC_CARD_RARITIES.includes(raw as ZCCardRarity)) {
        return raw as ZCCardRarity;
    }
    throw new Error('cards[].rarity 必须是 1=普通、2=稀有、3=史诗、4=传说');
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
    if (raw.cycleSeconds !== null && raw.cycleSeconds !== undefined) {
        return number(raw.cycleSeconds, 'cards[].cycleSeconds');
    }
    const fields: Partial<Record<ZCCardType, string>> = {
        [ZCCardType.Mine]: 'goldDigTime',
        [ZCCardType.Barracks]: 'soilderAddTime',
        [ZCCardType.Tower]: 'buildAttackTime',
        [ZCCardType.Wall]: 'buildAttackTime',
        [ZCCardType.Hq]: 'goldDigTime',
    };
    const preferredField = fields[type];
    if (preferredField) {
        const v = raw[preferredField];
        if (typeof v === 'number' && v > 0) return number(v, 'cards[].' + preferredField);
    }
    for (const fallbackField of Object.values(fields)) {
        const v = raw[fallbackField];
        if (typeof v === 'number' && v > 0) return number(v, 'cards[].' + fallbackField);
    }
    throw new Error('cards[].cycleSeconds 缺失且无 fallback 列可用');
}

function parseSkillIds(value: unknown, field: string): number[] {
    if (value === null || value === undefined || value === '') return [];
    if (!Array.isArray(value)) {
        if (ZCDC_LOG_WARNINGS) console.warn(`${field} 不是数组，按空技能表处理：${JSON.stringify(value)}`);
        return [];
    }
    const ids: number[] = [];
    for (const entry of value) {
        const skillId = Number(entry);
        if (!Number.isSafeInteger(skillId) || skillId <= 0) {
            if (ZCDC_LOG_WARNINGS) console.warn(`${field} 里有非法技能编号，已跳过：${JSON.stringify(entry)}`);
            continue;
        }
        ids.push(skillId);
    }
    return ids;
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
    const unitId = raw.unitId === null || raw.unitId === undefined ? undefined : text(String(raw.unitId), field + '.unitId');
    const name = text(raw.name, field + '.name');
    const type = parseCardType(raw.type, name);
    return {
        enabled: raw.enabled === true,
        id: text(String(raw.id), field + '.id'),
        name,
        type,
        rarity: parseCardRarity(raw.rarity),
        unitId,
        unitPrefabPath: assetPath(raw.unitPrefabPath, field + '.unitPrefabPath'),

        prefabSize: parsePrefabSize(raw.prefabSize, field + '.prefabSize'),
        traits: parseTraits(raw.traits),
        cycleSeconds: parseCardCycleSeconds(raw, type),

        baseHp: number(raw.baseHp, field + '.baseHp'),
        cyclePerTierValue: number(raw.cyclePerTierValue, field + '.cyclePerTierValue', 0, true),
        buildDigGoldNum: number(raw.buildDigGoldNum, field + '.buildDigGoldNum', 0, true),
        cycleBaseValue: number(raw.cycleBaseValue, field + '.cycleBaseValue', 0, true),
        buildSeconds: number(raw.buildSeconds, field + '.buildSeconds', 0, true),

        headIcon: optionalText(raw.headIcon, field + '.headIcon'),

        buildIcon: optionalText(raw.buildIcon, field + '.buildIcon'),

        skillIds: parseSkillIds(raw.skillList, field + '.skillList'),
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
        const skillId = number(raw.skillId, 'skills[].skillId');
        if (result.has(skillId)) throw new Error(`skills[].skillId 重复：${skillId}`);
        const mode = combatEventType(raw.mode, `skills.${skillId}.mode`);
        result.set(skillId, {
            skillId,
            name: text(raw.name, `skills.${skillId}.name`),
            mode,
            effectKey: optionalText(raw.effectKey, `skills.${skillId}.effectKey`),
            projectileKey: optionalText(raw.projectileKey, `skills.${skillId}.projectileKey`),
            projectileSpeed: optionalPositiveNumber(raw.projectileSpeed, `skills.${skillId}.projectileSpeed`),
            collisionRadius: optionalPositiveNumber(raw.collisionRadius, `skills.${skillId}.collisionRadius`),
            areaRadius: optionalPositiveNumber(raw.areaRadius, `skills.${skillId}.areaRadius`),
            empoweredEvery: optionalPositiveNumber(raw.empoweredEvery, `skills.${skillId}.empoweredEvery`),
            empoweredSkillId: optionalPositiveNumber(raw.empoweredSkillId, `skills.${skillId}.empoweredSkillId`),

            secondarySkillId: optionalPositiveNumber(raw.secondarySkillId, `skills.${skillId}.secondarySkillId`),

            trigger: optionalTrigger(raw.trigger, `skills.${skillId}.trigger`),
            cooldown: optionalPositiveNumber(raw.cooldown, `skills.${skillId}.cooldown`),

            damageRate: optionalPositiveNumber(raw.damageRate, `skills.${skillId}.damageRate`),
            effectPrefabPath: assetPath(raw.effectPrefabPath, `skills.${skillId}.effectPrefabPath`),

            chargeDistance: optionalPositiveNumber(raw.chargeDistance, `skills.${skillId}.chargeDistance`),
            chargeSpeedScale: optionalPositiveNumber(raw.chargeSpeedScale, `skills.${skillId}.chargeSpeedScale`),
            impactEffectPrefabPath: assetPath(raw.impactEffectPrefabPath, `skills.${skillId}.impactEffectPrefabPath`),

            impactEffectAnchor: parseImpactAnchor(raw.impactEffectAnchor, `skills.${skillId}.impactEffectAnchor`),
            durationSeconds: optionalNumber(raw.durationSeconds, `skills.${skillId}.durationSeconds`),
            penetrateRange: optionalPositiveNumber(raw.penetrateRange, `skills.${skillId}.penetrateRange`)
                ?? zcSkillDefaultPenetrateRange(skillId),
            waves: optionalPositiveNumber(raw.waves, `skills.${skillId}.waves`),
            slowRatio: optionalNumber(raw.slowRatio, `skills.${skillId}.slowRatio`),
            onHitStatusId: optionalText(raw.onHitStatusId, `skills.${skillId}.onHitStatusId`),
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
        const prefabPath = assetPath(raw.unitPrefabPath, `pvpCard.${label}.unitPrefabPath`);
        const skillId = optionalNumber(raw.unitSkillId, `pvpCard.${label}.unitSkillId`);

        if (!prefabPath && skillId === undefined) continue;
        if (!prefabPath) throw new Error(`pvpCard.${label}.unitPrefabPath 缺失（已配 unitSkillId=${skillId}）`);
        if (skillId === undefined) throw new Error(`pvpCard.${label}.unitSkillId 缺失（已配 unitPrefabPath=${prefabPath}）`);
        const unitId = text(String(raw.unitId ?? raw.id), `pvpCard.${label}.unitId`);
        if (result.has(unitId)) throw new Error(`pvpCard[].unitId 重复：${unitId}`);
        const prefabSize = parsePrefabSize(raw.prefabSize, `pvpCard.${label}.prefabSize`);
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

            headIcon: optionalText(raw.headIcon, `pvpCard.${label}.headIcon`),

            rarity: raw.rarity == null || raw.rarity === '' ? undefined : parseCardRarity(raw.rarity),
            maxHp: number(raw.unitMaxHp, `pvpCard.${label}.unitMaxHp`),
            attack: number(raw.unitAttack, `pvpCard.${label}.unitAttack`),
            moveSpeed: number(raw.unitMoveSpeed, `pvpCard.${label}.unitMoveSpeed`),
            attackRange: number(raw.unitAttackRange, `pvpCard.${label}.unitAttackRange`),
            attackInterval: number(raw.unitAttackInterval, `pvpCard.${label}.unitAttackInterval`),
            attackDuration: number(raw.unitAttackDuration, `pvpCard.${label}.unitAttackDuration`),
            attackHitTime: number(raw.unitAttackHitTime, `pvpCard.${label}.unitAttackHitTime`),
            bodyRadius: optionalNumber(raw.unitBodyRadius, `pvpCard.${label}.unitBodyRadius`) ?? 0,
            valueFactor: number(raw.unitValueFactor === '' ? 1 : raw.unitValueFactor ?? 1, `pvpCard.${label}.unitValueFactor`),
            spawnSeconds: optionalNumber(raw.soilderAddTime, `pvpCard.${label}.soilderAddTime`) ?? 0,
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
    const list = Array.isArray(value) ? value : [value];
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
