/**
 * 领地章节加载：「取消」不是「失败」（2026-12-15）。
 *
 * 现象（用户截图）：退出主页面时控制台一条红字
 *
 * ```
 * [TerritoryModel] 领地数据加载失败 ResourceLoadCancelledError: 资源加载已取消
 *     at ... TerritoryEntry.dispose → ResourceScope.dispose → ResourceLoadQueue.cancel
 * ```
 *
 * 机制：`TerritoryEntry` 退出时先释放页面作用域，在途的章节美术 / 地图 JSON 被
 * `ResourceLoadQueue` 以「取消」拒绝；`loadChapter` 的 catch 认不出这是收尾，既报红又准备
 * 弹「请检查关卡与怪物卡牌配置」。
 *
 * 三条判据：
 * 1. 取消（页面走了）⇒ 不报错、不弹提示；
 * 2. 被新章取代的迟到结果 ⇒ 同样不报（它已经不属于当前画面）；
 * 3. **真失败照旧**报红 + 弹提示 —— 消噪不能把真故障一起吞掉。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    TerritoryModel,
    TerritoryModelOutput,
    type ITerritoryCellGateway,
    type ITerritoryChapterStore,
} from '../assets/script/app/territory/application/TerritoryModel';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import { ResourceLoadCancelledError } from '../assets/script/core/asset/ResourceLoadQueue';

const flush = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });

/** 章节加载链路上只用得到这两个端口，其余成员在取消路径上不会被碰。 */
const GATEWAY = { clear(): void {} } as unknown as ITerritoryCellGateway;
const STORE = {} as unknown as ITerritoryChapterStore;

function sample(load: () => Promise<null>) {
    const tips: string[] = [];
    const model = new TerritoryModel({
        loader: { load },
        gateway: GATEWAY,
        store: STORE,
        availableChapters: [1],
        selectedChapter: 1,
        walletSeed: () => ({ silver: 0, stamina: 0 }),
        readServerWallet: () => null,
    });
    model.onOutput((output) => {
        if (output.kind === TerritoryModelOutput.Tip) tips.push(output.payload.text);
    });
    return { model, tips };
}

/** 接管 `console.error`：断言期间只关心领地加载这条红字。 */
async function captureErrorLog(run: () => Promise<void>): Promise<unknown[][]> {
    const original = console.error;
    const logged: unknown[][] = [];
    console.error = (...args: unknown[]) => { logged.push(args); };
    try {
        await run();
    } finally {
        console.error = original;
    }
    return logged;
}

test('★★★页面退出把在途加载判成取消：不报红、不弹「检查关卡与怪物卡牌配置」', async () => {
    const logged = await captureErrorLog(async () => {
        const { model, tips } = sample(() => Promise.reject(new ResourceLoadCancelledError()));
        model.start();
        await flush();
        assert.deepEqual(tips, [], '退页面时弹「加载失败」比控制台红字更糟：玩家会以为配置坏了');
        model.dispose();
    });
    assert.deepEqual(logged, [], '取消是收尾，不许按加载失败记一条 error');
});

test('★★★被新章取代的迟到结果：失败也不报（已经不属于当前画面）', async () => {
    let reject: (error: unknown) => void = () => {};
    const logged = await captureErrorLog(async () => {
        const { model, tips } = sample(() => new Promise<null>((_resolve, no) => { reject = no; }));
        model.start();
        model.dispose();
        reject(new ResourceLoadCancelledError());
        await flush();
        assert.deepEqual(tips, []);
    });
    assert.deepEqual(logged, []);
});

test('★★★真失败照旧报红 + 提示：消噪不能把真故障一起吞掉', async () => {
    const failure = new Error('offline');
    const tips: string[] = [];
    const logged = await captureErrorLog(async () => {
        const sampled = sample(() => Promise.reject(failure));
        sampled.model.start();
        await flush();
        tips.push(...sampled.tips);
        sampled.model.dispose();
    });
    assert.equal(logged.length, 1, '地图 JSON / 美术真拉不到时必须留痕，否则页面空白且零报错');
    assert.equal(logged[0][0], '[TerritoryModel] 领地数据加载失败');
    assert.equal(logged[0][1], failure);
    assert.deepEqual(tips, [TERRITORY_TEXTS.loadFailed]);
});