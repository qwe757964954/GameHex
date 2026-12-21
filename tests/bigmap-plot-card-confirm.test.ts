/**
 * 建筑卡二次确认态的生命周期回归。
 *
 * 缺陷：确认态只在 `name / level` 变化时复位，而 `BigMapPageLayout.renderPlotCard(null)`
 * 只关节点、不调 `render(null)` ⇒ 收卡再选同一建筑（或切到同名同等级的另一座田）时，
 * 「确认升级？」还留着，点一下就直接扣资源 / 取消建造。
 *
 * 这里用 cc 沙箱直接驱动组件，钉住三条契约：
 * 1. 收卡（节点失活 → `onDisable`）必须复位；
 * 2. 换建筑（`hexId` 变化）必须复位，哪怕 name / level 完全相同；
 * 3. 确认态下主按钮的可用性仍随 content 刷新（500ms 全量 render 不能停在旧 interactable）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BigMapIntent, BigMapUiEvent } from '../assets/script/app/bigmap/application/BigMapEvents';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

interface IHandler {
    readonly callback: () => void;
    readonly target: unknown;
}

interface IFakeNode {
    active: boolean;
    readonly handlers: Map<string, IHandler>;
    on(type: string, callback: () => void, target?: unknown): void;
    getComponent(): { width: number; height: number };
}

interface IFakeLabel {
    string: string;
    readonly node: IFakeNode;
}

interface IFakeButton {
    interactable: boolean;
    readonly node: IFakeNode;
}

function fakeNode(): IFakeNode {
    return {
        active: true,
        handlers: new Map<string, IHandler>(),
        on(type, callback, target) { this.handlers.set(type, { callback, target }); },
        getComponent() { return { width: 692, height: 180 }; },
    };
}

function fakeLabel(): IFakeLabel {
    return { string: '', node: fakeNode() };
}

function fakeButton(): IFakeButton {
    return { node: fakeNode(), interactable: true };
}

interface IPlotCardContent {
    readonly hexId: number;
    readonly name: string;
    readonly level: number;
    readonly targetLevel: number;
    readonly body: string;
    readonly icon: null;
    readonly busy: boolean;
    readonly remainSeconds: number;
    readonly primary: { readonly text: string; readonly enabled: boolean };
    readonly secondary: { readonly text: string; readonly enabled: boolean } | null;
}

function content(hexId: number, overrides: Partial<IPlotCardContent> = {}): IPlotCardContent {
    return {
        hexId,
        name: '粮食田',
        level: 1,
        targetLevel: 2,
        body: '',
        icon: null,
        busy: false,
        remainSeconds: 0,
        primary: { text: '升级', enabled: true },
        secondary: null,
        ...overrides,
    };
}

interface ICardHarness {
    readonly card: any;
    readonly emitted: Array<{ intent: { kind: string } }>;
    readonly unresolved: readonly string[];
}

function createCard(): ICardHarness {
    const emitted: Array<{ intent: { kind: string } }> = [];
    const loaded = loadTsModule<{ BigMapPlotCard: new () => any }>(
        'assets/script/app/bigmap/view/BigMapPlotCard.ts',
        {
            modules: {
                cc: ccStub(),
                '/EventMgr': {
                    EventMgr: { instance: { emit: (_event: string, payload: { intent: { kind: string } }) => { emitted.push(payload); } } },
                },
                '/BigMapEvents': { BigMapUiEvent, BigMapIntent },
                '/BigMapSkin': { BIGMAP_HUD_COLORS: { card: { r: 72, g: 73, b: 83, a: 232 } } },
                '/BigMapPresentationText': { formatBigMapDuration: (seconds: number) => `${seconds}s` },
            },
        },
    );
    const card: any = new loaded.exports.BigMapPlotCard();
    card.node = fakeNode();
    card.background = {};
    card.thumbnail = { spriteFrame: null, node: fakeNode() };
    card.title = fakeLabel();
    card.status = fakeLabel();
    card.body = fakeLabel();
    card.primaryButton = fakeButton();
    card.primaryLabel = fakeLabel();
    card.secondaryButton = fakeButton();
    card.secondaryLabel = fakeLabel();
    card.closeButton = fakeButton();
    card.onLoad();
    return { card, emitted, unresolved: loaded.unresolved };
}

function clickPrimary(card: any): void {
    const handler = card.primaryButton.node.handlers.get('click') as IHandler | undefined;
    assert.ok(handler, '主按钮必须在 onLoad 绑定 CLICK');
    handler.callback.call(handler.target);
}

test('沙箱桩表完整：BigMapPlotCard 的依赖一个都不缺', () => {
    assert.deepEqual(createCard().unresolved, [], '桩表漏了模块会静默拿到 {}，用例开始测空气');
});

test('建筑卡：收卡再选同一建筑，第一次点击仍只进入确认态', () => {
    const { card, emitted } = createCard();
    const before = content(3);
    card.render(before);
    clickPrimary(card);
    assert.equal(emitted.length, 0, '第一次点击只进入确认态，不能发意图');
    assert.notEqual(card.primaryLabel.string, before.primary.text, '第一次点击后文案必须变成确认文案');

    card.node.active = false;
    card.onDisable();
    card.node.active = true;
    const reopened = content(3);
    card.render(reopened);
    assert.equal(card.primaryLabel.string, reopened.primary.text, '收卡后确认态必须复位，不能带着「确认升级？」回来');

    clickPrimary(card);
    assert.equal(emitted.length, 0, '复位后的第一次点击仍只进入确认态');
    clickPrimary(card);
    assert.equal(emitted.length, 1, '第二下点击才发意图');
    assert.equal(emitted[0].intent.kind, BigMapIntent.Primary);
});

test('建筑卡：切到同名同等级的另一座建筑，确认态必须复位', () => {
    const { card, emitted } = createCard();
    card.render(content(3));
    clickPrimary(card);
    assert.equal(emitted.length, 0);

    const another = content(7);
    card.render(another);
    assert.equal(card.primaryLabel.string, another.primary.text, '换建筑后不能带着上一座的确认态');

    clickPrimary(card);
    assert.equal(emitted.length, 0, '新建筑的第一次点击只进入确认态');
    clickPrimary(card);
    assert.equal(emitted.length, 1, '新建筑的第二下点击才发意图');
});

test('建筑卡：确认态下主按钮可用性仍随 content 刷新', () => {
    const { card } = createCard();
    card.render(content(3));
    clickPrimary(card);
    assert.equal(card.primaryButton.interactable, true);

    const disabled = content(3, { primary: { text: '升级', enabled: false } });
    card.render(disabled);
    assert.equal(card.primaryButton.interactable, false, 'content 禁用时主按钮必须同步不可点');
    assert.notEqual(card.primaryLabel.string, disabled.primary.text, '确认文案仍要盖过常规文案');
});

test('建筑卡：同格施工结束或主按钮动作变化，确认态必须复位', () => {
    const { card, emitted } = createCard();
    const busy = content(3, { busy: true, primary: { text: '取消建造', enabled: true } });
    card.render(busy);
    clickPrimary(card);
    assert.notEqual(card.primaryLabel.string, busy.primary.text);

    const completed = content(3, { busy: false, primary: { text: '升级', enabled: true } });
    card.render(completed);
    assert.equal(card.primaryLabel.string, completed.primary.text, '动作语义变化后不能沿用上一动作的确认态');

    clickPrimary(card);
    assert.equal(emitted.length, 0, '新动作的第一次点击仍只进入确认态');
    clickPrimary(card);
    assert.equal(emitted.length, 1);
});

test('建筑卡：满级卡头只写当前等级，升级中才画目标等级', () => {
    const { card } = createCard();
    card.render(content(3, { level: 10, targetLevel: 11 }));
    assert.equal(card.title.string, '粮食田  Lv.10', '满级没有下一级可升，卡头不能画 → 11');

    card.render(content(3, { level: 3, targetLevel: 4, busy: true }));
    assert.equal(card.title.string, '粮食田  Lv.3 → 4', '施工中才显示目标等级');
});
