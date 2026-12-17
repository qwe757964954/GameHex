import type { ZCOwner } from './ZCMapConfig';
import { zcWarmupEffectPaths } from './ZCEffectCatalog';
import { ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS } from './ZCCombatCatalog';
import type { ISessionWarmupPlan } from '../../../core/asset/SessionAssetService';
import type { ConfigService } from '../../../core/config/ConfigService';
import { PVP_CARD_TABLE, PVP_SKILL_TABLE } from '../../../core/config/TableNames';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';

export const ZC_BATTLE_SHELL_PATHS = {

    hud: 'ui/ZCGameHUD', board: 'ui/ZCGameBoard', hex: 'ui/ZCGameHex',
    unit: 'ui/ZCGameUnit', effect: 'ui/ZCGameEffect',
    wallLayer: 'ui/ZCGameWallLayer', floatText: 'ui/ZCGameFloatText',
    cardReveal: 'ui/ZCGameCardReveal', legendBanner: 'ui/ZCGameLegendBanner',
    killBanner: 'ui/ZCGameKillBanner',

    artifactBanner: 'ui/ZCGameArtifactBanner',

    decor: 'ui/ZCGameDecor', spawnSelection: 'ui/ZCSpawnSelection',
    bossPanel: 'ui/ZCBossPanel',

    barracksInfo: 'ui/ZCBarracksInfo',
} as const;

const FACTION_MODELS: Readonly<Record<string, string>> = {
    'skel/急冻瓜/急冻瓜': 'bdxg',
    'skel/吉他手/吉他手': 'blk',
    'skel/波利奥/波利奥': 'boluo',
    'skel/磁电菇/磁电菇': 'cdg',
    'skel/麻辣铁锅/麻辣铁锅': 'ctj',
    'skel/篮球天才/篮球天才': 'cxk',
    'skel/毒箭菇/毒箭菇': 'djg',
    'skel/分裂蘑菇/分裂蘑菇': 'flg',
    'skel/火龙果/火龙果': 'fxhlg',
    'skel/菇八戒/菇八戒': 'gbj',
    'skel/哈利波特/哈利波特': 'hali',
    'skel/仙桃行者/仙桃行者': 'htzs',
    'skel/火焰树妖/火焰树妖': 'huoju',
    'skel/坚果/坚果': 'jianguo',
    'skel/机甲菇/机甲菇': 'jjg',
    'skel/科学家/科学家': 'kxj',
    'skel/爆锤莲王/爆锤莲王': 'llh',
    'skel/艺术家/艺术家': 'maike',
    'skel/消灭学霸/消灭学霸': 'mb',
    'skel/吞噬大嘴花/吞噬大嘴花': 'mds',
    'skel/南瓜战神/南瓜战神': 'ngh',
    'skel/杰克藕/杰克藕': 'ojzs',
    'skel/大威天芦/大威天芦': 'phl',
    'skel/风炮菇/风炮菇': 'ptg',
    'skel/三叶小丑/三叶小丑': 'sanyecao',
    'skel/水手蘑菇/水手蘑菇': 'ssg',
    'skel/金发统领/金发统领': 'tlp',
    'skel/豌豆射手/豌豆射手': 'wdss',
    'skel/窝瓜人/窝瓜人': 'wgqs',
    'skel/饥饿战士/饥饿战士': 'wmy',
    'skel/香蕉雷神/香蕉雷神': 'xjls',
    'skel/仙人侍卫/仙人侍卫': 'xrz',
    'skel/椰蛋战士/椰蛋战士': 'yedanzhanshi',
    'skel/玉林好汉/玉林好汉': 'yumi',
    'skel/诅咒菇/诅咒菇': 'zzg',
};
const FACTION_COLORS: Readonly<Record<ZCOwner, string>> = {
    player: 'blue', enemy: 'red', enemy2: 'yellow', enemy3: 'purple',
};

export function factionSkeletonPath(prefabPath: string, owner: ZCOwner): string | null {
    const model = FACTION_MODELS[prefabPath];
    return model ? `units/faction/${FACTION_COLORS[owner]}/${model}` : null;
}

const BATTLE_EFFECTS_DIRECTORY = 'units/effects';
const BATTLE_PROJECTILES_DIRECTORY = 'units/projectiles';

export const ZC_BATTLE_FX_PATHS = {
    effectsDirectory: BATTLE_EFFECTS_DIRECTORY,
    projectilesDirectory: BATTLE_PROJECTILES_DIRECTORY,
    spawn: `${BATTLE_EFFECTS_DIRECTORY}/出生特效/出生特效`,
    death: `${BATTLE_EFFECTS_DIRECTORY}/死亡特效/死亡特效`,
    buildingDestroy: `${BATTLE_EFFECTS_DIRECTORY}/建筑死亡特效/建筑死亡特效`,
    hitDirectory: `${BATTLE_EFFECTS_DIRECTORY}/受击特效`,

    skillAnnounce: `${BATTLE_EFFECTS_DIRECTORY}/大招技能提示特效/大招技能提示特效`,

    settlementOutcome: `${BATTLE_EFFECTS_DIRECTORY}/胜利失败UI特效/胜利失败UI特效`,

    battleStartBanner: `${BATTLE_EFFECTS_DIRECTORY}/开局对战UI特效/开局对战UI特效`,

    bossWarningBanner: `${BATTLE_EFFECTS_DIRECTORY}/BOSS来袭UI特效/BOSS来袭UI特效`,

    artifactWaterFx: `${BATTLE_EFFECTS_DIRECTORY}/神器水浪全屏特效/神器水浪全屏特效`,
} as const;

export const ZC_ARTIFACT_WATER_ART_ROOT = `${BATTLE_PROJECTILES_DIRECTORY}/全屏特效_水浪`;

export const ZC_ICE_SLAM_ART_ROOT = `${BATTLE_PROJECTILES_DIRECTORY}/急冻瓜_冰山陨落`;

export const ZC_WARRIOR_QI_ART_ROOT = `${BATTLE_PROJECTILES_DIRECTORY}/战士通用剑气`;

export const ZC_BATTLE_DOWNLOAD_PREFABS = [
    ZC_BATTLE_SHELL_PATHS.hud, ZC_BATTLE_SHELL_PATHS.board, ZC_BATTLE_SHELL_PATHS.hex,
    ZC_BATTLE_SHELL_PATHS.unit, ZC_BATTLE_SHELL_PATHS.effect,
    ZC_BATTLE_SHELL_PATHS.wallLayer, ZC_BATTLE_SHELL_PATHS.floatText,
] as const;

const coreFxPaths: string[] = [
    ZC_BATTLE_FX_PATHS.spawn, ZC_BATTLE_FX_PATHS.death, ZC_BATTLE_FX_PATHS.buildingDestroy,
];
const ZC_BATTLE_COMMON_FX_PREFABS: readonly string[] = coreFxPaths.concat(
    ZC_ATTACK_TRAITS.map(trait => `${ZC_BATTLE_FX_PATHS.hitDirectory}/${ZC_ATTACK_TRAIT_NAMES[trait]}受击/${ZC_ATTACK_TRAIT_NAMES[trait]}受击`),
);

export const ZC_BATTLE_COMMON_PREFABS: readonly string[] = Array.from<string>(ZC_BATTLE_DOWNLOAD_PREFABS).concat(
    [ZC_BATTLE_SHELL_PATHS.cardReveal, ZC_BATTLE_SHELL_PATHS.legendBanner,
        ZC_BATTLE_SHELL_PATHS.killBanner, ZC_BATTLE_SHELL_PATHS.artifactBanner,
        ZC_BATTLE_SHELL_PATHS.decor],
    ZC_BATTLE_COMMON_FX_PREFABS,
);

export function buildZCBattleWarmupPaths(
    cards: readonly unknown[], skills: readonly unknown[], overrides: readonly unknown[],
): readonly string[] {
    const paths = new Set<string>(ZC_BATTLE_DOWNLOAD_PREFABS);
    const add = (value: unknown): void => {
        if (typeof value === 'string' && value.trim()) paths.add(value.trim().replace(/\\/g, '/'));
    };
    const rowOf = (value: unknown): Record<string, unknown> | null =>
        value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;

    for (const value of cards) {
        const row = rowOf(value);
        if (row && row.enabled === 1) add(row.unitPrefabPath);
    }
    for (const path of ZC_BATTLE_COMMON_PREFABS.concat([ZC_BATTLE_SHELL_PATHS.spawnSelection, ZC_BATTLE_SHELL_PATHS.bossPanel])) {
        paths.add(path);
    }
    for (const value of skills) {
        const row = rowOf(value);
        if (!row) continue;
        add(row.effectPrefabPath);

        add(row.impactEffectPrefabPath);
    }
    for (const value of overrides) {
        const row = rowOf(value);
        if (row && row.enabled === 1 && row.statId === 'model') add(row.value);
    }

    for (const path of zcWarmupEffectPaths()) paths.add(path);
    return Array.from(paths);
}

export function buildZCBattleParsePaths(cards: readonly unknown[]): readonly string[] {
    return buildZCBattleWarmupPaths(cards, [], [])
        .filter(path => !path.startsWith(`${ZC_BATTLE_FX_PATHS.projectilesDirectory}/`));
}

export function createZCBattleWarmupPlan(configs: ConfigService, pinnedPaths: readonly string[]): ISessionWarmupPlan {
    const pinned = new Set<string>(pinnedPaths);
    return {
        resolve: () => Promise.all([PVP_CARD_TABLE, PVP_SKILL_TABLE, 'pvpModifierOverride'].map(async name => {
            try { return await configs.getTable<unknown>(name); }
            catch (error) {
                if (ZCDC_LOG_WARNINGS) console.warn(`[SessionAssets] 预下载清单读取失败：${name}`, error);
                return [];
            }
        })).then(([cards, skills, overrides]) => ({
            downloads: buildZCBattleWarmupPaths(cards, skills, overrides),
            parsePaths: new Set(buildZCBattleParsePaths(cards)),
        })),
        isPinned: (path: string) => pinned.has(path),
    };
}
