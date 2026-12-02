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
    ZC_CAPTAIN_UNIT_ID,
    ZC_CARD_TYPE_NAMES,
    ZC_CARD_RARITIES,
    ZC_CARD_TYPES,
    ZC_ATTACK_TRAITS,
    ZC_BOND_EFFECT_TYPES,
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
    // 收口到 `/`：Cocos 的 bundle 路由只认正斜杠，`skel\豌豆射手\豌豆射手` 会被当成单个文件名
    // 报 "Bundle resources doesn't contain …"（Windows 上 existsSync 却照样为真，本地测不出来）。
    // 源头的表守卫仍然不许写 `\`（`tests/pvp-card-unit-columns.test.ts` 第一条用例），
    // 这里是给已经下发出去的错表兜底，保证下游拿到的路径一定是 `/`。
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

/** 表列已迁到数字 id；兼容未重新导出的缓存与旧文本 melee/projectile/area。 */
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

/**
 * 解析命中附加特效的落点比例（pvpSkill.impactEffectAnchor，范围 0 到 1，留空为 0）；
 * 越界则抛错以暴露配表异常。
*/
function parseImpactAnchor(value: unknown, field: string): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = number(value, field);
    if (parsed < 0 || parsed > 1) {
        throw new Error(field + ' 必须在 0~1（0=受击点，0.5=双方中点，1=出手点），实际 ' + parsed);
    }
    return parsed;
}

/**
 * 解析兵种美术等比缩放系数（prefabSize），留空默认 1；非正数抛错以防止单位缩放为 0 不可见。
*/
export function parsePrefabSize(value: unknown, field: string): number {
    if (value === null || value === undefined || value === '') return 1;
    return number(value, field);
}

/**
 * 结算页立绘位体型上限（pvpCard.gameEndPrefabSize）的默认值，限制按待机包围盒归一化后的最大显示倍率。
 */
export const GAME_END_PREFAB_SIZE_LIMIT = 1.2;

/**
 * 解析结算页立绘体型上限，留空使用默认上限，非正数抛错。
 */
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
    // 建筑卡留空：导出表里这一列可能是空串，也可能是缺键的空对象 ⇒ 都按「没有特性」处理。
    const blankAttack = attack === null || attack === undefined || attack === '';
    const blankCamp = camp === null || camp === undefined || camp === '';
    if (blankAttack && blankCamp) return undefined;
    return {
        attack: traitValue(attack, 'cards[].traits.attack', ZC_ATTACK_TRAITS),
        camp: traitValue(camp, 'cards[].traits.camp', ZC_CAMP_TRAITS),
    };
}

/** 职业/阵营 id 只认数字档位；旧缓存的数字字符串也在这里归一，中文/英文 id 一律报错。 */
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

/** 数字形式的 type（配表里部读到数字或字符串都要过这关）——从枚举派生，加类型不用同步。*/
const CARD_TYPE_DIGITS = new RegExp('^[' + ZC_CARD_TYPES.join('') + ']$');
const CARD_TYPE_RANGE_HINT = ZC_CARD_TYPES
    .map((type) => `${type}=${ZC_CARD_TYPE_NAMES[type]}`)
    .join(' ');

function parseCardType(value: unknown, cardName: string): ZCCardType {
    if (isZCCardType(value)) return value;
    if (typeof value === 'string' && CARD_TYPE_DIGITS.test(value.trim())) return Number(value) as ZCCardType;
    throw new Error('卡【' + cardName + '】的 type 必须是 ' + CARD_TYPE_RANGE_HINT + '，当前是 ' + JSON.stringify(value));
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

/**
 * `pvpCard.skillList`：该卡的技能编号列表（顺序即 UI 顺序）。
 *
 * 留空 / null ⇒ 空数组（主城、金矿这种没有技能的卡）；非法项跳过而不抛错 ——
 * 技能号是展示用数据，一个脏 id 不该让整张卡（乃至整个卡表）解析失败。
*/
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
    return array(value, field).map((entry) => {
        if (isZCCardType(entry)) return entry;
        if (typeof entry === 'string' && CARD_TYPE_DIGITS.test(entry.trim())) return Number(entry) as ZCCardType;
        throw new Error(field + ' 只能是 ' + CARD_TYPE_RANGE_HINT + '，当前是 ' + JSON.stringify(entry));
    });
}

/**
 * 主城是场地固有建筑，不是能打出去的卡。
 *
 * 它必须留在 `PVP-卡牌` 里 —— 转表器只导出首列 `deck` 非空的行，所以现表把它挂在
 * `玩家默认` slot=0（不与任何「卡组」概念冲突，只是让它能被导出来）。
 * 但所有卡组消费方都必须把它摘掉：漏掉任何一处，「玩家默认」就会被数成 9 张 ——
 * `loadPvpTables` 的 `!== 8` 校验会让整局进不去，卡牌阵容页则会多出一个站台。
 *
 * 两处消费方（`loadPvpTables` 与卡牌阵容页 `CardLineupDecks.parseDecks`）都走这里，
 * 别再各写一份 `type !== ZCCardType.Hq` —— 那正是会悄悄漂移的地方。
*/
export function isHqCard(card: { type: ZCCardType }): boolean {
    return card.type === ZCCardType.Hq;
}

/** 解析一行 pvpCard；配置编译与卡牌阵容页共用。*/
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
        // 兵种美术等比缩放：与 `parseUnits` 同一列、同一个解析口径（留空 1、0/负数抛）。
        // 阵容页站台预览要按它体现体型差，所以卡这边也得带上。
        prefabSize: parsePrefabSize(raw.prefabSize, field + '.prefabSize'),
        traits: parseTraits(raw.traits),
        cycleSeconds: parseCardCycleSeconds(raw, type),
        // 建筑耐久：基础值必填 —— 它是建筑血量的唯一来源（表缺这列会在这里立刻炸，
        // 而不是变成一碰就碎的 0 血建筑）。周期产出字段同样必填，无对应语义的卡在表里填 0。
        baseHp: number(raw.baseHp, field + '.baseHp'),
        cyclePerTierValue: number(raw.cyclePerTierValue, field + '.cyclePerTierValue', 0, true),
        buildDigGoldNum: number(raw.buildDigGoldNum, field + '.buildDigGoldNum', 0, true),
        cycleBaseValue: number(raw.cycleBaseValue, field + '.cycleBaseValue', 0, true),
        buildSeconds: number(raw.buildSeconds, field + '.buildSeconds', 0, true),
        // 头像：值是 icon.json 的图标名（不是资源名），留空合法（该卡暂无头像）。
        // 不在这里校验它是否真能在 icon.json 里解出来 —— 表与图的同步由
        // `tests/card-head-icon.test.ts` 那条「读真表 + 查真目录」的用例钉死。
        headIcon: optionalText(raw.headIcon, field + '.headIcon'),
        // 建筑外观图名（image/buildings 下图片名），留空合法，视图按建筑类型回退。
        buildIcon: optionalText(raw.buildIcon, field + '.buildIcon'),
        // 该卡的技能编号（顺序即 UI 顺序）；空数组合法 —— 主城/金矿没有技能。
        skillIds: parseSkillIds(raw.skillList, field + '.skillList'),
    };
}

/**
 * 解析 `pvpCard` 中任意一张可收藏卡牌。
 *
 * 卡池行没有 `deck`，不能直接走只服务于出战卡组的 `parseCard()`；这里补一个仅用于
 * 校验的内部组名，复用完全相同的字段解析口径，返回值不会把该组名暴露给消费方。
*/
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
            //  副技能行（2026-11-04）：一条普攻行只有一个强化槽，第二条主动挂这里。
            secondarySkillId: optionalPositiveNumber(raw.secondarySkillId, `skills.${skillId}.secondarySkillId`),
            // 留空 = 按次数（`empoweredEvery`）；`'every_seconds'` 才走 CD。值域校验在 `optionalTrigger` 里，
            // 写错拼写会直接抛错而不是静默回落 —— 触发方式是决定战斗节拍的东西，静默回落最难查。
            trigger: optionalTrigger(raw.trigger, `skills.${skillId}.trigger`),
            cooldown: optionalPositiveNumber(raw.cooldown, `skills.${skillId}.cooldown`),
            // 伤害倍率：留空 = 1（普攻行一律留空，只有武将技行填）。`optionalPositiveNumber`
            // 把 `0` 也当「未配置」—— 倍率 0 没有业务含义，静默当成默认比让它把伤害打没更安全。
            damageRate: optionalPositiveNumber(raw.damageRate, `skills.${skillId}.damageRate`),
            effectPrefabPath: assetPath(raw.effectPrefabPath, `skills.${skillId}.effectPrefabPath`),
            //  冲刺（2026-10-31，运动霸「拳击冲撞」203301）：距敌 `chargeDistance` 内把移速乘
            //  `chargeSpeedScale`。两个都留空 ⇒ 整段不执行，存量 34 张卡的移动逐字不变。
            //  用 `optionalPositiveNumber`：0 / 负数当「未配置」—— 倍率 0 会让单位当场定住，
            //  距离 0 会让判定恒真（等于永远冲刺），两种都是把配置写错变成「看着像卡了」的怪象。
            chargeDistance: optionalPositiveNumber(raw.chargeDistance, `skills.${skillId}.chargeDistance`),
            chargeSpeedScale: optionalPositiveNumber(raw.chargeSpeedScale, `skills.${skillId}.chargeSpeedScale`),
            impactEffectPrefabPath: assetPath(raw.impactEffectPrefabPath, `skills.${skillId}.impactEffectPrefabPath`),
            //  命中附加特效的落点（2026-11-18）：0=受击点、0.5=双方中点，留空 = 0。
            //  从代码常量挪进表里，是因为原来按 prefab 路径登记 —— 美术一换登记就静默失效。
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

/**
 * `pvpCard` 一行 → 单位定义，按 `unitId` 建目录。
 *
 * 2026-09-20 合表：`PVP-单位.xlsx` 已并入 `PVP-卡牌.xlsx`，单位属性内联在卡行上
 * （列名统一加 `unit` 前缀：`unitMaxHp` / `unitAttack` / `unitPrefabPath` …）。
 * 两表原本是严格 1:1（35 卡 ↔ 35 单位，无一对多），所以内联零冗余；
 * 同时从根本上消灭了旧口径「卡 id 与单位 id 同值」那个跨表约定 ——
 * 它靠两表行序一致来维系，实际却因两表排序规则不同而在 35 行里错位 29 行
 * （卡面写铜须、数值与立绘来自近卫半人马）。没有 join 就没有 join 错。
 *
 * - `unitId` = 「本行产出的兵种」的引用：兵种卡填本行卡自己的 id（1:1 期间恒等）。
 * 将来若出现「多张卡共用一个兵种」，把它指向另一卡行的 id 即可 —— 变成同表自引用，
 * 仍然不需要外部表。
 * - 建筑卡（主城/金矿）没有单位列，两项都空 → 跳过。
 * 建筑行的 `unitId` 必须留空：`parseCard` 不判空、`findUnplayableDeckCards` 以
 * `unitId == null` 认建筑卡（`if (!card.unitId) continue;`），填上会把建筑当成
 * 「引用了不存在单位的出战卡」，让 `assertDeckUnitsPlayable()` 在预加载期抛错、整局进不去。
 * 它们不需要单位：建筑耐久来自 `baseHp`（`+ 品级 × cyclePerTierValue`），
 * 城墙等级耐久由城墙表提供，缺少等级时使用全局默认值。
 * - `spawnSeconds` 取 `soilderAddTime` —— 合表后「产兵间隔」只剩这一个来源。
 * 原 `pvpUnit.spawnSeconds` 是与它语义重复的僵尸列（35 行里 34 行数值不同，
 * 且因 `cycleSeconds` 优先取 `soilderAddTime` 而几乎永不生效），已随表废弃。
 * - 「碰撞半径」还在调优，允许留空 → 按 0 处理。
 * 注意 `bodyRadius = 0` 会让攻击距离 ≤ 100 的近战单位少算对方的碰撞半径
 * （见 `ZCGameModel.unitAttackReach`），调优完成后策划补上即可。
 *
 * 导出仅为单测直接喂合成行，业务侧一律走 `loadPvpTables`。
*/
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
        // 建筑卡（主城/金矿）本来就没有单位 —— 这不是脏数据，是它们不出兵。
        if (!prefabPath && skillId === undefined) continue;
        if (!prefabPath) throw new Error(`pvpCard.${label}.unitPrefabPath 缺失（已配 unitSkillId=${skillId}）`);
        if (skillId === undefined) throw new Error(`pvpCard.${label}.unitSkillId 缺失（已配 unitPrefabPath=${prefabPath}）`);
        const unitId = text(String(raw.unitId ?? raw.id), `pvpCard.${label}.unitId`);
        if (result.has(unitId)) throw new Error(`pvpCard[].unitId 重复：${unitId}`);
        const prefabSize = parsePrefabSize(raw.prefabSize, `pvpCard.${label}.prefabSize`);
        const profile = skills.get(skillId);
        if (!profile) throw new Error(`pvpCard.${label}.unitSkillId 未在 PVP 技能表中定义：${skillId}`);
        // 1001 借用民兵的普攻资源，民兵强化和主动效果属于原单位。
        const captain = unitId === ZC_CAPTAIN_UNIT_ID && String(raw.type) === '6';
        const attackProfile = captain ? {
            ...profile, empoweredEvery: undefined, empoweredSkillId: undefined, secondarySkillId: undefined,
            legacyEffectKeys: undefined,
        } : profile;
        // 强化那一击的技能行（36000 段）。缺失就当场抛：否则「每 N 次普攻打一次技能特效」
        // 会退化成静默播普攻特效 —— 表填了、代码没报错、只是永远看不到技能。
        const empoweredProfile = attackProfile.empoweredSkillId
            ? skills.get(attackProfile.empoweredSkillId)
            : undefined;
        if (attackProfile.empoweredSkillId && !empoweredProfile) {
            throw new Error(
                `pvpCard.${label} 的普攻技能 ${skillId} 配了 empoweredSkillId=${attackProfile.empoweredSkillId}，`
                + '但 PVP 技能表里没有这一行',
            );
        }
        // 副技能行（2026-11-04 椰蛋战士「横扫」）：与上面同一条口径 —— 指向了就必须存在，
        // 否则「每 8 秒横扫一次」会退化成静默不出手。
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
            // 卡面头像 / 品级跟着单位定义带一份：主角 1001 只进单位目录、不进卡目录，
            // 战斗统计这类按卡展示的地方只能从这里取（见 `ZCUnitDefinition.headIcon`）。
            headIcon: optionalText(raw.headIcon, `pvpCard.${label}.headIcon`),
            // 品级是可选展示字段：单测的最小行可以不带；正式卡表由 `parseCard` 侧照样校验。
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
            // 美术等比缩放：表里留空按 1（不缩放）。填了 0 或负数直接抛 ——
            // 那会让单位在战场上凭空消失或上下翻转，比报错难查得多。
            prefabSize,
            // 结算立绘位专用的收敛值（≤ `gameEndPrefabSize`）；战场 / 阵容不吃这一列。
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
            // 生成权重三列 2026-11-10 从「基础阵容权重随机表」并入本表；上限 `0` = 不限。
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

/** 地块生成权重表：直接由 `pvpTile` 每行派生（权重/初始上限/集合上限都挂在地块行上）。*/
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

/**
 * 克制表：维度列写的是中文维度名，这里翻译成 `ZCCardTraits` 的键。
 *
 * 2026-09-16 起只有「攻击 / 阵营」两维（`PVP-克制羁绊` 同步精简），
 * 旧的「情绪 / 植物」两维连同词表一起废弃 —— 若表里再出现，
 * 会在这里抛错（宁可进不去对局，也不要静默变成一条永不生效的死规则）。
*/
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

/** 解析 pvpBond 全表；配置编译与卡牌阵容页共用。*/
export function parseBondRules(value: unknown): ZCBondRule[] {
    const bondTraits: ReadonlySet<string> = new Set(['attack', 'camp']);
    return array(value, 'combat.bonds').map((item) => {
        const raw = object(item, 'combat.bonds[]');
        const trait = text(raw.trait, 'combat.bonds[].trait');
        if (!bondTraits.has(trait)) throw new Error(`未知羁绊维度：${trait}`);
        const effectType = traitValue(raw.effectType, 'combat.bonds[].effectType', ZC_BOND_EFFECT_TYPES);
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
            effectType,
            effectValue: number(raw.effectValue, 'combat.bonds[].effectValue', -1),
        };
    });
}

/** 转表 int 0/1 → bool；非 0/1 时原样返回（用于容错）。*/
export function refBool(value: unknown): boolean | undefined {
    if (value === 1 || value === '1' || value === true) return true;
    if (value === 0 || value === '0' || value === false) return false;
    return undefined;
}

/** 转表空串 → null；其余原样返回。*/
export function refNullable(value: unknown): unknown {
    return value === '' ? null : value;
}

/** kv 数组 [{key, value}] → 对象 { key: value }。*/
export function kvToObject(kv: Array<{ key: string; value: unknown }> | undefined): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const entry of kv ?? []) result[entry.key] = entry.value;
    return result;
}

/**
 * `pvpCard` 一行 → 归一化后的原始行（ref 里的 `1/0`、空串等换成运行时值）。
 *
 * 必须先过这一步再交给 `parseCard`：`parseCard` 的 `enabled` 判的是严格
 * `raw.enabled === true`，而 remoteRef 表里下发的是数字 `1`
 * （`enabled: refBool(row.enabled) ?? false` 就是为了把它变成布尔）。
 * 漏掉归一化会让 `.filter((card) => card.enabled)` 把整张表清空 ——
 * 而且不报错，只表现为「卡组为空、页面保留占位外观」。
 *
 * `loadPvpTables` 与卡牌阵容页（`CardLineupDecks`）共用本函数，
 * 避免同一张表的字段口径在两处漂移。
*/
export function normalizeCardRow(row: unknown): Record<string, unknown> {
    const raw = object(row, 'pvpCard[]');
    //  2026-09-20 起表里 `id` 是整数（`2002` / `68001`），而工程运行时的 id 一律按
    // 字符串走（`hex.cardId`、存档、后端 `heroId` 关联都靠 `String()` 对齐）。
    // 所以这里就把类型归一掉，别让下游拿到 `number | string` 混合：
    // `id` 缺失时会退回 `name`（字符串），那就是混合的来源。
    //  保持「缺失即缺失」——`null` 不转成 `'null'`，留给 `parseCard` 的 `text()` 抛错，
    // 否则缺列会静默变成一张 id 叫 "undefined" 的卡。
    const id = refNullable(raw.id) ?? raw.name;
    return {
        ...raw,
        //  转表器不会生成 `id` —— `PVP-卡牌.xlsx` 里没有这一列，导出什么列就是什么列。
        // 而抽卡、`hex.cardId`、存档都按 `id` 走，缺了会整局卡在「cards[].id 必须是非空字符串」。
        // 缺列时退回 `name`（同一卡组内名字唯一），策划补上 `id` 列后自动以表为准。
        id: id == null ? id : String(id),
        unitId: refNullable(raw.unitId) == null ? null : String(raw.unitId),
        description: refNullable(raw.description),
        enabled: refBool(raw.enabled) ?? false,
    };
}

