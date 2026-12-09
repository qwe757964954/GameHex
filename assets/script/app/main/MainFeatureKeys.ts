/**
 * 功能键 → `open` 表 `url`（界面名）。
 *
 * 为什么要一层键：同一张表被三处界面消费 —— 底栏页签、角色页导航、战斗内 HUD，
 * 三处都不该各自记一遍字符串。表里 `url` 是策划侧的稳定键（`TabStore` / `LayerGuards` / …），
 * 这里只做「一处改名三处生效」的收口。
 *
 * 只放**已经在本工程里落地、且需要按关卡进度解锁**的功能；新增功能先在这里登记，
 * 再在 `G-功能开启.xlsx` 里补一行同 `url` 的记录。
 */
export const FEATURE_URL = {
    /** 底栏：商店（`G-功能开启` refId=1）。 */
    Shop: 'TabStore',
    /** 底栏：角色主界面（refId=2）。 */
    RoleMain: 'TabRoleMain',
    /** 底栏：主城 / 城堡（refId=4）。 */
    GuildMain: 'TabGuildMain',
    /** 底栏：联盟（refId=14）。 */
    League: 'TabLeague',
    /** 底栏：挑战（refId=5，激活第 1-7 关地块开放）。 */
    Challenge: 'TabChallenge',
    /** 底栏：大地图（新增行，rest 里叫「世界」）。 */
    World: 'TabWorld',
    /** 角色页导航：天赋 / 民兵（refId=18）。 */
    MilitiaTalent: 'TabMilitiaTalent',
    /** 角色页背包页签：宝石（refId=11）。 */
    Gem: 'TabGem',
    /** 角色页导航：守卫塔 / 防御塔（refId=399）。 */
    Guards: 'LayerGuards',
    /** 角色页导航：阵法 / 城墙（refId=404）。 */
    Wall: 'TabWalls',
    /** 角色页导航：主公技（refId=398）。 */
    LeaderSkill: 'TabHeroSkillMain',
    /** 角色页导航：金矿升级（新增行）。 */
    Mine: 'FeatureMine',
    /** 角色页导航：宝物藏品（新增行）。 */
    Treasure: 'FeatureTreasure',
    /** 神器：角色页入口 + 战斗内 HUD 按钮（新增行）。 */
    Artifact: 'FeatureArtifact',
    /** 挑战页卡片：体力领取（新增行，激活第 1-7 关地块开放）。 */
    Stamina: 'FeatureStamina',
    /** 挑战页卡片：装备副本（新增行，暂未实现 ⇒ 表里配 `close`）。 */
    DungeonEquip: 'FeatureDungeonEquip',
    /** 挑战页卡片：城墙副本（同上）。 */
    DungeonWall: 'FeatureDungeonWall',
    /** 挑战页卡片：金矿副本（同上）。 */
    DungeonGold: 'FeatureDungeonGold',
    /** 挑战页卡片：排位赛（同上）。 */
    Ranked: 'FeatureRanked',
} as const;

export type FeatureKey = keyof typeof FEATURE_URL;

/**
 * 挑战页（`ui/adventure/AdventurePage`）五张卡片 → 功能键，**顺序与 `Cards` 子节点顺序一致**。
 *
 * 页面按 `cards.indexOf(card)` 派发点击，所以这里的下标就是点击下标；改 prefab 卡片顺序必须同步改这里，
 * 否则会出现「点体力领取、弹的是排位赛的提示」。`tests/adventure-entry-lock.test.ts` 会拿 prefab 的
 * 卡片标题顺序跟这张表对一遍，改错顺序会直接红。
 */
export const ADVENTURE_CARD_FEATURE_URLS: readonly string[] = Object.freeze([
    FEATURE_URL.DungeonEquip,
    FEATURE_URL.DungeonWall,
    FEATURE_URL.DungeonGold,
    FEATURE_URL.Ranked,
    FEATURE_URL.Stamina,
]);

/**
 * 角色页左侧导航 `navId` → 功能键。
 *
 * 只有**已经接通、且按关卡进度开放**的格子进这张表；没登记 = 不受表控制
 * （皮肤 / 预览 / 主公技暂不纳入本轮功能解锁）。
 */
export const ROLE_NAV_FEATURE_URL: Readonly<Partial<Record<number, string>>> = Object.freeze({
    2: FEATURE_URL.MilitiaTalent,
    3: FEATURE_URL.Mine,
    4: FEATURE_URL.Wall,
    5: FEATURE_URL.Guards,
    6: FEATURE_URL.Treasure,
});

/** 表和行都没配提示时的兜底（不在数据层编中文，但界面不能点了没反应）。 */
export const FEATURE_LOCKED_TIP = '功能暂未解锁';
