import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { ShowRewardQueue, type IShowRewardRequest } from '../assets/script/app/showReward/ShowRewardQueue';

test('奖励弹窗队列按序依次展示，空奖励不入队', () => {
    const opened: IShowRewardRequest[] = [];
    const dones: Array<() => void> = [];
    const queue = new ShowRewardQueue({
        open(request, onDone) {
            opened.push(request);
            dones.push(onDone);
        },
    });
    queue.enqueue({ goods: [], isGold: false });
    assert.equal(opened.length, 0);
    queue.enqueue({ goods: [{ resId: 1, number: 2 }], isGold: false });
    queue.enqueue({ goods: [{ resId: 3, number: 4 }], isGold: true, soundKey: 'reward_sfx' });
    assert.equal(opened.length, 1);
    assert.equal(opened[0].goods.length, 1);
    assert.equal(opened[1], undefined);
    dones[0]();
    assert.equal(opened.length, 2);
    assert.equal(opened[1].isGold, true);
    assert.equal(opened[1].soundKey, 'reward_sfx');
    dones[0]();
    assert.equal(opened.length, 2, '重复完成回调不能重复推进队列');
    dones[1]();
    queue.enqueue({ goods: [{ resId: 5, number: 6 }], isGold: false });
    assert.equal(opened.length, 3);
});

test('奖励弹窗队列忽略旧请求的迟到完成回调', () => {
    const dones: Array<() => void> = [];
    const queue = new ShowRewardQueue({
        open(_request, onDone) {
            dones.push(onDone);
        },
    });
    queue.enqueue({ goods: [{ resId: 1, number: 1 }], isGold: false });
    queue.enqueue({ goods: [{ resId: 2, number: 2 }], isGold: false });
    queue.enqueue({ goods: [{ resId: 3, number: 3 }], isGold: false });
    dones[0]();
    assert.equal(dones.length, 2);
    dones[0]();
    assert.equal(dones.length, 2, '旧请求的迟到回调不能提前放行下一批');
    dones[1]();
    assert.equal(dones.length, 3);
});

test('奖励弹窗启动器统一允许叠开并在关闭或打开失败后排空队列', async () => {
    const opened: Array<{ allowMultiple?: boolean; userData: { goods?: unknown[] }; onClose?: () => void }> = [];
    const failures: unknown[] = [];
    let rejectNext = true;
    let resolveOpen: ((value: unknown) => void) | null = null;
    const ShowRewardPage = {
        open(params: { allowMultiple?: boolean; userData: { goods?: unknown[] }; onClose?: () => void }) {
            opened.push(params);
            if (rejectNext) {
                rejectNext = false;
                return Promise.reject(new Error('open failed'));
            }
            return new Promise(resolve => { resolveOpen = resolve; });
        },
    };
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/showReward/ShowRewardLauncher.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, require(name: string) {
        if (name === './ShowRewardPage') return { ShowRewardPage };
        if (name === './ShowRewardQueue') return { ShowRewardQueue };
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    await new Promise(resolve => setImmediate(resolve));
    exports.showRewardQueued([{ resId: 1, number: 2 }], { onFailed: error => failures.push(error) });
    exports.showRewardQueued([{ resId: 3, number: 4 }], { isGold: true, soundKey: 'coin_sfx' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened.length, 2, '首个失败后应立即打开下一批');
    assert.equal(opened[0].allowMultiple, true, '队列弹窗必须允许多开');
    assert.equal(opened[0].userData.goods?.[0] && (opened[0].userData.goods[0] as { resId: number }).resId, 1);
    assert.equal(failures.length, 1, '失败回调要透传给调用方');
    assert.equal(opened[1].allowMultiple, true);
    assert.equal((opened[1].userData as { isGold?: boolean }).isGold, true);
    resolveOpen?.(null);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened.length, 2, 'open 返回 null 只结束当前项，不重复打开');
});