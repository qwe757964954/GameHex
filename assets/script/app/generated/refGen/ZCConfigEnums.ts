/**
 * 由 tools/config/gen_config_enums.mjs 从 remoteRef 配置表生成，禁止手改。
 * 取值登记在 tools/config/config_enums.json；改枚举先改登记单，再跑导表或本脚本。
 */

/** 卡牌类型；pvpCard.type 与 pvpTile.eligibleCardTypes 共用。6=主角，仅进单位目录，不上阵、不占格子建筑。 */
export enum ZCCardType {
    Mine = 1,
    Barracks = 2,
    Tower = 3,
    Wall = 4,
    Hq = 5,
    Captain = 6,
}

/** 卡牌品级；pvpCard/monsterCard.rarity 的数字档位，1=普通 2=稀有 3=史诗 4=传说。 */
export enum ZCCardRarity {
    Gold = 4,
    Purple = 3,
    Blue = 2,
    Green = 1,
}

/** 职业标签；pvpCard/monsterCard.traits.attack 的数字 id，1=射手 2=战士 3=法师 4=坦克；展示名取 cardUiArtClass.name。 */
export enum ZCAttackTrait {
    Archer = 1,
    Warrior = 2,
    Mage = 3,
    Tank = 4,
}

/** 阵营标签；pvpCard/monsterCard.traits.camp 的数字 id，1=花果 2=蘑菇 3=盆栽 4=僵尸；展示名取 cardUiArtCamp.name。 */
export enum ZCCampTrait {
    Huaguo = 1,
    Mogu = 2,
    Penzai = 3,
    Jiangshi = 4,
}

/** 可开发地块类型；pvpTile.id 与 pvpTileGen.tileType 共用。 */
export enum ZCPvpTileType {
    AllRandom = 10001,
    BarracksCommon = 10002,
    BarracksMedium = 10003,
    BarracksAdvanced = 10004,
    Mine = 10005,
}

/** 中立资源组类型；neutralResourceGroup.resourceType。1 宝箱 / 2 金矿 / 3 兵团 / 4 神器充能 / 5 兵营 / 6 战斗Buff / 7 强化门 / 8 衍生地块 / 9 传送门 / 10 号角 / 11 野怪 / 12 防御塔位。 */
export enum ZCNeutralResourceType {
    Chest = 1,
    Mine = 2,
    Unit = 3,
    ArtifactCharge = 4,
    Barracks = 5,
    BattleBuff = 6,
    Gate = 7,
    Extension = 8,
    Portal = 9,
    Horn = 10,
    Monster = 11,
    Tower = 12,
}

/** 技能/强化触发方式；pvpSkillBinding.trigger 与 pvpSkill.trigger 共用。1=每 N 次普攻，2=每 X 秒。 */
export enum ZCSkillTrigger {
    everyNAttacks = 1,
    everySeconds = 2,
}

/** 出手方式与战斗事件类型；pvpSkill.mode 与 ZCAttackProfile.mode 共用。1=近战，2=弹道，3=范围。 */
export enum ZCCombatEventType {
    Melee = 1,
    Projectile = 2,
    Area = 3,
}

/** 硬控种类；pvpStatus.control。1=眩晕，2=冰冻，3=麻痹，4=致盲。 */
export enum ZCControlKind {
    Stun = 1,
    Freeze = 2,
    Paralysis = 3,
    Blind = 4,
}

/** 周期伤害基数；pvpStatus.periodicBasis。1=目标最大生命，2=施法者攻击。 */
export enum ZCStatusBasis {
    TargetMaxHp = 1,
    SenderAttack = 2,
}

/** 重复施加状态时的刷新策略；pvpStatus.refreshPolicy。1=刷新时长，2=叠加时长，3=保持原状。 */
export enum ZCStatusRefreshPolicy {
    Refresh = 1,
    Extend = 2,
    Keep = 3,
}

/** 属性修改运算；pvpAttrMap.operation、pvpModifierOverride.operation 与 pvpSkillPlan.operation。1=加法，2=加法百分比，3=乘算，4=覆盖。 */
export enum ZCStatOperation {
    Add = 1,
    AddRate = 2,
    Multiply = 3,
    Override = 4,
}

/** 修改器数值单位；pvpAttrMap.sourceUnit。1=固定值，2=百分比，3=万分比，4=毫秒，5=秒，6=比率，7=次数，8=文本。 */
export enum ZCSourceUnit {
    Flat = 1,
    Percent = 2,
    BasisPoint = 3,
    Millisecond = 4,
    Second = 5,
    Ratio = 6,
    Count = 7,
    Text = 8,
}

/** 文本覆盖属性 id；pvpAttrMap.sourceUnit=8(text) 且走单位文本替换的行。bannerCritRate 属 buff 名称专用 handler，不在此列。 */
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
    damageTaken: "damageTaken",
    directionCount: "directionCount",
    empoweredEvery: "empoweredEvery",
    executeChance: "executeChance",
    expireDamageRate: "expireDamageRate",
    explosionDamageRate: "explosionDamageRate",
    freezeDuration: "freezeDuration",
    highHpDamageRate: "highHpDamageRate",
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
    skillDamage: "skillDamage",
    slowRatio: "slowRatio",
    zoneCount: "zoneCount",
} as const;
export type ZCStatId = (typeof ZCStatId)[keyof typeof ZCStatId];

/** 属性修改作用域；pvpAttrMap.domain 与 pvpModifierOverride.domain。1=单位，2=技能，3=建筑，4=经济，5=状态。 */
export enum ZCModifierDomain {
    Unit = 1,
    Skill = 2,
    Building = 3,
    Economy = 4,
    Status = 5,
}

/** 技能状态机模式；pvpSkillPlan.stateMode 与 pvpSkillBinding.stateMode 共用。1=无状态机，2=计数触发，3=施法状态机。 */
export enum ZCSkillStateMode {
    None = 1,
    Counter = 2,
    CastFsm = 3,
}

/** 技能升级档推进方式；pvpSkillPlan.progressionMode。1=替换，2=累加，3=分支。 */
export enum ZCSkillProgressionMode {
    Replace = 1,
    Accumulate = 2,
    Branch = 3,
}

/** 入口/功能解锁条件类型；open 表 visibleCondition 与 condition 的 type 字段。 */
export const ZCEntranceConditionType = {
    Open: "open",
    Close: "close",
    NotTiShen: "notTiShen",
    RoleLevel: "roleLevel",
    BattleLevel: "battleLevel",
    TerritoryLevel: "territoryLevel",
    TerritoryLevelActivated: "territoryLevelActivated",
    UnlockCell: "unlockCell",
    PassCell: "passCell",
    GuideStep: "guideStep",
    RoleCreateDays: "roleCreateDays",
    MiningShow: "miningShow",
    HasFirstRecharge: "hasFirstRecharge",
    DailyShareShow: "dailyShareShow",
    OsRankShow: "osRankShow",
    GuardsExist: "guardsExist",
    LotteryOpen: "lotteryOpen",
    GuanKaGiftShow: "guanKaGiftShow",
} as const;
export type ZCEntranceConditionType = (typeof ZCEntranceConditionType)[keyof typeof ZCEntranceConditionType];
