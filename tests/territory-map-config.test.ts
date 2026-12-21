import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { configureTerritoryMap, territoryNeighbors, TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { assetUrl } from './helpers/asset-paths';

const sample = JSON.parse(readFileSync(assetUrl('config/territory-maps/chapter_01.json'), 'utf8'));
const chapterTwo = JSON.parse(readFileSync(assetUrl('config/territory-maps/chapter_02.json'), 'utf8'));

test('client territory config loads static chapter data', () => {
    const config = configureTerritoryMap(sample);
    assert.equal(config.mapKind, 'territoryChapter');
    assert.equal(config.sites.length, 172);
    assert.equal(config.startCellId, 367);
    assert.equal(config.sites[0].type, 'fixedResource');
    assert.ok(territoryNeighbors(config.startCellId, config).length > 0);
});

test('client territory config keeps runtime progress out of static map', () => {
    const config = configureTerritoryMap({ ...sample, progress: { ownedCells: [sample.startCellId] } });
    assert.equal('progress' in config, false);
});

test('client territory config retains fixed resource reward IDs per site', () => {
    const input = structuredClone(sample);
    const resources = input.sites.filter((site: { type: string }) => site.type === TERRITORY_SITE_TYPE.FixedResource);
    resources[0].rewardId = 101;
    resources[1].rewardId = 202;
    const config = configureTerritoryMap(input);
    const output = config.sites.filter((site) => site.type === TERRITORY_SITE_TYPE.FixedResource);
    assert.equal(output[0].rewardId, 101);
    assert.equal(output[1].rewardId, 202);
});

test('map editor preset matches the published chapter and the runtime fallback background exists', () => {
    const preset = JSON.parse(readFileSync(new URL('../tools/map-editor/presets/territory/chapter_01.json', import.meta.url), 'utf8'));
    assert.deepEqual(preset, sample);
    assert.equal(sample.background, '');
    // 回落真源已换成卡通深海 `DEFAULT_TERRITORY_BG_NAME = 'bg_sea_dark_flat_2500'`
    // （`image/territory/sea/`，走 `TERRITORY_SEA_ART_ROOT`）；下面这条只守「旧 zdbg1 别被顺手删掉」——
    // 地图编辑器等其它入口仍可能引用它。旧的 `image/gameui/bg_03.png` 已随过期资源清理删除（2026-11-30）。
    assert.equal(existsSync(assetUrl('image/zdbg1.jpg')), true,
        '★默认底图 zdbg1 必须在 image/ 根目录');
});

test('chapter two keeps the current editor site format in sync with the published JSON', () => {
    const config = configureTerritoryMap(chapterTwo);
    const preset = JSON.parse(readFileSync(new URL('../tools/map-editor/presets/territory/chapter_02.json', import.meta.url), 'utf8'));
    assert.equal(config.chapterId, 2);
    // 章节名是**内容**（随美术命名走：笑脸章 / 飞机章 / 十字章…），这里只守「有名字」；
    // 真正的不变量是下面的 preset ≡ published，名字单独钉死只会每次重做地图就红一次。
    assert.equal(typeof config.name, 'string');
    assert.ok(config.name.length > 0);
    // 104 → 102（2026-11-11）：2-10 首领（`boss_2`）改「裂开的笑嘴」时，
    // r14 的 289 / 290 / 291 三个固定宝箱格被并进 boss footprint，
    // 同时把退出的 246 补成新的固定格（`fixedResource_90`）⇒ 净减 2 个站点。
    // 102 → 122（2026-11-20）：本章补了 5 片「巡逻宝箱野怪」地块，每片 4 格 = 20 条站点
    // （同 `site.id` 的多格站点，见 `tests/territory-node-ui.test.ts` 的收敛用例）。
    // 122 → 132（2026-12-18）：10 个关卡各补 2 个空格子（1 个换自固定资源格、1 个换自随机候选格）——
    // 移除 10 条 `fixedResource`、追加 20 条 `stage`/`boss` 空站点，净 +10。
    // 132 → 134（2026-12-18 追加）：2 个 boss 关卡补到至少占 5 格（各再补 2 个空格）——
    // 移除 2 条 `fixedResource`、追加 4 条 `boss` 空站点，净 +2。
    assert.equal(config.sites.length, 134);
    // configId 两种口径（2026-10 之后的地图）：固定宝箱 `fixedResource_<n>`，
    // 关卡 / Boss / 异步据点直接存**数值关卡号**（10011…）。别再用一条
    // `^(fixedResource|stage|asyncPvp)_\d+$` 一刀切 —— 那会把 stage/boss 全判死。
    // 巡逻宝箱（`patrolChest`）**没有 configId**：一片区靠 `site.id` + `patrolId` 收敛，
    // 不挂关卡 `configId`（`TerritoryNodeUI` 的分组判据里也没有这一路）⇒ 不参与这条检查。
    const configIdOf = (type: string, configId: unknown) => (type === TERRITORY_SITE_TYPE.FixedResource
        ? /^fixedResource_\d+$/.test(String(configId))
        : /^\d+$/.test(String(configId)));
    for (const site of config.sites) {
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) continue;
        assert.ok(configIdOf(site.type, site.configId),
            `${site.type} 的 configId 不合口径：${String(site.configId)}`);
    }
    assert.deepEqual(preset, chapterTwo);
    assert.equal(existsSync(assetUrl('config/territory-maps/chapter_02.json.meta')), true);
});

test('published later chapters stay byte-identical to their editor presets', () => {
    for (const chapterId of [3, 4, 5, 6, 7] as const) {
        const file = `chapter_${String(chapterId).padStart(2, '0')}.json`;
        const published = JSON.parse(readFileSync(new URL(`../assets/resources/config/territory-maps/${file}`, import.meta.url), 'utf8'));
        const preset = JSON.parse(readFileSync(new URL(`../tools/map-editor/presets/territory/${file}`, import.meta.url), 'utf8'));
        assert.equal(published.chapterId, chapterId);
        assert.ok(String(published.name).length > 0, `${file} 没名字`);
        assert.deepEqual(published, preset, `${file} 的编辑器预设与发布版不一致`);
    }
});

test('七章地图的关卡类格子战斗 id 按章承接 levelInfo（10021 起第 3 章，异步据点同步顺延）', () => {
    const payload = JSON.parse(readFileSync(new URL('../assets/remoteRef/levelInfo.json', import.meta.url), 'utf8'));
    const levelChapter = new Map<number, number>(payload.v.map(
        (values: unknown[]) => [Number(values[payload.k.indexOf('levelId')]), Number(values[payload.k.indexOf('levelChapter')])],
    ));
    for (let chapter = 1; chapter <= 7; chapter += 1) {
        const file = `chapter_${String(chapter).padStart(2, '0')}.json`;
        const preset = JSON.parse(readFileSync(new URL(`../tools/map-editor/presets/territory/${file}`, import.meta.url), 'utf8'));
        const sites = preset.sites as Array<{ type: string; configId: string }>;
        // 同一关会按格拆成多条 site（第一章旧结构），这里只比唯一 id 集合
        const idsOf = (...types: string[]) => [...new Set(sites
            .filter((site) => types.includes(site.type))
            .map((site) => Number(site.configId)))].sort((a, b) => a - b);
        const levelIds = idsOf('stage', 'boss');
        const levelBase = 10001 + (chapter - 1) * 10;
        assert.deepEqual(levelIds, Array.from({ length: 10 }, (_, i) => levelBase + i), `${file} 主线关卡 id 不是 ${levelBase} 起`);
        const asyncBase = chapter === 1 ? 20001 : 20005 + (chapter - 2) * 3;
        const asyncIds = idsOf('asyncPvp');
        assert.deepEqual(
            asyncIds,
            Array.from({ length: 4 }, (_, i) => asyncBase + i).slice(0, asyncIds.length),
            `${file} 异步据点 id 不是 ${asyncBase} 起`,
        );
        for (const id of [...levelIds, ...asyncIds]) {
            assert.equal(levelChapter.get(id), chapter, `${file} 的 ${id} 不属于 levelChapter=${chapter}`);
        }
    }
});

// ── configureTerritoryMap 严格归一化（步骤 0）────────────────────────────

function minimalMap(overrides: Record<string, unknown> = {}) {
    return {
        version: 1,
        mapKind: 'territoryChapter',
        id: 'test-map',
        name: '测试地图',
        chapterId: 1,
        rows: 4,
        columns: 4,
        startCellId: 0,
        background: '',
        sites: [
            { id: 'stage_1', type: 'stage', cellId: 1, footprint: [1], unlock: { requiredCells: [] } },
        ],
        ...overrides,
    };
}

function expectConfigureThrow(input: unknown, fragment: string): void {
    assert.throws(
        () => configureTerritoryMap(input),
        (error: unknown) => error instanceof Error && error.message.includes(fragment),
    );
}

test('sites without unlock fall back to defaults 10/2/5 and empty requiredCells', () => {
    const config = configureTerritoryMap(minimalMap());
    assert.deepEqual(config.defaults.requiredCells, []);
    const unlock = config.sites[0].unlock;
    assert.equal(unlock.silverCost, 10);
    assert.equal(unlock.exploreSeconds, 2);
    assert.equal(unlock.staminaCost, 5);
    assert.deepEqual(unlock.requiredCells, []);
});

test('non-integer requiredCells entries are rejected instead of silently dropped', () => {
    const input = minimalMap();
    (input.sites[0] as { unlock: { requiredCells: unknown[] } }).unlock.requiredCells = ['x'];
    expectConfigureThrow(input, 'requiredCells[0] must be an integer');
});

test('out-of-range requiredCells entries are rejected', () => {
    const input = minimalMap();
    (input.sites[0] as { unlock: { requiredCells: number[] } }).unlock.requiredCells = [99];
    expectConfigureThrow(input, 'requiredCells[0] is out of bounds');
});

test('requiredCells including the site own footprint are rejected', () => {
    const input = minimalMap();
    (input.sites[0] as { unlock: { requiredCells: number[] } }).unlock.requiredCells = [1];
    expectConfigureThrow(input, 'requiredCells cannot include its own footprint');
});

test('duplicate footprint cells are rejected', () => {
    const input = minimalMap();
    (input.sites[0] as { footprint: number[] }).footprint = [1, 1];
    expectConfigureThrow(input, 'footprint has duplicate cells');
});

test('decorations must be in range, with non-empty artId and no repeated cells', () => {
    const invalid = [
        { decorations: [{ cellId: 99, artId: 'a' }], fragment: 'cellId' },
        { decorations: [{ cellId: 2, artId: '' }], fragment: 'artId is invalid' },
        { decorations: [{ cellId: 2, artId: 'a' }, { cellId: 2, artId: 'b' }], fragment: 'repeats cell' },
    ] as const;
    for (const { decorations, fragment } of invalid) {
        expectConfigureThrow(minimalMap({ decorations }), fragment);
    }
    // 合法 decoration 被接受。
    const config = configureTerritoryMap(minimalMap({ decorations: [{ cellId: 2, artId: 'a' }] }));
    assert.deepEqual(config.decorations, [{ cellId: 2, artId: 'a' }]);
});

test('randomSites maxActive must be at least 1', () => {
    const input = minimalMap({
        randomSites: { rewardPoolId: 'pool', candidateCells: [2], maxActive: 0 },
    });
    expectConfigureThrow(input, 'maxActive must be at least 1');
});

test('non-integer random candidate cells are rejected', () => {
    const input = minimalMap({
        randomSites: { rewardPoolId: 'pool', candidateCells: ['x'], maxActive: 1 },
    });
    expectConfigureThrow(input, 'candidateCells[0] must be an integer');
});
