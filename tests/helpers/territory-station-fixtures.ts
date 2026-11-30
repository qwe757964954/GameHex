/**
 * `TerritoryStationView` 的 **VM 夹具** —— 把真实源码转译进一个隔离的 `vm` 上下文，
 * `cc` 只打最小桩。
 *
 * 原来这套 Fake* / loader 就写在 `tests/territory-station-batching.test.ts` 里；
 * 2026-10-16 的 row14（建筑生成抖动 + 建筑展示滞后）需要在**另一个**用例文件里
 * 用同一套桩（抖动要断言 `Icon` 节点的缩放因子），才搬到 `helpers/` 里共用。
 *
 * ⚠️ `require` 是**白名单式**的：视图每多一个 import，这里就要补一条，
 * 否则整组用例会以「Unexpected require」一起红（看起来像产品代码问题）。
 * `core/hex/ShakePresentation` 那条特意转译**真模块**（它零依赖）——
 * 桩里抄一份数字的话，「120% 拉伸量」改错了两边一起绿。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as MapMarkerBadge from '../../assets/script/app/common/MapMarkerBadge';
import * as TerritoryChestBubble from '../../assets/script/app/territory/model/TerritoryChestBubble';
import * as TerritoryLevelBubble from '../../assets/script/app/territory/model/TerritoryLevelBubble';
import * as TerritoryConditionBadge from '../../assets/script/app/territory/model/TerritoryConditionBadge';
import * as TerritorySilverChestOpen from '../../assets/script/app/territory/model/TerritorySilverChestOpen';
import * as TerritoryUiEvents from '../../assets/script/app/territory/application/TerritoryEvents';
import * as TerritoryViewEvents from '../../assets/script/app/territory/view/TerritoryEvents';

type Listener = { readonly callback: (...args: unknown[]) => void; readonly target: unknown };

/** 组件侧 `EventMgr.emit` 的记录（`TerritoryStationView` 现在发 `STATION_TAP`）。 */
export const stationEmitLog: string[] = [];

export class FakeVec3 {
    constructor(public x = 0, public y = 0, public z = 0) {}

    clone(): FakeVec3 {
        return new FakeVec3(this.x, this.y, this.z);
    }
}

/**
 * `UITransform` 的最小模型：视图只读 `contentSize`。
 *
 *  `width` 可变是**故意的** —— 条件模式下 `CaptionLabel` 的 `overflow` 被切成 `NONE`，
 *  引擎会把**实测文本宽**写回 `contentSize`，用例就靠改这个值来模拟引擎量文本。
 */
export class FakeUITransform {
    constructor(public contentSize: { width: number; height: number } = { width: 0, height: 0 }) {}
    setContentSize(width: number, height: number): void { this.contentSize = { width, height }; }
}

export class FakeUIOpacity { opacity = 255; }
export class FakeGraphics {
    clear(): void {}
    roundRect(): void {}
    fill(): void {}
    stroke(): void {}
}

export class FakeNode {
    active = true;
    angle = 0;
    isValid = true;
    position = new FakeVec3();
    parent: FakeNode | null = null;
    destroyCount = 0;
    scale = new FakeVec3(1, 1, 1);
    /** 见 `FakeUITransform`；`withTransform` 挂上去，`makeStationView` 再注入到视图的 `@property` 字段。 */
    uiTransform: FakeUITransform | null = null;
    private readonly components = new Map<unknown, object>();
    private readonly listeners = new Map<string, Listener[]>();

    constructor(readonly name: string) {}

    setParent(parent: FakeNode): void {
        this.parent = parent;
    }

    setPosition(x: number | FakeVec3, y?: number, z?: number): void {
        this.position = x instanceof FakeVec3 ? x.clone() : new FakeVec3(x, y ?? 0, z ?? 0);
    }

    setScale(x: number, y: number, z: number): void {
        this.scale = new FakeVec3(x, y, z);
    }

    getComponent(type?: unknown): unknown {
        if (!type || type === FakeUITransform) return this.uiTransform;
        return this.components.get(type) ?? null;
    }

    addComponent<T extends object>(type: new () => T): T {
        const component = new type();
        Object.assign(component, { node: this });
        this.components.set(type, component);
        if (component instanceof FakeUITransform) this.uiTransform = component;
        return component;
    }

    /** 幂等（与 cc `EventTarget.on` 同语义）：同 (event, callback, target) 只注册一份。 */
    on(event: string, callback: (...args: unknown[]) => void, target: unknown): void {
        const listeners = this.listeners.get(event) ?? [];
        if (listeners.some((entry) => entry.callback === callback && entry.target === target)) return;
        listeners.push({ callback, target });
        this.listeners.set(event, listeners);
    }

    off(event: string, callback: (...args: unknown[]) => void, target: unknown): void {
        const listeners = this.listeners.get(event) ?? [];
        this.listeners.set(event, listeners.filter((entry) => entry.callback !== callback || entry.target !== target));
    }

    emit(event: string, ...args: unknown[]): void {
        for (const { callback } of this.listeners.get(event) ?? []) callback(...args);
    }

    listenerCount(event: string): number {
        return this.listeners.get(event)?.length ?? 0;
    }

    destroy(): void {
        this.destroyCount += 1;
        this.isValid = false;
    }
}

export class FakeComponent {
    node = null! as FakeNode;
}

export class FakeButton extends FakeComponent {
    static readonly EventType = { CLICK: 'click' };
    static readonly Transition = { NONE: 0 };
    interactable = true;
}

export class FakeSprite extends FakeComponent {
    static readonly Type = { SIMPLE: 0, SLICED: 1 };
    static readonly SizeMode = { CUSTOM: 0 };
    sizeMode = 1;
    trim = true;
    spriteFrame: unknown = null;
    enabled = true;
    color = new FakeColor();
    type = FakeSprite.Type.SLICED;
}

export class FakeLabel extends FakeComponent {
    /** 与 `cc.Label.Overflow` 同值；初始值按 prefab 抄（`CaptionLabel` 是 `SHRINK`）。 */
    static readonly Overflow = { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };
    static readonly HorizontalAlign = { CENTER: 1 };
    static readonly VerticalAlign = { CENTER: 1 };

    string = '';
    overflow = FakeLabel.Overflow.SHRINK;
    color = new FakeColor(62, 43, 30, 255);
}

export class FakeColor {
    static readonly WHITE = new FakeColor(255, 255, 255, 255);

    constructor(
        readonly r = 0,
        readonly g = 0,
        readonly b = 0,
        readonly a = 255,
    ) {}

    clone(): FakeColor {
        return new FakeColor(this.r, this.g, this.b, this.a);
    }

    equals(other: FakeColor): boolean {
        return this.r === other.r && this.g === other.g && this.b === other.b && this.a === other.a;
    }
}

export interface StationLayers {
    readonly icon: FakeNode;
    readonly caption: FakeNode;
    readonly text: FakeNode;
    readonly badge: FakeNode;
    readonly hit: FakeNode;
}

export interface StationRenderContent {
    readonly site: unknown;
    readonly icon: unknown;
    readonly isCondition?: boolean;
    readonly conditionIcon?: unknown;
    readonly conditionTextColor?: FakeColor;
    /** 条件模式价格行**之上**那颗宝箱图标（2026-11-10，`icon_baoxiang`）；缺省 = 没有。 */
    readonly conditionChestIcon?: unknown;
    /** 建筑表 `buildSize` 的大小倍率（`applyIconPlacement` 的第二乘数）。 */
    readonly iconScale?: number;
    /** 底部对齐（69008~69015）：可见底边压格心，而不是可见中心压格心。 */
    readonly bottomAnchor?: boolean;
    readonly caption: string;
    readonly tint: FakeColor;
    readonly badge: string;
    readonly levelBubble?: string;
    readonly levelBubbleIcon?: unknown;
    readonly levelBubbleFrame?: unknown;
    readonly levelBubblePortrait?: unknown;
    readonly levelBubbleAvatarFrame?: unknown;
    readonly levelBubbleLevelFrame?: unknown;
    readonly levelBubbleLevel?: number;
    /** 2026-11-23 已通关 PVP：蓝底方图 + 问号徽标，无文字。 */
    readonly levelBubblePvpBadge?: boolean;
    /** 2026-11-11 预告关卡：未解锁条件格也要显示编号气泡。 */
    readonly previewBubble?: boolean;
    /** 预告气泡按虚影建筑抬升用的锚点帧（与 syncGhosts 同源）。 */
    readonly levelBubbleAnchorFrame?: unknown;
    readonly interactive: boolean;
    readonly isLoading?: boolean;
    /** 需求 row14：建筑展示滞后期间整站不显示（见 `ITerritoryStationRender.hidden`）。 */
    readonly hidden?: boolean;
}

export interface StationView {
    node: FakeNode;
    button: FakeButton;
    iconSprite: FakeSprite;
    captionSprite: FakeSprite;
    captionLabel: FakeLabel;
    badgeLabel: FakeLabel;
    /** 面板绑定（prefab 序列化）的 `UITransform`——夹具注入对应节点的 `FakeUITransform`。 */
    iconTransform: FakeUITransform;
    captionIconTransform: FakeUITransform;
    captionTextTransform: FakeUITransform;
    /** `LevelBubble` 子树：prefab 持有几何，视图只换帧 / 切显隐。 */
    levelBubbleNode: FakeNode;
    levelBubbleTransform: FakeUITransform;
    levelBubbleSprite: FakeSprite;
    levelBubbleButton: FakeButton;
    levelBubbleAvatarFrameSprite: FakeSprite;
    levelBubbleIconSprite: FakeSprite;
    levelBubbleIconTransform: FakeUITransform;
    levelBubbleLevelBadgeSprite: FakeSprite;
    levelBubbleLevelLabel: FakeLabel;
    /** `ChestBubble` 子树：宝箱提示气泡，与 `LevelBubble` 互斥；几何 / 文字样式全在 prefab。 */
    chestBubbleNode: FakeNode;
    chestBubbleTransform: FakeUITransform;
    chestBubbleSprite: FakeSprite;
    chestBubbleButton: FakeButton;
    chestBubbleIconSprite: FakeSprite;
    chestBubbleLabel: FakeLabel;
    initialize(layers: StationLayers, clickable?: boolean): void;
    setMapPosition(x: number, y: number, z?: number): void;
    render(content: StationRenderContent): void;
    setSpawnOpacity(value: number): void;
    /** 宝箱提示气泡的显示开关（2026-11-02）；视图真方法，夹具接口同步声明。 */
    setHintBubbleSuppressed(suppressed: boolean): void;
    /**
     * 「银币图标 + 数字」的生成缩放系数（「未解锁 → 可激活」的 1s 过渡，2026-11-09）。
     *
     *  乘在 `CONDITION_ICON_SCALE(0.85)` / `CONDITION_VALUE_SCALE(1.2)` 上，1 = 完全展开、
     *  0 = 还没长出来；退出条件模式自动归 1（站点节点池化复用）。
     */
    setConditionSpawnScale(scale: number): void;
    /**
     * 「银币宝箱」独立打开动画（2026-11-10）：icon 放大 → 缩小 → 消失。
     * 返回 `false` = 这一刻没有可播的宝箱图；纯表现，不接管奖励结算。
     */
    playSilverChestIconPop(): boolean;
    /** 建筑生成抖动（需求 row14）：登记起点。 */
    playBuildingShake(): void;
    /** 建筑生成抖动：逐帧推进（引擎每帧调）。 */
    update(deltaTime: number): void;
    dispose(): void;
    onDestroy(): void;
}

/** `core/hex/ShakePresentation` 的真数值（零依赖，直接转译真源）。 */
let shakeCoreCache: Record<string, unknown> | null = null;

function loadShakeCore(): Record<string, unknown> {
    if (shakeCoreCache) return shakeCoreCache;
    const code = ts.transpileModule(readFileSync('assets/script/core/hex/ShakePresentation.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context: Record<string, unknown> = {
        exports: {},
        module: { exports: {} },
        require: (id: string) => {
            throw new Error(`ShakePresentation 必须保持零依赖，但 require 了 ${id}`);
        },
    };
    context.module = { exports: context.exports };
    runInNewContext(code, context);
    shakeCoreCache = context.exports as Record<string, unknown>;
    return shakeCoreCache;
}

export function loadTerritoryStationView(): new () => StationView {
    return (loadTerritoryStationModule() as unknown as { TerritoryStationView: new () => StationView })
        .TerritoryStationView;
}

/**
 * 取 `TerritoryStationView.ts` 的**整个模块导出**（不只是类）。
 *
 * 2026-10-27：新增了 `TERRITORY_BOTTOM_ANCHOR_BUILD_IDS` / `territoryUsesBottomAnchor` 两个
 * 纯函数导出，「底部对齐白名单」要在**真实模块**上断言，而不是把 69008~69015 抄进用例里
 * ——抄一遍就等于两边各改一半也能一起绿。
 */
export function loadTerritoryStationModule(): Record<string, unknown> {
    const source = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
    const code = ts.transpileModule(source, {
        compilerOptions: {
            experimentalDecorators: true,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
    }).outputText;
    const context: Record<string, unknown> = {
        exports: {},
        module: { exports: {} },
        require: (id: string) => {
            if (id === 'cc') {
                return {
                    _decorator: {
                        ccclass: () => (value: unknown) => value,
                        property: () => () => undefined,
                    },
                    Button: FakeButton,
                    Color: FakeColor,
                    Component: FakeComponent,
                    Graphics: FakeGraphics,
                    Label: FakeLabel,
                    Node: FakeNode,
                    Sprite: FakeSprite,
                    SpriteFrame: class {},
                    UITransform: FakeUITransform,
                    UIOpacity: FakeUIOpacity,
                    Vec3: FakeVec3,
                };
            }
            // 曲线真源：转译真模块（不是抄数字）。
            if (id.endsWith('/ShakePresentation')) return loadShakeCore();
            if (id.endsWith('/MapMarkerBadge')) return MapMarkerBadge;
            // 宝箱气泡的底图尺寸 / 排版常量（2026-11-02 换 `frame_04` 时新增）⇒ 给**真模块**。
            // 抄一份常量会让「视图用的尺寸」和「用例钉的尺寸」各自漂。
            if (id.endsWith('/TerritoryChestBubble')) return TerritoryChestBubble;
            if (id.endsWith('/TerritoryLevelBubble')) return TerritoryLevelBubble;
            // 「宝箱 icon + 价格行」的竖直排版（2026-11-10）⇒ 给**真模块**：
            // 抄一份公式会让「视图怎么摆」和「用例钉的位置」各自漂。
            if (id.endsWith('/TerritoryConditionBadge')) return TerritoryConditionBadge;
            // 「银币宝箱」独立打开动画的时间轴（2026-11-10）⇒ 给**真模块**：
            // 用例要按真曲线断言 icon 缩到 0，抄一份倍率会让两边各改一半也一起绿。
            if (id.endsWith('/TerritorySilverChestOpen')) return TerritorySilverChestOpen;
            // 「章节入口」那条 UI 事件（2026-11-03）：给**真模块** —— 用例要按真常量断言
            // `emit` 出去的字符串，桩里抄一份就会"改了一边两边都绿"。
            if (id === '../application/TerritoryEvents') return TerritoryUiEvents;
            // 事件契约：给**真模块**（纯常量、零依赖）。
            // ⚠️ 原来这里手抄了一份常量表，抄的还停在 `STATION_CLICK` 那一代 ——
            //    真视图发 `STATION_TAP` 时桩里没有这个键 ⇒ `emit(undefined)`，
            //    用例看到的是「发了事件」但名字是空，等于把这层验收放空了。
            if (id === './TerritoryEvents') return TerritoryViewEvents;
            //  事件统一走 `EventMgr` 全局中控：`emit` 记进 `stationEmitLog`，用例据此断言「点了发事件」。
            if (id.includes('event/EventMgr')) {
                return { EventMgr: { instance: {
                    emit: (event: string) => stationEmitLog.push(event),
                    on() {}, offTarget() {},
                } } };
            }
            throw new Error(`Unexpected require: ${id}`);
        },
    };
    context.module = { exports: context.exports };
    runInNewContext(code, context);
    return context.exports as Record<string, unknown>;
}

export function attach(child: FakeNode, parent: FakeNode, x: number, y: number): FakeNode {
    child.setParent(parent);
    child.setPosition(x, y, 0);
    return child;
}

/** 给节点挂上 `UITransform`（尺寸按 `TerritoryStation.prefab` 抄）。 */
export function withTransform(node: FakeNode, width: number, height: number): FakeNode {
    node.uiTransform = new FakeUITransform({ width, height });
    return node;
}

/** `LevelBubble` 子树夹具：几何按 prefab 抄，运行时只换帧 / 切显隐。 */
export function createLevelBubble(root: FakeNode): {
    node: FakeNode;
    transform: FakeUITransform;
    sprite: FakeSprite;
    button: FakeButton;
    avatarFrameSprite: FakeSprite;
    iconSprite: FakeSprite;
    iconTransform: FakeUITransform;
    levelBadgeSprite: FakeSprite;
    levelLabel: FakeLabel;
} {
    const bubble = withTransform(attach(new FakeNode('LevelBubble'), root, 0, 0), 94, 45);
    bubble.active = false;
    const bubbleSprite = bubble.addComponent(FakeSprite);
    bubbleSprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
    bubbleSprite.trim = false;
    bubbleSprite.color = FakeColor.WHITE;
    const bubbleButton = bubble.addComponent(FakeButton);
    const avatarFrame = withTransform(attach(new FakeNode('LevelBubbleAvatarFrame'), bubble, 0, 4), 64, 64);
    const avatarFrameSprite = avatarFrame.addComponent(FakeSprite);
    const levelIcon = withTransform(attach(new FakeNode('LevelBubbleIcon'), bubble, 0, 4), 54, 54);
    const levelIconSprite = levelIcon.addComponent(FakeSprite);
    const levelBadge = withTransform(attach(new FakeNode('LevelBubbleLevelBadge'), bubble, -27, -19), 19, 19);
    const levelBadgeSprite = levelBadge.addComponent(FakeSprite);
    const levelLabelNode = withTransform(attach(new FakeNode('LevelBubbleLevelLabel'), levelBadge, 0, 0), 19, 19);
    const levelLabel = levelLabelNode.addComponent(FakeLabel);
    for (const sprite of [avatarFrameSprite, levelIconSprite, levelBadgeSprite]) {
        sprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.type = FakeSprite.Type.SIMPLE;
        sprite.color = FakeColor.WHITE;
    }
    return {
        node: bubble,
        transform: bubble.uiTransform!,
        sprite: bubbleSprite,
        button: bubbleButton,
        avatarFrameSprite,
        iconSprite: levelIconSprite,
        iconTransform: levelIcon.uiTransform!,
        levelBadgeSprite,
        levelLabel,
    };
}

/** `ChestBubble` 子树夹具：几何与文字样式按 prefab 抄，视图只换帧 / 写数字 / 切显隐。 */
export function createChestBubble(root: FakeNode): {
    node: FakeNode;
    transform: FakeUITransform;
    sprite: FakeSprite;
    button: FakeButton;
    iconSprite: FakeSprite;
    label: FakeLabel;
} {
    // 77×87 竖向水滴；`SIMPLE` + CUSTOM（无九宫格切边，按节点尺寸铺满）。
    const bubble = withTransform(attach(new FakeNode('ChestBubble'), root, 0, 0), 77, 87);
    bubble.active = false;
    const bubbleSprite = bubble.addComponent(FakeSprite);
    bubbleSprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
    bubbleSprite.trim = false;
    bubbleSprite.type = FakeSprite.Type.SIMPLE;
    bubbleSprite.color = FakeColor.WHITE;
    const bubbleButton = bubble.addComponent(FakeButton);
    // 体力图标在上、数字在下，两者水平居中（x = 0）。
    const icon = withTransform(attach(new FakeNode('ChestBubbleIcon'), bubble, 0, 17), 36, 36);
    const iconSprite = icon.addComponent(FakeSprite);
    iconSprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
    iconSprite.trim = false;
    iconSprite.type = FakeSprite.Type.SIMPLE;
    iconSprite.color = FakeColor.WHITE;
    const labelNode = withTransform(attach(new FakeNode('ChestBubbleLabel'), bubble, 0, -17), 77, 27);
    const label = labelNode.addComponent(FakeLabel);
    // prefab 里的深棕（奶白底上白字不可读）；用例断言「染红后能还原」要靠这个初值。
    label.color = new FakeColor(0x5a, 0x3a, 0x1e, 255);
    return {
        node: bubble,
        transform: bubble.uiTransform!,
        sprite: bubbleSprite,
        button: bubbleButton,
        iconSprite,
        label,
    };
}

/** 把 `ChestBubble` 子树的引用挂到视图上（手工组装视图的用例也要调，否则 `initialize` 会读到 null）。 */
export function bindChestBubble(view: object, chest: ReturnType<typeof createChestBubble>): void {
    Object.assign(view, {
        chestBubbleNode: chest.node,
        chestBubbleTransform: chest.transform,
        chestBubbleSprite: chest.sprite,
        chestBubbleButton: chest.button,
        chestBubbleIconSprite: chest.iconSprite,
        chestBubbleLabel: chest.label,
    });
}

/** 按 `TerritoryStation.prefab` 的角色接好一个站点视图（子节点尺寸 / 偏移全按 prefab 抄）。 */
export function makeStationView(): {    view: StationView;
    root: FakeNode;
    icon: FakeNode;
    caption: FakeNode;
    text: FakeNode;
    badge: FakeNode;
    iconSprite: FakeSprite;
    captionSprite: FakeSprite;
    captionLabel: FakeLabel;
    badgeLabel: FakeLabel;
    layers: StationLayers;
} {
    const View = loadTerritoryStationView();
    const view = new View();
    const root = new FakeNode('TerritoryStation');
    const icon = withTransform(attach(new FakeNode('Icon'), root, 0, 0), 128, 128);
    const caption = withTransform(attach(new FakeNode('CaptionBg'), root, 0, 52), 40, 40);
    const text = withTransform(attach(new FakeNode('CaptionLabel'), root, 0, 52), 92, 28);
    const badge = attach(new FakeNode('BadgeLabel'), root, 28, 30);
    const level = createLevelBubble(root);
    const chest = createChestBubble(root);
    const button = new FakeButton();
    button.node = root;
    const iconSprite = new FakeSprite();
    iconSprite.node = icon;
    const captionSprite = new FakeSprite();
    captionSprite.node = caption;
    const captionLabel = new FakeLabel();
    captionLabel.node = text;
    const badgeLabel = new FakeLabel();
    badgeLabel.node = badge;
    // 三个 `UITransform` 是**面板绑定**的 `@property` ⇒ 夹具注入节点上同一个 `FakeUITransform` 对象
    // （station-batching 里改 `text.uiTransform.contentSize.width` 模拟引擎量文本，必须与视图读到的是同一引用）。
    Object.assign(view, {
        node: root, button, iconSprite, captionSprite, captionLabel, badgeLabel,
        iconTransform: icon.uiTransform,
        captionIconTransform: caption.uiTransform,
        captionTextTransform: text.uiTransform,
        levelBubbleNode: level.node,
        levelBubbleTransform: level.transform,
        levelBubbleSprite: level.sprite,
        levelBubbleButton: level.button,
        levelBubbleAvatarFrameSprite: level.avatarFrameSprite,
        levelBubbleIconSprite: level.iconSprite,
        levelBubbleIconTransform: level.iconTransform,
        levelBubbleLevelBadgeSprite: level.levelBadgeSprite,
        levelBubbleLevelLabel: level.levelLabel,
    });
    bindChestBubble(view, chest);
    const layers: StationLayers = {
        icon: new FakeNode('StationIconLayer'),
        caption: new FakeNode('StationCaptionLayer'),
        text: new FakeNode('StationTextLayer'),
        badge: new FakeNode('StationBadgeLayer'),
        hit: new FakeNode('StationHitLayer'),
    };
    view.initialize(layers);
    return { view, root, icon, caption, text, badge, iconSprite, captionSprite, captionLabel, badgeLabel, layers };
}

/**
 * 建筑图标按 128×128 画布铺满时的归一化基准缩放（`BUILDING_VISIBLE_WIDTH / 可见宽`）。
 *
 * 2026-10-19：目标可见宽从 70 提到 **84**（用户要求「当前尺寸调大 120%」）⇒ 84 / 128。
 * 与 `TerritoryStationView.BUILDING_VISIBLE_WIDTH` 必须同值（那边是唯一真源）。
 */
export const STATION_ICON_BASE_SCALE = 84 / 128;
