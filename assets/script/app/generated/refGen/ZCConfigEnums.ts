/**
 * 由 tools/config/gen_config_enums.mjs 从 remoteRef 配置表生成，禁止手改。
 * 取值登记在 tools/config/config_enums.json；改枚举先改登记单，再跑导表或本脚本。
 */

/** 卡牌类型；pvpCard.type 与 pvpTile.eligibleCardTypes 共用。6=主角行，不可上阵。 */
export const ZCCardType = {
    Mine: 1,
    Barracks: 2,
    Tower: 3,
    Wall: 4,
    Hq: 5,
} as const;
export type ZCCardType = (typeof ZCCardType)[keyof typeof ZCCardType];

export const ZC_CARD_TYPES: readonly ZCCardType[] = [
    1,
    2,
    3,
    4,
    5,
];

export const ZC_CARD_TYPE_NAMES: Readonly<Record<ZCCardType, string>> = {
    1: "金矿",
    2: "兵营",
    3: "防御塔",
    4: "城墙",
    5: "主城",
};

/** 卡牌品级 id；pvpCard.rarity 为数字档位，由 ZCPvpTableParser 按此顺序映射为 id。 */
export const ZCCardRarity = {
    gold: "gold",
    purple: "purple",
    blue: "blue",
    green: "green",
} as const;
export type ZCCardRarity = (typeof ZCCardRarity)[keyof typeof ZCCardRarity];

export const ZC_CARD_RARITIES: readonly ZCCardRarity[] = [
    "gold",
    "purple",
    "blue",
    "green",
];

/** 职业标签；值即 pvpCard.traits.attack 与 cardUiArtClass.name 的中文原文。 */
export const ZCAttackTrait = {
    archer: "射手",
    warrior: "战士",
    mage: "法师",
    tank: "坦克",
} as const;
export type ZCAttackTrait = (typeof ZCAttackTrait)[keyof typeof ZCAttackTrait];

export const ZC_ATTACK_TRAITS: readonly ZCAttackTrait[] = [
    "射手",
    "战士",
    "法师",
    "坦克",
];

/** 阵营标签；值即 pvpCard.traits.camp 与 cardUiArtCamp.name 的中文原文。 */
export const ZCCampTrait = {
    huaguo: "花果",
    mogu: "蘑菇",
    penzai: "盆栽",
    jiangshi: "僵尸",
} as const;
export type ZCCampTrait = (typeof ZCCampTrait)[keyof typeof ZCCampTrait];

export const ZC_CAMP_TRAITS: readonly ZCCampTrait[] = [
    "花果",
    "蘑菇",
    "盆栽",
    "僵尸",
];

/** 可开发地块类型；pvpTile.id 与 pvpTileGen.tileType 共用。 */
export const ZCPvpTileType = {
    AllRandom: 10001,
    BarracksCommon: 10002,
    BarracksMedium: 10003,
    BarracksAdvanced: 10004,
    Mine: 10005,
} as const;
export type ZCPvpTileType = (typeof ZCPvpTileType)[keyof typeof ZCPvpTileType];

export const ZC_PVP_TILE_TYPES: readonly ZCPvpTileType[] = [
    10001,
    10002,
    10003,
    10004,
    10005,
];

export const ZC_PVP_TILE_TYPE_NAMES: Readonly<Record<ZCPvpTileType, string>> = {
    10001: "全类型随机",
    10002: "随机兵营-普通",
    10003: "随机兵营-中等",
    10004: "随机兵营-高级",
    10005: "金矿",
};

/** 中立资源组类型；neutralResourceGroup.resourceType。1 宝箱 / 2 金矿 / 3 兵团 / 4 神器充能 / 5 兵营 / 6 战斗Buff / 7 强化门 / 8 衍生地块 / 9 传送门 / 10 号角 / 11 野怪 / 12 防御塔位。 */
export const ZCNeutralResourceType = {
    Chest: 1,
    Mine: 2,
    Unit: 3,
    ArtifactCharge: 4,
    Barracks: 5,
    BattleBuff: 6,
    Gate: 7,
    Extension: 8,
    Portal: 9,
    Horn: 10,
    Monster: 11,
    Tower: 12,
} as const;
export type ZCNeutralResourceType = (typeof ZCNeutralResourceType)[keyof typeof ZCNeutralResourceType];

/** 技能/强化触发方式；pvpSkillBinding.trigger 与 pvpSkill.trigger 共用。 */
export const ZCSkillTrigger = {
    everyNAttacks: "every_n_attacks",
    everySeconds: "every_seconds",
} as const;
export type ZCSkillTrigger = (typeof ZCSkillTrigger)[keyof typeof ZCSkillTrigger];

/** 出手方式与战斗事件类型；pvpSkill.mode 与 ZCAttackProfile.mode 共用。 */
export const ZCCombatEventType = {
    Melee: "melee",
    Projectile: "projectile",
    Area: "area",
} as const;
export type ZCCombatEventType = (typeof ZCCombatEventType)[keyof typeof ZCCombatEventType];

/** 硬控种类；pvpStatus.control。 */
export const ZCControlKind = {
    Stun: "stun",
    Freeze: "freeze",
    Paralysis: "paralysis",
    Blind: "blind",
} as const;
export type ZCControlKind = (typeof ZCControlKind)[keyof typeof ZCControlKind];

/** 周期伤害基数；pvpStatus.periodicBasis。 */
export const ZCStatusBasis = {
    TargetMaxHp: "targetMaxHp",
    SenderAttack: "senderAttack",
} as const;
export type ZCStatusBasis = (typeof ZCStatusBasis)[keyof typeof ZCStatusBasis];

/** 重复施加状态时的刷新策略；pvpStatus.refreshPolicy。 */
export const ZCStatusRefreshPolicy = {
    Refresh: "refresh",
    Extend: "extend",
    Keep: "keep",
} as const;
export type ZCStatusRefreshPolicy = (typeof ZCStatusRefreshPolicy)[keyof typeof ZCStatusRefreshPolicy];

/** 属性修改运算；pvpAttrMap.operation 与 pvpSkillPlan.operation。 */
export const ZCStatOperation = {
    Add: "add",
    AddRate: "addRate",
    Multiply: "multiply",
    Override: "override",
} as const;
export type ZCStatOperation = (typeof ZCStatOperation)[keyof typeof ZCStatOperation];

/** 修改器数值单位；pvpAttrMap.sourceUnit。 */
export const ZCSourceUnit = {
    Flat: "flat",
    Percent: "percent",
    BasisPoint: "basisPoint",
    Millisecond: "millisecond",
    Second: "second",
    Ratio: "ratio",
    Count: "count",
    Text: "text",
} as const;
export type ZCSourceUnit = (typeof ZCSourceUnit)[keyof typeof ZCSourceUnit];

/** 文本覆盖属性 id；pvpAttrMap.sourceUnit=text 且走单位文本替换的行。bannerCritRate 属 buff 名称专用 handler，不在此列。 */
export const ZCTextStatId = {
    Type: "type",
    Model: "model",
    AttackType: "attackType",
} as const;
export type ZCTextStatId = (typeof ZCTextStatId)[keyof typeof ZCTextStatId];

/** PVP 运行时稳定属性 id；pvpAttrMap.statId（文本属性 type/model/attackType 由 ZCTextStatId 单独管理）。标 reserved 的 4 个是运行时代码扩展，表里暂未使用。 */
export const ZCStatId = {
    attack: "attack",
    attackCount: "attackCount",
    attackDuration: "attackDuration",
    attackHitTime: "attackHitTime",
    attackInterval: "attackInterval",
    attackRange: "attackRange",
    attackSpeed: "attackSpeed",
    bannerCritRate: "bannerCritRate",
    bannerTargetCount: "bannerTargetCount",
    bodySizePct: "bodySizePct",
    buildingHp: "buildingHp",
    bulletAngle: "bulletAngle",
    bulletNum: "bulletNum",
    bulletSizeScale: "bulletSizeScale",
    critDamage: "critDamage",
    critRate: "critRate",
    damageRate: "damageRate",
    directionCount: "directionCount",
    empoweredEvery: "empoweredEvery",
    executeChance: "executeChance",
    expireDamageRate: "expireDamageRate",
    explosionDamageRate: "explosionDamageRate",
    freezeDuration: "freezeDuration",
    hpRegenPct: "hpRegenPct",
    impactDamageRate: "impactDamageRate",
    lifestealRate: "lifestealRate",
    maxHp: "maxHp",
    moveSpeed: "moveSpeed",
    moveSpeedBoost: "moveSpeedBoost",
    pierceCount: "pierceCount",
    projectileCount: "projectileCount",
    recruitCd: "recruitCd",
    recruitMaxNum: "recruitMaxNum",
    shieldRatio: "shieldRatio",
    singleRecruitLegionCount: "singleRecruitLegionCount",
    singleRecruitNum: "singleRecruitNum",
    slowRatio: "slowRatio",
    zoneCount: "zoneCount",
} as const;
export type ZCStatId = (typeof ZCStatId)[keyof typeof ZCStatId];

export const ZC_CONFIG_STAT_IDS: readonly ZCStatId[] = [
    "attack",
    "attackCount",
    "attackDuration",
    "attackHitTime",
    "attackInterval",
    "attackRange",
    "attackSpeed",
    "bannerCritRate",
    "bannerTargetCount",
    "bodySizePct",
    "buildingHp",
    "bulletAngle",
    "bulletNum",
    "bulletSizeScale",
    "critDamage",
    "critRate",
    "damageRate",
    "directionCount",
    "empoweredEvery",
    "executeChance",
    "expireDamageRate",
    "explosionDamageRate",
    "freezeDuration",
    "hpRegenPct",
    "impactDamageRate",
    "lifestealRate",
    "maxHp",
    "moveSpeed",
    "moveSpeedBoost",
    "pierceCount",
    "projectileCount",
    "recruitCd",
    "recruitMaxNum",
    "shieldRatio",
    "singleRecruitLegionCount",
    "singleRecruitNum",
    "slowRatio",
    "zoneCount",
];

/** 属性修改作用域；pvpAttrMap.domain。 */
export const ZCModifierDomain = {
    Unit: "unit",
    Skill: "skill",
    Building: "building",
    Economy: "economy",
    Status: "status",
} as const;
export type ZCModifierDomain = (typeof ZCModifierDomain)[keyof typeof ZCModifierDomain];

/** 技能状态机模式；pvpSkillPlan.stateMode 与 pvpSkillBinding.stateMode 共用。 */
export const ZCSkillStateMode = {
    None: "none",
    Counter: "counter",
    CastFsm: "cast-fsm",
} as const;
export type ZCSkillStateMode = (typeof ZCSkillStateMode)[keyof typeof ZCSkillStateMode];

/** 技能升级档推进方式；pvpSkillPlan.progressionMode。 */
export const ZCSkillProgressionMode = {
    Replace: "replace",
    Accumulate: "accumulate",
    Branch: "branch",
} as const;
export type ZCSkillProgressionMode = (typeof ZCSkillProgressionMode)[keyof typeof ZCSkillProgressionMode];
