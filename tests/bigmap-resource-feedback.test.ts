/**
 * 大地图资源栏反馈（原 `BigMapResourceFeedback` 已并入共享的 `MainResBarSlot`）。
 *
 * 顶栏资源栏改成 `HudTopBar` 公共件后，大地图不再维护自己的数值/飘字/闪白实现；
 * 它只把 `IResBarEntry`（含 `formatAmount` K 缩写与 `amountKnown` 未知态）交给 `ResBar.renderEntries`。
 * 这里把 `MainResBarSlot` 的真代码放进沙箱，验证：
 *  - `playHitOnGain=true`（大地图实例）时数值增加会钉回旧值再滚到新值；
 *  - `playHitOnGain=false`（领地默认）时直接写新值；
 *  - 扣减仍走白闪 + 飘字（不依赖 `playHitOnGain`）；
 *  - `formatAmount`（体力 `/上限`）在滚动中保持后缀；
 *  - `amountKnown:false` 只写 `valueText`，不播反馈并中止进行中的动画。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as feedback from '../assets/script/app/main/MainResBarFeedback';
import { formatResBarAmountText } from '../assets/script/app/main/MainResBarTypes';
import { formatBigMapResourceAmount } from '../assets/script/core/math/CompactNumber';

class FakeColor {
    r: number;
    g: number;
    b: number;
    a: number;
    constructor(r = 0, g = 0, b = 0, a = 255) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
    }
    set(other: number | { r: number; g: number; b: number; a: number }, g?: number, b?: number, a?: number): FakeColor {
        if (typeof other === 'number') {
            this.r = other;
            this.g = g ?? 0;
            this.b = b ?? 0;
            this.a = a ?? 255;
            return this;
        }
        this.r = other.r;
        this.g = other.g;
        this.b = other.b;
        this.a = other.a;
        return this;
    }
    clone(): FakeColor {
        return new FakeColor(this.r, this.g, this.b, this.a);
    }
}

class FakeNode {
    name: string;
    active = true;
    layer = 0;
    isValid = true;
    children: FakeNode[] = [];
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    readonly components: FakeComponent[] = [];
    private attachedTo: FakeNode | null = null;
    constructor(name = '') {
        this.name = name;
    }
    get parent(): FakeNode | null {
        return this.attachedTo;
    }
    set parent(value: FakeNode | null) {
        this.attachedTo = value;
        if (value && !value.children.includes(this)) value.children.push(this);
    }
    setScale(x: number, y: number, z = 1): void {
        this.scale = { x, y, z };
    }
    setParent(value: FakeNode | null): void {
        this.parent = value;
    }
    setPosition(x: number, y: number, z = 0): void {
        this.position = { x, y, z };
    }
    destroy(): void {
        this.isValid = false;
    }
    addComponent<T extends FakeComponent>(Type: new () => T): T {
        const component = new Type();
        component.node = this;
        this.components.push(component);
        return component;
    }
    getComponent<T extends FakeComponent>(Type: new () => T): T | null {
        return (this.components.find((item) => item instanceof Type) as T | undefined) ?? null;
    }
    on(_event: string, _callback: unknown, _target?: unknown): void {}
}

class FakeComponent {
    node!: FakeNode;
    isValid = true;
}

class FakeUITransform extends FakeComponent {
    width = 132;
    height = 40;
    anchorX = 0.5;
    anchorY = 0.5;
    setAnchorPoint(x: number, y: number): void {
        this.anchorX = x;
        this.anchorY = y;
    }
}

class FakeLabelOutline extends FakeComponent {
    color = new FakeColor(0, 0, 0, 255);
    width = 0;
}

class FakeLabel extends FakeComponent {
    static Overflow = { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };
    string = '';
    color = new FakeColor(255, 255, 255, 255);
    useSystemFont = true;
    font: unknown = null;
    fontFamily = 'Arial';
    fontSize = 22;
    lineHeight = 24;
    isBold = false;
    isItalic = false;
    horizontalAlign = 2;
    verticalAlign = 1;
    enableWrapText = false;
    overflow = 2;
}

class FakeSprite extends FakeComponent {
    static SizeMode = { CUSTOM: 0 };
    trim = true;
    sizeMode = 0;
    spriteFrame: unknown = null;
}

const SLOT = 'assets/script/app/main/MainResBarSlot.ts';

type SlotEntry = {
    key: string;
    iconArt: string;
    amount: number;
    cap: number;
    valueText: string;
    amountKnown: boolean;
    showPlus: boolean;
    formatAmount?: (amount: number, cap: number) => string;
};

/** 大地图口径：K 缩写 + 体力 `/上限` 后缀，与 `BigMapTopHud.buildEntries` 同口径。 */
function entryOf(key: string, amount: number, cap = 0, over: Partial<SlotEntry> = {}): SlotEntry {
    const withCap = (value: number, valueCap: number): string => formatBigMapResourceAmount(value)
        + (key === 'stamina' && Number.isFinite(valueCap) && valueCap > 0 ? `/${Math.floor(valueCap)}` : '');
    const known = over.amountKnown !== false;
    return {
        key,
        iconArt: '',
        amount,
        cap,
        valueText: known ? withCap(amount, cap) : '—',
        amountKnown: known,
        showPlus: false,
        formatAmount: known ? withCap : undefined,
        ...over,
    };
}

/** 把 `MainResBarSlot.ts` 转译后塞进沙箱（真代码，只有 `cc` 与取图那一层是桩）。 */
function loadSlotClass(): new () => {
    node: FakeNode;
    icon: FakeSprite;
    valueLabel: FakeLabel;
    plus: null;
    playHitOnGain: boolean;
    onLoad(): void;
    render(slot: SlotEntry | null): void;
    step(dt: number): boolean;
    playHitFeedback(amount: number, next?: SlotEntry | null): void;
    spendDeltaOf(amount: number): number;
    cancelFeedback(): void;
    readonly isFeedbackPlaying: boolean;
} {
    const code = ts.transpileModule(readFileSync(SLOT, 'utf8'), {
        compilerOptions: {
            experimentalDecorators: true,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
    }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports,
        require: (id: string) => {
            if (id === 'cc') {
                return {
                    _decorator: { ccclass: () => (target: unknown) => target, property: () => () => undefined },
                    Button: { EventType: { CLICK: 'click' } },
                    Color: FakeColor,
                    Component: FakeComponent,
                    Label: FakeLabel,
                    Prefab: class {},
                    instantiate: (prefab: { make: () => FakeNode }) => prefab.make(),
                    LabelOutline: FakeLabelOutline,
                    Node: FakeNode,
                    Sprite: FakeSprite,
                    SpriteFrame: class {},
                    UITransform: FakeUITransform,
                };
            }
            if (id.endsWith('/EventMgr')) return { EventMgr: { instance: { emit: () => undefined } } };
            if (id.endsWith('/ResTypes')) return { ResBarEvent: { SlotClick: 'ResBar.SlotClick' } };
            if (id.endsWith('/MainResBarFeedback')) return feedback;
            if (id.endsWith('/MainResBarTypes')) return { formatResBarAmountText };
            if (id.endsWith('/MainResBarArt')) return { loadResBarSprite: () => Promise.resolve(null) };
            throw new Error(`Unexpected dependency: ${id}`);
        },
    });
    return exports.MainResBarSlot as never;
}

function makeSlot(playHitOnGain: boolean, initial: SlotEntry = entryOf('grain', 1000)) {
    const SlotClass = loadSlotClass();
    const slot = new SlotClass();
    slot.playHitOnGain = playHitOnGain;
    slot.node = new FakeNode('Res0');
    slot.node.addComponent(FakeUITransform);
    slot.icon = new FakeSprite();
    slot.icon.node = new FakeNode('Icon');
    slot.valueLabel = new FakeLabel();
    slot.valueLabel.node = new FakeNode('Value');
    slot.valueLabel.node.position = { x: 7.5, y: 0, z: 0 };
    slot.onLoad();
    slot.render(initial);
    return { slot, label: slot.valueLabel, icon: slot.icon };
}

test('首帧只建立基线：写入 valueText，不触发增减反馈', () => {
    const { slot, label } = makeSlot(true);
    assert.equal(label.string, '1.0K');
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(slot.spendDeltaOf(1000), 0, '同值不是扣除');
});

test('playHitOnGain=true（大地图）：数值增加钉回旧值，随后滚动到新值', () => {
    const { slot, label } = makeSlot(true);
    slot.render(entryOf('grain', 1300));
    assert.equal(label.string, '1.0K', '起播瞬间钉回旧值');
    assert.equal(slot.isFeedbackPlaying, true);
    // 先在 0.2s 处抽一帧，再在 1s 处收尾，确保 mid-state 也走的是 formatAmount，不是短路。
    slot.step(0.2);
    assert.notEqual(label.string, '1.0K');
    assert.notEqual(label.string, '1.3K');
    slot.step(1);
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(label.string, '1.3K');
    assert.equal(label.node.scale.x, 1, '收尾缩放回 1');
    assert.equal(label.node.position.y, 0, '命中反馈不动位置');
});

test('playHitOnGain=false（领地默认）：增加直接写新值，不播反馈', () => {
    const { slot, label } = makeSlot(false);
    slot.render(entryOf('grain', 1300));
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(label.string, '1.3K');
});

test('扣减不受 playHitOnGain 影响：钉回扣前值滚动后再落到扣后值', () => {
    const { slot, label } = makeSlot(false, entryOf('grain', 1000));
    slot.render(entryOf('grain', 700));
    assert.equal(slot.spendDeltaOf(700), 0, '基线已更新到 700');
    assert.equal(label.string, '1.0K', '扣除起手钉回扣前值');
    assert.equal(slot.isFeedbackPlaying, true);
    slot.step(2);
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(label.string, '700');
});

test('formatAmount 保留体力 `/上限` 后缀，滚动中也不丢', () => {
    const { slot, label } = makeSlot(false, entryOf('stamina', 1200, 100));
    assert.equal(label.string, '1.2K/100');
    slot.render(entryOf('stamina', 1000, 100));
    assert.equal(label.string, '1.2K/100', '先钉住扣前值');
    slot.step(2);
    assert.equal(label.string, '1.0K/100');
});

test('amountKnown=false：只写 valueText，不播反馈；恢复已知后也不补演', () => {
    const { slot, label } = makeSlot(true);
    slot.render(entryOf('stamina', 0, 100, { amountKnown: false, valueText: '12s' }));
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(label.string, '12s');
    assert.equal(slot.step(0.5), false, '未知态下 step 不能覆写 Label');
    assert.equal(label.string, '12s');
    slot.render(entryOf('stamina', 900, 100));
    assert.equal(slot.isFeedbackPlaying, false, '未知后首帧只建基线，不补演');
    assert.equal(label.string, '900/100');
});

test('反馈播放中变为未知：中止动画、复原缩放/位置并写未知文本', () => {
    const { slot, label } = makeSlot(true);
    slot.render(entryOf('grain', 1300));
    assert.equal(slot.isFeedbackPlaying, true);
    slot.step(0.1);
    slot.render(entryOf('stamina', 0, 0, { amountKnown: false, valueText: '—' }));
    assert.equal(slot.isFeedbackPlaying, false);
    assert.equal(label.string, '—');
    assert.equal(label.node.scale.x, 1);
    assert.equal(label.node.position.y, 0);
    assert.equal(slot.step(0.5), false, '中止后不能再改 Label');
    assert.equal(label.string, '—');
});