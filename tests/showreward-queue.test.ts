import assert from 'node:assert/strict';
import test from 'node:test';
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