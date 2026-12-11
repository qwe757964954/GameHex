import { EffectAsset, JsonAsset, Prefab, sp, SpriteFrame } from 'cc';
import type { AssetLoadOptions } from '../../../core/asset/AssetService';
import { BATTLE_BUNDLE } from '../../../core/asset/BundleCatalog';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { ARTIFACT_CLAIM_BURST_ART_ROOT, decorFramePath, GAMEUI_ART_ROOT, HEX_FLIP_PULSE_ART_ROOT, HEX_GROUND_GLOW_ART_ROOT, MAP_RESOURCE_ART_ROOT, NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME, spriteFramePath } from '../../ArtPaths';
import { ZC_BATTLE_CAPTAIN_HERO_ID, type ZCBattleStart } from '../../battle/BattleStartModel';
import { CARD_ART_TABLES, parseCardArtConfig, type ICardArtConfig } from '../../card/CardArtConfig';
import { type ZCAttackTrait, type ZCUnitId, findCatalogCard, getAllUnitDefinitions, getZCCaptainSkins, setCardRarityMeta, ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS } from '../model/ZCCombatCatalog';
import { computeSpawnSelectionWeight } from '../model/ZCCombatDefaults';
import { ZC_EFFECT_PATHS, zcEffectTrailOf } from '../model/ZCEffectCatalog';
import { ZC_ARTIFACT_WATER_ART_ROOT, ZC_BATTLE_FX_PATHS, ZC_BATTLE_SHELL_PATHS, ZC_ICE_SLAM_ART_ROOT, ZC_WARRIOR_QI_ART_ROOT } from '../model/ZCGameResourcePlan';
import { getPvpRuntimeRules } from '../model/ZCGameRuntimeConfig';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import { type ZCMapLayout, getZCLocalPlayerCountOverride, isRandomMapCandidate, parseZCMap, ZCCityMode } from '../model/ZCMapConfig';
import { type ZCMatchConfig, type ZCMatchMap, captureZCMatchConfig, createZCMatchConfig } from '../model/ZCMatchConfig';
import { getZCModifierCatalogs } from '../model/ZCModifierRuntime';
import { getZCNeutralResourceCatalog, ZCNeutralResourceVisual } from '../model/ZCNeutralResourceGroup';
import { buildZCVisualResourcePlan } from '../model/ZCVisualResourcePlan';
import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { battleUnitHasCaptain, buildZCClientCombatConfig } from './ZCClientCombatConfig';
import type { IZCDeferredBattleArt, IZCGamePreparedResources } from './ZCGamePreparedResources';
import { ZCGuideLoader } from './ZCGuideLoader';
import { ensureZCRuntimeCompiled } from './ZCRuntimePrecompiler';

import { ICON_TABLE } from '../../../core/config/TableNames';
const BATTLE_ENTRY_PRIORITY = 100;
const BATTLE_DEFERRED_PRIORITY = 10;
const DEFERRED_ART_YIELD_MS = 16;
const COMMON_EFFECT_DIRECTORY = ZC_BATTLE_FX_PATHS.effectsDirectory;

/** 建筑外观帧目录（buildIcon 指向的图片都在此目录）。*/
const BUILDING_DIRECTORY = 'image/buildings';

/** 兵种整体外轮廓的放大副本 shader：同一份 prefab 放大 8%、只画不透明像素，排在角色后面。*/
const UNIT_OUTLINE_COPY_EFFECT_URL = 'shaders/unit-outline-copy';
/** 神器图标目录：图名来自 `pvpArtifact[].icon`，与 `pvpCard.icon` / `unitPrefabPath` 同一拼接方式。*/
const ARTIFACT_DIRECTORY = 'image/artifact';

type IZCShellPrefabs = Pick<IZCGamePreparedResources,
    'hudPrefab' | 'boardPrefab' | 'hexPrefab' | 'unitPrefab' | 'effectPrefab' |
    'wallLayerPrefab' | 'floatTextPrefab' | 'cardRevealPrefab' | 'legendBannerPrefab' | 'killBannerPrefab' |
    'artifactBannerPrefab' |
    'decorPrefab' | 'spawnSelectionPrefab' | 'spawnRegionHintPrefab' | 'bossPanelPrefab'>;

/** 对局应用层加载器：完成配置注入、地图选择和显示资源准备，不持有场景节点；取消由 ResourceScope 处理。*/
export class ZCGameLoader {
    private selectedMap: ZCMatchMap | null = null;

    constructor(
        private readonly resources: Pick<IControllerResources, 'assets' | 'configs'>,
        private readonly mapDirectory: string,
        private readonly random: () => number = Math.random,
        private readonly playerCountOverride?: 2 | 3 | 4,
    ) {}

    /** 仅用于 battle 独占资源；共享目录与配表路径交给 AssetService 按归属路由。*/
    private readonly battleOptions = (scope?: ResourceScope, priority = BATTLE_ENTRY_PRIORITY): AssetLoadOptions => ({ scope, bundle: BATTLE_BUNDLE, priority });

    async prepare(scope?: ResourceScope, battle?: ZCBattleStart | null, waveCardIds: readonly number[] = []): Promise<IZCGamePreparedResources> {
        const startedAt = Date.now();
        // 文件读取不依赖战斗表，地图筛选与解析仍在本局配置应用后执行。
        const mapFiles = this.resources.assets.loadDir(this.mapDirectory, JsonAsset, { scope, priority: BATTLE_ENTRY_PRIORITY });
        // 配置较慢或先失败时，提前失败的地图请求也必须立即有人处理拒绝。
        void mapFiles.catch(() => {});
        await this.loadPvpRuntimeConfig(scope);
        const configReadyAt = Date.now();
        if (ZCDC_LOG_DIAGNOSTICS) console.info(`[BattleLoading] 战斗配置准备 ${configReadyAt - startedAt}ms`);
        const count = battle?.units.length;
        const battlePlayerCount = count === 2 || count === 3 || count === 4 ? count : undefined;
        const mapReady = await this.loadRandomMap(scope, battlePlayerCount, mapFiles, battle?.mapInfo);
        if (!mapReady) throw new Error(`地图目录中没有可用配置：${this.mapDirectory}`);
        const mapReadyAt = Date.now();
        if (ZCDC_LOG_DIAGNOSTICS) console.info(`[BattleLoading] 地图准备 ${mapReadyAt - configReadyAt}ms`);
        const baseMatchConfig = captureZCMatchConfig(createZCMatchConfig(this.selectedMap), { allowUnresolvedSelect: true });
        const { heroIds, modifiers, includeCaptain, captainSkinIds, skinEffectPaths } = this.buildVisualInputs(battle, waveCardIds, baseMatchConfig);
        // 后补机制只依赖 scope，PVE 本地局同样首帧快进，特效、序列帧与装饰在首帧后补齐。
        const progressive = !!scope;
        // 在任何后补 await 之前捕获地图声明，避免下一局重配污染本局。
        const decorNames = Array.from(new Set((this.selectedMap?.art?.freeDecor ?? [])
            .flatMap(item => typeof item?.art === 'string' && item.art.trim() ? [item.art.trim()] : [])));
        const selectSpawn = baseMatchConfig.map.cityMode === ZCCityMode.Select;
        const [shellPrefabs, effects, visualPrefabs, captainSkinArt, terrain, icons, sceneEffects, cardArtConfig, projectileTrailFrames] = await Promise.all([
            this.traceArt('公共外壳', this.loadShellPrefabs(scope, selectSpawn, !battle || waveCardIds.length > 0)),
            this.traceArt('公共特效', this.loadInitialEffects(scope, progressive)),
            this.loadVisualPrefabs(scope, heroIds, modifiers, progressive, includeCaptain, skinEffectPaths),
            this.traceArt('主角皮肤', this.loadCaptainSkinArt(scope, captainSkinIds)),
            this.traceArt('地形美术', this.loadTerrainArt(scope)),
            this.traceArt('地图图标', this.loadMapIcons(scope, selectSpawn)),
            this.traceArt('场景表现', this.loadInitialSceneEffects(scope, progressive)),
            this.loadCardArtConfig(scope),
            this.loadProjectileTrailFrames(scope),
        ]);
        this.checkActive(scope);
        if (ZCDC_LOG_DIAGNOSTICS) console.info(`[BattleLoading] ${progressive ? '首帧美术准备' : '战斗美术准备'} ${Date.now() - mapReadyAt}ms`);
        return {
            cardArtConfig,
            baseMatchConfig,
            hudPrefab: shellPrefabs.hudPrefab,
            boardPrefab: shellPrefabs.boardPrefab,
            hexPrefab: shellPrefabs.hexPrefab,
            unitPrefab: shellPrefabs.unitPrefab,
            effectPrefab: shellPrefabs.effectPrefab,
            wallLayerPrefab: shellPrefabs.wallLayerPrefab,
            floatTextPrefab: shellPrefabs.floatTextPrefab,
            cardRevealPrefab: shellPrefabs.cardRevealPrefab,
            legendBannerPrefab: shellPrefabs.legendBannerPrefab,
            killBannerPrefab: shellPrefabs.killBannerPrefab,
            artifactBannerPrefab: shellPrefabs.artifactBannerPrefab,
            decorPrefab: shellPrefabs.decorPrefab,
            spawnSelectionPrefab: shellPrefabs.spawnSelectionPrefab,
            spawnRegionHintPrefab: shellPrefabs.spawnRegionHintPrefab,
            bossPanelPrefab: shellPrefabs.bossPanelPrefab,
            spawnFxPrefab: effects.spawnFxPrefab,
            deathFxPrefab: effects.deathFxPrefab,
            buildingDestroyFxPrefab: effects.buildingDestroyFxPrefab,
            hitFxPrefabs: effects.hitFxPrefabs,
            buildingFrames: terrain.buildingFrames,
            unitOutlineCopyEffect: terrain.unitOutlineCopyEffect,
            artifactIconFrame: icons.artifactIconFrame,
            hqFrame: this.resolveHqFrame(terrain.buildingFrames),
            unknownResourceFrame: icons.unknownResourceFrame,
            goldCoinFrame: icons.goldCoinFrame,
            neutralResourceFrames: icons.neutralResourceFrames,
            hexGroundGlowFrames: sceneEffects.hexGroundGlowFrames,
            hexPulseFrames: sceneEffects.hexPulseFrames,
            artifactClaimBurstFrames: sceneEffects.artifactClaimBurstFrames,
            artifactWaterFrames: sceneEffects.artifactWaterFrames,
            decorFrames: sceneEffects.decorFrames,
            unitVisualPrefabs: visualPrefabs.units,
            captainSkinSkeletons: captainSkinArt.skeletons,
            captainRespawnHeadFrames: captainSkinArt.respawnHeadFrames,
            effectVisualPrefabs: visualPrefabs.effects,
            projectileTrailFrames,
            loadGuide: this.createGuideTask(scope),
            loadDeferredArt: progressive ? this.createDeferredArt(scope, visualPrefabs.effectPaths, decorNames) : undefined,
        };
    }

    private async loadProjectileTrailFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const spriteFrames = await this.resources.assets.loadDir('image/projectile-trails', SpriteFrame, this.battleOptions(scope));
        this.checkActive(scope);
        const framesByName = new Map(spriteFrames.map(frame => [frame.name, frame]));
        const frames = new Map<string, SpriteFrame>();
        for (const [name, path] of Object.entries(ZC_EFFECT_PATHS)) {
            if (!zcEffectTrailOf(path)) continue;
            const frame = framesByName.get(name);
            if (!frame) throw new Error(`战斗拖尾图集缺少帧：${name}`);
            frames.set(path, frame);
        }
        return frames;
    }

    private buildVisualInputs(battle: ZCBattleStart | null | undefined, waveCardIds: readonly number[], baseMatchConfig: ZCMatchConfig) {
        // 波次、中立奖励与兵团可从完整目录产兵，不受后端参战卡池限制。
        const neutralUnitCardIds = Array.from(getZCNeutralResourceCatalog().items.values())
            .flatMap((item) => item.feature?.resId ? [item.feature.resId]
                : item.cardId && item.unitCount > 0 ? [item.cardId] : []);
        const additionalCardIds = battle ? waveCardIds.map(String).concat(neutralUnitCardIds) : [];
        const additionalUnitIds = additionalCardIds.flatMap((cardId) => {
            const unitId = findCatalogCard(cardId)?.unitId;
            return unitId === undefined ? [] : [Number(unitId)];
        });
        const heroIds = battle ? battle.units
            .flatMap((unit) => unit.heroes?.map((hero) => hero.heroId) ?? unit.heroIds)
            .concat(additionalUnitIds) : undefined;
        const modifiers = battle ? buildZCClientCombatConfig(baseMatchConfig, battle, undefined, { allowUnresolvedSelect: true }).config.modifiers : undefined;
        const rawCaptainId = baseMatchConfig.units?.find((unit) => unit.captain)?.unitId;
        const parsedCaptainId = rawCaptainId !== undefined ? Number(rawCaptainId) : ZC_BATTLE_CAPTAIN_HERO_ID;
        const captainHeroId = Number.isInteger(parsedCaptainId) ? parsedCaptainId : ZC_BATTLE_CAPTAIN_HERO_ID;
        const includeCaptain = !battle || battle.units.some((unit) => battleUnitHasCaptain(unit, captainHeroId));
        const skinIdSet = new Set<number>();
        if (battle) {
            for (const unit of battle.units) {
                if (!battleUnitHasCaptain(unit, captainHeroId)) continue;
                if (typeof unit.skinId === 'number' && Number.isSafeInteger(unit.skinId) && unit.skinId > 0) {
                    skinIdSet.add(unit.skinId);
                }
            }
        }
        const captainSkinIds = Array.from(skinIdSet);
        const captainSkins = captainSkinIds.length ? getZCCaptainSkins() : undefined;
        const skinEffectPaths: string[] = [];
        for (const skinId of captainSkinIds) {
            const profile = captainSkins?.[String(skinId)]?.attackProfile;
            if (profile?.effectPrefabPath) skinEffectPaths.push(profile.effectPrefabPath);
            if (profile?.impactEffectPrefabPath) skinEffectPaths.push(profile.impactEffectPrefabPath);
        }

        return { heroIds, modifiers, includeCaptain, captainSkinIds, skinEffectPaths };
    }

    private async loadCaptainSkinArt(scope: ResourceScope | undefined, skinIds: readonly number[]): Promise<{
        skeletons: ReadonlyMap<number, sp.SkeletonData>;
        respawnHeadFrames: ReadonlyMap<number, SpriteFrame>;
    }> {
        const skeletons = new Map<number, sp.SkeletonData>();
        const respawnHeadFrames = new Map<number, SpriteFrame>();
        if (!skinIds.length) return { skeletons, respawnHeadFrames };
        const catalog = getZCCaptainSkins();
        const tasks: Array<Promise<void>> = [];
        for (const skinId of skinIds) {
            const skin = catalog[String(skinId)];
            if (!skin) continue;
            tasks.push(this.resources.assets.load(skin.modelPath, sp.SkeletonData, { scope, priority: BATTLE_ENTRY_PRIORITY })
                .then((asset) => {
                    skeletons.set(skinId, asset);
                })
                .catch((error) => {
                    if (!scope?.disposed) console.warn(`[ZCGameLoader] 主角皮肤骨架加载失败，回退默认外观：skinId=${skinId}`, skin.modelPath, error);
                }));
            if (skin.respawnHeadIcon) {
                const headPath = spriteFramePath(GAMEUI_ART_ROOT, skin.respawnHeadIcon);
                tasks.push(this.resources.assets.load(headPath, SpriteFrame, this.battleOptions(scope))
                    .then((frame) => {
                        respawnHeadFrames.set(skinId, frame);
                    })
                    .catch((error) => {
                        if (!scope?.disposed) console.warn(`[ZCGameLoader] 主角皮肤复活头像加载失败，回退 tx_01：skinId=${skinId}`, headPath, error);
                    }));
            }
        }
        await Promise.all(tasks);
        this.checkActive(scope);
        return { skeletons, respawnHeadFrames };
    }

    private async loadInitialEffects(scope: ResourceScope | undefined, progressive: boolean) {
        if (progressive) return {
            spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
            hitFxPrefabs: new Map<ZCAttackTrait, Prefab>(),
        };
        return this.loadCommonEffects(scope);
    }

    private async loadTerrainArt(scope?: ResourceScope) {
        const [buildingFrames, unitOutlineCopyEffect] = await Promise.all([
            this.loadBuildingFrames(scope),
            this.loadUnitOutlineCopyEffect(scope),
        ]);
        return { buildingFrames, unitOutlineCopyEffect };
    }

    private async loadMapIcons(scope: ResourceScope | undefined, selectSpawn: boolean) {
        const [artifactIconFrame, unknownResourceFrame, goldCoinFrame, neutralResourceFrames] = await Promise.all([
            this.loadArtifactIconFrame(scope),
            selectSpawn ? this.loadUnknownResourceFrame(scope) : null,
            this.loadGoldCoinFrame(scope),
            this.loadNeutralResourceFrames(scope),
        ]);
        return { artifactIconFrame, unknownResourceFrame, goldCoinFrame, neutralResourceFrames };
    }

    private async loadInitialSceneEffects(scope: ResourceScope | undefined, progressive: boolean) {
        if (progressive) return {
            hexGroundGlowFrames: [] as SpriteFrame[], hexPulseFrames: [] as SpriteFrame[],
            artifactClaimBurstFrames: [] as SpriteFrame[], artifactWaterFrames: [] as SpriteFrame[],
            decorFrames: new Map<string, SpriteFrame>(),
        };
        const [hexGroundGlowFrames, hexPulseFrames, artifactClaimBurstFrames, artifactWaterFrames, decorFrames] = await Promise.all([
            this.loadHexGroundGlowFrames(scope),
            this.loadHexPulseFrames(scope),
            this.loadArtifactClaimBurstFrames(scope),
            this.loadArtifactWaterFrames(scope),
            this.loadDecorFrames(scope),
        ]);
        return { hexGroundGlowFrames, hexPulseFrames, artifactClaimBurstFrames, artifactWaterFrames, decorFrames };
    }

    private async loadCardArtConfig(scope?: ResourceScope): Promise<ICardArtConfig> {
        const [rarity, cardClass, camp, icons] = await Promise.all([
            this.resources.configs.getTable(CARD_ART_TABLES.rarity),
            this.resources.configs.getTable(CARD_ART_TABLES.cardClass),
            this.resources.configs.getTable(CARD_ART_TABLES.camp),
            this.resources.configs.getTable(ICON_TABLE),
        ]);
        this.checkActive(scope);
        const art = parseCardArtConfig({ rarity: rarity ?? [], cardClass: cardClass ?? [], camp: camp ?? [] }, icons);
        setCardRarityMeta(art.lineup.rarities);
        return art;
    }

    private createGuideTask(scope?: ResourceScope): IZCGamePreparedResources['loadGuide'] {
        let guideTask: Promise<IZCGuidePreparedContent> | null = null;
        return () => {
            if (guideTask) return guideTask;
            const task = new ZCGuideLoader(this.resources).prepare(scope);
            guideTask = task;
            void task.catch(() => { if (guideTask === task) guideTask = null; });
            return task;
        };
    }

    private async loadShellPrefabs(scope: ResourceScope | undefined, selectSpawn: boolean, hasBossPanel: boolean): Promise<IZCShellPrefabs> {
        const paths = {
            hudPrefab: ZC_BATTLE_SHELL_PATHS.hud, boardPrefab: ZC_BATTLE_SHELL_PATHS.board, hexPrefab: ZC_BATTLE_SHELL_PATHS.hex, unitPrefab: ZC_BATTLE_SHELL_PATHS.unit,
            effectPrefab: ZC_BATTLE_SHELL_PATHS.effect, wallLayerPrefab: ZC_BATTLE_SHELL_PATHS.wallLayer,
            floatTextPrefab: ZC_BATTLE_SHELL_PATHS.floatText, cardRevealPrefab: ZC_BATTLE_SHELL_PATHS.cardReveal,
            legendBannerPrefab: ZC_BATTLE_SHELL_PATHS.legendBanner, decorPrefab: ZC_BATTLE_SHELL_PATHS.decor,
            killBannerPrefab: ZC_BATTLE_SHELL_PATHS.killBanner,
            artifactBannerPrefab: ZC_BATTLE_SHELL_PATHS.artifactBanner,
            spawnSelectionPrefab: selectSpawn ? ZC_BATTLE_SHELL_PATHS.spawnSelection : null,
            spawnRegionHintPrefab: selectSpawn ? ZC_BATTLE_SHELL_PATHS.spawnRegionHint : null,
            bossPanelPrefab: hasBossPanel ? ZC_BATTLE_SHELL_PATHS.bossPanel : null,
        };
        const entries = Object.entries(paths).filter(([, path]) => path !== null);
        const requests = entries.map(([, path]) => ({ path, type: Prefab,
            options: { bundle: BATTLE_BUNDLE, priority: BATTLE_ENTRY_PRIORITY } }));
        const assets = this.resources.assets;
        // 正式入口复用资源管理器批次；可选槽位只在模式需要时加载。
        const values = scope && assets.loadBatch
            ? await assets.loadBatch(requests, { scope }).result
            : await Promise.all(requests.map(request => assets.load(request.path, request.type, { bundle: request.options.bundle, priority: request.options.priority, scope })));
        if (values === false) throw new Error('战斗资源批量加载已取消');
        // 批次按请求顺序返回；在此恢复名称，调用方不依赖数组位置。
        return Object.assign(
            { spawnSelectionPrefab: null, spawnRegionHintPrefab: null, bossPanelPrefab: null },
            Object.fromEntries(entries.map(([key], index) => [key, values[index]])),
        ) as IZCShellPrefabs;
    }

    private createDeferredArt(scope: ResourceScope | undefined, effectPaths: readonly string[], decorNames: readonly string[]): NonNullable<IZCGamePreparedResources['loadDeferredArt']> {
        let task: Promise<void> | null = null;
        return onUpdate => {
            if (task) return task;
            task = (async () => {
                const startedAt = Date.now();
                let art: IZCDeferredBattleArt = {
                    effectVisualPrefabs: new Map(), hitFxPrefabs: new Map(), decorFrames: new Map(),
                    spawnFxPrefab: null, deathFxPrefab: null, buildingDestroyFxPrefab: null,
                };
                const jobs: Array<() => Promise<Partial<IZCDeferredBattleArt>>> = [
                    // 点击地块马上要用到的 5 帧脉冲先补齐，其余辅助序列帧排在战斗特效后。
                    async () => ({ hexPulseFrames: await this.loadSortedSpriteFrames(HEX_FLIP_PULSE_ART_ROOT, scope, BATTLE_DEFERRED_PRIORITY) }),
                    () => this.loadCommonEffects(scope, BATTLE_DEFERRED_PRIORITY),
                ];
                for (const path of effectPaths) {
                    jobs.push(async () => {
                        const prefab = await this.resources.assets.load(path, Prefab, { scope, priority: BATTLE_DEFERRED_PRIORITY });
                        const effectVisualPrefabs = new Map(art.effectVisualPrefabs);
                        effectVisualPrefabs.set(path, prefab);
                        return { effectVisualPrefabs };
                    });
                }
                jobs.push(
                    async () => ({ hexGroundGlowFrames: await this.loadSortedSpriteFrames(HEX_GROUND_GLOW_ART_ROOT, scope, BATTLE_DEFERRED_PRIORITY) }),
                    async () => ({ artifactClaimBurstFrames: await this.loadSortedSpriteFrames(ARTIFACT_CLAIM_BURST_ART_ROOT, scope, BATTLE_DEFERRED_PRIORITY) }),
                    // 全屏水浪（神器 69001）：35 张、体积最大，排在辅助序列帧之后；没到货时视图静默跳过。
                    async () => ({ artifactWaterFrames: await this.loadArtifactWaterFrames(scope, BATTLE_DEFERRED_PRIORITY) }),
                );
                jobs.push(
                    async () => ({ iceSlamFrames: await this.loadIceSlamFrames(scope, BATTLE_DEFERRED_PRIORITY) }),
                    // 剑气三段序列帧：冲锋三卡共用，没到货时视图静默不画（不会退回占位帧）。
                    async () => ({ warriorQiFrames: await this.loadWarriorQiFrames(scope, BATTLE_DEFERRED_PRIORITY) }),
                );
                for (const name of decorNames) {
                    jobs.push(async () => {
                        const frame = await this.resources.assets.load(decorFramePath(name), SpriteFrame, { scope, cache: false, priority: BATTLE_DEFERRED_PRIORITY });
                        const decorFrames = new Map(art.decorFrames);
                        decorFrames.set(name, frame);
                        return { decorFrames };
                    });
                }
                for (const job of jobs) {
                    // 每批之间给交互、退出与渲染留出机会。
                    await new Promise<void>(resolve => setTimeout(resolve, DEFERRED_ART_YIELD_MS));
                    this.checkActive(scope);
                    const patch = await job();
                    this.checkActive(scope);
                    art = Object.assign({}, art, patch);
                    onUpdate(art);
                }
                if (ZCDC_LOG_DIAGNOSTICS) console.info(`[BattleLoading] 完整特效准备 ${Date.now() - startedAt}ms（首帧后）`);
            })();
            return task;
        };
    }

    private async traceArt<T>(label: string, task: Promise<T>): Promise<T> {
        const startedAt = Date.now();
        try { return await task; }
        finally { if (ZCDC_LOG_DIAGNOSTICS) console.info(`[BattleLoading] ${label}等待 ${Math.max(0, Date.now() - startedAt)}ms`); }
    }

    /** 加载候选地图并跳过损坏项；全部无效时返回 false。*/
    async loadRandomMap(scope?: ResourceScope, battlePlayerCount?: 2 | 3 | 4, mapFiles?: Promise<JsonAsset[]>, mapInfo?: Readonly<CmdPvpMapInfo>): Promise<boolean> {
        this.selectedMap = null;
        let maps: JsonAsset[];
        try {
            maps = await (mapFiles ?? this.resources.assets.loadDir(this.mapDirectory, JsonAsset, { scope, priority: BATTLE_ENTRY_PRIORITY }));
        } catch (error) {
            if (ZCDC_LOG_WARNINGS) console.error(`[ZCGameLoader] 地图目录加载失败：${this.mapDirectory}`, error);
            return false;
        }
        this.checkActive(scope);
        if (mapInfo) {
            const matches = maps.filter(asset => {
                const layout = asset.json as ZCMapLayout | null;
                return layout?.id === mapInfo.id && (layout.version ?? 1) === mapInfo.version;
            });
            if (matches.length !== 1) throw new Error(`后端地图不存在或不唯一：${mapInfo.id} v${mapInfo.version}`);
            const layout = matches[0].json as ZCMapLayout;
            if (!isRandomMapCandidate(layout, battlePlayerCount)) throw new Error(`后端地图人数或模式不匹配：${mapInfo.id}`);
            this.selectedMap = parseZCMap(layout);
            return true;
        }
        if (!maps.length) {
            if (ZCDC_LOG_WARNINGS) console.error(`[ZCGameLoader] 地图目录为空：${this.mapDirectory}`);
            return false;
        }

        // 2 / 3 / 4 人固定主城与自选主城图都进随机池；人数判据只在 `isRandomMapCandidate` 一处。
        const requestedPlayerCount = battlePlayerCount ?? this.playerCountOverride ?? getZCLocalPlayerCountOverride();
        const candidates = maps.filter((asset) => isRandomMapCandidate(
            asset.json as ZCMapLayout | null,
            requestedPlayerCount,
        ));
        if (!candidates.length) {
            if (ZCDC_LOG_WARNINGS) console.error(`[ZCGameLoader] 地图目录里没有可随机的固定主城图：${this.mapDirectory}`);
            return false;
        }
        const selectCount = candidates.filter((asset) => (asset.json as ZCMapLayout | null)?.cityMode === ZCCityMode.Select).length;
        const selectWeight = computeSpawnSelectionWeight(candidates.length - selectCount, selectCount);
        while (candidates.length) {
            // 加权抽样：select 图按动态倍数放大权重，fixed 图权重 1。
            const weights = candidates.map((asset) =>
                (asset.json as ZCMapLayout | null)?.cityMode === ZCCityMode.Select
                    ? selectWeight
                    : 1);
            const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
            let cursor = this.random() * totalWeight;
            let index = 0;
            for (; index < candidates.length - 1; index += 1) {
                cursor -= weights[index];
                if (cursor < 0) break;
            }
            const [asset] = candidates.splice(index, 1);
            const layout = asset.json as ZCMapLayout;
            try {
                this.selectedMap = parseZCMap(layout);
                return true;
            } catch (cause) {
                if (ZCDC_LOG_WARNINGS) console.warn(`[ZCGameLoader] 跳过无效地图：${asset.name}`, cause);
            }
        }
        if (ZCDC_LOG_WARNINGS) console.error(`[ZCGameLoader] 地图目录中没有可用配置：${this.mapDirectory}`);
        return false;
    }

    private async loadVisualPrefabs(
        scope?: ResourceScope,
        heroIds?: readonly number[],
        modifiers?: ZCMatchConfig['modifiers'],
        deferEffects = false,
        includeCaptain = true,
        extraEffectPaths: readonly string[] = [],
    ): Promise<{
        units: ReadonlyMap<ZCUnitId, Prefab>;
        effects: ReadonlyMap<string, Prefab>;
        effectPaths: readonly string[];
    }> {
        const plan = buildZCVisualResourcePlan(
            getAllUnitDefinitions(),
            getZCModifierCatalogs().adapters,
            heroIds,
            modifiers,
            { includeCaptain, extraEffectPaths },
        );
        const units = new Map<ZCUnitId, Prefab>();
        const effects = new Map<string, Prefab>();
        const load = async (path: string, assign: (prefab: Prefab) => void): Promise<void> => {
            const prefab = await this.resources.assets.load(path, Prefab, { scope, priority: BATTLE_ENTRY_PRIORITY });
            assign(prefab);
        };
        const unitTasks = plan.units.map(definition => load(definition.prefabPath, prefab => units.set(definition.unitId, prefab)));
        const initialEffects = deferEffects
            ? plan.units.some(unit => unit.captain) ? [ZC_EFFECT_PATHS.fissionSpawn] : []
            : plan.effectPaths;
        const effectTasks = initialEffects.map(path => load(path, prefab => effects.set(path, prefab)));
        await Promise.all([
            this.traceArt(`单位模型(${unitTasks.length})`, Promise.all(unitTasks)),
            this.traceArt(`弹道特效(${effectTasks.length})`, Promise.all(effectTasks)),
        ]);
        return { units, effects, effectPaths: deferEffects ? plan.effectPaths.filter(path => !effects.has(path)) : [] };
    }

    /** 中立资源图标由本局 scope 持有。*/
    private async loadNeutralResourceFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const frames = await this.resources.assets.loadDir(MAP_RESOURCE_ART_ROOT, SpriteFrame, this.battleOptions(scope));
        return new Map(frames.map(frame => [frame.name === 'tower_empty' ? ZCNeutralResourceVisual.Tower : frame.name, frame]));
    }

    /** 按图片名索引建筑外观和城墙散图。*/
    private async loadBuildingFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const frames = await this.resources.assets.loadDir(BUILDING_DIRECTORY, SpriteFrame, { scope, priority: BATTLE_ENTRY_PRIORITY });
        return new Map(frames.filter(frame => !!frame?.name).map(frame => [frame.name, frame]));
    }

    /**
     * 主城外观帧：`pvpCard` 主城行的 `buildIcon` 从已收好的 `buildingFrames` 里取。
     *
     * `image/buildings` 本来就整目录加载，不再单张拉。配置了却取不到时必须出声，
     * 且不能挂在 `ZCDC_LOG_WARNINGS` 后面：正式包默认关掉，现场就没有证据可查。
     */
    private resolveHqFrame(frames: ReadonlyMap<string, SpriteFrame>): SpriteFrame | null {
        const iconName = getPvpRuntimeRules().hqBuildIcon;
        if (!iconName) return null;
        const frame = frames.get(iconName) ?? null;
        if (!frame) {
            console.warn(`[ZCGameLoader] pvpCard 主城行的 buildIcon「${iconName}」在 ${BUILDING_DIRECTORY} 里没有同名图片，主城回退 hq-base`);
        }
        return frame;
    }

    /** 自选主城阶段用问号遮蔽中立资源。*/
    private async loadUnknownResourceFrame(scope?: ResourceScope): Promise<SpriteFrame> {
        const path = spriteFramePath(GAMEUI_ART_ROOT, NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME);
        return this.resources.assets.load(path, SpriteFrame, this.battleOptions(scope));
    }

    /** 加载本局神器图标，未配置神器时返回 null。*/
    private async loadArtifactIconFrame(scope?: ResourceScope): Promise<SpriteFrame | null> {
        // 图名真源是 `pvpArtifact` 第一行的 `icon` 列（已拍进 rules.artifactIcon）。
        const iconName = getPvpRuntimeRules().artifactIcon;
        if (!iconName) {
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCGameLoader] pvpArtifact[].icon 为空，神器充能格将退回文字兜底');
            return null;
        }
        // 必须用 `spriteFramePath` 补 `/spriteFrame` 后缀：Cocos 把 png 导成 SpriteFrame 子资源，
        // 裸路径在 bundle 里查不到，报 `Bundle resources doesn't contain ...`，容易误判成美术没交图。
        const path = spriteFramePath(ARTIFACT_DIRECTORY, iconName);
        return this.resources.assets.load(path, SpriteFrame, { scope, priority: BATTLE_ENTRY_PRIORITY });
    }

    /** 金币飞行使用单枚 coin_icon，与格子资源金币图标一致。*/
    private async loadGoldCoinFrame(scope?: ResourceScope): Promise<SpriteFrame> {
        const path = spriteFramePath(MAP_RESOURCE_ART_ROOT, 'coin_icon');
        return this.resources.assets.load(path, SpriteFrame, this.battleOptions(scope));
    }

    /** 只取 Prefab 类型，动画与裸帧由 prefab 依赖加载；中毒不登记为职业受击。*/
    private async loadCommonEffects(scope?: ResourceScope, priority = BATTLE_ENTRY_PRIORITY) {
        const prefabs = await this.resources.assets.loadDir(COMMON_EFFECT_DIRECTORY, Prefab, this.battleOptions(scope, priority));
        const byName = new Map(prefabs.map(prefab => [prefab.name, prefab]));
        const getPrefab = (path: string): Prefab => {
            const prefab = byName.get(path.substring(path.lastIndexOf('/') + 1));
            if (!prefab) throw new Error(`公共特效目录缺少 prefab：${path}`);
            return prefab;
        };
        return {
            spawnFxPrefab: getPrefab(ZC_BATTLE_FX_PATHS.spawn),
            deathFxPrefab: getPrefab(ZC_BATTLE_FX_PATHS.death),
            buildingDestroyFxPrefab: getPrefab(ZC_BATTLE_FX_PATHS.buildingDestroy),
            hitFxPrefabs: new Map(ZC_ATTACK_TRAITS.map(trait => [trait,
                getPrefab(`${ZC_BATTLE_FX_PATHS.hitDirectory}/${ZC_ATTACK_TRAIT_NAMES[trait]}受击/${ZC_ATTACK_TRAIT_NAMES[trait]}受击`)])),
        };
    }

    /** 兵种整体外轮廓（放大副本）。*/
    private async loadUnitOutlineCopyEffect(scope?: ResourceScope): Promise<EffectAsset> {
        return this.resources.assets.load(UNIT_OUTLINE_COPY_EFFECT_URL, EffectAsset, { scope, priority: BATTLE_ENTRY_PRIORITY });
    }

    /** 序列帧按文件名排序。*/
    private async loadSortedSpriteFrames(
        directory: string,
        scope?: ResourceScope,
        priority = BATTLE_ENTRY_PRIORITY,
    ): Promise<SpriteFrame[]> {
        const frames = await this.resources.assets.loadDir(directory, SpriteFrame, this.battleOptions(scope, priority));
        return frames.filter(frame => !!frame?.name).sort((a, b) => a.name.localeCompare(b.name));
    }

    /** 加载地块抬起后的底部发光序列帧。*/
    private loadHexGroundGlowFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(HEX_GROUND_GLOW_ART_ROOT, scope);
    }

    /** 加载翻格脉冲呼吸序列帧。*/
    private loadHexPulseFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(HEX_FLIP_PULSE_ART_ROOT, scope);
    }

    /** 加载「神器充能」领取时的格心爆炸序列帧。*/
    private loadArtifactClaimBurstFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ARTIFACT_CLAIM_BURST_ART_ROOT, scope);
    }

    /** 加载神器 69001 的全屏水浪序列帧（35 张）；目录整目录扫描，只许放这一套，多一张就多播一帧。*/
    private loadArtifactWaterFrames(scope?: ResourceScope, priority = BATTLE_ENTRY_PRIORITY): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_ARTIFACT_WATER_ART_ROOT, scope, priority);
    }

    /** 加载「冰山陨落」的 25 帧序列帧；整目录扫描，只许有这 25 张 `197_*.png`，多一张 / 少一张都会让停顿点错位。*/
    private loadIceSlamFrames(scope?: ResourceScope, priority = BATTLE_ENTRY_PRIORITY): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_ICE_SLAM_ART_ROOT, scope, priority);
    }

    /** 加载「战士通用剑气」的 12 帧（1_23 … 1_34）；整目录扫描，多一张 / 少一张都会让命中段提前收。*/
    private loadWarriorQiFrames(scope?: ResourceScope, priority = BATTLE_ENTRY_PRIORITY): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_WARRIOR_QI_ART_ROOT, scope, priority);
    }

    /** 仅加载本局地图声明的装饰，资源生命周期交给当前流程。*/
    private async loadDecorFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const names = new Set<string>();
        for (const item of this.selectedMap?.art?.freeDecor ?? []) {
            if (typeof item?.art === 'string' && item.art.trim()) names.add(item.art.trim());
        }
        const frames = new Map<string, SpriteFrame>();
        await Promise.all(Array.from(names).map(async (name) => {
            // 随机地图的小装饰只随本局持有，不占用会话复用缓存。
            const frame = await this.resources.assets.load(decorFramePath(name), SpriteFrame, { scope, cache: false });
            frames.set(name, frame);
        }));
        return frames;
    }

    /** 资源加载的取消由 AssetService 处理；这里只守住配置写入、资源创建与结果发布。*/
    private checkActive(scope?: ResourceScope): void {
        if (scope?.disposed) throw new Error('对局预加载已取消');
    }

    private async loadPvpRuntimeConfig(scope?: ResourceScope): Promise<void> {
        // 共享会话任务可继续完成；本局取消只拦截后续地图和资源准备。
        const ready = await ensureZCRuntimeCompiled(this.resources.configs);
        this.checkActive(scope);
        if (!ready) throw new Error('会话配置加载已取消');
    }
}
