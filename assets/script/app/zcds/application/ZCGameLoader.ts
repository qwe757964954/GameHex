import { EffectAsset, JsonAsset, Prefab, sp, SpriteFrame } from 'cc';
import { AssetPriority, type AssetLoadOptions } from '../../../core/asset/AssetService';
import { BATTLE_BUNDLE } from '../../../core/asset/BundleCatalog';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { ARTIFACT_CLAIM_BURST_ART_ROOT, ARTIFACT_FLY_FX_ART_ROOT, COMMON_ART_ROOT, decorFramePath, GAMEUI_ART_ROOT, HEX_FLIP_PULSE_ART_ROOT, HEX_GROUND_GLOW_ART_ROOT, MAP_RESOURCE_ART_ROOT, MOWER_SMOKE_ART_ROOT, NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME, spriteFramePath } from '../../ArtPaths';
import { ZC_BATTLE_CAPTAIN_HERO_ID, type ZCBattleStart } from '../../battle/BattleStartModel';
import { CARD_ART_TABLES, parseCardArtConfig, type ICardArtConfig } from '../../card/CardArtConfig';
import { type ZCAttackTrait, type ZCUnitId, findCatalogCard, getAllUnitDefinitions, getZCCaptainSkins, setCardRarityMeta, ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS } from '../model/ZCCombatCatalog';
import { computeSpawnSelectionWeight } from '../model/ZCCombatDefaults';
import { ZC_EFFECT_PATHS, zcEffectTrailOf } from '../model/ZCEffectCatalog';
import { factionSkeletonPath, ZC_ARTIFACT_WATER_ART_ROOT, ZC_BATTLE_FX_PATHS, ZC_BATTLE_SHELL_PATHS, ZC_ICE_SLAM_ART_ROOT, ZC_WARRIOR_QI_ART_ROOT } from '../model/ZCGameResourcePlan';
import { getPvpRuntimeRules } from '../model/ZCGameRuntimeConfig';
import type { IZCGuidePreparedContent } from '../model/ZCGuideConfig';
import { ownersForPlayerCount, type ZCMapLayout, isRandomMapCandidate, parseZCMap, ZCCityMode } from '../model/ZCMapConfig';
import { type ZCMatchConfig, type ZCMatchMap, captureZCMatchConfig, createZCMatchConfig } from '../model/ZCMatchConfig';
import { getZCModifierCatalogs } from '../model/ZCModifierRuntime';
import { getZCNeutralResourceCatalog, ZCNeutralResourceVisual } from '../model/ZCNeutralResourceGroup';
import { buildZCVisualResourcePlan } from '../model/ZCVisualResourcePlan';
import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { battleUnitHasCaptain, buildZCClientCombatConfig } from './ZCClientCombatConfig';
import type { IZCDeferredBattleArt, ZCFactionSkeletons, IZCGamePreparedResources } from './ZCGamePreparedResources';
import { ZCGuideLoader } from './ZCGuideLoader';
import { getZCLocalPlayerCountOverride } from './ZCPlayerCountOverride';
import { ensureZCRuntimeCompiled } from './ZCRuntimePrecompiler';

import { ICON_TABLE } from '../../../core/config/TableNames';
const DEFERRED_ART_YIELD_MS = 16;
const COMMON_EFFECT_DIRECTORY = ZC_BATTLE_FX_PATHS.effectsDirectory;

const BUILDING_DIRECTORY = 'image/buildings';

const UNIT_OUTLINE_COPY_EFFECT_URL = 'shaders/unit-outline-copy';

const ARTIFACT_DIRECTORY = 'image/artifact';

type IZCShellPrefabs = Pick<IZCGamePreparedResources,
    'hudPrefab' | 'boardPrefab' | 'hexPrefab' | 'unitPrefab' | 'effectPrefab' |
    'wallLayerPrefab' | 'floatTextPrefab' | 'cardRevealPrefab' | 'legendBannerPrefab' | 'killBannerPrefab' |
    'artifactBannerPrefab' |
    'decorPrefab' | 'spawnSelectionPrefab' | 'bossPanelPrefab'>;

export class ZCGameLoader {
    private selectedMap: ZCMatchMap | null = null;

    constructor(
        private readonly resources: Pick<IControllerResources, 'assets' | 'configs'>,
        private readonly mapDirectory: string,
        private readonly random: () => number = Math.random,
        private readonly playerCountOverride?: 2 | 3 | 4,
    ) {}

    private readonly battleOptions = (scope?: ResourceScope, priority = AssetPriority.Foreground): AssetLoadOptions => ({ scope, bundle: BATTLE_BUNDLE, priority });

    async prepare(scope?: ResourceScope, battle?: ZCBattleStart | null, waveCardIds: readonly number[] = []): Promise<IZCGamePreparedResources> {
        const startedAt = Date.now();

        const mapFiles = this.resources.assets.loadDir(this.mapDirectory, JsonAsset, { scope, priority: AssetPriority.Foreground });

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

        const progressive = !!scope;

        const decorNames = Array.from(new Set((this.selectedMap?.art?.freeDecor ?? [])
            .flatMap(item => typeof item?.art === 'string' && item.art.trim() ? [item.art.trim()] : [])));
        const selectSpawn = baseMatchConfig.map.cityMode === ZCCityMode.Select;
        const [shellPrefabs, effects, visualPrefabs, captainSkinArt, terrain, icons, sceneEffects, cardArtConfig, projectileTrailFrames] = await Promise.all([
            this.traceArt('公共外壳', this.loadShellPrefabs(scope, selectSpawn, !battle || waveCardIds.length > 0)),
            this.traceArt('公共特效', this.loadInitialEffects(scope, progressive)),
            this.loadVisualPrefabs(baseMatchConfig.map, scope, heroIds, modifiers, progressive, includeCaptain, skinEffectPaths),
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
            artifactFlyGlowFrame: icons.artifactFlyGlowFrame,
            artifactFlyRingFrame: icons.artifactFlyRingFrame,
            hexGroundGlowFrames: sceneEffects.hexGroundGlowFrames,
            hexPulseFrames: sceneEffects.hexPulseFrames,
            artifactClaimBurstFrames: sceneEffects.artifactClaimBurstFrames,
            artifactWaterFrames: sceneEffects.artifactWaterFrames,
            mowerSmokeFrames: sceneEffects.mowerSmokeFrames,
            decorFrames: sceneEffects.decorFrames,
            unitVisualPrefabs: visualPrefabs.units,
            factionSkeletons: visualPrefabs.factionSkeletons,
            loadFactionSkeletons: visualPrefabs.loadFactionSkeletons,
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
            tasks.push(this.resources.assets.load(skin.modelPath, sp.SkeletonData, { scope, priority: AssetPriority.Foreground })
                .then((asset) => {
                    skeletons.set(skinId, asset);
                })
                .catch((error) => {
                    if (!scope?.disposed && ZCDC_LOG_WARNINGS) console.warn(`[ZCGameLoader] 主角皮肤骨架加载失败，回退默认外观：skinId=${skinId}`, skin.modelPath, error);
                }));
            if (skin.respawnHeadIcon) {
                const headPath = spriteFramePath(GAMEUI_ART_ROOT, skin.respawnHeadIcon);
                tasks.push(this.resources.assets.load(headPath, SpriteFrame, this.battleOptions(scope))
                    .then((frame) => {
                        respawnHeadFrames.set(skinId, frame);
                    })
                    .catch((error) => {
                        if (!scope?.disposed && ZCDC_LOG_WARNINGS) console.warn(`[ZCGameLoader] 主角皮肤复活头像加载失败，回退 tx_01：skinId=${skinId}`, headPath, error);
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
        const [artifactIconFrame, unknownResourceFrame, goldCoinFrame, neutralResourceFrames, artifactFlyFrames] = await Promise.all([
            this.loadArtifactIconFrame(scope),
            selectSpawn ? this.loadUnknownResourceFrame(scope) : null,
            this.loadGoldCoinFrame(scope),
            this.loadNeutralResourceFrames(scope),
            this.loadArtifactFlyFrames(scope),
        ]);
        return {
            artifactIconFrame,
            unknownResourceFrame,
            goldCoinFrame,
            neutralResourceFrames,
            artifactFlyGlowFrame: artifactFlyFrames.artifactFlyGlowFrame,
            artifactFlyRingFrame: artifactFlyFrames.artifactFlyRingFrame,
        };
    }

    private async loadArtifactFlyFrames(scope?: ResourceScope): Promise<{ artifactFlyGlowFrame: SpriteFrame; artifactFlyRingFrame: SpriteFrame }> {
        const [artifactFlyGlowFrame, artifactFlyRingFrame] = await Promise.all([
            this.resources.assets.load(spriteFramePath(COMMON_ART_ROOT, 'cu_star_01'), SpriteFrame, { scope, priority: AssetPriority.Foreground }),
            this.resources.assets.load(spriteFramePath(ARTIFACT_FLY_FX_ART_ROOT, 'artifact_fly_ring'), SpriteFrame, this.battleOptions(scope)),
        ]);
        return { artifactFlyGlowFrame, artifactFlyRingFrame };
    }

    private async loadInitialSceneEffects(scope: ResourceScope | undefined, progressive: boolean) {
        if (progressive) return {
            hexGroundGlowFrames: [] as SpriteFrame[], hexPulseFrames: [] as SpriteFrame[],
            artifactClaimBurstFrames: [] as SpriteFrame[], artifactWaterFrames: [] as SpriteFrame[],
            mowerSmokeFrames: [] as SpriteFrame[],
            decorFrames: new Map<string, SpriteFrame>(),
        };
        const [hexGroundGlowFrames, hexPulseFrames, artifactClaimBurstFrames, artifactWaterFrames,
            mowerSmokeFrames, decorFrames] = await Promise.all([
            this.loadHexGroundGlowFrames(scope),
            this.loadHexPulseFrames(scope),
            this.loadArtifactClaimBurstFrames(scope),
            this.loadArtifactWaterFrames(scope),
            this.loadMowerSmokeFrames(scope),
            this.loadDecorFrames(scope),
        ]);
        return { hexGroundGlowFrames, hexPulseFrames, artifactClaimBurstFrames, artifactWaterFrames,
            mowerSmokeFrames, decorFrames };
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
            bossPanelPrefab: hasBossPanel ? ZC_BATTLE_SHELL_PATHS.bossPanel : null,
        };
        const entries = Object.entries(paths).filter(([, path]) => path !== null);
        const requests = entries.map(([, path]) => ({ path, type: Prefab,
            options: { bundle: BATTLE_BUNDLE, priority: AssetPriority.Foreground } }));
        const assets = this.resources.assets;

        const values = scope && assets.loadBatch
            ? await assets.loadBatch(requests, { scope }).result
            : await Promise.all(requests.map(request => assets.load(request.path, request.type, { bundle: request.options.bundle, priority: request.options.priority, scope })));
        if (values === false) throw new Error('战斗资源批量加载已取消');

        return Object.assign(
            { spawnSelectionPrefab: null, bossPanelPrefab: null },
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

                    async () => ({ hexPulseFrames: await this.loadSortedSpriteFrames(HEX_FLIP_PULSE_ART_ROOT, scope, AssetPriority.Deferred) }),
                    () => this.loadCommonEffects(scope, AssetPriority.Deferred),
                ];
                for (const path of effectPaths) {
                    jobs.push(async () => {
                        const prefab = await this.resources.assets.load(path, Prefab, { scope, priority: AssetPriority.Deferred });
                        const effectVisualPrefabs = new Map(art.effectVisualPrefabs);
                        effectVisualPrefabs.set(path, prefab);
                        return { effectVisualPrefabs };
                    });
                }
                jobs.push(

                    async () => ({ mowerSmokeFrames: await this.loadMowerSmokeFrames(scope, AssetPriority.Deferred) }),
                    async () => ({ hexGroundGlowFrames: await this.loadSortedSpriteFrames(HEX_GROUND_GLOW_ART_ROOT, scope, AssetPriority.Deferred) }),
                    async () => ({ artifactClaimBurstFrames: await this.loadSortedSpriteFrames(ARTIFACT_CLAIM_BURST_ART_ROOT, scope, AssetPriority.Deferred) }),

                    async () => ({ artifactWaterFrames: await this.loadArtifactWaterFrames(scope, AssetPriority.Deferred) }),
                );
                jobs.push(
                    async () => ({ iceSlamFrames: await this.loadIceSlamFrames(scope, AssetPriority.Deferred) }),

                    async () => ({ warriorQiFrames: await this.loadWarriorQiFrames(scope, AssetPriority.Deferred) }),
                );
                for (const name of decorNames) {
                    jobs.push(async () => {
                        const frame = await this.resources.assets.load(decorFramePath(name), SpriteFrame, { scope, cache: false, priority: AssetPriority.Deferred });
                        const decorFrames = new Map(art.decorFrames);
                        decorFrames.set(name, frame);
                        return { decorFrames };
                    });
                }
                for (const job of jobs) {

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

    async loadRandomMap(scope?: ResourceScope, battlePlayerCount?: 2 | 3 | 4, mapFiles?: Promise<JsonAsset[]>, mapInfo?: Readonly<CmdPvpMapInfo>): Promise<boolean> {
        this.selectedMap = null;
        let maps: JsonAsset[];
        try {
            maps = await (mapFiles ?? this.resources.assets.loadDir(this.mapDirectory, JsonAsset, { scope, priority: AssetPriority.Foreground }));
        } catch (error) {

            if (ZCDC_LOG_WARNINGS && !scope?.disposed) console.error(`[ZCGameLoader] 地图目录加载失败：${this.mapDirectory}`, error);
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
        map: ZCMatchMap,
        scope?: ResourceScope,
        heroIds?: readonly number[],
        modifiers?: ZCMatchConfig['modifiers'],
        deferEffects = false,
        includeCaptain = true,
        extraEffectPaths: readonly string[] = [],
    ): Promise<{
        units: ReadonlyMap<ZCUnitId, Prefab>;
        factionSkeletons: ReadonlyMap<string, ZCFactionSkeletons>;
        loadFactionSkeletons: (prefabPath: string) => Promise<void>;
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
            const prefab = await this.resources.assets.load(path, Prefab, { scope, priority: AssetPriority.Foreground });
            assign(prefab);
        };
        const owners = ownersForPlayerCount(map.playerCount ?? 2);
        const factionSkeletons = new Map<string, ZCFactionSkeletons>();
        const loadFactionSkeletons = async (prefabPath: string): Promise<void> => {
            if (scope?.disposed || factionSkeletons.has(prefabPath)) return;
            const variants: ZCFactionSkeletons = {};
            await Promise.all(owners.map(async owner => {
                const path = factionSkeletonPath(prefabPath, owner);
                if (!path) return;
                try {
                    const data = await this.resources.assets.load(path, sp.SkeletonData, this.battleOptions(scope));
                    if (!scope?.disposed) variants[owner] = data;
                } catch (error) {
                    if (!scope?.disposed && ZCDC_LOG_WARNINGS) console.warn('[ZCGameLoader] 阵营骨架加载失败，沿用默认外观', path, error);
                }
            }));
            if (!scope?.disposed) factionSkeletons.set(prefabPath, variants);
        };
        const unitTasks = plan.units.map(definition => load(definition.prefabPath, prefab => units.set(definition.unitId, prefab)));
        const initialEffects = deferEffects
            ? plan.units.some(unit => unit.captain) ? [ZC_EFFECT_PATHS.fissionSpawn] : []
            : plan.effectPaths;
        const effectTasks = initialEffects.map(path => load(path, prefab => effects.set(path, prefab)));
        await Promise.all([
            ...Array.from(new Set(plan.units.map(unit => unit.prefabPath)), loadFactionSkeletons),
            this.traceArt(`单位模型(${unitTasks.length})`, Promise.all(unitTasks)),
            this.traceArt(`弹道特效(${effectTasks.length})`, Promise.all(effectTasks)),
        ]);
        return { units, factionSkeletons, loadFactionSkeletons, effects, effectPaths: deferEffects ? plan.effectPaths.filter(path => !effects.has(path)) : [] };
    }

    private async loadNeutralResourceFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const frames = await this.resources.assets.loadDir(MAP_RESOURCE_ART_ROOT, SpriteFrame, this.battleOptions(scope));
        return new Map(frames.map(frame => [frame.name === 'tower_empty' ? ZCNeutralResourceVisual.Tower : frame.name, frame]));
    }

    private async loadBuildingFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const frames = await this.resources.assets.loadDir(BUILDING_DIRECTORY, SpriteFrame, { scope, priority: AssetPriority.Foreground });
        return new Map(frames.filter(frame => !!frame?.name).map(frame => [frame.name, frame]));
    }

    private resolveHqFrame(frames: ReadonlyMap<string, SpriteFrame>): SpriteFrame | null {
        const iconName = getPvpRuntimeRules().hqBuildIcon;
        if (!iconName) return null;
        const frame = frames.get(iconName) ?? null;
        if (!frame) {
            if (ZCDC_LOG_WARNINGS) {
            console.warn(`[ZCGameLoader] pvpCard 主城行的 buildIcon「${iconName}」在 ${BUILDING_DIRECTORY} 里没有同名图片，主城回退 hq-base`);
        }
        }
        return frame;
    }

    private async loadUnknownResourceFrame(scope?: ResourceScope): Promise<SpriteFrame> {
        const path = spriteFramePath(GAMEUI_ART_ROOT, NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME);
        return this.resources.assets.load(path, SpriteFrame, this.battleOptions(scope));
    }

    private async loadArtifactIconFrame(scope?: ResourceScope): Promise<SpriteFrame | null> {

        const iconName = getPvpRuntimeRules().artifactIcon;
        if (!iconName) {
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCGameLoader] pvpArtifact[].icon 为空，神器充能格将退回文字兜底');
            return null;
        }

        const path = spriteFramePath(ARTIFACT_DIRECTORY, iconName);
        return this.resources.assets.load(path, SpriteFrame, { scope, priority: AssetPriority.Foreground });
    }

    private async loadGoldCoinFrame(scope?: ResourceScope): Promise<SpriteFrame> {

        const path = spriteFramePath(COMMON_ART_ROOT, 'icon_jinbi');
        return this.resources.assets.load(path, SpriteFrame, { scope, priority: AssetPriority.Foreground });
    }

    private async loadCommonEffects(scope?: ResourceScope, priority = AssetPriority.Foreground) {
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

    private async loadUnitOutlineCopyEffect(scope?: ResourceScope): Promise<EffectAsset> {
        return this.resources.assets.load(UNIT_OUTLINE_COPY_EFFECT_URL, EffectAsset, { scope, priority: AssetPriority.Foreground });
    }

    private async loadSortedSpriteFrames(
        directory: string,
        scope?: ResourceScope,
        priority = AssetPriority.Foreground,
    ): Promise<SpriteFrame[]> {
        const frames = await this.resources.assets.loadDir(directory, SpriteFrame, this.battleOptions(scope, priority));
        return frames.filter(frame => !!frame?.name).sort((a, b) => a.name.localeCompare(b.name));
    }

    private loadHexGroundGlowFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(HEX_GROUND_GLOW_ART_ROOT, scope);
    }

    private loadHexPulseFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(HEX_FLIP_PULSE_ART_ROOT, scope);
    }

    private loadArtifactClaimBurstFrames(scope?: ResourceScope): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ARTIFACT_CLAIM_BURST_ART_ROOT, scope);
    }

    private loadMowerSmokeFrames(scope?: ResourceScope, priority = AssetPriority.Foreground): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(MOWER_SMOKE_ART_ROOT, scope, priority);
    }

    private loadArtifactWaterFrames(scope?: ResourceScope, priority = AssetPriority.Foreground): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_ARTIFACT_WATER_ART_ROOT, scope, priority);
    }

    private loadIceSlamFrames(scope?: ResourceScope, priority = AssetPriority.Foreground): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_ICE_SLAM_ART_ROOT, scope, priority);
    }

    private loadWarriorQiFrames(scope?: ResourceScope, priority = AssetPriority.Foreground): Promise<SpriteFrame[]> {
        return this.loadSortedSpriteFrames(ZC_WARRIOR_QI_ART_ROOT, scope, priority);
    }

    private async loadDecorFrames(scope?: ResourceScope): Promise<ReadonlyMap<string, SpriteFrame>> {
        const names = new Set<string>();
        for (const item of this.selectedMap?.art?.freeDecor ?? []) {
            if (typeof item?.art === 'string' && item.art.trim()) names.add(item.art.trim());
        }
        const frames = new Map<string, SpriteFrame>();
        await Promise.all(Array.from(names).map(async (name) => {

            const frame = await this.resources.assets.load(decorFramePath(name), SpriteFrame, { scope, cache: false });
            frames.set(name, frame);
        }));
        return frames;
    }

    private checkActive(scope?: ResourceScope): void {
        if (scope?.disposed) throw new Error('对局预加载已取消');
    }

    private async loadPvpRuntimeConfig(scope?: ResourceScope): Promise<void> {

        const ready = await ensureZCRuntimeCompiled(this.resources.configs);
        this.checkActive(scope);
        if (!ready) throw new Error('会话配置加载已取消');
    }
}
