import { buildZCVisualResourcePlan } from '../assets/script/app/zcds/model/ZCVisualResourcePlan';
import { ResourceLoadManager } from '../assets/script/core/asset/ResourceLoadManager';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import type { AssetService } from '../assets/script/core/asset/AssetService';
import { AssetPriority } from '../assets/script/core/asset/AssetService';
import * as resourcePlan from '../assets/script/app/zcds/model/ZCGameResourcePlan';
import { ownersForPlayerCount, ZCCityMode } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import * as combatDefaults from '../assets/script/app/zcds/model/ZCCombatDefaults';
import assert from 'node:assert/strict';
import * as cardArtModule from '../assets/script/app/card/CardArtConfig';
import { cardArtConfig, readCardArtTables } from './helpers/card-art-config';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ARTIFACT_CLAIM_BURST_ART_ROOT, ARTIFACT_FLY_FX_ART_ROOT, COMMON_ART_ROOT, HEX_FLIP_PULSE_ART_ROOT, HEX_GROUND_GLOW_ART_ROOT, MAP_RESOURCE_ART_ROOT, MOWER_SMOKE_ART_ROOT, SPAWN_REGION_ART_ROOT, GAMEUI_ART_ROOT, NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME } from '../assets/script/app/ArtPaths';
import { bundleForPath } from '../assets/script/core/asset/BundleCatalog';
import { ZC_EFFECT_PATHS, zcEffectTrailOf, zcEffectTrailPaths } from '../assets/script/app/zcds/model/ZCEffectCatalog';

test('建筑 prefab 不保留已删除的固定兵营和防御塔帧', () => {
    const revealPrefab = readFileSync('assets/bundles/battle/ui/ZCGameCardReveal.prefab', 'utf8');
    const hexPrefab = readFileSync('assets/bundles/battle/ui/ZCGameHex.prefab', 'utf8');
    for (const source of [revealPrefab, hexPrefab]) {
        assert.equal(source.includes('barracksFrame'), false);
        assert.equal(source.includes('towerFrame'), false);
    }

});

test('对局流程在进入前准备地图、配置和全部首屏 Prefab', async () => {
    const gameSource = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    const source = readFileSync('assets/script/app/zcds/application/ZCGameLoader.ts', 'utf8');
    /** 地图目录只在 ZCGame.ts 里定义一次，这里读回来，避免路径在两处漂移。 */
    const mapDirectory = gameSource.match(/MAP_DIRECTORY = '([^']+)'/)![1];
    /** 建筑外观目录在 Loader 里定义一次，同样读回来，避免路径在测试里漂移。 */
    const buildingDirectory = source.match(/BUILDING_DIRECTORY = '([^']+)'/)![1];
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const loadedPrefabs: string[] = [];
    const loadedDirectories: string[] = [];
    const explicitBundles: Array<{ path: string; bundle: string }> = [];
    const configuredMaps: string[] = [];
    let pvpTablesLoaded = false;

    class Prefab { constructor(public readonly path: string) {} }
    class SpriteFrame { constructor(public readonly name: string) {} }
    class SkeletonData { constructor(public readonly path: string) {} }
    let guideLoads = 0;
    const guideFailure = new Error('guide unavailable');
    class EffectAsset {}
    const assetService = {
        load: async (path: string, type: unknown, options?: { bundle?: string }) => {
            loadedPrefabs.push(path);
            if (options?.bundle !== undefined) explicitBundles.push({ path, bundle: options.bundle });
            if (type === SkeletonData) return new SkeletonData(path);
            if (type === SpriteFrame) return new SpriteFrame(path);
            return new Prefab(path);
        },
        loadDir: async (path: string, _type: unknown, options: { bundle?: string }) => {
            loadedDirectories.push(path);
            if (options?.bundle !== undefined) explicitBundles.push({ path, bundle: options.bundle });
            if (path === 'units/effects') {
                assert.equal(options.bundle, 'battle');
                return resourcePlan.ZC_BATTLE_COMMON_PREFABS.filter(path => path.startsWith('units/effects/'))
                    .map(path => ({ name: path.split('/').at(-1), path }));
            }
            if (path === MAP_RESOURCE_ART_ROOT) {
                assert.equal(options.bundle, 'battle', '中立图标从 battle 包加载');
                return ['gate', 'extension', 'portal', 'horn'].map(name => new SpriteFrame(name));
            }
            // 建筑外观目录返回假 SpriteFrame（带 name）；地图目录返回带 json 的地图资产。
            if (path === buildingDirectory) {
                return [new SpriteFrame('hq-base'), new SpriteFrame('barracks-peashooter')];
            }
            if (path === 'image/projectile-trails') {
                return Object.entries(ZC_EFFECT_PATHS).filter(([, path]) => zcEffectTrailOf(path))
                    .map(([name]) => new SpriteFrame(name));
            }
            return [{ name: 'preloaded-map', json: { id: 'preloaded-map' } }];
        },
    };
    const cc = {
        JsonAsset: class {}, Prefab, SpriteFrame, EffectAsset, sp: { SkeletonData },
    };
    const definitions = [
        // `empoweredProfile` = 强化那一击的技能行（普攻 / 技能双链）。漏收它的 prefab，
        // 运行时 `ZCGameRenderWorld` 按 `event.effectPrefabPath` 查表会落空 → 技能特效永远不出现。
        { unitId: '1036', prefabPath: 'skel/豌豆射手/豌豆射手', attackProfile: { effectPrefabPath: 'effects/slash' }, empoweredProfile: { effectPrefabPath: 'effects/empowered' } },
        { unitId: '1001', captain: true, spawnSeconds: 30, prefabPath: 'units/archer', attackProfile: { effectPrefabPath: 'effects/arrow' } },
    ];
    const configService = {
        initialize: async () => {},
        getTable: async (name: string) => {
            if (name === cardArtModule.CARD_ART_TABLES.rarity) return readCardArtTables().rarity;
            if (name === cardArtModule.CARD_ART_TABLES.cardClass) return readCardArtTables().cardClass;
            if (name === cardArtModule.CARD_ART_TABLES.camp) return readCardArtTables().camp;
            if (name === 'icon') return [];
            return [{ name }];
        },
    };
    const dependencies: Record<string, unknown> = {
        '../../card/CardArtConfig': cardArtModule,
        '../ZCDCLogSwitch': { ZCDC_LOG_DIAGNOSTICS: false, ZCDC_LOG_WARNINGS: true },
        '../model/ZCGameResourcePlan': resourcePlan,
        '../model/ZCEffectCatalog': { ZC_EFFECT_PATHS, zcEffectTrailOf },
        '../model/ZCVisualResourcePlan': { buildZCVisualResourcePlan },
        cc,
        '../../../core/asset/AssetService': { AssetPriority },
        '../../../core/asset/BundleCatalog': { BATTLE_BUNDLE: 'battle' },
        '../../../core/config/TableNames': { ICON_TABLE: 'icon' },
        '../../ArtPaths': {
            decorFramePath: (name: string) => `image/decor/${name}/spriteFrame`,
            // 神器图标走它拼 `image/artifact/<icon>/spriteFrame`（png 是 SpriteFrame 子资源）。
            spriteFramePath: (root: string, name: string) => `${root}/${name}/spriteFrame`,
            // 地块底部发光序列帧的目录。**必须透传真值**：漏给这个符号时 loader 侧拿到
            // `undefined`，`loadDir(undefined)` 会让下面的目录清单多出一个 `undefined` 项 ——
            // 症状就是「多出一项 undefined」而不是报错，很难看出是桩缺符号（2026-10-14 修）。
            ARTIFACT_CLAIM_BURST_ART_ROOT,
            ARTIFACT_FLY_FX_ART_ROOT,
            HEX_GROUND_GLOW_ART_ROOT,
            HEX_FLIP_PULSE_ART_ROOT,
            // 金币/气泡/中立占位图三组同样透传真值：漏给时 `spriteFramePath` 拼出
            // `undefined/xxx/spriteFrame`，loadedPrefabs 清单会多出带 `undefined` 的假路径。
            COMMON_ART_ROOT,
            MAP_RESOURCE_ART_ROOT,
            // 推车轮胎烟的 8 帧目录：漏给时 loader 会 `loadDir(undefined)`（同上，清单里多出 undefined）。
            MOWER_SMOKE_ART_ROOT,
            SPAWN_REGION_ART_ROOT,
            GAMEUI_ART_ROOT,
            NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME,
        },
        './ZCPlayerCountOverride': {
            getZCLocalPlayerCountOverride: () => null,
        },
        './ZCGuideLoader': {
            ZCGuideLoader: class {
                async prepare() {
                    if (++guideLoads === 1) throw guideFailure;
                    return { entries: [], params: {}, iconFrames: new Map() };
                }
            },
        },
        '../model/ZCCombatCatalog': {
            setCardRarityMeta: () => {},
            getZCCaptainSkins: () => ({}),
            // 受击特效 prefab 清单按这份词表拼路径（`<职业>受击`），桩必须透传真值，
            // 漏给时 loader 拿到 undefined，`ZCGameResourcePlan` 展开就会抛 TypeError。
            ZC_ATTACK_TRAITS,
            ZC_ATTACK_TRAIT_NAMES,
            getAllUnitDefinitions: () => {
                assert.equal(pvpTablesLoaded, true, '单位表现资源必须在数值表注入后解析');
                return definitions;
            },
        },
        '../../battle/BattleStartModel': {
            ZC_BATTLE_CAPTAIN_HERO_ID: 1001,
        },
        './ZCClientCombatConfig': {
            battleUnitHasCaptain: (unit: { captain?: { heroId: number }; heroes?: readonly { heroId: number }[]; heroIds?: readonly number[] } | undefined, captainId = 1001) => {
                if (!unit) return false;
                if (unit.captain?.heroId === captainId) return true;
                if (unit.heroes?.some((hero) => hero.heroId === captainId)) return true;
                return (unit.heroIds ?? []).includes(captainId);
            },
            buildZCClientCombatConfig: () => ({ config: { modifiers: {} } }),
        },
        '../model/ZCModifierRuntime': {
            getZCModifierCatalogs: () => ({ adapters: { textOverrides: new Map() } }),
        },
        '../model/ZCCombatDefaults': combatDefaults,
        '../model/ZCNeutralResourceGroup': {
            // 兵团类资源项要产的兵从完整目录预加载：桩里给空目录（本用例不测那条分支）。
            getZCNeutralResourceCatalog: () => ({ items: new Map() }),
        },
        '../model/ZCMapConfig': {
        './ZCPlayerCountOverride': { getZCLocalPlayerCountOverride: () => null },
            ownersForPlayerCount, ZCCityMode,
            parseZCMap: (map: { id: string }) => { configuredMaps.push(map.id); return map; },
            // `loadRandomMap` 的随机池判据（新增依赖，桩里缺符号会在调用时抛 TypeError）。
            getZCLocalPlayerCountOverride: () => null,
            isRandomMapCandidate: (layout: { playerCount?: number; cityMode?: string } | null) => {
                const count = layout?.playerCount ?? 2;
                return (count === 2 || count === 3 || count === 4)
                    && (layout?.cityMode === undefined || layout.cityMode === 'fixed' || layout.cityMode === 'select');
            },
        },
        '../model/ZCGameRuntimeConfig': {
            // 本用例验证首次进对局的完整加载：未预编译，故返回 false，走 getTable + loadPvpTables。
            isZCRuntimeCompiled: () => false,
            loadPvpTables: () => { pvpTablesLoaded = true; return true; },
            // 跨表引用闸（assertDeckUnitsPlayable / findUndeployableDeckCards）已整体移除，
            // 改为构建期工具 tools/pvp_card_check.py 校验，预加载期不再做这条检查。
            // `loadArtifactIconFrame` 用它取神器图标名（真源 = `pvpArtifact` 第一行的 `icon`）。
            getPvpRuntimeRules: () => ({ artifactIcon: '霜封冰刃' }),
        },
        './ZCRuntimePrecompiler': {
            // 预编译模块内部会安装运行时表；桩里复用同一注入效果，保证后续断言顺序不变。
            ensureZCRuntimeCompiled: async () => { pvpTablesLoaded = true; return true; },
        },
        '../model/ZCMatchConfig': { createZCMatchConfig: (map: unknown) => ({ map }),
            captureZCMatchConfig: (_source: unknown, options: { allowUnresolvedSelect?: boolean }) => {
                assert.equal(pvpTablesLoaded, true, '配置快照必须在 PVP 表注入后创建');
                assert.equal(configuredMaps.at(-1), 'preloaded-map', '快照必须包含本次加载的地图');
                assert.equal(options.allowUnresolvedSelect, true);
                // prepare 会展开 playerDeck / enemyDeck 计算本局阵容视觉依赖（离线空阵容）。
                return { map: { id: 'preloaded-map', cityMode: 'fixed' }, configHash: 'loader-snapshot', playerDeck: [], enemyDeck: [] };
            },
        },
    };
    const context = {
        exports: {} as { ZCGameLoader: new (resources: unknown, mapDirectory: string) => { prepare(): Promise<any> } },
        require: (name: string) => dependencies[name],
        console: { info() {}, warn() {}, error() {} },
    };
    runInNewContext(code, context);

    const loader = new context.exports.ZCGameLoader({ assets: assetService, configs: configService }, mapDirectory);
    const prepared = await loader.prepare();
    assert.equal(prepared.cardArtConfig.paths.get('badge.mage'), cardArtConfig.paths.get('badge.mage'));

    assert.equal(prepared.baseMatchConfig.map.id, 'preloaded-map', '冻结配置快照随预加载结果移交');
    assert.equal(prepared.baseMatchConfig.configHash, 'loader-snapshot');
    assert.equal(prepared.neutralResourceFrames.get('portal').name, 'portal');
    assert.deepEqual(
        loadedDirectories.slice().sort(),
        [mapDirectory, buildingDirectory, 'units/effects', 'image/projectile-trails', HEX_GROUND_GLOW_ART_ROOT, HEX_FLIP_PULSE_ART_ROOT, ARTIFACT_CLAIM_BURST_ART_ROOT, resourcePlan.ZC_ARTIFACT_WATER_ART_ROOT, MOWER_SMOKE_ART_ROOT, MAP_RESOURCE_ART_ROOT].sort(),
        '神器全屏水浪那 35 帧与推车轮胎烟 8 帧都走 loadDir（扫全目录按名排序）',
    );
    assert.deepEqual(configuredMaps, ['preloaded-map']);
    assert.deepEqual(loadedPrefabs.sort(), [
        // 本局携带神器的图标（中立资源点「神器充能」格用，图名来自 pvpArtifact[].icon）。
        'image/artifact/霜封冰刃/spriteFrame',
        // 中立资源占位问号 / 金币飞行贴图（后期新增的图标加载）。
        // 野怪集火按钮的 `spawn-region/frame_01..03` 已随三态气泡退役 —— 改由 prefab 绑的
        // `FocusSpine`（`units/effects/野怪激活可攻击UI特效`）自带，不再进本局资源清单。
        'image/common/icon_jinbi/spriteFrame',
        'image/common/cu_star_01/spriteFrame',
        `${ARTIFACT_FLY_FX_ART_ROOT}/artifact_fly_ring/spriteFrame`,
        'effects/arrow',
        'effects/empowered',
        'effects/slash',
        // 兵种整体外轮廓（放大副本）shader。
        'shaders/unit-outline-copy',
        'ui/ZCGameBoard',
        'ui/ZCBossPanel',
        'ui/ZCGameCardReveal',
        'ui/ZCGameDecor',
        'ui/ZCGameEffect',
        'ui/ZCGameFloatText',
        'ui/ZCGameHUD',
        'ui/ZCGameArtifactBanner',
        'ui/ZCGameHex',
        'ui/ZCGameKillBanner',
        'ui/ZCGameLegendBanner',
        'ui/ZCGameUnit',
        'ui/ZCGameWallLayer',
        'units/archer',
        'skel/豌豆射手/豌豆射手',
        'units/faction/blue/wdss',
        'units/faction/red/wdss',
        ZC_EFFECT_PATHS.fissionSpawn,
    ].sort());
    // 显式 bundle 必须与 BundleCatalog 路径路由一致：去重把资源迁回首包后，遗留的
    // `battle` 覆盖会让运行时直接报 “Bundle battle doesn't contain ...”。
    for (const request of explicitBundles) {
        assert.equal(bundleForPath(request.path), request.bundle,
            `显式指定 ${request.bundle} 与路径归属不一致：${request.path}`);
    }
    const coinPath = `${COMMON_ART_ROOT}/icon_jinbi/spriteFrame`;
    assert.ok(loadedPrefabs.includes(coinPath), '金币飞行帧仍需进入对局预加载');
    assert.equal(explicitBundles.find(request => request.path === coinPath), undefined,
        'icon_jinbi 在首包 resources/image/common，加载时不能指定 battle 包');
    assert.equal(prepared.spawnFxPrefab.path, resourcePlan.ZC_BATTLE_FX_PATHS.spawn);
    assert.equal(prepared.deathFxPrefab.path, resourcePlan.ZC_BATTLE_FX_PATHS.death);
    assert.equal(prepared.hitFxPrefabs.size, 4);
    assert.equal(prepared.unitVisualPrefabs.size, 2);
    const pea = prepared.factionSkeletons.get('skel/豌豆射手/豌豆射手');
    assert.equal(pea.player.path, 'units/faction/blue/wdss');
    assert.equal(pea.enemy.path, 'units/faction/red/wdss');
    assert.equal(pea.enemy2, undefined);
    await prepared.loadFactionSkeletons('skel/诅咒菇/诅咒菇');
    assert.equal(prepared.factionSkeletons.get('skel/诅咒菇/诅咒菇').enemy.path, 'units/faction/red/zzg');
    assert.equal(prepared.effectVisualPrefabs.size, 4);
    assert.equal(prepared.buildingFrames.size, 2);
    assert.ok(prepared.buildingFrames.has('hq-base'), '建筑外观帧按图片名索引');
    assert.equal(guideLoads, 0, '指南不进入首帧预加载');
    await assert.rejects(prepared.loadGuide(), error => error === guideFailure);
    const guideTask = prepared.loadGuide();
    assert.equal(prepared.loadGuide(), guideTask, '重复点击复用本轮加载');
    assert.deepEqual((await guideTask).entries, [], '失败后可以重新加载指南');
    assert.equal(guideLoads, 2);
});

function resourceLoader(assets: AssetService, configs = {}, onRarityMeta = (_meta: unknown) => {}): {
    loadProjectileTrailFrames(scope: ResourceScope): Promise<ReadonlyMap<string, { name: string }>>;
    loadCardArtConfig(scope: ResourceScope): Promise<cardArtModule.ICardArtConfig>;
    loadShellPrefabs(scope: ResourceScope, selectSpawn: boolean, hasBossPanel: boolean): Promise<Record<string, { path: string } | null>>;
} {
    const source = readFileSync('assets/script/app/zcds/application/ZCGameLoader.ts', 'utf8');
    const context = {
        exports: {} as { ZCGameLoader: new (resources: unknown, directory: string) => ReturnType<typeof resourceLoader> },
        require: (name: string): unknown => {
            if (name === '../model/ZCGameResourcePlan') return resourcePlan;
            if (name === 'cc') return { Prefab: class {}, SpriteFrame: class SpriteFrame {}, sp: { SkeletonData: class {} } };
            if (name === '../model/ZCEffectCatalog') return { ZC_EFFECT_PATHS, zcEffectTrailOf };
            if (name === '../../card/CardArtConfig') return cardArtModule;
            if (name === '../model/ZCCombatCatalog') return { setCardRarityMeta: onRarityMeta, getZCCaptainSkins: () => ({}), ZC_ATTACK_TRAIT_NAMES, ZC_ATTACK_TRAITS };
            if (name === '../../battle/BattleStartModel') return { ZC_BATTLE_CAPTAIN_HERO_ID: 1001 };
            if (name === './ZCClientCombatConfig') return { battleUnitHasCaptain: () => false, buildZCClientCombatConfig: () => ({ config: { modifiers: {} } }) };
            if (name.endsWith('/BundleCatalog')) return { BATTLE_BUNDLE: 'battle' };
            if (name.endsWith('/AssetService')) return { AssetPriority };
            return {};
        },
    };
    runInNewContext(ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, context);
    return new context.exports.ZCGameLoader({ assets, configs }, 'maps');
}

test('拖尾散图通过 battle 资源服务加载，按弹体路径索引 SpriteFrame', async () => {
    const scope = new ResourceScope('projectile-trails');
    const loader = resourceLoader({
        async loadDir<T>(path, type, options): Promise<T[]> {
            assert.equal(path, 'image/projectile-trails');
            assert.equal(type.name, 'SpriteFrame');
            assert.equal(options.bundle, 'battle');
            assert.equal(options.scope, scope);
            return Object.entries(ZC_EFFECT_PATHS)
                .filter(([, effectPath]) => zcEffectTrailOf(effectPath))
                .map(([name]) => ({ name })) as T[];
        },
    } as AssetService);
    const frames = await loader.loadProjectileTrailFrames(scope);
    assert.equal(frames.size, zcEffectTrailPaths().length);
    assert.equal(frames.get(ZC_EFFECT_PATHS.missileBody)?.name, 'missileBody');
    assert.equal(frames.get(ZC_EFFECT_PATHS.cardBulletCurse)?.name, 'cardBulletCurse');
});

function shellAssets(beforeLoad = async (_path: string): Promise<void> => {}) {
    const loaded: string[] = [];
    let released = 0;
    const delegate: AssetService = {
        async load<T>(path, _type, options): Promise<T> {
            loaded.push(path);
            assert.equal(options.bundle, 'battle');
            assert.equal(options.priority, 100);
            await beforeLoad(path);
            options.scope.defer(() => released++);
            return { path } as T;
        },
        async loadDir() { return []; },
        async has() { return true; },
    };
    return { assets: new ResourceLoadManager(delegate, { maxConcurrentLoads: 1 }), loaded, released: () => released };
}

test('首屏外壳复用资源管理器批次，保留条件槽位并随战斗释放', async () => {
    for (const [selectSpawn, hasBossPanel] of [[false, false], [true, false], [false, true], [true, true]]) {
        const h = shellAssets();
        const scope = new ResourceScope('shells');
        let batches = 0;
        const loadBatch = h.assets.loadBatch.bind(h.assets);
        h.assets.loadBatch = (requests, options) => { batches++; return loadBatch(requests, options); };
        const values = await resourceLoader(h.assets).loadShellPrefabs(scope, selectSpawn, hasBossPanel);
        assert.equal(batches, 1);
        assert.equal(Object.keys(values).length, 14);
        assert.equal(values.hudPrefab?.path, resourcePlan.ZC_BATTLE_SHELL_PATHS.hud);
        assert.equal(values.spawnSelectionPrefab?.path ?? null, selectSpawn ? resourcePlan.ZC_BATTLE_SHELL_PATHS.spawnSelection : null);
        assert.equal(values.bossPanelPrefab?.path ?? null, hasBossPanel ? resourcePlan.ZC_BATTLE_SHELL_PATHS.bossPanel : null);
        assert.equal(h.loaded.length, 12 + Number(selectSpawn) + Number(hasBossPanel));
        assert.equal(h.released(), 0);
        scope.dispose();
        assert.equal(h.released(), h.loaded.length);
        h.assets.dispose();
    }
});

test('首屏外壳批次失败释放已加载资源并保留原始错误', async () => {
    const failure = new Error('missing board');
    const h = shellAssets(async path => { if (path === resourcePlan.ZC_BATTLE_SHELL_PATHS.board) throw failure; });
    const scope = new ResourceScope('failed-shells');
    await assert.rejects(resourceLoader(h.assets).loadShellPrefabs(scope, true, true), error => error === failure);
    assert.equal(h.released(), 1);
    assert.equal(h.loaded.length, 2, '失败后不派发剩余排队资源');
    scope.dispose();
    h.assets.dispose();
});

test('取消首屏外壳批次停止排队资源，迟到结果仍被释放', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const h = shellAssets(() => pending);
    const scope = new ResourceScope('cancelled-shells');
    const result = resourceLoader(h.assets).loadShellPrefabs(scope, true, true);
    scope.dispose();
    await assert.rejects(result, /取消/);
    finish();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(h.loaded.length, 1);
    assert.equal(h.released(), 1);
    h.assets.dispose();
});

test('卡牌配置迟到时不向已取消的对局发布品级元数据', async () => {
    let finish: (rows: unknown[]) => void;
    const pending = new Promise<unknown[]>(resolve => { finish = resolve; });
    const scope = new ResourceScope('cancelled-card-art');
    let published = 0;
    const loader = resourceLoader({} as AssetService, { getTable: () => pending }, () => published++);
    const result = loader.loadCardArtConfig(scope);
    scope.dispose();
    finish([]);
    await assert.rejects(result, /取消/);
    assert.equal(published, 0);
});

test('主角 1001 与 skinId 按需预加载皮肤骨骼、皮肤特效和复活头像，无 1001 时整条跳过', async () => {
    const source = readFileSync('assets/script/app/zcds/application/ZCGameLoader.ts', 'utf8');
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    class Prefab { constructor(public readonly path: string) {} }
    class SpriteFrame { constructor(public readonly name: string) {} }
    class SkeletonData { constructor(public readonly path: string) {} }
    class EffectAsset {}

    const captainSkins = {
        '80001': {
            skinId: 80001,
            name: '刺客守护',
            modelPath: 'skel/主角皮肤_刺客守护/gjsw',
            attackProfile: { effectPrefabPath: 'effects/skin-arrow' },
            respawnHeadIcon: 'tx_03',
        },
        '80002': {
            skinId: 80002,
            name: '重剑守护',
            modelPath: 'skel/主角皮肤_重剑守护/jxjysw',
            respawnHeadIcon: 'tx_02',
        },
    };
    const definitions = [
        { unitId: '68001', prefabPath: 'units/militia', attackProfile: { effectPrefabPath: 'effects/slash' } },
        { unitId: '1001', captain: true, spawnSeconds: 30, prefabPath: 'units/captain', attackProfile: { effectPrefabPath: 'effects/captain' } },
    ];
    const runWithBattle = async (battle: unknown) => {
        const loaded: Array<{ path: string; type: string; bundle?: string }> = [];
        const assetService = {
            load: async (path: string, type: { name?: string }, options?: { bundle?: string }) => {
                loaded.push({ path, type: type.name ?? '', bundle: options?.bundle });
                if (type === SkeletonData) return new SkeletonData(path);
                if (type === SpriteFrame) return new SpriteFrame(path);
                return new Prefab(path);
            },
            loadDir: async (path: string) => {
                if (path === 'units/effects') {
                    return resourcePlan.ZC_BATTLE_COMMON_PREFABS.filter(p => p.startsWith('units/effects/'))
                        .map(p => ({ name: p.split('/').at(-1), path: p }));
                }
                if (path === 'image/projectile-trails') {
                    return Object.entries(ZC_EFFECT_PATHS).filter(([, p]) => zcEffectTrailOf(p))
                        .map(([name]) => new SpriteFrame(name));
                }
                if (path === MAP_RESOURCE_ART_ROOT) return [new SpriteFrame('portal')];
                if (path === 'image/buildings') return [new SpriteFrame('hq-base')];
                return [{ name: 'map', json: { id: 'map' } }];
            },
        };
        const configService = {
            initialize: async () => {},
            getTable: async (name: string) => {
                if (name === cardArtModule.CARD_ART_TABLES.rarity) return readCardArtTables().rarity;
                if (name === cardArtModule.CARD_ART_TABLES.cardClass) return readCardArtTables().cardClass;
                if (name === cardArtModule.CARD_ART_TABLES.camp) return readCardArtTables().camp;
                return [];
            },
        };
        const dependencies: Record<string, unknown> = {
            cc: { JsonAsset: class {}, Prefab, SpriteFrame, EffectAsset, sp: { SkeletonData } },
            '../../../core/asset/AssetService': { AssetPriority },
            '../../../core/asset/BundleCatalog': { BATTLE_BUNDLE: 'battle' },
            '../../../core/config/TableNames': { ICON_TABLE: 'icon' },
            '../../ArtPaths': {
                decorFramePath: (name: string) => `image/decor/${name}/spriteFrame`,
                spriteFramePath: (root: string, name: string) => `${root}/${name}/spriteFrame`,
                ARTIFACT_CLAIM_BURST_ART_ROOT,
                ARTIFACT_FLY_FX_ART_ROOT,
                HEX_GROUND_GLOW_ART_ROOT,
                HEX_FLIP_PULSE_ART_ROOT,
                COMMON_ART_ROOT,
                MAP_RESOURCE_ART_ROOT,
                SPAWN_REGION_ART_ROOT,
                GAMEUI_ART_ROOT,
                NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME,
            },
            '../../battle/BattleStartModel': { ZC_BATTLE_CAPTAIN_HERO_ID: 1001 },
            '../../card/CardArtConfig': cardArtModule,
            '../ZCDCLogSwitch': { ZCDC_LOG_DIAGNOSTICS: false, ZCDC_LOG_WARNINGS: false },
            '../model/ZCCombatCatalog': {
                findCatalogCard: () => undefined,
                getAllUnitDefinitions: () => definitions,
                getZCCaptainSkins: () => captainSkins,
                setCardRarityMeta: () => {},
                ZC_ATTACK_TRAIT_NAMES,
                ZC_ATTACK_TRAITS,
            },
            '../model/ZCCombatDefaults': combatDefaults,
            '../model/ZCEffectCatalog': { ZC_EFFECT_PATHS, zcEffectTrailOf },
            '../model/ZCGameResourcePlan': resourcePlan,
            '../model/ZCGameRuntimeConfig': { getPvpRuntimeRules: () => ({ artifactIcon: '霜封冰刃' }) },
            '../model/ZCMapConfig': {
        './ZCPlayerCountOverride': { getZCLocalPlayerCountOverride: () => null },
                ownersForPlayerCount, ZCCityMode,
                parseZCMap: (map: unknown) => map,
                getZCLocalPlayerCountOverride: () => null,
                isRandomMapCandidate: () => true,
            },
            '../model/ZCMatchConfig': {
                createZCMatchConfig: (map: unknown) => ({ map, units: definitions }),
                captureZCMatchConfig: () => ({ map: { id: 'map', cityMode: 'fixed' }, units: definitions, playerDeck: [], enemyDeck: [] }),
            },
            '../model/ZCModifierRuntime': { getZCModifierCatalogs: () => ({ adapters: { textOverrides: new Map() } }) },
            '../model/ZCNeutralResourceGroup': { getZCNeutralResourceCatalog: () => ({ items: new Map() }) },
            '../model/ZCVisualResourcePlan': { buildZCVisualResourcePlan },
            './ZCClientCombatConfig': {
                battleUnitHasCaptain: (unit: { captain?: { heroId: number }; heroIds?: readonly number[] } | undefined, id = 1001) => {
                    return !!unit && (unit.captain?.heroId === id || (unit.heroIds ?? []).includes(id));
                },
                buildZCClientCombatConfig: () => ({ config: { modifiers: {} } }),
            },
            './ZCGuideLoader': { ZCGuideLoader: class { async prepare() { return { entries: [], params: {}, iconFrames: new Map() }; } } },
            './ZCRuntimePrecompiler': { ensureZCRuntimeCompiled: async () => true },
        };
        const context = {
            exports: {} as { ZCGameLoader: new (resources: unknown, mapDirectory: string) => { prepare(scope?: unknown, battle?: unknown): Promise<any> } },
            require: (name: string) => dependencies[name],
            console: { info() {}, warn() {}, error() {} },
        };
        runInNewContext(code, context);
        const loader = new context.exports.ZCGameLoader({ assets: assetService, configs: configService }, 'maps');
        const prepared = await loader.prepare(undefined, battle);
        return { prepared, loaded };
    };

    // 1. 双方都无 1001（即使带 skinId）：不加载主角预制体、皮肤骨架和复活头像
    const withoutCaptain = await runWithBattle({
        units: [
            { heroIds: [68001], skinId: 80001 },
            { heroIds: [68001], skinId: 80002 },
        ],
    });
    assert.equal(withoutCaptain.prepared.unitVisualPrefabs.has('1001'), false);
    assert.equal(withoutCaptain.prepared.captainSkinSkeletons.size, 0);
    assert.equal(withoutCaptain.prepared.captainRespawnHeadFrames.size, 0);
    assert.equal(withoutCaptain.loaded.some(item => item.path.includes('skel/主角皮肤')), false);

    // 2. 含 1001 且各带不同 skinId（另带一个未知 skinId=99999）：仅加载有效皮肤骨骼、特效与对应复活头像
    const withCaptainSkins = await runWithBattle({
        units: [
            { heroIds: [68001], captain: { heroId: 1001, level: 1 }, skinId: 80001 },
            { heroIds: [68001], captain: { heroId: 1001, level: 1 }, skinId: 80002 },
            { heroIds: [68001], captain: { heroId: 1001, level: 1 }, skinId: 99999 },
        ],
    });
    assert.equal(withCaptainSkins.prepared.unitVisualPrefabs.has('1001'), true);
    assert.equal(withCaptainSkins.prepared.captainSkinSkeletons.get(80001)?.path, 'skel/主角皮肤_刺客守护/gjsw');
    assert.equal(withCaptainSkins.prepared.captainSkinSkeletons.get(80002)?.path, 'skel/主角皮肤_重剑守护/jxjysw');
    assert.equal(withCaptainSkins.prepared.captainSkinSkeletons.has(99999), false);
    assert.equal(withCaptainSkins.prepared.captainRespawnHeadFrames.get(80001)?.name, 'image/gameui/tx_03/spriteFrame');
    assert.equal(withCaptainSkins.prepared.captainRespawnHeadFrames.get(80002)?.name, 'image/gameui/tx_02/spriteFrame');
    assert.equal(withCaptainSkins.prepared.effectVisualPrefabs.has('effects/skin-arrow'), true);
    const tx03Load = withCaptainSkins.loaded.find(item => item.path === 'image/gameui/tx_03/spriteFrame');
    assert.equal(tx03Load?.bundle, 'battle');
});

test('四色动作路径与血条席位一致，主角无四色资源', () => {
    const pea = 'skel/豌豆射手/豌豆射手';
    assert.deepEqual(ownersForPlayerCount(4).map(owner => resourcePlan.factionSkeletonPath(pea, owner)), [
        'units/faction/blue/wdss', 'units/faction/red/wdss', 'units/faction/yellow/wdss', 'units/faction/purple/wdss',
    ]);
    assert.equal(resourcePlan.factionSkeletonPath('skel/主角铁拳/主角铁拳', 'enemy'), null);
});
