import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { BigMapIntent, BigMapUiEvent } from '../assets/script/app/bigmap/application/BigMapEvents';
import * as bigMapTypes from '../assets/script/app/bigmap/model/BigMapTypes';
import * as bigMapViewState from '../assets/script/app/bigmap/application/BigMapViewState';
import * as bigMapCampRoleInfo from '../assets/script/app/bigmap/model/BigMapCampRoleInfo';

const objects = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapInfoPopup.prefab', 'utf8'));
const node = (name: string) => objects.find((item: any) => item.__type__ === 'cc.Node' && item._name === name);
const component = (name: string, type: string) => (node(name)?._components ?? []).map((ref: any) => objects[ref.__id__]).find((item: any) => item.__type__ === type);
const compOf = (obj: any, type: string) => (obj._components ?? []).map((ref: any) => objects[ref.__id__]).find((item: any) => item.__type__ === type);
const popup = objects.find((item: any) => 'titleLabel' in item);
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const target = (field: string) => objects[popup[field].__id__];
const frameUuid = (rel: string) => `${JSON.parse(readFileSync(rel + '.png.meta', 'utf8')).uuid}@f9941`;

test('详情弹窗复用公共面板/木牌/关闭钮/绿黄按钮，效果图独有切图引用与节点层级完整', () => {
    const root = node('BigMapInfoPopup');
    assert.equal(compOf(root, 'cc.UITransform')._contentSize.width, 720);
    assert.equal(compOf(root, 'cc.UITransform')._contentSize.height, 1280);
    assert.equal(compOf(root, 'cc.Widget')._alignFlags, 45);

    const dim = node('Dim');
    assert.equal(component('Dim', 'cc.Sprite')._spriteFrame.__uuid__, frameUuid('assets/bundles/bigmap/image/rally/dim'));
    assert.ok(component('Dim', 'cc.BlockInputEvents'), '遮罩需拦截点击');
    assert.equal(component('Dim', 'cc.Widget')._alignFlags, 45);

    const panel = node('Panel');
    assert.equal(panel._parent.__id__, 1);
    assert.deepEqual([panel._lpos.x, panel._lpos.y], [0, -46]);
    assert.equal(compOf(panel, 'cc.UITransform')._contentSize.width, 662);
    assert.equal(compOf(panel, 'cc.UITransform')._contentSize.height, 788);

    const header = node('Header');
    assert.equal(header._parent.__id__, objects.indexOf(panel));
    assert.equal(component('Header', 'cc.Sprite')._spriteFrame.__uuid__, frameUuid('assets/resources/image/common/ui/panel/title'));

    const close = node('CloseBtn');
    assert.equal(close._parent.__id__, 1);
    assert.equal(compOf(close, 'cc.Sprite')._spriteFrame.__uuid__, '25830478-5b3e-489c-81ca-848e1d152794@f9941');
    assert.deepEqual([compOf(close, 'cc.UITransform')._contentSize.width, compOf(close, 'cc.UITransform')._contentSize.height], [64, 64]);

    for (const [name, rel] of [
        ['TacticalCard', 'bg_tactical_card'], ['RewardTray', 'bg_reward_tray'], ['LineupBar', 'bg_lineup_bar'],
        ['FirstTabBtn', 'tab_active'], ['NormalTabBtn', 'tab_inactive'], ['AdvantageBadge', 'badge_advantage'],
        ['StatusTag', 'tag_unlocked'], ['ModeTag', 'tag_mode'], ['MustDropBadge', 'badge_must_drop'],
        ['StatusDot', 'icon_dot_green'], ['HelpBtn', 'icon_help'], ['PowerIcon', 'icon_power_fist'], ['StaminaIcon', 'icon_stamina'],
        ['LineupIcon', 'icon_shield'], ['LineupArrow', 'icon_arrow_right'], ['MonsterArt', 'monster_default'],
    ] as const) {
        assert.equal(component(name, 'cc.Sprite')._spriteFrame.__uuid__, frameUuid('assets/bundles/bigmap/image/info/' + rel), name);
    }
    const frozenFrames: Array<[string, string]> = [
        ['tabActiveFrame', 'tab_active'], ['tabInactiveFrame', 'tab_inactive'],
        ['badgeAdvantageFrame', 'badge_advantage'], ['badgeEvenFrame', 'badge_even'], ['badgeDisadvantageFrame', 'badge_disadvantage'],
    ];
    for (const [field, rel] of frozenFrames) {
        assert.equal(popup[field].__uuid__, frameUuid('assets/bundles/bigmap/image/info/' + rel), field);
    }

    const actions = component('Actions', 'cc.Layout');
    assert.equal(actions._layoutType, 1);
    assert.equal(actions._resizeMode, 1);
    const infoLayout = component('InfoLayout', 'cc.Layout');
    assert.equal(infoLayout._layoutType, 2);
    assert.equal(infoLayout._resizeMode, 1);
    assert.equal(component('InfoBody', 'cc.Label')._overflow, 3);
    assert.equal(component('InfoBody', 'cc.Label')._horizontalAlign, 1);
    assert.equal(node('TargetThumbnail')._active, false);

    for (const field of ['titleLabel', 'infoBody', 'primaryLabel', 'secondaryLabel', 'attackLabel', 'statusLabel', 'modeLabel',
        'powerLabel', 'advantageLabel', 'staminaLabel', 'firstTabLabel', 'normalTabLabel', 'lineupPowerLabel']) {
        assert.equal(target(field).__type__, 'cc.Label', field);
    }
    for (const field of ['infoThumbnail', 'statusDot', 'monsterArt', 'advantageBadge']) assert.equal(target(field).__type__, 'cc.Sprite', field);
    for (const field of ['closeButton', 'primaryButton', 'secondaryButton', 'attackButton', 'helpButton', 'firstTabButton',
        'normalTabButton', 'lineupButton']) {
        assert.equal(target(field).__type__, 'cc.Button', field);
        assert.equal(target(field)._transition, 0, field);
        assert.equal(target(field)._target, null, field);
    }
    assert.deepEqual(popup.detailNodes.map((ref: any) => objects[ref.__id__]._name), ['TacticalCard', 'RewardTray', 'FirstTabBtn', 'NormalTabBtn', 'LineupBar']);
    assert.equal(target('infoLayout')._name, 'InfoLayout');
    assert.equal(node('AttackBtn')._active, false, '第三按钮（驻守进攻）默认隐藏，由数据激活');
    assert.equal(node('MustDropBadge')._parent.__id__, objects.indexOf(node('FirstTabBtn')));
    // 页签压在奖励凹槽之上，飘带在页签内最上层
    const panelKids = node('Panel')._children.map((ref: any) => objects[ref.__id__]._name);
    assert.ok(panelKids.indexOf('RewardTray') < panelKids.indexOf('FirstTabBtn'), '页签需压在奖励凹槽上沿');
    assert.equal(node('FirstTabBtn')._children[0].__id__, objects.indexOf(node('MustDropBadge')), '必得飘带是页签首个子节点（压在页签底图上）');
    assert.equal(component('LineupBar', 'cc.Button')._transition, 0);

    // 嵌套预制的占位节点不落自身属性，跳过；自有节点需统一 UI_2D 层并带 UITransform
    for (const item of objects.filter((entry: any) => entry.__type__ === 'cc.Node' && entry._name !== undefined)) {
        assert.equal(item._layer, 33554432, item._name);
        assert.ok(item._components.some((ref: any) => objects[ref.__id__].__type__ === 'cc.UITransform'), item._name);
    }
});

test('奖励格复用公共 RewardItem 预制的 5 个嵌套实例，根节点登记嵌套根', () => {
    const rewardMeta = JSON.parse(readFileSync('assets/resources/ui/common/RewardItem.prefab.meta', 'utf8'));
    const rewardArr = JSON.parse(readFileSync('assets/resources/ui/common/RewardItem.prefab', 'utf8'));
    const rootInfo = rewardArr.find((item: any) => item.__type__ === 'cc.PrefabInfo' && item.root?.__id__ === 1);
    assert.equal(popup.rewardSlots.length, 5);
    const xs: number[] = [];
    for (const ref of popup.rewardSlots) {
        const slot = objects[ref.__id__];
        assert.equal(slot._name, undefined, '嵌套实例根节点不带 _name');
        const info = objects[slot._prefab.__id__];
        assert.equal(info.asset.__uuid__, rewardMeta.uuid);
        const instance = objects[info.instance.__id__];
        assert.equal(instance.__type__, 'cc.PrefabInstance');
        const override = objects[instance.propertyOverrides[0].__id__];
        assert.deepEqual(override.propertyPath, ['_lpos']);
        xs.push(override.value.x);
    }
    assert.deepEqual(xs, [-212, -106, 0, 106, 212]);
    const rootPrefabInfo = objects[node('BigMapInfoPopup')._prefab.__id__];
    assert.deepEqual(rootPrefabInfo.nestedPrefabInstanceRoots.map((r: any) => r.__id__), popup.rewardSlots.map((r: any) => r.__id__));
    assert.equal(rootPrefabInfo.nestedPrefabInstanceRoots.length, 5);
    assert.equal(rootInfo.fileId, objects[objects[popup.rewardSlots[0].__id__]._prefab.__id__].fileId);
});

test('详情脚本只写内容和状态，不设置尺寸、坐标、缩放、字号或额外布局', () => {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapInfoPopup.ts', 'utf8');
    assert.doesNotMatch(source, /setPosition|setContentSize|setScale|fontSize\s*=|lineHeight\s*=|bigMapInfoLayout|view\.getVisibleSize/);
    assert.match(source, /extends PopupBase/);
    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.match(page, /Toast.show\(feedback.message\)/);
    assert.doesNotMatch(page, /toastUntil|toastLabel|enterMask|infoDim|applyInfoLayout/);
});

function makePopup() {
    class Color {
        constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
        clone() { return new Color(this.r, this.g, this.b, this.a); }
    }
    class Button { static EventType = { CLICK: 'click' }; interactable = true; }
    class Sprite { constructor(public spriteFrame: unknown = null, public color: unknown = new Color()) {} }
    const tips: any[] = [];
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapInfoPopup.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require: (id: string) => {
        if (id === 'cc') return { _decorator: { ccclass: () => (v: unknown) => v, property: () => () => undefined }, Button, Color, Sprite, Label: class {}, Node: class {} };
        if (id.endsWith('/PopupBase')) return { PopupBase: class { close(reason: number) { this.onClose(reason); } closeByButton() { this.close(2); } onClose(_reason: number) {} } };
        if (id.endsWith('/PopupDef')) return { PopupCloseReason: { Force: 3, CloseButton: 2 } };
        if (id.endsWith('/EventMgr')) return { EventMgr };
        if (id.endsWith('/CommonTips')) return { CommonTips: { open: (params: any) => { tips.push(params); return Promise.resolve(null); } } };
        if (id.endsWith('/RewardItemView')) return { RewardItemView: class {} };
        if (id.endsWith('/BigMapEvents')) return { BigMapIntent, BigMapUiEvent };
        if (id.endsWith('/BigMapTheme')) return { BIGMAP_BUTTON_COLORS: { disabledText: new Color(167, 159, 143, 255) } };
        return {};
    } });
    const popup = new exports.BigMapInfoPopup();
    const handlers: Record<string, () => void> = {};
    const nativeButtons: Record<string, any> = {};
    const sprites: Record<string, any> = {};
    const button = (name: string, sprite?: any) => {
        const value = new Button();
        sprites[name] = sprite ?? null;
        Object.assign(value, { node: { active: true,
            on: (_event: string, callback: () => void, caller: object) => { handlers[name] = callback.bind(caller); },
            getComponent: () => sprites[name] } });
        nativeButtons[name] = value;
        return value;
    };
    const label = () => ({ string: '', color: new Color(255, 255, 255, 255) });
    popup.closeButton = button('close');
    popup.primaryButton = button('primary'); popup.secondaryButton = button('secondary'); popup.attackButton = button('attack');
    popup.attackLabel = label(); popup.primaryLabel = label(); popup.secondaryLabel = label();
    popup.titleLabel = label(); popup.infoBody = label();
    popup.infoThumbnail = { spriteFrame: null, node: { active: false } };
    popup.infoLayout = { active: true };
    popup.detailNodes = ['card', 'tray', 'first', 'normal', 'lineup'].map(() => ({ active: false }));
    popup.statusLabel = label(); popup.modeLabel = label(); popup.powerLabel = label(); popup.advantageLabel = label(); popup.staminaLabel = label();
    popup.statusDot = { color: new Color() };
    popup.monsterArt = { spriteFrame: 'default-monster' };
    popup.advantageBadge = { spriteFrame: null };
    popup.firstTabButton = button('firstTab', { spriteFrame: 'active' });
    popup.normalTabButton = button('normalTab', { spriteFrame: 'inactive' });
    popup.helpButton = button('help'); popup.lineupButton = button('lineup');
    popup.firstTabLabel = label(); popup.normalTabLabel = label();
    popup.mustDropBadge = { active: true };
    popup.rewardSlots = [0, 1, 2, 3, 4].map(() => {
        const slot: any = { active: true, rendered: [] as any[], getComponent: () => ({ render: (data: any) => slot.rendered.push(data) }) };
        return slot;
    });
    popup.lineupPowerLabel = label();
    popup.tabActiveFrame = 'tab-active'; popup.tabInactiveFrame = 'tab-inactive';
    popup.badgeAdvantageFrame = 'badge-advantage'; popup.badgeEvenFrame = 'badge-even'; popup.badgeDisadvantageFrame = 'badge-disadvantage';
    return { popup, handlers, nativeButtons, sprites, tips };
}

function detailOf(overrides: Record<string, unknown> = {}) {
    return {
        unlocked: true, statusText: '已解锁', modeText: '个人挑战', monsterArt: null,
        powerText: '推荐战力 300', staminaText: '消耗行动力 30', advantageText: '战力优势', advantageEdge: 'advantage',
        firstKillDrops: [{ resId: 18501, amount: 500 }, { resId: 18502, amount: 150 }],
        normalDrops: [{ resId: 18503, amount: 15 }],
        firstKillClaimed: false, firstKillTabText: '首杀奖励 (2)', normalTabText: '普通奖励 (1)',
        lineupPowerText: '战力 1245', ...overrides,
    };
}

test('目标详情：战情卡/页签/奖励格/阵容条按数据渲染，切页只换状态不重建节点', () => {
    const { popup, handlers, sprites } = makePopup();
    popup.onInit();
    popup.render({
        title: '腐化幼苗（1 级）', body: '文字正文', icon: 'icon',
        primary: { text: '攻打', enabled: true }, secondary: { text: '定位', enabled: true }, detail: detailOf(),
    });
    assert.equal(popup.titleLabel.string, '腐化幼苗（1 级）');
    assert.equal(popup.infoLayout.active, false);
    assert.ok(popup.detailNodes.every((n: any) => n.active));
    assert.equal(popup.infoBody.string, '');
    assert.equal(popup.statusLabel.string, '已解锁');
    assert.equal(popup.modeLabel.string, '个人挑战');
    assert.equal(popup.monsterArt.spriteFrame, 'default-monster');
    assert.equal(popup.powerLabel.string, '推荐战力 300');
    assert.equal(popup.staminaLabel.string, '消耗行动力 30');
    assert.equal(popup.advantageLabel.string, '战力优势');
    assert.equal(popup.advantageBadge.spriteFrame, 'badge-advantage');
    assert.equal(popup.lineupPowerLabel.string, '战力 1245');
    assert.equal(popup.firstTabLabel.string, '首杀奖励 (2)');
    assert.equal(popup.normalTabLabel.string, '普通奖励 (1)');
    assert.equal(sprites.firstTab.spriteFrame, 'tab-active');
    assert.equal(sprites.normalTab.spriteFrame, 'tab-inactive');
    assert.equal(popup.mustDropBadge.active, true);
    assert.deepEqual(popup.rewardSlots.map((s: any) => s.active), [true, true, false, false, false]);
    assert.deepEqual(plain(popup.rewardSlots[0].rendered), [{ resId: 18501, amount: 500 }]);
    assert.deepEqual(plain(popup.rewardSlots[1].rendered), [{ resId: 18502, amount: 150 }]);

    handlers.normalTab();
    assert.equal(sprites.firstTab.spriteFrame, 'tab-inactive');
    assert.equal(sprites.normalTab.spriteFrame, 'tab-active');
    assert.equal(popup.mustDropBadge.active, false, '非首杀页签不显示必得飘带');
    assert.deepEqual(popup.rewardSlots.map((s: any) => s.active), [true, false, false, false, false]);
    assert.deepEqual(plain(popup.rewardSlots[0].rendered.at(-1)), { resId: 18503, amount: 15 });

    handlers.firstTab();
    assert.equal(sprites.firstTab.spriteFrame, 'tab-active');
    assert.equal(popup.mustDropBadge.active, true);
});

test('战力评估三档颜色切换、首杀已领隐藏飘带、无阵容/未解锁状态回显', () => {
    const { popup } = makePopup();
    popup.onInit();
    const base = { title: 'T', body: '', icon: null, primary: null, secondary: null };
    popup.render({ ...base, detail: detailOf({ advantageEdge: 'even', advantageText: '势均力敌', firstKillClaimed: true }) });
    assert.equal(popup.advantageBadge.spriteFrame, 'badge-even');
    assert.equal(popup.advantageLabel.string, '势均力敌');
    assert.equal(popup.mustDropBadge.active, false, '已领取首杀奖励时不显示必得飘带');
    popup.render({ ...base, detail: detailOf({ advantageEdge: 'disadvantage', advantageText: '战力不足', unlocked: false, statusText: '未解锁', lineupPowerText: '暂未布阵' }) });
    assert.equal(popup.advantageBadge.spriteFrame, 'badge-disadvantage');
    assert.equal(popup.advantageLabel.string, '战力不足');
    assert.equal(popup.statusLabel.string, '未解锁');
    assert.ok(popup.statusDot.color.r < 200, '未解锁时状态点变灰');
    assert.equal(popup.lineupPowerLabel.string, '暂未布阵');
    popup.render({ ...base, detail: detailOf({ monsterArt: 'boss-frame' }) });
    assert.equal(popup.monsterArt.spriteFrame, 'boss-frame', '有野怪美术时覆盖默认图');
});

test('纯文字详情（驻守玩家 / 基地防御 / 迁城确认）走 InfoLayout，按钮与攻击绑定保持一致', () => {
    const { popup, handlers, nativeButtons } = makePopup();
    const roleId = '18446744073709551615';
    let attackTarget = '';
    EventMgr.instance.on(BigMapUiEvent.Intent, ({ intent }: any) => {
        if (intent.kind === 'attackPlayer') attackTarget = intent.roleId;
    }, popup);
    try {
        popup.onInit();
        popup.render({ title: '腐化幼苗（1 级）', body: 'x', icon: null, primary: null, secondary: null, detail: detailOf() });
        const content = { title: '驻守', body: '守军详情', icon: null, primary: null, secondary: null };
        popup.render({ ...content, attack: { text: '进攻', enabled: true, roleId } });
        assert.equal(popup.titleLabel.string, '驻守');
        assert.equal(popup.infoLayout.active, true);
        assert.ok(popup.detailNodes.every((n: any) => n.active === false), '文字模式隐藏战情卡/页签/奖励/阵容条');
        assert.equal(popup.infoBody.string, '守军详情');
        assert.equal(popup.infoThumbnail.node.active, false);
        assert.equal(popup.attackButton.node.active, true);
        handlers.attack();
        assert.equal(attackTarget, roleId);
        popup.render(content);
        assert.equal(popup.attackButton.node.active, false);
        assert.equal(popup.attackLabel.string, '');
        assert.equal(popup.infoThumbnail.spriteFrame, null, '文字模式缩略图清空');
    } finally {
        EventMgr.instance.offTarget(popup);
    }
});

test('详情复用全量覆盖内容与按钮状态，操作派发既有意图，强制关闭不清除新目标', () => {
    const { popup, handlers, nativeButtons } = makePopup();
    const calls: string[] = [];
    EventMgr.instance.on(BigMapUiEvent.Intent, (event: any) => calls.push(event.intent.kind), popup);
    try {
        popup.onInit();
        popup.render({ title: '建筑', body: '升级条件', icon: {},
            primary: { text: '升级', enabled: true }, secondary: { text: '移动', enabled: true } });
        handlers.primary(); handlers.secondary();
        popup.render({ title: '野怪', body: '等待刷新', icon: null,
            primary: { text: '等待刷新', enabled: false }, secondary: null });
        assert.equal(popup.titleLabel.string, '野怪');
        assert.equal(popup.infoThumbnail.node.active, false);
        assert.equal(popup.infoThumbnail.spriteFrame, null);
        assert.equal(nativeButtons.primary.interactable, false);
        assert.equal(popup.secondaryButton.node.active, false);
        assert.equal(popup.secondaryLabel.string, '');
        popup.render(null);
        assert.equal(popup.titleLabel.string, '野怪', '空内容直接忽略，不清掉当前展示');
        popup.onClose(3);
        assert.deepEqual(calls, ['primary', 'secondary']);
        handlers.close();
        assert.deepEqual(calls, ['primary', 'secondary', 'clear']);
        handlers.help();
        handlers.lineup();
        assert.deepEqual(calls, ['primary', 'secondary', 'clear'], '无详情数据时不派出战阵容编辑');
        popup.render({ title: '野怪', body: '', icon: null, primary: null, secondary: null, detail: detailOf() });
        handlers.lineup();
        assert.deepEqual(calls, ['primary', 'secondary', 'clear', 'editLineup']);
    } finally { EventMgr.instance.offTarget(popup); }
});

test('帮助按钮弹出公共 Tips，打开参数带事件作用域时，首次按钮意图就携带 scope', () => {
    const { popup, handlers, tips } = makePopup();
    const scopes: Array<string | undefined> = [];
    EventMgr.instance.on(BigMapUiEvent.Intent, (event: any) => scopes.push(event.scope), popup);
    try {
        popup.onInit();
        popup.onOpen({
            eventScope: 'scope-info', title: '目标', body: '', icon: null,
            primary: { text: '确认', enabled: true }, secondary: null,
        });
        handlers.primary();
        assert.deepEqual(scopes, ['scope-info']);
        handlers.help();
        assert.equal(tips.length, 1);
        assert.equal(typeof tips[0].userData.content, 'string');
        assert.ok(tips[0].userData.content.length > 0);
        assert.equal(tips[0].userData.showCancel, false);
    } finally {
        EventMgr.instance.offTarget(popup);
    }
});

test('详情加载期间换目标只打开一次并使用最新内容，关闭取消在途弹窗；反馈使用公共Toast', async () => {
    let finish: (popup: object) => void = () => {};
    let opens = 0;
    const rendered: string[] = [];
    const cancelled: unknown[] = [];
    const tips: string[] = [];
    const InfoPopup = { open: () => { opens++; return new Promise((resolve) => { finish = resolve; }); } };
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, require: (id: string) => {
        if (id === 'cc') return { _decorator: { ccclass: () => (v: unknown) => v }, Component: class { isValid = true; } };
        if (id.endsWith('/BigMapInfoPopup')) return { BigMapInfoPopup: InfoPopup };
        if (id.endsWith('/PopupManager')) return { PopupManager: { inst: { get: () => null,
            closeByClass: (type: unknown) => cancelled.push(type) } } };
        if (id.endsWith('/PopupDef')) return { PopupCloseReason: { Force: 3 } };
        if (id.endsWith('/Toast')) return { Toast: { show: (text: string) => tips.push(text) } };
        if (id.endsWith('/BigMapTypes')) return bigMapTypes;
        if (id.endsWith('/BigMapViewState')) return bigMapViewState;
        if (id.endsWith('/BigMapCampRoleInfo')) return bigMapCampRoleInfo;
        return {};
    } });
    const page = new exports.BigMapPage();
    const pending = page.showInfoPopup({ title: '旧目标' });
    await page.showInfoPopup({ title: '新目标' });
    assert.equal(opens, 1);
    finish({ render: (content: { title: string }) => rendered.push(content.title) });
    await pending;
    assert.deepEqual(rendered, ['新目标']);
    const closed = page.showInfoPopup({ title: '关闭的目标' });
    page.closeInfoPopup();
    finish({ render: (content: { title: string }) => rendered.push(content.title) });
    await closed;
    assert.deepEqual(cancelled, [InfoPopup]);
    assert.deepEqual(rendered, ['新目标']);
    page.feedback({ ok: false, message: '资源不足' });
    page.feedback({ ok: true, message: '' });
    assert.deepEqual(tips, ['资源不足']);
});