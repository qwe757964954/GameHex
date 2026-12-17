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
import * as TerritoryMonsterBubble from '../../assets/script/app/territory/model/TerritoryMonsterBubble';
import * as TerritoryTapShake from '../../assets/script/app/territory/model/TerritoryTapShake';
// 原地割草机（69023）的间歇动画时间轴（2026-12-15）⇒ 给**真模块**：
// 用例要按真曲线断言 3s 播 / 12s 冷却与 9Hz 抖动，抄一份数字就两边一起漂。
import * as TerritoryMowerIdle from '../../assets/script/app/territory/model/TerritoryMowerIdle';
// 体力气泡常驻摇晃的时间轴（2026-12-03「晃 0.3s + 停 3s」）⇒ 给**真模块**：
// 用例要按真曲线断言「摆到 ±幅度 / 静止段恒 0 / 3 秒后重来」，抄一份就两边一起漂。
import * as UIIdleShake from '../../assets/script/framework/ui/IdleShake';
// 说明气泡换米白底后的文字色（深棕）走 `TERRITORY_COLORS.mapLabelText`。
// 🔴 不能直接 import 真模块：`TerritoryTheme` 顶层就 `new Color(...)`，Node 的 cc 桩里没有
// `Color` 类 ⇒ 整个夹具加载失败（几十条站点用例一起红）。与其它沙盒同一口径给**桩**：
// 只放真模块里的那一支，用例断言「用的是不是它」，不吃具体色号。
import * as TerritoryConditionBadge from '../../assets/script/app/territory/model/TerritoryConditionBadge';
// 模型 prefab 里的「气泡锚点」空节点名（2026-12-11 第 186f 批）⇒ 给**真模块**：
// 用例要断言「站点视图认的就是这个名字」，抄一份字面量就成了自证。
import * as TerritoryConditionBubble from '../../assets/script/app/territory/model/TerritoryConditionBubble';
import * as TerritorySilverChestOpen from '../../assets/script/app/territory/view/TerritorySilverChestOpen';
// 序列帧建筑的「可见底边平齐」几何（零依赖纯函数）⇒ 给**真模块**：
// 桩里抄一份公式，「实例该抬多少」就成了用例自己跟自己对答案。
import * as TerritorySeriesBuilding from '../../assets/script/app/territory/model/TerritorySeriesBuilding';
// 关卡营地「未通过 / 已通过」两态外观白名单（纯表、零 cc）⇒ 给**真模块**。
import * as territoryBuildingVariantModule from '../../assets/script/app/territory/model/TerritoryBuildingVariant';
// 巡逻宝箱 3/4 级光环的「地图侧局部缩放」（2026-12-03）⇒ 给**真模块**：
// 用例要按真换算断言 128/192，抄一份就成了两边各改一半也一起绿。
import * as TerritoryMonsterBoxAura from '../../assets/script/app/territory/model/TerritoryMonsterBoxAura';
import * as TerritoryUiEvents from '../../assets/script/app/territory/application/TerritoryEvents';

type Listener = { readonly callback: (...args: unknown[]) => void; readonly target: unknown };

/** 组件侧 `EventMgr.emit` 的记录（`TerritoryStationView` 现在发 `STATION_TAP`）。 */
export const stationEmitLog: string[] = [];

/**
 * `instantiate(prefab)` 造出来的**序列帧建筑实例**（篝火 `69009`）。
 *
 * 不清空（与 `stationEmitLog` 同一条约定）：用例按「调用前后长度差」断言「建了一个 / 一个没建」，
 * 需要清空时自己 `length = 0`。
 */
export const stationSeriesInstances: FakeNode[] = [];

/**
 * `instantiate` 造出来的序列帧实例几何 —— 照**真资源**抄，别随手写：
 * `ui/territory/TerritoryYymm.prefab` 的节点框 96×120.69，`yymm_0000.png` 的帧
 * （画布 191×240 / trim 188×235 / offsetY -1.5 / trimX 1 与竖向无关）。
 *
 * 视图要读实例自己的 `cc.Sprite` + `UITransform` 来算「可见底边和静态图平齐」的偏移
 * （见 `TerritoryStationView.seriesBottomLift`）⇒ 桩里少一颗组件，那笔偏移就恒 0，
 * 用例也就断言不到真正的东西了。
 */
export const SERIES_INSTANCE_BOX = {
    width: 96,
    height: 120.69,
    frame: {
        rect: { width: 188, height: 235 },
        originalSize: { width: 191, height: 240 },
        offset: { x: 0, y: -1.5 },
    },
} as const;

/**
 * 序列帧实例的**可见底边**相对实例中心（= `Icon` 原点）的 y —— 纯几何，用例拿它比平齐。
 *
 * 与 `model/TerritorySeriesBuilding.territorySeriesBottomInset` 是同一个模型，
 * 但这里**独立从原始数字算**（不 import 那个函数）：拿被测函数去算期望值等于自证。
 */
export function seriesInstanceVisibleBottomY(): number {
    const { height, frame } = SERIES_INSTANCE_BOX;
    const inset = (frame.originalSize.height / 2 + frame.offset.y - frame.rect.height / 2)
        * (height / frame.originalSize.height);
    return -height / 2 + inset;
}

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

    /**
     * 子序（绘制顺序）：散落树丛要按「y 大的先画」排，视图照抄模型给的数组下标。
     * 桩里只记数 —— 用例断言的是「下标 = 数组顺序」，不是引擎内部怎么挪。
     */
    siblingIndex = 0;
    /** 自建节点要继承 `Icon` 的 layer（否则相机不渲染）；桩里只要求「写进去了」。 */
    layer = 0;

    setSiblingIndex(index: number): void {
        this.siblingIndex = index;
    }

    getSiblingIndex(): number {
        return this.siblingIndex;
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

/**
 * `cc.Animation` 的最小模型 —— 只服务序列帧建筑的**点播**（木马玩具 `69006`）。
 *
 * 桩不是"糊一个就算"：视图里 `stop → play → 写 repeatCount` 的**顺序**是照引擎来的
 * （`play()` 会把剪辑的 `wrapMode` 刷进 state，Loop ⇒ `repeatCount = Infinity`，
 * 先写后播就被覆写成无限循环），所以这里必须留得下证据：
 * `stopCount` / `playCount` / `lastPlayedName` / `lastState.repeatCount` 四个一起看。
 */
export class FakeAnimation extends FakeComponent {
    static readonly EventType = { FINISHED: 'finished' };

    /** 桩里恒有一支剪辑（真 prefab 里由 `_defaultClip` 序列化）。 */
    defaultClip: { name: string } | null = { name: 'TerritoryYymm' };
    stopCount = 0;
    playCount = 0;
    lastPlayedName: string | null = null;
    lastState: { repeatCount: number } | null = null;

    stop(): void {
        this.stopCount += 1;
    }

    play(name?: string): void {
        this.playCount += 1;
        this.lastPlayedName = name ?? null;
        // 引擎语义：`play()` 之后 `repeatCount` 已被剪辑的 Loop 覆写成 `Infinity`。
        this.lastState = { repeatCount: Infinity };
    }

    getState(_name: string): { repeatCount: number } | null {
        return this.lastState;
    }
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
    /** 说明气泡的字色（2026-12-03：与野怪那只统一成 `Color.BLACK`，缺这一颗就会写出 `undefined`）。 */
    static readonly BLACK = new FakeColor(0, 0, 0, 255);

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
    readonly iconHeightFit?: boolean;
    /** 底部对齐（69008~69015）：可见底边压格心，而不是可见中心压格心。 */
    readonly bottomAnchor?: boolean;
    /**
     * 格内散落的多棵装饰树（69010~69013，2026-12-09 第 175 批）。
     *
     * 非空 ⇒ `Icon` 那张 `Sprite` 被关掉（只当几何尺子），改由子节点按这份数组落位；
     * 缺省 = 老口径「一格一棵」。口径在 `model/TerritoryDecorationScatter`（真模块）。
     */
    readonly scatter?: readonly { readonly x: number; readonly y: number; readonly scale: number }[] | null;
    /**
     * 逐图纵向微调（`model/TerritoryBuildingLift`）：这一张图再上移多少**地图像素**。
     *
     * 缺省 / 非有限值 ⇒ `0`（与引入本机制之前逐像素一致）。不乘 `iconScale`。
     */
    readonly iconLift?: number;
    /**
     * 序列帧建筑（篝火 `69009`）的预制体；缺省 = 走静态图。
     *
     * 沙盒里 `cc.instantiate` 是假的（造 `FakeNode` 并记进 `stationSeriesInstances`），
     * 所以这里任意对象都行 —— 用例只要「同一个引用 = 同一份」，判重用得着。
     */
    readonly seriesPrefab?: unknown;
    /**
     * 点一次播几轮（装饰格才给；`0` / 缺省 = 不响应点击）。
     *
     * 只有「有预制体 + 没有 `site`」时才作数 ⇒ 用例靠它钉住「站点格不给点播」这条边界。
     */
    readonly seriesTapLoops?: number;
    /**
     * 点击弹的说明气泡文案（`build` 表「气泡文案」列）。
     *
     * 只有「装饰格（`site === null`）+ 文案非空」两个条件都满足才会弹 ——
     * 站点格给了也只会被忽略（点击要派发业务事件，见 §99.5 的同一条边界）。
     */
    readonly bubbleText?: string;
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
    /** 2026-12-07 BOSS 关承载格：建筑让位后气泡按实测骨架高抬（没帧可估）。 */
    readonly levelBubbleAnchorHeight?: number;
    readonly interactive: boolean;
    readonly isLoading?: boolean;
    /** 需求 row14：建筑展示滞后期间整站不显示（见 `ITerritoryStationRender.hidden`）。 */
    readonly hidden?: boolean;
}

export interface StationView {
    readonly cloudIconBounds: import('../../assets/script/app/territory/model/TerritoryCloudFogField').ITerritoryCloudIcon | null;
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
    onLoad(): void;
    initialize(layers: StationLayers, clickable?: boolean): void;
    setMapPosition(x: number, y: number, z?: number): void;
    render(content: StationRenderContent): void;
    setSpawnOpacity(value: number): void;
    /**
     * 序列帧「点播」：从第 0 帧重播 `loops` 轮（木马玩具 `69006`）。
     * 返回 `false` = 这一刻没有可播的实例 / 剪辑。
     */
    playSeriesAnimation(loops?: number): boolean;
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
    /**
     * 点开 / 收起**说明气泡**（装饰建筑，2026-12-02 推土机 / 添加门 / 放大门）。
     *
     * 返回 `false` = 这一格没配文案。计时 / 提前收起都走这一个出口，
     * 自动收起由 `update(dt)` 推进。
     */
    toggleDecorationBubble(): boolean;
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
                    // 序列帧建筑（篝火 `69009`）：视图从 `cc` 取 `instantiate` 造实例。
                    // 造出来的节点记进 `stationSeriesInstances`，用例据此断言「挂了一个 / 拆了一个」。
                    // 节点自带一颗 `cc.Animation`（木马玩具 `69006` 的点播要从它身上取 `defaultClip`）。
                    Prefab: class {},
                    Animation: FakeAnimation,
                    instantiate: () => {
                        const node = new FakeNode('SeriesInstance');
                        // 几何照真 prefab 抄（见 `SERIES_INSTANCE_BOX`）：底边平齐要读实例的
                        // `cc.Sprite.spriteFrame` 与 `UITransform`，桩里缺一颗就恒算 0。
                        const transform = node.addComponent(FakeUITransform);
                        transform.setContentSize(SERIES_INSTANCE_BOX.width, SERIES_INSTANCE_BOX.height);
                        const sprite = node.addComponent(FakeSprite);
                        sprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
                        sprite.trim = false;
                        sprite.spriteFrame = SERIES_INSTANCE_BOX.frame;
                        node.addComponent(FakeAnimation);
                        stationSeriesInstances.push(node);
                        return node;
                    },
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
            // 说明气泡的字号 / 行高与巡逻野怪那只**同源**（2026-12-03「统一字」）⇒ 给**真模块**：
            // 用例要断言「两个白气泡用的是同一组常量」，桩里抄一份就变成自证。
            if (id.endsWith('/TerritoryMonsterBubble')) return TerritoryMonsterBubble;
            // 装饰建筑「点一下晃两下」的位移曲线（2026-12-03）⇒ 给**真模块**：
            // 用例要按真曲线断言「左右都到 / 0.3s 归位」，抄一份就变成自证。
            if (id.endsWith('/TerritoryTapShake')) return TerritoryTapShake;
            // 原地割草机间歇动画（2026-12-15）⇒ 真模块。
            if (id === '../model/TerritoryMowerIdle') return TerritoryMowerIdle;
            // 体力气泡的**常驻摇晃幅度**（2026-12-03）⇒ 给**真模块**（`TerritoryChestBubble` 已经在上面）。
            // 「晃一下停 3 秒」的时间轴 ⇒ 也给真模块：用例要按真曲线断言「摆到 ±4 / 停段恒 0」。
            if (id.endsWith('/IdleShake')) return UIIdleShake;
            // 主题色（`TERRITORY_COLORS` 里带 `new Color(...)`，夹具不能直接 import 这个 view 模块）⇒ **桩**；
            // 说明气泡的配色已改走 `Color.BLACK`，这一支只留给图里其它取色点。
            if (id.endsWith('/TerritoryTheme')) return {
                TERRITORY_COLORS: { mapLabelText: new FakeColor(62, 43, 30, 255) },
            };
            // 「宝箱 icon + 价格行」的竖直排版（2026-11-10）⇒ 给**真模块**：
            // 抄一份公式会让「视图怎么摆」和「用例钉的位置」各自漂。
            if (id.endsWith('/TerritoryConditionBadge')) return TerritoryConditionBadge;
            // 气泡锚点常量（`bubbleAnchor`）：站点视图的模型顶会先问它。
            if (id === '../model/TerritoryConditionBubble') return TerritoryConditionBubble;
            // 「银币宝箱」独立打开动画的时间轴（2026-11-10）⇒ 给**真模块**：
            // 用例要按真曲线断言 icon 缩到 0，抄一份倍率会让两边各改一半也一起绿。
            if (id.endsWith('/TerritorySilverChestOpen')) return TerritorySilverChestOpen;
            // 「章节入口」那条 UI 事件（2026-11-03）：给**真模块** —— 用例要按真常量断言
            // `emit` 出去的字符串，桩里抄一份就会"改了一边两边都绿"。
            if (id === '../application/TerritoryEvents') return TerritoryUiEvents;
            // 序列帧实例的底边平齐（`seriesBottomLift` 调它）：纯函数、零 cc ⇒ 真模块。
            if (id === '../model/TerritorySeriesBuilding') return TerritorySeriesBuilding;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
            // 宝箱光环的地图侧局部缩放（`applyChestAura` 调它）：纯函数、零 cc ⇒ 真模块。
            if (id === '../model/TerritoryMonsterBoxAura') return TerritoryMonsterBoxAura;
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
    opacity: FakeUIOpacity;
} {
    const bubble = withTransform(attach(new FakeNode('LevelBubble'), root, 0, 0), 94, 45);
    bubble.active = false;
    const opacity = bubble.addComponent(FakeUIOpacity);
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
        opacity,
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
    opacity: FakeUIOpacity;
} {
    // 77×87 竖向水滴；`SIMPLE` + CUSTOM（无九宫格切边，按节点尺寸铺满）。
    const bubble = withTransform(attach(new FakeNode('ChestBubble'), root, 0, 0), 77, 87);
    bubble.active = false;
    const opacity = bubble.addComponent(FakeUIOpacity);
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
        opacity,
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
        chestBubbleOpacity: chest.opacity,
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
    const badge = withTransform(attach(new FakeNode('BadgeLabel'), root, 28, 30), 92, 28);
    const conditionChest = withTransform(attach(new FakeNode('ConditionChest'), root, 0, 0), 40, 40);
    conditionChest.active = false;
    const iconOpacity = icon.addComponent(FakeUIOpacity);
    const captionBgOpacity = caption.addComponent(FakeUIOpacity);
    const captionLabelOpacity = text.addComponent(FakeUIOpacity);
    const badgeLabelOpacity = badge.addComponent(FakeUIOpacity);
    const conditionChestOpacity = conditionChest.addComponent(FakeUIOpacity);
    const level = createLevelBubble(root);
    const chest = createChestBubble(root);
    const button = new FakeButton();
    button.node = root;
    const iconSprite = new FakeSprite();
    iconSprite.node = icon;
    const captionSprite = new FakeSprite();
    captionSprite.node = caption;
    const conditionChestSprite = new FakeSprite();
    conditionChestSprite.node = conditionChest;
    const captionLabel = new FakeLabel();
    captionLabel.node = text;
    const badgeLabel = new FakeLabel();
    badgeLabel.node = badge;
    // 三个 `UITransform` 是**面板绑定**的 `@property` ⇒ 夹具注入节点上同一个 `FakeUITransform` 对象
    // （station-batching 里改 `text.uiTransform.contentSize.width` 模拟引擎量文本，必须与视图读到的是同一引用）。
    Object.assign(view, {
        node: root, button, iconSprite, captionSprite, captionLabel, badgeLabel,
        iconTransform: icon.uiTransform,
        iconOpacity,
        captionIconTransform: caption.uiTransform,
        captionBgOpacity,
        captionTextTransform: text.uiTransform,
        captionLabelOpacity,
        badgeLabelTransform: badge.uiTransform,
        badgeLabelOpacity,
        conditionChestSprite,
        conditionChestTransform: conditionChest.uiTransform,
        conditionChestOpacity,
        levelBubbleNode: level.node,
        levelBubbleTransform: level.transform,
        levelBubbleSprite: level.sprite,
        levelBubbleButton: level.button,
        levelBubbleOpacity: level.opacity,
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
    view.onLoad();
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
