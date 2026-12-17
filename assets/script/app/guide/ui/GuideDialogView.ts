/**
 * 引导对话条和角色立绘，挂在 GuideDialog.prefab 根节点上。
 * Controller 只交状态，本类负责按 dialogId 播台词、按说话人切立绘，
 * 台词播完且 completeCond 为 click 时经事件报告推进意图。
 * 立绘帧由外部注入，View 不自己 load。
 */

import {
    _decorator,
    Button,
    Color,
    Component,
    Event,
    EventTouch,
    Graphics,
    input,
    Input,
    instantiate,
    Label,
    Layers,
    Mask,
    Node,
    Prefab,
    RichText,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3,
    Widget,
} from 'cc';
import { DEBUG } from 'cc/env';
import { GuideDebugEvent, GuideEvent, type IGuideDialogProgressPayload } from '../application/GuideEvents';
import type { IGuideViewState } from '../application/GuideController';
import { EventMgr } from '../../../framework/event/EventMgr';
import {
    buildGuideDialogScript,
    getGuidePortraitAsset,
    type GuideDialogBeat,
    type GuideDialogChoice,
    type GuideDialogLine,
} from '../model/GuideDialogConfig';
import { GuideMaskType, GuideRequireAction } from '../model/GuideStepConfig';
import {
    fitGuidePortrait,
    GUIDE_OPTION_BUTTON_HEIGHT,
    guideDialogBottom,
    guideFocusHintText,
    guideHintMotion,
    guideOptionButtonWidth,
    guideOptionButtonX,
    guideOptionButtonY,
    maskRectsAroundHoles,
    pinchHintMotion,
    PORTRAIT_BOX_WIDTH_RATIO,
    unionGuideFocusRects,
    type IGuideFocusRect,
} from '../model/GuidePresentation';
import { formatGuideContent } from './GuideDialogText';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';

const { ccclass, property } = _decorator;

/** 指南骨骼立绘的固定骨架子节点（`skel/豌豆射手`：根节点 + `spine`）。 */
const GUIDE_PORTRAIT_SPINE_NODE_NAME = 'spine';

export interface IGuideFocusTarget {
    readonly node: Node;
    readonly shape: 'hex' | 'rect';
    /**
     * 要一起圈进来的附加节点（世界包围盒取并集）。
     *
     * 地块和它的「关卡编号气泡」不是父子关系（气泡挂在 `StationBadgeLayer` 上、抬在建筑顶上方），
     * 只按地块算孔就会出现「气泡在圈外、圈挖在空地上」—— 用户 2026-11-17 第 17 条要求
     * 光圈把 `1-1` 气泡一起囊括，所以焦点可以带几个附加节点，孔/光圈取整组的外接矩形。
     */
    readonly extra?: readonly Node[];
    /**
     * 与主焦点**同时挖孔**的其它区域（各自一个孔、各自一个光圈，绝不并成一个大孔）。
     *
     * 和 {@link extra} 的区别就是「并成一个孔」还是「各挖各的」：
     * · `extra` 用于「气泡 + 地块本来就是一体」的场合，一个大孔圈住两块；
     * · `holes` 用于两块**互不相邻**、并起来会把中间无关区域也点亮（甚至套住别的按钮）的场合 ——
     *   救援宝箱那句「点升级，奖励更值钱」要同时高亮奖励栏与升级按钮，两者中间隔着
     *   「开始挑战」按钮，并集等于把挑战按钮一起挖出来，只能各挖一个孔。
     *
     * 光圈/手指默认只跟主焦点；附加孔只画描边与挖孔（`GuideFocusAnchor.alsoKey` 负责配对）。
     */
    readonly holes?: readonly Node[];
    /**
     * **手指**要指的那一块（`GuideFocusAnchor.handKey`）；缺省 = 主焦点中心。
     *
     * 与 {@link holes} 的区别：孔全部会亮，手指只落一块。多孔步里主孔常是展示区
     * （救援宝箱的奖励栏），要点的按钮是附加孔 —— 手指必须指按钮，否则看着像「让你点奖励图标」。
     */
    readonly hand?: Node;
    /**
     * 这一步**不画手指**（`GuideFocusAnchor.hideHand`）。
     *
     * 手指的语义是「点这里」：锚点那块只是展示区（救援宝箱的守护怪三格，点开只有属性浮层）
     * 时，手指指过去就是误导。缺省 = 照旧跟着主焦点画。
     */
    readonly hideHand?: boolean;
    /**
     * 焦点格是从「救援宝箱」回退到前置关卡格（`Map/Chest_Rescue` 前置关卡未通关，见
     * `isGuideRescueLevelFallback`）：气泡文案要说「点击关卡」而不是「点击打开宝箱」。
     */
    readonly levelFallback?: boolean;
}

/**
 * 单句无人点击时自动推进的秒数，对应设计案的 8s 无响应兜底。
 */
const IDLE_ADVANCE_SECONDS = 8;

/**
 * 双指步（`4-3`）的保底时长：等满这么久起，点一下屏幕就等于点对话条（最后一句点完即推进）。
 *
 * 这一步的完成判据是 `battleZoomed` —— 只有玩家**真的**双指捏过才会上报，视图自己没有出口。
 * 不捏就一直卡在这儿：台词点掉之后屏幕上连一个能点的地方都不剩（用户 2026-12-08 第 4 条：
 * 「加一个保底，等待超过 2.5s 后可以通过点击关闭」）。
 *
 * ⚠️ 只认 `requireAction === pinch` 的步，别的步该等什么事件还等什么事件。
 */
const PINCH_SKIP_ARM_SECONDS = 2.5;

/** 遮罩不透明度：设计案「全屏半透明黑 60%」= 153，取整 150；hole 步降到 40% 把注意力留给焦点区。 */
const FULL_MASK_ALPHA = 150;
const HOLE_MASK_ALPHA = 100;

/**
 * 焦点没解析出来时，隔多久再问一次业务侧要目标节点。
 *
 * 为什么要重试：`resolveFocus` 只在 `render` 时跑一次，可目标节点常常**晚几帧**才出现 /
 * 才 active —— 切回主页那几帧底栏还没亮（焦点是底栏里的「英雄」格）、翻地后地块节点
 * 还在重建。一次解析不到就再也不解析，表现就是「光圈手指要等一会儿才到位」
 * （用户 2026-11-17 第 13 条 ①⑤）。
 */
const FOCUS_RETRY_INTERVAL_MS = 150;

/**
 * 立绘脚点下沉到对话条后面多少（占显示高度的比例）。
 *
 * 需求（2026-11-17）：立绘置于对话框**下层**，只露上半身 —— 脚点落到对话条上沿以下
 * 1/4 处，剩下的被 `DialogBox/Bg`（不透明）真挡住。`Portrait`(42) 排在 `DialogBox`(94)
 * 之前，渲染顺序天然在下层，不用裁切/蒙版，角色比例也不变。
 *
 * 2026-12-09 第 2 条：又把 12-07 那次「上抬 50px」撤了 —— 角色整体下移 50px，
 * 只留半身露在对话条上沿。下沉量回到纯 1/4，脚点比 12-07 低正好 50px（写死像素的
 * 就是这一个位移，与立绘高度无关）。
 */
const PORTRAIT_SINK_RATIO = 0.25;

/** 立绘贴边时与对话框（左 / 右）边框的留白（px）；0 = 真贴边。 */
const PORTRAIT_SIDE_INSET = 0;

/**
 * 立绘默认站哪一侧：-1 = 左侧（左对齐）。
 *
 * 用户 2026-12-07：NPC 挪到对话条左边、和名字底座同一侧，右边整块留给玩家选项按钮 ——
 * 早前立绘站右侧，选项按钮（居中）正好横穿角色，两个东西叠在一起谁也读不清。
 * 只有「孔压在左边」时才会临时换到右边（见 `syncPortraitSuppression`）。
 */
const PORTRAIT_DEFAULT_SIDE: 1 | -1 = -1;

/**
 * 立绘与焦点孔之间至少留多少（px）。
 *
 * `hole` 步的立绘不再「一律藏」，而是按**几何相交**判（见 `syncPortraitSuppression`）：
 * 挡住玩家该点的那一格 = 必须让开；差一点贴边（手伸过去会压到立绘）也算挡。
 * 8px 是手指图标与描边之间那点余地。
 */
const PORTRAIT_FOCUS_GAP = 8;

/**
 * 气泡（`mapHint`）比焦点上沿再高多少（px）。
 *
 * 用户 2026-11-17 第 16 条 ②：原来 140 飘得太远，气泡跟手指之间空出一大截，
 * 看着不像在说同一件事 ⇒ 下移 80，落到手指 icon 上方一点点。
 * 2026-12-07 起只有少数几步还有气泡（文案见 `guideFocusHintText`），这个距离不变。
 */
const HINT_ABOVE_FOCUS = 60;

/**
 * 光圈描边的最高不透明度（0~255）。呼吸时在 `RING_ALPHA_MAX × ringAlpha` 之间走，
 * 低点约 140 —— 描边只剩一层淡淡的轮廓，高点回到实心黄。
 */
const RING_ALPHA_MAX = 255;

/** 没有附加节点时的共享空数组（别每次 new，`focusExtra` 会逐帧读长度）。 */
const NO_FOCUS_EXTRA: readonly Node[] = [];

/** 没有附加孔时的共享空数组（同上）。 */
const NO_FOCUS_HOLES: readonly Node[] = [];

/** 没有附加孔矩形时的共享空数组。 */
const NO_FOCUS_RECTS: IGuideFocusRect[] = [];

/**
 * 附加孔的圆角半径（与 `drawFocusShape` 的矩形描边同口径）。
 * 附加孔只会是矩形：六边形只有地图地块，而地块之间不会配对出现。
 */
const EXTRA_HOLE_RADIUS = 8;

/** 一个附加孔的光圈（运行时克隆 `FocusRing` 造出来，第一次需要时建）。 */
interface IExtraFocusRing {
    readonly node: Node;
    readonly graphics: Graphics;
    readonly opacity: UIOpacity;
    /** 上次描边画多大（没变就不重画，和 `drawFocusShape` 一个道理）。 */
    width: number;
    height: number;
}

/**
 * 这几类焦点**不出气泡文案**：结算页那颗「确定」按钮，气泡只会压住奖励格，
 * 而玩家该点哪里手指已经指得清清楚楚（用户 2026-11-17 第 16 条 ①）。
 */
const HINT_HIDDEN_PREFIXES = ['BattleResult/'];

/**
 * 双指缩放演示（`4-3`，用户 2026-12-04 第 2.1 条）：两个圈 + 一句文案，2s 换一次动作。
 *
 * 这层不进 prefab：只有 1-1 那一步会用到，全是 `Graphics` 几何 + 一个 Label，没有美术资源可配，
 * 塞进 prefab 等于让每一条引导都多背一套节点。尺寸按设计稿 720×1280 写。
 */
const PINCH_HINT_RADIUS = 46;
const PINCH_HINT_LINE_WIDTH = 7;
/** 圆心那一小点 = 指尖；没有它，两个圈只是「两个圈」，读不出是捏合。 */
const PINCH_HINT_FINGER_RADIUS = 8;
const PINCH_HINT_TEXT_OFFSET_Y = 84;
/** 整块的中心高度：落在半屏中线偏上，避开底下对话条与顶部 HUD。 */
const PINCH_HINT_CENTER_Y = 130;
const PINCH_HINT_BOX_WIDTH = 360;
const PINCH_HINT_BOX_HEIGHT = 260;
/**
 * 双指演示的黑底条：只压「圆圈动画」这一带（屏幕宽 × 300，约 2.5 个圆高），50% 黑。
 *
 * 不做全屏遮罩 —— 4-3 要玩家自己双指捏地图，全屏压暗连地图边缘都看不清，
 * 也就判断不出自己在放大还是缩小。横条刚好把圆圈与文案托起来。
 */
const PINCH_HINT_BACKDROP_HEIGHT = 300;
const PINCH_HINT_BACKDROP_ALPHA = 128;
const PINCH_HINT_ZOOM_IN_TEXT = '放大地图';
const PINCH_HINT_ZOOM_OUT_TEXT = '缩小地图';

@ccclass('GuideDialogView')
export class GuideDialogView extends Component {
    @property({ type: Node, group: '立绘', tooltip: 'Portrait：角色立绘节点（锚点 0.5/0，居中站在对话框上方）' })
    portraitNode: Node = null!;

    @property({ group: '立绘', tooltip: '立绘盒高度（绿框口径 233）；宽度 = 宿主宽 × 149/720，图按比例 contain 进盒子' })
    portraitHeight = 233;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox：底部对话条容器' })
    dialogBox: Node = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/NameLab：说话人名字' })
    nameLabelNode: Node = null!;

    @property({ type: Node, group: '对话条', tooltip: 'DialogBox/ContentLab：台词正文' })
    contentLabelNode: Node = null!;

    @property({ type: Node, group: '交互', tooltip: 'Blocker：全屏点击区（Button transition=NONE）' })
    blockerNode: Node = null!;

    /** `立绘资源路径 → 资源`（静图是 `SpriteFrame`、骨骼是 `Prefab`）；由 `initialize` 注入。 */
    private frames: ReadonlyMap<string, SpriteFrame | Prefab> = new Map();
    /** 骨骼立绘实例（豌豆游侠）；首次用到时建一次，之后只切 active。 */
    private npcNode: Node | null = null;
    /** 组 id → 台词组；由 `initialize` 注入。 */
    private groups: ReadonlyMap<string, readonly GuideDialogLine[]> = new Map();
    /**
     * 当前组的**播放脚本**（台词句 + 选项屏，见 `buildGuideDialogScript`）；空 = 没有可播台词。
     *
     * 不再是「一句接一句的线性表」：玩家的选项行被编成一屏 `choice`，被选项引用的反馈行
     * 从主序列里摘掉，等玩家点选之后才播。
     */
    private beats: readonly GuideDialogBeat[] = [];
    private index = 0;
    /** 玩家选项层（代码创建，见 `ensureOptionLayer`）；没有分支对话的步不建。 */
    private optionLayer: Node | null = null;
    /** 现役按钮 → 它代表的那个选项（点引用反查，不进闭包）。 */
    private optionButtons: { node: Node; label: Label; choice: GuideDialogChoice }[] = [];
    /** 选项按钮的九宫格底图；由 `initialize` 注入（缺图时退回纯文字按钮，不挡流程）。 */
    private optionFrame: SpriteFrame | null = null;
    /** 这一步本来该不该显示「点击继续」小标（选项期间强制藏起来，选完再恢复）。 */
    private tapHintWanted = false;
    /** 仅 click 步在台词播完后接受推进点击。 */
    private canAdvance = false;
    /**
     * 双指步保底：已武装的步 id（空串 = 没武装）。同一步重复 `render` 不重置倒计时，
     * 否则每帧续命、永远到不了点。
     */
    private pinchSkipStep = '';
    /** 双指步保底已到点 ⇒ 点击可以推进（`render` 每帧重算 `canAdvance`，必须并入这一位）。 */
    private pinchSkipReady = false;
    /** 台词播完、对话条已收起（本步要靠玩家点高亮目标推进）；换步由 `render` 重置。 */
    private dialogClosed = false;
    private stepId = '';
    /**
     * 每一步播到哪儿：`stepId → { index, dialogClosed }`。
     *
     * 只服务一件事 —— **旁支插播结束后回到主链步**。`GuideComposition.onGuideOutput` 的
     * `detachedEnded` 分支会先 `view.hide()` 收层、再照主链状态重画；`hide()` 已经把
     * `stepId` 清空 ⇒ 那次重画 `stepChanged` 必为 true，于是 `6-1` 的开场白从第一句重来：
     * 点开巡逻宝箱播完 `D19` 之后，`D12` 的 1201「攻击力提升了，先返回主页」又念一遍
     * （用户 2026-12-14 两张截图）。
     *
     * 🔴 别在 `hide()` 里清：旁支收尾正是「先 hide 再重画」，清了就等于没存。
     * 只在整段引导结束（`render(finished)`）清空 —— 重来一遍要从第一句开始。
     */
    private readonly playedProgress = new Map<string, { index: number; dialogClosed: boolean }>();
    /**
     * 换步被「上一组台词还没说完」挡住时暂存的新状态（只留最新一份，别攒队列）。
     * 台词收起的同一帧再拿它重放 `render`（见 `flushPendingState`）。
     */
    private pendingState: IGuideViewState | null = null;
    /**
     * 「等手指落到地块上再开口」的待播标记（`Map/Level_*` 的步，见 {@link waitsForLevelFocus}）。
     *
     * 关卡建筑那一格还锁着时 `guideMapFocusCells` 返回空集 ⇒ 光圈解析不出来，
     * 这时候把台词播掉就是「对着挂锁的格子发号令」，8s 后还会被自动推进耗掉（第 24 条）。
     * 置真时 `render` 不 `playLine`、不 arm 计时器，只等 `placeFocusRing` 里 `visible` 变真的那一帧。
     */
    private narrationPending = false;
    /** 当前这句的无人操作计时器是否在跑（`schedule` 按回调去重，这里只做状态记录）。 */
    private idleArmed = false;
    /** 调试跳过区连点计数（仅 `DEBUG` 构建有效）。 */
    private debugSkipTaps = 0;
    private debugSkipAt = 0;

    /**
     * 子组件缓存。MCP 写 prefab 时组件引用可能在序列化阶段丢失，Node 引用能正常落盘，
     * 所以这里绑 Node，再在 onLoad 里取组件，既不用按名字查找，也不会静默丢引用。
     */
    private portraitSprite: Sprite = null!;
    private nameText: Label = null!;
    private contentText: RichText = null!;
    /** 遮罩用的 Sprite（prefab 里已绑 `white.png`，这里只取引用做「按 maskType 改 alpha」）。 */
    private dimSprite: Sprite = null!;
    @property(Node) dimNode: Node = null!;
    @property(Node) tapHint: Node = null!;
    @property(Node) mapHint: Node = null!;
    @property(Node) focusRing: Node = null!;
    @property(Node) focusHand: Node = null!;
    @property(Node) debugSkipNode: Node = null!;
    /**
     * 双指缩放演示层（`4-3`）：代码创建（见 {@link createPinchHint}），`pinchHintMotion` 逐帧驱动。
     * 整块挂 `UIOpacity` 做交界淡出，两圆各自平移表现张合。
     */
    private pinchHint: Node | null = null;
    private pinchLeft: Node | null = null;
    private pinchRight: Node | null = null;
    private pinchLabel: Label | null = null;
    /** 圆圈底下那条半透明黑底（与圆圈分开挂：它不参与交界的透明度淡出）。 */
    private pinchBackdrop: Node | null = null;
    private pinchBackdropGraphics: Graphics | null = null;
    /** 黑底条当前画出来的宽度，用来判断「宿主宽度变了没有」。 */
    private pinchBackdropWidth = 0;
    private pinchOpacity: UIOpacity | null = null;
    private hostTransform: UITransform = null!;
    private hintTransform: UITransform = null!;
    private blockerTransform: UITransform = null!;
    private dialogTransform: UITransform = null!;
    private dialogWidget: Widget = null!;
    private defaultDialogBottom = 0;
    private maskTransforms: UITransform[] = [];
    @property(Label) focusHintText: Label = null!;
    private focusGraphics: Graphics = null!;
    /** 描边呼吸用的透明度组件（`focusRing` 上自动补一个，prefab 不用改）。 */
    private ringOpacity: UIOpacity = null!;
    private animationStartedAt = 0;
    @property([Node]) focusMasks: Node[] = [];
    private focusMaskSprites: Sprite[] = [];
    /**
     * 四块遮罩上的 Button（压暗的同时也是「孔外点击区」）。
     *
     * `holeThrough` 步要**留着压暗、关掉点击**：`Button` 与 `Sprite` 是两个组件，
     * 停用前者只是不再注册触摸监听（事件随之漏到下层），半透明黑照样画。
     *
     * 🔴 12-08 起它们**只挡不推进**（`swallowTap`）：压暗区点一下什么都不该发生，
     * 否则玩家想「先看看」随手一点就把台词翻过去了。
     */
    private maskButtons: (Button | null)[] = [];
    /**
     * 孔上的透明点击区：`hole` + `completeCond === 'click'` 的步，点孔内**等于点对话条**（推进台词）。
     *
     * 与遮罩互补：遮罩挡黑区（不推进）、这里接孔内（推进）。
     * 🔴 只在 `canAdvance` 时铺 —— 要玩家点孔下控件的步（`tileFlipped` / `siteTap` / `battleEntered` …）
     * 铺了它就会把地块 / 宝箱 / 关卡条目的点击吃掉，见 {@link syncHoleCatchers}。
     * `holeThrough` 步一个都不铺 —— 那一步的孔是让玩家去点下面真正的入口。
     */
    private holeCatchers: { node: Node; transform: UITransform }[] = [];
    /**
     * 多孔时这一帧实际用了几块遮罩（其余池节点清成 0 尺寸并隐藏）。
     *
     * 单孔仍走老的 {@link layoutFocusMasks}（四块拼一个矩形孔），`maskUsed` 记 4；
     * 多个孔（用户 12-07：奖励栏 + 升级按钮要同时亮）走 {@link layoutFocusHoles}，
     * 遮罩按 {@link maskRectsAroundHoles} 摊成 N 块，不够就从 prefab 第一块克隆。
     */
    private maskUsed = 0;
    /** 与主焦点**同时**挖孔的附加节点（`IGuideFocusTarget.holes`，`applyHints`/`resolveFocus` 逐次写入）。 */
    private focusHoleNodes: readonly Node[] = NO_FOCUS_HOLES;
    /**
     * 手指要指的那一块（`IGuideFocusTarget.hand`，`GuideFocusAnchor.handKey` 解析而来）。
     *
     * `null` = 跟主焦点；多孔步里主孔是展示区、按钮是附加孔时，业务侧会把这块点出来，
     * 手指落在它中心而不是主孔中心（用户 12-09：「手指应该指着按钮」）。
     */
    private focusHandNode: Node | null = null;
    /**
     * 这一步**不画手指**（`IGuideFocusTarget.hideHand`，`GuideFocusAnchor.hideHand` 解析而来）。
     *
     * 与 `focusHandNode = null` 区分开：那档是「手指跟主焦点走」，手指照样画；这一档是
     * 「这块区域没有能点的东西，别指」。换步 / 换句时由 `resolveFocus` 重写。
     */
    private focusHandHidden = false;
    /**
     * 弱引导（`maskType === none`）被玩家点过之后是否收起光圈 / 手指（2026-12-16）。
     *
     * 1-1 的引导（`4-1` 点关卡 / `4-2` 点开始战斗，以及回领地后 `6-1` 回退到 1-1 的那一指）
     * 改成「点击后光圈和手指就消失的弱引导」：点过之后关下面板 / 云层过渡加载期间都不许
     * 再画回来。只在换步（`render` 的 `stepChanged`）或整层收起时复位；同一步重画保持收起。
     */
    private hintDismissed = false;
    /**
     * 已「点击即隐」的是哪一步（`stepId`）。比布尔值多这一份是为了扛 `hide()`：
     * 弹窗让位 / 旁支收层 / 切页回来重画时 `stepId` 会被清空，但**同一步**不该重新冒提示。
     * 只在换到别的步、或整段引导结束时作废（见 `render` 的 `stepChanged` 与 `finished` 分支）。
     */
    private hintDismissedStepId = '';
    /** 附加孔各自的光圈（克隆 `FocusRing`，第一次需要时建）。 */
    private extraRings: IExtraFocusRing[] = [];
    private focusKey = '';
    /** 当前步的 `requireAction`：`resolveFocus` 重算气泡文案时要拿它走 `guideFocusHintText`。 */
    private focusRequireAction: GuideRequireAction = GuideRequireAction.Click;
    private focusTarget: IGuideFocusTarget | null = null;
    private focusTransform: UITransform | null = null;
    private focusWidth = 0;
    private focusHeight = 0;
    /** 焦点自身那一块的逻辑尺寸（地块 = 格面、控件 = 尺寸 + 8）；孔被附加节点撑大时也不变。 */
    private focusBaseWidth = 0;
    private focusBaseHeight = 0;
    /** 光圈描边的形状是否需要按六边形画（只有地图地块是 hex）。 */
    private focusShapeHex = false;
    /** 已画出来的描边尺寸，用来「没变就不重画」。 */
    private focusShapeWidth = 0;
    private focusShapeHeight = 0;
    private focusShapeDrawn = false;
    /** 上次画的是不是六边形（换形状但尺寸恰好相同也要重画）。 */
    private focusShapeDrawnHex = false;
    /** 当前焦点要一起圈进来的附加节点（关卡编号气泡等），没配就是空数组。 */
    private focusExtra: readonly Node[] = NO_FOCUS_EXTRA;
    /**
     * 这一步要不要弹气泡文案（`resolveFocus` 按 {@link guideFocusHintText} 的结果写入）。
     *
     * 默认真有文案：只有 `resolveFocus` 明确算出空串才不出气泡。判据放在这里而不是
     * `placeFocusRing` 里重新推 —— 那个方法每帧跑，不该再拖着焦点标识做一次文案映射。
     */
    private hintTextVisible = true;
    private readonly focusLocal = new Vec3();
    /** 手指落点（宿主本地坐标）：默认 = 主焦点中心，`focusHandNode` 有效时 = 那一块的中心。 */
    private readonly focusHandLocal = new Vec3();
    private readonly focusWorld = new Vec3();
    private readonly focusEdgeWorld = new Vec3();
    private readonly focusCorner = new Vec3();
    private readonly clipCenter = new Vec3();
    private readonly clipCorner = new Vec3();
    /** 附加节点的世界/本地角点（每帧复用，别在循环里 new）。 */
    private readonly extraWorld = new Vec3();
    private readonly extraLocal = new Vec3();
    private readonly extraCornerWorld = new Vec3();
    private readonly extraCornerLocal = new Vec3();
    private focusClips: UITransform[] = [];
    private focusScaleX = 1;
    private focusScaleY = 1;
    private focusProvider: ((key: string) => IGuideFocusTarget | null) | null = null;
    /** 下一次可以再问业务侧要焦点的时间戳（见 `FOCUS_RETRY_INTERVAL_MS`）。 */
    private focusRetryAt = 0;
    /** 当前立绘的显示宽度（`placePortrait` 算右对齐偏移用；0 = 没有立绘在显示）。 */
    private portraitDisplayWidth = 0;
    /** 当前立绘的显示高度（`placePortrait` 算下沉量用；0 = 没有立绘在显示）。 */
    private portraitDisplayHeight = 0;
    /** 这一句的说话人有没有配到立绘（`applyPortrait` 的结果）。 */
    private portraitShown = false;
    /** 立绘是否正因「挡住焦点孔」被临时藏起来（两侧都站不下才会置真）。 */
    private portraitSuppressed = false;
    /** 立绘当前站哪一侧：-1 = 左侧（默认，用户 2026-12-07 改），1 = 右侧（孔占了左边时让位）。 */
    private portraitSide: 1 | -1 = PORTRAIT_DEFAULT_SIDE;
    /**
     * 名字底板（`DialogBox/NamePlate`）的 UITransform；prefab 里找不到就是 null。
     *
     * 它比对话条框体高出一截（2026-12-07 实测凸出 32px），选项按钮如果从框体上沿往上排，
     * 最下面那颗会压住「卡牌系统」这行名字 —— 立足线要按它的顶算（见 {@link choiceAnchorY}）。
     */
    private namePlateTransform: UITransform | null = null;
    /** 当前步的遮罩类型 —— 立绘遮挡只在「挖孔」形态（`hole` / `holeThrough` / `holeLock`）判。 */
    private currentMaskType: GuideMaskType = GuideMaskType.Full;
    /**
     * 这一步是不是**强制引导**（`maskType: holeLock`）：整层只认孔里那个控件，对话条也不吃点击。
     *
     * 用字段而不是在 `onTap` 里直接比 `currentMaskType`：`onTap` 会被 `guide-dialog-dismiss` /
     * `guide-mask-click` 从源码里抽进沙盒 class 执行，那里没有 `GuideMaskType` 这个模块级绑定，
     * 直接比就是 ReferenceError。字段在沙盒里是 `undefined`（falsy）⇒ 老用例照旧跑。
     */
    private forcedGuide = false;
    /**
     * 点击链路探针开关（用户 12-08：「点了没反馈，加个点击事件查问题」）。
     *
     * 🔴 这里刻意用**字段 + 内联 console**，不从 `GuideClickProbe` import：
     * `onTap` / `onAnywhereTap` / `swallowTap` 会被几个单测（`guide-dialog-dismiss`、
     * `guide-mask-click`）从源码里抽出来、塞进沙盒 class 里直接执行，那时模块级 import
     * 并不存在，一调用就是 ReferenceError。字段（沙盒 class 里没有 ⇒ `undefined` ⇒ falsy）
     * 让这些抽出来的方法在沙盒里静默跳过，运行时照常打日志。
     *
     * 日志格式与 `GuideClickProbe.guideClickTrace` 一致（`[guide-click] 阶段 · k=v`），
     * 控制台按 `guide-click` 过滤即是一条完整的点击链路。
     */
    private clickProbeOn = true;
    /** 最近一次全局触摸的 UI 坐标（`onAnywhereTap` 写；遮罩回调拿不到坐标，用它对齐）。 */
    private clickProbeUI = '';

    /** 探针公共字段：哪一步、什么遮罩、焦点是谁、台词第几拍、能不能推进。 */
    private clickProbeFields(): string {
        return ` · step=${this.stepId || '-'} · mask=${this.currentMaskType} · focus=${this.focusKey || '-'}`
            + ` · beat=${this.index + 1}/${this.beats.length} · canAdvance=${this.canAdvance}`
            + ` · closed=${this.dialogClosed}`
            + ` · blocker=${this.blockerNode ? this.blockerNode.active : '-'}`;
    }

    /**
     * 当前激活的孔在世界坐标下的矩形（`序号@x,y WxH`）。
     *
     * 有了它，「点击落点 vs 孔位置」的偏差可以直接从日志读出来 —— 孔挖偏了才会出现
     * 「气泡指着地块、点下去被黑区吃掉」。
     */
    private clickProbeHoles(): string {
        const parts: string[] = [];
        for (let i = 0; i < this.holeCatchers.length; i++) {
            const catcher = this.holeCatchers[i];
            if (!catcher.node.active) continue;
            const box = catcher.transform.getBoundingBoxToWorld();
            parts.push(`${i}@${Math.round(box.x)},${Math.round(box.y)}`
                + ` ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
        return parts.length > 0 ? parts.join(' | ') : '-';
    }

    protected onLoad(): void {
        this.portraitSprite = this.portraitNode.getComponent(Sprite);
        this.nameText = this.nameLabelNode.getComponent(Label);
        this.contentText = this.contentLabelNode.getComponent(RichText);
        this.dimSprite = this.dimNode.getComponent(Sprite);
        this.hostTransform = this.node.getComponent(UITransform);
        this.hintTransform = this.mapHint.getComponent(UITransform);
        this.blockerTransform = this.blockerNode.getComponent(UITransform);
        this.dialogTransform = this.dialogBox.getComponent(UITransform);
        this.dialogWidget = this.dialogBox.getComponent(Widget);
        this.defaultDialogBottom = this.dialogWidget.bottom;
        // 名字底板是对话条的子节点（`DialogBox/NamePlate`）；找不到就退回「按框体上沿排按钮」。
        const namePlate = this.dialogBox.getChildByName('NamePlate');
        this.namePlateTransform = namePlate ? namePlate.getComponent(UITransform) : null;
        this.node.on(Node.EventType.SIZE_CHANGED, this.onLayoutChanged, this);
        this.focusGraphics = this.focusRing.getComponent(Graphics);
        // prefab 里没有 UIOpacity 就补一个：描边呼吸只改这个值，不重建 Graphics 几何。
        this.ringOpacity = this.focusRing.getComponent(UIOpacity) ?? this.focusRing.addComponent(UIOpacity);
        this.focusMaskSprites = this.focusMasks.map(node => node.getComponent(Sprite));
        this.maskButtons = this.focusMasks.map(node => node.getComponent(Button));
        this.maskTransforms = this.focusMasks.map(node => node.getComponent(UITransform));
        this.schedule(this.resolveFocus, 0.25);
        this.blockerNode.on(Button.EventType.CLICK, this.onTap, this);
        // 焦点孔外的遮罩**只挡不推进**（用户 2026-12-08 第 3 条：点黑的地方不该当点对话条）。
        // 「孔内点一下也算推进」由 `syncHoleCatchers` 铺的那块透明点击区负责：
        // 孔要让玩家看得见里面的东西，但这一步是强制对话，点进去不该触发下面那个按钮。
        for (const mask of this.focusMasks) mask.on(Button.EventType.CLICK, this.swallowTap, this);
        this.debugSkipNode.active = DEBUG;
        if (DEBUG) this.debugSkipNode.on(Button.EventType.CLICK, this.onDebugSkipTap, this);
        this.createPinchHint();
        // 弱引导（`none`）：屏幕上**没有**遮罩/Blocker 去接「点哪都收对话条」的活儿（那种步要玩家
        // 去点地块，铺满屏的点击区会把地块吃掉）⇒ 挂全局触摸，只读不吞（见 `onAnywhereTap`）。
        input.on(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
        this.warnIfNotUiLayer();
    }

    protected onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.onAnywhereTap, this);
    }

    /**
     * 弱引导「点任意地方收起对话条」（用户 2026-11-18 第 27 条：7-1 解锁地块）。
     *
     * 三条约束同时成立才动：
     * ① 只认 `maskType === 'none'` 的步 —— `full` / `hole` 的收起路径是遮罩与 Blocker，
     *    在那些步上再加一只手会把「点对话条推进台词」变成一碰就关；
     *    挖孔穿透步（`holeThrough`，8-1）同样不在这里收：它点别处的语义是**让给下面的界面**
     *    （切页 / 点别的入口），不是「关掉台词」；
     * ② 点的是**对话条以外**的地方 —— 落在对话条上就交给 `onTap` 正常逐句推进；
     * ③ 本层真的在显示、而且这一步的台词还没收。
     *
     * ⚠️ 走 `input` 而不是加节点：Cocos 的 UI 事件命中即止，在引导层铺一块全屏点击区会把
     * 「可以点其他地块」这条要求直接废掉。全局 `input` 监听不消费触摸，地块照常收到点击
     * （`VScrollView` 的 `_onGlobalTouchEnd` 也是同一个用法）。
     */
    /** 只在弱引导步（`none`）里管「点哪都收对话条」和「点击后收起光圈 / 手指」，见 {@link onAnywhereTap}。 */
    private onAnywhereTap(event: EventTouch): void {
        // 探针①：全局触摸。挂在 `input` 上、先于任何节点回调跑，所以**每一**次点击都会到这里
        // —— 有这条而没有后面的 `intent`，说明这一下被引导层或别的接收层吃掉了。
        if (this.clickProbeOn) {
            const ui = event.getUILocation();
            this.clickProbeUI = `${Math.round(ui.x)},${Math.round(ui.y)}`;
            console.log(`[guide-click] touch · ui=${this.clickProbeUI}${this.clickProbeFields()}`
                + ` · layer=${this.node.activeInHierarchy} · holes=${this.clickProbeHoles()}`);
        }
        if (this.currentMaskType !== GuideMaskType.None || !this.node.activeInHierarchy) return;
        // 选项屏等的是按钮，点别处既不推进也不算「看完台词」（否则一碰屏幕就把选项跳过去了）。
        if (this.choicesVisible) return;
        const box = this.dialogTransform.getBoundingBoxToWorld();
        const onDialog = this.dialogBox.active && !this.dialogClosed && box.contains(event.getUILocation());
        if (onDialog) return;
        // 弱引导：玩家已经点下去了（点对话条以外 / 没有对话条时任意点击）⇒ 光圈和手指当场收起，
        // 后续同一步重画（面板打开、云层过渡）也不再画回（用户 2026-12-16）。
        this.dismissFocusHint();
        if (this.dialogClosed || !this.dialogBox.active) return;
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        if (this.canAdvance) {
            // `none` + `click`（4-4 规则播报）：这一步的「关掉」本来就等于「推进」——
            // 点对话条走 `Advance`，点别处也该是同一件事，否则那一步只剩按对话条才动得了。
            this.onTap();
            return;
        }
        this.dismissDialog();
    }

    /**
     * 收起弱引导的光圈 / 手指 / 气泡（弱引导被点过之后，直到换步才由 `render` 复位）。
     * 孔上的点击区也一并撤掉，避免隐藏提示后仍留一块透明区接点击。
     */
    private dismissFocusHint(): void {
        if (!this.hintDismissed) {
            this.hintDismissed = true;
            this.focusRing.active = false;
            this.focusHand.active = false;
            for (const ring of this.extraRings) ring.node.active = false;
            this.mapHint.active = false;
            this.syncHoleCatchers(NO_FOCUS_RECTS);
        }
        // 记下是哪一步：`hide()` 让位后同一步再画回来也不许重新显示（换步才作废）。
        this.hintDismissedStepId = this.stepId;
    }

    /**
     * 组合层按业务状态调用的兜底：这一步的弱引导提示已经被玩家动作点掉（如开战按钮 / 点开关卡面板），
     * 立刻收起光圈、手指与气泡；本层当前不在显示（`hide()` 过）时也记下步号，等重画时保持收起。
     */
    dismissStepHint(stepId: string): void {
        if (!stepId) return;
        this.hintDismissedStepId = stepId;
        if (this.stepId === stepId) this.dismissFocusHint();
    }

    private setNodeSize(node: Node, width: number, height: number): void {
        node.getComponent(UITransform).setContentSize(width, height);
    }

    /**
     * 建双指演示层（幂等）：左右两个圈 + 一句文案，位置与透明度由 `update` 逐帧写。
     *
     * 插入位置刻意排在 `DebugSkip` **之前**：盖住它就没法连点跳过整条引导了，
     * 而 DEBUG 构建里那是唯一的逃生口。
     */
    private createPinchHint(): void {
        if (this.pinchHint) return;
        const host = new Node('PinchHint');
        host.layer = Layers.Enum.UI_2D as unknown as number;
        host.addComponent(UITransform).setContentSize(PINCH_HINT_BOX_WIDTH, PINCH_HINT_BOX_HEIGHT);
        host.setPosition(0, PINCH_HINT_CENTER_Y, 0);
        this.pinchOpacity = host.addComponent(UIOpacity);
        this.pinchLeft = this.createPinchCircle(host, 'PinchLeft');
        this.pinchRight = this.createPinchCircle(host, 'PinchRight');

        const labelNode = new Node('Text');
        labelNode.layer = host.layer;
        host.addChild(labelNode);
        labelNode.addComponent(UITransform).setContentSize(PINCH_HINT_BOX_WIDTH, 40);
        labelNode.setPosition(0, PINCH_HINT_TEXT_OFFSET_Y, 0);
        const label = labelNode.addComponent(Label);
        // 字号 / 描边跟 `MapHint/Text` 同一套（prefab 里 Arial 系统字）：白字压在战场上也读得清。
        label.fontSize = 30;
        label.lineHeight = 36;
        label.string = PINCH_HINT_ZOOM_IN_TEXT;
        label.color = new Color(255, 255, 255, 255);
        label.enableOutline = true;
        label.outlineColor = new Color(24, 18, 10, 230);
        label.outlineWidth = 3;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        this.pinchLabel = label;

        host.active = false;
        // 黑底与圆圈必须是两个节点：圆圈整块挂着 `UIOpacity` 做「换文案时淡一下」，
        // 黑底跟着淡就成了每 2s 抖一次屏；分开挂，黑底恒 50%。
        const backdrop = this.buildPinchBackdrop();
        const debugIndex = this.node.children.indexOf(this.debugSkipNode);
        const at = debugIndex >= 0 ? debugIndex : this.node.children.length;
        this.node.insertChild(backdrop, at);
        // 兄弟节点按顺序绘制：插在黑底后一位才盖在它上面。
        this.node.insertChild(host, at + 1);
        this.pinchHint = host;
    }

    /**
     * 建黑底条（不自己挂父节点，由 {@link createPinchHint} 插到圆圈下面）。
     *
     * 用 `Graphics` 填矩形，不依赖美术资源；宽度取引导层宽度（＝屏幕宽），
     * 面板尺寸变了由 {@link onLayoutChanged} 重画 —— `Graphics` 的几何不会跟着节点尺寸走。
     */
    private buildPinchBackdrop(): Node {
        const node = new Node('PinchBackdrop');
        node.layer = Layers.Enum.UI_2D as unknown as number;
        const transform = node.addComponent(UITransform);
        const width = this.hostTransform.width || PINCH_HINT_BOX_WIDTH;
        transform.setContentSize(width, PINCH_HINT_BACKDROP_HEIGHT);
        node.setPosition(0, PINCH_HINT_CENTER_Y, 0);
        this.pinchBackdropGraphics = node.addComponent(Graphics);
        this.drawPinchBackdrop(width);
        node.active = false;
        this.pinchBackdrop = node;
        return node;
    }

    /** 按给定宽度重画黑底条（中心落在双指提示的 y 上，上下各半）。 */
    private drawPinchBackdrop(width: number): void {
        const graphics = this.pinchBackdropGraphics;
        if (!graphics || !(width > 0)) return;
        graphics.clear();
        graphics.fillColor = new Color(0, 0, 0, PINCH_HINT_BACKDROP_ALPHA);
        graphics.rect(-width / 2, -PINCH_HINT_BACKDROP_HEIGHT / 2, width, PINCH_HINT_BACKDROP_HEIGHT);
        graphics.fill();
        this.pinchBackdropWidth = width;
    }

    /**
     * 让黑底条贴住当前屏幕宽（幂等）。
     *
     * 建层时宿主可能还没被 Widget 撑开（宽度 0 / 旧值），所以除了 `SIZE_CHANGED`
     * 还在每帧驱动里查一次 —— 只比一个数，比等一个可能不来的事件稳。
     */
    private fitPinchBackdrop(): void {
        if (!this.pinchBackdrop) return;
        const width = this.hostTransform.width || PINCH_HINT_BOX_WIDTH;
        if (Math.abs(width - this.pinchBackdropWidth) < 0.5) return;
        const transform = this.pinchBackdrop.getComponent(UITransform);
        if (transform) transform.setContentSize(width, PINCH_HINT_BACKDROP_HEIGHT);
        this.drawPinchBackdrop(width);
    }

    /** 一个圈 = 描边圆环；圆心那一点是「指尖」，让两个圈的分开 / 靠拢读得出是捏合。 */
    private createPinchCircle(parent: Node, name: string): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        node.addComponent(UITransform).setContentSize(PINCH_HINT_RADIUS * 2, PINCH_HINT_RADIUS * 2);
        const ring = node.addComponent(Graphics);
        ring.lineWidth = PINCH_HINT_LINE_WIDTH;
        ring.strokeColor = new Color(255, 255, 255, 240);
        ring.circle(0, 0, PINCH_HINT_RADIUS);
        ring.stroke();

        const dot = new Node('Finger');
        dot.layer = node.layer;
        node.addChild(dot);
        dot.addComponent(UITransform).setContentSize(PINCH_HINT_FINGER_RADIUS * 2, PINCH_HINT_FINGER_RADIUS * 2);
        const finger = dot.addComponent(Graphics);
        finger.fillColor = new Color(255, 255, 255, 240);
        finger.circle(0, 0, PINCH_HINT_FINGER_RADIUS);
        finger.fill();
        return node;
    }

    /** 双指演示的逐帧写入：两个圈对称张开 / 收拢，文案随相位换，交界处整体淡一下。 */
    private stepPinchHint(): void {
        this.fitPinchBackdrop();
        const motion = pinchHintMotion(this.animationStartedAt, Date.now());
        if (this.pinchLeft) this.pinchLeft.setPosition(-motion.gap, 0, 0);
        if (this.pinchRight) this.pinchRight.setPosition(motion.gap, 0, 0);
        if (this.pinchOpacity) {
            this.pinchOpacity.opacity = Math.round(255 * motion.alpha);
        }
        if (this.pinchLabel) {
            this.pinchLabel.string = motion.zoomIn ? PINCH_HINT_ZOOM_IN_TEXT : PINCH_HINT_ZOOM_OUT_TEXT;
        }
    }

    /**
     * 层级自检：`prefab_lifecycle create` 会把节点 layer 从 UI_2D(33554432) 改成 DEFAULT(1073741824)，
     * 而 UI 相机只渲染 UI_2D ⇒ 表现为「日志全打、界面全空、零报错」。这条 warn 就是给那个现场用的。
     */
    private warnIfNotUiLayer(): void {
        const want = Layers.Enum.UI_2D as unknown as number;
        if (this.node.layer === want) return;
        console.warn(`[GuideDialog] 节点 layer=${this.node.layer} 不是 UI_2D(${want})，UI 相机不会渲染它`);
        this.node.layer = want;
        for (const child of this.node.children) child.layer = want;
    }

    /**
     * 遮罩样式：**只改 alpha 与「吃不吃饭点击」**。颜色、白图、尺寸全在 prefab 里（走 MCP），
     * 代码不重复配。
     *
     * 为什么这部分进不了 prefab：`maskType` 是运行时数据（每步不同），同一个 `Dim`
     * 在 full 步要 60%、hole 步要 40% —— 静态资源撑不住这种切换。
     * `none`（弱引导）直接 0：连压暗都不要，节点显隐交给 `placeFocusRing` 统一管。
     * `holeThrough` 的 alpha 跟 `hole` 一样（挖孔高亮的形式不变），差别只在下面那句 Button。
     * `holeLock`（锁屏）的 alpha 也跟 `hole` 一样：视觉不变，差别只在对话条吃不吃点击。
     */
    private applyMaskStyle(maskType: GuideMaskType): void {
        const dim = this.dimSprite;
        const color = dim.color.clone();
        color.a = maskType === GuideMaskType.None ? 0
            : maskType === GuideMaskType.Hole || maskType === GuideMaskType.HoleThrough
                || maskType === GuideMaskType.HoleLock ? HOLE_MASK_ALPHA : FULL_MASK_ALPHA;
        dim.color = color;
        for (const sprite of this.focusMaskSprites) sprite.color = color;
        // 🔴 挖孔穿透（8-1）：压暗照画，但孔外**不吃点击**。
        //
        // 四块遮罩原本兼任「孔外点击区」（都绑了 CLICK → onTap，见 `onLoad`），孔外点哪
        // 都等于点对话条。8-1 要玩家自己去点底栏的任务入口，同时点错了也得能切到别的页
        // （用户 2026-11-25），所以这一步把 Button 停用 —— 停用后它不再注册触摸监听，
        // 命中直接漏给下层；Sprite 不动，挖孔与压暗一模一样。
        const blocksOutside = maskType !== GuideMaskType.HoleThrough;
        for (const button of this.maskButtons) {
            if (button) button.enabled = blocksOutside;
        }
        this.layoutBlocker();
    }

    /** 这一步是不是「挖孔」形态（孔要参与立绘让位）。`holeThrough` / `holeLock` 的孔与 `hole` 完全一致。 */
    private usesFocusHole(): boolean {
        return this.currentMaskType === GuideMaskType.Hole
            || this.currentMaskType === GuideMaskType.HoleThrough
            || this.currentMaskType === GuideMaskType.HoleLock;
    }

    /** 只按配置的焦点标识定位；没有焦点的对话步骤不显示操作手指。 */
    private applyHints(state: IGuideViewState): void {
        this.focusKey = state.focusNode;
        this.focusRequireAction = state.requireAction;
        this.focusTarget = null;
        this.focusTransform = null;
        // 换步 ⇒ 立刻可以再问一次（上一步的节流不该拖住这一步）。
        this.focusRetryAt = 0;
        this.tapHintWanted = state.completeCond === 'click' && !state.focusNode;
        this.tapHint.active = this.tapHintWanted;
        this.mapHint.active = false;
        this.focusRing.active = false;
        this.focusHand.active = false;
        // 换步 ⇒ 上一步的附加孔与附加光圈立刻收（新的会在 `resolveFocus` 里重新解析）。
        this.focusHoleNodes = NO_FOCUS_HOLES;
        // 手指落点一起作废：新的一步在 `placeFocusRing` 里重新算（否则它会停在上一块上）。
        this.focusHandNode = null;
        for (const ring of this.extraRings) ring.node.active = false;
        // 双指演示（4-3）：这一步等的是手势，不出光圈 / 手指 / 点击气泡，只演两个圈。
        const pinchStep = state.requireAction === 'pinch';
        if (this.pinchHint) this.pinchHint.active = pinchStep;
        if (this.pinchBackdrop) this.pinchBackdrop.active = pinchStep;
        this.animationStartedAt = Date.now();
        this.tapHint.setScale(1, 1, 1);
        this.mapHint.setScale(1, 1, 1);
        // 气泡文案与显隐在 `resolveFocus` 里按「解析到的焦点目标」统一写入：
        // 同一步的焦点格可能从救援宝箱回退到关卡格（`levelFallback`），文案要跟着换。
        this.resolveFocus();
        this.layoutBlocker();
    }

    /** 当前焦点目标还有效（节点活着且真的在树上）。 */
    private hasLiveFocus(): boolean {
        const target = this.focusTarget;
        return !!target && target.node.isValid && target.node.activeInHierarchy;
    }

    /**
     * 目标晚到就再要一次（节流到 {@link FOCUS_RETRY_INTERVAL_MS}）。
     *
     * 只解决「该有的目标还没出现」：拿到就对齐并返回 true（`resolveFocus` 内部已跑过
     * `placeFocusRing`）；拿不到返回 false，调用方照常按「暂无焦点」摆。
     */
    private reacquireFocus(): boolean {
        if (!this.focusProvider) return false;
        const now = Date.now();
        if (now < this.focusRetryAt) return false;
        this.focusRetryAt = now + FOCUS_RETRY_INTERVAL_MS;
        this.resolveFocus();
        return this.hasLiveFocus();
    }

    private readonly resolveFocus = (): void => {
        const target = this.focusKey && this.focusProvider ? this.focusProvider(this.focusKey) : null;
        this.focusTarget = target;
        // 气泡文案：文案为空 = 这一步不出气泡（手指已经说明点哪，见 `guideFocusHintText`）；
        // 显隐在 `placeFocusRing` 里逐帧下发，这里只留标记。
        // 🔴 必须在 `placeFocusRing` 之前写：它要按 `hintTextVisible` 决定 `mapHint.active`。
        this.focusHintText.string = guideFocusHintText(this.focusKey, this.focusRequireAction,
            target?.levelFallback === true);
        this.hintTextVisible = this.focusHintText.string.length > 0;
        this.focusTransform = target ? target.node.getComponent(UITransform) : null;
        this.focusExtra = target?.extra ?? NO_FOCUS_EXTRA;
        // 附加孔逐帧重新量：面板在演出中可能换等级（列表换行高、按钮显隐），
        // 但节点引用本身来自这次解析，换步时会被下一次 `resolveFocus` 覆盖。
        this.focusHoleNodes = target?.holes ?? NO_FOCUS_HOLES;
        // 手指落点同理逐帧算：那一块（升级按钮）的字数/尺寸会随等级、成功率变化。
        this.focusHandNode = target?.hand ?? null;
        this.focusHandHidden = target?.hideHand === true;
        this.focusClips.length = 0;
        if (target) {
            for (let parent = target.node.parent; parent; parent = parent.parent) {
                if (parent.getComponent(Mask)) this.focusClips.push(parent.getComponent(UITransform));
            }
        }
        if (target && this.focusTransform) {
            const hex = target.shape === 'hex';
            this.focusWidth = hex ? HEX_GRID_FACE_WIDTH : this.focusTransform.width + 8;
            this.focusHeight = hex ? HEX_GRID_FACE_HEIGHT : this.focusTransform.height + 8;
            // 逻辑尺寸（地块自身那一块）：孔被附加节点撑大之后，逐帧算四角**必须**还用它，
            // 否则第二帧就拿「上一帧的并集尺寸」去推屏幕尺寸，越滚越大。
            this.focusBaseWidth = this.focusWidth;
            this.focusBaseHeight = this.focusHeight;
            // 描边的形状（六边形 / 圆角矩形）跟着焦点类型走；**尺寸**由 `placeFocusRing` 定
            // —— 有附加节点时孔要被撑大（关卡编号气泡要一起圈住），在那里才算得出来。
            this.focusShapeHex = hex;
        }
        this.placeFocusRing();
    };

    private placeFocusRing(): void {
        const target = this.focusTarget;
        const transform = this.focusTransform;
        let visible = false;
        let dialogBottom = this.defaultDialogBottom;
        // 孔的半宽半高要带出 if 块给立绘遮挡判定用（`syncPortraitSuppression`）。
        let focusHalfWidth = 0;
        let focusHalfHeight = 0;
        // 附加孔（宿主本地坐标）：主孔没落定时一个都不算（别单独亮一块孤零零的孔）。
        let extraHoles: IGuideFocusRect[] = NO_FOCUS_RECTS;
        if (target && transform && target.node.isValid && target.node.activeInHierarchy) {
            // 控件的可视中心可能不在锚点；六边形还要包含格面的内容偏移。
            this.focusCorner.set((0.5 - transform.anchorX) * transform.width,
                (0.5 - transform.anchorY) * transform.height + (target.shape === 'hex' ? HEX_GRID_CONTENT_LIFT : 0), 0);
            transform.convertToWorldSpaceAR(this.focusCorner, this.focusWorld);
            this.hostTransform.convertToNodeSpaceAR(this.focusWorld, this.focusLocal);
            this.focusCorner.x += this.focusBaseWidth / 2;
            this.focusCorner.y += this.focusBaseHeight / 2;
            transform.convertToWorldSpaceAR(this.focusCorner, this.focusEdgeWorld);
            this.hostTransform.convertToNodeSpaceAR(this.focusEdgeWorld, this.focusCorner);
            let halfWidth = Math.abs(this.focusCorner.x - this.focusLocal.x);
            let halfHeight = Math.abs(this.focusCorner.y - this.focusLocal.y);
            // 装饰框的留白可以越过边缘，控件本身仍完整可见（如贴底的英雄页签）。
            const contentRatioX = target.shape === 'hex' ? 1 : transform.width / this.focusBaseWidth;
            const contentRatioY = target.shape === 'hex' ? 1 : transform.height / this.focusBaseHeight;
            const limitX = this.hostTransform.width / 2 - halfWidth * contentRatioX;
            const limitY = this.hostTransform.height / 2 - halfHeight * contentRatioY;
            visible = halfWidth > 0 && halfHeight > 0 && Number.isFinite(this.focusLocal.x) && Number.isFinite(this.focusLocal.y)
                && Math.abs(this.focusLocal.x) <= limitX && Math.abs(this.focusLocal.y) <= limitY;
            for (const clip of this.focusClips) {
                clip.convertToNodeSpaceAR(this.focusWorld, this.clipCenter);
                clip.convertToNodeSpaceAR(this.focusEdgeWorld, this.clipCorner);
                const x = this.clipCenter.x, y = this.clipCenter.y;
                const dx = Math.abs(this.clipCorner.x - x) * contentRatioX;
                const dy = Math.abs(this.clipCorner.y - y) * contentRatioY;
                if (x - dx < -clip.anchorX * clip.width || x + dx > (1 - clip.anchorX) * clip.width
                    || y - dy < -clip.anchorY * clip.height || y + dy > (1 - clip.anchorY) * clip.height) visible = false;
            }
            if (visible) {
                // 附加节点（关卡编号气泡）一起圈进来：孔、光圈、四块遮罩全按整组的外接矩形走。
                const merged = this.unionWithExtras(halfWidth, halfHeight);
                if (merged) {
                    this.focusLocal.set(merged.x, merged.y, 0);
                    halfWidth = merged.halfWidth;
                    halfHeight = merged.halfHeight;
                    // 并集是「屏幕上的矩形」⇒ 描边直接按它画，缩放回到 1（不再拿地块的逻辑尺寸去放大）。
                    this.focusWidth = merged.halfWidth * 2;
                    this.focusHeight = merged.halfHeight * 2;
                    this.focusShapeHex = false;
                } else {
                    // 没有附加节点（或气泡刚好不显示）⇒ 一切都回到地块自身的逻辑尺寸。
                    this.focusWidth = this.focusBaseWidth;
                    this.focusHeight = this.focusBaseHeight;
                    this.focusShapeHex = target.shape === 'hex';
                }
                this.drawFocusShape();
                this.focusScaleX = halfWidth * 2 / this.focusWidth;
                this.focusScaleY = halfHeight * 2 / this.focusHeight;
                // ⚠️ 这里是**每帧**跑的对齐（相机/父节点可能在动），所以四件事都先比较再写：
                // · `setPosition` / `setContentSize` 不比较就写，等于每帧把四条遮罩的 Sprite 顶点、
                //   光圈与手指的 transform 全部标脏重建 —— 手指的呼吸动画就会一卡一卡（用户实测反馈）。
                // · 缩放与手指浮动**不在这里写**：它们由 `update` 的呼吸每帧统一下发，两边都写会互相覆盖。
                if (!this.focusRing.position.equals(this.focusLocal)) this.focusRing.setPosition(this.focusLocal);
                // 手指落点（默认主孔中心；多孔步点名的按钮另算）—— 只写坐标，浮动仍在 `update` 里加。
                this.placeFocusHand();
                const hintWidth = this.hintTransform.width;
                const hintLimitX = (this.hostTransform.width - hintWidth) / 2 - 12;
                const hintX = Math.max(-hintLimitX, Math.min(hintLimitX, this.focusLocal.x));
                const hintY = Math.min(this.focusLocal.y + halfHeight + HINT_ABOVE_FOCUS, this.hostTransform.height / 2 - 100);
                const hint = this.mapHint.position;
                if (hint.x !== hintX || hint.y !== hintY) this.mapHint.setPosition(hintX, hintY, 0);
                // 附加孔：各自一个孔、各自一个光圈（并集会把两者之间的无关区域甚至别的按钮一起点亮）。
                // 没配附加孔就整段不碰（连量都不量）—— 老口径的四块遮罩原样不动。
                const holeNodes = this.focusHoleNodes as readonly Node[] | undefined;
                extraHoles = holeNodes && holeNodes.length > 0 ? this.measureExtraHoles(holeNodes) : NO_FOCUS_RECTS;
                if (extraHoles.length > 0) {
                    this.layoutFocusHoles([{ x: this.focusLocal.x, y: this.focusLocal.y, halfWidth, halfHeight },
                        ...extraHoles]);
                } else {
                    this.layoutFocusMasks(this.focusLocal.x, this.focusLocal.y, halfWidth, halfHeight);
                }
                // 对话条要让开**最低的那个孔**：多孔是上下排（奖励栏在上、升级按钮在下），
                // 只按主孔算，对话框会盖住下面那个孔。
                let dialogFocusY = this.focusLocal.y;
                let dialogFocusHalf = halfHeight;
                for (const hole of extraHoles) {
                    if (hole.y - hole.halfHeight < dialogFocusY - dialogFocusHalf) {
                        dialogFocusY = hole.y;
                        dialogFocusHalf = hole.halfHeight;
                    }
                }
                dialogBottom = guideDialogBottom(this.hostTransform.height, this.dialogTransform.height,
                    this.defaultDialogBottom, dialogFocusY, dialogFocusHalf);
                focusHalfWidth = halfWidth;
                focusHalfHeight = halfHeight;
            }
        }
        // 弱引导（`none`）：**不压暗、不挡点击、不弹气泡文案**，只留光圈 + 手指。
        // 这几步等的是玩家在世界里点地块，压暗会把手感做坏，气泡又和手指说的是同一件事。
        // 另一档弱引导 `holeThrough`（8-1）**不在这里**：它压暗、挖孔、气泡全留（视觉同 `hole`），
        // 只把「孔外吃点击」这一项放开（见 `applyMaskStyle` 的 Button 开关）。
        // `hintTextVisible`：没有专用文案的步（泛指「点击这里」那种）干脆不弹 —— 见 `guideFocusHintText`。
        const noMask = this.currentMaskType === GuideMaskType.None;
        const noHint = HINT_HIDDEN_PREFIXES.some((prefix) => this.focusKey.startsWith(prefix));
        // 弱引导被点过之后（`hintDismissed`）光圈 / 手指 / 气泡一起收；换步才恢复。
        const hintVisible = visible && !this.hintDismissed;
        const changed = this.focusRing.active !== hintVisible;
        this.focusRing.active = hintVisible;
        // 纯展示区（`hideHand`）只留光圈，不画手指：那块没有可点的东西，指过去就是误导。
        this.focusHand.active = hintVisible && !this.focusHandHidden;
        // 焦点没了（换步 / 目标未就绪 / 弱引导点击后收起）⇒ 孔上的点击区当场收，别端着上一帧的尺寸接点击。
        if (!hintVisible) this.syncHoleCatchers(NO_FOCUS_RECTS);
        // 附加光圈只在「有附加孔、且主孔可见」时存在；两者都没有就别碰那套机器（老步零开销）。
        if (extraHoles.length > 0 || (this.extraRings as IExtraFocusRing[] | undefined)?.length) {
            this.syncExtraHoleRings(hintVisible ? extraHoles : NO_FOCUS_RECTS);
        }
        this.mapHint.active = hintVisible && !noMask && !noHint && this.hintTextVisible;
        const waitingForBattleFocus = !visible && (this.focusKey.startsWith('Battle/') || this.focusKey.startsWith('BattleResult/'));
        // 「孔外点哪都算点对话条」只对**靠点击推进**的步成立（判据集中在 `needsFullScreenBlock`）。
        //
        // 🔴 其余步（翻地块 / 点宝箱 / 抽卡 / 开战）等的是**世界里的动作**：此刻焦点要是没解析出来
        // （宝箱还没冒出来、格子挪出视口、只剩一格可点却已变成另一种状态），铺满屏的点击区就把玩家
        // 唯一能点的目标一起挡住了 —— 表现为「点屏幕任意地方无反馈」，整条引导死在这里（2-2 踩过）。
        // 宁可在这一小段时间不挡：玩家还能拖地图、点格子，等焦点一出来光圈照常接管。
        const fullBlock = this.needsFullScreenBlock();
        this.dimNode.active = !noMask && fullBlock;
        // 光圈等到了才开口（`narrationPending`）：同一帧把第一句放出来，对话条跟着亮。
        // 这里而不是 `render` 里判，因为焦点可能比这一步晚好几拍才解析出来（地块还在建）。
        if (visible && this.narrationPending) {
            this.narrationPending = false;
            this.playLine(0);
        }
        const awaitingNarration = this.narrationPending && !visible;
        const boxWasActive = this.dialogBox.active;
        this.dialogBox.active = !waitingForBattleFocus && !awaitingNarration
            && !this.dialogClosed && this.beats.length > 0;
        // 🔴 **对话条没了就没有立绘**：两者是同一条演出，分开显隐会在屏幕上留一个「光杆角色」。
        //
        // 收对话条的口子不止一处（点哪都收 / 空台词 / 等光圈 / 战斗焦点 / 被弹窗顶掉），
        // 谁漏一句 `hidePortrait()` 都表现为「台词已经说完，角色还杵在右下角」
        // （用户 2026-11-18 现场：7-1 弱引导把对话条点掉了，豌豆游侠还在）。这里逐帧兜底，
        // 让「立绘的画不画」只由这一个判据决定。
        //
        // 判据用 `portraitShown`（这句有立绘）+ `npcNode.active`（骨骼实例还亮着，见 `hide()` 的坑），
        // **不能**看 `portraitNode.active`：prefab 里那个宿主默认就是 true，空 SpriteFrame 什么都不画，
        // 按它判会变成每帧白写一遍 `spriteFrame = null`。
        if (!this.dialogBox.active && (this.portraitShown || this.npcNode?.active)) this.hidePortrait();
        // 点击区：**至少要盖住对话条自己**。
        //
        // 旧口径是 `!noMask && (visible || fullBlock)`：孔没解析出来、又不是「靠点对话条推进」的步，
        // 三样东西同时不在（无孔 ⇒ 四块遮罩全关；`fullBlock` false ⇒ Blocker 关；`noMask` 的弱引导
        // 更是整条关掉）⇒ 对话条变成**死区**：点它没反应，8s 超时推到末句也收不掉，
        // 一直钉在屏幕底部（用户 2026-11-17 第 19 条现场：6-2 卡牌页，`CardList/Card_68001` 没解析出来）。
        //
        // 现在只要有对话条就留一块点击区（尺寸见 `layoutBlocker`：不是 `fullBlock` 就只盖对话条），
        // 世界该能点的照旧能点 —— 2-2 宝箱 / 6-2 卡牌 / 7-1 地块踩过的整屏拦截不会再回来。
        this.blockerNode.active = fullBlock || this.dialogBox.active;
        // 多孔时池里多出来的块要按「这一帧用了几块」显隐（否则会留一块盖在孔上）。
        const maskCount = this.maskUsed > 0 ? Math.min(this.maskUsed, this.focusMasks.length) : this.focusMasks.length;
        for (let i = 0; i < this.focusMasks.length; i++) this.focusMasks[i].active = i < maskCount && !noMask && visible;
        const dialogMoved = this.dialogWidget.bottom !== dialogBottom;
        // `Widget.bottom` 的 setter 无条件 `_recursiveDirty()`（引擎 widget.ts 的 442-445），
        // 值没变也写会让对话框每帧重排一次 ⇒ 只在真的位移时赋值。
        if (dialogMoved) this.dialogWidget.bottom = dialogBottom;
        // 对话条显隐一变就必须重排点击区：`layoutBlocker` 按「有没有对话条」在
        // 「只盖对话条 / 铺满整屏」之间切，漏这一次它就会带着上一步的整屏尺寸继续拦（2-2 那种死锁）。
        if (changed || dialogMoved || boxWasActive !== this.dialogBox.active) this.layoutBlocker();
        this.placePortrait();
        // 立绘让开孔：位置和孔都是这一帧刚算出来的，紧跟其后判（换步 / 地图滚动都吃得到）。
        this.syncPortraitSuppression(visible, focusHalfWidth, focusHalfHeight);
    }

    /**
     * 手指落点（宿主本地坐标）：默认主焦点中心，{@link focusHandNode} 有效时用那一块的中心。
     *
     * 为什么不用 `focusRing.position` 当手指坐标：光圈一直在主孔上，多孔步里主孔是「看这里」的
     * 奖励栏，要点的却是下面的「升级宝箱」—— 手指跟着光圈走等于指着展示区（用户 12-09 第 1 条）。
     *
     * 每帧重算（面板换等级/成功率会让按钮尺寸变），但**只写坐标**：手指的呼吸浮动仍由
     * `update` 加，两边都写会互相覆盖（见 `placeFocusRing` 的说明）。
     * 目标节点没活性（面板刚销毁 / 按钮被收起）⇒ 退回主孔中心，手指不会留在上一帧的位置。
     */
    private placeFocusHand(): void {
        const node = this.focusHandNode;
        const transform = node && node.isValid && node.activeInHierarchy ? node.getComponent(UITransform) : null;
        if (!node || !transform) {
            this.focusHandLocal.set(this.focusLocal.x, this.focusLocal.y, 0);
            return;
        }
        // 控件的可视中心可能不在锚点：取「一半宽高 - 锚点占比」那一点（与 `placeFocusRing` 同口径）。
        this.focusCorner.set((0.5 - transform.anchorX) * transform.width,
            (0.5 - transform.anchorY) * transform.height, 0);
        transform.convertToWorldSpaceAR(this.focusCorner, this.focusWorld);
        this.hostTransform.convertToNodeSpaceAR(this.focusWorld, this.focusHandLocal);
    }

    /**
     * 主焦点 + 附加节点的外接矩形（宿主本地坐标）；没有附加节点 / 全不可见 ⇒ `null`。
     *
     * 附加节点**跟着地图动**（关卡编号气泡挂在 `StationBadgeLayer`），所以每帧都算：
     * 地图一滚，气泡的世界位置就变了，孔也得跟着长。
     * 取「左下 / 右上」两个角换算到宿主空间再取 min/max —— 不假设节点没被旋转。
     */
    private unionWithExtras(halfWidth: number, halfHeight: number): IGuideFocusRect | null {
        if (!this.focusExtra.length) return null;
        const rects: IGuideFocusRect[] = [
            { x: this.focusLocal.x, y: this.focusLocal.y, halfWidth, halfHeight },
        ];
        for (const node of this.focusExtra) {
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            const transform = node.getComponent(UITransform);
            if (!transform) continue;
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const [ax, ay] of [[-transform.anchorX, -transform.anchorY],
                [1 - transform.anchorX, 1 - transform.anchorY]] as const) {
                this.extraWorld.set(ax * transform.width, ay * transform.height, 0);
                transform.convertToWorldSpaceAR(this.extraWorld, this.extraCornerWorld);
                this.hostTransform.convertToNodeSpaceAR(this.extraCornerWorld, this.extraCornerLocal);
                minX = Math.min(minX, this.extraCornerLocal.x);
                maxX = Math.max(maxX, this.extraCornerLocal.x);
                minY = Math.min(minY, this.extraCornerLocal.y);
                maxY = Math.max(maxY, this.extraCornerLocal.y);
            }
            rects.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2,
                halfWidth: (maxX - minX) / 2, halfHeight: (maxY - minY) / 2 });
        }
        return unionGuideFocusRects(rects);
    }

    /**
     * 画光圈描边（六边形 / 圆角矩形）。
     *
     * 尺寸没变**不重画**：`Graphics.clear()` + `stroke()` 每帧跑一遍就是每帧重建顶点缓冲，
     * 和「手指呼吸卡顿」是同一类开销（见 `placeFocusRing` 的比较再写）。
     */
    private drawFocusShape(): void {
        if (this.focusShapeDrawn && this.focusShapeHex === this.focusShapeDrawnHex
            && this.focusShapeWidth === this.focusWidth && this.focusShapeHeight === this.focusHeight) return;
        this.focusShapeDrawn = true;
        this.focusShapeDrawnHex = this.focusShapeHex;
        this.focusShapeWidth = this.focusWidth;
        this.focusShapeHeight = this.focusHeight;
        const graphics = this.focusGraphics;
        const x = this.focusWidth / 2, y = this.focusHeight / 2;
        graphics.clear();
        if (this.focusShapeHex) {
            graphics.moveTo(-x, 0);
            graphics.lineTo(-x / 2, y);
            graphics.lineTo(x / 2, y);
            graphics.lineTo(x, 0);
            graphics.lineTo(x / 2, -y);
            graphics.lineTo(-x / 2, -y);
            graphics.close();
        } else graphics.roundRect(-x, -y, this.focusWidth, this.focusHeight, 8);
        graphics.stroke();
    }

    /** 四块 Sprite 拼出真实透亮的焦点孔；按钮消费孔外输入，孔内交给原控件。 */
    private layoutFocusMasks(x: number, y: number, halfWidth: number, halfHeight: number): void {
        const width = this.hostTransform.width, height = this.hostTransform.height;
        const left = x - halfWidth, right = x + halfWidth, bottom = y - halfHeight, top = y + halfHeight;
        this.placeMask(0, 0, (height / 2 + top) / 2, width, height / 2 - top);
        this.placeMask(1, 0, (-height / 2 + bottom) / 2, width, bottom + height / 2);
        this.placeMask(2, (-width / 2 + left) / 2, y, left + width / 2, halfHeight * 2);
        this.placeMask(3, (width / 2 + right) / 2, y, width / 2 - right, halfHeight * 2);
        // 单孔只吃 prefab 那四块：多孔留下的池节点得收干净（否则它们还端着上一帧的尺寸）。
        for (let i = 4; i < this.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = 4;
        this.syncHoleCatchers([{ x, y, halfWidth, halfHeight }]);
    }

    /**
     * 把 N 个孔摊成遮罩块（见 {@link maskRectsAroundHoles}）：孔外的每一片都压暗、都接点击。
     *
     * 只在「主孔 + 至少一个附加孔」时走这条；单孔仍旧是老的四块拼接，行为零变化。
     */
    private layoutFocusHoles(holes: readonly IGuideFocusRect[]): void {
        const rects = maskRectsAroundHoles(this.hostTransform.width, this.hostTransform.height, holes);
        this.ensureMaskPool(rects.length);
        for (let i = 0; i < rects.length; i++) {
            this.placeMask(i, rects[i].x, rects[i].y, rects[i].width, rects[i].height);
        }
        for (let i = rects.length; i < this.focusMasks.length; i++) this.placeMask(i, 0, 0, 0, 0);
        this.maskUsed = rects.length;
        this.syncHoleCatchers(holes);
    }

    /**
     * 孔上的透明点击区：`hole` 步点孔内**等于点对话条**（推进台词），但不透给下面那个按钮。
     *
     * 用户 2026-12-08 第 3 条：「点击挖孔的部分和对话框都会继续对话，只屏蔽遮罩黑的部分的点击」。
     * 于是两块互补：黑区（遮罩）挡掉不推进，孔内（这里）接住并推进。
     *
     * 🔴 `holeThrough` 一块都不铺 —— 那一步的孔本来就是让玩家去点下面真正的入口（8-1 的底栏）。
     */
    private syncHoleCatchers(holes: readonly IGuideFocusRect[]): void {
        // 🔴 只在「点哪都算推进对话」的步（`completeCond === 'click'`，即 `canAdvance`）铺。
        //
        // 用户 2026-12-08 第 3 条要的是「点挖孔的部分也算继续对话」—— 那条的前提是**这一步
        // 靠点对话条推进**。`2-1` / `2-2` / `6-1` 这类 `hole` 步恰恰相反：它们要玩家去点孔下面
        // **真正的地块 / 宝箱**（`completeCond = tileFlipped`），铺一块 Button 上去就是 Cocos 的
        // 「命中即止」—— 地块永远收不到 CLICK，`tileFlipped` 永不上报，表现为
        // 「气泡指着地块、点下去只把气泡收掉，要点第二下」。12-08 实机日志（`[guide-click] overlay 吃掉
        // · step=2-1 · canAdvance=false · holes=0@691,469 128x80` 后面没有 `intent`）就是这么确定的。
        // 命中的写 `hole` 一种形态：`holeThrough` 是让玩家点底下的入口、`holeLock` 是让玩家点
        // 卡牌 / 升级按钮 —— 两者铺一块 Button 上去都是「命中即止」，玩家的点击到不了控件。
        const count = this.currentMaskType === GuideMaskType.Hole && this.canAdvance ? holes.length : 0;
        if (count === 0 && this.holeCatchers.length === 0) return;
        for (let i = 0; i < count; i++) {
            const catcher = this.ensureHoleCatcher(i);
            const hole = holes[i];
            catcher.node.active = true;
            const width = Math.max(0, hole.halfWidth * 2);
            const height = Math.max(0, hole.halfHeight * 2);
            catcher.transform.setContentSize(width, height);
            const pos = catcher.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) catcher.node.setPosition(hole.x, hole.y, 0);
        }
        for (let i = count; i < this.holeCatchers.length; i++) {
            this.holeCatchers[i].node.active = false;
        }
    }

    /** 点击区节点（无 Sprite，只靠 UITransform 接命中）：排在遮罩之后、`FocusRing` 之前。 */
    private ensureHoleCatcher(index: number): { node: Node; transform: UITransform } {
        const existing = this.holeCatchers[index];
        if (existing) return existing;
        const node = new Node(`FocusHoleCatcher_${index}`);
        node.layer = this.node.layer;
        this.node.addChild(node);
        node.setSiblingIndex(Math.max(0, this.focusRing.getSiblingIndex()));
        const transform = node.addComponent(UITransform);
        const button = node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        node.on(Button.EventType.CLICK, this.onTap, this);
        const catcher = { node, transform };
        this.holeCatchers[index] = catcher;
        return catcher;
    }

    /**
     * 量附加孔（宿主本地坐标：中心 + 半宽半高，各边留 4px，和主孔的 `+8` 同口径）。
     *
     * 与 `unionWithExtras` 分开算：那边的语义是「并进一个孔」，这边是「各挖各的」。
     * 落在宿主外 / 没尺寸的附加节点直接跳过 —— 一个不合适的附加孔不该把主孔也拽掉。
     */
    private measureExtraHoles(nodes: readonly Node[]): IGuideFocusRect[] {
        const holes: IGuideFocusRect[] = [];
        for (const node of nodes) {
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            const transform = node.getComponent(UITransform);
            if (!transform) continue;
            // 控件可视中心可能不在锚点（列表视口就是 anchorY=1）。
            this.extraWorld.set((0.5 - transform.anchorX) * transform.width,
                (0.5 - transform.anchorY) * transform.height, 0);
            transform.convertToWorldSpaceAR(this.extraWorld, this.extraCornerWorld);
            this.hostTransform.convertToNodeSpaceAR(this.extraCornerWorld, this.extraCornerLocal);
            const halfWidth = transform.width / 2 + 4;
            const halfHeight = transform.height / 2 + 4;
            if (!(halfWidth > 4) || !(halfHeight > 4)) continue;
            if (!Number.isFinite(this.extraCornerLocal.x) || !Number.isFinite(this.extraCornerLocal.y)) continue;
            holes.push({ x: this.extraCornerLocal.x, y: this.extraCornerLocal.y, halfWidth, halfHeight });
        }
        return holes;
    }

    /**
     * 遮罩池不够就从 prefab 第一块克隆一块（Sprite + Button + UITransform 一起长出来）。
     *
     * 克隆出来的节点排在四块之后、**`Portrait` 之前** —— 压暗要盖在世界之上、光圈之下，
     * 也不能盖住立绘（见下面的红线）。
     * 点击口径与 prefab 那四块一致：**只挡不推进**（`swallowTap`）。
     */
    private ensureMaskPool(count: number): void {
        const seed = this.focusMasks[0];
        while (this.focusMasks.length < count && seed) {
            const node = instantiate(seed) as Node;
            node.name = `FocusMaskExtra_${this.focusMasks.length - 3}`;
            node.parent = seed.parent;
            // 🔴 追加块要插到 `Portrait` **之前**，不能按 `FocusRing` 的序号插（用户 2026-12-09：
            // 「引导遮罩把 npc 也遮黑了」）。prefab 那四块排在 `Portrait` 前面，克隆块原来却插在
            // `FocusRing` 前面 —— 也就是立绘之后；救援宝箱那句「点升级，奖励更值钱」是**多孔步**
            // （奖励栏 + 升级按钮 ⇒ 7 块），多出来的三块正好盖在 NPC 立绘上：世界该暗、NPC 不该暗。
            // 立绘宿主与遮罩同父时按它的序号插（插进去后立绘自动后移一位），不同父才退回光圈序号。
            if (node.parent) {
                node.setSiblingIndex(this.portraitNode?.parent === node.parent
                    ? this.portraitNode.getSiblingIndex()
                    : this.focusRing.getSiblingIndex());
            }
            node.on(Button.EventType.CLICK, this.swallowTap, this);
            this.focusMasks.push(node);
            const sprite = node.getComponent(Sprite);
            if (sprite) this.focusMaskSprites.push(sprite);
            this.maskButtons.push(node.getComponent(Button));
            // 三个数组按下标一一对应（`placeMask` 直接拿 index 取）：尺寸组件缺了就补一个，
            // 不能「有就 push 没有就跳过」——那样后面每次取到的都是上一块遮罩。
            this.maskTransforms.push(node.getComponent(UITransform) ?? node.addComponent(UITransform));
        }
    }

    /** 附加孔的描边：位置/尺寸对齐（比较后再写），描边只在尺寸变了才重画。 */
    private syncExtraHoleRings(holes: readonly IGuideFocusRect[]): void {
        if (holes.length === 0 && !this.extraRings.length) return;
        this.ensureRingPool(holes.length);
        for (let i = 0; i < this.extraRings.length; i++) {
            const ring = this.extraRings[i];
            const hole = holes[i];
            if (!hole) { ring.node.active = false; continue; }
            ring.node.active = true;
            const pos = ring.node.position;
            if (pos.x !== hole.x || pos.y !== hole.y) ring.node.setPosition(hole.x, hole.y, 0);
            const width = hole.halfWidth * 2, height = hole.halfHeight * 2;
            if (ring.width === width && ring.height === height) continue;
            ring.width = width;
            ring.height = height;
            ring.graphics.clear();
            ring.graphics.roundRect(-hole.halfWidth, -hole.halfHeight, width, height, EXTRA_HOLE_RADIUS);
            ring.graphics.stroke();
        }
    }

    /** 附加光圈池（克隆 `FocusRing` 的描边参数，排在主光圈之后、手指之前）。 */
    private ensureRingPool(count: number): void {
        while (this.extraRings.length < count) {
            const index = this.extraRings.length;
            const node = new Node(`FocusRingExtra_${index}`);
            node.layer = this.focusRing.layer;
            node.parent = this.focusRing.parent;
            if (node.parent) node.setSiblingIndex(this.focusRing.getSiblingIndex() + 1 + index);
            node.addComponent(UITransform);
            const graphics = node.addComponent(Graphics);
            // 描边粗细/颜色跟 prefab 的 `FocusRing` 走，改颜色不用改两处。
            graphics.lineWidth = this.focusGraphics.lineWidth;
            graphics.strokeColor = this.focusGraphics.strokeColor;
            node.active = false;
            this.extraRings.push({ node, graphics, opacity: node.addComponent(UIOpacity), width: 0, height: 0 });
        }
    }

    private placeMask(index: number, x: number, y: number, width: number, height: number): void {
        const node = this.focusMasks[index];
        const size = this.maskTransforms[index];
        if (!node || !size) return;
        const w = Math.max(0, width), h = Math.max(0, height);
        const pos = node.position;
        if (pos.x !== x || pos.y !== y) node.setPosition(x, y, 0);
        size.setContentSize(w, h);
    }

    /**
     * 每帧只做两件事：把几何「对齐」到当前焦点、把呼吸动画写下去。
     *
     * ⚠️ 分工必须清楚（2026-11-16 修「手指呼吸卡顿」时定的）：
     * · 位置/尺寸这类**几何**归 `placeFocusRing`，它内部逐项比较后才写节点；
     * · **呼吸**（气泡缩放、光圈脉动、手指浮动）只在这里写 —— 每帧必写是它的本分。
     * 早先两边都写同一批属性，等于每帧把四条遮罩的 `contentSize` 重设一遍
     * （每次都会让 Sprite 重建顶点缓冲），动画就一卡一卡。
     */
    protected update(): void {
        if (this.focusKey) {
            // 目标晚到（底栏那几帧还没亮 / 地块节点在重建）⇒ 按间隔再问一次业务侧；
            // 问到了 `resolveFocus` 内部已经对齐过，这里别重复跑一遍 `placeFocusRing`。
            if (this.hasLiveFocus() || !this.reacquireFocus()) this.placeFocusRing();
        }
        const motion = guideHintMotion(this.animationStartedAt, Date.now());
        const hint = this.tapHint.active ? this.tapHint : this.mapHint.active ? this.mapHint : null;
        if (hint) hint.setScale(motion.hintScale, motion.hintScale, 1);
        if (this.pinchHint && this.pinchHint.active) this.stepPinchHint();
        if (this.focusHand.active) {
            this.focusHand.setPosition(this.focusHandLocal.x,
                this.focusHandLocal.y + motion.handLift, 0);
            this.focusRing.setScale(this.focusScaleX * motion.hintScale, this.focusScaleY * motion.hintScale, 1);
            // 描边呼吸：透明度跟着同一个波走（缩放之外再给一层「一明一暗」）。
            const alpha = Math.round(RING_ALPHA_MAX * motion.ringAlpha);
            this.ringOpacity.opacity = alpha;
            // 附加孔的光圈跟着同一个波呼吸（缩放按各自的孔尺寸画好了，这里只乘脉动系数）。
            for (const ring of this.extraRings) {
                if (!ring.node.active) continue;
                ring.node.setScale(motion.hintScale, motion.hintScale, 1);
                ring.opacity.opacity = alpha;
            }
        }
    }

    /**
     * 这一刻要不要「整屏都算点对话条」。
     *
     * 只对**靠点一下推进**的步成立（`completeCond === 'click'`）：孔没就绪、又不是战斗焦点时
     * 必须铺满屏，漏一条缝玩家就点到主界面底栏去了。
     *
     * ⚠️ 判据只能读 `focusRing.active`（= 这一刻有没有孔），不能读 `focusKey`：焦点还没解析出来时
     * 孔并不存在，按 key 判会把整屏点击漏下去，而该步又要等玩家点地块，等于两头都卡死。
     *
     * 🔴 **不许再按「有没有台词」判**（2026-12-14 撤掉 `beats.length === 0`）：
     * `2-3 开宝箱奖励` 按 v02 台词表**没有台词**，它靠 `click` 往前推。空台词 ⇒ 不铺整屏，
     * 而这一步既没有孔、也没有对话条、四块焦点遮罩又只跟着 `visible` 亮 ⇒ 屏幕上没有任何
     * 能接点击的东西，只有一只「点哪都行」的手势；玩家点地块（比如去解锁 1-1）也不推进，
     * 引导永久停在它上面（现场：「点击 1-1 关卡的引导没有衔接上」，1-1 花银币解锁了、引导没动）。
     */
    private needsFullScreenBlock(): boolean {
        if (this.focusRing.active) return false;
        if (!this.canAdvance || this.dialogClosed) return false;
        return !this.focusKey.startsWith('Battle/') && !this.focusKey.startsWith('BattleResult/');
    }

    /**
     * 点击区布局。
     *
     * 有三种情形：
     * ① **靠点对话条推进、孔还没就绪** ⇒ 铺满整屏：需求是「对话框出现时屏蔽其他点击，
     *    点哪都等于点对话条」；这一条优先于「只盖对话条」，否则整屏会漏给底栏。
     * ② **有焦点孔，或有对话条但不该铺满屏**（等世界动作的步：宝箱 / 卡牌 / 地块）⇒
     *    只守对话条自己那一块。孔外交给四块遮罩（都绑了 CLICK → `onTap`，见 `onLoad`），
     *    孔内不放任何遮挡；对话条那一块必须能点，否则就是个**死区**（第 19 条）。
     * ③ 既没有孔、也没有对话条 ⇒ 按 ① 的尺寸铺满（此时 `blockerNode.active` 多半是 false，
     *    尺寸留着只是为了下一帧不必重算）。
     * ⚠️ 因此**不能按 `maskType === 'hole'` 判**：焦点未就绪时孔并不存在，那样整屏点击会漏下去。
     */
    private layoutBlocker(): void {
        const node = this.blockerNode;
        if (!this.needsFullScreenBlock() && (this.focusRing.active || this.dialogBox.active)) {
            // 位置/尺寸直接取 `DialogBox` 的实际值，不写死 —— 对话条改了尺寸这里自动跟上。
            this.dialogWidget.updateAlignment();
            const box = this.dialogTransform;
            node.setPosition(this.dialogBox.position);
            this.blockerTransform.setContentSize(box.width, box.height);
            return;
        }

        // full：铺满宿主。取自己（Widget 已撑满父级）的 contentSize，而不是写死 720×1280 ——
        // 长屏设备上写死会在上下留出点不到的死区（视觉上的 Dim 已由 Widget 覆盖全屏）。
        node.setPosition(0, 0, 0);
        this.blockerTransform.setContentSize(this.hostTransform.width, this.hostTransform.height);
    }

    private readonly onLayoutChanged = (): void => {
        this.placeFocusRing();
        this.layoutBlocker();
        // 黑底条要贴满屏幕宽：宿主尺寸变了就重算宽度并重画几何。
        this.fitPinchBackdrop();
    };

    private onDebugSkipTap(): void {
        const now = Date.now();
        if (now - this.debugSkipAt > 1200) this.debugSkipTaps = 0;
        this.debugSkipAt = now;
        this.debugSkipTaps += 1;
        if (this.debugSkipTaps < 5) return;
        this.debugSkipTaps = 0;
        console.log('[GuideDialog] 连点 5 次 → 强制跳过整条引导');
        EventMgr.instance.emit(GuideDebugEvent.ForceSkip);
    }

    /** 组合层按焦点标识交付真实节点；视图不查业务状态或猜节点路径。 */
    setFocusProvider(provider: (key: string) => IGuideFocusTarget | null): void {
        this.focusProvider = provider;
    }

    /**
     * 注入台词、立绘帧与选项按钮底图。重复调用只覆盖数据，不重复绑事件。
     *
     * `optionFrame` 可选：没打到这张图时按钮退化成纯文字（不挡住「必须选一个」这条流程）。
     */
    initialize(
        groups: ReadonlyMap<string, readonly GuideDialogLine[]>,
        frames: ReadonlyMap<string, SpriteFrame | Prefab>,
        optionFrame?: SpriteFrame | null,
    ): void {
        this.groups = groups;
        this.frames = frames;
        this.optionFrame = optionFrame ?? null;
        // 图可能比第一次 render 晚到（组合层两段并行加载），补刷一次现役按钮。
        for (const item of this.optionButtons) {
            const sprite = item.node.getComponent(Sprite);
            if (!sprite || !this.optionFrame) continue;
            sprite.spriteFrame = this.optionFrame;
            sprite.type = Sprite.Type.SLICED;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        }
    }

    /**
     * 按 Controller 的状态刷新。
     *
     * 点击推进由 completeCond 决定，通过带实例和步骤作用域的事件报告。
     */
    render(state: IGuideViewState): void {
        if (state.finished) {
            // 整段引导结束：进度缓存作废 —— 重来一遍要从第一句念起（`hide()` 会先写一条，
            // 所以清空必须排在它后面）。「点击即隐」的步号也作废，别留给下一轮引导。
            this.hintDismissedStepId = '';
            this.hide();
            this.playedProgress.clear();
            return;
        }
        // 换步时上一步的台词还没播完 ⇒ 先把话说完再换画面（见 `shouldHoldForDialog`）。
        if (this.shouldHoldForDialog(state)) {
            this.pendingState = state;
            return;
        }
        this.pendingState = null;

        // 显隐控制挂在自己身上（root 绑的就是本节点）：整层实例由组合层 addChild，
        // 没引导时置 active=false，不遮挡主界面。
        this.node.active = true;
        this.currentMaskType = state.maskType;
        // 强制引导（挖孔锁屏）：孔外照挡之外，**对话条自己也不吃点击**（见 `onTap`），
        // 并且 8s 空闲不自动收（见 `armIdleTimer`）—— 这句台词就是「去点它」的指令。
        this.forcedGuide = state.maskType === GuideMaskType.HoleLock;
        // 🔴 同一步重画（旁支插播结束、状态重推、弹窗晚到）**不许重置台词进度**：
        // 玩家可能已经读到第三句，重画一次跳回第一句就是「话被吞了」。
        // 这也让「旁支播完把主链步接着画出来」变得安全 —— 组合层不再需要按 stepId 抑制渲染
        // （那套抑制键曾把 `5-1` 卡牌升级永久吞掉，见 `GuideComposition` 的 `detachedEnded`）。
        const stepChanged = this.stepId !== state.stepId;
        // 换步 ⇒ 上一步「弱引导点击后收起光圈/手指」的状态作废，新的一步照常提示；
        // 但 `hide()` 让位后回来的**同一步**（弹窗开关 / 云层过渡重画）要保持收起 ——
        // 按记下的 `hintDismissedStepId` 认，不能一律清掉（否则点完后重画手指又回来）。
        if (stepChanged) {
            const keepDismissed = !!state.stepId && state.stepId === this.hintDismissedStepId;
            if (!keepDismissed) this.hintDismissedStepId = '';
            this.hintDismissed = keepDismissed;
        }
        if (stepChanged && this.stepId) {
            // 离开这一步时记下播到哪儿：旁支插播（`8-1`/`8-2`、`9-1`/`9-2`）结束后回来的
            // 那次重画 `stepChanged` 必为 true，靠这份记录接着播，而不是从头再念一遍。
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: this.dialogClosed });
            // 只留最近 8 步：旁支链最多两层（`8-1 → 8-2 → 主链`），再往前的回不去。
            if (this.playedProgress.size > 8) {
                const oldest = this.playedProgress.keys().next().value;
                if (oldest) this.playedProgress.delete(oldest);
            }
        }
        this.stepId = state.stepId;
        // 跨页（切 Tab 销毁旧页、重建组合层与视图）时本地记录是空的：
        // 断点由控制器随状态下发（存档里的 `dialogProgress`）。有它同样算「这一步被打断过」，
        // 只恢复指引、不把同一句再念一遍（用户 2026-12-15：`6-1` 的 `D12` 卡牌页播一次、领地页又播一次）。
        const resumed = stepChanged
            ? this.playedProgress.get(state.stepId) ?? state.dialogProgress
            : undefined;
        if (stepChanged) {
            this.beats = buildGuideDialogScript(this.groups.get(state.dialogId) ?? []);
            // 有记录 = 旁支播完回到同一步：接着原来那句，别跳回第一句（「话被吞了」的镜像）。
            this.index = resumed ? Math.min(resumed.index, Math.max(0, this.beats.length - 1)) : 0;
            // 换步就是「重新开口」：上一步没点完的选项必须跟着消失（否则会拿着旧组的按钮去点新组）；
            // 恢复进度时选项层由 `playLine` 按 `index` 重新铺，这里不预先清。
            // 🔴 命中记录 = 这一步被打断过（旁支插播 / 弹窗盖住焦点）：**只恢复指引，不再念台词**。
            // 玩家读没读完都不重铺 —— 否则 `D12` 的 1201 在 `D19` 之后又冒一次
            // （用户 2026-12-14：同一句引导出现两次）。
            // ⚠️ `dialogClosed` 只对**有台词的步**成立：空台词步（`2-3`）没有对话条可收，
            // 若照抄让位时记下的 `true`，`needsFullScreenBlock()` 会把整屏点击区关掉 ——
            // 这一步既没孔、没台词、四块遮罩又只跟着 `visible` 亮 ⇒ 整层变成一层看不见、
            // 也接不住点击的空壳（用户 2026-12-15：领取宝箱奖励后，重画的 `2-3` 就是这样，
            // 接着的「点击 1-1 关卡」引导不弹；旧存档里已落盘的 `dialogClosed:true` 也靠这里兜住）。
            this.dialogClosed = resumed ? this.beats.length > 0 : false;
            if (!resumed) this.hideChoices();
        }

        // 真机上唯一能证明"对话层真的出来了"的证据。组缺失是最常见的静默失败
        // （表现为黑屏没字），单独打一条 warn，别和正常路径混在一起。
        // `dialogId` 为空是表里的**纯引导步**（只出手指 + 气泡，例如「点击打开宝箱」），不是失败。
        if (this.beats.length === 0) {
            if (state.dialogId) {
                console.warn(`[GuideDialog] 步 ${state.stepId} 找不到台词组 ${state.dialogId}，对话条将不可见`);
            } else {
                console.log(`[GuideDialog] 步 ${state.stepId}(${state.flowName}) · 无台词 · 遮罩 ${state.maskType}`);
            }
        } else {
            console.log(`[GuideDialog] 步 ${state.stepId}(${state.flowName}) · 台词 ${state.dialogId} · ${this.beats.length} 拍 · 遮罩 ${state.maskType}`);
        }
        // 双指步（4-3）的保底倒计时先武装：`canAdvance` 要把「已到点」并进去，
        // 否则下面 `applyHints` → `placeFocusRing` 按 false 判，满屏点击区铺不出来。
        this.armPinchSkip(state.stepId, state.requireAction === 'pinch');
        // 判据是 completeCond === 'click'，不是 requireAction。
        // requireAction 只说玩家要做一个动作，拿它当「点对话条就推进」会误推带参步。
        // ⚠️ 必须在 `applyHints` **之前**赋值：`applyHints` 内部会 `resolveFocus` → `placeFocusRing`，
        // 而后者要按它决定「这一刻该不该铺满屏点击区」；无台词的步更是只走这一次（下面直接 return）。
        // 手势步的 `pinchSkipReady` 是例外：它到点后同样要「点哪都算推进」，所以并进同一个判据。
        this.canAdvance = state.completeCond === 'click' || this.pinchSkipReady;
        // 关卡地块的步（`5-1`）：这一格能不能点由业务侧决定（要「可花银币解锁」，不能顶锁标），
        // 光圈解析不出来就先别开口 —— 判据集中在 `waitsForLevelFocus`。
        this.narrationPending = this.waitsForLevelFocus(state);
        this.applyMaskStyle(state.maskType);
        this.applyHints(state);

        if (this.beats.length === 0) {
            // 没有台词（或表没打进包）：藏对话条，只留遮罩/立绘，等业务事件。
            this.dialogBox.active = false;
            this.nameText.string = '';
            this.contentText.string = '';
            // 纯引导步不该继承上一步的立绘 —— 那是「刚说完话的人」站在屏幕中间，谁都不是。
            this.hidePortrait();
            // 🔴 空台词 + `click`（`2-3 开宝箱奖励`）：这一屏没有任何文字可点，玩家不点就一直停在这。
            // 补一条和「读完最后一句」等价的 8s 兜底（`onIdleTimeout` 走 `onTap` ⇒ advance）。
            if (this.canAdvance) this.armIdleTimer();
            return;
        }
        if (this.narrationPending) {
            // 等光圈：台词留在 `queue` 里，等 `placeFocusRing` 探到焦点那一刻才 `playLine(0)`。
            // 这里**不能** arm 8s 计时 —— 还没开口就被「自动推进」耗掉，玩家永远看不到那句话。
            this.dialogBox.active = false;
            this.nameText.string = '';
            this.contentText.string = '';
            this.hidePortrait();
            this.layoutBlocker();
            return;
        }
        if (!stepChanged) {
            // 同一步重画：台词、选项、对话条开合全部保持原样，只把遮罩 / 光圈那一层刷一遍。
            this.dialogBox.active = !this.dialogClosed;
            this.placeFocusRing();
            return;
        }
        // 恢复进度时对话条必须还给「读过/已收起」的状态：玩家刚看完的话不该整条重铺，
        // 已经收起的那一步（等玩家点高亮目标）也不能因为重画又冒出来。
        this.dialogBox.active = !this.dialogClosed;
        if (!this.dialogClosed) this.playLine(this.index);
        this.placeFocusRing();
    }

    hide(): void {
        // 层被收起 = 这段提示在让位（旁支插播、弹窗盖住焦点、切 tab）。先把播到哪儿记下来：
        // 回来时 `stepId` 已被清空，不记就只能从头念（用户 2026-12-14：1201 播了两遍）。
        // 空台词步（`2-3`）没有台词断点可记：记成「已收起」既污染存档，又会让重画后的
        // 整屏点击区被 `needsFullScreenBlock()` 判掉（见 `render` 里 `dialogClosed` 那段）。
        if (this.stepId && this.beats.length > 0) {
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: true });
            // 同步给控制器落盘：切 Tab 后这是新页面唯一的断点来源。
            this.emitDialogProgress(true);
        }
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        // 整层收起时保底必须一起撤：留着到点的回调会在下次开层时误把新步设成「可点推进」。
        this.disarmPinchSkip();
        this.node.active = false;
        this.beats = [];
        this.index = 0;
        this.canAdvance = false;
        this.dialogClosed = false;
        this.pendingState = null;
        this.narrationPending = false;
        // 锁屏标记跟着整层收掉：下次开层由 `render` 按新步的 `maskType` 重写。
        this.forcedGuide = false;
        // 整层收起时本实例的清显状态复位；但「哪一步点过」的 `hintDismissedStepId` 留着 ——
        // 同一步因弹窗 / 旁支让位而收层，回来时还要保持收起（换步后由 `render` 作废）。
        this.hintDismissed = false;
        if (this.pinchHint) this.pinchHint.active = false;
        if (this.pinchBackdrop) this.pinchBackdrop.active = false;
        // 选项层同理：留着上一组没点完的按钮，会在下次开层时先闪一下别人的选项。
        if (this.optionLayer) this.optionLayer.active = false;
        // 🔴 立绘也得真收掉：这一层只是 `node.active = false`，骨骼实例（`npcNode`）是**建一次复用**的，
        // 只清标记不收节点，下次 `render` 重新开层时会先亮出一个「上一句的角色」
        // （用户 2026-11-18：对话条已经没了，角色还杵在右下角）。
        // `portraitSprite` 是 `onLoad` 里取的，本方法可能先于 `onLoad` 被调（引导已结束时首帧就 hide）。
        if (this.portraitSprite) this.hidePortrait();
        this.portraitShown = false;
        this.portraitSuppressed = false;
        this.stepId = '';
        this.focusKey = '';
        this.focusTarget = null;
        this.focusTransform = null;
    }

    /**
     * 这一步要不要「等手指落下去再开口」。
     *
     * 只认**关卡地块**（`Map/Level_*`）+ **不靠点对话条推进**的步（`5-1`）：
     * 那格子的「可花银币解锁（前置满足）」状态由业务侧决定，锁着的时候
     * `guideMapFocusCells` 返回空集、光圈解析不出来（用户 2026-11-18 第 24 条）。
     * 台词先说就等于对着挂锁的格子发号令，8s 后还会被自动推进吃掉。
     *
     * ⚠️ `completeCond === 'click'` 的步**不能等**：对话条是它唯一的推进手段，等了就死
     * （这也是 `!this.canAdvance` 这一条的原因）。
     */
    private waitsForLevelFocus(state: IGuideViewState): boolean {
        return !this.canAdvance && state.focusNode.startsWith('Map/Level');
    }

    /**
     * 换步要不要先等台词说完。
     *
     * 🔴 战斗里那张「抽到的卡」只活 **1.156s**（`ZC_CARD_REVEAL_SECONDS`）：卡牌一消失就上报
     * `cardRevealFinished`，`5-3` 立刻完成、切到 `5-4`，而 `5-4` 自己没有台词 ⇒ 视图当场把
     * D06 那 3 句（「看，这是刚抽到的卡牌…」）拆掉，玩家连第一句都没读完
     * （用户 2026-11-17 第 20 条：「战斗中的引导对话自动关闭太快」）。
     *
     * 判据收得很窄，三条同时成立才拦：
     * ① **这一步的焦点在战斗里**（`Battle/*`）—— 完成判定来自战斗内的动画，不是玩家点出来的；
     *    玩家自己点出来的换步（5-1 点关卡地块 → 5-2）立刻切，别让台阶变慢；
     * ② **新的一步自己没有台词** —— 那组比这组的剩余更该播；否则会把下一步的推进点击顶掉
     *    （6-2 点卡 → 6-3，玩家在挡住这段时间里点「升级」，`cardLevelUp` 会落在旧步上被丢掉）；
     * ③ 这一步确实还有没播完 / 没收起的台词。
     * 挡住的时间上限 = 剩余句数 × 8s（`IDLE_ADVANCE_SECONDS`），玩家随时可以点掉。
     */
    private shouldHoldForDialog(state: IGuideViewState): boolean {
        if (state.stepId === this.stepId) return false;
        if (state.dialogId) return false;
        if (!this.focusKey.startsWith('Battle/')) return false;
        return this.beats.length > 0 && !this.dialogClosed;
    }

    /** 被挡住的换步在台词收起后补上；只重放**最新**那份状态，避免把中间态画出来。 */
    private flushPendingState(): void {
        const pending = this.pendingState;
        if (!pending) return;
        this.pendingState = null;
        this.render(pending);
    }

    // 内部实现

    /**
     * 点击：先逐句推进；最后一拍再点，click 步报告推进意图，其余步收起对话条。
     *
     * 最后一句必须有个去处：`completeCond` 不是 `click` 的步（翻地块 / 抽卡 / 确认按钮）
     * 早先「点了没反应」，对话条就常驻在屏幕底部，玩家以为还要继续点，
     * 实际该做的是点光圈里那个目标 —— 现在点最后一句就收起对话条，进入强制引导。
     *
     * 选项屏（`beat.kind === 'choice'`）**不吃这里的点击**：那一步等的是玩家挑一句，
     * 点空白就往下走等于替玩家选了剧情，故直接返回（见 {@link chooseOption}）。
     */
    /**
     * 压暗区点一下：**什么都不做**，只把这次点击吞掉（不吞就会漏给下层的地块 / 按钮）。
     *
     * 用户 2026-12-08 第 3 条：黑的地方不该当「点对话条」。
     */
    private readonly swallowTap = (): void => {
        // 探针③：点在压暗的黑区 —— 只挡不推进。这条与 `holes` 一起看，就能判断
        // 「孔是不是挖歪了」：气泡指着地块、`ui` 却落在某块遮罩上，就是挖偏。
        if (this.clickProbeOn) {
            console.log(`[guide-click] mask 吃掉（黑区）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
    };

    private onTap(): void {
        if (this.choicesVisible) return;
        // 探针②：这一下被引导层吃了（Blocker 全屏，或孔上那块透明 catcher）。
        // `holes` 非空 ⇒ 命中的是孔上 catcher；为空 ⇒ 命中的是 Blocker。
        // 🔴 只许打日志、不许改推进逻辑：`onTap` 的开头两行被单测按源码断言钉住。
        if (this.clickProbeOn) {
            console.log(`[guide-click] overlay 吃掉${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'} · holes=${this.clickProbeHoles()}`);
        }
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        // 🔴 强制引导（`holeLock`，卡牌升级 `5-2` / `5-3`）：对话条**自己也不吃点击**。
        //
        // 用户 2026-12-09：「只能点击光圈内的卡牌去升级，不能点击其他界面，点击对话框也不会
        // 继续别的对话」。这一步的台词就一句「选中豌豆游侠射手卡 / 点升级」，点掉之后屏幕上
        // 只剩光圈和指头，玩家反而不知道该干什么 —— 所以整层只认孔里那个控件。
        if (this.forcedGuide) {
            if (this.clickProbeOn) {
                console.log(`[guide-click] 锁屏步吞掉对话框点击${this.clickProbeFields()}`
                    + ` · ui=${this.clickProbeUI || '-'}`);
            }
            return;
        }
        if (this.index + 1 < this.beats.length) {
            this.playLine(this.index + 1);
            return;
        }
        if (this.canAdvance) {
            this.canAdvance = false;
            EventMgr.instance.emit(GuideEvent.Advance, { stepId: this.stepId });
            return;
        }
        this.dismissDialog();
    }

    /**
     * 收起对话条，只留光圈 / 手指 / 气泡。
     *
     * 旧判据是「没有孔就不许收」（怕玩家既没字看、也没东西可点）。可**焦点解析不出来的步**
     * —— 6-2 卡牌页的 `CardList/Card_68001` 就是 —— 就此永远收不掉：玩家点不掉、8s 超时那条
     * 也点不掉，对话条一直钉在屏幕底部（用户 2026-11-17 第 19 条）。
     *
     * 现在没有孔时整屏本来就不拦（见 `placeFocusRing` 的 `blockerNode.active`），世界完全可交互
     * ⇒ 收起对话条只会让玩家更自由。真正「没东西可点」的只有「靠点对话条推进」的步，
     * 而那一类在 `onTap` 里走的是 `Advance`，根本不会进到这里。
     */
    private dismissDialog(): void {
        if (this.dialogClosed || this.canAdvance) return;
        // 探针④：这一下只是把对话条收了 —— **不推进任何步骤**。
        // 「第一下感觉没反应、第二下才生效」的现场就是这里：孔上的 catcher 先吃掉点击。
        if (this.clickProbeOn) {
            console.log(`[guide-click] overlay 收层（不推进）${this.clickProbeFields()}`
                + ` · ui=${this.clickProbeUI || '-'}`);
        }
        this.dialogClosed = true;
        this.dialogBox.active = false;
        // 收起也记断点：玩家不点对话条、直接切 Tab 时，新页面要看到「这句已读过、已收起」。
        if (this.stepId) {
            this.playedProgress.set(this.stepId, { index: this.index, dialogClosed: true });
            this.emitDialogProgress(true);
        }
        // 不等下一帧 `placeFocusRing`：这块点击区刚把台词收走，再多留一帧就会白吃一次点击
        // （玩家的感受就是「点了没反应」——同一类现场）。
        this.blockerNode.active = false;
        this.hidePortrait();
        this.layoutBlocker();
        // 换步被这组台词挡住的，这一刻补上（战斗里 `5-3 → 5-4` 就靠它：卡牌 1.156s 就没了，
        // 步骤早完成，画面等台词说完才切）。
        this.flushPendingState();
    }

    /**
     * 把当前步的台词断点发给控制器（由它写进步骤机存档）。
     *
     * 🔴 必须实时发（翻句 / 收起 / 收层那一刻），不能等 `stepChanged` 或销毁再记账：
     * 切 Tab 是**销毁旧页面再建新页面**，旧视图的实例字段来不及被新实例看到。
     */
    private emitDialogProgress(dialogClosed: boolean): void {
        if (!this.stepId) return;
        EventMgr.instance.emit(GuideEvent.DialogProgress, {
            stepId: this.stepId,
            index: this.index,
            dialogClosed,
        } satisfies IGuideDialogProgressPayload);
    }

    /**
     * 播第 `index` 拍：一句台词，或一屏玩家选项。
     *
     * 名字沿用 `playLine`：`placeFocusRing`、`onTap` 都按「拍序」调它，
     * 选项也算一拍（玩家点掉它才继续），只是表现从「换字」变成「出按钮」。
     */
    private playLine(index: number): void {
        this.index = index;
        // 翻句就记断点（本地 + 控制器存档）：中途切 Tab / 重登回到这一步，接着播这一句。
        if (this.stepId) {
            this.playedProgress.set(this.stepId, { index, dialogClosed: this.dialogClosed });
            this.emitDialogProgress(this.dialogClosed);
        }
        const beat = this.beats[index];
        if (!beat) return;
        if (beat.kind === 'choice') {
            // 选项屏不换对话条内容：玩家挑之前，系统那句还留在条上（截图口径：系统说完 → 出选项）。
            this.showChoices(beat.options);
            return;
        }
        this.hideChoices();
        this.showLine(beat.line);
    }

    /** 把一句话铺到对话条上（原「播一句」的全部动作）。 */
    private showLine(line: GuideDialogLine): void {
        this.nameText.string = line.speaker;
        this.contentText.string = formatGuideContent(line.content);
        this.applyPortrait(line.speaker);
        // 日志报实际显示状态：`hole` 步挡住孔时会被临时收起。
        const portraitVisible = this.portraitNode.active
            && (!!this.portraitSprite.spriteFrame || this.npcNode?.active === true);
        console.log(`[GuideDialog] 播 ${line.id} · ${line.speaker} · 立绘=${portraitVisible ? '显示' : '隐藏'} · ${line.content.length} 字`);
        this.focusOnLine(line);
        this.armIdleTimer();
    }

    /**
     * 逐句换焦点：这一句在台词表里填了 `focusNode` 就把光圈挪过去（空串 = 沿用步骤焦点）。
     *
     * 三处必须一起重置，否则孔会停在上一句的位置：
     * · `focusKey` —— `placeFocusRing` 每帧拿它判「要不要弹提示气泡」；
     * · `focusTarget` / `focusTransform` —— 旧目标还活着时不重新解析，会一直圈着上一块；
     * · `focusRetryAt` —— 目标可能晚几帧才出现（弹窗刚开、列表还在铺），节流要当场清零。
     * 「点击继续」气泡同时收掉：这一句的重点是那块区域，不是「点屏幕」。
     */
    private focusOnLine(line: GuideDialogLine): void {
        const key = line.focusNode;
        if (!key || key === this.focusKey) return;
        this.focusKey = key;
        this.focusTarget = null;
        this.focusTransform = null;
        this.focusExtra = NO_FOCUS_EXTRA;
        this.focusClips.length = 0;
        this.focusRetryAt = 0;
        this.tapHintWanted = false;
        this.tapHint.active = false;
        this.focusRing.active = false;
        this.focusHand.active = false;
        this.resolveFocus();
    }

    // 玩家选项（用户 2026-12-07：系统说完一句，玩家从几个选项里挑一句，系统再给反馈）

    /** 选项屏正等着玩家点（这时候点空白不推进，也不自动播下一句）。 */
    private get choicesVisible(): boolean {
        return !!this.optionLayer && this.optionLayer.active;
    }

    /**
     * 摆出一屏选项按钮。
     *
     * 三件事和普通台词不同：
     * ① **不 arm 8s 自动推进** —— 替玩家选一句等于改剧情，宁可等；
     * ② 「点击继续」小标先藏起来（它在说「点一下就走」，而这里该点的是按钮）；
     * ③ 按钮层要盖在 Blocker 之上，否则全屏点击区会把按钮的点击吃掉
     *    （`ensureOptionLayer` 建节点时排到最后一个子节点）。
     */
    private showChoices(options: readonly GuideDialogChoice[]): void {
        if (!options.length) return;
        const layer = this.ensureOptionLayer();
        this.syncOptionButtons(options);
        // 立足线按名字底板顶算（底板凸出框体上沿），右对齐到对话条右边框 —— 左半边整块留给立绘。
        const anchor = this.choiceAnchorY();
        const dialogWidth = this.dialogTransform.width;
        // 一叠按钮取**同一个宽度**（最长那句的宽）：各按自己的字数撑宽会左右都参差
        //（用户 2026-12-08 第 1 条「回答按钮没对齐」）。右对齐仍按对话条右边框。
        let width = 0;
        for (const choice of options) width = Math.max(width, guideOptionButtonWidth(choice.line.content));
        options.forEach((choice, at) => {
            const item = this.optionButtons[at];
            this.setNodeSize(item.node, width, GUIDE_OPTION_BUTTON_HEIGHT);
            // 文字区留出九宫格左右边框（各 28）的余量；`SHRINK` 靠这个尺寸收敛，写 0 会把字缩没。
            this.setNodeSize(item.label.node, width - 72, GUIDE_OPTION_BUTTON_HEIGHT - 12);
            item.node.setPosition(
                guideOptionButtonX(width, dialogWidth),
                guideOptionButtonY(at, options.length, anchor),
                0,
            );
            item.label.string = choice.line.content;
        });
        layer.active = true;
        this.tapHint.active = false;
        this.idleArmed = false;
        this.unschedule(this.onIdleTimeout);
        console.log(`[GuideDialog] 选项 ×${options.length}（${options.map(choice => choice.key).join('/')}）`);
    }

    /** 收起选项层并恢复「点击继续」小标（选完、换步、播下一句都走这里）。 */
    private hideChoices(): void {
        if (this.optionLayer) this.optionLayer.active = false;
        if (this.tapHint) this.tapHint.active = this.tapHintWanted;
    }

    /**
     * 玩家点了某个选项：藏按钮 → 播它指向的系统反馈。
     *
     * 反馈播完后**再点一下**才继续（`index` 仍停在选项这一拍，`onTap` 走 `index + 1`），
     * 和「系统说完一句点一下」是同一个手感。没填 `replyId` 的选项直接跳到下一拍。
     */
    private chooseOption(choice: GuideDialogChoice): void {
        this.hideChoices();
        if (choice.reply) {
            this.showLine(choice.reply);
            return;
        }
        if (this.index + 1 < this.beats.length) {
            this.playLine(this.index + 1);
            return;
        }
        if (this.canAdvance) {
            this.canAdvance = false;
            EventMgr.instance.emit(GuideEvent.Advance, { stepId: this.stepId });
            return;
        }
        this.dismissDialog();
    }

    /** 按钮点击：从 `event.target` 反查是哪一颗（不用闭包，也不给每颗按钮各写一个 handler）。 */
    private onOptionTap(event: Event): void {
        const target = event.target as unknown as Node;
        const hit = this.optionButtons.find(item => item.node === target);
        if (hit) this.chooseOption(hit.choice);
    }

    /** 选项层（幂等）：代码建、排在最后一个子节点，保证压在 Blocker / 遮罩之上。 */
    private ensureOptionLayer(): Node {
        if (this.optionLayer) {
            if (this.node.children.indexOf(this.optionLayer) !== this.node.children.length - 1) {
                this.optionLayer.setSiblingIndex(this.node.children.length - 1);
            }
            return this.optionLayer;
        }
        const layer = new Node('OptionLayer');
        layer.layer = Layers.Enum.UI_2D as unknown as number;
        layer.addComponent(UITransform);
        layer.active = false;
        this.node.addChild(layer);
        this.optionLayer = layer;
        return layer;
    }

    /** 按钮数量变了才重建，否则只改文案（选项长什么样由数据决定，节点可复用）。 */
    private syncOptionButtons(options: readonly GuideDialogChoice[]): void {
        const layer = this.optionLayer!;
        if (this.optionButtons.length === options.length) {
            this.optionButtons.forEach((item, at) => { item.choice = options[at]; });
            return;
        }
        for (const item of this.optionButtons) item.node.destroy();
        this.optionButtons = options.map((choice, at) => this.createOptionButton(layer, choice, at));
    }

    /**
     * 建一颗选项按钮：九宫格底图 + 黑字。
     *
     * 底图是登录页那颗亮黄主按钮（`GUIDE_OPTION_BUTTON_FRAME`），`Sprite.Type.SLICED` +
     * `SizeMode.CUSTOM` 才按宽度拉伸而边角不变形；缺图（没打进包）时只留文字，不挡流程。
     */
    private createOptionButton(layer: Node, choice: GuideDialogChoice, at: number): { node: Node; label: Label; choice: GuideDialogChoice } {
        const node = new Node(`Option_${choice.key || at}`);
        node.layer = layer.layer;
        layer.addChild(node);
        node.addComponent(UITransform).setContentSize(guideOptionButtonWidth(choice.line.content), GUIDE_OPTION_BUTTON_HEIGHT);
        if (this.optionFrame) {
            const sprite = node.addComponent(Sprite);
            sprite.spriteFrame = this.optionFrame;
            // 九宫格：只重复中段，圆角与黑边保持原样。
            sprite.type = Sprite.Type.SLICED;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        }
        const labelNode = new Node('Label');
        labelNode.layer = layer.layer;
        node.addChild(labelNode);
        labelNode.addComponent(UITransform);
        const label = labelNode.addComponent(Label);
        label.string = choice.line.content;
        label.fontSize = 24;
        label.lineHeight = 30;
        // 深棕近黑：亮黄底上比纯黑柔和，和游戏里其它按钮文字同一档。
        label.color = new Color(56, 32, 8, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        const button = node.addComponent(Button);
        button.transition = Button.Transition.SCALE;
        button.zoomScale = 0.96;
        node.on(Button.EventType.CLICK, this.onOptionTap, this);
        return { node, label, choice };
    }

    /**
     * 武装 / 撤销双指步（`4-3`）的保底出口。
     *
     * `wanted=false` ⇒ 立刻撤干净（换到别的步时，上一步的定时器不能再把新步设成可点推进）。
     * `wanted=true` ⇒ 同一步**不重置**倒计时：`render` 会被同一步重复调到（弹窗晚到、
     * 状态重推），每次都重起定时器就等于永远到不了点。
     */
    private armPinchSkip(stepId: string, wanted: boolean): void {
        if (!wanted) {
            if (this.pinchSkipStep) this.disarmPinchSkip();
            return;
        }
        if (this.pinchSkipStep === stepId) return;
        this.pinchSkipStep = stepId;
        this.pinchSkipReady = false;
        this.unschedule(this.onPinchSkipArmed);
        this.scheduleOnce(this.onPinchSkipArmed, PINCH_SKIP_ARM_SECONDS);
        console.log(`[GuideDialog] 双指步 ${stepId} 保底武装 · ${PINCH_SKIP_ARM_SECONDS}s 后点击可继续`);
    }

    /**
     * 保底到点：把「点击 = 推进」打开，并补铺一次点击区。
     *
     * 这一步原本 `canAdvance=false`（等 `battleZoomed`），`needsFullScreenBlock` 判 false ⇒
     * 对话条已收起时屏幕上没有任何东西能触发 `onTap`。到点后必须补一次 `layoutBlocker`，
     * 否则「可以点了」只是状态上的，手上还是点不动。
     */
    private readonly onPinchSkipArmed = (): void => {
        if (!this.pinchSkipStep) return;
        this.pinchSkipReady = true;
        // `canAdvance` 到下一次 `render` 之前不会再被重算，这里直接写，让 `onTap` 立刻生效。
        this.canAdvance = true;
        this.layoutBlocker();
        console.log(`[GuideDialog] 双指步 ${this.pinchSkipStep} 保底到点 · 点击屏幕即可继续`);
    };

    private disarmPinchSkip(): void {
        this.pinchSkipStep = '';
        this.pinchSkipReady = false;
        this.unschedule(this.onPinchSkipArmed);
    }

    /**
     * 起 / 重置「无人点击自动推进」计时。
     *
     * 用 `scheduleOnce` 而不是自己记时间戳：组件失活（`node.active=false`）时 Cocos 会自动
     * 暂停调度，正好对上"走完引导 / 被隐藏时不推进"的语义，不用再判一次。
     */
    private armIdleTimer(): void {
        this.unschedule(this.onIdleTimeout);
        this.idleArmed = false;
        // 强制引导（`holeLock`）**不自动收**：那句台词就是「去点它」的指令，
        // 8s 后自己消失＝玩家盯着空光圈不知道要干什么。收层只可能由换步发生。
        if (this.forcedGuide) return;
        this.idleArmed = true;
        this.scheduleOnce(this.onIdleTimeout, IDLE_ADVANCE_SECONDS);
    }

    /** 超时：等价于点一下（逐句推进 / 最后一句走 advance）。 */
    private readonly onIdleTimeout = (): void => {
        if (!this.idleArmed) return;
        this.idleArmed = false;
        console.log(`[GuideDialog] ${IDLE_ADVANCE_SECONDS}s 无人操作，自动推进 · 拍 ${this.index + 1}/${this.beats.length}`);
        this.onTap();
    };

    /**
     * 立绘贴住对话框左（默认）或右边框，脚点下沉到对话条后面；尺寸取绿框内含（见 {@link fitGuidePortrait}）。
     *
     * 两者都用 `DialogBox` 的**实际**尺寸算，不写死 660/184 —— 对话条改了大小，立绘跟着走。
     * 每帧被 `placeFocusRing` 顺带调用，值没变就别写。
     *
     * 左右由 {@link portraitSide} 决定：默认站左侧（名字牌固定在框体左上角，见 §180），孔压在左侧时改站右侧
     * （见 `syncPortraitSuppression`）。
     */
    private placePortrait(): void {
        const x = this.portraitSide * this.portraitDropX();
        const foot = this.portraitFoot();
        const pos = this.portraitNode.position;
        if (pos.x !== x || pos.y !== foot) this.portraitNode.setPosition(x, foot, 0);
    }

    /** 对话条框体上沿（宿主本地 y）；名字底板比它更高，按钮立足线另见 {@link choiceAnchorY}。 */
    private dialogTopY(): number {
        return -this.hostTransform.height / 2 + this.dialogWidget.bottom + this.dialogTransform.height;
    }

    /**
     * 选项按钮的立足线：对话条上沿与名字底板顶取**高者**。
     *
     * 名字底板在 prefab 里挂在对话条中心上方（当前 y=75、高 54、锚点 0.5 ⇒
     * 比框体上沿高出 10px），按钮若从框体上沿往上排，最下面那颗正好压住说话人名字
     * （用户截图：第二颗按钮盖住「卡牌系统」）。
     */
    private choiceAnchorY(): number {
        const dialogTop = this.dialogTopY();
        const plate = this.namePlateTransform;
        if (!plate) return dialogTop;
        const overhang = plate.node.position.y + plate.height * (1 - plate.anchorY)
            - this.dialogTransform.height / 2;
        return dialogTop + Math.max(0, overhang);
    }

    /**
     * 立绘脚点（锚点 0.5/0）的 y：对话条上沿再往下沉 `PORTRAIT_SINK_RATIO`。
     *
     * 2026-12-09：12-07 那次「整体上抬 50px」撤掉了 —— 角色下移 50px，只露半身
     * （旧公式 `… + PORTRAIT_RISE_PX`，常量已删；要再调就动这里）。
     */
    private portraitFoot(): number {
        return this.dialogTopY() - this.portraitDisplayHeight * PORTRAIT_SINK_RATIO;
    }

    /** 立绘贴边时相对屏幕中线的横向距离（`portraitSide` 乘它得到实际 x）。 */
    private portraitDropX(): number {
        return this.dialogTransform.width / 2 - this.portraitDisplayWidth / 2 - PORTRAIT_SIDE_INSET;
    }

    /**
     * 切换立绘。静图换 SpriteFrame，按立绘盒（宿主宽 × 149/720、高 `portraitHeight`）contain 设尺寸；
     * 骨骼实例化一次后只切 active；未登记或加载失败时两个都藏起来。
     */
    private applyPortrait(speaker: string): void {
        const portrait = getGuidePortraitAsset(speaker);
        const sprite = this.portraitSprite;

        // 🔴 立绘藏不藏**不按 `maskType` 一刀切**（用户 2026-11-18 第 25 条）。
        //
        // 旧口径是「`hole` 步一律藏」，理由是「孔开在屏幕中部的地块 / 卡牌上，立绘正好罩住它」。
        // 但 6-3（升级按钮）的孔在**右下**、立绘在对话框上方靠右，两者根本不重叠 —— 那条口径
        // 白丢了「升级卡牌」这一整段的 NPC 形象（用户截图：立绘位置空着，只有气泡和手指）。
        // 真判据是**几何相交**：`placeFocusRing` 每帧按孔与立绘矩形判一次（见 `syncPortraitSuppression`），
        // 挡住才让开。`full` / `none` 步不参与（前者暗层本来就把世界压住了，后者连暗层都没有），
        // 站着不动；`hole` 与 `holeThrough` 都参与 —— 两者的孔完全一样。
        const loaded = portrait ? this.frames.get(portrait.asset) ?? null : null;

        if (!portrait || !loaded) {
            this.hidePortrait();
            return;
        }

        // `kind` 是字面量联合（'sprite' | 'prefab'），直接比字符串：曾在这里引用过一个
        // 并不存在的 `GuidePortraitAssetKind` 枚举，运行时拿到 undefined、读 `.Sprite` 直接炸。
        if (portrait.kind === 'sprite') {
            if (this.npcNode) this.npcNode.active = false;
            const frame = loaded as SpriteFrame;
            sprite.node.active = true;
            sprite.enabled = true;
            sprite.spriteFrame = frame;
            // 尺寸由代码统一控制，必须用 CUSTOM；TRIMMED 会在换图时把节点拉回原图尺寸。
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            const raw = frame.originalSize;
            const size = fitGuidePortrait(raw.width, raw.height, this.portraitBoxWidth(), this.portraitHeight);
            const width = Math.round(size.width);
            const height = Math.round(size.height);
            this.setNodeSize(sprite.node, width, height);
            this.portraitDisplayWidth = width;
            this.portraitDisplayHeight = height;
            this.portraitShown = true;
            // 上一句可能正被「挡孔」压着 / 让到别处，换图后先站回默认侧（左），这一帧末尾的
            // `placeFocusRing` 会重判（重判之后才轮到「换边 / 收起」）。
            this.portraitSuppressed = false;
            this.portraitSide = PORTRAIT_DEFAULT_SIDE;
            this.placePortrait();
            return;
        }

        sprite.spriteFrame = null;
        // 骨骼挂在同一宿主下，只关静图组件，不能关掉父节点。
        sprite.enabled = false;
        sprite.node.active = true;
        const npc = this.ensureNpc(loaded as Prefab);
        npc.active = true;
        this.portraitShown = true;
        this.portraitSuppressed = false;
        this.portraitSide = PORTRAIT_DEFAULT_SIDE;
        // 骨骼节点只建一次，但宿主宽度可能变化，显示尺寸每次都要重算。
        this.fitNpc();
        this.placePortrait();
    }

    private hidePortrait(): void {
        this.portraitSprite.spriteFrame = null;
        this.portraitSprite.node.active = false;
        if (this.npcNode) this.npcNode.active = false;
        this.portraitDisplayWidth = 0;
        this.portraitDisplayHeight = 0;
        // 这一句本来就没有立绘 ⇒ 遮挡判定直接跳过（`syncPortraitSuppression` 看 `portraitShown`）。
        this.portraitShown = false;
        this.portraitSuppressed = false;
        this.portraitSide = PORTRAIT_DEFAULT_SIDE;
    }

    /**
     * 立绘避让焦点孔（每帧由 `placeFocusRing` 末尾调）。
     *
     * 三级让位，**能不收就不收**（用户 2026-11-18 第 25 条：升级卡牌这段 NPC 形象整个丢了）：
     * ① 默认侧（左，2026-12-07 起）站得下就站那儿；
     * ② 默认侧压到孔 ⇒ 换到另一侧（5-2/5-3 的「升级」按钮在右下，换到右边即可）；
     * ③ 两侧都压 ⇒ 才收起来（此时立绘确实没有落脚处）。
     *
     * 什么时候不参与判定：
     * · 孔没解析出来（`focusVisible === false`）—— 屏幕上没有孔可挡；
     * · `full` / `none` 步 —— 前者暗层已经把世界压住、后者连暗层都没有，立绘站着是设计要的。
     *   `holeThrough` **参与**判定：它是挖孔形态，孔的位置与 `hole` 一模一样，挡住了照样要让开。
     *
     * ⚠️ 必须每帧算：孔跟着地图滚动 / 卡牌列表翻动变，`render` 时算一次不够。
     */
    private syncPortraitSuppression(focusVisible: boolean, halfWidth: number, halfHeight: number): void {
        if (!this.portraitShown) return;
        if (!focusVisible || !this.usesFocusHole()) {
            this.applyPortraitPlacement(PORTRAIT_DEFAULT_SIDE, false);
            return;
        }
        const otherSide: 1 | -1 = PORTRAIT_DEFAULT_SIDE === 1 ? -1 : 1;
        if (!this.portraitHitsFocus(halfWidth, halfHeight, PORTRAIT_DEFAULT_SIDE)) {
            this.applyPortraitPlacement(PORTRAIT_DEFAULT_SIDE, false);
        } else if (!this.portraitHitsFocus(halfWidth, halfHeight, otherSide)) {
            this.applyPortraitPlacement(otherSide, false);
        } else this.applyPortraitPlacement(this.portraitSide, true);
    }

    /** 落地一次摆放决定：左右位 / 收不收，值没变就什么都不写（这个函数逐帧被调）。 */
    private applyPortraitPlacement(side: 1 | -1, suppress: boolean): void {
        if (side === this.portraitSide && suppress === this.portraitSuppressed) return;
        this.portraitSide = side;
        this.portraitSuppressed = suppress;
        // 骨骼挂在 `portraitNode` 下面 ⇒ 关宿主静图与骨骼一起走，不用分别处理。
        this.portraitNode.active = !suppress;
        this.placePortrait();
    }

    /**
     * 立绘盒站在某一侧时，是否与焦点孔相交。
     *
     * 立绘宿主锚点 0.5/0、脚点在原点 ⇒ 矩形 = `[x − w/2, x + w/2] × [y, y + h]`；
     * 孔是 `focusLocal` 为中心的 `2×halfWidth` / `2×halfHeight`。留 {@link PORTRAIT_FOCUS_GAP} 的余量。
     */
    private portraitHitsFocus(halfWidth: number, halfHeight: number, side: 1 | -1): boolean {
        const width = this.portraitDisplayWidth;
        const height = this.portraitDisplayHeight;
        if (!(width > 0) || !(height > 0)) return false;
        const gap = PORTRAIT_FOCUS_GAP;
        const x = side * this.portraitDropX();
        const y = this.portraitFoot();
        const overlapX = Math.abs(x - this.focusLocal.x) < halfWidth + width / 2 + gap;
        const overlapY = y < this.focusLocal.y + halfHeight + gap
            && y + height > this.focusLocal.y - halfHeight - gap;
        return overlapX && overlapY;
    }

    /** 建骨骼立绘，只建一次（尺寸不在这里定，见 {@link fitNpc}）。 */
    private ensureNpc(prefab: Prefab): Node {
        if (this.npcNode) return this.npcNode;
        const host = this.portraitNode;

        const node = instantiate(prefab);
        // 骨骼 prefab 的 layer 可能是 DEFAULT，UI 相机不认；跟着宿主走最稳。
        node.layer = host.layer;
        host.addChild(node);
        node.setPosition(0, 0, 0);
        this.npcNode = node;
        return node;
    }

    /**
     * 把骨骼按绑定框等比缩进立绘盒，并让脚点贴住立绘原点（锚点 0.5/0）。
     *
     * 和静图同一套口径：{@link fitGuidePortrait} 在「宿主宽 × {@link PORTRAIT_BOX_WIDTH_RATIO}」
     * 与 `portraitHeight` 组成的盒子内做 contain —— 骨骼绑定框（`skel/豌豆射手` 是 654×916）
     * 比立绘"胖"，只按高度缩会横向撑出绿框。
     *
     * 每次切回骨骼都按当前宿主宽度重算，不能沿用首次实例化时的尺寸。
     */
    private fitNpc(): void {
        const node = this.npcNode;
        if (!node) return;
        const spineNode = node.getChildByName(GUIDE_PORTRAIT_SPINE_NODE_NAME);
        if (!spineNode) {
            throw new Error(`GuideDialogView 骨骼立绘缺少固定子节点 ${GUIDE_PORTRAIT_SPINE_NODE_NAME}`);
        }
        const transform = spineNode.getComponent(UITransform);
        if (!transform) {
            throw new Error(`GuideDialogView 骨骼立绘的 ${GUIDE_PORTRAIT_SPINE_NODE_NAME} 节点缺少 UITransform`);
        }
        const rawWidth = transform.width;
        const rawHeight = transform.height;
        if (!(rawWidth > 0) || !(rawHeight > 0)) {
            throw new Error(`GuideDialogView 骨骼立绘尺寸无效：${rawWidth}×${rawHeight}`);
        }
        const size = fitGuidePortrait(rawWidth, rawHeight, this.portraitBoxWidth(), this.portraitHeight);
        const scale = size.height / rawHeight;
        node.setScale(scale, scale, 1);
        node.setPosition(0, transform.anchorY * size.height, 0);
        this.portraitDisplayWidth = size.width;
        this.portraitDisplayHeight = size.height;
    }

    /** 立绘盒宽度：绿框口径按宿主宽等比（149/720）。 */
    private portraitBoxWidth(): number {
        return this.hostTransform.width * PORTRAIT_BOX_WIDTH_RATIO;
    }
}
