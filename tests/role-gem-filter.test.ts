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

function spriteUuid(name: string): string {
    return metaUuid(`assets/bundles/main-pages/image/role/${name}.png`) + '@f9941';
}

test('宝石筛选弹窗预制体：气泡面板 / 分组标题模板 / 四列按钮模板绑定正确且无暗色遮罩', () => {
    const prefabPath = 'assets/bundles/main-pages/ui/Role/RoleGemFilterPopup.prefab';
    const L = JSON.parse(readFileSync(prefabPath, 'utf8')) as Obj[];
    const root = L.find((o) => o?.__type__ === 'cc.Node' && o._parent === null)!;
    const popupCid = compressUuid(metaUuid('assets/script/app/role/RoleGemFilterPopup.ts'));
    const optionCid = compressUuid(metaUuid('assets/script/app/role/RoleGemFilterOption.ts'));
    const headerCid = compressUuid(metaUuid('assets/script/app/common/PanelHeader.ts'));
    assert.equal(root._name, 'RoleGemFilterPopup');

    const rootComponents = root._components.map((c: Obj) => L[c.__id__]);
    const rootTransform = rootComponents.find((c: Obj) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([rootTransform._contentSize.width, rootTransform._contentSize.height], [720, 1280]);
    const rootWidget = rootComponents.find((c: Obj) => c.__type__ === 'cc.Widget');
    assert.ok(rootWidget, '根节点必须有全屏 Widget');
    assert.deepEqual([rootWidget._alignFlags, rootWidget._top, rootWidget._bottom, rootWidget._left, rootWidget._right], [45, 0, 0, 0, 0]);
    assert.ok(!L.some((o) => o?.__type__ === headerCid), '新效果图无标题牌与关闭按钮，不再挂 PanelHeader');

    const script = rootComponents.find((c: Obj) => c.__type__ === popupCid);
    assert.ok(script, '根节点必须挂 RoleGemFilterPopup');
    const panel = L[script.panel.__id__];
    assert.equal(panel._name, 'Panel');
    assert.deepEqual([panel._lpos.x, panel._lpos.y], [56, -272.5]);
    const panelTransform = L[script.panelTransform.__id__];
    assert.equal(panelTransform.__type__, 'cc.UITransform');
    assert.equal(panelTransform.node.__id__, script.panel.__id__);
    assert.deepEqual([panelTransform._contentSize.width, panelTransform._contentSize.height], [580, 507]);
    const panelSprite = panel._components.map((c: Obj) => L[c.__id__]).find((c: Obj) => c.__type__ === 'cc.Sprite');
    assert.equal(panelSprite._spriteFrame.__uuid__, spriteUuid('role_filter_panel'));
    assert.equal(panelSprite._type, 1, '气泡面板用九宫格纵向伸缩');
    assert.deepEqual(root._children.map((c: Obj) => L[c.__id__]._name), ['Panel'], '效果图无暗色 Dim 遮罩');

    const titleLabel = L[script.sectionTitleTemplate.__id__];
    assert.equal(titleLabel.__type__, 'cc.Label');
    const titleNode = L[titleLabel.node.__id__];
    assert.equal(titleNode._name, 'SectionTitleTemplate');
    assert.equal(titleNode._active, false, '标题模板默认隐藏，运行时克隆后打开');
    assert.equal(titleLabel._string, '部位');
    assert.equal(titleLabel._fontSize, 26);
    assert.equal(titleLabel._lineHeight, 30, '行高不超过标题节点高度，避免 SHRINK 缩字');
    assert.equal(titleLabel._fontFamily, 'Microsoft YaHei');
    assert.equal(titleLabel._horizontalAlign, 0);
    assert.equal(titleLabel._isBold, true);
    assert.deepEqual([titleLabel._color.r, titleLabel._color.g, titleLabel._color.b], [54, 31, 20]);

    const template = L[script.optionTemplate.__id__];
    assert.equal(template.__type__, optionCid, 'optionTemplate 必须指向 RoleGemFilterOption');
    const templateNode = L[template.node.__id__];
    assert.equal(templateNode._name, 'OptionTemplate');
    assert.equal(templateNode._active, false, '模板节点默认隐藏，运行时克隆后打开');
    const templateUi = L[templateNode._components.map((c: Obj) => c.__id__).find((id) => L[id].__type__ === 'cc.UITransform')!];
    assert.deepEqual([templateUi._contentSize.width, templateUi._contentSize.height], [126, 50]);
    const templateSprite = L[template.bg.__id__];
    assert.equal(templateSprite.__type__, 'cc.Sprite');
    assert.equal(templateSprite._spriteFrame.__uuid__, spriteUuid('role_filter_btn_normal'));
    assert.equal(template.normalFrame.__uuid__, spriteUuid('role_filter_btn_normal'));
    assert.equal(template.selectedFrame.__uuid__, spriteUuid('role_filter_btn_selected'));
    const optionLabel = L[template.label.__id__];
    assert.equal(optionLabel.__type__, 'cc.Label');
    assert.equal(optionLabel._fontSize, 22);
    assert.equal(optionLabel._isBold, true);
    assert.equal(optionLabel._enableOutline, false);
    assert.deepEqual([optionLabel._color.r, optionLabel._color.g, optionLabel._color.b], [255, 255, 255]);
    const button = templateNode._components.map((c: Obj) => L[c.__id__]).find((c: Obj) => c.__type__ === 'cc.Button');
    assert.ok(button, '选项模板必须有 Button');
    assert.equal(button._transition, 0);
    assert.equal(button._target, null);

    const nonUi = L.filter((o) => o?.__type__ === 'cc.Node' && o._layer !== 33554432);
    assert.equal(nonUi.length, 0, '界面节点必须全部位于 UI_2D 层');
});

test('宝石筛选选项：渲染文案、选中底图与字色，点击后派发带 id 与名字的意图事件', () => {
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
    option.label = { string: '', color: null };
    option.bg = { spriteFrame: null };
    option.normalFrame = { name: 'normal' };
    option.selectedFrame = { name: 'selected' };
    option.onLoad();

    option.render(401111, '头盔', true);
    assert.equal(option.label.string, '头盔');
    assert.equal(option.bg.spriteFrame, option.selectedFrame);
    assert.equal(option.label.color.r, 75);
    assert.equal(option.label.color.g, 27);
    assert.equal(option.label.color.b, 8);
    option.render(0, '全部', false);
    assert.equal(option.label.string, '全部');
    assert.equal(option.bg.spriteFrame, option.normalFrame);
    assert.deepEqual(
        [option.label.color.r, option.label.color.g, option.label.color.b, option.label.color.a],
        [255, 255, 255, 255],
    );

    listeners.click();
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, exports.RoleGemFilterPickEvent.TYPE);
    assert.equal(dispatched[0].id, 0);
    assert.equal(dispatched[0].name, '全部');
});

function createPopupHarness() {
    class FakeEvent {
        constructor(public type: string, public bubbles = false) {}
    }
    class FakeLabel {
        string = '';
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
        components = new Map<unknown, unknown>();
        listeners: Record<string, (...args: any[]) => void> = {};
        readonly options: FakeOption[] = [];
        readonly labels: FakeLabel[] = [];
        constructor(public name = '') {}
        setParent(parent: FakeNode): void {
            this.parent = parent;
            parent.children.push(this);
        }
        setPosition(x: number, y: number, z = 0): void { this.position = { x, y, z }; }
        getComponent(type: unknown): unknown { return this.components.get(type) ?? null; }
        on(type: string, handler: (...args: any[]) => void, ctx: unknown): void { this.listeners[type] = handler.bind(ctx); }
        removeFromParent(): void {
            if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
            this.parent = null;
        }
        destroy(): void {}
    }
    const createdOptions: FakeOption[] = [];
    const sectionTemplateNode = new FakeNode('SectionTitleTemplate');
    sectionTemplateNode.active = false;
    sectionTemplateNode.components.set(FakeLabel, new FakeLabel());
    const optionTemplateNode = new FakeNode('OptionTemplate');
    optionTemplateNode.active = false;
    const panel = new FakeNode('Panel');
    panel.children.push(sectionTemplateNode, optionTemplateNode);
    sectionTemplateNode.parent = panel;
    optionTemplateNode.parent = panel;
    let panelSize = { width: 0, height: 0 };

    class PopupBaseStub {
        closed = false;
        close(): void { this.closed = true; (this as any).onClose(); }
    }

    const emitted: any[] = [];
    const { exports, unresolved } = loadTsModule<{ RoleGemFilterPopup: new () => Obj }>(
        'assets/script/app/role/RoleGemFilterPopup.ts',
        {
            modules: {
                cc: ccStub({
                    Event: FakeEvent,
                    Label: FakeLabel,
                    instantiate: (node: FakeNode) => {
                        const clone = new FakeNode(node.name);
                        if (node.name === 'SectionTitleTemplate') {
                            const label = new FakeLabel();
                            clone.labels.push(label);
                            clone.components.set(FakeLabel, label);
                        } else if (node.name === 'OptionTemplate') {
                            const option = new FakeOption(clone);
                            clone.options.push(option);
                            clone.components.set(FakeOption, option);
                            createdOptions.push(option);
                        }
                        return clone;
                    },
                }),
                '/EventMgr': { EventMgr: { instance: { emit: (...args: any[]) => emitted.push(args) } } },
                '/PopupBase': { PopupBase: PopupBaseStub },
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
    popup.node = new FakeNode('RoleGemFilterPopup');
    popup.panel = panel;
    popup.panelTransform = {
        setContentSize: (width: number, height: number) => { panelSize = { width, height }; },
    };
    const titleTemplate = sectionTemplateNode.components.get(FakeLabel) as FakeLabel & { node?: FakeNode };
    titleTemplate.node = sectionTemplateNode;
    popup.sectionTitleTemplate = titleTemplate;
    popup.optionTemplate = { node: optionTemplateNode };
    popup.onInit();
    return { popup, panel, emitted, createdOptions, sectionTemplateNode, optionTemplateNode, getPanelSize: () => panelSize };
}

test('宝石筛选弹窗：单分组渲染部位标题与四列网格，选中态回传并清理动态节点', () => {
    const h = createPopupHarness();
    assert.equal(h.sectionTemplateNode.active, false);
    assert.equal(h.optionTemplateNode.active, false);

    const filters = [
        { id: 0, name: '全部' },
        { id: 401111, name: '头盔' },
        { id: 401112, name: '胸甲' },
        { id: 401113, name: '武器' },
        { id: 401114, name: '护腿' },
        { id: 401115, name: '护腕' },
        { id: 401116, name: '靴子' },
    ];
    h.popup.onOpen({ filters, selectedId: 401111 });
    assert.deepEqual(h.getPanelSize(), { width: 580, height: 191 }, '单分组 7 项两行高度');
    assert.deepEqual([h.panel.position.x, h.panel.position.y], [56, -114.5]);
    const titles = h.panel.children.filter((c) => c.name === 'SectionTitleTemplate' && c.active);
    assert.equal(titles.length, 1);
    assert.equal(titles[0].labels[0].string, ROLE_TEXTS.gemFilterPart);
    assert.deepEqual([titles[0].position.x, titles[0].position.y], [-272, 52.5]);

    assert.equal(h.createdOptions.length, filters.length);
    assert.deepEqual(h.createdOptions.map((o) => [o.id, o.name, o.selected]), filters.map((f, i) => [f.id, f.name, i === 1]));
    assert.deepEqual(h.createdOptions.slice(0, 4).map((o) => [o.node.position.x, o.node.position.y]), [
        [-210, 8.5], [-70, 8.5], [70, 8.5], [210, 8.5],
    ]);
    assert.deepEqual(h.createdOptions.slice(4).map((o) => [o.node.position.x, o.node.position.y]), [
        [-210, -49.5], [-70, -49.5], [70, -49.5],
    ]);
    assert.ok(h.createdOptions.every((o) => o.node.active === true));

    const pickListener = h.popup.node.listeners['role-gem-filter-pick'];
    assert.ok(pickListener, '弹窗必须监听选项选择事件');
    pickListener(new (class { id = 401113; name = '武器'; })());
    const intentCall = h.emitted.find((args) => args[0] === RoleEvent.Intent);
    assert.deepEqual(JSON.parse(JSON.stringify(intentCall?.[1])), { kind: RoleIntent.GemFilterPick, id: 401113, name: '武器' });
    assert.equal(h.popup.closed, true);
    assert.deepEqual(h.panel.children, [h.sectionTemplateNode, h.optionTemplateNode], '关闭后清理动态节点，仅保留两个模板');

    h.popup.closed = false;
    h.popup.onOpen({ filters: [] });
    assert.equal(h.popup.closed, true, '筛选列表为空时直接关闭，不停留空面板');
});

test('宝石筛选弹窗：多分组按效果图节奏排布（部位 / 职业 / 种族三组 580x507 尺寸同款）', () => {
    const h = createPopupHarness();
    const make = (prefix: string, count: number) => Array.from({ length: count }, (_unused, i) => ({ id: i, name: `${prefix}${i}` }));
    h.popup.onOpen({
        sections: [
            { title: '部位', filters: make('部位', 7) },
            { title: '职业', filters: make('职业', 5) },
            { title: '种族', filters: make('种族', 5) },
        ],
        selectedId: 0,
    });
    assert.deepEqual(h.getPanelSize(), { width: 580, height: 507 });
    assert.deepEqual([h.panel.position.x, h.panel.position.y], [56, -272.5]);
    const titles = h.panel.children.filter((c) => c.name === 'SectionTitleTemplate' && c.active);
    assert.deepEqual(titles.map((t) => t.labels[0].string), ['部位', '职业', '种族']);
    assert.deepEqual(titles.map((t) => [t.position.x, t.position.y]), [[-272, 210.5], [-272, 52.5], [-272, -105.5]]);

    assert.equal(h.createdOptions.length, 17);
    const firstOfSection = [h.createdOptions[0], h.createdOptions[7], h.createdOptions[12]];
    assert.deepEqual(firstOfSection.map((o) => [o.node.position.x, o.node.position.y]), [
        [-210, 166.5], [-210, 8.5], [-210, -149.5],
    ]);
    assert.ok(h.createdOptions.slice(0, 7).every((o, i) => o.selected === (i === 0)), '仅选中 id 匹配项');
    const pickListener = h.popup.node.listeners['role-gem-filter-pick'];
    assert.ok(pickListener);
    pickListener(new (class { id = 2; name = '职业2'; })());
    assert.deepEqual(JSON.parse(JSON.stringify(h.emitted.find((args) => args[0] === RoleEvent.Intent)?.[1])), {
        kind: RoleIntent.GemFilterPick, id: 2, name: '职业2',
    });
    assert.deepEqual(h.panel.children, [h.sectionTemplateNode, h.optionTemplateNode]);
});