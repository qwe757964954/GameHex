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

test('成长基金底栏与皮肤页同规格：返回在左且全页唯一、页签在底栏右侧、解锁按钮上移', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Fund/Fund.prefab', 'utf8'));
    type Ref = { __id__: number };
    type Obj = { [key: string]: any };
    const frame = (metaPath: string) => `${JSON.parse(readFileSync(metaPath, 'utf8')).uuid}@f9941`;
    const nodeId = (name: string) => prefab.findIndex((o: Obj) => o.__type__ === 'cc.Node' && o._name === name);
    const compOf = (id: number, type: string): Obj => {
        const comps = (prefab[id]._components as Ref[]).map(ref => prefab[ref.__id__] as Obj);
        const comp = comps.find(c => c.__type__ === type);
        assert.ok(comp, `${prefab[id]._name} 缺 ${type}`);
        return comp;
    };
    const widgetOf = (id: number) => compOf(id, 'cc.Widget');
    const page = prefab.find((o: Obj) => o.tabs && o.closeButton && o.list);
    assert.ok(page, '缺少 FundPage 组件');
    assert.equal(nodeId('Close'), -1, '旧左下角浮动 Close 必须移除');
    assert.equal(nodeId('Actions'), -1, '旧 148 高操作栏必须移除');

    const footer = nodeId('Footer');
    assert.equal(prefab[footer]._parent.__id__, prefab[0].data.__id__);
    assert.equal(compOf(footer, 'cc.UITransform')._contentSize.height, 115);
    assert.equal(compOf(footer, 'cc.Sprite')._spriteFrame.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tabbar_bg.png.meta'));
    const footerWidget = widgetOf(footer);
    assert.equal(footerWidget._alignFlags, 44);
    assert.equal(footerWidget._bottom, 0);

    const back = nodeId('Back');
    assert.equal(prefab[back]._parent.__id__, footer, '返回按钮必须挂在底栏内');
    assert.equal(compOf(back, 'cc.UITransform')._contentSize.width, 145);
    assert.equal(compOf(back, 'cc.UITransform')._contentSize.height, 105);
    assert.equal(compOf(back, 'cc.Sprite')._spriteFrame.__uuid__, frame('assets/resources/image/common/ui/button/btn_back.png.meta'));
    const backWidget = widgetOf(back);
    assert.equal(backWidget._alignFlags, 10);
    assert.equal(backWidget._left, 14);
    assert.equal(compOf(back, 'cc.Button')._transition, 0);
    const backButtonId = (prefab[back]._components as Ref[]).map(r => r.__id__).find(id => prefab[id].__type__ === 'cc.Button');
    assert.equal(page.closeButton.__id__, backButtonId);

    const tabs = nodeId('Tabs');
    assert.equal(prefab[tabs]._parent.__id__, footer, '页签列表必须挂在底栏内');
    const tabsWidget = widgetOf(tabs);
    assert.equal(tabsWidget._alignFlags, 34);
    assert.equal(tabsWidget._right, 10);
    assert.equal(compOf(tabs, 'cc.UITransform')._contentSize.width, 415);
    const vscroll = page.tabs.__id__ as number;
    assert.equal(prefab[vscroll].direction, 1);
    assert.equal(prefab[vscroll].spacing, 8);

    const tab = nodeId('Tab');
    assert.equal(compOf(tab, 'cc.UITransform')._contentSize.width, 133);
    assert.equal(compOf(tab, 'cc.UITransform')._contentSize.height, 101);
    assert.equal(compOf(nodeId('Normal'), 'cc.Sprite')._spriteFrame.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_bg_off.png.meta'));
    assert.equal(compOf(nodeId('Selected'), 'cc.Sprite')._spriteFrame.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_bg_on.png.meta'));
    const icon = nodeId('TabIcon');
    assert.equal(compOf(icon, 'cc.UITransform')._contentSize.width, 52);
    assert.equal(compOf(icon, 'cc.UITransform')._contentSize.height, 52);
    assert.equal(prefab[icon]._lpos.y, 17);
    const label = compOf(nodeId('Label'), 'cc.Label');
    assert.equal(label._fontSize, 24);
    assert.equal(label._outlineWidth, 2);
    assert.equal(label._enableOutline, true);
    assert.deepEqual([label._color.r, label._color.g, label._color.b], [255, 254, 250]);
    assert.equal(prefab[nodeId('Label')]._lpos.y, -25.5);
    const fundTab = prefab.find((o: Obj) => o.highlight && o.icon && o.levelOn);
    const iconSpriteId = (prefab[icon]._components as Ref[]).map(r => r.__id__).find(id => prefab[id].__type__ === 'cc.Sprite');
    assert.equal(fundTab.icon.__id__, iconSpriteId);
    assert.equal(fundTab.levelOn.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_fund_level_on.png.meta'));
    assert.equal(fundTab.levelOff.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_fund_level_off.png.meta'));
    assert.equal(fundTab.chapterOn.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_chapter_on.png.meta'));
    assert.equal(fundTab.chapterOff.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tab_chapter_off.png.meta'));

    const rootId = prefab[0].data.__id__;
    const unlockWidget = widgetOf(nodeId('Unlock'));
    const claimWidget = widgetOf(nodeId('Claim'));
    assert.equal(prefab[nodeId('Unlock')]._parent.__id__, rootId);
    assert.equal(prefab[nodeId('Claim')]._parent.__id__, rootId);
    assert.deepEqual([unlockWidget._bottom, unlockWidget._horizontalCenter], [127, -170]);
    assert.deepEqual([claimWidget._bottom, claimWidget._horizontalCenter], [127, 170]);
    assert.equal(
        compOf(nodeId('Unlock'), 'cc.Sprite')._spriteFrame.__uuid__,
        frame('assets/resources/image/common/ui/button/btn_primary_yellow.png.meta'),
        '解锁按钮复用公共九宫黄钮 btn_primary_yellow',
    );
    assert.equal(compOf(nodeId('Unlock'), 'cc.Sprite')._type, 1, '公共九宫按钮必须 SLICED');
    assert.equal(compOf(nodeId('Claim'), 'cc.Sprite')._spriteFrame.__uuid__,
        frame('assets/resources/image/common/ui/button/btn_secondary_green.png.meta'), '一键领取复用公共九宫绿钮');
    assert.equal(compOf(nodeId('Claim'), 'cc.Sprite')._type, 1, '公共九宫按钮必须 SLICED');
    assert.deepEqual(
        [compOf(nodeId('Unlock'), 'cc.UITransform')._contentSize, compOf(nodeId('Claim'), 'cc.UITransform')._contentSize],
        [compOf(nodeId('Claim'), 'cc.UITransform')._contentSize, compOf(nodeId('Claim'), 'cc.UITransform')._contentSize],
        '解锁与一键领取必须同尺寸对齐',
    );

    assert.equal(widgetOf(nodeId('Columns'))._top, 354, '列头需随顶部页签移除上移 86px');
    assert.deepEqual([widgetOf(nodeId('Rewards'))._top, widgetOf(nodeId('Rewards'))._bottom], [420, 250]);
    assert.equal(widgetOf(nodeId('ChapterArt'))._bottom, 241, '章节敬请期待图需让出底栏与预览底板');

    const fade = nodeId('BottomFade');
    assert.equal(prefab[fade]._parent.__id__, rootId);
    assert.equal(compOf(fade, 'cc.Sprite')._spriteFrame.__uuid__, frame('assets/bundles/main-pages/image/tabbar/tabbar_bottom_fade.png.meta'));
    assert.deepEqual(
        [compOf(fade, 'cc.Sprite')._color.r, compOf(fade, 'cc.Sprite')._color.g, compOf(fade, 'cc.Sprite')._color.b],
        [33, 35, 57],
        '渐隐色必须与面板底色 #212339 一致，否则底部会有一条色差带',
    );
    assert.deepEqual([widgetOf(fade)._alignFlags, widgetOf(fade)._bottom, compOf(fade, 'cc.UITransform')._contentSize.height], [44, 250, 56]);

    const tabRedDot = (prefab[tab]._children as Ref[]).map(r => prefab[r.__id__]).find((o: Obj) => {
        const info = prefab[o._prefab?.__id__];
        return o.__type__ === 'cc.Node' && info?.asset?.__uuid__ === '1ac30828-4947-4428-a114-b89c4e7d6494';
    });
    assert.ok(tabRedDot, '页签上的红点嵌套实例必须保留');
    const posOverride = prefab[prefab[tabRedDot._prefab.__id__].instance.__id__].propertyOverrides
        .map((r: Ref) => prefab[r.__id__]).find((o: Obj) => o.propertyPath[0] === '_lpos').value;
    // RedDot 根 30×30、Spine 子节点高 38.4：半高 19.2 / 半宽 16.5，页签容器 133×101（半宽 66.5 / 半高 50.5）
    assert.ok(posOverride.y + 19.2 <= 50.5, `红点 y=${posOverride.y} 超出页签上沿会被 Mask 裁切`);
    assert.ok(posOverride.x + 16.5 <= 66.5, `红点 x=${posOverride.x} 超出页签右沿会被 Mask 裁切`);
});
