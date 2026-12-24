import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ccStub, loadTsModule } from './helpers/cc-sandbox';

const ANCHOR_PATH = 'assets/script/app/guide/ui/GuideFocusAnchor.ts';
const read = (path: string) => readFileSync(path, 'utf8');

interface IFocusOptions {
    readonly alsoKey?: string;
    readonly handKey?: string;
    readonly hideHand?: boolean;
    readonly hideRing?: boolean;
    readonly priority?: number;
}

interface IAnchor {
    key: string;
    alsoKey: string;
    handKey: string;
    hideHand: boolean;
    hideRing: boolean;
    readonly shownAt: number;
    node: FakeNode | null;
    setFocus(key: string, options?: IFocusOptions): IAnchor;
    clearFocus(): IAnchor;
    isActiveFor(key: string): boolean;
}

interface IAnchorCtor {
    new (): IAnchor;
    attach(node: FakeNode | null, key: string, options?: IFocusOptions): IAnchor | null;
    clearOn(node: FakeNode | null): void;
    findIn(root: FakeNode | null, key: string): IAnchor | null;
}

class FakeNode {
    isValid = true;
    activeInHierarchy = true;
    components: IAnchor[] = [];
    children: FakeNode[] = [];

    getComponent(type: new () => IAnchor): IAnchor | null {
        return this.components.find(component => component instanceof type) ?? null;
    }

    addComponent(type: new () => IAnchor): IAnchor {
        const component = new type();
        component.node = this;
        this.components.push(component);
        return component;
    }

    getComponentsInChildren(type: new () => IAnchor): IAnchor[] {
        const found: IAnchor[] = [];
        const visit = (node: FakeNode): void => {
            for (const component of node.components) {
                if (component instanceof type) found.push(component);
            }
            for (const child of node.children) visit(child);
        };
        visit(this);
        return found;
    }
}

const { exports, unresolved } = loadTsModule<{ GuideFocusAnchor: IAnchorCtor }>(ANCHOR_PATH, {
    modules: { cc: ccStub() },
});
assert.deepEqual(unresolved, [], 'GuideFocusAnchor 不应引用未桩模块');
const GuideFocusAnchor = exports.GuideFocusAnchor;

function makeAnchor(node: FakeNode): IAnchor {
    return node.addComponent(GuideFocusAnchor);
}

test('GuideFocusAnchor：保留 prefab 序列化字段与静态锚点匹配语义', () => {
    const node = new FakeNode();
    const anchor = makeAnchor(node);
    assert.deepEqual(
        { key: anchor.key, alsoKey: anchor.alsoKey, handKey: anchor.handKey, hideHand: anchor.hideHand, hideRing: anchor.hideRing },
        { key: '', alsoKey: '', handKey: '', hideHand: false, hideRing: false },
        'Inspector 字段名与默认值必须保持与 7 个 prefab 序列化数据兼容',
    );
    assert.equal(anchor.shownAt, 0, '预制体静态锚点不声明时排在运行时锚点之前');

    anchor.key = 'Popup/MainGoal';
    assert.equal(anchor.isActiveFor('Popup/MainGoal'), true);
    assert.equal(anchor.isActiveFor('Popup/Other'), false);
    assert.equal(anchor.isActiveFor(''), false);
    node.activeInHierarchy = false;
    assert.equal(anchor.isActiveFor('Popup/MainGoal'), false, '失活节点不参与引导焦点');
});

test('GuideFocusAnchor：setFocus 统一写入多孔配置并维护声明顺序', () => {
    const anchor = makeAnchor(new FakeNode());
    anchor.setFocus('Map/Rewards', { alsoKey: 'Map/Upgrade', handKey: 'Map/Upgrade', hideHand: true, hideRing: true });
    assert.equal(anchor.key, 'Map/Rewards');
    assert.equal(anchor.alsoKey, 'Map/Upgrade');
    assert.equal(anchor.handKey, 'Map/Upgrade');
    assert.equal(anchor.hideHand, true);
    assert.equal(anchor.hideRing, true);
    const order = anchor.shownAt;
    assert.ok(order > 0, '运行时首次声明应获得正序优先级');

    anchor.setFocus('Map/Rewards', { alsoKey: 'Map/Upgrade', handKey: 'Map/Upgrade', hideHand: true, hideRing: true });
    assert.equal(anchor.shownAt, order, '配置未变化时重复 render 不得刷新优先级');

    anchor.setFocus('Map/Other');
    assert.ok(anchor.shownAt > order, '切换到新焦点后应成为最新声明');
    assert.equal(anchor.alsoKey, '', '未传的可选配置必须复位');
    assert.equal(anchor.handKey, '');
    assert.equal(anchor.hideHand, false);
    assert.equal(anchor.hideRing, false);

    anchor.clearFocus();
    assert.equal(anchor.key, '');
    assert.equal(anchor.shownAt, 0);
    anchor.setFocus('', { hideHand: true });
    assert.equal(anchor.key, '', '空 key 等同清空焦点');
});

test('GuideFocusAnchor：同 key 命中多个锚点时取 active 且优先级最高者', () => {
    const root = new FakeNode();
    const oldAnchor = makeAnchor(new FakeNode());
    const newAnchor = makeAnchor(new FakeNode());
    const hiddenAnchor = makeAnchor(new FakeNode());
    root.children.push(oldAnchor.node!, newAnchor.node!, hiddenAnchor.node!);
    oldAnchor.setFocus('Map/Test');
    newAnchor.setFocus('Map/Test');
    hiddenAnchor.setFocus('Map/Test', { priority: 999 });
    hiddenAnchor.node!.activeInHierarchy = false;

    assert.equal(GuideFocusAnchor.findIn(root, 'Map/Test'), newAnchor);
    assert.equal(GuideFocusAnchor.findIn(root, 'Map/Unknown'), null);
    assert.equal(GuideFocusAnchor.findIn(null, 'Map/Test'), null);

    const explicitOld = makeAnchor(new FakeNode());
    const explicitNew = makeAnchor(new FakeNode());
    root.children.push(explicitOld.node!, explicitNew.node!);
    explicitOld.setFocus('Battle/DrawnCard', { priority: 10 });
    explicitNew.setFocus('Battle/DrawnCard', { priority: 20 });
    assert.equal(GuideFocusAnchor.findIn(root, 'Battle/DrawnCard'), explicitNew);
    assert.equal(explicitNew.shownAt, 20, '显式优先级保持调用方传入的排序值');
});

test('GuideFocusAnchor：attach 复用节点已有组件，clearOn 不向非目标节点补挂组件', () => {
    const node = new FakeNode();
    const first = GuideFocusAnchor.attach(node, 'Chest/Unlock', { hideHand: true });
    assert.ok(first);
    assert.equal(node.components.length, 1);
    const second = GuideFocusAnchor.attach(node, 'Chest/Unlock2', { alsoKey: 'Chest/Also' });
    assert.equal(second, first, '重复挂载必须复用已有组件');
    assert.equal(node.components.length, 1);
    assert.equal(first!.key, 'Chest/Unlock2');
    assert.equal(first!.alsoKey, 'Chest/Also');
    assert.equal(first!.hideHand, false);

    GuideFocusAnchor.clearOn(node);
    assert.equal(first!.key, '');
    assert.equal(node.components.length, 1);

    const untouched = new FakeNode();
    GuideFocusAnchor.clearOn(untouched);
    assert.equal(untouched.components.length, 0, '清空焦点不应为了 clear 而新增组件');

    const invalid = new FakeNode();
    invalid.isValid = false;
    assert.equal(GuideFocusAnchor.attach(invalid, 'Chest/Unlock'), null);
    assert.equal(invalid.components.length, 0);
});

test('GuideFocusAnchor：业务调用统一走组件接口，不再手写挂载与 shownAt 赋值', () => {
    const callers = [
        'assets/script/app/card/CardLineupCard.ts',
        'assets/script/app/card/CardLineupPage.ts',
        'assets/script/app/card/CardUpgradePage.ts',
        'assets/script/app/main/ChestBar.ts',
        'assets/script/app/main/LevelInfoPanel.ts',
        'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts',
        'assets/script/app/zcds/view/ZCCardRevealView.ts',
        'assets/script/app/bootstrap/guide/GuideComposition.ts',
        'assets/script/app/bootstrap/guide/GuideFocusResolver.ts',
    ];
    for (const file of callers) {
        const source = read(file);
        assert.doesNotMatch(source, /(?:getComponent|addComponent)\(GuideFocusAnchor\)/,
            `${file} 不应手写 GuideFocusAnchor 的组件查找或补挂`);
        assert.doesNotMatch(source, /\.shownAt\s*=/, `${file} 不应手写 shownAt 优先级`);
        assert.doesNotMatch(source, /\.(?:alsoKey|handKey|hideHand|hideRing)\s*=/, 
            `${file} 不应直接改写焦点配置字段`);
    }
    const resolver = read('assets/script/app/bootstrap/guide/GuideFocusResolver.ts');
    assert.match(resolver, /GuideFocusAnchor\.findIn\(context\.canvas, key\)/,
        '组合层焦点查找应委托给组件自身的查找接口');
});