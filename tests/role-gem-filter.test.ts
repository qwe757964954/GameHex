import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import { RoleEvent, RoleIntent } from '../assets/script/app/role/RoleEvents';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

type Obj = Record<string, any>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(hex[i], 16);
        const b = parseInt(hex[i + 1], 16);
        const c = parseInt(hex[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

function metaUuid(path: string): string {
    return JSON.parse(readFileSync(path + '.meta', 'utf8')).uuid as string;
}

test('宝石筛选弹窗预制体：根节点绑定脚本与全屏 Widget，选项模板绑定按钮与选中底图', () => {
    const prefabPath = 'assets/bundles/main-pages/ui/Role/RoleGemFilterPopup.prefab';
    const L = JSON.parse(readFileSync(prefabPath, 'utf8')) as Obj[];
    const root = L.find((o) => o?.__type__ === 'cc.Node' && o._parent === null)!;
    const popupCid = compressUuid(metaUuid('assets/script/app/role/RoleGemFilterPopup.ts'));
    const optionCid = compressUuid(metaUuid('assets/script/app/role/RoleGemFilterOption.ts'));
    assert.equal(root._name, 'RoleGemFilterPopup');

    const rootComponents = root._components.map((c: Obj) => L[c.__id__]);
    const rootTransform = rootComponents.find((c: Obj) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([rootTransform._contentSize.width, rootTransform._contentSize.height], [720, 1280]);
    const rootWidget = rootComponents.find((c: Obj) => c.__type__ === 'cc.Widget');
    assert.ok(rootWidget, '根节点必须有全屏 Widget');
    assert.deepEqual([rootWidget._alignFlags, rootWidget._top, rootWidget._bottom, rootWidget._left, rootWidget._right], [45, 0, 0, 0, 0]);

    const script = rootComponents.find((c: Obj) => c.__type__ === popupCid);
    assert.ok(script, '根节点必须挂 RoleGemFilterPopup');
    const headerComp = L[script.header.__id__];
    assert.equal(headerComp.__type__ as string, compressUuid(metaUuid('assets/script/app/common/PanelHeader.ts')), 'header 指向 PanelHeader');
    const optionRoot = L[script.optionRoot.__id__];
    assert.equal(optionRoot._name, 'Content');
    const optionRootTypes = optionRoot._components.map((c: Obj) => L[c.__id__].__type__);
    assert.ok(!optionRootTypes.includes('cc.Layout'), '选项容器不得挂自动布局，否则会打乱两列坐标');

    const template = L[script.optionTemplate.__id__];
    assert.equal(template.__type__, optionCid, 'optionTemplate 必须指向 RoleGemFilterOption');
    const templateNode = L[template.node.__id__];
    assert.equal(templateNode._active, false, '模板节点默认隐藏，运行时克隆后打开');
    assert.equal(L[template.label.__id__].__type__, 'cc.Label');
    assert.equal(L[template.selectedBg.__id__]._name, 'SelectedBg');
    const button = templateNode._components.map((c: Obj) => L[c.__id__]).find((c: Obj) => c.__type__ === 'cc.Button');
    assert.ok(button, '选项模板必须有 Button');
    assert.equal(button._transition, 0);
    assert.equal(button._target, null);

    const nonUi = L.filter((o) => o?.__type__ === 'cc.Node' && o._layer !== 33554432);
    assert.equal(nonUi.length, 0, '界面节点必须全部位于 UI_2D 层');
});

test('宝石筛选选项：渲染文案与选中态，点击后派发带 id 与名字的意图事件', () => {
    class FakeEvent {
        constructor(public type: string, public bubbles = false) {}
    }
    const { exports, unresolved } = loadTsModule<{
        RoleGemFilterOption: new () => Obj;
        RoleGemFilterPickEvent: new (id: number, name: string) => { type: string; bubbles: boolean; id: number; name: string };
    }>('assets/script/app/role/RoleGemFilterOption.ts', {
        modules: { cc: ccStub({ Event: FakeEvent }) },
    });
    assert.deepEqual(unresolved, []);

    const listeners: Record<string, () => void> = {};
    const dispatched: any[] = [];
    const option = new exports.RoleGemFilterOption();
    option.node = {
        on: (type: string, handler: () => void, ctx: unknown) => {
            listeners[type] = handler.bind(ctx);
        },
        dispatchEvent: (event: unknown) => dispatched.push(event),
    };
    option.label = { string: '' };
    option.selectedBg = { active: false };
    option.onLoad();

    option.render(401111, '头盔', true);
    assert.equal(option.label.string, '头盔');
    assert.equal(option.selectedBg.active, true);
    option.render(0, '全部', false);
    assert.equal(option.label.string, '全部');
    assert.equal(option.selectedBg.active, false);

    listeners.click();
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, exports.RoleGemFilterPickEvent.TYPE);
    assert.equal(dispatched[0].id, 0);
    assert.equal(dispatched[0].name, '全部');
});

test('宝石筛选弹窗：按两列生成全部选项、回传选择并支持标题关闭', () => {
    class FakeEvent {
        constructor(public type: string, public bubbles = false) {}
    }
    class FakeOption {
        id = -1;
        name = '';
        selected = false;
        constructor(public node: FakeNode) {}
        render(id: number, name: string, selected: boolean): void {
            this.id = id;
            this.name = name;
            this.selected = selected;
        }
    }
    class FakeNode {
        active = true;
        children: FakeNode[] = [];
        parent: FakeNode | null = null;
        position = { x: 0, y: 0, z: 0 };
        component: FakeOption | null = null;
        listeners: Record<string, (...args: any[]) => void> = {};
        constructor(public name = '') {}
        setParent(parent: FakeNode): void { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number, z = 0): void { this.position = { x, y, z }; }
        getComponent(): FakeOption | null { return this.component; }
        on(type: string, handler: (...args: any[]) => void, ctx: unknown): void { this.listeners[type] = handler.bind(ctx); }
        removeFromParent(): void {
            if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
            this.parent = null;
        }
        destroy(): void {}
    }
    const created: FakeOption[] = [];
    const templateNode = new FakeNode('OptionCarrier');
    templateNode.active = false;
    const optionRoot = new FakeNode('Content');
    optionRoot.children.push(templateNode);
    templateNode.parent = optionRoot;

    class PopupBaseStub {
        closed = false;
        closedByButton = false;
        closeByButton(): void { this.closedByButton = true; this.close(); }
        close(): void { this.closed = true; (this as any).onClose(); }
    }

    const emitted: any[] = [];
    const { exports, unresolved } = loadTsModule<{ RoleGemFilterPopup: new () => Obj }>(
        'assets/script/app/role/RoleGemFilterPopup.ts',
        {
            modules: {
                cc: ccStub({
                    Event: FakeEvent,
                    instantiate: (node: FakeNode) => {
                        const clone = new FakeNode(node.name);
                        const option = new FakeOption(clone);
                        clone.component = option;
                        created.push(option);
                        return clone;
                    },
                }),
                '/EventMgr': { EventMgr: { instance: { emit: (...args: any[]) => emitted.push(args) } } },
                '/PopupBase': { PopupBase: PopupBaseStub },
                '/PanelHeader': { PanelHeader: class {} },
                '/RoleEvents': { RoleEvent, RoleIntent },
                '/RoleGemFilterOption': {
                    RoleGemFilterOption: FakeOption,
                    RoleGemFilterPickEvent: class extends FakeEvent {
                        static readonly TYPE = 'role-gem-filter-pick';
                        constructor(public id: number, public name: string) { super('role-gem-filter-pick', true); }
                    },
                },
                '/RoleTexts': { ROLE_TEXTS },
            },
        },
    );
    assert.deepEqual(unresolved, []);

    const popup = new exports.RoleGemFilterPopup();
    let closeHandler: (() => void) | null = null;
    let title = '';
    popup.header = {
        bindClose: (handler: () => void) => { closeHandler = handler; },
        setTitle: (value: string) => { title = value; },
    };
    popup.optionRoot = optionRoot;
    popup.optionTemplate = { node: templateNode };
    popup.onInit();
    assert.equal(templateNode.active, false);

    const filters = [
        { id: 0, name: '全部' },
        { id: 401111, name: '头盔' },
        { id: 401112, name: '胸甲' },
        { id: 401113, name: '武器' },
        { id: 401114, name: '护腿' },
        { id: 401115, name: '护腕' },
        { id: 401116, name: '靴子' },
    ];
    popup.onOpen({ filters, selectedId: 401111 });
    assert.equal(title, ROLE_TEXTS.gemFilter);
    assert.equal(created.length, filters.length);
    assert.deepEqual(created.map((o) => [o.id, o.name, o.selected]), filters.map((f, i) => [f.id, f.name, i === 1]));
    assert.deepEqual(created.slice(0, 4).map((o) => [o.node.position.x, o.node.position.y]), [
        [-135, 140], [135, 140], [-135, 40], [135, 40],
    ]);
    assert.deepEqual([created[6].node.position.x, created[6].node.position.y], [-135, -160]);
    assert.ok(created.every((o) => o.node.active === true));

    const pickListener = optionRoot.listeners['role-gem-filter-pick'];
    assert.ok(pickListener, '弹窗必须监听选项选择事件');
    pickListener(new (class { id = 401113; name = '武器'; })());
    const intentCall = emitted.find((args) => args[0] === RoleEvent.Intent);
    assert.deepEqual(JSON.parse(JSON.stringify(intentCall?.[1])), { kind: RoleIntent.GemFilterPick, id: 401113, name: '武器' });
    assert.equal(popup.closed, true);
    assert.deepEqual(optionRoot.children, [templateNode], '关闭后清理动态选项，仅保留模板');

    popup.closed = false;
    closeHandler?.();
    assert.equal(popup.closedByButton, true);
    assert.equal(popup.closed, true);

    popup.closed = false;
    popup.onOpen({ filters: [] });
    assert.equal(popup.closed, true, '筛选列表为空时直接关闭，不停留空面板');
});