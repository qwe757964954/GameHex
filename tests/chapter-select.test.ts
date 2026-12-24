/**
 * 「章节选择弹窗」的回归网（2026-11-02 新增）。
 *
 * 两层：
 * 1. **纯逻辑** `buildChapterSelectRows` / `chapterPercentOf` —— 行数、锁定态、完成度口径；
 * 2. **prefab 结构** —— 尺寸 / layer / 脚本挂载 / `@property` 引用形态。
 *
 * 为什么结构也要守：这个 prefab 是走「MCP 建结构 + 定点补属性」造出来的
 * （`tmp/patch_chapter_select.py`），一旦脚本改了 `@property` 名或 prefab 被编辑器重存，
 * 绑错的字段会**静默变成 null / Node**，运行时只表现为「列表不显示」「点了没反应」。
 * 判据都是机械事实（读 JSON），不起引擎。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import * as requestGuard from '../assets/script/app/net/RequestGuard';
import { sendGameRequest } from '../assets/script/app/net/RequestGuard';
import * as chapterSelectRows from '../assets/script/app/territory/model/ChapterSelectRows';
import * as chapterCollect from '../assets/script/app/territory/model/TerritoryChapterCollectProgress';
import * as chapterTitleReward from '../assets/script/app/territory/model/ChapterTitleReward';
import {
    CHAPTER_SELECT_CHEST_COUNT,
    CHAPTER_SELECT_STATE,
    buildChapterSelectRows,
    chapterChestClaimable,
    chapterChestLevelOf,
    chapterClaimableIndexes,
    chapterClearedOf,
    chapterPassedCount,
    chapterPercentOf,
    withChapterClaimedIndexes,
} from '../assets/script/app/territory/model/ChapterSelectRows';
import {
    normalizeChapterTitleRewardIndexList,
    readChapterTitleRewardGetRsp,
} from '../assets/script/app/territory/model/ChapterTitleReward';
import type { IChapterSelectCellState, IChapterSelectMapInfo } from '../assets/script/app/territory/model/ChapterSelectRows';
import { configureTerritoryMap, TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { collectTerritoryOpenableCells } from '../assets/script/app/territory/model/TerritoryOpenedProgress';
import { TerritorySaveStore, type ITerritorySaveOwner, type ITerritoryStorage } from '../assets/script/app/territory/model/TerritorySaveStore';

const ROOT = path.resolve(import.meta.dirname, '..');

/** 取切图目录里的 SpriteFrame uuid（断言 prefab 引的是同一张图，而不是写死的字符串）。 */
function imageUuid(name: string): string {
    const meta = JSON.parse(
        readFileSync(path.join(ROOT, `assets/resources/image/chapter-select/${name}.png.meta`), 'utf8'),
    ) as { uuid: string };
    return `${meta.uuid}@f9941`;
}


const PREFAB = path.join(ROOT, 'assets/resources/ui/main/ChapterSelectPanel.prefab');

interface PrefabObject {
    __type__?: string;
    _name?: string;
    _children?: Array<{ __id__: number }>;
    _components?: Array<{ __id__: number }>;
    _prefab?: { __id__: number };
    _layer?: number;
    _active?: boolean;
    _lpos?: { x: number; y: number };
    _contentSize?: { width: number; height: number };
    _anchorPoint?: { x: number; y: number };
    _spriteFrame?: { __uuid__: string } | null;
    _content?: { __id__: number } | null;
    fileId?: string;
    asset?: { __id__: number } | null;
    data?: { __id__: number };
    [key: string]: unknown;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** 与引擎 `compressUuid` 同算法：前 5 个 hex 原样 + 每 3 个 hex（12bit）编 2 个 base64 字符。 */
function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 0; i < 9; i++) {
        const value = parseInt(hex.slice(5 + i * 3, 8 + i * 3), 16);
        out += ALPHABET[value >> 6] + ALPHABET[value & 0x3f];
    }
    return out;
}

function scriptCid(relative: string): string {
    const meta = JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8')) as { uuid: string };
    return compressUuid(meta.uuid);
}

function loadPrefab(): PrefabObject[] {
    return JSON.parse(readFileSync(PREFAB, 'utf8')) as PrefabObject[];
}

function nodeIndexOf(data: PrefabObject[], name: string): number {
    const index = data.findIndex((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.notEqual(index, -1, `prefab 里找不到节点 ${name}`);
    return index;
}

function componentOf(data: PrefabObject[], name: string, type: string): PrefabObject {
    const node = data[nodeIndexOf(data, name)];
    for (const ref of node._components ?? []) {
        const component = data[ref.__id__];
        if (component.__type__ === type) return component;
    }
    throw new Error(`${name} 上没有 ${type}`);
}

function loadModule(relative: string, require: (name: string) => unknown): Record<string, unknown> {
    const exports: Record<string, unknown> = {};
    const source = readFileSync(path.join(ROOT, relative), 'utf8');
    runInNewContext(ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, require });
    return exports;
}

// ============================================================
// 纯逻辑
// ============================================================

const MAP: IChapterSelectMapInfo = { name: '第一章', openableCells: [11, 12, 13, 14] };

function cells(passedCells: readonly number[]): IChapterSelectCellState {
    return { passedCells };
}

const chapterCollectReward = [20, 45, 70, 95].map(process => ({ process, rewardId: 18011, rewardNum: 3 }));

test('chapterPercentOf：只数可开格，可开格以外的格子不算', () => {
    assert.equal(chapterPercentOf(MAP, cells([])), 0);
    assert.equal(chapterPercentOf(MAP, cells([11, 12])), 50);
    assert.equal(chapterPercentOf(MAP, cells([11, 12, 13, 14])), 100);
    // 99 / 100 不是可开格（旧档残留、地图改版后的编号），不该把完成度推到 100%
    assert.equal(chapterPercentOf(MAP, cells([11, 99, 100])), 25);
});

test('chapterPercentOf：没有地图 / 空可开格时给 0，不给 NaN', () => {
    assert.equal(chapterPercentOf(null, cells([11])), 0);
    assert.equal(chapterPercentOf({ name: 'x', openableCells: [] }, cells([11])), 0);
});

test('★★★collectTerritoryOpenableCells：站点 footprint ∪ 随机资源候选格，起始格不算', () => {
    const openable = collectTerritoryOpenableCells({
        sites: [{ footprint: [11, 12] }, { footprint: [13] }],
        randomSites: { candidateCells: [21, 22, 21] },
        startCellId: 12,
    });
    assert.deepEqual(Array.from(openable).sort((a, b) => a - b), [11, 13, 21, 22]);
});

test('★★★chapterPercentOf / chapterPassedCount：随机资源格算进通关格数', () => {
    const map: IChapterSelectMapInfo = { name: '第一章', openableCells: [11, 12, 21, 22] };
    // 11 是站点格、21/22 是随机资源格：都开了就该算 3 格，而不是只认 11。
    assert.equal(chapterPassedCount(map, cells([11, 21, 22])), 3);
    assert.equal(chapterPercentOf(map, cells([11, 21, 22])), 75);
});

test('通关格数按服务端全部格子去重，不按本地站点过滤，未满时不显示 100%', () => {
    const map = { name: '一', openableCells: [11, 12] };
    assert.equal(chapterPassedCount(map, { passedCells: [11, 11, 99], serverConfirmed: true }), 2);
    const all = Array.from({ length: 261 }, (_, i) => i);
    assert.equal(chapterPercentOf({ ...map, openableCells: all }, cells(all.slice(1))), 99);
});

test('★★★chapterClearedOf：开格但没打完的首领不算通关', () => {
    const map: IChapterSelectMapInfo = { name: '第一章', openableCells: [11, 12], finalBossCells: [12] };
    assert.equal(chapterClearedOf(map, [11]), false, '只拿通关格判首领');
    assert.equal(chapterClearedOf(map, [12]), true);
    const rows = buildChapterSelectRows([1], 1, new Map([[1, map]]),
        new Map([[1, cells([11])]]), new Map(), 1);
    assert.equal(rows[0].count, 1, '仅统计通关格');
    assert.equal(rows[0].state, CHAPTER_SELECT_STATE.Progress, '金牌仍按通关格判');
});

test('★★★chapterPercentOf：资源据点的同 configId 多格不参与扩散', () => {
    // chapter_01 的 `fixedResource_173` 占 173/195/174 —— 它们是三个独立据点。
    const map: IChapterSelectMapInfo = { name: '第一章', openableCells: [173, 195, 174] };
    assert.equal(chapterPercentOf(map, cells([173])), 33, '只占一个资源据点 ⇒ 只算一格');
    assert.equal(chapterPercentOf(map, cells([173, 195, 174])), 100);
});

// 2026-11-04 用户口径：「章节通关条件，通过该章节的最后 1 个 boss 关卡」（异步据点不参与）
// ⇒ 弹窗的金牌（`cleared`）必须和 HUD 的 `nextEnabled` 同源，不能再按占领率 100% 判。

test('★★★chapterClearedOf：只打通首领就算通关（占领率才 25%）', () => {
    const map: IChapterSelectMapInfo = { name: '第一章', openableCells: [11, 12, 13, 14], finalBossCells: [14] };
    assert.equal(chapterPercentOf(map, cells([14])), 25);
    assert.equal(chapterClearedOf(map, [14]), true, '首领通了就是通关，别看占领率');
    // 同区域的另一格也算（服务端只下发区域里的某一格时不许判成"没通"）。
    assert.equal(chapterClearedOf({ ...map, finalBossCells: [13, 14] }, [13]), true);
    // 只占了普通关 / 据点 ⇒ 没通。
    assert.equal(chapterClearedOf(map, [11, 12, 13]), false);
    assert.equal(chapterClearedOf(map, []), false);
});

test('★★★chapterClearedOf：判不出首领格时退回「占领率 100%」', () => {
    // 缺数据是"判不出来"，不是"没首领"：宁可晚一格发金牌，也不许把没打完的章标成已通关。
    assert.equal(chapterClearedOf(MAP, [11, 12, 13, 14]), true);
    assert.equal(chapterClearedOf(MAP, [11, 12]), false);
    assert.equal(chapterClearedOf({ ...MAP, finalBossCells: [] }, [11, 12, 13, 14]), true, '空数组等同缺省');
    assert.equal(chapterClearedOf(null, [11]), false);
});

test('★★★buildChapterSelectRows：金牌行可以不是 100%（占领率只喂进度数字）', () => {
    const maps = new Map<number, IChapterSelectMapInfo>([
        [1, { name: '第一章', openableCells: [11, 12, 13, 14], finalBossCells: [14] }],
    ]);
    const rows = buildChapterSelectRows([1], 1, maps, new Map([[1, cells([14])]]), new Map(), 1);
    assert.equal(rows[0].percent, 25, '进度数字仍是占领率');
    assert.equal(rows[0].state, CHAPTER_SELECT_STATE.Cleared, '状态走首领判据');
});

test('buildChapterSelectRows：展示全部章节，未解锁一律锁定', () => {
    const maps = new Map<number, IChapterSelectMapInfo>([
        [1, { name: '第一章', openableCells: [1, 2] }],
        [2, { name: '笑脸章', openableCells: [3, 4] }],
        [3, { name: '飞机章', openableCells: [5, 6] }],
    ]);
    const owned = new Map<number, IChapterSelectCellState>([[1, cells([1, 2])], [2, cells([3])]]);
    // 配表定义 4 章全集：1、2 可切，3、4 未解锁也占行并锁定。
    const rows = buildChapterSelectRows([1, 2], 2, maps, owned, new Map(), 4);

    assert.equal(rows.length, 4, '全部章节都占行');
    assert.deepEqual(rows.map((row) => row.chapterId), [1, 2, 3, 4]);
    assert.deepEqual(rows.map((row) => row.index), [1, 2, 3, 4]);
    assert.deepEqual(rows.map((row) => row.title), ['第一章', '笑脸章', '飞机章', '第 4 章']);
    assert.deepEqual(rows.map((row) => row.percent), [100, 50, 0, 0]);
    assert.deepEqual(rows.map((row) => row.state), [
        CHAPTER_SELECT_STATE.Cleared,
        CHAPTER_SELECT_STATE.Progress,
        CHAPTER_SELECT_STATE.Locked,
        CHAPTER_SELECT_STATE.Locked,
    ]);
    assert.deepEqual(rows.map((row) => row.current), [false, true, false, false]);
});

test('buildChapterSelectRows：没有地图的未解锁章节仍占行（锁定）', () => {
    const maps = new Map<number, IChapterSelectMapInfo>([[1, { name: '第一章', openableCells: [1] }]]);
    // 第 2、3 章没有地图也没解锁：不再跳过，显示为锁定行。
    const rows = buildChapterSelectRows([1], 1, maps, new Map([[1, cells([1])]]), new Map(), 3);
    assert.equal(rows.length, 3, '没有地图的未解锁章节也占行');
    assert.deepEqual(rows.map((row) => row.state), [
        CHAPTER_SELECT_STATE.Cleared,
        CHAPTER_SELECT_STATE.Locked,
        CHAPTER_SELECT_STATE.Locked,
    ]);
});

test('buildChapterSelectRows：服务端空列表也至少给第 1 章', () => {
    const rows = buildChapterSelectRows([], 0, new Map(), new Map());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].chapterId, 1);
    assert.equal(rows[0].title, '第 1 章', '没有地图时用兜底标题');
    assert.equal(rows[0].state, CHAPTER_SELECT_STATE.Locked);
});

test('buildChapterSelectRows：按章节 ID 使用配表名称，保留进度、锁定和缺项兜底', () => {
    const maps = new Map<number, IChapterSelectMapInfo>([[1, MAP], [2, MAP], [3, MAP]]);
    const names = new Map([[2, '僵笑面具'], [1, '枯菌穹顶'], [4, '尚未开放']]);
    const rows = buildChapterSelectRows([1], 1, maps, new Map([[1, cells([11, 12])]]), names);
    assert.deepEqual(rows.map(row => row.title), ['枯菌穹顶', '僵笑面具']);
    assert.deepEqual(rows.map(row => row.percent), [50, 0]);
    assert.deepEqual(rows.map(row => row.state), ['progress', 'locked']);
    assert.deepEqual(rows.map(row => row.current), [true, false]);
    assert.equal(buildChapterSelectRows([3], 3, maps, new Map(), names)[2].title, MAP.name);
    assert.equal(buildChapterSelectRows([1], 1, new Map(), new Map(), names)[0].title, '枯菌穹顶');
});

/**
 * 在独立 realm 里跑真 `ChapterSelectLoader`（它 `import { JsonAsset } from 'cc'`，
 * 直接在 Node 里 import 会炸）。返回行数据 + 配置表被请求的顺序。
 */
async function runChapterSelectLoader(options: {
    chapterConfigs: readonly Record<string, unknown>[];
    levelRows?: readonly Record<string, unknown>[];
    sites?: ReadonlyArray<{ cellId: number; configId?: string; type?: string }>;
    ownedCells?: readonly number[];
    unlockedCells?: readonly number[];
    cellSource?: { hasChapter(chapter: number): boolean; readCells(chapter: number): {
        readonly unlocked: readonly number[];
        readonly passed: readonly number[];
    } | null };
    archive?: { owner: ITerritorySaveOwner; storage: ITerritoryStorage };
    availableChapters?: readonly number[];
    currentChapterId?: number;
}): Promise<{ rows: any[]; requested: string[] }> {
    const requested: string[] = [];
    const dependencies: Record<string, unknown> = {
        cc: { JsonAsset: class {} },
        '../../../core/config/TableNames': { LEVEL_INFO_TABLE: 'levelInfo' },
        '../../../core/asset/ResourceLoadQueue': { isResourceLoadCancelled: () => false },
        './TerritorySaveStoreAdapter': {
            readTerritorySaveOwner: () => options.archive?.owner ?? null,
            createTerritorySaveStore: (owner: ITerritorySaveOwner | null) => options.archive
                ? new TerritorySaveStore(owner, options.archive.storage)
                : {
                    loadOwnedCells: () => options.ownedCells ?? [11],
                    loadUnlockedCells: () => options.unlockedCells ?? [],
                },
        },
        '../../main/MainRoleRow': { readRoleRow: () => null },
        '../../net/RequestGuard': { toIdString: String },
        '../model/TerritoryMapConfig': {
            configureTerritoryMap: options.archive ? configureTerritoryMap : (value: unknown) => value,
            TERRITORY_SITE_TYPE,
        },
        '../model/TerritoryOpenedProgress': { collectTerritoryOpenableCells },
        '../model/ChapterSelectRows': chapterSelectRows,
        '../model/TerritoryChapterCollectProgress': chapterCollect,
        './TerritoryChapterInfoRepository': {
            TerritoryChapterInfoRepository: { instance: { availableChapters: options.availableChapters ?? [1] } },
        },
        './TerritoryPageAssets': { territoryMapPath: (id: number) => `chapter_${String(id).padStart(2, '0')}` },
    };
    const exports: Record<string, Function> = {};
    const source = readFileSync(path.join(ROOT, 'assets/script/app/territory/application/ChapterSelectLoader.ts'), 'utf8');
    runInNewContext(ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports, require: (name: string) => {
        assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
        return dependencies[name];
    }, console });
    const rows = await exports.loadChapterSelectRows({
        assets: {
            has: async () => true,
            load: async (name: string) => ({
                json: options.archive
                    ? JSON.parse(readFileSync(path.join(ROOT, 'assets/resources/config/territory-maps', name + '.json'), 'utf8'))
                    : {
                        name: '旧地图标题',
                        startCellId: -1,
                        // 假地图也要带 footprint：可开格口径按 footprint 并集算（真地图由 configureTerritoryMap 归一）。
                        sites: (options.sites ?? [{ cellId: 11 }, { cellId: 12 }])
                            .map(site => ({ footprint: [site.cellId], ...site })),
                    },
            }),
        },
        // 除 chapterName / levelInfo 之外的配表一律给空表。
        configs: {
            getTable: async (name: string) => {
                requested.push(name);
                if (name === 'chapterName') return options.chapterConfigs;
                if (name === 'levelInfo') return options.levelRows ?? [];
                return [];
            },
        },
    }, options.currentChapterId ?? 1, { availableChapters: options.availableChapters ?? [1] },
    options.cellSource ?? null);
    return { rows, requested };
}

test('章节选择从角色持久存档重读通关格子与宝箱，浏览其它章不建档', async () => {
    const data = new Map<string, string>();
    const storage: ITerritoryStorage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
    };
    const owner = { roleId: 'chapter-select', serverId: '1' };
    const writer = new TerritorySaveStore(owner, storage);
    const map = configureTerritoryMap(JSON.parse(readFileSync(
        path.join(ROOT, 'assets/resources/config/territory-maps/chapter_01.json'), 'utf8',
    )));
    const cells = map.sites.filter(site => site.type === TERRITORY_SITE_TYPE.FixedResource).map(site => site.cellId);
    const open = (user = owner) => runChapterSelectLoader({
        chapterConfigs: [1, 2, 3].map(chapterId => ({ chapterId, chapterCollectReward })),
        availableChapters: [1, 2], currentChapterId: 2, archive: { owner: user, storage },
    });
    for (const [count, level] of [[24, 0], [52, 0], [53, 1], [60, 1]]) {
        writer.saveProgress(1, { ownedCells: cells.slice(0, count) });
        const { rows } = await open();
        assert.equal(rows[0].count, count);
        assert.equal(rows[0].chestLevel, level);
        assert.equal(rows[1].count, 0);
        assert.equal(rows[2].state, CHAPTER_SELECT_STATE.Locked);
    }
    writer.saveProgress(1, { ownedCells: map.sites.map(site => site.cellId) });
    const { rows } = await open();
    assert.equal(rows[0].count, map.sites.length);
    assert.equal(rows[0].chestLevel, 2);
    assert.equal(data.size, 1, '不能因浏览章节写入空存档，覆盖进章时的钱包初值');
    const second = configureTerritoryMap(JSON.parse(readFileSync(
        path.join(ROOT, 'assets/resources/config/territory-maps/chapter_02.json'), 'utf8',
    )));
    const current = second.sites.filter(site => site.type === TERRITORY_SITE_TYPE.FixedResource).slice(0, 42);
    writer.saveProgress(2, { ownedCells: current.map(site => site.cellId) });
    const refreshed = (await open()).rows;
    assert.equal(refreshed[0].count, map.sites.length);
    assert.equal(refreshed[1].current, true);
    assert.equal(refreshed[1].count, 42);
    assert.equal(refreshed[1].chestLevel, 0);
    for (const other of [{ ...owner, serverId: '2' }, { ...owner, roleId: 'other' }]) {
        const isolated = (await open(other)).rows;
        assert.equal(isolated[0].count, 0);
        assert.equal(isolated[1].count, 0);
    }
    assert.equal(data.size, 2);
});

test('loadChapterSelectRows：通过配置入口读取导出的 chapterName，而非地图名', async () => {
    const table = JSON.parse(readFileSync(path.join(ROOT, 'assets/remoteRef/chapterName.json'), 'utf8'));
    const chapterConfigs = table.v.map((values: unknown[]) => Object.fromEntries(
        table.k.map((key: string, index: number) => [key, values[index]]),
    ));
    assert.deepEqual(chapterConfigs.map((row: { chapterId: number }) => row.chapterId), [1, 2, 3, 4, 5, 6, 7]);
    // levelInfo 给空表 ⇒ `finalBossCells` 判不出来，本用例专心守
    // 「标题取配表、未解锁占行锁定、完成度按占领率」这三件事（首领判据见下一条）。
    const { rows, requested } = await runChapterSelectLoader({ chapterConfigs });
    assert.deepEqual(requested, ['chapterName', 'levelInfo'],
        'chapterName 给标题、levelInfo 认首领关卡 —— 两张表都要走配置入口');
    // 配表 chapterName 定义 7 章全集：全部占行，未解锁（2..7）显示为锁定。
    assert.equal(rows.length, 7, '配表定义的全部章节都展示');
    assert.deepEqual(Array.from(rows, (row: { title: string }) => row.title),
        ['枯菌穹顶', '僵笑面具', '坠机残港', '钢骨十字', '铁壁盾堡', '棱晶裂谷', '熔岩之心']);
    assert.equal(rows[0].percent, 50);
    assert.equal(rows[1].state, 'locked');
    assert.deepEqual(Array.from(rows, (row: { state: string }) => row.state),
        ['progress', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked']);
});

test('★★★loadChapterSelectRows：从 levelInfo 认出「本章最后一个首领」，只打通它就算通关', async () => {
    const chapterConfigs = [{ chapterId: 1, chapterName: '枯菌穹顶' }];
    // 第 1 章配了三个关：1-1(普通) / 1-4(普通) / 1-9(首领，levelMod=2)。
    // 🔴 顺序故意打乱：判据不许依赖配表行序。
    const levelRows = [
        { levelId: 10009, levelChapter: 1, chapterStage: 9, levelMod: 2 },
        { levelId: 10001, levelChapter: 1, chapterStage: 1, levelMod: 1 },
        { levelId: 10004, levelChapter: 1, chapterStage: 4, levelMod: 1 },
        // 别的章的首领不许串台
        { levelId: 20009, levelChapter: 2, chapterStage: 9, levelMod: 2 },
    ];
    const sites = [
        { cellId: 11, configId: '10001' },
        { cellId: 12, configId: '10004' },
        { cellId: 13, configId: '10009' },
        { cellId: 14, configId: '10009' }, // 同一关占两格（整片区域）
    ];
    // 只占了一格（占领率 25%），但占的正是首领那一片 ⇒ 金牌。
    const bossOnly = await runChapterSelectLoader({ chapterConfigs, levelRows, sites, ownedCells: [14] });
    assert.equal(bossOnly.rows[0].percent, 25);
    assert.equal(bossOnly.rows[0].state, CHAPTER_SELECT_STATE.Cleared,
        '通关 = 通过最后一个首领关卡，占领率只有 25% 也算');
    // 普通关占满、首领没打 ⇒ 不算通关。
    const noBoss = await runChapterSelectLoader({ chapterConfigs, levelRows, sites, ownedCells: [11, 12] });
    assert.equal(noBoss.rows[0].percent, 50);
    assert.equal(noBoss.rows[0].state, CHAPTER_SELECT_STATE.Progress,
        '没打首领就不发金牌（哪怕占了别的格）');
});

test('★★★loadChapterSelectRows：区域关逐格计数，地图全通才 100%', async () => {
    const chapterConfigs = [{ chapterId: 1, chapterName: '枯菌穹顶' }];
    const sites = [
        // 同一关占两格（整片区域一起变已通关外观）
        { cellId: 11, configId: '10001', type: 'stage' },
        { cellId: 12, configId: '10001', type: 'stage' },
        { cellId: 13, configId: '10002', type: 'stage' },
        // 资源据点的同 configId 多格是**各自独立**的据点，不扩散
        { cellId: 14, configId: 'fixedResource_9', type: 'fixedResource' },
    ];
    const partial = await runChapterSelectLoader({ chapterConfigs, sites, ownedCells: [12] });
    assert.equal(partial.rows[0].percent, 25, '同区域仅算已通过的格子');
    // 每一格（含资源据点）都通了 ⇒ 才是 100%。
    const all = await runChapterSelectLoader({ chapterConfigs, sites, ownedCells: [11, 12, 13, 14] });
    assert.equal(all.rows[0].percent, 100);
    assert.equal(all.rows[0].state, CHAPTER_SELECT_STATE.Cleared);
    // 资源据点没占 ⇒ 差一格，不许四舍五入成 100%。
    const missingResource = await runChapterSelectLoader({ chapterConfigs, sites, ownedCells: [11, 12, 13] });
    assert.equal(missingResource.rows[0].percent, 75);
});

test('服务端通关 10 格、解锁 12 格时列表只显示 10，随机格通关也计入', async () => {
    const chapterConfigs = [{ chapterId: 1, chapterName: '枯菌穹顶', chapterCollectReward }];
    const map = configureTerritoryMap(JSON.parse(readFileSync(
        path.join(ROOT, 'assets/resources/config/territory-maps/chapter_01.json'), 'utf8',
    )));
    const siteCells = map.sites
        .filter(site => site.type === TERRITORY_SITE_TYPE.FixedResource)
        .slice(0, 14)
        .map(site => site.cellId);
    const randomCells = (map.randomSites?.candidateCells ?? []).slice(0, 16);
    const opened = [...siteCells, ...randomCells];
    assert.equal(siteCells.length, 14);
    assert.equal(randomCells.length, 16);

    const data = new Map<string, string>();
    const storage: ITerritoryStorage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
    };
    const owner = { roleId: 'server-cells', serverId: '1' };

    // 只有服务端格子（换设备 / 清缓存后本地没存档）：以前这里直接显示 0。
    const fromServer = await runChapterSelectLoader({
        chapterConfigs,
        archive: { owner, storage },
        cellSource: {
            hasChapter: () => true,
            readCells: () => ({ unlocked: opened, passed: opened }),
        },
    });
    assert.equal(fromServer.rows[0].count, 30, '服务端 30 格全部计入');
    assert.equal(fromServer.rows[0].total, 261, '分母 = 可开格并集（站点 footprint ∪ 随机候选，不含起始格）');
    assert.equal(fromServer.rows[0].percent, 11, '30 / 261 ≈ 11%');
    assert.deepEqual([...fromServer.rows[0].chestTargets], [53, 118, 183, 248]);
    assert.equal(fromServer.rows[0].chestLevel, 0);

    const writer = new TerritorySaveStore(owner, storage);
    writer.saveProgress(1, { ownedCells: siteCells, unlockedCells: opened });
    const fromLocal = await runChapterSelectLoader({ chapterConfigs, archive: { owner, storage } });
    assert.equal(fromLocal.rows[0].count, 14);
    for (const count of [0, 10]) {
        const result = await runChapterSelectLoader({
            chapterConfigs, archive: { owner, storage },
            cellSource: {
                hasChapter: () => true,
                readCells: () => ({ unlocked: opened.slice(0, 12), passed: opened.slice(0, count) }),
            },
        });
        assert.equal(result.rows[0].count, count);
        assert.equal(result.rows[0].percent, count === 10 ? 4 : 0);
    }
});

// ============================================================
// 逻辑：宝箱刻度（2026-12-14 效果图改版）
// ============================================================

test('宝箱按配置换算的目标格数逐档点亮', () => {
    const targets = [53, 118, 183, 248];
    assert.equal(chapterChestLevelOf(52, targets), 0);
    assert.equal(chapterChestLevelOf(53, targets), 1);
    assert.equal(chapterChestLevelOf(118, targets), 2);
    assert.equal(chapterChestLevelOf(247, targets), 3);
    assert.equal(chapterChestLevelOf(261, targets), 4);
    assert.equal(chapterChestLevelOf(261, []), 0);
});

test('通关格数逐格去重', () => {
    const map: IChapterSelectMapInfo = { name: '第一章', openableCells: [11, 12, 13, 14] };
    assert.equal(chapterPassedCount(map, cells([])), 0);
    assert.equal(chapterPassedCount(map, cells([11, 11])), 1);
    assert.equal(chapterPassedCount(map, cells([11, 13])), 2);
    assert.equal(chapterPassedCount(map, cells([11, 12, 13, 14])), 4);
    assert.equal(chapterPassedCount(null, cells([11])), 0);
});

test('★buildChapterSelectRows：行里带数量 / 总量 / 宝箱档位与「已开放」标记', () => {
    const maps = new Map<number, IChapterSelectMapInfo>([
        [1, { name: '第一章', openableCells: [1, 2, 3, 4] }],
        [2, { name: '第二章', openableCells: [5, 6, 7, 8] }],
    ]);
    const owned = new Map<number, IChapterSelectCellState>([[1, cells([1, 2, 3])]]);
    const rows = buildChapterSelectRows([1], 1, maps, owned, new Map(), 2);
    assert.equal(rows[0].count, 3, '第 1 章通了 3 格');
    assert.equal(rows[0].total, 4);
    assert.equal(rows[0].chestLevel, 0, '无配置不点亮');
    assert.equal(rows[0].reached, true, '可切的章节算已抵达');
    assert.equal(rows[1].count, 0, '锁定行不数残留存档');
    assert.equal(rows[1].chestLevel, 0);
    assert.equal(rows[1].reached, false);
});

test('★buildChapterSelectRows：25 格以上的章节按格数点亮宝箱', () => {
    const openableCells: number[] = [];
    for (let i = 0; i < 45; i++) openableCells.push(100 + i);
    const maps = new Map<number, IChapterSelectMapInfo>([[1, { name: '第一章', openableCells, chestTargets: [25, 30, 35, 40] }]]);
    const opened = new Map<number, IChapterSelectCellState>([[1, cells(openableCells.slice(0, 26))]]);
    const rows = buildChapterSelectRows([1], 1, maps, opened, new Map(), 1);
    assert.equal(rows[0].count, 26);
    assert.equal(rows[0].total, 45);
    assert.equal(rows[0].chestLevel, 1, '26 格只点亮 25 这一档');
    assert.equal(rows[0].percent, 58, '45 格通 26 格 ≈ 58%');
});

// ============================================================
// 逻辑：章节宝箱领取（后端 Info / Get）
// ============================================================

test('★chapterChestClaimable：已达成且未领取的档位可领/发光，已领取与未达成的都不发光', () => {
    assert.equal(chapterChestClaimable(2, [], 1), true);
    assert.equal(chapterChestClaimable(2, [], 2), true);
    assert.equal(chapterChestClaimable(2, [], 3), false, '未达成的档位不可领也不发光');
    assert.equal(chapterChestClaimable(2, [2], 2), false, '已领取的档位不可重复领也不发光');
    assert.equal(chapterChestClaimable(2, [2], 1), true, '已领最高档不影响更低未领档发光');
    assert.equal(chapterChestClaimable(4, [2, 4], 1), true, '已领 2/4 档时未领的 1 档仍发光');
    assert.equal(chapterChestClaimable(4, [2, 4], 2), false, '已领 2 档不发光');
    assert.equal(chapterChestClaimable(4, [2, 4], 3), true, '已领 2/4 档时未领的 3 档仍发光');
    assert.equal(chapterChestClaimable(4, [2, 4], 4), false, '已领 4 档不发光');
    assert.equal(chapterChestClaimable(0, [], 1), false);
    assert.equal(chapterChestClaimable(2, [], 0), false);
    assert.equal(chapterChestClaimable(2, [], 5), false);
});

test('★chapterClaimableIndexes：奖励框一次领取该章全部可领档位（升序、已领排除）', () => {
    assert.deepEqual(chapterClaimableIndexes(0, []), [], '一档未达成不返回可领');
    assert.deepEqual(chapterClaimableIndexes(2, []), [1, 2], '达成 2 档且未领 ⇒ 两档都可领');
    assert.deepEqual(chapterClaimableIndexes(4, [2, 4]), [1, 3], '已领档位排除、按档位升序');
    assert.deepEqual(chapterClaimableIndexes(4, [1, 2, 3, 4]), [], '全部领完返回空');
    assert.deepEqual(chapterClaimableIndexes(9, []), [1, 2, 3, 4], '超出档位上限按 4 档封顶');
});

test('列表显示期间收到通关推送时更新进度、宝箱和首领状态，保留领取记录', () => {
    const map = { ...MAP, chestTargets: [1, 2, 3, 4], finalBossCells: [14] };
    const rows = buildChapterSelectRows([1], 1, new Map([[1, map]]), new Map([[1, cells([11])]]), new Map(), 2);
    const [first, locked] = withChapterClaimedIndexes(rows, 1, [1]);
    const next = chapterSelectRows.withChapterPassedCells(first, [11, 14, 14]);
    assert.deepEqual([next.count, next.percent, next.chestLevel, next.state], [2, 50, 2, CHAPTER_SELECT_STATE.Cleared]);
    assert.deepEqual(next.claimedIndexes, [1]);
    assert.equal(chapterSelectRows.withChapterPassedCells(next, [11, 14]), next);
    assert.equal(chapterSelectRows.withChapterPassedCells(locked, [11]), locked);
    assert.equal(first.count, 1);
});

test('★withChapterClaimedIndexes：按章节写入已领下标，过滤非法值并排序去重', () => {
    const rows = buildChapterSelectRows([1, 2], 1,
        new Map([[1, MAP], [2, MAP]]), new Map(), new Map(), 2);
    const next = withChapterClaimedIndexes(rows, 1, [4, 2, 2, 0, 9, -1]);
    assert.deepEqual(next[0].claimedIndexes, [2, 4]);
    assert.deepEqual(next[1].claimedIndexes, [], '其它章节不受影响');
    assert.equal(rows[0].claimedIndexes.length, 0, '不修改原行对象');
});

test('★normalizeChapterTitleRewardIndexList / readChapterTitleRewardGetRsp：解析后端已领列表与领取回包', () => {
    const max = CHAPTER_SELECT_CHEST_COUNT;
    assert.deepEqual(normalizeChapterTitleRewardIndexList([4, 2, 0, 5, 2, '3'], max), [2, 3, 4]);
    assert.deepEqual(normalizeChapterTitleRewardIndexList(null, max), [], '空列表按未领取处理');
    assert.deepEqual(normalizeChapterTitleRewardIndexList('bad', max), []);

    const goods = [{ resId: 18011, number: '3' }];
    assert.deepEqual(readChapterTitleRewardGetRsp({ index: 2, tlCmdGoods: goods }, max), { index: 2, goods });
    assert.deepEqual(readChapterTitleRewardGetRsp({ index: 1 }, max), { index: 1, goods: [] });
    assert.equal(readChapterTitleRewardGetRsp({ index: 0, tlCmdGoods: goods }, max), null, 'index=0 视为领取失败');
    assert.equal(readChapterTitleRewardGetRsp({ index: 5, tlCmdGoods: goods }, max), null);
    assert.equal(readChapterTitleRewardGetRsp(null, max), null);
});

interface IChapterRewardGatewayUnderTest {
    fetchClaimedIndexes(levelChapter: number, caller: object): Promise<readonly number[] | null>;
    claim(levelChapter: number, index: number, caller: object): Promise<{
        readonly index: number;
        readonly goods: readonly unknown[];
    } | null>;
}

function chapterRewardHarness(): {
    gateway: IChapterRewardGatewayUnderTest;
    calls: Array<{ name: string; body: Record<string, unknown>; caller: object; allowRetry?: boolean }>;
    respond(rsp: unknown, ok?: boolean): void;
} {
    type FakeRequest = {
        getReqMsgProtoName(): string; cmdReqMsg: Record<string, unknown>; caller: object;
        fCallback(rsp: unknown): void; allowRetry?: boolean;
    };
    const requests = loadModule('assets/script/app/territory/application/RequestTerritoryChapterRewardMsg.ts', () => ({
        RequestMsg: class {
            constructor(
                public cmdReqMsg: Record<string, unknown>,
                public caller: object,
                public fCallback: (rsp: unknown) => void,
            ) {}
        },
    }));
    const calls: Array<{ name: string; body: Record<string, unknown>; caller: object; allowRetry?: boolean }> = [];
    let nextResponse: unknown = null;
    let nextOk = true;
    const net = {
        isConnected: true,
        async send(req: FakeRequest) {
            calls.push({
                name: req.getReqMsgProtoName(),
                body: req.cmdReqMsg,
                caller: req.caller,
                allowRetry: req.allowRetry,
            });
            if (!nextOk) return false;
            req.fCallback(nextResponse);
            return true;
        },
    };
    const exports = loadModule('assets/script/app/territory/application/ChapterTitleRewardGateway.ts', (name) => {
        if (name.endsWith('/RequestGuard')) return requestGuard;
        if (name.endsWith('/Timeouts')) return { READ_TIMEOUT_MS_LONG: 1000 };
        if (name.endsWith('/GameNet')) {
            return {
                GameNet: {
                    sendRequest(make: () => unknown, options: unknown) {
                        return sendGameRequest(this.instance, make, options);
                    },
                    instance: net,
                },
            };
        }
        if (name.endsWith('/ChapterSelectRows')) return chapterSelectRows;
        if (name.endsWith('/ChapterTitleReward')) return chapterTitleReward;
        if (name === './RequestTerritoryChapterRewardMsg') return requests;
        throw new Error(`Unexpected dependency: ${name}`);
    });
    const Gateway = exports.ChapterTitleRewardGateway as new () => IChapterRewardGatewayUnderTest;
    return {
        gateway: new Gateway(),
        calls,
        respond(rsp: unknown, ok: boolean = true) { nextResponse = rsp; nextOk = ok; },
    };
}

test('★★★ChapterTitleRewardGateway：Info 发 CmdCityChapterTitleRewardInfoReqMsg，回包 indexList 解析为已领下标', async () => {
    const h = chapterRewardHarness();
    const caller = {};
    h.respond({ indexList: [4, 2, 0, 5] });
    assert.deepEqual(await h.gateway.fetchClaimedIndexes(3, caller), [2, 4]);
    assert.equal(h.calls[0].name, 'CmdCityChapterTitleRewardInfoReqMsg');
    assert.equal(h.calls[0].body.levelChapter, 3);
    assert.deepEqual(Object.keys(h.calls[0].body), ['levelChapter']);
    assert.equal(h.calls[0].caller, caller);

    h.respond({ indexList: [1, 2] }, false);
    assert.equal(await h.gateway.fetchClaimedIndexes(3, caller), null, '请求失败返回 null');
    assert.equal((await h.gateway.fetchClaimedIndexes(0, caller)), null, '非法章节不发包');
    assert.equal(h.calls.length, 2);
});

test('★★★ChapterTitleRewardGateway：Get 发 CmdCityChapterTitleRewardGetReqMsg（levelChapter + index），回包带奖励', async () => {
    const h = chapterRewardHarness();
    const caller = {};
    const goods = [{ resId: 18011, number: '3' }];
    h.respond({ index: 2, tlCmdGoods: goods });
    assert.deepEqual(await h.gateway.claim(3, 2, caller), { index: 2, goods });
    assert.equal(h.calls[0].name, 'CmdCityChapterTitleRewardGetReqMsg');
    assert.equal(h.calls[0].body.levelChapter, 3);
    assert.equal(h.calls[0].body.index, 2);
    assert.deepEqual(Object.keys(h.calls[0].body), ['levelChapter', 'index']);
    assert.equal(h.calls[0].caller, caller);
    assert.equal(h.calls[0].allowRetry, false, '领取奖励非幂等，禁止超时重发');

    h.respond({ index: 0, tlCmdGoods: goods });
    assert.equal(await h.gateway.claim(3, 2, caller), null, '后端回 index=0 视为失败');
    assert.equal(await h.gateway.claim(3, 5, caller), null, '超出档位不发包');
    assert.equal(await h.gateway.claim(3, 0, caller), null);
    assert.equal(h.calls.length, 2);
});

// ============================================================
// prefab 结构（2026-12-14 按蓝湖「选择章节(1)」效果图重做）
// ============================================================
test('ChapterSelectPanel.prefab：35 节点、layer 全 UI_2D、fileId 22 位唯一', () => {
    const data = loadPrefab();
    const nodes = data.filter((item) => item.__type__ === 'cc.Node');
    assert.equal(nodes.length, 35);
    for (const node of nodes) {
        assert.equal(node._layer, 33554432, `${node._name} 的 layer 不是 UI_2D`);
    }
    const fileIds = data
        .map((item) => item.fileId)
        .filter((value): value is string => typeof value === 'string');
    assert.equal(new Set(fileIds).size, fileIds.length, 'fileId 有重复');
    for (const fileId of fileIds) assert.equal(fileId.length, 22, `fileId 长度不是 22：${fileId}`);
});

test('ChapterSelectPanel.prefab：效果图版式的关键尺寸与层级顺序', () => {
    const data = loadPrefab();
    const size = (name: string) => {
        const transform = componentOf(data, name, 'cc.UITransform');
        const value = transform._contentSize as { width: number; height: number };
        return [value.width, value.height];
    };
    // 背景整屏铺（效果图 720×1610 的长图交给 Widget 拉伸）
    assert.deepEqual(size('ChapterSelectPanel'), [720, 1280]);
    assert.deepEqual(size('Bg'), size('ChapterSelectPanel'));
    assert.deepEqual(size('List'), [720, 1280]);
    assert.deepEqual(size('Item'), [720, 620]);
    assert.deepEqual(size('Axis'), [21, 620]);
    assert.deepEqual(size('AxisFill'), [21, 376]);
    assert.deepEqual(size('Dot'), [72, 72]);
    assert.deepEqual(size('TitleBg'), [330, 52]);
    assert.deepEqual(size('Scene'), [345, 336]);
    assert.deepEqual(size('Lock'), [57, 73]);
    assert.deepEqual(size('Card'), [507, 150]);
    assert.deepEqual(size('Track'), [324, 18]);
    assert.deepEqual(size('TrackFill'), [324, 16]);
    assert.deepEqual(size('BackBtn'), [145, 105]);

    const children = (name: string) => (data[nodeIndexOf(data, name)]._children ?? [])
        .map((ref) => data[ref.__id__]._name);
    assert.deepEqual(children('ChapterSelectPanel'), ['Bg', 'List', 'BackBtn']);
    assert.deepEqual(children('List'), ['Content']);
    assert.deepEqual(children('Content'), ['Item']);
    // 轴 → 黄轴 → 圆点 → 标题条 → 名称 → 场景图 → 卡片（后画的压在上面）
    assert.deepEqual(children('Item'),
        ['Axis', 'AxisFill', 'Dot', 'TitleBg', 'TitleLabel', 'Scene', 'Card']);
    // 光效必须排在宝箱**前面**：效果图里光是箱子背后的辉光，盖在箱子上就变成"发光贴纸"
    assert.deepEqual(children('Card').slice(0, 10), [
        'CountLabel', 'CountCaption', 'Glow1', 'Glow2', 'Glow3', 'Glow4',
        'Chest1', 'Chest2', 'Chest3', 'Chest4',
    ]);
    assert.deepEqual(children('Track'), ['TrackFill', 'TrackDot1', 'TrackDot2', 'TrackDot3', 'TrackDot4']);
});

test('ChapterSelectPanel.prefab：竖轴 / 圆点 / 卡片都对齐效果图的坐标', () => {
    const data = loadPrefab();
    const lpos = (name: string): { x: number; y: number } =>
        data[nodeIndexOf(data, name)]._lpos as { x: number; y: number };
    // 效果图：轴在 720 宽画布的 x=103..124 → 中心 -246.5；章节内容中心 +74.5
    assert.deepEqual([lpos('Axis').x, lpos('AxisFill').x, lpos('Dot').x], [-246.5, -246.5, -246.5]);
    for (const name of ['TitleBg', 'TitleLabel', 'Scene', 'Card']) {
        assert.equal(lpos(name).x, 74.5, `${name} 没对齐章节内容中线`);
    }
    // 圆点压在场景图中心（效果图里圆点与插画同一水平线）
    assert.equal(lpos('Dot').y, lpos('Scene').y);
    const axisFill = componentOf(data, 'AxisFill', 'cc.UITransform');
    assert.equal(axisFill._anchorPoint?.y, 0);
    assert.equal(lpos('AxisFill').y, -310);
    assert.equal(lpos('AxisFill').y + Number(axisFill._contentSize?.height), lpos('Dot').y);
    assert.deepEqual([lpos('TrackFill').x, lpos('TrackFill').y], [0, 0]);
    // 圆点在 Track 下，宝箱、光效和文字在 Card 下，必须换算到同一坐标系。
    for (let i = 0; i < 4; i++) {
        const dotX = lpos(`TrackDot${i + 1}`).x;
        assert.equal(dotX, -81 + i * 81);
        for (const name of ['Chest', 'Glow', 'Tier']) {
            assert.equal(lpos(`${name}${i + 1}`).x, lpos('Track').x + dotX);
        }
    }
    assert.deepEqual([lpos('Chest1').y, lpos('Track').y, lpos('Tier1').y], [36, -10, -43]);
});

test('ChapterSelectPanel.prefab：模板可在编辑器预览，装饰节点默认隐藏', () => {
    const data = loadPrefab();
    assert.equal(data[nodeIndexOf(data, 'Item')]._active, true);
    assert.equal(data[nodeIndexOf(data, 'AxisFill')]._active, false, '默认黑轴');
    assert.equal(data[nodeIndexOf(data, 'Lock')]._active, false);
    for (let i = 1; i <= 4; i++) {
        assert.equal(data[nodeIndexOf(data, `Glow${i}`)]._active, false, `Glow${i} 默认不发光`);
        const chestSprite = componentOf(data, `Chest${i}`, 'cc.Sprite');
        assert.equal(chestSprite._spriteFrame?.__uuid__,
            imageUuid('chest_off'), `Chest${i} 默认必须是关着的箱子`);
        assert.equal(chestSprite._sizeMode, 1, `Chest${i} 必须用 TRIMMED 原始尺寸，避免固定框拉伸变形`);
        const chestSize = componentOf(data, `Chest${i}`, 'cc.UITransform')._contentSize as { width: number; height: number };
        assert.deepEqual([chestSize.width, chestSize.height], [53, 48], `Chest${i} 默认尺寸应贴合 chest_off`);
    }
});

test('ChapterSelectPanel.prefab：弹窗与行脚本都挂在正确节点上', () => {
    const data = loadPrefab();
    const panelCid = scriptCid('assets/script/app/main/ChapterSelectPanel.ts.meta');
    const itemCid = scriptCid('assets/script/app/main/ChapterSelectItem.ts.meta');
    const types = (name: string) => (data[nodeIndexOf(data, name)]._components ?? [])
        .map((ref) => data[ref.__id__].__type__);
    assert.ok(types('ChapterSelectPanel').includes(panelCid), '根节点缺 ChapterSelectPanel');
    assert.ok(types('Item').includes(itemCid), 'Item 缺 ChapterSelectItem');
    assert.ok(types('BackBtn').includes('cc.Button'), '返回键缺 cc.Button');
    assert.ok(!types('Item').includes('cc.Button'), '整行按钮会拦截拖动');
    const sceneButton = componentOf(data, 'Scene', 'cc.Button');
    assert.equal(sceneButton._transition, 0);
    assert.equal(sceneButton._target, null);
    // 奖励框整框点击：Card 挂按钮，四个宝箱本身不再各自挂按钮
    assert.ok(types('Card').includes('cc.Button'), 'Card（奖励框）缺 cc.Button');
    for (let i = 1; i <= 4; i++) {
        assert.ok(!types(`Chest${i}`).includes('cc.Button'), `Chest${i} 不应再挂独立领奖按钮`);
    }
});

test('ChapterSelectPanel.prefab：@property 引用形态正确（Sprite/Label 不能存成 Node）', () => {
    const data = loadPrefab();
    const panelCid = scriptCid('assets/script/app/main/ChapterSelectPanel.ts.meta');
    const itemCid = scriptCid('assets/script/app/main/ChapterSelectItem.ts.meta');
    const vsvCid = scriptCid('assets/script/vscrollview/VScrollView.ts.meta');
    const compOf = (from: string, cid: string): PrefabObject => {
        const node = data[nodeIndexOf(data, from)];
        for (const ref of node._components ?? []) {
            const component = data[ref.__id__];
            if (component.__type__ === cid) return component;
        }
        throw new Error(`${from} 上没挂 ${cid}`);
    };
    const targetType = (value: unknown): string | undefined => {
        const ref = value as { __id__?: number } | null;
        return ref && typeof ref.__id__ === 'number' ? data[ref.__id__].__type__ : undefined;
    };

    const panel = compOf('ChapterSelectPanel', panelCid);
    assert.equal(targetType(panel.list), vsvCid, 'list 必须是 VirtualScrollView，不是 cc.Node');
    assert.equal(targetType(panel.backBtn), 'cc.Button');

    const item = compOf('Item', itemCid);
    for (const field of ['dot', 'titleBg', 'scene', 'trackFill']) {
        assert.equal(targetType(item[field]), 'cc.Sprite', `item.${field}`);
    }
    for (const field of ['dotLabel', 'titleLabel', 'countLabel', 'countCaption']) {
        assert.equal(targetType(item[field]), 'cc.Label', `item.${field}`);
    }
    assert.equal(targetType(item.lockIcon), 'cc.Node');
    assert.equal(targetType(item.panel), panelCid);
    assert.equal(data[(item.selectButton as { __id__: number }).__id__], componentOf(data, 'Scene', 'cc.Button'));
    assert.equal(targetType(item.axis), 'cc.UITransform');
    assert.equal(targetType(item.axisFill), 'cc.UITransform');
    for (const list of ['chestSprites', 'chestGlows', 'trackDots', 'tierLabels']) {
        const value = item[list] as Array<{ __id__: number }>;
        assert.equal(value.length, 4, `${list} 必须正好 4 个`);
    }
    assert.equal(item.chestButtons, undefined, '宝箱按钮数组已下线，改由奖励框整框点击');
    const rewardBoxButton = item.rewardBoxButton as { __id__: number };
    const cardButton = componentOf(data, 'Card', 'cc.Button');
    assert.equal(data[rewardBoxButton.__id__], cardButton, 'rewardBoxButton 要指向 Card 上的 cc.Button');
    assert.equal(cardButton._transition, 0, '奖励框按钮不用过渡态');
    assert.equal(cardButton._target, null, '奖励框按钮 target 必须为 null');
    const frameFields = ['dotOnFrame', 'dotOffFrame', 'chestOnFrame', 'chestOffFrame',
        'trackDotOnFrame', 'trackDotOffFrame'];
    for (const field of frameFields) {
        const value = item[field] as { __uuid__?: string } | null;
        assert.ok(value && typeof value.__uuid__ === 'string' && value.__uuid__.includes('@f9941'),
            `item.${field} 不是 SpriteFrame 引用`);
    }
    const scenes = item.chapterScenes as Array<{ __uuid__?: string }>;
    const chapters = JSON.parse(readFileSync(path.join(ROOT, 'assets/remoteRef/chapterName.json'), 'utf8')) as {
        k: string[];
        v: Array<Array<string | number>>;
    };
    const idColumn = chapters.k.indexOf('chapterId');
    assert.ok(idColumn >= 0);
    for (const row of chapters.v) {
        const id = Number(row[idColumn]);
        const name = `chapter_${String(id).padStart(2, '0')}`;
        assert.equal(scenes[id - 1]?.__uuid__, imageUuid(name), name);
    }
    assert.equal(new Set(scenes.map(frame => frame.__uuid__)).size, scenes.length);
});

test('ChapterSelectPanel.prefab：List 是虚拟列表（NODE 模式、模板取自 Content 第一个子节点）', () => {
    const data = loadPrefab();
    const vsvCid = scriptCid('assets/script/vscrollview/VScrollView.ts.meta');
    const list = data[nodeIndexOf(data, 'List')];
    const types = (list._components ?? []).map((ref) => data[ref.__id__].__type__);
    assert.ok(types.includes(vsvCid), 'List 没挂 VirtualScrollView');
    assert.ok(types.includes('cc.Mask'), 'List 缺 Mask（整屏裁切）');
    const view = componentOf(data, 'List', vsvCid);
    const native = componentOf(data, 'List', 'cc.ScrollView');
    assert.equal(data[(view.nativeScrollView as { __id__: number }).__id__], native, '虚拟列表必须交由原生组件驱动');
    assert.deepEqual(native._content, view.content);
    assert.equal(native.vertical, true);
    assert.equal(native.horizontal, false);
    assert.equal(native.cancelInnerEvents, true, '从插画起拖时必须取消按钮点击');
    assert.equal(view.useVirtualList, true);
    assert.equal(view.direction, 0, 'VERTICAL');
    assert.equal(view.itemCreationMode, 0, 'NODE 模式');
    assert.equal(view.itemNode, null);
    assert.equal(view.itemPrefab, null);
    assert.equal(view.gridCount, 1);
    assert.equal(view.spacing, 0);
    assert.equal(view.headerSpacing, 24);
    assert.equal(view.footerSpacing, 0);
    assert.equal(view.enableMouseWheel, false, '滚轮由原生 ScrollView 处理');
    assert.equal(view.useDynamicSize, false, '行高固定，走等大小模式');

    const content = view.content as { __id__: number } | null;
    assert.ok(content && typeof content.__id__ === 'number', 'content 没绑');
    assert.equal(data[content.__id__]._name, 'Content');
});

test('ChapterSelectPanel.prefab：Content 不许挂 cc.Layout（会每帧覆盖虚拟列表坐标）', () => {
    const data = loadPrefab();
    const content = data[nodeIndexOf(data, 'Content')];
    const types = (content._components ?? []).map((ref) => data[ref.__id__].__type__);
    assert.ok(!types.includes('cc.Layout'));
    const children = (content._children ?? []).map((ref) => data[ref.__id__]._name);
    assert.deepEqual(children, ['Item']);
});

test('ChapterSelectPanel 接线：打开拉 Info、点奖励框一次领完该章可领档位、统一飘奖', () => {
    const panel = readFileSync(path.join(ROOT, 'assets/script/app/main/ChapterSelectPanel.ts'), 'utf8');
    assert.ok(panel.includes('fetchClaimedIndexes'), '打开面板要查已领档位');
    assert.ok(panel.includes('const indexes = chapterClaimableIndexes(row.chestLevel, row.claimedIndexes)'),
        '奖励框一次领取要取该章全部可领档位');
    assert.ok(panel.includes('for (let i = 0; i < indexes.length; i++)'), '多档可领要逐档领取');
    assert.ok(panel.includes('this.rewards.claim(chapterId, indexes[i], this)'), '逐档调 Get 领取');
    assert.ok(panel.includes('showRewardQueued(goods)'), '全部领完后一次性展示奖励');
    assert.ok(panel.includes('item.onClaim = this.claimAllRewards'), '奖励框点击要回到面板');
    const item = readFileSync(path.join(ROOT, 'assets/script/app/main/ChapterSelectItem.ts'), 'utf8');
    assert.ok(item.includes('Button.EventType.CLICK, this.claimRewardBox'), '奖励框按钮必须在 onLoad 绑具名点击方法');
    assert.ok(item.includes('this.rewardBoxButton.interactable = !pending'),
        '整框按钮仅在可领且未在领奖时可点');
    assert.ok(item.includes('chapterClaimableIndexes(level, row.claimedIndexes).length > 0'),
        '无任何可领档位时奖励框不可点');
    assert.ok(item.includes('this.chestGlows[i].active = chapterChestClaimable(level, row.claimedIndexes, index)'),
        '已达成且未领的档位才发光，已领取的奖励 icon 无背景光');
    assert.ok(item.includes('const claimed = row.claimedIndexes.includes(index)'),
        '宝箱开/关按是否已领取判定');
    assert.ok(item.includes('this.chestSprites[i].spriteFrame = claimed ? this.chestOnFrame : this.chestOffFrame'),
        '仅领取后显示开箱，可领取状态仍显示关箱');
});
