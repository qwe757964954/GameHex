import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface MockRequest {
    kind: 'list' | 'read' | 'delete' | 'take';
    params: any;
    caller: any;
    fCallback?: (rsp: any) => void;
    resolve?: (status: string) => void;
    done: boolean;
}

function loadMailRepository() {
    const requests: MockRequest[] = [];
    const shownRewards: any[] = [];
    const cache = new Map<string, any>();

    const requestClasses: Record<string, any> = {};
    for (const [name, kind] of [
        ['RequestMailList', 'list'],
        ['RequestMailRead', 'read'],
        ['RequestMailDelete', 'delete'],
        ['RequestMailTakeReward', 'take'],
    ] as const) {
        requestClasses[name] = class {
            kind = kind;
            params: any;
            caller: any;
            fCallback?: (rsp: any) => void;
            constructor(params: any, caller: any, cb?: (rsp: any) => void) {
                this.params = params;
                this.caller = caller;
                this.fCallback = cb;
            }
        };
    }

    const overrides: Record<string, any> = {
        '/FW': { FW: { ShowReward: (list: any) => { shownRewards.push(list); } } },
        '/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [] } } },
        '/GameNet': {
            GameNet: {
                sendRequest(make: () => MockRequest) {
                    const req = make() as MockRequest & { resolve?: (status: string) => void };
                    req.done = false;
                    requests.push(req);
                    return new Promise<string>((resolved) => { req.resolve = resolved; });
                },
            },
        },
        '/RequestMailMsg': requestClasses,
        '/ResTypes': { parseItemRows: () => new Map(), parseRolePropertyRows: () => new Map() },
    };

    function load(absPath: string): any {
        const cached = cache.get(absPath);
        if (cached) return cached;
        const exports: any = {};
        cache.set(absPath, exports);
        const code = ts.transpileModule(readFileSync(absPath, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText;
        const context = {
            exports,
            console,
            require(name: string) {
                for (const [suffix, value] of Object.entries(overrides)) {
                    if (name.endsWith(suffix)) return value;
                }
                if (!name.startsWith('.')) throw new Error(`unexpected dependency: ${name}`);
                const target = resolve(dirname(absPath), name);
                return load(target.endsWith('.ts') ? target : `${target}.ts`);
            },
        };
        runInNewContext(code, context);
        return exports;
    }

    const mod = load(resolve(ROOT, 'assets/script/app/mail/MailRepository.ts'));
    const flush = () => new Promise<void>((resolved) => setImmediate(resolved));
    const pending = (kind: MockRequest['kind']) => requests.find((req) => req.kind === kind && !req.done);
    async function finish(req: MockRequest | undefined, rsp?: any, status = 'ok'): Promise<void> {
        assert.ok(req, '缺少待完成的请求');
        assert.equal(req.done, false, '请求已结束');
        req.done = true;
        if (status === 'ok') req.fCallback?.(rsp);
        req.resolve?.(status);
        await flush();
    }
    return { mod, requests, shownRewards, flush, pending, finish };
}

const SIMPLE_ROWS = [
    { id: '2', read: true, take: true, sendTime: 100, title: '旧' },
    { id: '1', read: false, take: false, sendTime: 200, title: '新' },
];

test('MailRepository 首次 load 拉列表并排序；首次失败带 listStatus 且下次 load 重试', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();

    const first = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: SIMPLE_ROWS });
    const snapshot = await first;
    assert.equal(snapshot.listStatus, 'ok');
    assert.deepEqual(Array.from(snapshot.rows, (row: any) => row.id), ['1', '2']);

    const offlineRepo = new h.mod.RuntimeMailRepository();
    const offlineLoad = offlineRepo.load();
    await h.flush();
    await h.finish(h.pending('list'), undefined, 'offline');
    const offlineSnap = await offlineLoad;
    assert.equal(offlineSnap.listStatus, 'offline');
    assert.equal(offlineSnap.rows.length, 0);

    const retryLoad = offlineRepo.load();
    await h.flush();
    const retry = h.pending('list');
    assert.ok(retry, '首次失败后 fetched 仍为 false，下次 load 必须重新拉列表');
    await h.finish(retry, { tlCmdMailSimple: [] });
    assert.equal((await retryLoad).listStatus, 'ok');
});

test('MailRepository takeRewards 成功立即更新本地快照，后台刷新不绑定调用方页面', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();
    const initial = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: [{ id: '11', read: false, take: false, sendTime: 100, title: 'a' }] });
    await initial;

    const page = { destroyed: false };
    const takePromise = repo.takeRewards(['11'], page);
    await h.flush();
    await h.finish(h.pending('take'), { tlReward: [{ resId: 10001, number: 1, quality: 2 }] });
    const outcome = await takePromise;
    assert.equal(outcome.result, 'ok');
    assert.equal(outcome.rewards.length, 1);
    assert.equal(h.shownRewards.length, 1);

    const background = h.pending('list');
    assert.ok(background, '成功后应后台拉一次最新列表');
    assert.equal(background.caller, undefined, '后台刷新不得绑定会关闭的页面 caller');

    const snapshot = await repo.load();
    assert.equal(snapshot.rows[0].take, true, '不等后台回包，快照里就应已领取');
    await h.finish(background, { tlCmdMailSimple: [{ id: '11', read: false, take: true, sendTime: 100, title: 'a' }] });
    assert.equal((await repo.load()).rows[0].take, true);
});

test('MailRepository takeRewards 失败不改本地快照', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();
    const initial = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: [{ id: '11', read: false, take: false, sendTime: 100, title: 'a' }] });
    await initial;

    const takePromise = repo.takeRewards(['11']);
    await h.flush();
    await h.finish(h.pending('take'), undefined, 'offline');
    const outcome = await takePromise;
    assert.equal(outcome.result, 'offline');
    assert.equal(outcome.rewards.length, 0);
    assert.equal((await repo.load()).rows[0].take, false);
});

test('MailRepository deleteMails 成功本地删行，后台刷新不绑定调用方页面', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();
    const initial = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: SIMPLE_ROWS });
    await initial;

    const deletePromise = repo.deleteMails(['2'], { destroyed: false });
    await h.flush();
    await h.finish(h.pending('delete'));
    assert.equal(await deletePromise, 'ok');
    const background = h.pending('list');
    assert.ok(background);
    assert.equal(background.caller, undefined);
    assert.deepEqual(Array.from((await repo.load()).rows, (row: any) => row.id), ['1']);
    await h.finish(background, { tlCmdMailSimple: [SIMPLE_ROWS[1]] });
});

test('MailRepository resetSession 清空快照并让下次 load 重新拉列表', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();
    const initial = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: SIMPLE_ROWS });
    await initial;

    repo.resetSession();
    const next = repo.load();
    await h.flush();
    const relist = h.pending('list');
    assert.ok(relist, 'resetSession 后 load 应重新拉列表');
    await h.finish(relist, { tlCmdMailSimple: [{ id: '99', read: false, take: false, sendTime: 1, title: 'b' }] });
    assert.deepEqual(Array.from((await next).rows, (row: any) => row.id), ['99']);
});

test('MailRepository readMail 保留三态，成功时标记已读', async () => {
    const h = loadMailRepository();
    const repo = new h.mod.RuntimeMailRepository();
    const initial = repo.load();
    await h.flush();
    await h.finish(h.pending('list'), { tlCmdMailSimple: [{ id: '11', read: false, take: false, sendTime: 100, title: 'a' }] });
    await initial;

    const readPromise = repo.readMail('11');
    await h.flush();
    await h.finish(h.pending('read'), {
        cmdMail: { id: '11', title: 't', content: 'c<br/>d', read: false, take: false, sendTime: 5, cmdGoodsList: { tlCmdGoods: [] } },
    });
    const outcome = await readPromise;
    assert.equal(outcome.result, 'ok');
    assert.equal(outcome.detail.id, '11');
    assert.equal((await repo.load()).rows[0].read, true);

    const failPromise = repo.readMail('11');
    await h.flush();
    await h.finish(h.pending('read'), undefined, 'offline');
    const failed = await failPromise;
    assert.equal(failed.result, 'offline');
    assert.equal(failed.detail, null);
});