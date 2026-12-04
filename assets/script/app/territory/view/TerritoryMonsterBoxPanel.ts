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
    Tween,
    tween,
    UIOpacity,
    UITransform,
    Vec3,
} from 'cc';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { EventMgr } from '../../../framework/event/EventMgr';
import { AudioMgr } from '../../../framework/audio/AudioMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import { GAME_AUDIO } from '../../ResConst';
import { RewardItemView, type IRewardItemData } from '../../common/RewardItemView';
import { TerritoryUiEvent } from '../application/TerritoryEvents';
import {
    TERRITORY_MONSTER_BOX_AURA_NAME,
    TERRITORY_MONSTER_BOX_AURA_PREFAB_PATH,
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
    TERRITORY_MONSTER_BOX_ROLL,
    type ITerritoryMonsterBoxRollPose,
} from './TerritoryMonsterBoxRoll';
import { TERRITORY_THEME_TOKENS } from './TerritoryTheme';
import { TerritoryMonsterBoxGuardSlot, type ITerritoryMonsterBoxGuard } from './TerritoryMonsterBoxGuardSlot';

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
}

/** SCALE 过渡没有禁用贴图，按钮置灰由视图负责。 */
const BTN_DIM = TERRITORY_THEME_TOKENS.buttonDim;
const FAIL_LIMIT_LABEL = '失败上限';
const CHEST_WHITE_NAME = 'ChestWhite';
const STAR_GHOST_NAME = 'StarGhost';
const NUM_SHINE_NAME = 'NumShine';
/** 复用卡牌升级的光带贴图，由 bundleForPath 路由到 main-pages。 */
const SHINE_FRAME_PATH = 'image/showReward/shine/spriteFrame';

/** 升级成功特效预制，随弹窗资源作用域加载。 */
const UPGRADE_FX_PREFAB_PATH = 'ui/territory/TerritoryMonsterBoxUpgradeFx';

const UPGRADE_FX_ANIMATION = 'shengji';

/**
 * 奖励卡「绿色增量」的字色。取色理由见 `TERRITORY_MONSTER_BOX_GAIN_RGB`（深绿 → 亮绿）。
 *
 * 懒建：模块级 `new Color` 会让手写 `cc` 桩的用例在 import 阶段就炸（整个文件加载失败）。
 */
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

    @property({ type: Label, group: '节点引用', tooltip: 'Panel/TitleLabel：标题' })
    private titleLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Panel/ChestModel：宝箱模型（按等级换帧）' })
    private chestSprite: Sprite = null!;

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

    @property({ type: Node, group: '节点引用', tooltip: 'Panel/RewardSection：奖励说明、底板与列表' })
    private rewardSection: Node = null!;

    @property({ type: VirtualScrollView, group: '节点引用', tooltip: 'RewardSection/RewardRow：四列奖励卡' })
    private rewardList: VirtualScrollView = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/CloseBtn：关闭' })
    private closeButton: Button = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnBattle：开始挑战' })
    private battleButton: Button = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BtnBattle/Label：按钮文案' })
    private battleLabel: Label = null!;

    @property({ type: Button, group: '节点引用', tooltip: 'Panel/BtnUpgrade：升级宝箱' })
    private upgradeButton: Button = null!;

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

    private rewards: readonly IRewardItemData[] = [];

    private content: ITerritoryMonsterBoxContent | null = null;

    private roll: IMonsterBoxRollPlayback | null = null;

    /** 摇奖期间暂存最新内容，避免整块重绘打断换图。 */
    private pendingContent: ITerritoryMonsterBoxContent | null = null;

    /** 星星虚影（运行时建在 `LevelStars` 下，位置每轮挪到目标空槽）。 */
    private starGhost: Node | null = null;
    private starGhostSprite: Sprite | null = null;
    private starGhostOpacity: UIOpacity | null = null;

    /** 宝箱白色叠层（运行时建在 `ChestModel` 下，跟进父节点的晃动）。 */
    private chestWhite: Sprite | null = null;
    private chestWhiteOpacity: UIOpacity | null = null;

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

    /** 宝箱常态 y 坐标，动画后复位。 */
    private chestHomeY = 260.475;

    /** 宝箱常态缩放（prefab 里是 1，但按读到的值兜底），颤动的 `±8%` 叠在它上面。 */
    private chestHomeScale = new Vec3(1, 1, 1);

    /** 按钮精灵（onInit 缓存，避免每次渲染查组件）。 */
    private battleSprite: Sprite = null!;
    private upgradeSprite: Sprite = null!;

    /** 两个按钮的常态颜色（预制体里 Start 是白、Upgrade 是白，靠贴图本身区分蓝/金），置灰后要还原。 */
    private battleTint = new Color(255, 255, 255, 255);
    private upgradeTint = new Color(255, 255, 255, 255);

    protected onInit(): void {
        this.battleHomeX = this.battleButton.node.position.x;
        this.chestHomeY = this.chestSprite.node.position.y;
        this.chestHomeScale = this.chestSprite.node.scale.clone();
        this.battleSprite = this.battleButton.node.getComponent(Sprite);
        this.battleTint = this.battleSprite.color.clone();
        this.upgradeSprite = this.upgradeButton.node.getComponent(Sprite);
        this.upgradeTint = this.upgradeSprite.color.clone();
        // 奖励卡会被列表复用，渲染时按下标读取当前数据。
        this.rewardList.renderItemFn = this.renderRewardItem;
        this.battleButton.node.on(Button.EventType.CLICK, this.handleBattle, this);
        this.upgradeButton.node.on(Button.EventType.CLICK, this.handleUpgrade, this);
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
    }

    protected onOpen(userData?: unknown): void {
        // 每次打开都会重建资源作用域，贴图与加载标记需一起重置。
        this.shineFrame = null;
        this.shineLoaded = false;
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
        // 首次渲染时预取特效资源，为后续升级反馈留出加载时间。
        this.loadShineFrame();
        this.loadUpgradeFx();
        this.prefetchChestAuras();
        if (userData) this.applyContent(userData as ITerritoryMonsterBoxContent);
    }

    /** 同类弹窗复用实例，换格时从这里更新内容。 */
    applyContent(content: ITerritoryMonsterBoxContent): void {
        // 换格时清除数字过渡，避免把不同宝箱的数值变化表现为升级。
        if (this.content && this.content.cellId !== content.cellId) this.clearNumberFx();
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
        this.stepRateRoll();
        this.stepRewardShines();
        this.stepUpgradeFx();
        const roll = this.roll;
        if (!roll) return;
        const elapsed = (performance.now() - roll.startedAt) / 1000;
        const pose = monsterBoxRollPose({ elapsed, success: roll.success, resultAt: roll.resultAt });
        this.applyRollPose(roll, pose);
        if (pose.finished) this.finishRoll();
    }

    private renderContent(content: ITerritoryMonsterBoxContent): void {
        this.titleLabel.string = content.title;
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
    }

    /** 同一位置的同种资源数量文案变化时才刷光，头像回填等重绘不会触发。 */
    private renderRewards(content: ITerritoryMonsterBoxContent): void {
        const previous = this.rewardSignatures;
        // 绿色增量在本面板统一换亮绿（`RewardItemView` 的缺省深绿在深底图标上糊成一块）；
        // 内容层已经指定颜色的不覆盖，保持「谁标的谁说了算」。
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

    private tintButton(sprite: Sprite, normal: Color, usable: boolean): void {
        sprite.color = usable ? normal : BTN_DIM;
    }

    private renderButtons(content: ITerritoryMonsterBoxContent): void {
        // 回包到了但摇奖仍在播放时，继续锁定两个按钮。
        const busy = content.upgrading === true || this.roll !== null;
        this.battleLabel.string = content.battleCaption;
        const battleUsable = content.battleEnabled && !busy;
        this.battleButton.interactable = battleUsable;
        this.tintButton(this.battleSprite, this.battleTint, battleUsable);

        const hasUpgrade = content.upgradeCost > 0 || content.upgrading === true || this.roll !== null;
        this.upgradeButton.node.active = hasUpgrade;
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
        this.tintButton(this.upgradeSprite, this.upgradeTint, upgradeUsable);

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

    // =========================================================================
    // 奖励数字刷光
    // =========================================================================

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
            // 弹跳与光带是**同一条记录**的两笔表现，但时长不同（0.3s vs 0.46s）：
            // 各自按自己的 `elapsed` 算，不许把弹跳并进 `progress`（会被拉长到扫完为止）。
            this.applyRewardPunch(play, elapsed);
        }
        this.rewardShines.length = activeCount;
    }

    /**
     * 奖励数字「放大 1.2 再缩回」。
     *
     * 只动**缩放**、不动位置：`RewardItemView` 的 `num` 会按「数量 + 绿色增量」重排，
     * 排布读的是 `UITransform.contentSize`（不吃 `scale`），所以缩放不会把布局算歪。
     * 写的是绝对值（不是 multiply），结束那一帧给回 `1` ⇒ 池化复用不会带着 1.2 去下一张卡。
     */
    private applyRewardPunch(play: IMonsterBoxShinePlay, elapsed: number): void {
        const target = play.target;
        if (!target || !target.isValid) return;
        const scale = monsterBoxRewardPunchAt(elapsed);
        target.setScale(scale, scale, 1);
    }

    /** 光带插在数字 Label 之前，避免扫过时遮挡文字。 */
    private prepareShineNode(play: IMonsterBoxShinePlay): void {
        const target = play.target;
        const frame = this.shineFrame;
        if (!target || !target.isValid || !target.parent || !frame || !frame.isValid) return;
        const parent = target.parent;
        let node = play.node;
        if (!node || !node.isValid || node.parent !== parent) {
            this.destroyShine(play);
            node = new Node(NUM_SHINE_NAME);
            try {
                node.layer = parent.layer;
                node.addComponent(UITransform);
                const sprite = node.addComponent(Sprite);
                sprite.spriteFrame = frame;
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                sprite.type = Sprite.Type.SIMPLE;
                sprite.trim = false;
                const opacity = node.addComponent(UIOpacity);
                opacity.opacity = 0;
                parent.insertChild(node, target.getSiblingIndex());
                node.angle = TERRITORY_MONSTER_BOX_FX.shineAngleDeg;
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
        // 弹跳可能没走完就被收（换格转绑 / 关面板 / 同一格连变两次）：缩放必须**当场**归 1。
        // 漏这一步的表现是「某张卡的数字一直是大的」，而且换一次面板就多一张（池化节点带着旧缩放）。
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

    // =========================================================================
    // 升级成功字特效（spine）
    // =========================================================================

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
        if (this.upgradeFx && this.upgradeFx.isValid && this.upgradeFx.active) this.upgradeFx.active = false;
    }

    // =========================================================================
    // 巡逻宝箱序列帧光环（3 级紫 / 4 级金，压在宝箱本体之上、持续循环）
    // =========================================================================

    /** 两档都在开面板时就预取：等升到 3/4 级再去加载会有一拍空窗。 */
    private prefetchChestAuras(): void {
        this.loadChestAura('lv3');
        this.loadChestAura('lv4');
    }

    /** 按档位拉预制（每档一次；晚到时按当前等级补挂）。 */
    private loadChestAura(key: TerritoryMonsterBoxAuraKey): void {
        if (this.auraLoading[key]) return;
        this.auraLoading[key] = true;
        const scope = this.resourceScope;
        this.assets.load(TERRITORY_MONSTER_BOX_AURA_PREFAB_PATH[key], Prefab)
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

    /**
     * 按等级挂 / 换 / 拆光环。只认 3 级紫、4 级金，其余等级一律不挂。
     *
     * 光环节点是 `ChestModel` 的子节点 ⇒ 宝箱的晃动、成功弹跳会一起带着它动；
     * 挂完再把它排到兄弟末尾，`ChestWhite` 之后加进来也压不住它。
     */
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
            node.name = TERRITORY_MONSTER_BOX_AURA_NAME;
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
        this.syncChestWhite();
        // 通知控制器清除当前详情选择。
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'closeDetail' } });
    }

    private handleBattle(): void {
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'battle' } });
    }

    /** 点击后立即起演，收到结果后再进入收尾。 */
    private handleUpgrade(): void {
        const content = this.content;
        const cellId = content?.cellId ?? 0;
        if (!content || cellId <= 0 || this.roll) return;
        this.startRoll(content);
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'upgradeMonsterBox', cellId } });
    }

    /** 同步写入第一帧，让点击反馈尽早出现。 */
    private startRoll(content: ITerritoryMonsterBoxContent): void {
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
            intent: { kind: 'monsterBoxRollSettled', cellId: roll.cellId, fxPlayed },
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
        Tween.stopAllByTarget(this.chestSprite.node);
        this.chestSprite.node.setScale(this.chestHomeScale);
        this.chestSprite.node.setPosition(0, this.chestHomeY, 0);
        if (this.starGhost) this.starGhost.active = false;
        if (this.chestWhiteOpacity) this.chestWhiteOpacity.opacity = 0;
    }

    private finishRoll(): void {
        const wasSuccess = this.roll?.success === true || (this.pendingContent !== null && this.content !== null && this.pendingContent.lv > this.content.lv);
        const content = this.pendingContent ?? this.content;
        // 上报需要当前轮次的格子号，清理播放态前先发送。
        this.notifyRollSettled();
        this.roll = null;
        this.pendingContent = null;
        if (this.starGhost) this.starGhost.active = false;
        if (this.chestWhiteOpacity) this.chestWhiteOpacity.opacity = 0;
        if (content) this.renderContent(content);
        if (wasSuccess) this.playChestSuccessBounce();
    }

    private playChestSuccessBounce(): void {
        const node = this.chestSprite.node;
        Tween.stopAllByTarget(node);
        node.setScale(this.chestHomeScale);
        node.setPosition(0, this.chestHomeY, 0);
        tween(node)
            .to(0.1, { scale: new Vec3(0.92, 0.88, 1) }, { easing: 'quadOut' })
            .to(0.18, { scale: new Vec3(1.18, 1.22, 1) }, { easing: 'backOut' })
            .to(0.14, { scale: new Vec3(0.98, 0.98, 1) }, { easing: 'quadInOut' })
            .to(0.1, { scale: Vec3.ONE }, { easing: 'sineOut' })
            .start();
    }

    private prepareStarGhost(starIndex: number): void {
        const slot = this.starOff[starIndex];
        // 用点亮的星星贴图，让虚影叠在暗槽上时仍可见。
        const frame = this.starOn[starIndex]?.spriteFrame ?? slot?.spriteFrame ?? null;
        let node = this.starGhost;
        if (!node || !node.isValid) {
            node = new Node(STAR_GHOST_NAME);
            node.layer = this.levelStars.layer;
            node.addComponent(UITransform);
            this.starGhostSprite = node.addComponent(Sprite);
            this.starGhostSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            this.starGhostSprite.type = Sprite.Type.SIMPLE;
            this.starGhostSprite.trim = false;
            this.starGhostOpacity = node.addComponent(UIOpacity);
            node.parent = this.levelStars;
            this.starGhost = node;
        }
        if (this.starGhostSprite) {
            this.starGhostSprite.spriteFrame = frame;
            const size = slot?.node.getComponent(UITransform);
            const ghostSize = node.getComponent(UITransform);
            if (size && ghostSize) ghostSize.setContentSize(size.width, size.height);
        }
        const position = slot?.node.position;
        if (position) node.setPosition(position.x, position.y, 0);
        node.active = true;
    }

    /** 白层沿用宝箱贴图的 alpha，挂在宝箱节点下跟随颤动。 */
    private ensureChestWhite(): void {
        if (!this.whiteMaskMaterial) {
            this.chestWhite = null;
            return;
        }
        const parent = this.chestSprite.node;
        let node = this.chestWhite?.node ?? null;
        if (!node || !node.isValid || node.parent !== parent) {
            const existing = parent.getChildByName(CHEST_WHITE_NAME);
            if (existing) existing.destroy();
            node = new Node(CHEST_WHITE_NAME);
            node.layer = parent.layer;
            node.addComponent(UITransform);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.trim = false;
            sprite.color = new Color(255, 255, 255, 255);
            this.chestWhiteOpacity = node.addComponent(UIOpacity);
            this.chestWhiteOpacity.opacity = 0;
            node.parent = parent;
            node.setPosition(0, 0, 0);
            this.chestWhite = sprite;
        }
        this.syncChestWhite();
    }

    private syncChestWhite(): void {
        const white = this.chestWhite;
        const parentTransform = this.chestSprite.node.getComponent(UITransform);
        if (!white) return;
        white.spriteFrame = this.chestSprite.spriteFrame;
        white.customMaterial = this.whiteMaskMaterial;
        const transform = white.node.getComponent(UITransform);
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
