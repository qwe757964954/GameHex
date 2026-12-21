/**
 * 占城章节信息 `ChapterInfo.selectChapter` 接线：
 *
 * 需求原文：*「selectChapter 首次登录进来返回到对应的章节」*，
 * 后续口径：*「本地「上次章节」冗余的代码要去掉」*。
 *
 * 口径：
 * 1. 普通登录按服务端 `selectChapter` 进章，战斗返回可单次指定出战章；
 * 2. 本地 `TerritorySaveStore.loadLastChapter / saveLastChapter` 与 storage key 已删除，不再维护「上次章节」；
 * 3. 服务端给 0 / 非法 / 不可切的章节 → 从第一个可切章节开始（至少第 1 章），不能把玩家卡在空地图。
 *
 * `TerritoryChapterInfoRepository` 经 `cc` / `GameNet`，Node 里不能直接 import，
 * 因此走 `loadTsModule` 沙箱跑真源码；纯归一函数在 model 层，直接 import 做行为测试。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveInitialTerritoryChapter } from '../assets/script/app/territory/application/TerritoryModel';
import { normalizeChapterInfo, resolveSelectedChapter } from '../assets/script/app/territory/model/TerritoryChapterInfo';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { loadTsModule } from './helpers/cc-sandbox';
import { readSource } from './helpers/source-text';
import { createHarness, flush } from './helpers/territory-presenter-fixture';

interface IChapterInfoShape {
    readonly idleTime?: number;
    readonly chapters?: readonly number[];
    readonly selectChapter?: number;
}

interface IChapterInfoRepositoryStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

interface IChapterInfoRepository {
    bindOwner(roleId: string, serverId: string): void;
    refresh(): Promise<void>;
    subscribe(listener: () => void): () => void;
    applyIdleTime(seconds: number): void;
    readonly current: { idleTime: number; chapters: readonly number[]; selectChapter: number } | null;
    readonly selectedChapter: number;
}

interface IChapterInfoRepositoryClass {
    readonly instance: IChapterInfoRepository;
    create(storage: IChapterInfoRepositoryStorage, gateway?: {
        request(): Promise<unknown>;
        subscribe(listener: (info: unknown) => void): () => void;
    }): IChapterInfoRepository;
}

/** 在沙箱里跑真 `TerritoryChapterInfoRepository`，桩掉 cc / 网络。 */
function loadChapterInfoRepository(response: IChapterInfoShape, options: { readonly deferRefresh?: boolean } = {}) {
    const storage = new Map<string, string>();
    let reply: unknown = { info: { idleTime: 0, chapters: [1], ...response } };
    const hooks: {
        pending: (() => void) | null;
        bro: ((msg: unknown) => void) | null;
    } = { pending: null, bro: null };
    class RequestCityChapterInfo {
        readonly callback: (rsp: unknown) => void;
        constructor(_payload: unknown, _caller: unknown, callback: (rsp: unknown) => void) {
            this.callback = callback;
        }
    }
    const adapterLoaded = loadTsModule<{
        GameNetTerritoryChapterInfoGateway: new () => {
            request(): Promise<unknown>;
            subscribe(listener: (info: unknown) => void): () => void;
        };
    }>(
        'assets/script/app/territory/application/TerritoryChapterInfoGateway.ts', {
            modules: {
                '/GameNet': { GameNet: {
                    instance: {
                        addEvent(name: string, _caller: unknown, listener: (msg: unknown) => void) {
                            if (name === 'CmdCityChapterInfoBroMsg') hooks.bro = listener;
                        },
                        removeEvent() {},
                    },
                    sendRequest: async (make: () => RequestCityChapterInfo) => {
                        const request = make();
                        if (options.deferRefresh) {
                            await new Promise<void>((resolve) => {
                                hooks.pending = () => {
                                    request.callback(reply);
                                    resolve();
                                };
                            });
                        } else {
                            request.callback(reply);
                        }
                        return 'ok';
                    },
                } },
                '/RequestTerritoryChapterInfoMsg': { RequestCityChapterInfo },
                '/TerritoryChapterInfo': { normalizeChapterInfo, resolveSelectedChapter },
                '/Timeouts': { READ_TIMEOUT_MS_LONG: 5000 },
                '/RequestGuard': {
                    NetRequestStatus: { Ok: 'ok', Offline: 'offline', Failed: 'failed' },
                },
            },
        });
    assert.deepEqual(adapterLoaded.unresolved, [], '网关适配器桩表必须完整');
    const loaded = loadTsModule<{
        TerritoryChapterInfoRepository: IChapterInfoRepositoryClass;
        configureTerritoryChapterInfoStorage(factory: () => IChapterInfoRepositoryStorage): void;
        configureTerritoryChapterInfoGateway(factory: () => unknown): void;
    }>(
        'assets/script/app/territory/application/TerritoryChapterInfoRepository.ts', {
            modules: {
                '/TerritoryChapterInfo': { normalizeChapterInfo, resolveSelectedChapter },
            },
        });
    assert.deepEqual(loaded.unresolved, [], '仓储桩表必须完整，漏桩会在用例里变成静默 undefined');
    loaded.exports.configureTerritoryChapterInfoStorage(() => ({
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
    }));
    loaded.exports.configureTerritoryChapterInfoGateway(() =>
        new adapterLoaded.exports.GameNetTerritoryChapterInfoGateway());
    return {
        repository: loaded.exports.TerritoryChapterInfoRepository.instance,
        repositoryClass: loaded.exports.TerritoryChapterInfoRepository,
        storage,
        reply(payload: IChapterInfoShape) { reply = { info: { idleTime: 0, chapters: [1], ...payload } }; },
        resolvePending() {
            const pending = hooks.pending;
            hooks.pending = null;
            pending?.();
        },
        fireBro(payload: IChapterInfoShape) {
            hooks.bro?.({ info: { idleTime: 0, chapters: [1], ...payload } });
        },
    };
}

test('★★★旧服 ChapterInfo 缺 selectChapter 不再抛 ProtocolError（向后兼容）', () => {
    const ChapterInfo = protobufRoot.com.xkhy.tafang.cmd.ChapterInfo;
    // 模拟还在跑旧协议的服：ChapterInfo 只有 idleTime + chapters。
    const buffer = ChapterInfo.encode({ idleTime: 123, chapters: [1, 2] }).finish();
    const decoded = ChapterInfo.decode(buffer);
    assert.equal(decoded.idleTime, 123);
    assert.deepEqual(Array.from(decoded.chapters ?? []), [1, 2]);
    assert.equal(decoded.selectChapter, 0, '缺省按 0，Repo 回落可切首章');
});

test('★★★章节只认服务端 selectChapter：登录进来回到对应章节，且每次进页都跟最新快照', async () => {
    const h = loadChapterInfoRepository({ idleTime: 100, chapters: [1, 2, 3], selectChapter: 2 });
    h.repository.bindOwner('role-1', 'server-1');
    await h.repository.refresh();

    assert.equal(h.repository.current?.selectChapter, 2, '快照要保留服务端字段');
    assert.equal(h.repository.selectedChapter, 2, '登录进来读到第 2 章');
    assert.equal(h.repository.selectedChapter, 2, '没有一次性消费：重复进页仍读服务端快照');

    // 服务端随后改选第 3 章（Bro / 重拉）⇒ 下一次进页直接跟上。
    h.reply({ chapters: [1, 2, 3], selectChapter: 3 });
    await h.repository.refresh();
    assert.equal(h.repository.selectedChapter, 3);
});

test('★★★服务端章节不可切 / 非法 ⇒ selectedChapter 返回 0，由模型回落第一个可切章节', async () => {
    const h = loadChapterInfoRepository({ chapters: [1, 2], selectChapter: 9 });
    h.repository.bindOwner('role-1', 'server-1');
    await h.repository.refresh();

    assert.equal(h.repository.selectedChapter, 0, '9 不在可切集合里');
    assert.equal(resolveInitialTerritoryChapter(h.repository.selectedChapter, h.repository.current!.chapters), 1,
        '非法值必须回落第 1 章，不能把玩家卡在空地图');

    h.reply({ chapters: [1, 2], selectChapter: 2 });
    await h.repository.refresh();
    assert.equal(h.repository.selectedChapter, 2, '晚到的合法值下一次进页直接生效');
});

test('★★领奖写回 idleTime 时 selectChapter 跟着保留', async () => {
    const h = loadChapterInfoRepository({ idleTime: 10, chapters: [1, 2, 3], selectChapter: 3 });
    h.repository.bindOwner('role-1', 'server-1');
    await h.repository.refresh();
    h.repository.applyIdleTime(999);

    assert.equal(h.repository.current?.idleTime, 999);
    assert.equal(h.repository.current?.selectChapter, 3, '写回挂机起点不能把选择章节冲成 0');
    const values = Array.from(h.storage.values());
    assert.equal(values.length, 1, '每次落盘都是整包覆盖，只留一条快照');
    assert.equal(JSON.parse(values[0]).selectChapter, 3, '落盘快照同样带 selectChapter');
});

test('★无服务端快照时领奖不伪造 chapters，也不落盘（后端为准，不做本地补数据）', () => {
    const h = loadChapterInfoRepository({});
    h.repository.bindOwner('role-1', 'server-1');
    h.repository.applyIdleTime(999);

    assert.equal(h.repository.current, null, '没有 ChapterInfo 回包就不产生账号快照');
    assert.equal(h.storage.size, 0, '[1] 不是服务端事实，不能落盘成账号章节');
});

test('★bindOwner 先从本地快照恢复（重装 / 冷启动先渲染，再等后台刷新）', () => {
    const h = loadChapterInfoRepository({});
    h.storage.set('territory.chapterInfo.v1.server:server-1:role:role-1:',
        JSON.stringify({ idleTime: 42, chapters: [1, 2], selectChapter: 2 }));
    h.repository.bindOwner('role-1', 'server-1');

    assert.equal(h.repository.current?.idleTime, 42);
    assert.equal(h.repository.selectedChapter, 2, '重装后先按本地快照回到原章');
});

test('★章节集合变化通知监听者：刷新与 Bro 都会通知，idleTime 写回不打扰', async () => {
    const h = loadChapterInfoRepository({ idleTime: 1, chapters: [1, 2], selectChapter: 2 });
    const events: number[] = [];
    const stop = h.repository.subscribe(() => events.push(h.repository.current!.chapters.length));
    h.repository.bindOwner('role-1', 'server-1');
    await h.repository.refresh();
    assert.deepEqual(events, [2], '首次快照写入通知一次');
    h.repository.applyIdleTime(99);
    assert.deepEqual(events, [2], '只改挂机时间不触发章节变更');
    h.fireBro({ idleTime: 1, chapters: [1, 2, 3], selectChapter: 2 });
    assert.deepEqual(events, [2, 3], 'Bro 解锁新章要通知模型更新可切章节');
    stop();
    h.fireBro({ idleTime: 1, chapters: [1, 2, 3, 4], selectChapter: 2 });
    assert.deepEqual(events, [2, 3], '取消订阅后不再通知');
});

test('★Bro 整包覆盖：新章节集合与选择章节直接替换，不并集', async () => {
    const h = loadChapterInfoRepository({ idleTime: 1, chapters: [1], selectChapter: 1 });
    h.repository.bindOwner('role-1', 'server-1');
    await h.repository.refresh();

    h.fireBro({ idleTime: 9, chapters: [1, 2], selectChapter: 2 });

    assert.equal(h.repository.current?.idleTime, 9);
    assert.deepEqual(h.repository.current?.chapters, [1, 2]);
    assert.equal(h.repository.selectedChapter, 2);
});

test('★切账号后在途 refresh 回包作废，不写进新账号快照', async () => {
    const h = loadChapterInfoRepository({ idleTime: 7, chapters: [1, 2], selectChapter: 2 },
        { deferRefresh: true });
    h.repository.bindOwner('role-A', 'server-1');
    const refreshA = h.repository.refresh();
    h.repository.bindOwner('role-B', 'server-1');
    h.resolvePending();
    await refreshA;

    assert.equal(h.repository.current, null, 'A 的回包不能落到 B 的内存快照');
    assert.equal(h.storage.size, 0, 'A 的数据不能写进 B 的命名空间');
});

test('★仓储端口在纯模型层，仓储模块不依赖具体存储适配器与 cc', () => {
    const source = readSource('assets/script/app/territory/application/TerritoryChapterInfoRepository.ts');
    assert.doesNotMatch(source, /TerritorySaveStoreAdapter/, '仓储模块不能 import 具体存储适配器');
    assert.doesNotMatch(source, /from ['"]cc['"]/, '仓储模块加载链不能依赖引擎层 cc');
    const port = readSource('assets/script/app/territory/model/TerritoryChapterInfo.ts');
    assert.match(port, /export interface ITerritoryChapterInfoStorage/, '存储端口定义在纯模型模块');
});

test('★仓储存储通过注入适配器读写快照，不直接依赖 cc.sys', async () => {
    const h = loadChapterInfoRepository({});
    const injected = new Map<string, string>();
    const repository = h.repositoryClass.create({
        getItem: (key: string) => injected.get(key) ?? null,
        setItem: (key: string, value: string) => { injected.set(key, value); },
    }, {
        request: async () => normalizeChapterInfo({ idleTime: 0, chapters: [1], selectChapter: 0 }),
        subscribe: () => () => {},
    });
    repository.bindOwner('role-1', 'server-1');
    await repository.refresh();
    assert.equal(repository.current?.chapters.length, 1);
    assert.equal(injected.size, 1, '快照必须写到注入的存储适配器');
    assert.equal(h.storage.size, 0, '默认单例的存储不应被独立注入实例污染');
});

test('★normalizeChapterInfo：selectChapter 只收正整数，缺失 / 非法归 0', () => {
    assert.deepEqual(
        normalizeChapterInfo({ idleTime: 5, chapters: [3, 1, 2, 2, 0, -1], selectChapter: 2 }),
        { idleTime: 5, chapters: [1, 2, 3], selectChapter: 2 },
    );
    assert.equal(normalizeChapterInfo({ chapters: [1] })?.selectChapter, 0, '旧包缺字段');
    assert.equal(normalizeChapterInfo({ selectChapter: -3 })?.selectChapter, 0);
    assert.equal(normalizeChapterInfo({ selectChapter: 'x' })?.selectChapter, 0);
    assert.equal(normalizeChapterInfo({ selectChapter: 2.5 })?.selectChapter, 0, '非整数不接受');
    assert.equal(normalizeChapterInfo(null), null);
    assert.equal(normalizeChapterInfo('not-an-object'), null);
    assert.equal(normalizeChapterInfo({}), null, '空对象不能造出全零假快照');
});

test('★resolveSelectedChapter：只认可切集合里的章节', () => {
    assert.equal(resolveSelectedChapter(2, [1, 2, 3]), 2);
    assert.equal(resolveSelectedChapter(9, [1, 2, 3]), 0);
    assert.equal(resolveSelectedChapter(0, [1, 2, 3]), 0);
});

test('★resolveInitialTerritoryChapter：服务端章节优先，非法 / 缺省回落第一个可切章节', () => {
    assert.equal(resolveInitialTerritoryChapter(2, [1, 2, 3]), 2);
    assert.equal(resolveInitialTerritoryChapter(0, [1, 2, 3]), 1);
    assert.equal(resolveInitialTerritoryChapter(9, [1, 2, 3]), 1);
    assert.equal(resolveInitialTerritoryChapter(undefined, [2, 3]), 2);
    assert.equal(resolveInitialTerritoryChapter(undefined, []), 1);
});

test('★模型按 selectedChapter 起始并真的加载该章（而不是只改显示）', async () => {
    const h = createHarness({ chapters: [1, 2, 3], selectedChapter: 2 });
    assert.equal(h.presenter.state.chapterId, 2, '构造时就落在服务端章节');
    h.presenter.start();
    await flush();
    assert.deepEqual(h.loaderCalls, [2], 'start 加载的必须是第 2 章，不能只改 HUD');
});

test('入口使用本次战斗返回章或服务端选择，不另存本地「上次章节」', () => {
    const entry = readSource('assets/script/app/territory/application/TerritoryEntry.ts');
    assert.match(entry, /resolveSelectedChapter\(battleReturnChapterId, chapters\) \|\| repository\.selectedChapter/);
    assert.match(entry, /createModel\(this\.resources, cells, \(\) => repository\.availableChapters, selectedChapter, repository\)/);
    assert.match(entry, /refreshAvailableChapters: \(\) => chapterInfo\.refresh\(\)/);
    assert.match(entry, /subscribeAvailableChapters: \(listener\) => chapterInfo\.subscribe\(listener\)/);

    const sources = [
        entry,
        readSource('assets/script/app/territory/application/TerritoryModel.ts'),
        readSource('assets/script/app/territory/application/TerritorySaveStoreAdapter.ts'),
        readSource('assets/script/app/territory/model/TerritorySaveStore.ts'),
        readSource('assets/script/app/territory/model/TerritoryTexts.ts'),
    ];
    for (const source of sources) {
        assert.doesNotMatch(source, /loadLastChapter|saveLastChapter|TERRITORY_LAST_CHAPTER_KEY/,
            '本地「上次章节」的读写与 storage key 必须全部删除');
    }
});
