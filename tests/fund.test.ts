import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundleForPath, MAIN_PAGES_BUNDLE } from '../assets/script/core/asset/BundleCatalog';
import { parseRolePropertyRows } from '../assets/script/app/common/ResTypes';
import type { IBattleTokenSnapshot, ITokenState } from '../assets/script/app/battletoken/BattleTokenRepository';
import { parsePlanRows, parseRewardRows } from '../assets/script/app/battletoken/BattleTokenTable';
import * as Fund from '../assets/script/app/fund/FundModel';
import { readRefRows } from './helpers/ref-kvc';

const snapshot: IBattleTokenSnapshot = {
    plans: parsePlanRows(readRefRows('battleTokenPlan')),
    rewards: parseRewardRows(readRefRows('battleTokenReward')),
    payRmb: new Map(readRefRows('payChannel').map(row => [Number(row.id), Number(row.rmb)])),
    resources: parseRolePropertyRows(readRefRows('roleProperty')),
    items: new Map(), states: new Map(), config: new Map(), now: 0,
};

function token(paid: boolean, takenLevels: number[] | null): ITokenState {
    return {
        type: Fund.FUND_TYPE, level: 2, exp: 0, endSeconds: 0,
        planStates: new Map([
            [6, { open: true, takenLevels }],
            [7, { open: paid, takenLevels: [] }],
        ]),
    };
}

test('等级基金复用等级、档位和支付渠道，已领、未达标、未开通的格子不能领', () => {
    const level = Fund.levelFund(snapshot, token(false, [1]), 50);
    assert.equal(level.tab.rows.length, 50);
    assert.deepEqual(level.purchase, { planId: 7, channel: 16, price: '￥68' });
    assert.equal(level.tab.rows[0].free.taken, true);
    assert.equal(level.tab.rows[0].free.canTake, false);
    assert.equal(level.tab.rows[0].reward.locked, true);
    assert.equal(level.tab.rows[2].free.locked, true);
    assert.equal(level.claim, level.tab.rows[1].free);
    assert.equal(level.hasRedDot, true);
    const opened = Fund.levelFund(snapshot, token(true, [1, 2]), 50);
    assert.equal(opened.purchase, null);
    assert.equal(opened.claim, opened.tab.rows[0].reward);
    assert.equal(opened.claim.planId, 7);
    const busy = Fund.presentFund(level, [], 0, true);
    assert.equal(busy.claim, null);
    assert.equal(busy.canBuy, false);
});

test('缺少已领列表时跟随旧端可点无红点，价格缺失时不发起购买', () => {
    const level = Fund.levelFund({ ...snapshot, payRmb: new Map() }, token(false, null), 50);
    assert.equal(level.hasRedDot, false);
    assert.equal(level.claim?.level, 1);
    assert.equal(level.purchase, null);
    const complete = Fund.levelFund(snapshot, token(false, [1, 2]), 50);
    assert.equal(complete.claim, null);
    assert.equal(complete.hasRedDot, false);
});

test('章节按期分组，不同阶段重复的 resId 不串奖励，预览不继承等级基金交易能力', () => {
    const previews = Fund.chapterPreviews(readRefRows('fundPlan').reverse(), readRefRows('fundReward'), snapshot);
    assert.deepEqual(previews.map(tab => tab.stage), [1, 2]);
    assert.deepEqual(previews[0].rows.map(row => row.reward.resId), [6, 7, 6]);
    assert.deepEqual(previews[1].rows.map(row => row.reward.level), [2, 1, 2]);
    assert.deepEqual(previews[0].rows.map(row => row.cost), ['免费', '300 钻石', '680 钻石']);
    const level = Fund.levelFund(snapshot, token(false, []), 50);
    const state = Fund.presentFund(level, previews, 2, false);
    assert.equal(state.selected, previews[1]);
    assert.equal(state.canBuy, false);
    assert.equal(state.claim, null);
    assert.ok(state.selected.rows.every(row => row.reward.locked && !row.reward.canTake));
    assert.equal(Fund.presentFund(level, previews, 0, false).selected, level.tab);
});

test('成长基金入口位于启用的顶栏，弹窗从 main-pages 加载且绑定双列表与公共奖励格', () => {
    const arena = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8'));
    const entry = arena.find(node => node._name === 'FundEntry');
    assert.equal(arena[entry._parent.__id__]._name, 'TopHud');
    assert.equal(entry._active, true);
    const components = entry._components.map(ref => arena[ref.__id__]);
    const binding = components.find(component => component.button && component.redDot);
    assert.equal(arena[binding.button.__id__].__type__, 'cc.Button');
    assert.equal(arena[binding.button.__id__]._target, null);
    assert.equal(bundleForPath('ui/Fund/Fund'), MAIN_PAGES_BUNDLE);
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Fund/Fund.prefab', 'utf8'));
    const page = prefab.find(component => component.tabs && component.list);
    const tabs = prefab[page.tabs.__id__];
    const tabViewport = prefab[tabs.node.__id__];
    assert.equal(tabs.direction, 1);
    assert.equal(prefab[tabViewport._components[0].__id__]._anchorPoint.x, 0);
    assert.equal(prefab[page.list.__id__].direction, 0);
    const reward = JSON.parse(readFileSync('assets/resources/ui/common/RewardItem.prefab.meta', 'utf8'));
    assert.equal(prefab.find(component => component.rewardPrefab).rewardPrefab.__uuid__, reward.uuid);
});

test('全屏基金页禁止空白关闭，根节点必须挂 cc.BlockInputEvents，否则点空白会穿透到主界面点到邮件', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Fund/Fund.prefab', 'utf8'));
    const page = prefab.find(component => component.tabs && component.list);
    assert.equal(page.closeOnBlank, false,
        '全屏基金页关掉空白关闭，PopupBase 不会建 __BlankClose 接收层，必须由 prefab 自己拦');
    const root = prefab[prefab[0].data.__id__];
    assert.equal(root._name, 'Fund');
    const components = root._components.map((ref: { __id__: number }) => prefab[ref.__id__]);
    const transform = components.find((component: { __type__: string }) => component.__type__ === 'cc.UITransform');
    assert.equal(transform._contentSize.width, 720, '拦截组件只有挂在全屏尺寸的节点上，才会在整个页面范围内命中');
    assert.equal(transform._contentSize.height, 1280);
    const blocker = components.find((component: { __type__: string }) => component.__type__ === 'cc.BlockInputEvents');
    assert.ok(blocker, '缺少 cc.BlockInputEvents：点击空白会穿透到下层主界面，点到邮件等入口');
    assert.equal(blocker._enabled, true);
});

test('四处红点都是 ui/common/RedDot.prefab 的嵌套实例，视图只经 setRedDot 驱动', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Fund/Fund.prefab', 'utf8'));
    const redDotUuid = JSON.parse(readFileSync('assets/resources/ui/common/RedDot.prefab.meta', 'utf8')).uuid;
    const page = prefab.find(component => component.tabs && component.list);
    const tab = prefab.find(component => component.redDot && component.title && component.highlight);
    const row = prefab.find(component => Array.isArray(component.dots) && component.rewardPrefab);

    const shells = [page.claimDot, tab.redDot, ...row.dots].map(ref => prefab[ref.__id__]);
    assert.equal(shells.length, 4, '等级基金页：页签 1 + 一键领取 1 + 每行 2');
    const rootInfo = prefab[prefab[1]._prefab.__id__];
    assert.deepEqual(
        rootInfo.nestedPrefabInstanceRoots.map(ref => ref.__id__).sort((a, b) => a - b),
        [page.claimDot.__id__, tab.redDot.__id__, ...row.dots.map(ref => ref.__id__)].sort((a, b) => a - b),
        '根 PrefabInfo 必须登记全部红点实例'
    );

    for (const shell of shells) {
        // 盘上只留壳：子树与组件来自源 prefab，内联进来会让 Icon/Spine/Title 没人绑
        assert.equal(shell.__type__, 'cc.Node');
        assert.equal(shell._children, undefined, '红点壳不该内联子树');
        assert.equal(shell._components, undefined, '红点壳不该内联组件');
        assert.equal(shell._lpos, undefined, '位置真值在 overrides 里');
        const info = prefab[shell._prefab.__id__];
        assert.equal(info.asset.__uuid__, redDotUuid, '红点不是共用 RedDot.prefab 的实例');
        const instance = prefab[info.instance.__id__];
        assert.equal(instance.__type__, 'cc.PrefabInstance');
        assert.deepEqual([...instance.mountedChildren, ...instance.mountedComponents], [], '实例不该挂临时节点');
        const overrides = instance.propertyOverrides.map(ref => prefab[ref.__id__]);
        assert.deepEqual(overrides.map(item => item.propertyPath[0]), ['_name', '_lpos', '_lrot', '_euler', '_active']);
        assert.equal(overrides[4].value, false, '源 prefab 根是 active，盘上不关会亮 1 帧');
    }

    for (const file of ['FundPage.ts', 'FundRow.ts', 'FundTab.ts']) {
        const source = readFileSync(`assets/script/app/fund/${file}`, 'utf8');
        assert.match(source, /getComponent\(RedDot\)\.setRedDot\(/, `${file} 没走共用红点组件`);
        assert.ok(!/(claimDot|redDot|dots\[index\])\.active\s*=/.test(source), `${file} 还在直接翻红点节点`);
    }
});
