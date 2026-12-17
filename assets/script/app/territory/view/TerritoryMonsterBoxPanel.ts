/** 巡逻宝箱详情与升级弹窗。展示数据由协调器提供，升级动作通过领地意图派发。 */
import {
    _decorator,
    Button,
    Color,
    instantiate,
    Label,
    Material,
    Node,
    Prefab,
    sp,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Vec3,
    view,
} from 'cc';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { EventMgr } from '../../../framework/event/EventMgr';
import { AudioMgr } from '../../../framework/audio/AudioMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { uiIdleShakeFactor } from '../../../framework/ui/IdleShake';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import { GAME_AUDIO } from '../../ResConst';
import { RewardItemView, type IRewardItemData } from '../../common/RewardItemView';
import { PanelHeader } from '../../common/PanelHeader';
import { TerritoryUiEvent, TerritoryIntent } from '../application/TerritoryEvents';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import { requestGuideEventStep } from '../../guide/application/GuideEvents';
import { TERRITORY_CHEST_RESCUE_FOCUS } from '../model/TerritoryChestRescueConfig';
import {
    territoryRescueBubbleLiftOf,
} from '../model/TerritoryChestRescueBubble';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
import {
    TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
    territoryBubbleShowsRescue,
    type ITerritoryBubbleAlternation,
} from '../model/TerritoryConditionBubble';
import {
    TERRITORY_DECORATION_BUBBLE_FRAME_PATH,
} from '../model/TerritoryLevelBubble';
import { TERRITORY_MONSTER_BOX_HERO_FRAME_TOP } from '../model/TerritoryMonsterBoxSpec';
import {
    TERRITORY_MONSTER_BOX_AURA,
    territoryMonsterBoxAuraKey,
    type TerritoryMonsterBoxAuraKey,
} from '../model/TerritoryMonsterBoxAura';
import type { ITerritoryMonsterBoxAttempt } from '../model/TerritoryMonsterBoxDetail';
import {
    monsterBoxRatePunchAt,
    monsterBoxRateRollAt,
    monsterBoxRewardPunchAt,
    monsterBoxShineAlphaAt,
    monsterBoxShineBandOf,
    monsterBoxShineProgressAt,
    monsterBoxShineXAt,
    TERRITORY_MONSTER_BOX_FX,
    TERRITORY_MONSTER_BOX_GAIN_RGB,
} from './TerritoryMonsterBoxFx';
import {
    monsterBoxRollPose,
    monsterBoxSuccessBounceScaleAt,
    TERRITORY_MONSTER_BOX_ROLL,
    type ITerritoryMonsterBoxRollPose,
} from './TerritoryMonsterBoxRoll';
import { TERRITORY_THEME_TOKENS } from './TerritoryTheme';
import { TerritoryMonsterBoxGuardSlot, type ITerritoryMonsterBoxGuard } from './TerritoryMonsterBoxGuardSlot';
import { TerritoryMonsterInfoView } from './TerritoryMonsterInfoView';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';

export type { ITerritoryMonsterBoxGuard };

const { ccclass, property } = _decorator;

export interface ITerritoryMonsterBoxContent {
    /** 与服务端宝箱记录相同，升级请求原样传回。 */
    readonly cellId: number;
    readonly title: string;
    /** 当前等级（协议 `monsterBoxInfos[].lv`）。 */
    readonly lv: number;
    /** 等级上限；`<= 0` ⇒ 不知道上限，等级星只画到 `lv`。 */
    readonly maxLv: number;
    /** 宝箱模型图（按 `lv` 取 `territory_monsterBox_L{N}`，由页面加载后透传）。 */
    readonly chestIcon: SpriteFrame | null;
    readonly guards: readonly ITerritoryMonsterBoxGuard[];
    readonly rewards: readonly IRewardItemData[];
    /** 升级消耗，币种由协调器提供。非正值隐藏升级入口。 */
    readonly upgradeCost: number;
    /** 消耗图标；`null` ⇒ 只显示数字。 */
    readonly costIcon: SpriteFrame | null;
    /** `true` = 失败次数已达上限、本次升级消耗金币（保底态）：升级按钮底图换绿色。 */
    readonly goldUpgrade?: boolean;
    /** 成功率（百分比，`90` ⇒ 90%）；`<= 0` ⇒ 不显示。 */
    readonly successRate: number;
    /** 已失败次数；`< 0` 表示服务端未提供。 */
    readonly failCount: number;
    /** 失败次数上限；`<= 0` ⇒ 不知道上限，不判「达上限」。 */
    readonly failLimit: number;
    readonly battleCaption: string;
    readonly battleEnabled: boolean;
    readonly upgradeCaption: string;
    /** 空串时隐藏底部说明。 */
    readonly footerText: string;
    /** 服务端升级中时禁用挑战和升级。 */
    readonly upgrading?: boolean;
    /** 服务端进度，范围 0～1。 */
    readonly upgradeProgress?: number;
    /** 最近一次升级结果，供本地摇奖收尾使用。 */
    readonly upgradeAttempt?: ITerritoryMonsterBoxAttempt | null;
    /** 只采样宝箱图的 alpha 以生成白色剪影。缺省时省略叠层。 */
    readonly whiteMaskMaterial?: Material | null;
    /** 救援格的强制引导台词组（`guideDialog.group`，如 `D19`）；空串 = 普通宝箱、不拉引导。 */
    readonly rescueDialogId?: string;
    /** 主角奖励格下标（`unlockFeature === 'hero'`）；`-1` / 缺省 = 本格没有主角奖励。 */
    readonly heroRewardIndex?: number;
    /** 救援格「救救我！」气泡文案（`monsterBoxRescue.bubbleText`）；空串 / 缺省 = 不播。 */
    readonly rescueBubbleText?: string;
    /** 气泡露出 / 间隔节奏（同地图交替口径）；缺省 = `3s / 12s`。 */
    readonly rescueBubbleAlternation?: ITerritoryBubbleAlternation;
}

/** SCALE 过渡没有禁用贴图，按钮置灰由视图负责。 */
const BTN_DIM = TERRITORY_THEME_TOKENS.buttonDim;

/**
 * 按钮本体与子节点的常态 / 遮暗两套颜色。
 *
 * 按钮不可用时不只是背景压灰（`BTN_DIM`），文案、消耗图标、成功率块也必须一起变暗，
 * 否则会出现「按钮底暗了、字还亮着」的割裂感。遮暗色 = 常态色 × `BTN_DIM / 255`
 * （白色即 `BTN_DIM` 本身，彩色元素整体压暗但保留色相）。
 */
interface IButtonVisual {
    readonly component: Sprite | Label;
    readonly normal: Color;
    readonly dim: Color;
}
const FAIL_LIMIT_LABEL = '失败上限';
/** 复用卡牌升级的光带贴图，由 bundleForPath 路由到 main-pages。 */
const SHINE_FRAME_PATH = 'image/showReward/shine/spriteFrame';
/**
 * 保底态（失败达上限、改花金币）时升级按钮换绿色底图。
 * 与宝箱详情主按钮「加速」态同一张 `btn_speed_up`（与黄色 `btn_open` 同形状同尺寸 321×108），首包 resources。
 */
const GOLD_UPGRADE_FRAME_PATH = 'image/main/chest/detail/btn_speed_up/spriteFrame';

/** 救援格「救救我！」气泡：复用地图对白气泡预制体与底图（同一套长相与宽度算法）。 */
const RESCUE_BUBBLE_PREFAB_PATH = 'ui/territory/TerritoryMonsterBubble';
const RESCUE_BUBBLE_FRAME_PATH = TERRITORY_DECORATION_BUBBLE_FRAME_PATH;
/** 气泡中心相对主角品质框上沿的抬升（同地图口径：空隙 2 + 气泡半高）。 */
const RESCUE_BUBBLE_LIFT = territoryRescueBubbleLiftOf(TERRITORY_MONSTER_BOX_HERO_FRAME_TOP);
/** 世界坐标临时量（避免每帧 new Vec3）。 */
const _tmpRescueBubbleWorld = new Vec3();

/** 升级成功特效预制，随弹窗资源作用域加载。 */
const UPGRADE_FX_PREFAB_PATH = 'ui/territory/TerritoryMonsterBoxUpgradeFx';

const UPGRADE_FX_ANIMATION = 'shengji';

/**
 * 守护怪属性浮层的**点击拦截面**（运行时创建在 `Panel` 下、最低层，无渲染组件 ⇒ 透明）。
 *
 * 浮层本体只有 664×256，点它外面会落到弹窗基类的「点空白关闭」⇒ 整个巡逻宝箱弹窗一起没了
 * （用户 12-10 第 178 批）。铺这张全屏面之后：点浮层外任何空处都先落到它 ⇒ 只收浮层。
 * 因为它垫在 `Panel` 的最底层，按钮 / 列表 / 浮层都比它高，功能点击不会被抢。
 */
const INFO_CATCHER_NAME = '__MonsterInfoCatch';
/** 拦截面比层尺寸外扩（同 `PopupBase` 的空白接收层），规避适配/取整造成的边缘漏点。 */
const INFO_CATCHER_SCALE = 1.25;
/** 层原点（世界）→ 拦截面局部坐标的临时向量。 */
const _tmpLayerOrigin = new Vec3();

/** 奖励卡「绿色增量」的字色。取色理由见 `TERRITORY_MONSTER_BOX_GAIN_RGB`（深绿 → 亮绿）。 */
let rewardGainColorCache: Color | null = null;
function rewardGainColor(): Color {
    const rgb = TERRITORY_MONSTER_BOX_GAIN_RGB;
    return (rewardGainColorCache ??= new Color(rgb[0], rgb[1], rgb[2], 255));
}

/** 升级摇奖的播放状态（只在视图里活，不进 Model）。 */
interface IMonsterBoxRollPlayback {
    /** 正在演哪一格（回包要认格子）。 */
    readonly cellId: number;
    /** 开演时已经收到的 attempt 序号：只有**更大**的才算这一轮的结果。 */
    readonly fromSeq: number;
    /** 闪哪一颗星槽（0-based，= 当前等级；即下一颗空槽）。 */
    readonly starIndex: number;
    /** 开演时刻（`performance.now()`，毫秒）。 */
    readonly startedAt: number;
    /** 结果到达时刻（秒，相对开演）；`null` = 还没回来。 */
    resultAt: number | null;
    success: boolean | null;
    /** 已经换过新等级宝箱图了（`revealing` 只切一次）。 */
    revealed: boolean;
}

/** 光带按奖励下标记录，虚拟列表换槽时转绑到新的数字节点。 */
interface IMonsterBoxShinePlay {
    readonly index: number;
    /** 开演时刻（`performance.now()`，毫秒）。 */
    readonly startedAt: number;
    /** 光带挂在哪个节点下 —— 数字 Label 的父节点（插在 Label 之前 = 文字之下）。 */
    target: Node | null;
    node: Node | null;
    opacity: UIOpacity | null;
    labelWidth: number;
    bandWidth: number;
}

/** 一格奖励的「身份」：资源 + 数量文案，用来判断这次重绘该不该刷光。 */
interface IMonsterBoxRewardSignature {
    readonly resId: number;
    readonly text: string;
}

/** 奖励行复用公共 RewardItemView。 */
@ccclass('TerritoryMonsterBoxPanel')
export class TerritoryMonsterBoxPanel extends PopupBase {
    static prefabPath = 'ui/territory/TerritoryMonsterBoxPanel';

    @property({ type: PanelHeader, group: '节点引用', tooltip: 'Panel/Title：标题栏（木牌 + 标题 + 关闭钮）' })
    private header: PanelHeader = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/ChestModel：宝箱模型（按等级换帧）' })
    private chestSprite: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'Panel/ChestModel 的 UITransform' })
    private chestTransform: UITransform = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/LevelLabel：Lv.N' })
    private levelLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Panel/LevelStars：等级星容器（空槽里演虚影）' })
    private levelStars: Node = null!;

    @property({ type: [Sprite], group: '节点引用', tooltip: 'LevelStars/StarOn_i：已点亮星（按 1..N 级顺序）' })
    private starOn: Sprite[] = [];

    @property({ type: [Sprite], group: '节点引用', tooltip: 'LevelStars/StarOff_i：未点亮星（按 1..N 级顺序）' })
    private starOff: Sprite[] = [];

    @property({ type: Node, group: '节点引用', tooltip: 'Panel/GuardRow：守护怪容器（每格 CardBg/LockBg/Icon/Lock/UnlockLabel）' })
    private guardRoot: Node = null!;

    @property({ type: [TerritoryMonsterBoxGuardSlot], group: '节点引用', tooltip: 'Panel/GuardRow：守护怪格列表（每格独立绑定头像/锁/解锁文案）' })
    private guardSlots: TerritoryMonsterBoxGuardSlot[] = [];

    @property({ type: TerritoryMonsterInfoView, group: '节点引用', tooltip: 'Panel/MonsterInfo：点守护怪弹出的属性浮层（可空=旧 prefab，点卡不弹）' })
    private monsterInfo: TerritoryMonsterInfoView | null = null;

    @property({ type: Node, group: '节点引用', tooltip: 'Panel/RewardSection：奖励说明、底板与列表' })
    private rewardSection: Node = null!;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'RewardSection/RewardRow：四列奖励卡' })
    private rewardList: VirtualScrollView = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnBattle：开始挑战' })
    private battleButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/BtnBattle：背景精灵' })
    private battleSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnBattle/Label：按钮文案' })
    private battleLabel: Label = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnUpgrade：升级宝箱' })
    private upgradeButton: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/BtnUpgrade：背景精灵' })
    private upgradeSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnUpgrade/Label：按钮文案' })
    private upgradeLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BtnUpgrade/CostIcon：消耗图标' })
    private costIcon: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnUpgrade/CostLabel：消耗数字' })
    private costLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnUpgrade/RateGroup/RateLabel：成功率' })
    private rateLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'BtnUpgrade/RateGroup：成功率整块（底色 + 数字 + 说明）' })
    private rateGroup: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/FailLabel：失败次数' })
    private failLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/FooterLabel：底部说明（可选）' })
    private footerLabel: Label | null = null;

    @property({ type: Node, group: '特效节点', tooltip: 'LevelStars/StarGhost：升级摇奖星星虚影（prefab 预置，默认隐藏）' })
    private starGhost: Node = null!;

    @property({ type: Sprite, group: '特效节点', tooltip: 'LevelStars/StarGhost 的 Sprite' })
    private starGhostSprite: Sprite = null!;

    @property({ type: UITransform, group: '特效节点', tooltip: 'LevelStars/StarGhost 的 UITransform' })
    private starGhostTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '特效节点', tooltip: 'LevelStars/StarGhost 的 UIOpacity' })
    private starGhostOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '特效节点', tooltip: 'ChestModel/ChestWhite：宝箱变白剪影叠层（prefab 预置，默认隐藏）' })
    private chestWhite: Sprite = null!;

    @property({ type: UITransform, group: '特效节点', tooltip: 'ChestModel/ChestWhite 的 UITransform' })
    private chestWhiteTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '特效节点', tooltip: 'ChestModel/ChestWhite 的 UIOpacity' })
    private chestWhiteOpacity: UIOpacity = null!;

    @property({ type: Node, group: '特效节点', tooltip: 'Panel/NumShineTemplate：数字刷光带模板（prefab 预置，默认隐藏）' })
    private numShineTemplate: Node = null!;

    private rewards: readonly IRewardItemData[] = [];

    private content: ITerritoryMonsterBoxContent | null = null;
    /** 属性浮层当前打开的守护怪下标；`-1` = 没开（换格 / 点浮层自身都会清）。 */
    private openedGuardIndex = -1;
    /** 属性浮层打开期间的全屏拦截面（运行时创建，`null` = 还没建过）。 */
    private infoCatcher: Node | null = null;

    /** 本次打开是否已为这一格拉过救援引导（同一格重开不重复请求）。 */
    private rescueGuideRequested = false;

    private roll: IMonsterBoxRollPlayback | null = null;

    /** 摇奖期间暂存最新内容，避免整块重绘打断换图。 */
    private pendingContent: ITerritoryMonsterBoxContent | null = null;

    /** 变白叠层材质（随 content 进来；缺省时只演呼吸与晃动）。 */
    private whiteMaskMaterial: Material | null = null;

    /** 两个按钮并排时「开始挑战」的初始 x；满级只剩一个按钮时回到 0 居中（见 `renderButtons`）。 */
    private battleHomeX = 0;

    /** 最近一次落定的成功率。-1 表示没有滚动起点。 */
    private shownRate = -1;

    /** 成功率滚动：`null` = 没在演。 */
    private rateRoll: { readonly from: number; readonly to: number; readonly startedAt: number } | null = null;

    /** 上次渲染的资源与数量文案，用于判断是否刷光。 */
    private rewardSignatures: IMonsterBoxRewardSignature[] = [];

    /** 正在扫的奖励数字光带（每格最多一条）。 */
    private rewardShines: IMonsterBoxShinePlay[] = [];

    /** 数字刷光贴图（随面板开放周期加载，拿不到就整段不刷——数字与概率过渡照常）。 */
    private shineFrame: SpriteFrame | null = null;
    private shineLoaded = false;

    /** 救救我气泡（`RewardSection` 下的独立节点：奖励行带 Mask，挂在格里会被上沿裁掉）。 */
    private rescueBubbleNode: Node | null = null;
    private rescueBubbleView: TerritoryMonsterBubbleView | null = null;
    private rescueBubblePrefab: Prefab | null = null;
    private rescueBubbleFrame: SpriteFrame | null = null;
    private rescueBubbleLoaded = false;
    /** 当前已写进气泡的文案（相同就不重复 render，避免每帧重排 Label）。 */
    private rescueBubbleShownText = '';
    /** 间歇与抖动时钟起点（`performance.now()` 毫秒；每次打开 / 换格重置）。 */
    private rescueBubbleStartedAt = 0;

    /** 升级成功字特效预制（随面板开放周期加载；拿不到就只少一场演出，等级与宝箱照常切）。 */
    private upgradeFxPrefab: Prefab | null = null;
    private upgradeFxLoaded = false;

    /** 屏正中的字特效节点（首次需要时才建，之后复用）。 */
    private upgradeFx: Node | null = null;

    /** 字特效该收起来的时刻（`performance.now()` 毫秒）；`0` = 没在演。 */
    private upgradeFxHideAt = 0;

    /** 序列帧光环（3 级紫 / 4 级金）预制，按档位懒加载；拿不到就只是少一层光。 */
    private auraPrefabs: Partial<Record<TerritoryMonsterBoxAuraKey, Prefab>> = {};
    private auraLoading: Partial<Record<TerritoryMonsterBoxAuraKey, boolean>> = {};

    /** 当前挂在 `ChestModel` 下的光环节点，以及它对应哪一档（换档时才重建）。 */
    private auraNode: Node | null = null;
    private auraKey: TerritoryMonsterBoxAuraKey | null = null;

    /** 关闭时仍上报已到达的结果，由 Model 提供提示。 */
    private closing = false;

    /** 宝箱常态 y 坐标（`onInit` 从预制体节点位置读取，动画后复位）。 */
    private chestHomeY = 0;

    /** 宝箱常态缩放（prefab 里是 1，但按读到的值兜底），颤动的 `±8%` 叠在它上面。 */
    private chestHomeScale = new Vec3(1, 1, 1);

    /** 升级成功宝箱弹跳起始时刻（`performance.now()` 毫秒）；`0` = 未在播。 */
    private chestBounceStartedAt = 0;

    /** 标题栏关闭回调（具名复用，不创建匿名闭包）。 */
    private readonly handleHeaderClose = (): void => {
        this.closeByButton();
    };

    /** 两个按钮本体 + 子树上全部 Sprite / Label 的常态与遮暗色（`onInit` 收一次）。 */
    private battleVisuals: IButtonVisual[] = [];
    private upgradeVisuals: IButtonVisual[] = [];

    /** 预制体上升级按钮的原底图（黄色）；离开保底态 / 换格时还原。 */
    private upgradeDefaultFrame: SpriteFrame | null = null;
    /** 保底态（金币升级）时换上的绿色底图；`null` = 还没加载到 / 加载失败（保持原底图）。 */
    private goldUpgradeFrame: SpriteFrame | null = null;
    private goldUpgradeFrameLoaded = false;

    protected onInit(): void {
        this.battleHomeX = this.battleButton.node.position.x;
        this.chestHomeY = this.chestSprite.node.position.y;
        this.chestHomeScale = this.chestSprite.node.scale.clone();
        this.upgradeDefaultFrame = this.upgradeSprite.spriteFrame;
        this.battleVisuals = this.collectButtonVisuals(this.battleButton.node, this.battleSprite);
        this.upgradeVisuals = this.collectButtonVisuals(this.upgradeButton.node, this.upgradeSprite);
        // 奖励卡会被列表复用，渲染时按下标读取当前数据。
        this.rewardList.renderItemFn = this.renderRewardItem;
        this.battleButton.node.on(Button.EventType.CLICK, this.handleBattle, this);
        this.upgradeButton.node.on(Button.EventType.CLICK, this.handleUpgrade, this);
        // 守护怪卡：点开属性浮层（与战斗里点兵营弹出的面板同一套长相）。
        for (let index = 0; index < this.guardSlots.length; index += 1) {
            this.guardSlots[index].node.on(Button.EventType.CLICK, this.handleGuardTap, this);
        }
        this.header.bindClose(this.handleHeaderClose);
        this.attachGuideAnchors();
    }

    /** 挂三块引导锚点：救援宝箱的强制引导要挖孔高亮「奖励栏」「守护怪」与「升级按钮」。 */
    private attachGuideAnchors(): void {
        // 奖励栏与升级按钮同时挖孔：两者中间隔着「开始挑战」，并成一个大孔会把挑战按钮
        // 一起点亮。**手指只指升级按钮**：奖励栏是「看这里」，能被点的才是「升级宝箱」——
        // 早前手指跟着主孔落在奖励图标上，看着像让玩家点图标（用户 12-09 第 1 条）。
        this.attachGuideAnchor(this.rewardGuideNode(), TERRITORY_CHEST_RESCUE_FOCUS.rewards, {
            alsoKey: TERRITORY_CHEST_RESCUE_FOCUS.upgrade,
            handKey: TERRITORY_CHEST_RESCUE_FOCUS.upgrade,
        });
        // 守护怪三格是**纯展示**（点开只有属性浮层）⇒ 只亮光圈、不要手指
        // （用户 12-09 第 4 条：这一步的引导要隐藏手指动画）。
        this.attachGuideAnchor(this.guardRoot, TERRITORY_CHEST_RESCUE_FOCUS.guards, { hideHand: true });
        this.attachGuideAnchor(this.upgradeButton?.node ?? null, TERRITORY_CHEST_RESCUE_FOCUS.upgrade);
    }

    /** 奖励栏的锚点节点 = `RewardSection/RewardRow`（列表本体）。 */
    private rewardGuideNode(): Node | null {
        const list = this.rewardList?.node;
        if (list?.isValid) return list;
        return this.rewardSection;
    }

    private attachGuideAnchor(
        node: Node | null,
        key: string,
        options: Readonly<{ alsoKey?: string; handKey?: string; hideHand?: boolean }> = {},
    ): void {
        if (!node?.isValid) return;
        const anchor = node.getComponent(GuideFocusAnchor) ?? node.addComponent(GuideFocusAnchor);
        anchor.key = key;
        anchor.alsoKey = options.alsoKey ?? '';
        anchor.handKey = options.handKey ?? '';
        anchor.hideHand = options.hideHand ?? false;
        anchor.shownAt = Date.now();
    }

    protected onOpen(userData?: unknown): void {
        // 每次打开都会重建资源作用域，贴图与加载标记需一起重置。
        this.shineFrame = null;
        this.shineLoaded = false;
        this.goldUpgradeFrame = null;
        this.goldUpgradeFrameLoaded = false;
        this.rescueBubblePrefab = null;
        this.rescueBubbleFrame = null;
        this.rescueBubbleLoaded = false;
        this.rescueBubbleShownText = '';
        this.rescueBubbleStartedAt = performance.now();
        if (this.rescueBubbleNode?.isValid) this.rescueBubbleNode.destroy();
        this.rescueBubbleNode = null;
        this.rescueBubbleView = null;
        if (this.upgradeFx && this.upgradeFx.isValid) this.upgradeFx.destroy();
        this.upgradeFxPrefab = null;
        this.upgradeFxLoaded = false;
        this.upgradeFx = null;
        this.upgradeFxHideAt = 0;
        this.auraPrefabs = {};
        this.auraLoading = {};
        this.auraNode = null;
        this.auraKey = null;
        this.closing = false;
        // 实例复用：上一次打开的属性浮层不许带到这一格。
        this.closeMonsterInfo();
        // 每次打开重新允许拉救援引导；「只播一次」由引导层的旁支步存档兜底，这里只防同一次打开重复请求。
        this.rescueGuideRequested = false;
        // 首次渲染时预取特效资源，为后续升级反馈留出加载时间。
        this.loadShineFrame();
        this.loadUpgradeFx();
        if (userData) this.applyContent(userData as ITerritoryMonsterBoxContent);
    }

    /** 首帧就绪后拉救援引导（`X-新手引导.xlsx` 里 `triggerType=event` 的旁支步）。 */
    protected onViewReady(): void {
        this.requestRescueGuide();
    }

    /**
     * 这一格面板的强制介绍台词组（`ITerritoryMonsterBoxContent.rescueDialogId`，如 `D19`）；
     * 空串 = 普通宝箱、面板里不拉引导。
     *
     * 引导层按它判断「这一格的介绍播过没有」：播过 ⇒ 关掉面板后不再把「点击打开宝箱」的
     * 手指与气泡画回地图（规范 §213）。只暴露只读结果，组名仍由配置下发。
     */
    get rescueGuideGroup(): string {
        return this.content?.rescueDialogId ?? '';
    }

    private requestRescueGuide(): void {
        if (this.rescueGuideRequested) return;
        const group = this.rescueGuideGroup;
        if (!group) return;
        this.rescueGuideRequested = true;
        requestGuideEventStep(group);
    }

    /** 同类弹窗复用实例，换格时从这里更新内容。 */
    applyContent(content: ITerritoryMonsterBoxContent): void {
        // 换格时清除数字过渡，避免把不同宝箱的数值变化表现为升级。
        if (this.content && this.content.cellId !== content.cellId) {
            this.clearNumberFx();
            // 换了一格 ⇒ 上一格的怪不能留在浮层上。
            this.closeMonsterInfo();
            // 新一格的气泡从「第 1 秒」重新起播。
            this.rescueBubbleStartedAt = performance.now();
        }
        this.content = content;
        this.whiteMaskMaterial = content.whiteMaskMaterial ?? null;
        const roll = this.roll;
        if (roll) {
            if (content.cellId !== roll.cellId) {
                this.abortRoll();
                this.renderContent(content);
                return;
            }
            this.pendingContent = content;
            this.bindRollResult(roll, content.upgradeAttempt ?? null);
            return;
        }
        this.renderContent(content);
    }

    /** 仅接收同格的新序号，避免重试时用上一轮结果提前收尾。 */
    private bindRollResult(roll: IMonsterBoxRollPlayback, attempt: ITerritoryMonsterBoxAttempt | null): void {
        if (!attempt || roll.success !== null) return;
        if (attempt.cellId !== roll.cellId || attempt.seq <= roll.fromSeq) return;
        roll.success = attempt.success;
        roll.resultAt = (performance.now() - roll.startedAt) / 1000;
    }

    update(): void {
        this.syncMonsterInfoState();
        this.stepRateRoll();
        this.stepRewardShines();
        this.stepRescueBubble();
        this.stepUpgradeFx();
        this.stepChestSuccessBounce();
        const roll = this.roll;
        if (!roll) return;
        const elapsed = (performance.now() - roll.startedAt) / 1000;
        if (roll.success === null && elapsed >= TERRITORY_MONSTER_BOX_ROLL.maxWaitSeconds) {
            this.abortRoll();
            if (this.content) this.renderContent(this.content);
            return;
        }
        const pose = monsterBoxRollPose({ elapsed, success: roll.success, resultAt: roll.resultAt });
        this.applyRollPose(roll, pose);
        if (pose.finished) this.finishRoll();
    }

    private renderContent(content: ITerritoryMonsterBoxContent): void {
        this.header.setTitle(content.title);
        this.levelLabel.string = content.lv > 0 ? `Lv.${content.lv}` : '';
        this.levelLabel.node.active = content.lv > 0;

        this.chestSprite.spriteFrame = content.chestIcon;
        this.chestSprite.node.active = content.chestIcon !== null;
        this.syncChestWhite();
        this.syncChestAura(content.lv);

        this.renderLevelDots(content);
        this.renderGuards(content);
        this.renderRewards(content);
        this.renderButtons(content);

        if (this.footerLabel && this.footerLabel.node) {
            this.footerLabel.string = content.footerText;
            this.footerLabel.node.active = content.footerText !== '';
        }
    }

    private renderLevelDots(content: ITerritoryMonsterBoxContent): void {
        // 未知上限时显示到当前等级，星槽数量由 prefab 决定。
        const count = Math.min(this.starOn.length, this.starOff.length);
        const total = Math.min(content.maxLv > 0 ? content.maxLv : content.lv, count);
        for (let index = 0; index < count; index += 1) {
            const inRange = index < total;
            const filled = inRange && index < content.lv;
            this.starOn[index].node.active = filled;
            this.starOff[index].node.active = inRange && !filled;
        }
        this.levelStars.active = total > 0;
        if (this.roll === null && this.starGhost) this.starGhost.active = false;
    }

    private renderGuards(content: ITerritoryMonsterBoxContent): void {
        const guards = content.guards;
        const slots = this.guardSlots;
        if (slots) {
            for (let index = 0; index < slots.length; index += 1) {
                slots[index].render(guards[index]);
            }
        }
        this.guardRoot.active = guards.length > 0;
        // 浮层开着时跟着最新数据重画（同格刷新：等级 / 数量可能变了），数据没了就收起。
        const openedIndex = this.openedGuardIndex;
        if (openedIndex >= 0) {
            const opened = guards[openedIndex];
            // 玩家点浮层自身收起后 `openedGuardIndex` 要等下一帧才清，这里不能再把它弹回来。
            if (opened?.info && this.monsterInfo?.isOpen) {
                this.monsterInfo.show(opened.info, opened.icon, opened.countText);
            } else {
                this.closeMonsterInfo();
            }
        }
    }

    /** 卡牌被点：把这一格的属性交给浮层（没配怪 / 没属性就什么都不做）。 */
    private handleGuardTap(button: Button): void {
        const slot = button.node.getComponent(TerritoryMonsterBoxGuardSlot);
        const index = slot ? this.guardSlots.indexOf(slot) : -1;
        const guard = index >= 0 ? this.content?.guards[index] : undefined;
        if (!guard?.info) return;
        this.openedGuardIndex = index;
        this.monsterInfo?.show(guard.info, guard.icon, guard.countText);
        this.showInfoCatcher();
    }

    /** 收起属性浮层（换格、点任意处、内容失效都走这里）。 */
    private closeMonsterInfo(): void {
        this.openedGuardIndex = -1;
        this.monsterInfo?.hide();
        this.hideInfoCatcher();
    }

    /**
     * 属性浮层被玩家点掉（浮层自身或拦截面）后补一次状态同步：
     * `openedGuardIndex` 不跟着清，下一次同格重绘会把浮层又弹出来。
     */
    private syncMonsterInfoState(): void {
        if (this.openedGuardIndex < 0) return;
        if (this.monsterInfo?.isOpen) return;
        this.closeMonsterInfo();
    }

    /**
     * 浮层打开期间铺一张全屏拦截面：点浮层外的任何空处都只收浮层，不落到底下的「点空白关闭」。
     *
     * 挂在 `Panel`（而不是弹窗根节点）下有两个原因：
     * ① `Panel` 是弹窗根的内容节点，挂在它下面不会被基类的「内容区」判定当成一块内容——
     *    否则全屏拦截面会让「点空白」永远判成「点在内容上」，弹窗再也关不掉（浮层收起后它只是
     *    `active=false`，判定走 `activeInHierarchy` 会跳过，但多一层隐性依赖不如不放）；
     * ② `Panel` 整棵子树都在弹窗基类运行时补的 `__BlankClose`（根节点 index 0）之上，
     *    拦截面又垫在 `Panel` 的最底层 ⇒ 顺序正好是「界面功能 > 拦截面 > 空白接收层」。
     */
    private showInfoCatcher(): void {
        const info = this.monsterInfo;
        const host = info?.node.parent ?? null;
        if (!info || !host || !host.isValid) return;

        let catcher = this.infoCatcher;
        if (!catcher || !catcher.isValid || catcher.parent !== host) {
            catcher = new Node(INFO_CATCHER_NAME);
            catcher.layer = host.layer;
            catcher.addComponent(UITransform);
            catcher.on(Node.EventType.TOUCH_END, this.handleInfoCatcherTap, this);
            this.infoCatcher = catcher;
        }
        // 垫到 Panel 最底层（`insertChild` 到 0 而不是 `addChild`：兄弟越后越上层，功能节点必须优先命中）。
        if (catcher.parent !== host) host.insertChild(catcher, 0);
        else catcher.setSiblingIndex(0);

        const transform = catcher.getComponent(UITransform);
        if (transform) {
            const layerTransform = this.node.parent?.getComponent(UITransform) ?? null;
            const viewSize = view.getVisibleSize();
            const width = layerTransform && layerTransform.width > 0 ? layerTransform.width : viewSize.width;
            const height = layerTransform && layerTransform.height > 0 ? layerTransform.height : viewSize.height;
            transform.setContentSize(width * INFO_CATCHER_SCALE, height * INFO_CATCHER_SCALE);
            const hostTransform = host.getComponent(UITransform);
            if (layerTransform && hostTransform) {
                // 层原点（世界）→ Panel 局部坐标：Panel 被 Widget 挪过位置也能覆盖整屏。
                const worldOrigin = layerTransform.convertToWorldSpaceAR(_tmpLayerOrigin.set(0, 0, 0));
                const local = hostTransform.convertToNodeSpaceAR(worldOrigin);
                catcher.setPosition(local.x, local.y, 0);
            } else {
                catcher.setPosition(0, 0, 0);
            }
        }
        catcher.active = true;
    }

    private hideInfoCatcher(): void {
        const catcher = this.infoCatcher;
        if (catcher && catcher.isValid) catcher.active = false;
    }

    /** 拦截面被点：只收浮层（这一拍不会冒到「点空白关闭」）。 */
    private handleInfoCatcherTap(): void {
        this.closeMonsterInfo();
    }

    /** 同一位置的同种资源数量文案变化时才刷光，头像回填等重绘不会触发。 */
    private renderRewards(content: ITerritoryMonsterBoxContent): void {
        const previous = this.rewardSignatures;
        // 绿色增量在本面板统一换亮绿（`RewardItemView` 的缺省深绿在深底图标上糊成一块）；
        const gain = rewardGainColor();
        this.rewards = content.rewards.map((reward) => (
            reward.amountSuffixColor ? reward : { ...reward, amountSuffixColor: gain }
        ));
        this.rewardSignatures = content.rewards.map((reward) => ({
            resId: reward.resId,
            // 绿色增量也算进「数量文案」：只改 `+N`（下一级多给变了）也是新数值，该扫一次光
            text: `${reward.amountText ?? String(reward.amount)}${reward.amountSuffix ?? ''}`,
        }));
        this.rewardSection.active = content.rewards.length > 0;

        const startedAt = performance.now();
        for (let index = 0; index < this.rewardSignatures.length; index += 1) {
            const before = previous[index];
            const after = this.rewardSignatures[index];
            if (!before || before.resId !== after.resId || before.text === after.text) continue;
            this.startRewardShine(index, startedAt);
        }

        this.rewardList.setTotalCount(content.rewards.length);
    }

    /** 虚拟列表可重用槽位，刷光随奖励下标转绑并在这里准备节点。 */
    private readonly renderRewardItem = (item: Node, index: number): void => {
        const data = this.rewards[index];
        if (!data) return;
        const view = item.getComponentInChildren(RewardItemView);
        if (!view) return;
        view.render(data);
        const target = view.num.node;
        for (const play of this.rewardShines) {
            if (play.index === index) {
                if (play.target !== target) this.destroyShine(play);
                play.target = target;
                this.prepareShineNode(play);
            } else if (play.target === target) {
                this.destroyShine(play);
                play.target = null;
            }
        }
    };

    private buttonVisual(component: Sprite | Label): IButtonVisual {
        const normal = component.color.clone();
        const dim = new Color(
            Math.round((normal.r * BTN_DIM.r) / 255),
            Math.round((normal.g * BTN_DIM.g) / 255),
            Math.round((normal.b * BTN_DIM.b) / 255),
            normal.a,
        );
        return { component, normal, dim };
    }

    /** 收录按钮本体（根 Sprite）与子树全部 Sprite / Label；根节点只记一次。 */
    private collectButtonVisuals(root: Node, rootSprite: Sprite): IButtonVisual[] {
        const visuals: IButtonVisual[] = [this.buttonVisual(rootSprite)];
        const visit = (children: readonly Node[]): void => {
            for (let index = 0; index < children.length; index += 1) {
                const node = children[index];
                const label = node.getComponent(Label);
                if (label) visuals.push(this.buttonVisual(label));
                const sprite = node.getComponent(Sprite);
                if (sprite) visuals.push(this.buttonVisual(sprite));
                visit(node.children);
            }
        };
        visit(root.children);
        return visuals;
    }

    private tintButton(visuals: readonly IButtonVisual[], usable: boolean): void {
        for (let index = 0; index < visuals.length; index += 1) {
            const visual = visuals[index];
            visual.component.color = usable ? visual.normal : visual.dim;
        }
    }

    private renderButtons(content: ITerritoryMonsterBoxContent): void {
        // 回包到了但摇奖仍在播放时，继续锁定两个按钮。
        const busy = content.upgrading === true || this.roll !== null;
        this.battleLabel.string = content.battleCaption;
        const battleUsable = content.battleEnabled && !busy;
        this.battleButton.interactable = battleUsable;
        this.tintButton(this.battleVisuals, battleUsable);

        const hasUpgrade = content.upgradeCost > 0 || content.upgrading === true || this.roll !== null;
        this.upgradeButton.node.active = hasUpgrade;
        // 失败达上限改花金币（保底态）⇒ 升级按钮换绿色底图；其余情况还原预制体的黄色底图。
        const goldUpgrade = content.goldUpgrade === true;
        if (goldUpgrade) this.loadGoldUpgradeFrame();
        this.upgradeSprite.spriteFrame = goldUpgrade
            ? (this.goldUpgradeFrame ?? this.upgradeDefaultFrame)
            : this.upgradeDefaultFrame;
        this.battleButton.node.setPosition(
            hasUpgrade ? this.battleHomeX : 0,
            this.battleButton.node.position.y,
        );
        if (!hasUpgrade) {
            this.failLabel.node.active = false;
            this.syncSuccessRate(0, false);
            return;
        }
        this.upgradeLabel.string = content.upgradeCaption;
        const upgradeUsable = !busy && content.upgradeCost > 0;
        this.upgradeButton.interactable = upgradeUsable;
        this.tintButton(this.upgradeVisuals, upgradeUsable);

        const hasCost = content.upgradeCost > 0;
        this.costLabel.string = hasCost ? String(Math.round(content.upgradeCost)) : '';
        this.costLabel.node.active = hasCost;
        this.costIcon.spriteFrame = content.costIcon;
        this.costIcon.node.active = hasCost && content.costIcon !== null;

        const hasRate = content.successRate > 0;
        this.syncSuccessRate(content.successRate, hasRate);

        const hasFailCount = content.failCount >= 0;
        const hasFailLimit = content.failLimit > 0;
        this.failLabel.node.active = hasFailCount || hasFailLimit;
        if (hasFailCount) {
            this.failLabel.string = hasFailLimit
                ? `失败次数：${Math.min(content.failCount, content.failLimit)} / ${content.failLimit}`
                : `失败次数：${content.failCount}`;
        } else {
            this.failLabel.string = hasFailLimit ? `${FAIL_LIMIT_LABEL}：${content.failLimit} 次` : '';
        }
    }

    /** 按需拉保底态绿色按钮底图（一次；失败就保留原底图，消耗数字 / 图标 / 成功率不受影响）。 */
    private loadGoldUpgradeFrame(): void {
        if (this.goldUpgradeFrameLoaded) return;
        this.goldUpgradeFrameLoaded = true;
        const scope = this.resourceScope;
        this.assets.load(GOLD_UPGRADE_FRAME_PATH, SpriteFrame)
            .then((frame) => {
                if (scope.disposed || !this.isValid || !this.isPopupOpen || !frame?.isValid) return;
                this.goldUpgradeFrame = frame;
                if (this.content) this.renderButtons(this.content);
            })
            .catch((error: unknown) => {
                // 关面板时作用域取消在途加载是收尾，不是缺图。
                if (!scope.disposed) console.warn('[TerritoryMonsterBoxPanel] 绿色升级按钮底图加载失败，保留原底图', error);
            });
    }

    /** 首次显示直接落值，重复渲染时保留同目标的滚动进度。 */
    private syncSuccessRate(rate: number, hasRate: boolean): void {
        this.rateGroup.active = hasRate;
        const node = this.rateLabel.node;
        if (!hasRate) {
            this.rateLabel.string = '';
            this.shownRate = -1;
            this.rateRoll = null;
            node.setScale(1, 1, 1);
            return;
        }
        const target = Math.round(rate);
        if (this.shownRate < 0 || target === this.shownRate) {
            this.rateLabel.string = `${target}%`;
            this.shownRate = target;
            this.rateRoll = null;
            node.setScale(1, 1, 1);
            return;
        }
        if (this.rateRoll && this.rateRoll.to === target) return;
        this.rateLabel.string = `${this.shownRate}%`;
        this.rateRoll = { from: this.shownRate, to: target, startedAt: performance.now() };
    }

    private stepRateRoll(): void {
        const roll = this.rateRoll;
        if (!roll) return;
        const elapsed = (performance.now() - roll.startedAt) / 1000;
        const done = elapsed >= TERRITORY_MONSTER_BOX_FX.rateRollSeconds;
        const value = done ? roll.to : monsterBoxRateRollAt(roll.from, roll.to, elapsed);
        this.rateLabel.string = `${value}%`;
        const scale = done ? 1 : monsterBoxRatePunchAt(elapsed);
        this.rateLabel.node.setScale(scale, scale, 1);
        if (!done) return;
        this.shownRate = roll.to;
        this.rateRoll = null;
    }

    // ── 奖励数字刷光 ──

    /** 按需拉刷光贴图（一次；失败就整段不刷，数字与其它动画不受影响）。 */
    private loadShineFrame(): void {
        if (this.shineLoaded) return;
        this.shineLoaded = true;
        const scope = this.resourceScope;
        this.assets.load(SHINE_FRAME_PATH, SpriteFrame, { bundle: bundleForPath(SHINE_FRAME_PATH) })
            .then((frame) => {
                if (scope.disposed || !this.isValid || !this.isPopupOpen || !frame?.isValid) return;
                this.shineFrame = frame;
                for (const play of this.rewardShines) this.prepareShineNode(play);
            })
            .catch((error: unknown) => {
                // 关面板时作用域取消在途加载（`ResourceLoadCancelledError`）是收尾，不是缺图。
                if (!scope.disposed) console.warn('[TerritoryMonsterBoxPanel] 数字刷光贴图加载失败，跳过刷光', error);
            });
    }

    /** 给某一格排一条刷光（同一格连续变两次就重头扫，不叠两条）。 */
    private startRewardShine(index: number, startedAt: number): void {
        this.rewardShines = this.rewardShines.filter((play) => {
            if (play.index !== index) return true;
            this.destroyShine(play);
            return false;
        });
        this.rewardShines.push({ index, startedAt, target: null, node: null, opacity: null, labelWidth: 0, bandWidth: 0 });
    }

    /** 逐帧推进光带；`progress < 0`（扫完）就收节点。 */
    private stepRewardShines(): void {
        if (this.rewardShines.length === 0) return;
        const now = performance.now();
        let activeCount = 0;
        for (const play of this.rewardShines) {
            const elapsed = (now - play.startedAt) / 1000;
            const progress = monsterBoxShineProgressAt(elapsed);
            if (progress < 0) {
                this.destroyShine(play);
                continue;
            }
            this.rewardShines[activeCount] = play;
            activeCount += 1;
            this.applyShineFrame(play, progress);
            // 弹跳与光带是同一条记录的两笔表现，但时长不同（0.3s vs 0.46s）
            this.applyRewardPunch(play, elapsed);
        }
        this.rewardShines.length = activeCount;
    }

    /** 奖励数字「放大 1.2 再缩回」。 */
    private applyRewardPunch(play: IMonsterBoxShinePlay, elapsed: number): void {
        const target = play.target;
        if (!target || !target.isValid) return;
        const scale = monsterBoxRewardPunchAt(elapsed);
        target.setScale(scale, scale, 1);
    }

    /** 光带从预制模板克隆并插在数字 Label 之前，避免扫过时遮挡文字。 */
    private prepareShineNode(play: IMonsterBoxShinePlay): void {
        const target = play.target;
        const frame = this.shineFrame;
        const template = this.numShineTemplate;
        if (!target || !target.isValid || !target.parent || !frame || !frame.isValid || !template?.isValid) return;
        const parent = target.parent;
        let node = play.node;
        if (!node || !node.isValid || node.parent !== parent) {
            this.destroyShine(play);
            node = instantiate(template);
            try {
                node.layer = parent.layer;
                const sprite = node.getComponent(Sprite);
                const opacity = node.getComponent(UIOpacity);
                if (!sprite || !opacity) {
                    node.destroy();
                    return;
                }
                sprite.spriteFrame = frame;
                opacity.opacity = 0;
                node.active = true;
                parent.insertChild(node, target.getSiblingIndex());
                play.node = node;
                play.opacity = opacity;
            } catch (error) {
                node.destroy();
                console.warn('[TerritoryMonsterBoxPanel] 数字刷光带创建失败，跳过刷光', error);
                return;
            }
        }
        const label = target.getComponent(UITransform);
        const band = monsterBoxShineBandOf(label?.width ?? 0, label?.height ?? 0);
        const transform = node.getComponent(UITransform);
        transform.setContentSize(band.width, band.height);
        play.labelWidth = label?.width ?? 0;
        play.bandWidth = band.width;
    }

    private applyShineFrame(play: IMonsterBoxShinePlay, progress: number): void {
        const target = play.target;
        const node = play.node;
        if (!target || !node || !node.isValid) return;
        const position = target.position;
        node.setPosition(position.x + monsterBoxShineXAt(progress, play.labelWidth, play.bandWidth), position.y, 0);
        if (play.opacity) {
            const alpha = monsterBoxShineAlphaAt(progress) * TERRITORY_MONSTER_BOX_FX.shinePeakAlpha;
            play.opacity.opacity = Math.round(255 * alpha);
        }
    }

    private destroyShine(play: IMonsterBoxShinePlay): void {
        if (play.node && play.node.isValid) play.node.destroy();
        play.node = null;
        play.opacity = null;
        // 弹跳可能没走完就被收（换格转绑 / 关面板 / 同一格连变两次）：缩放必须当场归 1。
        const target = play.target;
        if (target && target.isValid) target.setScale(1, 1, 1);
    }

    private clearNumberFx(): void {
        for (const play of this.rewardShines) this.destroyShine(play);
        this.rewardShines = [];
        this.rewardSignatures = [];
        this.rateRoll = null;
        this.shownRate = -1;
        if (this.rateLabel && this.rateLabel.node && this.rateLabel.node.isValid) {
            this.rateLabel.node.setScale(1, 1, 1);
        }
    }

    // ── 救援格「救救我！」气泡（主角奖励格品质框上沿，间歇露出 + 抖动） ──

    /** 按需拉气泡预制体与底图（一次；失败只少一颗气泡，奖励格与升级流程照常）。 */
    private loadRescueBubbleAssets(): void {
        if (this.rescueBubbleLoaded) return;
        this.rescueBubbleLoaded = true;
        const scope = this.resourceScope;
        Promise.all([
            this.assets.load(RESCUE_BUBBLE_PREFAB_PATH, Prefab),
            this.assets.load(RESCUE_BUBBLE_FRAME_PATH, SpriteFrame, {
                bundle: bundleForPath(RESCUE_BUBBLE_FRAME_PATH),
            }),
        ])
            .then(([prefab, frame]) => {
                if (scope.disposed || !this.isValid || !this.isPopupOpen) return;
                this.rescueBubblePrefab = prefab?.isValid ? prefab : null;
                this.rescueBubbleFrame = frame?.isValid ? frame : null;
            })
            .catch((error: unknown) => {
                // 关面板时作用域取消在途加载（`ResourceLoadCancelledError`）是收尾，不是缺图。
                if (!scope.disposed) {
                    console.warn('[TerritoryMonsterBoxPanel] 救救我气泡资源加载失败，跳过气泡', error);
                }
            });
    }

    /**
     * 逐帧推进「救救我！」气泡。
     *
     * ① 只有救援格（文案非空 + 存在主角奖励格）才播；普通宝箱整段不建节点；
     * ② 露出 / 隐藏走与地图同一套交替相位（`territoryBubbleShowsRescue`，默认露 3s / 隐 12s）；
     * ③ 落点 = 主角奖励格当前世界位置 → `RewardSection` 局部坐标 + 品质框上沿 + 气泡抬升；
     *    第一格滚出视口时 `getItemByIndex` 返 null ⇒ 收起来，气泡不会留在原处指错格子；
     * ④ 露出期间复用地图的 `uiIdleShakeFactor` 做横向间歇抖动。
     */
    private stepRescueBubble(): void {
        const content = this.content;
        const text = content?.rescueBubbleText?.trim() ?? '';
        const heroIndex = content?.heroRewardIndex ?? -1;
        if (!content || !text || heroIndex < 0) {
            this.hideRescueBubble();
            return;
        }
        this.loadRescueBubbleAssets();
        const host = this.rewardSection;
        const hostTransform = host?.isValid ? host.getComponent(UITransform) : null;
        const item = hostTransform ? this.rewardList.getItemByIndex(heroIndex) : null;
        if (!hostTransform || !item?.isValid) {
            this.hideRescueBubble();
            return;
        }
        const view = this.ensureRescueBubble(text);
        if (!view) return;
        const elapsed = (performance.now() - this.rescueBubbleStartedAt) / 1000;
        const show = territoryBubbleShowsRescue(
            elapsed,
            content.rescueBubbleAlternation ?? TERRITORY_BUBBLE_ALTERNATION_FALLBACK,
        );
        view.node.active = show;
        if (!show) return;
        item.getWorldPosition(_tmpRescueBubbleWorld);
        const local = hostTransform.convertToNodeSpaceAR(_tmpRescueBubbleWorld);
        const shake = uiIdleShakeFactor(elapsed) * TERRITORY_CHEST_BUBBLE_SHAKE_PX;
        view.setPosition(local.x + shake, local.y + RESCUE_BUBBLE_LIFT);
    }

    private hideRescueBubble(): void {
        const node = this.rescueBubbleNode;
        if (node?.isValid) node.active = false;
    }

    /** 懒建气泡节点（挂 `RewardSection` 最上层）；文案变化才重写 Label 与宽度。 */
    private ensureRescueBubble(text: string): TerritoryMonsterBubbleView | null {
        const host = this.rewardSection;
        const prefab = this.rescueBubblePrefab;
        const frame = this.rescueBubbleFrame;
        if (!host?.isValid || !prefab || !frame) return null;
        let node = this.rescueBubbleNode;
        let view = this.rescueBubbleView;
        if (!node?.isValid || !view || node.parent !== host) {
            if (node?.isValid) node.destroy();
            node = null;
            view = null;
            try {
                node = instantiate(prefab);
                view = node.getComponent(TerritoryMonsterBubbleView);
                if (!view) {
                    node.destroy();
                    this.rescueBubbleNode = null;
                    this.rescueBubbleView = null;
                    return null;
                }
                node.layer = host.layer;
                host.addChild(node);
                node.active = false;
                this.rescueBubbleShownText = '';
            } catch (error) {
                this.rescueBubbleNode = null;
                this.rescueBubbleView = null;
                console.warn('[TerritoryMonsterBoxPanel] 救救我气泡创建失败，跳过气泡', error);
                return null;
            }
            this.rescueBubbleNode = node;
            this.rescueBubbleView = view;
        }
        if (this.rescueBubbleShownText !== text) {
            view.render(text, frame);
            this.rescueBubbleShownText = text;
        }
        return view;
    }

    // ── 升级成功字特效（spine） ──

    /** 按需拉预制（一次；失败只少一场演出，等级切换与数字反馈都不受影响）。 */
    private loadUpgradeFx(): void {
        if (this.upgradeFxLoaded) return;
        this.upgradeFxLoaded = true;
        const scope = this.resourceScope;
        this.assets.load(UPGRADE_FX_PREFAB_PATH, Prefab)
            .then((prefab) => {
                if (scope.disposed || !this.isValid) return;
                this.upgradeFxPrefab = prefab?.isValid ? prefab : null;
            })
            .catch((error: unknown) => {
                // 关面板会先释放作用域、取消在途加载：那次取消是收尾，不是缺资源。
                if (scope.disposed) return;
                console.warn('[TerritoryMonsterBoxPanel] 升级成功特效预制加载失败，跳过特效', error);
            });
    }

    /** 全屏弹窗根节点的原点是屏幕中心，最后一个子节点位于面板上方。 */
    private ensureUpgradeFx(): Node | null {
        const prefab = this.upgradeFxPrefab;
        const host = this.node;
        if (!prefab || !host || !host.isValid) return null;
        let node = this.upgradeFx;
        if (node && node.isValid && node.parent === host) {
            node.setSiblingIndex(host.children.length - 1);
            return node;
        }
        if (node && node.isValid) node.destroy();
        this.upgradeFx = null;
        try {
            node = instantiate(prefab);
            host.addChild(node);
            node.setPosition(0, 0, 0);
            node.active = false;
            this.upgradeFx = node;
            return node;
        } catch (error) {
            console.warn('[TerritoryMonsterBoxPanel] 升级成功特效实例化失败，跳过特效', error);
            return null;
        }
    }

    /** 返回是否起播，供 Model 决定是否用文案补足反馈。 */
    private playUpgradeFx(): boolean {
        if (this.closing) return false;
        const node = this.ensureUpgradeFx();
        if (!node) return false;
        const skeleton = node.getComponent(sp.Skeleton);
        if (!skeleton) {
            console.warn('[TerritoryMonsterBoxPanel] 升级成功特效预制缺少 sp.Skeleton，跳过特效');
            return false;
        }
        node.active = true;
        try {
            skeleton.setAnimation(0, UPGRADE_FX_ANIMATION, false);
            this.upgradeFxHideAt = performance.now() + TERRITORY_MONSTER_BOX_FX.upgradeFxSeconds * 1000;
            return true;
        } catch (error) {
            console.warn('[TerritoryMonsterBoxPanel] 升级成功特效播放失败', error);
            node.active = false;
            this.upgradeFxHideAt = 0;
            return false;
        }
    }

    /** 非循环 Spine 动画会停在末帧，到时隐藏节点。 */
    private stepUpgradeFx(): void {
        if (this.upgradeFxHideAt <= 0) return;
        if (performance.now() < this.upgradeFxHideAt) return;
        this.upgradeFxHideAt = 0;
        if (this.upgradeFx && this.upgradeFx.isValid) this.upgradeFx.active = false;
    }

    // ── 巡逻宝箱序列帧光环（3 级紫 / 4 级金，压在宝箱本体之上、持续循环） ──

    /** 按档位拉预制（每档一次；晚到时按当前等级补挂）。不预取另一档：1/2 级本来就不发光。 */
    private loadChestAura(key: TerritoryMonsterBoxAuraKey): void {
        if (this.auraLoading[key]) return;
        this.auraLoading[key] = true;
        const scope = this.resourceScope;
        this.assets.load(TERRITORY_MONSTER_BOX_AURA.prefabPath[key], Prefab)
            .then((prefab) => {
                if (scope.disposed || !this.isValid) return;
                if (!prefab || !prefab.isValid) return;
                this.auraPrefabs[key] = prefab;
                if (this.closing || !this.content) return;
                this.syncChestAura(this.content.lv);
            })
            .catch((error: unknown) => {
                if (!scope.disposed) console.warn('[TerritoryMonsterBoxPanel] 宝箱光环预制加载失败，跳过光环', error);
            });
    }

    /** 按等级挂 / 换 / 拆光环。只认 3 级紫、4 级金，其余等级一律不挂。 */
    private syncChestAura(lv: number): void {
        const key = territoryMonsterBoxAuraKey(lv);
        const host: Node | null = this.chestSprite?.node ?? null;
        if (key === null || !host || !host.isValid || !this.chestSprite.spriteFrame) {
            this.dropChestAura();
            return;
        }
        const prefab = this.auraPrefabs[key] ?? null;
        if (!prefab) {
            // 还没加载完：先拆掉旧档，等 then 里补挂。
            this.dropChestAura();
            this.loadChestAura(key);
            return;
        }
        if (this.auraNode && this.auraNode.isValid && this.auraKey === key) {
            this.raiseChestAura();
            return;
        }
        this.dropChestAura();
        try {
            const node = instantiate(prefab);
            node.name = TERRITORY_MONSTER_BOX_AURA.name;
            host.addChild(node);
            node.setPosition(0, 0, 0);
            this.auraNode = node;
            this.auraKey = key;
            this.raiseChestAura();
        } catch (error) {
            console.warn('[TerritoryMonsterBoxPanel] 宝箱光环实例化失败，跳过光环', error);
            this.dropChestAura();
        }
    }

    /** 光环要压在宝箱本体（含 `ChestWhite` 叠层）之上。 */
    private raiseChestAura(): void {
        const node = this.auraNode;
        const host = node?.parent ?? null;
        if (!node || !node.isValid || !host) return;
        node.setSiblingIndex(host.children.length - 1);
    }

    private dropChestAura(): void {
        if (this.auraNode && this.auraNode.isValid) this.auraNode.destroy();
        this.auraNode = null;
        this.auraKey = null;
    }

    /**
     * 浮层开着时，点空白 = 只收浮层，不关弹窗。
     *
     * 常规路径已经由 `infoCatcher` 拦在前面了；这里是兜底：拦截面因故没命中（例如层级被别人
     * 改动、或 `Panel` 被临时隐藏）时，别让玩家点一下空白就把整个巡逻宝箱弹窗收掉。
     */
    protected canCloseOnBlank(): boolean {
        if (!this.monsterInfo?.isOpen) return true;
        this.closeMonsterInfo();
        return false;
    }

    protected onClose(): void {
        // 关闭时上报已收到的结果，跳过即将随弹窗销毁的动画和音效。
        this.closing = true;
        this.upgradeFxHideAt = 0;
        this.dropChestAura();
        this.auraPrefabs = {};
        this.auraLoading = {};
        if (this.upgradeFx && this.upgradeFx.isValid) this.upgradeFx.active = false;
        this.abortRoll();
        this.clearNumberFx();
        this.closeMonsterInfo();
        if (this.chestWhite?.isValid) this.chestWhite.customMaterial = null;
        this.whiteMaskMaterial = null;
        // 通知控制器清除当前详情选择。
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.CloseDetail } });
    }

    override onDestroy(): void {
        if (this.chestWhite?.isValid) this.chestWhite.customMaterial = null;
        this.whiteMaskMaterial = null;
        this.infoCatcher = null;
        super.onDestroy();
    }

    private handleBattle(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.Battle } });
    }

    /** 点击后立即起演，收到结果后再进入收尾。 */
    private handleUpgrade(): void {
        const content = this.content;
        const cellId = content?.cellId ?? 0;
        if (!content || cellId <= 0 || this.roll || content.upgrading) return;
        this.startRoll(content);
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.UpgradeMonsterBox, cellId } });
    }

    /** 同步写入第一帧，让点击反馈尽早出现。 */
    private startRoll(content: ITerritoryMonsterBoxContent): void {
        this.chestBounceStartedAt = 0;
        this.chestSprite.node.setScale(this.chestHomeScale);
        const starIndex = Math.max(0, Math.min(this.starOff.length - 1, Math.floor(content.lv)));
        this.roll = {
            cellId: content.cellId,
            fromSeq: content.upgradeAttempt?.seq ?? 0,
            starIndex,
            startedAt: performance.now(),
            resultAt: null,
            success: null,
            revealed: false,
        };
        this.pendingContent = null;
        this.prepareStarGhost(starIndex);
        this.ensureChestWhite();
        this.syncChestWhite();
        this.renderLevelDots(content);
        this.renderButtons(content);
        this.applyRollPose(this.roll, monsterBoxRollPose({ elapsed: 0, success: null, resultAt: null }));
    }

    /** 上报特效播放结果，失败或特效缺失时由 Model 补足提示。 */
    private notifyRollSettled(): void {
        const roll = this.roll;
        if (!roll || roll.success === null) return;
        const fxPlayed = roll.success ? this.playUpgradeFx() : false;
        EventMgr.instance.emit(TerritoryUiEvent.Intent, {
            intent: { kind: TerritoryIntent.MonsterBoxRollSettled, cellId: roll.cellId, fxPlayed },
        });
        if (this.closing) return;
        void AudioMgr.instance.playSound(
            roll.success ? GAME_AUDIO.upgradeSuccess : GAME_AUDIO.upgradeFailure,
            this.resourceScope,
        );
    }

    private abortRoll(): void {
        this.notifyRollSettled();
        this.roll = null;
        this.pendingContent = null;
        this.chestBounceStartedAt = 0;
        this.chestSprite.node.setScale(this.chestHomeScale);
        this.chestSprite.node.setPosition(0, this.chestHomeY, 0);
        if (this.starGhost?.isValid) this.starGhost.active = false;
        if (this.chestWhiteOpacity?.isValid) this.chestWhiteOpacity.opacity = 0;
        if (this.chestWhite?.node?.isValid) this.chestWhite.node.active = false;
    }

    private finishRoll(): void {
        const wasSuccess = this.roll?.success === true || (this.pendingContent !== null && this.content !== null && this.pendingContent.lv > this.content.lv);
        const content = this.pendingContent ?? this.content;
        // 上报需要当前轮次的格子号，清理播放态前先发送。
        this.notifyRollSettled();
        this.roll = null;
        this.pendingContent = null;
        if (this.starGhost?.isValid) this.starGhost.active = false;
        if (this.chestWhiteOpacity?.isValid) this.chestWhiteOpacity.opacity = 0;
        if (this.chestWhite?.node?.isValid) this.chestWhite.node.active = false;
        if (content) this.renderContent(content);
        if (wasSuccess) this.playChestSuccessBounce();
    }

    private playChestSuccessBounce(): void {
        this.chestBounceStartedAt = performance.now();
        this.chestSprite.node.setScale(this.chestHomeScale);
        this.chestSprite.node.setPosition(0, this.chestHomeY, 0);
    }

    private stepChestSuccessBounce(): void {
        if (this.chestBounceStartedAt <= 0) return;
        const elapsed = (performance.now() - this.chestBounceStartedAt) / 1000;
        const scale = monsterBoxSuccessBounceScaleAt(elapsed);
        this.chestSprite.node.setScale(
            this.chestHomeScale.x * scale.x,
            this.chestHomeScale.y * scale.y,
            this.chestHomeScale.z,
        );
        if (scale.finished) this.chestBounceStartedAt = 0;
    }

    private prepareStarGhost(starIndex: number): void {
        const node = this.starGhost;
        if (!node?.isValid) return;
        const slot = this.starOff[starIndex];
        // 用点亮的星星贴图，让虚影叠在暗槽上时仍可见。
        const frame = this.starOn[starIndex]?.spriteFrame ?? slot?.spriteFrame ?? null;
        if (this.starGhostSprite?.isValid) {
            this.starGhostSprite.spriteFrame = frame;
            const size = slot?.node.getComponent(UITransform);
            const ghostSize = this.starGhostTransform;
            if (size && ghostSize?.isValid) ghostSize.setContentSize(size.width, size.height);
        }
        const position = slot?.node.position;
        if (position) node.setPosition(position.x, position.y, 0);
        node.active = true;
    }

    /** 白层沿用宝箱贴图的 alpha，已预置在 `ChestModel` 下跟随颤动。 */
    private ensureChestWhite(): void {
        const white = this.chestWhite;
        if (!white?.isValid) return;
        if (!this.whiteMaskMaterial) {
            white.customMaterial = null;
            if (white.node?.isValid) white.node.active = false;
            return;
        }
        if (white.node?.isValid) white.node.active = true;
        this.syncChestWhite();
    }

    private syncChestWhite(): void {
        const white = this.chestWhite;
        const parentTransform = this.chestTransform;
        if (!white) return;
        white.spriteFrame = this.chestSprite.spriteFrame;
        white.customMaterial = this.whiteMaskMaterial;
        const transform = this.chestWhiteTransform;
        if (transform && parentTransform) {
            transform.setContentSize(parentTransform.width, parentTransform.height);
        }
        if (this.chestWhiteOpacity && this.roll === null) this.chestWhiteOpacity.opacity = 0;
    }

    private applyRollPose(roll: IMonsterBoxRollPlayback, pose: ITerritoryMonsterBoxRollPose): void {
        const { ghostMinScale, ghostMaxScale, ghostMinOpacity, ghostMaxOpacity } = TERRITORY_MONSTER_BOX_ROLL;
        const ghost = this.starGhost;
        if (ghost && ghost.isValid) {
            const scale = ghostMinScale + (ghostMaxScale - ghostMinScale) * pose.pulse;
            ghost.setScale(scale, scale, 1);
            if (this.starGhostOpacity) {
                this.starGhostOpacity.opacity = Math.round(ghostMinOpacity + (ghostMaxOpacity - ghostMinOpacity) * pose.pulse);
            }
        }
        const chest = this.chestSprite.node;
        chest.setPosition(pose.shakeX, this.chestHomeY + pose.shakeY, 0);
        chest.setScale(
            this.chestHomeScale.x * pose.shakeScale,
            this.chestHomeScale.y * pose.shakeScale,
            this.chestHomeScale.z,
        );
        if (this.chestWhiteOpacity) {
            this.chestWhiteOpacity.opacity = Math.round(255 * pose.whiten);
        }
        // 全白时同步替换本体与叠层贴图，褪白后才露出新等级。
        if (pose.revealing && !roll.revealed) {
            roll.revealed = true;
            const next = this.pendingContent?.chestIcon ?? null;
            if (next) {
                this.chestSprite.spriteFrame = next;
                this.syncChestWhite();
                // 光环跟着本体一起换档，别让 3 级的紫圈套在 4 级金箱上。
                this.syncChestAura(this.pendingContent?.lv ?? 0);
            }
        }
    }
}
