import { ZC_RUNTIME_CONFIG } from './ZCRuntimeConfigStore';
/**
 * 《占城大师》战斗卡牌目录。
 * 人物与基础数值裁剪自 client 的 army/general/monster 表，规则层按三分钟竖屏对局缩放。
*/

/** 单位标识 = pvpCard.json 卡行 unitId 列。一律以表 id 为准，客户端不自带兵种命名。*/
export type ZCUnitId = string;

/** pvpCard 的独立主角行，同时是战场单位 ID。*/
export const ZC_CAPTAIN_UNIT_ID = '1001';

/**
 * 技能强化（大招）触发方式，值域与 pvpSkillBinding.trigger 一致。
 * 两种节拍都要能配：每 N 次普攻 / 每 X 秒。
*/
export const ZCSkillTrigger = {
    everyNAttacks: 'every_n_attacks',
    everySeconds: 'every_seconds',
} as const;
export type ZCSkillTrigger = typeof ZCSkillTrigger[keyof typeof ZCSkillTrigger];

/** 出手方式与战斗事件类型：近战、弹道、范围（ZCAttackProfile.mode 与 ZCCombatEvent.type 共用）。*/
export const ZCCombatEventType = {
    Melee: 'melee',
    Projectile: 'projectile',
    Area: 'area',
} as const;
export type ZCCombatEventType = typeof ZCCombatEventType[keyof typeof ZCCombatEventType];

/**
 * 强化攻击的表现缩放倍率。
 *
 * 全部卡牌（含怪物卡）的强化攻击与普通攻击共用同一套特效预制体，仅在表现尺寸上放大 20%，
 * 避免同一张卡外观突变及重复维护两份资源。
 * 该倍率仅作用于视图层事件缩放 effectScale，不影响 collisionRadius 或 areaRadius 等判定半径。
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
     * 冲刺触发距离（逻辑像素，需乘以 rules.combatDistanceScale 换算为世界坐标）；留空表示不冲刺。
     *
     * 按到当前目标的距离不大于 chargeDistance 判定，不设滞回，超出距离即切回普通移速。
    */
    chargeDistance?: number;
    /**
     * 冲刺阶段的移速倍率（4 = 四倍速）。`chargeDistance` 生效期间乘在各条移动推进上，
     * 与 `moveSpeed`、卡组加成、冰冻减速相乘（不是覆盖），所以「被冻住时冲锋」仍然慢。
     * 留空 / 1 = 不加速；< 1 会被 `optionalPositiveNumber` 之外的守卫挡掉（见 parser）。
    */
    chargeSpeedScale?: number;
    /**
     * 命中时额外播一次的表现（pvpSkill「命中附加特效」）。只影响表现、不参与伤害，
     * 由 `ZCAttackResolutionSystem` 在真正的命中事件之后补一条 `area` 事件，
     * 默认落在受击点、走地面层（`zcCombatEffectLayerOf('area') = 'ground'`）。
     * 运动霸用 `重骑兵_践踏` 当「气浪」—— 项目里没有名为「气浪」的美术资源；
     * 这块美术是以自身为中心摊开的地面冲击环，所以它的落点改由下面的 `impactEffectAnchor` 定。
    */
    impactEffectPrefabPath?: string;
    /**
     * 命中附加特效的圆心落点比例（pvpSkill.impactEffectAnchor，范围 0 到 1，留空为 0）。
     *
     * 0 表示受击点，0.5 表示攻守双方中点，1 表示出手点，中间按比例线性插值；配置随技能行生效。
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
     * 兵种美术的等比缩放系数（`pvpCard` / `monsterCard` 同名列，策划按美术实际体量配 0.8~1.5）。
     *
     * 必填、解析层永远给值（表里留空按 1 兜底）：它直接乘进战场单位的美术缩放，
     * 缺省成可选会让每个消费方都要写一遍 `?? 1`，而漏一处就是「有的兵放大、有的兵没放大」。
     *
     * 与 `SPINE_CANVAS_TARGET_HEIGHT`（`ZCUnitView`）不是同一个东西：
     * 那是把 spine 骨架 canvas 归一到序列帧画布的技术性补偿（每个 spine 都不同），
     * 这里是策划给的表现性系数（在归一之后叠加）。两者相乘，顺序不能反。
    */
    prefabSize: number;
    /**
     * 结算页立绘位实际使用的体型系数（取 prefabSize 与 pvpCard.gameEndPrefabSize 的较小值）。
     *
     * 战场按骨架画布归一化，而结算立绘按待机首帧美术包围盒归一化，因此需按表内上限约束以避免过度放大。
     */
    gameEndPrefabSize: number;
    attackProfile: ZCAttackProfile;
    /** 强化那击对应技能行档案；未配置强化时 undefined。*/
    empoweredProfile?: ZCAttackProfile;
    /**
     * 副技能行档案（`attackProfile.secondarySkillId` 指过去的那一行）；没配副轨时 undefined。
     *
     * 只给 `ZCAttackResolutionSystem.castFanSkill` 取表现路径 / 半径 / 名字用 ——
     * 它的数值一律走技能计划行的 `skillParamJson`（三档不同），不读这里的 `damageRate`。
    */
    secondaryProfile?: ZCAttackProfile;
}

/**
 * 卡牌类型：1=金矿 2=兵营 3=防御塔 4=城墙 5=主城。
 * 城墙是边的属性（wallHp），不占 hex.building。
 *
 * 能量名用英文（不用中文 key），中文只留在 `ZC_CARD_TYPE_NAMES` 里作文案。
*/
export const ZCCardType = {
    Mine: 1,
    Barracks: 2,
    Tower: 3,
    Wall: 4,
    Hq: 5,
} as const;
export type ZCCardType = (typeof ZCCardType)[keyof typeof ZCCardType];

/** 卡类型对应的中文名称，仅用于玩家可见文案。*/
export const ZC_CARD_TYPE_NAMES = {
    [ZCCardType.Mine]: '金矿',
    [ZCCardType.Barracks]: '兵营',
    [ZCCardType.Tower]: '防御塔',
    [ZCCardType.Wall]: '城墙',
    [ZCCardType.Hq]: '主城',
} as const satisfies Readonly<Record<ZCCardType, string>>;

export type ZCCardBuilding = 'mine' | 'barracks' | 'tower' | 'hq';

/** 集合判定而非区间：加/删类型自动跟随，不用同步上界。*/
const ZC_CARD_TYPE_VALUES: ReadonlySet<number> = new Set(Object.values(ZCCardType));

export function isZCCardType(value: unknown): value is ZCCardType {
    return typeof value === 'number' && ZC_CARD_TYPE_VALUES.has(value);
}

/** 卡类型对应的建筑类型；城墙不占用地面建筑位，返回 null。*/
export function cardTypeToBuilding(type: ZCCardType): ZCCardBuilding | null {
    if (type === ZCCardType.Wall) return null;
    if (type === ZCCardType.Mine) return 'mine';
    if (type === ZCCardType.Barracks) return 'barracks';
    if (type === ZCCardType.Tower) return 'tower';
    return 'hq';
}

/**
 * 品级字符串标识（与卡牌美术表首列一致）；pvpCard.rarity 中仍使用数字 1 到 4。
 *
 * 此数组为唯一真源，顺序按展示序排列（金到绿）；对局档位顺序则由配置表的 sort 字段反推。
*/
const RARITY_IDS = ['gold', 'purple', 'blue', 'green'] as const;
export type ZCCardRarity = (typeof RARITY_IDS)[number];
export const ZC_CARD_RARITIES: readonly ZCCardRarity[] = RARITY_IDS;

/**
 * 卡牌标签两维：attack（职业）、camp（阵营）。
 *
 * 值是 `pvpCard.traits` 的原文，也是 `PVP-卡牌美术.xlsx` 职业 / 阵营 sheet 的 `name` 列；
 * 表里改词表时这里、`pvpCounter`、`pvpBond` 三处一起改（守卫见 `tests/card-dimensions-single-source.test.ts`）。
 *
 * 顺序即受击特效目录的约定顺序（`<职业>受击`）：`ZCGameLoader` 与 `ZCGameResourcePlan`
 * 直接遍历这份数组拼路径，别在别处再手写一遍这四个中文。
*/
const ATTACK_TRAIT_IDS = ['射手', '战士', '法师', '坦克'] as const;
export type ZCAttackTrait = (typeof ATTACK_TRAIT_IDS)[number];
export const ZC_ATTACK_TRAITS: readonly ZCAttackTrait[] = ATTACK_TRAIT_IDS;

const CAMP_TRAIT_IDS = ['花果', '蘑菇', '盆栽', '僵尸'] as const;
export type ZCCampTrait = (typeof CAMP_TRAIT_IDS)[number];
export const ZC_CAMP_TRAITS: readonly ZCCampTrait[] = CAMP_TRAIT_IDS;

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
     * 本卡兵种美术的等比缩放（`pvpCard` / `monsterCard` 的 `prefabSize`）。表内必填：
     * 非兵种卡（主城 / 金矿 / 塔 / 墙）统一填 1，兵种卡按实际美术填。
     *
     * 只给表现层的预览用：阵容页站台按它体现「这张卡的兵有多大」，否则所有兵种都被
     * 归一到同一个高度、看不出体型差。对局里同一个系数由 `ZCUnitView.applyVisualSize`
     * 乘在美术节点上 —— 两边同源（同一列），别在预览这边另立一套数值。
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
     * 卡牌头像，值是 icon.json 图标名（不是资源名）。
     * 包名决定目录（兵种头像 cardHead / 玩家头像 head），用 HeadArt.loadHeadIconFrame 加载。
     * 留空 = 暂无头像。
    */
    headIcon?: string;
    /**
     * 建筑外观图名（`resources/image/buildings` 下的图片名，不含扩展名）。
     * 兵营/主城的专属外观；留空由视图按建筑类型回退通用图。
    */
    buildIcon?: string;
    /**
     * 该卡的技能编号列表（`pvpCard.skillList`，顺序即 UI 顺序）。
     *
     * 编号与后端 `CmdPvpHeroSkillInfo.id` / 技能升级请求体的 `skillId` 同一套，
     * 技能名与各档解锁等级在 `armySkillLevelUp`（见 `card/CardSkillList`）。
     * 空数组 = 这张卡没有技能（主城 / 金矿），不是"还没加载"；表内必填。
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
 * 金矿每级产金表：卡编号映射等级字符串再映射 digGoldNum（mineLevelUp 编译产物）。
 *
 * 对局中金矿等级由服务端按席位下发，本表随 ZCMatchConfig 冻结进当前对局；
 * 表缺失时回落卡表 pvpCard.buildDigGoldNum。
 */
export function getZCMineIncomes(): Readonly<Record<string, Readonly<Record<string, number>>>> {
    return ZC_RUNTIME_CONFIG.snapshot.mineIncomes ?? EMPTY_MINE_INCOMES;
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
 * 品级元数据，与表 `cardUiArtRarity` 的 `rarity / name / sort` 三列同形。
 *
 * `sort` 是列表展示权重（0 最前）；对局里的品级档位（1=绿 … 4=金，用于建筑耐久与产出加成）
 * 由它在表里的反序位置派生（`rarityRank`），代码不再单独维护一份 rank 常量 —— 改表 `sort`，档位自动跟随。
*/
export interface ZCCardRarityMeta {
    readonly id: ZCCardRarity;
    readonly name: string;
    readonly sort: number;
}

/** 表尚未加载时（纯 model 单测、无 UI 配置的场景）的兜底，与 `cardUiArtRarity` 现值一致。*/
const DEFAULT_CARD_RARITY_META: readonly ZCCardRarityMeta[] = [
    { id: 'gold', name: '传说', sort: 0 },
    { id: 'purple', name: '史诗', sort: 1 },
    { id: 'blue', name: '稀有', sort: 2 },
    { id: 'green', name: '普通', sort: 3 },
];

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
    attacker: string;
    defender: string;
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
}

export type ZCBondEffectType =
    | 'unitHp'
    | 'unitAttack'
    | 'spawnInterval'
    | 'moveSpeed'
    | 'income'
    | 'towerAttack';

export interface ZCBondRule {
    id: string;
    name: string;
    trait: keyof ZCCardTraits;
    /** 目标标签值；'any' = 任一相同标签计数。*/
    target: string;
    threshold: number;
    effectType: ZCBondEffectType;
    effectValue: number;
}

export function getBondRules(): readonly ZCBondRule[] {
    return ZC_RUNTIME_CONFIG.snapshot.bonds ?? [];
}

/** 由八卡阵容按 pvpBond 规则实时计算羁绊。*/
export function calculateDeckBonuses(deck: readonly ZCDeckCard[], rules = getBondRules()): ZCDeckBonuses {
    const cards = deck.filter((card): card is ZCDeckCard & { traits: ZCCardTraits } => card.traits != null);
    const count = (key: keyof ZCCardTraits, value: string) => cards.filter((card) => card.traits[key] === value).length;
    const result: ZCDeckBonuses = {
        activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1,
        moveSpeedMultiplier: 1, towerAttackMultiplier: 1,
        incomeBonus: 0, spawnIntervalMultiplier: 1,
    };
    for (const rule of rules) {
        const matched = rule.target === 'any'
            ? Math.max(0, ...Array.from(new Set(cards.map((card) => card.traits[rule.trait] ?? '')), (value) => count(rule.trait, value)))
            : count(rule.trait, rule.target);
        if (matched < rule.threshold) continue;
        result.activeBonds.push(rule.name);
        switch (rule.effectType) {
            case 'unitHp': result.unitHpMultiplier += rule.effectValue; break;
            case 'unitAttack': result.unitAttackMultiplier += rule.effectValue; break;
            case 'spawnInterval': result.spawnIntervalMultiplier += rule.effectValue; break;
            case 'moveSpeed': result.moveSpeedMultiplier += rule.effectValue; break;
            case 'income': result.incomeBonus += rule.effectValue; break;
            case 'towerAttack': result.towerAttackMultiplier += rule.effectValue; break;
        }
    }
    return result;
}

//#region PVP 单位目录
/**
 * 查全量卡目录。
 *
 * 取不到返回 `null`（不抛错）：奖励发放是玩法表现，查不到卡就不发这一项，
 * 不该让整局对局崩在领奖那一刻。配置真错了要靠 `pvp_card_check.py` 那类守卫暴露，不靠这里。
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
