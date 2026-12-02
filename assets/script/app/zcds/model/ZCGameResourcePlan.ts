import { zcWarmupEffectPaths } from './ZCEffectCatalog';
import { ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS } from './ZCCombatCatalog';

/** 战斗外壳路径的唯一声明；预热只取公共子集，不构筑任何对局状态。*/
export const ZC_BATTLE_SHELL_PATHS = {
    // 棋盘图层顺序由 prefab 子节点声明。
    hud: 'ui/ZCGameHUD', board: 'ui/ZCGameBoard', hex: 'ui/ZCGameHex',
    unit: 'ui/ZCGameUnit', effect: 'ui/ZCGameEffect', wall: 'ui/ZCGameWall',
    wallLayer: 'ui/ZCGameWallLayer', floatText: 'ui/ZCGameFloatText',
    cardReveal: 'ui/ZCGameCardReveal', legendBanner: 'ui/ZCGameLegendBanner',
    killBanner: 'ui/ZCGameKillBanner',
    // 装饰 Sprite 的 CUSTOM 尺寸和不裁边由 prefab 声明。
    decor: 'ui/ZCGameDecor', spawnSelection: 'ui/ZCSpawnSelection',
    spawnRegionHint: 'ui/SpawnRegionHint', bossPanel: 'ui/ZCBossPanel',
    /**
     * 兵营信息面板：随对局创建按需加载一次（不进首屏预热清单）。
     * 定义仍放在这里，保证战斗 UI 路径只有这一份来源。
    */
    barracksInfo: 'ui/ZCBarracksInfo',
} as const;

const BATTLE_EFFECTS_DIRECTORY = 'units/effects';
const BATTLE_PROJECTILES_DIRECTORY = 'units/projectiles';

export const ZC_BATTLE_FX_PATHS = {
    effectsDirectory: BATTLE_EFFECTS_DIRECTORY,
    projectilesDirectory: BATTLE_PROJECTILES_DIRECTORY,
    spawn: `${BATTLE_EFFECTS_DIRECTORY}/出生特效/出生特效`,
    death: `${BATTLE_EFFECTS_DIRECTORY}/死亡特效/死亡特效`,
    buildingDestroy: `${BATTLE_EFFECTS_DIRECTORY}/建筑死亡特效/建筑死亡特效`,
    hitDirectory: `${BATTLE_EFFECTS_DIRECTORY}/受击特效`,
    /**
     * 大招通报预制体（内含底光骨架、形象 Sprite 与技能名 Label）。
     *
     * 由 `ZCGame` 按 `Prefab` 异步加载，不进 `ZC_BATTLE_COMMON_PREFABS` 首包预热清单。
     */
    skillAnnounce: `${BATTLE_EFFECTS_DIRECTORY}/大招技能提示特效/大招技能提示特效`,
    /**
     * 胜负 UI 特效预制体（内含胜利 / 失败两段骨架与 720 宽适配缩放）。
     *
     * 由 `ZCGame` 按 `Prefab` 异步加载，不进 `ZC_BATTLE_COMMON_PREFABS` 首包预热清单。
     * 两段动画名见 `ZCSettlementOutcomeStyle`。
     */
    settlementOutcome: `${BATTLE_EFFECTS_DIRECTORY}/胜利失败UI特效/胜利失败UI特效`,
    /**
     * 对局开始「开局对战」横幅预制体（内含骨架与 720 宽适配缩放）。
     *
     * 由 `ZCGame` 按 `Prefab` 异步加载后交给 HUD，不进 `ZC_BATTLE_COMMON_PREFABS`。
     * 动画名见 `ZCBattleStartStyle`。
     */
    battleStartBanner: `${BATTLE_EFFECTS_DIRECTORY}/开局对战UI特效/开局对战UI特效`,
    /**
     * 塔防「BOSS 波来袭」预警 UI 特效（骨架 + 720 宽适配缩放，画布 496×496 ⇒ 缩放 1.4516）。
     *
     * 由 `ZCGame` 按 `Prefab` 异步加载后交给 HUD，只在守城局加载（`matchConfig.pveDefence`）。
     * 动画名与判据见 `ZCBossWarningStyle`。
     */
    bossWarningBanner: `${BATTLE_EFFECTS_DIRECTORY}/BOSS来袭UI特效/BOSS来袭UI特效`,
    /**
     * 神器「希瓦的守护」（69001）点击使用时那颗**全屏水浪**序列帧的壳。
     *
     * 壳里只有「尺寸 + 锚点 + 缩放 + 一格 Sprite」（330×578、`_lscale = 1280÷578`），
     * 35 帧由代码按 24fps 换 `spriteFrame` —— 序列帧不烘进 prefab，改帧数不用动资源。
     * 由 `ZCGame` 按 `Prefab` 异步加载后交给 HUD，不进 `ZC_BATTLE_COMMON_PREFABS`。
     */
    artifactWaterFx: `${BATTLE_EFFECTS_DIRECTORY}/神器水浪全屏特效/神器水浪全屏特效`,
} as const;

/**
 * 全屏水浪的序列帧目录（battle bundle 相对路径，35 张 `330×578`）。
 *
 * ⚠️ 不在 `ArtPaths` 的 `image/` 根下 —— 那是美术素材库；这套是美术直接放在战斗 bundle
 * 的 `units/projectiles/` 里的，别为了「整齐」挪目录（挪了 meta/uuid 全变）。
 * 加载走 `ZCGameLoader.loadSortedSpriteFrames`：**扫全目录按名排序**，目录里只许有这 35 张。
 */
export const ZC_ARTIFACT_WATER_ART_ROOT = `${BATTLE_PROJECTILES_DIRECTORY}/全屏特效_水浪`;

/**
 * 「冰山陨落」的序列帧目录（2026-11-27 第 62 批，25 张 `1665×1623`）。
 *
 * 与全屏水浪同一套「壳 + 扫目录帧」口径：prefab 只做尺寸/锚点，帧由
 * `ZCGameLoader.loadSortedSpriteFrames` 扫出来交给 `ZCIceSlamFrames`，视图按
 * `ZCIceSlamFx.zcIceSlamFrame` 换帧（含「停在 197_12 等冰域走完」那一段）。
 *
 * 🔴 目录里**只许有这 25 张** `197_*.png` —— 加载是「扫全目录按名排序」，
 * 混进一张旧备份就会多播一帧、停顿点也跟着错位。
 */
export const ZC_ICE_SLAM_ART_ROOT = `${BATTLE_PROJECTILES_DIRECTORY}/急冻瓜_冰山陨落`;

export const ZC_BATTLE_DOWNLOAD_PREFABS = [
    ZC_BATTLE_SHELL_PATHS.hud, ZC_BATTLE_SHELL_PATHS.board, ZC_BATTLE_SHELL_PATHS.hex,
    ZC_BATTLE_SHELL_PATHS.unit, ZC_BATTLE_SHELL_PATHS.effect, ZC_BATTLE_SHELL_PATHS.wall,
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
        ZC_BATTLE_SHELL_PATHS.killBanner, ZC_BATTLE_SHELL_PATHS.decor],
    ZC_BATTLE_COMMON_FX_PREFABS,
);

/** 只从表字段收集下载路径，不创建卡牌、地图或对局状态。*/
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
        // 命中附加表现（运动霸 203301「气浪」）要和 ZCGameLoader 的 effectPaths 收在同一份清单，
        // 少一处就会出现「预下载有、实战没有」或者反过来。
        add(row.impactEffectPrefabPath);
    }
    for (const value of overrides) {
        const row = rowOf(value);
        if (row && row.enabled === 1 && row.statId === 'model') add(row.value);
    }
    // 行为技能 / 追踪导弹的路径只在目录里登记，pvpSkill 表扫描收不到；
    // 预热只取目录标记 `warmup: true` 的组，不能直接用全量目录（会改变首包路径集合）。
    for (const path of zcWarmupEffectPaths()) paths.add(path);
    return Array.from(paths);
}

/** 静默解析只覆盖公共外壳和单位模型，弹道仍按本局阵容取。*/
export function buildZCBattleParsePaths(cards: readonly unknown[]): readonly string[] {
    return buildZCBattleWarmupPaths(cards, [], [])
        .filter(path => !path.startsWith(`${ZC_BATTLE_FX_PATHS.projectilesDirectory}/`));
}
