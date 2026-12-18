import test from 'node:test';
import assert from 'node:assert/strict';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import * as table from '../assets/script/app/showReward/ShowRewardTable';
import * as rewardEntries from '../assets/script/app/common/RewardEntries';

test('空奖励立即关闭，加载中关闭后不应用迟到奖励', async () => {
    class PopupBase {
        alive = true;
        close() { this.alive = false; (this as unknown as { onClose(): void }).onClose(); }
        unscheduleAllCallbacks() {}
    }
    const { exports, unresolved } = loadTsModule<{ ShowRewardPage: new () => any }>(
        'assets/script/app/showReward/ShowRewardPage.ts', { modules: {
            cc: ccStub(), '/PopupBase': { PopupBase }, '/PopupDef': { PopupCloseReason: { Manual: 0 } },
            '/FW': { FW: {} },
            '/ItemInfoPage': {}, '/ItemDetailTable': {}, '/VScrollView': {}, '/ShowRewardItem': {},
            '/ShowRewardTexts': {}, '/RewardFrames': {}, '/ShowRewardTable': table,
            '/RewardEntries': rewardEntries,
        } });
    assert.deepEqual(unresolved, []);
    // `onClose` 要 `grid.refreshList(0)` 把槽位收干净（见 showreward 的「关窗要清空槽位」），
    // 沙箱里没有预制体 ⇒ 手工塞一份最小网格，否则空奖励那条路会先崩在 this.grid 上。
    const gridStub = () => ({
        renderItemFn: null as unknown,
        onItemClickFn: null as unknown,
        scrollToTop() {},
        refreshList(_total: number) {},
    });
    const empty = new exports.ShowRewardPage();
    empty.grid = gridStub();
    empty.prepareEnterAnimation = () => {};
    await empty.onOpen({ goods: [] });
    assert.equal(empty.alive, false);

    const pending = new exports.ShowRewardPage();
    pending.grid = gridStub();
    pending.prepareEnterAnimation = () => {};
    let resolve!: (value: unknown[]) => void;
    pending.resolveEntries = () => new Promise(done => { resolve = done; });
    pending.present = () => assert.fail('closed popup must not present late rewards');
    const opening = pending.onOpen({ goods: [{ resId: 7, number: 10 }] });
    assert.equal(pending.alive, true);
    pending.close();
    resolve([{ resId: 7, number: 10 }]);
    await opening;
    assert.equal(pending.alive, false);

    const broken = new exports.ShowRewardPage();
    broken.grid = gridStub();
    broken.prepareEnterAnimation = () => {};
    broken.resolveEntries = () => Promise.reject(new Error('table failed'));
    await broken.onOpen({ goods: [{ resId: 7, number: 10 }] });
    assert.equal(broken.alive, false, '奖励表读取失败要关闭弹窗，不能停在半成品态');
});
