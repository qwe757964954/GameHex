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
/**
 * 《占城大师》战斗卡牌目录。
 * 人物与基础数值裁剪自 client 的 army/general/monster 表，规则层按三分钟竖屏对局缩放。
*/

/** 单位标识 = pvpCard.json 卡行 unitId 列。一律以表 id 为准，客户端不自带兵种命名。*/
export type ZCUnitId = string;

// 配置枚举的唯一真源是配置表（登记单 tools/config/config_enums.json），这里只做路径转发与
// 运行时投影，保持既有 `./ZCCombatCatalog` import 兼容；改取值请改表，不在本文件手写第二份。
// 下面的数组只是枚举的运行时投影，顺序即声明顺序，供既有调用方遍历，不再是手写取值清单。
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

/**
 * 强化攻击的表现缩放倍率。所有卡（含怪物）的强化攻击与普攻共用同一套 prefab，只放大 20%，
 * 避免外观突变和双份资源。仅作用于视图 effectScale，不影响 collisionRadius / areaRadius 等判定。
 */
export const ZC_EMPOWERED_FX_SCALE = 1.2;

/** 普攻档案。逻辑层消费技能 id/命中/强化计数，表现层消费特效 Prefab。*/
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
    /**
     * 副技能行引用。
     *
     * 用于同一张卡同时拥有强化普攻与独立冷却主动技的场景，由 ZCSkillTriggerSystem 副轨单独推进；
     * 留空表示没有副轨。
    */
    secondarySkillId?: number;
    /** 强化触发方式；留空按次数。*/
    trigger?: ZCSkillTrigger;
    /** trigger=every_seconds 的时间间隔（秒）。*/
    cooldown?: number;
    /** 伤害倍率：最终伤害等于基准伤害乘以本值，普攻与技能行各自携带。*/
    damageRate?: number;
    effectPrefabPath?: string;
    /**
     * 冲刺触发距离（逻辑像素，乘 rules.combatDistanceScale 得世界坐标）；留空不冲刺。
     * 按到当前目标距离不大于 chargeDistance 判定，不设滞回，超出即回普通移速。
    */
    chargeDistance?: number;
    /**
     * 冲刺阶段的移速倍率（4 = 四倍）。与 moveSpeed、卡组加成、冰冻减速相乘（不覆盖），
     * 所以「被冻住时冲锋」仍然慢。留空 / 1 不加速。
    */
    chargeSpeedScale?: number;
    /**
     * 命中时额外播一次的表现（pvpSkill 命中附加特效）。只做表现、不参与伤害：
     * ZCAttackResolutionSystem 在命中事件后补一条 area 事件，默认落受击点、走地面层。
     * 运动霸借「重骑兵_践踏」当气浪 —— 那是自身为中心的地面冲击环，落点由 impactEffectAnchor 定。
    */
    impactEffectPrefabPath?: string;
    /**
     * 命中附加特效的圆心落点比例（pvpSkill.impactEffectAnchor，0~1，留空 0）。
     * 0 受击点 / 0.5 双方中点 / 1 出手点，中间线性插值。
    */
    impactEffectAnchor?: number;
    /** area 持续秒数；0=一次性。*/
    durationSeconds?: number;
    /** 贯穿/穿透射程（逻辑距离）。配置了该值时终点沿目标方向延伸此射程并穿透路径上的敌人。*/
    penetrateRange?: number;
    waves?: number;
    slowRatio?: number;
    /** 命中单位后施加的状态 id（pvpStatus.statusId）；不填=不施加。直伤/弹道命中均生效。*/
    onHitStatusId?: string;
    /** 旧客户端公式组（兼容旧配置；由 skillView.hurt / exHurt 解析而来）。*/
    legacyEffectKeys?: readonly string[];
}

export interface ZCUnitDefinition {
    unitId: ZCUnitId;
    captain?: true;
    name: string;
    /**
     * 该行的卡面头像（pvpCard / monsterCard.headIcon，icon.json 图标名或直路径）。
     * 只给「不在卡目录里的单位」兜底：主角（type = 6）在编译期被过滤出 cards，
     * 统计这类按卡展示的消费方拿不到 ZCDeckCard，只能回单位定义取头像。
     */
    headIcon?: string;
    /** 该行的卡牌品级（1=绿 2=蓝 3=紫 4=金）。与 headIcon 同用途：拿不到卡目录时选品级底框。 */
    rarity?: ZCCardRarity;
    maxHp: number;
    attack: number;
    moveSpeed: number;
    attackRange: number;
    attackInterval: number;
    attackDuration: number;
    attackHitTime: number;
    bodyRadius: number;
    /** pvpCard.unitValueFactor：越小越优先，仅重新索敌生效；旧配置缺省为 1。*/
    valueFactor?: number;
    spawnSeconds: number;
    flying: boolean;
    canAttackAir: boolean;
    hero: boolean;
    prefabPath: string;
    /**
     * 兵种美术的等比缩放系数（pvpCard / monsterCard 同名列，策划按实际体量配 0.8~1.5）。
     * 必填、解析层永远给值（留空按 1），避免每个消费方各写一遍 ?? 1 而漏掉一处。
     * 与 ZCUnitView 的 SPINE_CANVAS_TARGET_HEIGHT 不是一回事：那是骨架画布归一化的技术补偿，
     * 这里是策划的表现系数，在归一之后叠加，两者相乘。
    */
    prefabSize: number;
    /**
     * 结算页立绘位使用的体型系数（取 prefabSize 与 pvpCard.gameEndPrefabSize 的较小值）。
     * 战场按骨架画布归一化，结算立绘按待机首帧包围盒归一化，需要表内上限约束避免过度放大。
     */
    gameEndPrefabSize: number;
    attackProfile: ZCAttackProfile;
    /** 强化那击对应技能行档案；未配置强化时 undefined。*/
    empoweredProfile?: ZCAttackProfile;
    /**
     * 副技能行档案（attackProfile.secondarySkillId 指向的行）；没配副轨为 undefined。
     * 只给 castFanSkill 取表现路径 / 半径 / 名字；数值一律走技能计划行的 skillParamJson。
    */
    secondaryProfile?: ZCAttackProfile;
}

/**
 * 卡牌类型：1=金矿 2=兵营 3=防御塔 4=城墙 5=主城 6=主角。
 * 城墙（4）是边的属性（wallHp），主角（6）只进单位目录，均不占 hex.building。
*/
export type ZCCardBuilding = Exclude<ZCBuildingType, ZCBuildingType.None>;

/** 集合判定而非区间：加/删类型自动跟随，不用同步上界。*/
const ZC_CARD_TYPE_VALUES: ReadonlySet<number> = new Set(ZC_CARD_TYPES);

export function isZCCardType(value: unknown): value is ZCCardType {
    return typeof value === 'number' && ZC_CARD_TYPE_VALUES.has(value);
}

/** 卡类型对应的建筑类型；城墙与主角不占用地面建筑位，返回 null。*/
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
    /**
     * 本卡产出兵种的引用。只有兵营卡填，建筑卡必须留空
     * （findUnplayableDeckCards 用 unitId==null 认建筑卡）。
    */
    unitId?: ZCUnitId;
    /** 本卡兵种的 resources 预制体路径；阵容上阵预览与对局使用同一资产。*/
    unitPrefabPath?: string;
    /**
     * 本卡兵种美术的等比缩放（pvpCard / monsterCard.prefabSize）。表内必填，非兵种卡统一填 1。
     * 只给表现层预览用：阵容页站台按它体现体型差；对局里同一系数由 ZCUnitView.applyVisualSize 乘在美术节点上。
    */
    prefabSize: number;
    traits?: ZCCardTraits;
    /** 建造倒计时（秒）；0 = 立即建成。表内必填。*/
    buildSeconds: number;
    /** 产兵 / 产金 / 攻击周期（秒）；由表列派生，表内必填。*/
    cycleSeconds: number;
    /** 建筑耐久基础值，与 unitId 指向的兵种血量无关。表内必填。*/
    baseHp: number;
    /** 每次产出的基础数量；无产出语义的卡填 0。表内必填。*/
    cycleBaseValue: number;
    /** 每品级追加的建筑耐久；无建筑语义的卡填 0。表内必填。*/
    cyclePerTierValue: number;
    /** 建筑每次产金数量（固定值，不随品级变）；无产金语义的卡填 0。表内必填。*/
    buildDigGoldNum: number;
    /**
     * 卡牌头像，值是 icon.json 图标名。包名决定目录（兵种 cardHead / 玩家 head），
     * 用 HeadArt.loadHeadIconFrame 加载。留空 = 暂无头像。
    */
    headIcon?: string;
    /**
     * 建筑外观图名（`resources/image/buildings` 下的图片名，不含扩展名）。
     * 兵营/主城的专属外观；留空由视图按建筑类型回退通用图。
    */
    buildIcon?: string;
    /**
     * 该卡的技能编号列表（pvpCard.skillList，顺序即 UI 顺序）。
     * 编号与后端 CmdPvpHeroSkillInfo.id / 技能升级请求体一致；名字与解锁等级在 armySkillLevelUp。
     * 空数组 = 这张卡没有技能（主城 / 金矿），不是「还没加载」。
    */
    skillIds: readonly number[];
}

export function getPlayerDeck(): readonly ZCDeckCard[] {
    return ZC_RUNTIME_CONFIG.snapshot.playerDeck ?? [];
}

export function getEnemyDeck(): readonly ZCDeckCard[] {
    return ZC_RUNTIME_CONFIG.snapshot.enemyDeck ?? [];
}

const EMPTY_MINE_INCOMES: Readonly<Record<string, Readonly<Record<string, number>>>> = {};

/**
 * 金矿每级产金表：卡编号 → 等级字符串 → digGoldNum（mineLevelUp 编译产物）。
 * 对局中金矿等级由服务端下发，本表随 ZCMatchConfig 冻结；表缺失时回落 pvpCard.buildDigGoldNum。
 */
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

/**
 * 按卡牌 id 取该卡配置的建筑外观图名（buildIcon）。
 *
 * 只查当前本地卡牌目录（玩家 / PVE 敌方）；未配 buildIcon 或卡不在目录中返回空串，
 * 由视图按建筑类型回退通用图。
*/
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

/**
 * 品级元数据，与 cardUiArtRarity 的 rarity / name / sort 三列同形。
 * sort 是列表展示权重；对局里的品级档位（1=绿 … 4=金）由它在表里的反序位置派生，
 * 改表 sort 档位自动跟随，代码不另维护 rank 常量。
*/
export interface ZCCardRarityMeta {
    readonly id: ZCCardRarity;
    readonly name: string;
    readonly sort: number;
}

/** 表尚未加载时（纯 model 单测、无 UI 配置的场景）的兜底，来自 cardUiArtRarity 生成物。*/
const DEFAULT_CARD_RARITY_META: readonly ZCCardRarityMeta[] = ZC_CARD_RARITY_META;

/** 已按 `sort` 升序排列，`rarityRank` / `rarityOfTier` 依赖这个不变量。*/
function rarityMetadata(): readonly ZCCardRarityMeta[] {
    return ZC_RUNTIME_CONFIG.snapshot.rarityMeta ?? DEFAULT_CARD_RARITY_META;
}

/**
 * 注入品级元数据（`CardRepository.loadArtConfig()` 与 `ZCGameLoader` 解析三表后调用）。
 * 未提到的品级沿用兜底；空数组回退整张兜底表，不留残值。
*/
export function setCardRarityMeta(source: readonly ZCCardRarityMeta[]): void {
    if (source.length === 0) {
        ZC_RUNTIME_CONFIG.updateCatalogs({ rarityMeta: DEFAULT_CARD_RARITY_META });
        return;
    }
    const merged = new Map<ZCCardRarity, ZCCardRarityMeta>(DEFAULT_CARD_RARITY_META.map((meta) => [meta.id, meta]));
    for (const meta of source) if (meta.name) merged.set(meta.id, meta);
    ZC_RUNTIME_CONFIG.updateCatalogs({ rarityMeta: Array.from(merged.values()).sort((a, b) => a.sort - b.sort) });
}

/** 当前品级元数据（`sort` 升序），卡牌侧读它做列表排序。*/
export function cardRarityMeta(): readonly ZCCardRarityMeta[] {
    return rarityMetadata();
}

export function rarityDisplayName(rarity: ZCCardRarity): string {
    const meta = rarityMetadata().find((item) => item.id === rarity);
    return meta ? meta.name : '';
}

/**
 * 品级映射对局档位（1 到 4，绿为 1、金为 4）。
 *
 * sort 越小展示越靠前（金为 0、绿为 3），因此档位按数组长度减去位序计算，随表权重自动对齐。
*/
export function rarityRank(rarity: ZCCardRarity): number {
    const metadata = rarityMetadata();
    const index = metadata.findIndex((meta) => meta.id === rarity);
    return index < 0 ? 0 : metadata.length - index;
}

/** 对局档位（1 到 4）映射品级标识；越界返回 undefined。*/
export function rarityOfTier(tier: number): ZCCardRarity | undefined {
    const metadata = rarityMetadata();
    const index = metadata.length - tier;
    return index >= 0 && index < metadata.length ? metadata[index].id : undefined;
}

export function rarityNameOfTier(tier: number): string {
    const rarity = rarityOfTier(tier);
    return rarity ? rarityDisplayName(rarity) : '';
}

/** 问号地块运气评语，按品级；蓝品级刻意无文案（all-random 抽不到蓝卡）。*/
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

/** 四维任一形成克制时取最高倍率；金矿不参与。*/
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
    /** 射程倍率（羁绊 7=单位射程）。*/
    unitRangeMultiplier: number;
    /** 攻速倍率（羁绊 8=攻击速度），结算时除 `attackInterval`。*/
    attackSpeedMultiplier: number;
    /** 受到伤害倍率（羁绊 9=受到伤害），负值即减伤。*/
    damageTakenMultiplier: number;
}

export interface ZCBondRule {
    id: number;
    name: string;
    trait: keyof ZCCardTraits;
    /** 目标标签数字 id；'any' = 任一相同标签计数。*/
    target: ZCAttackTrait | ZCCampTrait | 'any';
    threshold: number;
    /** 「J-技能表 / 修改器」的行 id。效果本体不在羁绊表里表达，本表只判「什么时候生效」。*/
    modifierId: number;
    /** 面板文案（表 `effect` 列），含「出战N个：」前缀。*/
    effect: string;
}

/** 面板用的一条羁绊：同 id 的多行按门槛并成多档。 */
export interface ZCBond {
    readonly id: number;
    readonly name: string;
    readonly trait: keyof ZCCardTraits;
    readonly target: ZCAttackTrait | ZCCampTrait | 'any';
    readonly tiers: readonly ZCBondTier[];
}

export interface ZCBondTier {
    readonly threshold: number;
    /** 面板文案；同档多条效果时取首行（其余行只承载数值）。*/
    readonly text: string;
}

export function getBondRules(): readonly ZCBondRule[] {
    return ZC_RUNTIME_CONFIG.snapshot.bonds ?? [];
}

/** 阵容乘数里能被羁绊修改器推动的字段；其余字段（`incomeBonus`）目前没有对应词条。*/
type ZCBondMultiplierField =
    | 'unitHpMultiplier'
    | 'unitAttackMultiplier'
    | 'moveSpeedMultiplier'
    | 'unitRangeMultiplier'
    | 'attackSpeedMultiplier'
    | 'spawnIntervalMultiplier'
    | 'damageTakenMultiplier';

/**
 * 修改器词条落到哪个乘数。键是 `pvpAttrMap.statId`，即中文词条名先经属性表映射，
 * 再进这张表 —— 策划换词条不用改代码，只要 statId 在这里登记过。
 *
 * `sign`：减伤与冷却缩减在表里都是「正数表示削弱量」，乘数侧要倒过来减。
*/
const BOND_MULTIPLIER_STATS: Readonly<Record<string, { field: ZCBondMultiplierField; sign: 1 | -1 }>> = {
    attack: { field: 'unitAttackMultiplier', sign: 1 },
    maxHp: { field: 'unitHpMultiplier', sign: 1 },
    moveSpeed: { field: 'moveSpeedMultiplier', sign: 1 },
    attackRange: { field: 'unitRangeMultiplier', sign: 1 },
    attackSpeed: { field: 'attackSpeedMultiplier', sign: 1 },
    recruitCd: { field: 'spawnIntervalMultiplier', sign: -1 },
    damageTaken: { field: 'damageTakenMultiplier', sign: -1 },
};

/**
 * 把一档羁绊挂的修改器折进阵容乘数。
 *
 * 词条值统一按**百分点**填写（`14` = 14%），与 `apply_bond_modifiers.py` 的落表口径一致，
 * 因此这里固定 `/100`，不读 `pvpAttrMap.scale`（同名百分比词条在表里 scale 有 1 和 0.01 两种）。
 *
 * 只有「修改属性 / 替换属性」参与结算；`羁绊机制`（召唤、复活、护盾、成长类）
 * 目前没有落地系统，跳过结算但文案照常显示。
*/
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
            //  配错词条要炸在配置边界，而不是安静地少一条属性。
            if (!effect) throw new Error(`[bonds] 修改器 ${modifierId} 的属性「${legacyKey}」没有阵容乘数落点`);
            const value = Number(rawValue);
            if (!Number.isFinite(value)) throw new Error(`[bonds] 修改器 ${modifierId} 的「${legacyKey}」不是数字`);
            bonuses[effect.field] += effect.sign * value / 100;
        }
    }
}

/**
 * 由八卡阵容按 pvpBond 规则实时计算羁绊。
 *
 * 同一羁绊在表里是多行（每条 3 档，门槛递增），这里**逐行判门槛** ⇒ 达到高档时
 * 低档也一并生效（3/5/7 累加），与面板「出战N个：…」逐条点亮的读法一致。
 * 每行的效果由 `modifierId` 指向「J-技能表 / 修改器」，本函数只负责折算成乘数。
*/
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
        // 同一条羁绊的多档会命中多行；名字只记一次，避免面板重复。
        if (!activated.has(rule.id)) {
            activated.add(rule.id);
            result.activeBonds.push(rule.name);
        }
        applyBondModifier(result, rule.modifierId, catalogs);
    }
    return result;
}

/**
 * 面板数据：同 id 的多行并成一条羁绊的多档（按门槛升序）。
 * 同档多条效果时只取首行文案 —— 第二行是纯数值行，文案写在条件说明里。
*/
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

//#region PVP 单位目录
/**
 * 查全量卡目录。取不到返回 null 而不抛错：奖励发放是玩法表现，查不到就不发这一项，
 * 不该让整局崩在领奖那一刻。配置错误靠 pvp_card_check.py 那类守卫暴露。
*/
export function findCatalogCard(cardId: string | null | undefined): ZCDeckCard | null {
    if (!cardId) return null;
    const catalog = ZC_RUNTIME_CONFIG.snapshot.cardCatalog;
    return catalog ? (catalog.get(String(cardId)) ?? null) : null;
}

export function hasUnitDefinition(unitId: ZCUnitId): boolean {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    return units ? units.has(unitId) : false;
}

/** 取单位定义：数值/Prefab 由 pvpCard 单位列提供，技能由 pvpSkill 提供。不完整时抛错，不兜底。*/
export function resolveUnitDefinition(unitId: ZCUnitId): ZCUnitDefinition {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    const definition = units ? units.get(unitId) : undefined;
    if (!definition || definition.maxHp == null || definition.attack == null || !definition.prefabPath || !definition.attackProfile) {
        throw new Error(`[ZCCombatCatalog] 单位 ${unitId} 的 PVP 配置不完整`);
    }
    return definition;
}

/** 全部可上场单位定义，供批量加载 Prefab。*/
export function getAllUnitDefinitions(): ZCUnitDefinition[] {
    const units = ZC_RUNTIME_CONFIG.snapshot.units;
    return units ? Array.from(units.values()) : [];
}
//#endregion
