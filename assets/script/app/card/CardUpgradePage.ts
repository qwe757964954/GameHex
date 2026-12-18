import { Button, Color, Label, Node, Prefab, Sprite, SpriteFrame, UIOpacity, UITransform, Widget, _decorator } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { reportGuideComplete } from '../guide/application/GuideEvents';
import { LINEUP_GUIDE_BACK_COND, LINEUP_GUIDE_BACK_FOCUS } from '../guide/model/GuideLineupConfig';
import { GuideFocusAnchor } from '../guide/ui/GuideFocusAnchor';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { formatCritDamageGain } from './CardDetailCritDamage';
import { CardDetailHexSlot, SKILL_UNLOCK_TIP_DELAY } from './CardDetailHexSlot';
import { CardDetailMilestoneRow } from './CardDetailMilestoneRow';
import { type CardDetailMilestone, type CardDetailPresentation, type CardDetailSkillSlot, type CardDetailStatLine, milestoneAnchorIndex } from './CardDetailPresenter';
import { loadSkillIcon, peekSkillIcon } from './CardLineupIcons';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import { type ZCDeckCard, cardCampName, cardClassName, resolveCardCamp, resolveCardClass } from './CardLineupTypes';
import { CardPopupEvent, CardUpgradeIntent } from './CardPopupEvents';
import { CardUpgradePhase, type ICardUpgradeViewState } from './CardPresentations';
import {
    statShineLayersOf,
    statShineSecondsOf,
    statShineVisualOf,
} from './CardStatShine';
import { CARD_THEME_COLORS } from './CardTheme';
import { CardUnitPreview } from './CardUnitPreview';
import { CardUnitPreviewAssets } from './CardUnitPreviewAssets';
import { type ZCUpgradeStatus, upgradeButtonText } from './CardUpgradeCost';

export type { ICardUpgradeOpenData } from './CardPresentations';

const { ccclass, property } = _decorator;

/**
 * 立绘待机预览的归一高度（设计 px）。
 *
 * 取值口径：展示栏里「战力牌顶 → 上排（名字/品质/职业）底」那段可用带的高度 ——
 * 原版 390 对 388.5 的带，缩完 318 对 317.5，脚点距牌顶 12、头顶压过上排底 12.5 也都沿用。
 *
 * 必须与 `CardUpgrade.prefab` 的 `Header/Hero._lscale`（318/390）一起改：
 *   - spine 预览的高度只认这个入参 —— `cardPreviewFactor` 会把宿主（Hero 节点）的缩放
 *     抵消掉，所以单独调节点缩放对 spine 无效；
 *   - 静态立绘（没有待机骨架时的兜底）只认节点缩放，这个入参管不到它。
 * Hero 锚点是 (0.5, 0)（脚底基线），两条路径都绕脚点缩，所以这里写同一个比例就够。
 */
const HERO_PREVIEW_HEIGHT = 318;

/** 同一拍解开多个技能时，「已解锁」提示之间的间隔（秒），别叠成一条。 */
const SKILL_UNLOCK_TIP_GAP = 0.34;

/**
 * 「成功弹窗挡住了解锁演出」的兜底等待（秒）。
 *
 * 正常路径是等成功弹窗关掉、本页 `onReveal` 回来时再放行（2026-12-03 用户：
 * 「升级解锁技能的动画再关闭升级界面后回到卡牌详情再播放」）。但成功弹窗可能
 * 因美术缺失（控制器里 `!chrome.background` 直接 return）根本没弹出来 ——
 * 那样就永远等不到 `onReveal`，演出会被永久压住。这条兜底保证最坏也能自己播。
 */
const SKILL_UNLOCK_HOLD_FALLBACK = 3.0;

/**
 * 成功弹窗关掉后，隔多久才起解锁演出（秒）。
 *
 * `PopupManager` 关弹窗时先播 0.16s 离场淡出，`onReveal` 在淡出**开始**那一帧就回调了。
 * 不留这一拍的话，玩家会同时看到「弹窗在淡出」和「锁在抖」；错开之后读起来才是
 * 「关掉 → 回到详情 → 锁碎掉」。
 */
const SKILL_UNLOCK_REVEAL_DELAY = 0.2;

/**
 * 属性条刷光的贴图（与「升级成功」页同一对：`shine` = 横向中间亮两端透明的白色光带，
 * `glow` = 径向柔光）。两张都在 `main-pages` 包，本页同包 ⇒ 走页面自带的 `assets` 即可。
 */
const STAT_SHINE_FRAME_PATH = 'image/showReward/shine/spriteFrame';
const STAT_SHINE_GLOW_PATH = 'image/showReward/sr_glow/spriteFrame';

/** 光带越出属性条两端的余量（照 `CardUpgradedPage` 的口径）。 */
const STAT_SHINE_BLEED = 16;

/** 一条属性条刷光带：一个父节点带三层同轴子 Sprite（位移写在父节点上，三层不可能不同步）。 */
interface IStatShineLayer {
    readonly sprite: Sprite;
    readonly opacity: UIOpacity;
    readonly alpha: number;
}

interface IStatShineStreak {
    readonly node: Node;
    /** 从「完全在左边界外」扫到「完全在右边界外」的总位移。 */
    readonly travel: number;
    readonly layers: readonly IStatShineLayer[];
}

/** 六维属性的写入器：key → (valueLabel, gainLabel) 的页面字段名。 */
type StatKey = 'hp' | 'attack' | 'buildHp' | 'spawn' | 'range' | 'speed';

/** 卡牌详情视图：渲染外部会话快照，按钮仅派发意图。 */
@ccclass('CardUpgradePage')
export class CardUpgradePage extends PopupBase {
    /** 同次打开中淘汰旧兵种预览；关闭由 PopupBase 释放 resourceScope 使任务失效。 */
    private artRevision = 0;
    private preview: CardUnitPreview | null = null;
    private previewAssets: CardUnitPreviewAssets<Prefab> | null = null;
    private heroKey: string | null = null;
    private hasRenderedStatus = false;
    /**
     * 上一次真的画出来的战力（`战力 12.3K`）与它对应的卡。
     *
     * 战力要读卡表 / 成长表，属于异步取数 ⇒ 打开页面的第一帧 `detail` 还是空的。
     * 以前这一格直接写 `'--'`，于是「切到英雄界面先闪一下 -- 再跳成真值」。
     * 现在**同一张卡**再打开时先铺上一次的值（几乎总是对的：等级没变战力就不变），
     * 换成别的卡才退回中性占位。判据按 cardId 分开，绝不把 A 卡的战力挂到 B 卡上。
     */
    private lastPowerText: string | null = null;
    private lastPowerCardId: string | null = null;
    /** 弹窗预制体在 resources 下的路径（`PopupManager` 用它加载）。 */
    static prefabPath = 'ui/card/CardUpgrade';

    @property({ group: '基本信息', type: Label, tooltip: 'Header/NameLabel：卡牌名（如「椰蛋战士」）' })
    nameLabel: Label = null!;

    @property({ group: '基本信息', type: Sprite, tooltip: 'Header/QualityDiamond：含品质文字的完整切图，按品级换图' })
    qualitySprite: Sprite = null!;

    @property({ group: '基本信息', type: Label, tooltip: 'Header/TagCamp/Label：种族标签字（花果 等）' })
    tagCampLabel: Label = null!;

    @property({ group: '基本信息', type: Node, tooltip: '无阵营的建筑卡隐藏整个阵营标签' })
    campTagRoot: Node = null!;

    @property({ group: '基本信息', type: Label, tooltip: 'Header/TagClass/Label：职业标签字（战士 等）' })
    tagClassLabel: Label = null!;

    @property({ group: '基本信息', type: Sprite, tooltip: 'Header/TagClass：按职业切换带图标的标签底板' })
    tagClassSprite: Sprite = null!;

    @property({ group: '角色展示', type: Sprite, tooltip: 'Header/Hero：角色立绘（cardHead 专属图 / 职业雕像兜底）' })
    heroSprite: Sprite = null!;

    @property({ group: '基本信息', type: Label, tooltip: 'Header/PowerPill/PowerLabel：当前卡牌战力' })
    powerLabel: Label = null!;

    @property({ group: '基本信息', type: Label, tooltip: 'SkillChain/LevelPlate/LevelLabel：等级牌数字' })
    levelBigLabel: Label = null!;

    @property({ group: '技能天赋', type: VirtualScrollView, tooltip: 'SkillChain：原生 ScrollView 驱动的横向虚拟列表' })
    chainScroll: VirtualScrollView = null!;

    @property({ group: '升级操作', type: Label, tooltip: '升级按钮下方的当前等级与目标等级' })
    levelTransitionLabel: Label = null!;

    @property({ group: '技能天赋', type: VirtualScrollView, tooltip: '原生 ScrollView 驱动的技能天赋虚拟列表' })
    milestoneScroll: VirtualScrollView = null!;

    @property({ group: '技能天赋', type: Node, tooltip: 'MilestoneViewport/MilestoneEmpty：一条描述都没有时的占位' })
    milestoneEmpty: Node = null!;

    @property({ group: '技能天赋', type: Label, tooltip: 'MilestoneViewport/MilestoneEmpty/Label：空态文案' })
    milestoneEmptyLabel: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatHp/ValueLabel：兵种血量' })
    statHpValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatHp/GainLabel：兵种血量增量' })
    statHpGain: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatAttack/ValueLabel：攻击力' })
    statAttackValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatAttack/GainLabel：攻击力增量' })
    statAttackGain: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatBuildHp/ValueLabel：建筑血量' })
    statBuildHpValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatBuildHp/GainLabel：建筑血量增量' })
    statBuildHpGain: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatSpawn/ValueLabel：生产时间' })
    statSpawnValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatRange/ValueLabel：攻击范围' })
    statRangeValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatRange/GainLabel：攻击范围增量' })
    statRangeGain: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatSpeed/ValueLabel：移动速度' })
    statSpeedValue: Label = null!;

    @property({ group: '基础属性', type: Label, tooltip: 'StatsPanel/StatSpeed/GainLabel：移动速度增量' })
    statSpeedGain: Label = null!;

    @property({ group: '升级操作', type: Label, tooltip: 'UpgradePanel/Hint：提示（材料不足原因 / 未连接 / 已满级）' })
    hintLabel: Label = null!;

    @property({ group: '升级操作', type: Button, tooltip: 'UpgradePanel/BtnUpgrade 上的 cc.Button（**绑组件不绑节点**）' })
    upgradeButton: Button = null!;

    @property({ group: '升级操作', type: Label, tooltip: 'UpgradePanel/BtnUpgrade/Label：按钮文案' })
    upgradeLabel: Label = null!;

    @property({ group: '升级操作', type: Sprite, tooltip: 'UpgradePanel/BtnUpgrade 上的 cc.Sprite：不可升级时整块置灰' })
    upgradeButtonSprite: Sprite = null!;

    @property({ group: '升级操作', type: Color, tooltip: '升级按钮不可点时的文字颜色（可点时沿用 prefab 里的 Label 颜色）' })
    disabledUpgradeLabelColor: Color = new Color(255, 255, 255, 160);

    @property({ group: '升级材料', type: Label, tooltip: 'UpgradePanel/MatCard/CountLabel：卡牌数量「持有/需要」' })
    matCardCountLabel: Label = null!;

    @property({ group: '升级材料', type: Label, tooltip: 'UpgradePanel/MatCardName：材料卡名（读 cardLevelUp.name，如「豌豆游侠」）' })
    matCardItemLabel: Label = null!;

    @property({ group: '升级材料', type: Sprite, tooltip: '卡牌材料图标，复用消耗物品的 item.icon' })
    matCardIcon: Sprite = null!;

    @property({ group: '升级材料', type: Sprite, tooltip: '经验材料图标，复用通用经验或兵种经验的 item.icon' })
    matExpIcon: Sprite = null!;

    /**
     * 经验材料图标的按钮 —— 点它开「道具信息」弹窗（蓝湖「道具信息」稿）。
     *
     * 必须绑定：`CardUpgrade.prefab` 的 ExpIcon 上挂 cc.Button，缺了就打不开道具信息。
     * 打开的是当前显示的那颗图标对应的道具（通用经验没配图时是兵种经验），
     * 数量用该道具自己的持有数，不是「通用 + 兵种」的合计。
     */
    @property({ group: '升级材料', type: Button, tooltip: 'ExpIcon 上的 cc.Button（**绑组件不绑节点**）' })
    expIconButton: Button = null!;

    @property({ group: '升级材料', type: Label, tooltip: 'UpgradePanel/MatExp/CountLabel：经验数量「合计持有/需要」' })
    matExpCountLabel: Label = null!;

    @property({ group: '升级材料', type: Label, tooltip: 'UpgradePanel/MatExp/ItemLabel：小字，写「通用 16000 + 兵种 16003」' })
    matExpItemLabel: Label = null!;

    @property({ group: '导航按钮', type: Button, tooltip: '左上角返回/CloseBtn 上的 cc.Button（**绑组件不绑节点**）' })
    closeButton: Button = null!;

    @property({ group: '导航按钮', type: Button })
    previousButton: Button = null!;

    @property({ group: '导航按钮', type: Button })
    nextButton: Button = null!;

    /**
     * 「技能」按钮：打开独立的技能面板弹窗（详情页技能链格子也可进入）。
     * 允许为空 —— 没配这个按钮时技能入口就只从技能链格子走。
     */
    @property({ group: '技能天赋', type: Button, tooltip: '可选的技能入口按钮（**绑组件不绑节点**；可留空）' })
    skillButton: Button | null = null;

    @property({ group: '材料状态色', type: Color, tooltip: '材料已满足时的文字颜色（样式放 Inspector，代码不写死）' })
    enoughColor: Color = new Color(104, 218, 59, 255);

    @property({ group: '材料状态色', type: Color, tooltip: '材料不足时的文字颜色' })
    lackColor: Color = new Color(226, 88, 74, 255);

    @property({ group: '材料状态色', type: Color, tooltip: '已满级 / 无配置时的文字颜色' })
    idleColor: Color = new Color(176, 168, 150, 255);

    @property({ group: '材料状态色', type: Color, tooltip: '「升级增加全队暴击伤害」文案的颜色' })
    critColor: Color = new Color(97, 19, 4, 255);

    @property({ group: '技能格', tooltip: '首格激活样式下角标的左偏移；普通态取 prefab 现值' })
    activeBadgeLeft = 75.8;

    private chain: readonly CardDetailSkillSlot[] = [];

    private milestones: readonly CardDetailMilestone[] = [];

    /** 技能格角标普通态左偏移：首次渲染时从 prefab 读取，切回普通态时复用。 */
    private readonly normalBadgeLeft = new Map<Widget, number>();

    /** 升到下一级新增的全队暴击伤害（百分点）；0 = 不显示那条文案。 */
    private critDamageGain = 0;

    /** 描述栏当前落点与卡牌身份，用来判断「要不要重新滚」，避免刷新时把阅读位置顶掉。 */
    private renderedCardId = '';
    get guideCardId(): string { return this.hasRenderedStatus ? this.renderedCardId : ''; }

    /**
     * 当前这张卡在 `pvpCard` 里的名字。
     *
     * 材料位优先读 `cardLevelUp.name`（表里按 pvpCard 对齐过的名字）；转表产物**有可能没有这一列**
     * （2026-11-26 那版 `cardLevelUp` 就丢了 `name`），那时退回这个 —— 再退回通用文案「卡牌」。
     */
    private renderedCardName = '';
    private milestoneKey = '';

    /**
     * 技能解锁演出要的三份状态（2026-11-27 用户：「升级成功返回详情后，满足解锁条件时播动画」）。
     *
     * `lockedSkillIds` 记的是**上一次渲染时还锁着**的技能；同一张卡再刷新时如果某个技能
     * 从锁着变成解锁，就是「刚解锁」⇒ 播 ①②（锁消失 + 图标点亮），再排 ③ 的提示。
     * 换卡 / 首次打开只记录不播：玩家没见过那把锁，凭空弹「已解锁」反而莫名其妙。
     */
    private readonly lockedSkillIds = new Set<number>();
    private lockedCardId = '';
    /** 已判定「刚解锁」但格子还没被虚拟列表建出来的技能，等 `renderHexSlot` 认领。 */
    private readonly pendingSkillUnlock = new Set<number>();
    /**
     * 升级成功弹窗马上要盖上来 ⇒ 解锁演出这一拍只登记、不播。
     *
     * 升级成功弹窗是**盖在本页上面**的：演出要是在弹窗打开前起播（刷新详情那一拍），
     * 等玩家关掉弹窗回到详情页时早就播完了，只能看到一把已经消失的锁。
     * 所以控制器在刷新前先把闸门关上，等本页 `onReveal`（弹窗关掉、重新露出）再放行。
     */
    private unlockHeld = false;
    /** 被成功弹窗挡住、还没播的「刚解锁」技能，等回到详情页再认领。 */
    private readonly heldSkillUnlock = new Set<number>();
    /**
     * 每一格当前贴的技能名。
     *
     * 图标是按名异步取的：回包时用它认领 —— 虚拟列表把同一格复用给另一个技能后，
     * 上一格的图到货了也不能贴上去（否则会看到「技能名是 B、图标还是 A」）。
     */
    private readonly skillIconOf = new WeakMap<CardDetailHexSlot, string>();
    /** 本次刷新里已经排了几条解锁提示（同一拍解开两个技能时错开，别叠成一条）。 */
    private skillUnlockTipCount = 0;

    /** 经验材料图标当前显示的是哪件道具、持有多少（点图标开「道具信息」用）。 */
    private expItemId = 0;
    private expItemOwned = 0;

    /** 按钮可点时的文字颜色（开机时从 prefab 的 Label 上取，代码不写死）。 */
    private upgradeLabelColor: Color = null!;

    /** 六维属性 Label 的映射缓存，避免 renderDetail 时高频分配 Map 垃圾。 */
    private statValuesMap!: ReadonlyMap<StatKey, Label>;
    private statGainsMap!: ReadonlyMap<StatKey, Label>;

    // ---- 属性条刷光（2026-11-30）----
    /** 六条属性条各自那束光（按六维顺序：血量 / 攻击 / 建筑血量 / 生产 / 射程 / 移速）。 */
    private readonly statShines: IStatShineStreak[] = [];
    private statShineFrames: { readonly shine: SpriteFrame; readonly glow: SpriteFrame | null } | null = null;
    /** 上一帧的「卡 + 等级」：只有它变了才重扫，避免每帧刷新都把刷光重放一遍。 */
    private statShineKey = '';
    private statShinePlaying = false;
    private statShineStartedAt = 0;
    private statShineElapsed = 0;
    /** 升级后的新数值：从「等级涨了」那一拍起夹住，刷光扫完才写进六个框。 */
    private pendingStatSwap: readonly CardDetailStatLine[] | null = null;
    /** 「这一轮是升级」的闩：等级涨了置位，换数 / 换卡 / 关窗复位。 */
    private statSwapArmed = false;
    /** 上一次画出去的等级：和当前等级一比就知道这一拍是升级还是普通刷新。 */
    private renderedLevel = 0;

    protected onInit(): void {
        this.statValuesMap = new Map<StatKey, Label>([
            ['hp', this.statHpValue],
            ['attack', this.statAttackValue],
            ['buildHp', this.statBuildHpValue],
            ['spawn', this.statSpawnValue],
            ['range', this.statRangeValue],
            ['speed', this.statSpeedValue],
        ]);
        this.statGainsMap = new Map<StatKey, Label>([
            ['hp', this.statHpGain],
            ['attack', this.statAttackGain],
            ['buildHp', this.statBuildHpGain],
            ['range', this.statRangeGain],
            ['speed', this.statSpeedGain],
        ]);

        this.upgradeLabelColor = this.upgradeLabel.color.clone();
        this.upgradeLabel.string = upgradeButtonText(1, false);
        //  打开瞬间的初始文案由 render 按真实等级覆盖。
        //  按「1 级」写，于是仍然是「升级」；走同一个函数是为了让按钮文案只有一个来源。
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        // 解锁分裂菇引导（`11-3`，§232）的挖孔目标：返回按钮锚点运行时挂上，key 与 guideStep.focusNode 同源。
        const backAnchor = this.closeButton.node.getComponent(GuideFocusAnchor) ?? this.closeButton.node.addComponent(GuideFocusAnchor);
        backAnchor.key = LINEUP_GUIDE_BACK_FOCUS;
        backAnchor.shownAt = Date.now();
        this.previousButton.node.on(Button.EventType.CLICK, this.onPreviousClick, this);
        this.nextButton.node.on(Button.EventType.CLICK, this.onNextClick, this);
        this.upgradeButton.node.on(Button.EventType.CLICK, this.onUpgradeClick, this);
        this.skillButton?.node.on(Button.EventType.CLICK, this.onSkillClick, this);
        this.expIconButton.node.on(Button.EventType.CLICK, this.onExpIconClick, this);

        this.chainScroll.renderItemFn = (node, index) => {
            this.renderHexSlot(node.getComponent(CardDetailHexSlot), this.chain[index] ?? null, index);
        };
        this.chainScroll.onItemInitFn = node => {
            node.on(Button.EventType.CLICK, this.onHexClick, this);
        };
        this.milestoneScroll.getItemTypeIndexFn = () => 0;
        this.milestoneScroll.renderItemFn = (node, index) => {
            node.getComponent(CardDetailMilestoneRow).render(this.milestones[index]);
        };
        //  空态文案与其它界面文案同源，预制体里的只是编辑器占位。
        this.milestoneEmptyLabel.string = CARD_LINEUP_TEXTS.detailMilestoneEmpty;

    }

    protected onOpen(): void {
        this.hasRenderedStatus = false;
        this.renderedCardId = '';
        //  上一轮弹窗可能带着「还没播的解锁演出」一起关掉了（成功弹窗没弹出来、
        //  玩家又把详情页关了），重开时不能把上一张卡的待播清单带进来。
        this.unlockHeld = false;
        this.heldSkillUnlock.clear();
        this.unschedule(this.releaseSkillUnlocks);
        this.previousButton.interactable = false;
        this.nextButton.interactable = false;
        this.setUpgradeEnabled(false);
        this.heroSprite.spriteFrame = null;
        this.qualitySprite.spriteFrame = null;
        this.tagClassSprite.spriteFrame = null;
        this.resetStatShine();
        void this.prepareStatShine();
    }

    private readonly onSkillClick = (): void => {
        this.openSkill(this.chain.find(slot => !slot.empty && slot.skillId > 0)?.skillId ?? 0);
    };

    private readonly onHexClick = (slot: CardDetailHexSlot): void => {
        this.openSkill(slot.skillId);
    };

    private openSkill(skillId: number): void {
        EventMgr.instance.emit(CardPopupEvent.UpgradeIntent, { kind: CardUpgradeIntent.Skills, skillId });
    }

    /**
     * 点经验材料图标 → 开「道具信息」弹窗（蓝湖「道具信息」稿）。
     *
     * `render` 同步应用图标和 `expItemId`（它是这一趟图标画的那件道具）；
     * 图标还没铺出来时不响应，避免拿上一张卡的经验道具去开详情。
     */
    private readonly onExpIconClick = (): void => {
        if (this.expItemId <= 0) return;
        void ItemInfoPage.open({
            userData: { resId: this.expItemId, number: this.expItemOwned },
            layer: this.popupLayer,
        });
    };

    private readonly onPreviousClick = (): void => {
        EventMgr.instance.emit(CardPopupEvent.UpgradeIntent, { kind: CardUpgradeIntent.Previous });
    };

    private readonly onNextClick = (): void => {
        EventMgr.instance.emit(CardPopupEvent.UpgradeIntent, { kind: CardUpgradeIntent.Next });
    };

    /** 唯一的写 UI 入口：头部 + 详情区 + 升级状态。 */
    render(data: ICardUpgradeViewState): void {
        const cardId = String(data.cardId ?? '');
        if (cardId === this.renderedCardId) {
            // 同一张卡等级涨了 ⇒ 这是一次升级：新数值先夹住，等刷光扫完再换。
            if (data.level > this.renderedLevel) this.statSwapArmed = true;
        } else {
            // 换卡：上一张卡夹住的待换数值作废，绝不能落到新卡身上。
            this.pendingStatSwap = null;
            this.statSwapArmed = false;
        }
        this.renderedCardId = cardId;
        this.renderedLevel = data.level;
        this.skillUnlockTipCount = 0;
        this.renderHeader(data);
        this.levelBigLabel.string = String(data.level);
        this.levelTransitionLabel.string = `${CARD_LINEUP_TEXTS.detailTabLevel} ${data.level}`;
        const navigating = data.phase !== CardUpgradePhase.Loading && data.phase !== CardUpgradePhase.Submitting;
        this.previousButton.interactable = navigating;
        this.nextButton.interactable = navigating;
        // 夹住的那份一旦在，后续任何刷新（材料回包、状态重发）都不许抢先写数字。
        // 详情还在路上时也要继续压着（否则先闪一排 `--`）；真的取不到就不再压 ——
        // 等级已经涨了、数字一直停在旧档，比退回占位更容易被当成「升级没生效」。
        const awaitingDetail = data.phase === CardUpgradePhase.Loading || data.phase === CardUpgradePhase.Submitting;
        const holdStats = this.statSwapArmed
            && (data.detail !== null || this.pendingStatSwap !== null || awaitingDetail);
        if (holdStats && data.detail) this.pendingStatSwap = data.detail.stats;
        this.renderDetail(data.detail, holdStats);
        const key = `${data.cardId}:${data.level}`;
        if (this.unlockHeld) {
            // 成功弹窗还盖在上面：只记下这一档，回场（`onReveal` 放行）时才起扫。
            this.statShineKey = key;
        } else if (data.detail) {
            // 详情还没到（升级确认那一拍 `confirm()` 把它清空了）不起扫：扫一排 `--` 没有意义。
            this.startStatShine(key);
            // 已经记过档却没真的扫起来（贴图晚到、或上一拍只有等级没有详情）⇒ 补一次：
            // 数字还夹在旧值上，光不扫就永远换不出去。
            if (this.pendingStatSwap && !this.statShinePlaying) this.beginStatShine();
        }
        if (data.status) {
            this.renderStatus(data.status, data.phase);
            const { card, exp } = data.materials;
            this.matCardIcon.spriteFrame = card?.frame ?? null;
            this.matExpIcon.spriteFrame = exp?.frame ?? null;
            this.expItemId = exp ? Number(exp.itemId) : 0;
            this.expItemOwned = exp?.owned ?? 0;
            this.hasRenderedStatus = true;
            return;
        }
        this.setUpgradeEnabled(false);
        //  提交中按钮文案保持常态（「升级」/「解锁」）：进行中的状态提示由通用 loading 全屏承担。
        this.upgradeLabel.string = upgradeButtonText(data.level, false);
        if (this.hasRenderedStatus && data.phase === CardUpgradePhase.Loading) return;
        this.matCardCountLabel.string = '';
        this.matCardItemLabel.string = '';
        this.matExpCountLabel.string = '';
        this.matExpItemLabel.string = '';
        this.matCardIcon.spriteFrame = null;
        this.matExpIcon.spriteFrame = null;
        // 图标一起收掉 ⇒ 「点开哪件道具」也一起作废（否则会拿上一张卡的经验道具开详情）。
        this.expItemId = 0;
        this.expItemOwned = 0;
        this.matCardCountLabel.color = this.idleColor;
        this.matExpCountLabel.color = this.idleColor;
        this.hintLabel.color = this.lackColor;
        this.hintLabel.string = data.phase === CardUpgradePhase.Failed ? CARD_LINEUP_TEXTS.upgradeFailed : '';
    }

    /** 弹窗仍打开且节点尚未销毁。 */
    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    // 头部：名字、品质、种族职业、立绘、战力。

    private renderHeader(data: ICardUpgradeViewState): void {
        const card = data.data.card;
        this.nameLabel.string = card?.name ?? data.cardId;
        this.renderedCardName = card?.name ?? '';
        if (card) {
            const lineup = data.lineup;
            const camp = lineup ? resolveCardCamp(card) : null;
            this.campTagRoot.active = camp !== null;
            if (camp && lineup) this.tagCampLabel.string = cardCampName(camp, lineup);
            this.tagClassLabel.string = lineup ? cardClassName(resolveCardClass(card), lineup) : '';
        } else {
            this.campTagRoot.active = false;
            this.tagClassLabel.string = '';
        }
        this.powerLabel.string = this.powerTextFor(data);
        this.qualitySprite.spriteFrame = data.art?.diamond ?? null;
        this.tagClassSprite.spriteFrame = data.art?.classTag ?? null;
        this.renderHero(card, data.art?.hero ?? null);
    }

    /**
     * 战力胶囊的文案：新值优先，其次「同一张卡上一次的真值」，最后才是中性占位。
     *
     * 三个分支的来源与理由见 `lastPowerText` 的注释。占位用 `战力 —`（prefab 里也是这个），
     * 不再用 `--`：`--` 看起来像负号，`—` 才是「还不知道」。
     */
    private powerTextFor(data: ICardUpgradeViewState): string {
        const cardId = data.cardId;
        const fresh = data.detail?.powerText;
        if (fresh) {
            this.lastPowerText = fresh;
            this.lastPowerCardId = cardId;
            return fresh;
        }
        // 取数还没回来：同一张卡就沿用上一次的值（等级没变 ⇒ 战力没变，不会骗人）。
        if (this.lastPowerText && this.lastPowerCardId === cardId) return this.lastPowerText;
        return '战力 —';
    }

    /** 优先展示对应兵种的循环待机，缺少模型或 idle 时保留原立绘。 */
    private renderHero(card: ZCDeckCard | null, hero: SpriteFrame | null): void {
        const key = card ? `${card.id}|${card.rarity}|${card.unitId}|${card.unitPrefabPath}` : null;
        if (key !== null && key === this.heroKey) return;
        this.heroKey = key;
        const scope = this.resourceScope;
        const revision = ++this.artRevision;
        this.preview?.clear();
        this.heroSprite.spriteFrame = hero;
        if (!card) {
            return;
        }
        if (!this.previewAssets) {
            const assets = this.assets;
            this.previewAssets = new CardUnitPreviewAssets((path) => assets.load(path, Prefab));
        }
        void this.previewAssets.load(card).then(prefab => {
            if (scope.disposed || !this.alive || revision !== this.artRevision) return;
            if (!this.preview) {
                const preview = new CardUnitPreview(this.heroSprite, HERO_PREVIEW_HEIGHT);
                this.preview = preview;
                scope.defer(() => { preview.clear(); });
            }
            this.preview.show(prefab);
        }).catch(error => { if (!scope.disposed && this.alive) console.error('[CardUpgradePage] 待机预览加载失败', error); });
    }

    // 详情区：六维、技能链、里程碑。

    // ============================================================
    // 属性条刷光（2026-11-30）
    // ============================================================
    //
    // 样式与节奏全部来自「升级成功」页那套（`SLOT_BEAM_LAYERS` + `shineSweepAt` / `shineOpacityAt`），
    // 本页只多做一件事：**六条错峰**，一条条往下点亮，不是整块面板亮一下。

    /** 关窗 / 重开时把上一轮的光带拆掉（贴图随资源作用域释放，留着就是「帧已销毁」的僵尸）。 */
    private resetStatShine(): void {
        for (const streak of this.statShines) {
            if (streak.node.isValid) streak.node.destroy();
        }
        this.statShines.length = 0;
        this.statShineFrames = null;
        this.statShineKey = '';
        this.statShinePlaying = false;
        this.statShineElapsed = 0;
        //  上一轮没扫完的「待换数值」一起作废：重开时数据会重新铺。
        this.pendingStatSwap = null;
        this.statSwapArmed = false;
        this.renderedLevel = 0;
    }

    /**
     * 拿两张刷光贴图（`glow` 拿不到就退回纯白带：渐变降级成单色，但刷光本身不能消失）。
     *
     * 贴图到位之后要**补一次**：首帧 `render` 早于图片加载完，光带那时还建不出来。
     */
    private async prepareStatShine(): Promise<void> {
        const scope = this.resourceScope;
        try {
            const shine = await this.assets.load(STAT_SHINE_FRAME_PATH, SpriteFrame);
            const glow = await this.assets.load(STAT_SHINE_GLOW_PATH, SpriteFrame).catch(() => null);
            if (scope.disposed || !this.alive) return;
            this.statShineFrames = { shine, glow };
            this.ensureStatShines();
            //  成功弹窗还盖着时不许补扫：那样光会连着数字一起换在弹窗底下，玩家什么都看不到。
            if (this.statShineKey && !this.unlockHeld) this.beginStatShine();
        } catch (error) {
            if (!scope.disposed) console.warn('[CardUpgradePage] 属性条刷光贴图加载失败，跳过刷光', error);
            //  没有光也不能把数字一直压在旧值上。
            this.applyPendingStatSwap();
        }
    }

    /** 六条属性条各建一束光（幂等；贴图没到就什么都不建）。 */
    private ensureStatShines(): void {
        const frames = this.statShineFrames;
        if (!frames || this.statShines.length > 0) return;
        for (const label of this.statValuesMap.values()) {
            const streak = this.createStatShine(label?.node?.parent, frames);
            if (streak) this.statShines.push(streak);
        }
    }

    /**
     * 在一条属性条里建一条光带。
     *
     * 插在**行节点内部的下标 0**：属性行的底图就是行节点自己的 `cc.Sprite`，子节点天然画在它上面；
     * 插 0 位 ⇒ 压在底色上、又被数值文字盖住（刷光是「扫过」，糊住数字就没意义了）。
     */
    private createStatShine(
        row: Node | null,
        frames: { readonly shine: SpriteFrame; readonly glow: SpriteFrame | null },
    ): IStatShineStreak | null {
        const transform = row?.getComponent(UITransform);
        if (!row || !row.isValid || !transform) return null;
        const specs = statShineLayersOf(transform.width, transform.height);
        try {
            const node = new Node('StatShine');
            node.layer = row.layer;
            node.addComponent(UITransform);
            const layers: IStatShineLayer[] = [];
            const layerColor = CARD_THEME_COLORS.normal.clone();
            for (const spec of specs) {
                const frame = spec.frame === 'glow' ? (frames.glow ?? frames.shine) : frames.shine;
                if (!frame || !frame.isValid) continue;
                const layerNode = new Node(spec.frame);
                layerNode.layer = row.layer;
                const layerTransform = layerNode.addComponent(UITransform);
                const sprite = layerNode.addComponent(Sprite);
                sprite.spriteFrame = frame;
                // CUSTOM：TRIMMED 会跟着帧自带的裁剪尺寸走，光带宽度就不可控了。
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                sprite.type = Sprite.Type.SIMPLE;
                layerTransform.setContentSize(spec.width, spec.height === 'area' ? transform.height : spec.height);
                layerColor.set(spec.rgb[0], spec.rgb[1], spec.rgb[2], Math.round(255 * spec.alpha));
                sprite.color = layerColor;
                const opacity = layerNode.addComponent(UIOpacity);
                opacity.opacity = 0;
                layerNode.setParent(node);
                layerNode.setPosition(0, 0, 0);
                layers.push({ sprite, opacity, alpha: spec.alpha });
            }
            if (layers.length === 0) {
                node.destroy();
                return null;
            }
            row.insertChild(node, 0);
            node.setPosition(0, 0, 0);
            // 行程按**最宽那层**算：窄层要跟着宽层一起进出，否则两端会看到内层先出现。
            const widest = specs.reduce((widestWidth, spec) => Math.max(widestWidth, spec.width), 0);
            return { node, travel: transform.width + widest + STAT_SHINE_BLEED * 2, layers };
        } catch (error) {
            console.warn('[CardUpgradePage] 属性条刷光创建失败，跳过刷光', error);
            return null;
        }
    }

    /** 换卡 / 换档才起手（同一个 key 期间不动，避免每次状态刷新都重放）。 */
    private startStatShine(key: string): void {
        if (key === this.statShineKey) return;
        this.statShineKey = key;
        this.beginStatShine();
    }

    private beginStatShine(): void {
        this.ensureStatShines();
        if (this.statShines.length === 0) {
            //  贴图还没到 ⇒ 等 `prepareStatShine` 补扫；条真建不出来 ⇒ 别把数字永久压在旧值上。
            if (this.statShineFrames) this.applyPendingStatSwap();
            return;
        }
        this.statShineStartedAt = performance.now();
        this.statShineElapsed = 0;
        this.statShinePlaying = true;
        this.applyStatShine();
    }

    /** 按当前时钟写六条光带（幂等）；返回是否已全部扫完。 */
    private applyStatShine(): boolean {
        let done = true;
        for (let index = 0; index < this.statShines.length; index++) {
            const streak = this.statShines[index];
            if (!streak.node.isValid) continue;
            const visual = statShineVisualOf(this.statShineElapsed, index);
            if (!visual.done) done = false;
            streak.node.setPosition(-streak.travel / 2 + streak.travel * visual.sweep, 0, 0);
            for (const layer of streak.layers) {
                if (!layer.sprite.isValid || !layer.opacity.isValid) continue;
                layer.opacity.opacity = Math.round(255 * visual.opacity);
            }
        }
        return done;
    }

    /**
     * 把升级后的新数值写进六个属性框 —— **刷光扫完那一拍**才调。
     *
     * 2026-12-03 用户：「属性框也需要播放刷光特效，刷光，再刷新新的 UI 数字」。
     * 反过来的顺序（先换数字再扫光）读起来就是「数字自己跳了一下，光在后面追」。
     * 闩一律复位：即使这次没夹住数值，也不能让下一拍继续压着。
     */
    private applyPendingStatSwap(): void {
        const stats = this.pendingStatSwap;
        this.pendingStatSwap = null;
        this.statSwapArmed = false;
        if (!stats) return;
        const values = this.statValueLabels();
        const gains = this.statGainLabels();
        for (const line of stats) {
            const valueLabel = values.get(line.key);
            if (valueLabel) valueLabel.string = line.value;
            const gainLabel = gains.get(line.key);
            if (gainLabel) gainLabel.string = line.gain;
        }
    }

    /** 刷光只在演出的那 0.9 秒里跑；跑完就停更（不在常态 update 里做算术）。 */
    protected update(): void {
        if (!this.statShinePlaying) return;
        this.statShineElapsed = (performance.now() - this.statShineStartedAt) / 1000;
        this.applyStatShine();
        if (this.statShineElapsed >= statShineSecondsOf(this.statShines.length)) {
            this.statShinePlaying = false;
            //  光扫完这一拍才换数字：整段演出期间框里一直是升级前的旧值。
            this.applyPendingStatSwap();
        }
    }

    /**
     * 铺六维属性 / 技能链 / 里程碑。
     *
     * `deferStats` = 这一拍只换技能链与里程碑，**六个属性框留着旧值**：
     * 升级回场要先让光扫过旧数字，扫完才换新的（{@link applyPendingStatSwap}）。
     */
    private renderDetail(detail: CardDetailPresentation | null, deferStats = false): void {
        if (!detail) {
            if (!deferStats) {
                for (const label of this.statValueLabels().values()) label.string = '--';
                for (const label of this.statGainLabels().values()) label.string = '';
            }
            this.levelBigLabel.string = this.levelBigLabel.string || '0';
            this.renderChain([]);
            this.renderMilestones([]);
            //  还停在「详情没到」（加载中 / 无数据）时不算「没有描述」，占位条要真有详情才可能出现。
            this.milestoneEmpty.active = false;
            this.critDamageGain = 0;
            return;
        }
        if (!deferStats) {
            const values = this.statValueLabels();
            const gains = this.statGainLabels();
            for (const line of detail.stats) {
                const valueLabel = values.get(line.key);
                if (valueLabel) valueLabel.string = line.value;
                const gainLabel = gains.get(line.key);
                if (gainLabel) gainLabel.string = line.gain;
            }
        }
        this.renderChain(detail.chain);
        this.renderMilestones(detail.milestones);
        this.critDamageGain = Math.max(0, Number(detail.critDamageGain) || 0);
    }

    private renderChain(chain: readonly CardDetailSkillSlot[]): void {
        this.trackSkillUnlocks(chain);
        this.chain = chain;
        this.chainScroll.refreshList(chain.length);
    }

    /**
     * 比对上一帧的锁定态，挑出「刚解锁」的技能丢给 `pendingSkillUnlock`。
     *
     * 只看同一张卡内部的差异：`renderedCardId` 变了说明是换卡（或首次打开），
     * 这一趟只把当前锁定态记下来，不判「刚解锁」。
     */
    private trackSkillUnlocks(chain: readonly CardDetailSkillSlot[]): void {
        const fresh = this.renderedCardId !== this.lockedCardId;
        if (fresh) {
            this.lockedCardId = this.renderedCardId;
            this.lockedSkillIds.clear();
            this.pendingSkillUnlock.clear();
            //  换卡 ⇒ 上一张卡的待播清单作废（技能 id 对不上，留着也不会误播，但会一直占着）。
            this.heldSkillUnlock.clear();
        }
        for (const slot of chain) {
            if (slot.empty || slot.skillId <= 0) continue;
            if (!slot.unlocked) {
                this.lockedSkillIds.add(slot.skillId);
                continue;
            }
            // 上一次锁着、这一次解锁 ⇒ 刚解锁（只在同一张卡里成立）
            if (!fresh && this.lockedSkillIds.delete(slot.skillId)) this.pendingSkillUnlock.add(slot.skillId);
        }
    }

    /**
     * 描述栏：全部技能档都进列表，只把打开时的落点放到「最新解锁那一档」。
     *
     * 只有落点或行数变了才滚 —— 同一张卡刷新（升级回包、状态刷两次）保持玩家当前阅读位置。
     * 一条都没有（技能描述整块未配）时显示占位条，而不是留一片空白。
     */
    private renderMilestones(milestones: readonly CardDetailMilestone[]): void {
        this.milestones = milestones;
        this.milestoneScroll.refreshList(milestones.length);
        this.milestoneEmpty.active = milestones.length === 0;
        const anchor = milestoneAnchorIndex(milestones);
        const key = `${this.renderedCardId}|${anchor}|${milestones.length}`;
        if (key === this.milestoneKey) return;
        this.milestoneKey = key;
        this.milestoneScroll.scrollToIndex(anchor);
    }

    private renderHexSlot(slot: CardDetailHexSlot, data: CardDetailSkillSlot | null, index: number): void {
        const texts = CARD_LINEUP_TEXTS;
        const configured = !!data && !data.empty;
        const nextSkillId = configured ? data.skillId : 0;
        // 解锁演出期间整格交给动画：这里照常写会把锁按「已解锁」直接藏掉，演出就看不见了。
        // 换格 / 换卡时 `isPlayingUnlock` 自己会收掉演出并返回 false，不会把新内容卡住。
        if (slot.isPlayingUnlock(nextSkillId)) return;
        slot.skillId = nextSkillId;
        const unlocked = configured && data.unlocked;
        // 角标数字是技能阶数（`data.tier`），不是解锁等级；未解锁 / 占位格不挂角标。
        const showBadge = unlocked && data.tier > 0;
        const activeStyle = index === 1;
        slot.namePlate.spriteFrame = activeStyle ? slot.activeNamePlateFrame : slot.normalNamePlateFrame;
        slot.namePlateTransform.setContentSize(activeStyle ? 68 : 72, activeStyle ? 31 : 35);
        const badgeSize = activeStyle ? 32.4 : 36;
        slot.badgeTransform.setContentSize(badgeSize, badgeSize);
        const normalLeft = this.normalBadgeLeft.get(slot.badgeWidget) ?? slot.badgeWidget.left;
        this.normalBadgeLeft.set(slot.badgeWidget, normalLeft);
        slot.badgeWidget.left = activeStyle ? this.activeBadgeLeft : normalLeft;
        slot.badgeWidget.updateAlignment();
        slot.interactable = configured;
        // 技能图标按技能名换图（同名图已烘好六边形遮罩，节点尺寸与位置沿用 prefab）。
        this.renderSkillIcon(slot, configured ? data.name : '');
        slot.skillArt.node.active = true;
        slot.lockRoot.active = !unlocked;
        slot.namePlate.node.active = unlocked;
        slot.nameTransform.width = unlocked ? (index === 1 ? 60 : 64) : 114;
        slot.nameLabel.string = !configured ? texts.detailChainLocked : unlocked
            ? data.name || texts.detailChainLocked
            : `${data.unlockLevel}${texts.detailLevelSuffix}${texts.upgradeUnlock}`;
        slot.nameLabel.color = unlocked ? slot.unlockedColor : this.idleColor;
        if (slot.badgeSprite) slot.badgeSprite.node.active = showBadge;
        if (slot.badgeLabel) slot.badgeLabel.string = showBadge ? String(data.tier) : '';
        // 数据先画成「已解锁」，再让演出把锁重新亮出来播一遍消失（`playUnlock` 会自己把锁打开）。
        //  「刚解锁」有两个来源：本拍刚判定出来的（`pendingSkillUnlock`），以及上一拍被成功
        //  弹窗挡住、现在才放行的（`heldSkillUnlock`）—— 两者都先取出来，再从闸门决定播不播。
        const justUnlocked = this.pendingSkillUnlock.delete(nextSkillId);
        const heldUnlock = this.heldSkillUnlock.delete(nextSkillId);
        if (configured && unlocked && (justUnlocked || heldUnlock)) {
            if (this.unlockHeld) {
                // 成功弹窗马上要盖上来：这一拍只登记，等弹窗关掉、回到详情页再播。
                this.heldSkillUnlock.add(nextSkillId);
            } else {
                slot.playUnlock(nextSkillId);
                this.queueSkillUnlockTip(data.name);
            }
        }
    }

    /**
     * 排一条「<技能名>已解锁」。
     *
     * 走 `scheduleOnce` 而不是立刻弹：提示要落在「锁淡完、图标亮到顶」那一拍，
     * 跟演出同帧弹就是三件事一起炸。一次升级同时解开两个技能时按 `SKILL_UNLOCK_TIP_GAP` 错开。
     */
    private queueSkillUnlockTip(name: string): void {
        const text = `${name || CARD_LINEUP_TEXTS.detailChainLocked}${CARD_LINEUP_TEXTS.skillUnlocked}`;
        const delay = SKILL_UNLOCK_TIP_DELAY + this.skillUnlockTipCount * SKILL_UNLOCK_TIP_GAP;
        this.skillUnlockTipCount += 1;
        this.scheduleOnce(() => { FW.showTip(text); }, delay);
    }

    /**
     * 按技能名给这一格换图标（`icons/skillArt/<技能名>`，六边形遮罩已烘进图里）。
     *
     * 空占位格不贴图：`skillArt` 节点照旧常开（格子底由 `hexSprite` 画），只清 `spriteFrame`，
     * 不留同一格复用过来的旧图。同名图命中会话缓存就直接换；没命中走异步，回包按名字认领。
     */
    private renderSkillIcon(slot: CardDetailHexSlot, name: string): void {
        if (!name) {
            this.skillIconOf.delete(slot);
            slot.skillArt.spriteFrame = null;
            return;
        }
        this.skillIconOf.set(slot, name);
        const cached = peekSkillIcon(name);
        if (cached) {
            slot.skillArt.spriteFrame = cached;
            return;
        }
        void loadSkillIcon(name).then((frame) => {
            if (!this.isValid) return;
            if (this.skillIconOf.get(slot) !== name) return;
            // 取不到就留空，别让同一格上「上一张技能」的图顶在这（同名图缺图时宁可空着）。
            slot.skillArt.spriteFrame = frame;
        });
    }

    private statValueLabels(): ReadonlyMap<StatKey, Label> {
        return this.statValuesMap;
    }

    private statGainLabels(): ReadonlyMap<StatKey, Label> {
        return this.statGainsMap;
    }

    // 固定底栏：升级判定与提示语义保持不变。

    /** 把判定结果铺到升级面板（这是升级侧唯一的写 UI 入口）。 */
    private renderStatus(status: ZCUpgradeStatus, phase: CardUpgradePhase): void {
        const texts = CARD_LINEUP_TEXTS;
        const cardRow = status.requirements.find(row => row.key === 'card');
        this.levelTransitionLabel.string = status.maxed
            ? texts.upgradeMaxed
            : `${texts.detailTabLevel} ${status.level}${texts.upgradeLevelArrow}${status.targetLevel}`;

        // ---- 两行材料 ----
        //  角色按 `key` 取，不靠 `requirements` 的数组顺序：少一行或将来加行都不会把卡牌 / 经验串位。
        const expRow = status.requirements.find(row => row.key === 'exp');
        if (cardRow) {
            this.matCardCountLabel.string = `${cardRow.owned}${texts.progressSeparator}${cardRow.need}`;
            this.matCardCountLabel.color = cardRow.enough ? this.enoughColor : this.lackColor;
            // 卡牌名读 `cardLevelUp.name`（表里已按 pvpCard 对齐）；转表产物没这一列时退回当前卡名，
            // 最后才是通用文案 —— 直接写通用文案会让每一张卡的材料位都叫「卡牌」。
            this.matCardItemLabel.string = cardRow.name || this.renderedCardName || texts.upgradeCardRow;
        } else {
            this.matCardCountLabel.string = `${texts.progressSeparator}${texts.progressSeparator}`;
            this.matCardCountLabel.color = this.idleColor;
            this.matCardItemLabel.string = '';
        }
        if (expRow) {
            this.matExpCountLabel.string = `${expRow.owned}${texts.progressSeparator}${expRow.need}`;
            this.matExpCountLabel.color = expRow.enough ? this.enoughColor : this.lackColor;
            // 经验是「通用 + 兵种」合计 —— 把拆分写在下面，否则玩家看不懂这个和是怎么来的。
            this.matExpItemLabel.string =
                `${texts.upgradeExpDetail} ${status.generalExpOwned}` +
                `${texts.upgradeExpDetailJoin}${status.armyExpOwned}`;
        } else {
            this.matExpCountLabel.string = `${texts.progressSeparator}${texts.progressSeparator}`;
            this.matExpCountLabel.color = this.idleColor;
            this.matExpItemLabel.string = '';
        }

        // ---- 按钮与提示 ----
        if (!status.configured) {
            this.hintLabel.string = texts.upgradeNoConfig;
            this.hintLabel.color = this.idleColor;
            this.upgradeLabel.string = upgradeButtonText(status.level, false);
            this.setUpgradeEnabled(false);
            return;
        }
        if (status.maxed) {
            this.hintLabel.string = '';
            this.upgradeLabel.string = texts.upgradeMaxed;
            this.setUpgradeEnabled(false);
            return;
        }
        const submitting = phase === CardUpgradePhase.Submitting;
        //  提交中按钮文案保持常态：进行中由通用 loading 提示，不显示「升级中…」。
        this.upgradeLabel.string = upgradeButtonText(status.level, false);
        if (phase === CardUpgradePhase.Offline || phase === CardUpgradePhase.Failed) {
            this.hintLabel.string = phase === CardUpgradePhase.Offline ? texts.upgradeOffline : texts.upgradeFailed;
            this.hintLabel.color = this.lackColor;
            this.setUpgradeEnabled(status.canUpgrade);
            return;
        }
        // 这一栏常态显示升级增加的全队暴击伤害；材料不足已由按钮置灰和材料数字变红表达。
        this.hintLabel.string = this.critDamageText();
        this.hintLabel.color = this.critColor;
        //  材料不足（canUpgrade = false）时按钮置灰：交互态与灰态只有一个入口，避免两者说法不一致。
        this.setUpgradeEnabled(status.canUpgrade && !submitting);
    }

    /** 升级奖励条上的暴击伤害文案；链上没有下一档（已满级 / 没配置）时为空。 */
    private critDamageText(): string {
        const gain = formatCritDamageGain(this.critDamageGain);
        return gain ? `${CARD_LINEUP_TEXTS.upgradeCritDamage}${gain}` : '';
    }

    /** 升级按钮可用态的唯一写入口：可点 = 原色，不可点 = 置灰。 */
    private setUpgradeEnabled(enabled: boolean): void {
        this.upgradeButton.interactable = enabled;
        this.upgradeButtonSprite.grayscale = !enabled;
        this.upgradeLabel.color = enabled ? this.upgradeLabelColor : this.disabledUpgradeLabelColor;
    }

    private onCloseClick(): void {
        // 点返回即完成「关闭解锁页后点返回」那一步（`11-3`，完成判据带当前卡 id）。
        const cardId = this.guideCardId;
        if (cardId) reportGuideComplete(LINEUP_GUIDE_BACK_COND, cardId);
        this.closeByButton();
    }

    private readonly onUpgradeClick = (): void => {
        EventMgr.instance.emit(CardPopupEvent.UpgradeIntent, { kind: CardUpgradeIntent.Submit });
    };

    /**
     * 升级成功弹窗马上要盖上来：本页的「回场演出」先按兵不动。
     *
     * 管两件事，都在 `onReveal` 放行时一起起：技能解锁演出，以及六个属性框的
     * 「刷光 → 换新数字」。由控制器在**刷新详情之前**发来 —— 刷新那一拍
     * `trackSkillUnlocks` 就会判出「刚解锁」、等级也已经换新，闸门必须在那之前关上，
     * 否则演出会在弹窗底下播完、玩家只看到数字已经变了。
     */
    holdSkillUnlock(): void {
        if (this.unlockHeld) return;
        this.unlockHeld = true;
        //  判定可能已经发生过（同一拍里刷新抢在前面），一起搬进待播清单。
        for (const skillId of this.pendingSkillUnlock) this.heldSkillUnlock.add(skillId);
        this.pendingSkillUnlock.clear();
        //  兜底：成功弹窗因美术缺失没弹出来时，等不到 `onReveal`，不能把演出永久压住。
        this.unschedule(this.releaseSkillUnlocks);
        this.scheduleOnce(this.releaseSkillUnlocks, SKILL_UNLOCK_HOLD_FALLBACK);
    }

    /** 重新露出（成功弹窗关掉了）：把压在手里的解锁演出放出去。 */
    protected onReveal(): void {
        if (!this.unlockHeld) return;
        //  弹窗还在淡出（0.16s），演出晚一拍起，别让「关窗」和「锁在抖」挤在同一帧。
        //  顺便把兜底定时换成这一拍 —— 回调是同一个，`unschedule` 一次就够。
        this.unschedule(this.releaseSkillUnlocks);
        this.scheduleOnce(this.releaseSkillUnlocks, SKILL_UNLOCK_REVEAL_DELAY);
    }

    /**
     * 被成功弹窗盖住：那条 3s 兜底到这里就没用了，必须撤掉。
     *
     * 2026-12-04 实证：兜底是「弹窗因美术缺失没弹出来」的保险，从关闸那一拍起算 3s。
     * 但玩家看成功弹窗（等级、属性、增益条）本来就会超过 3s —— 兜底一响就**在弹窗底下**
     * 把技能解锁与属性刷光整段演完，等真的 `onReveal` 回来手里已经空了，
     * 于是「关掉升级界面再播放」变成一次都看不到。
     *
     * 现在只认「真的被盖住」这一个信号：盖住了就安心等 `onReveal`（它一定会来，见
     * `PopupManager._refreshCover`），没盖住才轮到兜底。
     */
    protected onCover(): void {
        if (!this.unlockHeld) return;
        this.unschedule(this.releaseSkillUnlocks);
    }

    /**
     * 放行待播的回场演出（技能解锁 + 属性刷光换数）。
     *
     * 技能解锁不直接拿格子引用去播 —— 虚拟列表会把节点复用给别的技能，能播的时候那一格
     * 可能已经不在屏幕上了。重刷一遍技能链是唯一稳的入口：同一份数据重画，
     * 一个值都不改，`renderHexSlot` 认领时闸门已开，就会自己起演出。
     * 属性刷光同一拍起：旧数字这时还在框里，扫完由 `applyPendingStatSwap` 换新。
     */
    private readonly releaseSkillUnlocks = (): void => {
        if (!this.unlockHeld) return;
        this.unlockHeld = false;
        this.unschedule(this.releaseSkillUnlocks);
        //  先起光再刷技能链：两件事都要在这一拍放行，没有解锁技能时也不能把光漏掉。
        if (this.pendingStatSwap) this.beginStatShine();
        if (this.heldSkillUnlock.size === 0) return;
        //  这一批从零开始错开提示（关闸期间没人排过，但计数是上一轮留下的）。
        this.skillUnlockTipCount = 0;
        this.chainScroll.refreshList(this.chain.length);
    };

    protected onClose(): void {
        this.unschedule(this.releaseSkillUnlocks);
        this.heldSkillUnlock.clear();
        this.unlockHeld = false;
        this.preview?.clear();
        this.preview = null;
        this.previewAssets = null;
        this.heroKey = null;
    }
}
