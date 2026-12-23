import assert from 'node:assert/strict';
import test from 'node:test';
import {
    ITEM_ICON_ALIASES,
    resolveItemIconPath,
    resolveItemIconRef,
    resolveRewardIconRef,
    splitIconPath,
} from '../assets/script/app/common/RewardIcon';
import {
    loadRewardGoodsTables,
    parseCmdGoodsList,
    resolveCmdGoodsEntries,
    sortRewardEntries,
    rewardEntryOf,
    rewardIconPathOf,
    toCmdGoods,
    type IShowRewardEntry,
} from '../assets/script/app/common/RewardEntries';
import { resIconRoot } from '../assets/script/app/common/ResTypes';

test('RewardIcon: item 路径只认 icons/ 前缀，roleProperty 落 resIconRoot', () => {
    assert.deepEqual(splitIconPath('icons/item/icon_a'), { root: 'icons/item', name: 'icon_a' });
    assert.equal(splitIconPath('image/item/icon_a'), null);
    assert.deepEqual(resolveItemIconRef('icons/item/icon_a'), { root: 'icons/item', name: 'icon_a' });
    assert.equal(resolveItemIconPath('icons/item/icon_a'), 'icons/item/icon_a/spriteFrame');
    assert.equal(resolveItemIconRef(''), null);
    assert.equal(ITEM_ICON_ALIASES.size, 0);
    assert.deepEqual(
        resolveRewardIconRef({ name: '', quality: 1, icon: 'icons/item/icon_a', iconIsPath: true }),
        { root: 'icons/item', name: 'icon_a' },
    );
    assert.deepEqual(
        resolveRewardIconRef({ name: '', quality: 1, icon: '图标_活跃度', iconIsPath: false }),
        { root: resIconRoot('图标_活跃度'), name: '图标_活跃度' },
    );
    assert.equal(resolveRewardIconRef(null), null);
});

test('RewardEntries: 原始奖励归一化、排序与展示降级', () => {
    assert.deepEqual(toCmdGoods({ resId: 1, number: 2 }), { resId: 1, number: 2 });
    assert.equal(toCmdGoods({ resId: 0, number: 2 }), null);
    assert.deepEqual(parseCmdGoodsList([{ resId: 2, number: 3 }, null, { resId: 0 }]), [{ resId: 2, number: 3 }]);

    const entries: IShowRewardEntry[] = [
        { resId: 2, number: 1, quality: 1, iconPath: '' },
        { resId: 1, number: 1, quality: 3, iconPath: '' },
        { resId: 3, number: 1, quality: 3, iconPath: '' },
    ];
    assert.deepEqual(sortRewardEntries(entries).map((one) => one.resId), [1, 3, 2]);

    const items = new Map<number, { name: string; quality: number; icon: string; iconIsPath: boolean }>([
        [1, { name: 'a', quality: 3, icon: 'icons/item/a', iconIsPath: true }],
    ]);
    const resources = new Map<number, { name: string; quality: number; icon: string; iconIsPath: boolean }>([
        [1, { name: 'a', quality: 2, icon: 'icons/item/a', iconIsPath: false }],
    ]);
    const entry = rewardEntryOf({ resId: 1, number: 2 }, items, resources);
    assert.deepEqual(entry, { resId: 1, number: 2, quality: 3, iconPath: 'icons/item/a' });
    assert.equal(rewardIconPathOf(null), '');
});

test('RewardEntries: 奖励表解析按配置服务缓存复用，失败不缓存', async () => {
    let reads = 0;
    const configs = {
        getTable: async (name: string) => {
            reads += 1;
            return name === 'item' ? [{ resId: 1, name: 'a', quality: 2, icon: 'icons/item/a' }] : [];
        },
    } as unknown as Parameters<typeof loadRewardGoodsTables>[0];
    const first = await loadRewardGoodsTables(configs);
    const second = await loadRewardGoodsTables(configs);
    assert.equal(first, second, '同一配置服务重复打开奖励窗应复用已解析表');
    assert.equal(reads, 5, '五张表（含装备表）只在首次解析时读取');
    const entries = await resolveCmdGoodsEntries([{ resId: 1, number: 2 }], configs);
    assert.equal(reads, 5, '奖励条目解析复用缓存');
    assert.deepEqual(entries.map((entry) => ({ resId: entry.resId, quality: entry.quality, iconPath: entry.iconPath })), [
        { resId: 1, quality: 2, iconPath: 'icons/item/a' },
    ]);

    let failures = 0;
    const broken = {
        getTable: async () => {
            failures += 1;
            throw new Error('table failed');
        },
    } as unknown as Parameters<typeof loadRewardGoodsTables>[0];
    await assert.rejects(loadRewardGoodsTables(broken));
    await assert.rejects(loadRewardGoodsTables(broken));
    });

test('奖励 id 14001 兼容映射到装备 401116 并带出装备品质与图标', async () => {
    const configs = {
        getTable: async (name: string) => {
            if (name === 'equip') return [{ resId: 401116, name: '靴子', quality: 3, icon: '图标_装备_靴子6' }];
            return [];
        },
    } as unknown as Parameters<typeof loadRewardGoodsTables>[0];
    const entries = await resolveCmdGoodsEntries([{ resId: 14001, number: 1, quality: 2 }], configs);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].resId, 401116);
    assert.equal(entries[0].quality, 3);
    assert.ok(entries[0].iconPath.endsWith('图标_装备_靴子6'));
});
