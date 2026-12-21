export const FEATURE_URL = {
    Shop: 'TabStore',
    RoleMain: 'TabRoleMain',
    GuildMain: 'TabGuildMain',
    League: 'TabLeague',
    Challenge: 'TabChallenge',
    World: 'TabWorld',
    MilitiaTalent: 'TabMilitiaTalent',
    Gem: 'TabGem',
    Guards: 'LayerGuards',
    Wall: 'TabWalls',
    LeaderSkill: 'TabHeroSkillMain',
    Mine: 'FeatureMine',
    Treasure: 'FeatureTreasure',
    Artifact: 'FeatureArtifact',
    Stamina: 'FeatureStamina',
    DungeonEquip: 'FeatureDungeonEquip',
    DungeonWall: 'FeatureDungeonWall',
    DungeonGold: 'FeatureDungeonGold',
    Ranked: 'FeatureRanked',
} as const;
export const ADVENTURE_CARD_FEATURE_URLS: readonly string[] = Object.freeze([
    FEATURE_URL.DungeonEquip,
    FEATURE_URL.DungeonWall,
    FEATURE_URL.DungeonGold,
    FEATURE_URL.Ranked,
    FEATURE_URL.Stamina,
]);

export const ROLE_NAV_FEATURE_URL: Readonly<Partial<Record<number, string>>> = Object.freeze({
    2: FEATURE_URL.MilitiaTalent,
    3: FEATURE_URL.Mine,
    4: FEATURE_URL.Wall,
    5: FEATURE_URL.Guards,
    6: FEATURE_URL.Treasure,
});

export const FEATURE_LOCKED_TIP = '功能暂未解锁';
