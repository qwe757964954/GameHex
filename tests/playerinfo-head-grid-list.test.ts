import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

const FILE = 'assets/script/app/playerinfo/HeadGridList.ts';

class FakeUITransform {
    width: number;
    height: number;
    contentSize: { width: number; height: number };

    constructor(width = 0, height = 0) {
        this.width = width;
        this.height = height;
        this.contentSize = { width, height };
    }

    setContentSize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.contentSize = { width, height };
    }
}

class FakeLayout {
    constraintNum = 4;
    spacingY = 12;
}

class FakeNode {
    static EventType = {
        TOUCH_START: 'touch-start',
        TOUCH_MOVE: 'touch-move',
        TOUCH_END: 'touch-end',
        TOUCH_CANCEL: 'touch-cancel',
    };

    name: string;
    active = true;
    isValid = true;
    children: FakeNode[] = [];
    parent: FakeNode | null = null;
    position = { x: 0, y: 0, z: 0 };
    components = new Map<unknown, unknown>();
    listeners: Array<{ type: string; callback: (arg?: any) => void; target: unknown; useCapture: boolean }> = [];

    constructor(name = '') {
        this.name = name;
    }

    addChild(node: FakeNode): void {
        node.parent = this;
        this.children.push(node);
    }

    getComponent(type: unknown): unknown {
        return this.components.get(type);
    }

    on(type: string, callback: (arg?: any) => void, target?: unknown, useCapture = false): void {
        this.listeners.push({ type, callback, target, useCapture });
    }

    off(type: string, callback: (arg?: any) => void, target?: unknown, useCapture = false): void {
        const index = this.listeners.findIndex(
            (item) => item.type === type && item.callback === callback && item.target === target && item.useCapture === useCapture,
        );
        if (index >= 0) this.listeners.splice(index, 1);
    }

    emit(): void {}
}

interface IGridFixture {
    grid: any;
    headList: FakeNode;
    slots: FakeNode[];
}

function makeGrid(): IGridFixture {
    const { exports, unresolved } = loadTsModule<{ HeadGridList: new () => any }>(FILE, {
        modules: { cc: ccStub({ Node: FakeNode, UITransform: FakeUITransform, Layout: FakeLayout }) },
    });
    assert.deepEqual(unresolved, []);

    const headList = new FakeNode('HeadList');
    headList.components.set(FakeUITransform, new FakeUITransform(480, 228));

    const content = new FakeNode('Content');
    content.components.set(FakeUITransform, new FakeUITransform(480, 228));
    content.components.set(FakeLayout, new FakeLayout());
    headList.addChild(content);

    const slots: FakeNode[] = [];
    for (let i = 0; i < 8; i += 1) {
        const slot = new FakeNode(`Slot${i + 1}`);
        slot.components.set(FakeUITransform, new FakeUITransform(108, 108));
        content.addChild(slot);
        slots.push(slot);
    }

    const grid = new exports.HeadGridList();
    grid.node = headList;
    grid.content = content;
    grid.onLoad();
    grid.refreshList(35);
    return { grid, headList, slots };
}

function touchEvent(y: number): { getUILocation: () => { x: number; y: number } } {
    return { getUILocation: () => ({ x: 0, y }) };
}

function dispatchCapture(headList: FakeNode, type: string, event: unknown): void {
    for (const listener of headList.listeners) {
        if (listener.type === type && listener.useCapture) {
            listener.callback.call(listener.target, event);
        }
    }
}

function emitSlotClick(slot: FakeNode): void {
    for (const listener of slot.listeners) {
        if (listener.type === 'click' && !listener.useCapture) {
            listener.callback.call(listener.target, { node: slot });
        }
    }
}

test('★ HeadGridList 触摸监听绑定在捕获阶段，并在销毁时解绑', () => {
    const { grid, headList } = makeGrid();
    for (const type of [FakeNode.EventType.TOUCH_START, FakeNode.EventType.TOUCH_MOVE, FakeNode.EventType.TOUCH_END, FakeNode.EventType.TOUCH_CANCEL]) {
        const listener = headList.listeners.find((item) => item.type === type);
        assert.ok(listener, `未绑定 ${type}`);
        assert.equal(listener?.useCapture, true, `${type} 必须走捕获阶段，否则会被槽位 Button 吞掉`);
    }
    grid.onDestroy();
    assert.equal(headList.listeners.length, 0, 'onDestroy 后不应残留触摸监听');
});

test('★ 拖拽不触发点击：从头像槽位按住上滑翻页，松手时不触发 onItemClick', () => {
    const { grid, headList, slots } = makeGrid();
    const clicked: number[] = [];
    grid.onItemClick = (dataIndex: number) => clicked.push(dataIndex);

    emitSlotClick(slots[0]);
    assert.deepEqual(clicked, [0], '轻点槽位应触发一次 onItemClick');

    clicked.length = 0;
    dispatchCapture(headList, FakeNode.EventType.TOUCH_START, touchEvent(300));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_MOVE, touchEvent(176));
    assert.equal(grid.topRow, 1, '上滑超过半行应翻到下一行');
    assert.equal(grid.slotDataIndexOf(0), 4, '翻页后槽位应重绑到第 2 行数据');
    dispatchCapture(headList, FakeNode.EventType.TOUCH_END, touchEvent(176));

    emitSlotClick(slots[0]);
    assert.deepEqual(clicked, [], '拖拽松手后的 CLICK 不应触发 onItemClick');
});

test('★ 槽位无尺寸且无间距时刷新与滑动不产生 NaN / Infinity', () => {
    const { grid, headList, slots } = makeGrid();
    for (const slot of slots) slot.components.set(FakeUITransform, new FakeUITransform(0, 0));
    const layout = grid.content.getComponent(FakeLayout) as FakeLayout;
    layout.spacingY = 0;

    grid.refreshList(35);
    dispatchCapture(headList, FakeNode.EventType.TOUCH_START, touchEvent(300));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_MOVE, touchEvent(100));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_END, touchEvent(100));
    assert.equal(grid.topRow, 0);
    assert.ok(Number.isFinite(grid.topRow));
});

test('★ 拖动后点击恢复：拖拽结束后下一轮轻点槽位仍能触发 onItemClick', () => {
    const { grid, headList, slots } = makeGrid();
    const clicked: number[] = [];
    grid.onItemClick = (dataIndex: number) => clicked.push(dataIndex);

    dispatchCapture(headList, FakeNode.EventType.TOUCH_START, touchEvent(300));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_MOVE, touchEvent(176));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_END, touchEvent(176));
    emitSlotClick(slots[0]);
    assert.deepEqual(clicked, [], '前一轮拖拽的 CLICK 仍应被拦截');

    dispatchCapture(headList, FakeNode.EventType.TOUCH_START, touchEvent(200));
    dispatchCapture(headList, FakeNode.EventType.TOUCH_END, touchEvent(200));
    emitSlotClick(slots[0]);
    assert.deepEqual(clicked, [4], '新一轮轻点必须恢复点击，且命中翻页后的数据下标');

    emitSlotClick(slots[1]);
    assert.deepEqual(clicked, [4, 5], '同一轮轻点后其他槽位也应可点击');
});