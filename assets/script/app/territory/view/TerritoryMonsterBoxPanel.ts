import {
    _decorator,
    Button,
    Color,
    game,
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
    TERRITORY_RESCUE_BUBBLE_SCALE,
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
import { TERRITORY_TEXTS } from '../model/TerritoryTexts';
import { TerritoryMonsterBoxGuardSlot, type ITerritoryMonsterBoxGuard } from './TerritoryMonsterBoxGuardSlot';
import { TerritoryMonsterInfoView } from './TerritoryMonsterInfoView';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';

export type { ITerritoryMonsterBoxGuard };

const { ccclass, property } = _decorator;

export interface ITerritoryMonsterBoxContent {
    readonly cellId: number;
    readonly title: string;
    readonly lv: number;
    readonly maxLv: number;
    readonly chestIcon: SpriteFrame | null;
    readonly guards: readonly ITerritoryMonsterBoxGuard[];
    readonly rewards: readonly IRewardItemData[];
    readonly upgradeCost: number;
    readonly costIcon: SpriteFrame | null;
    readonly goldUpgrade?: boolean;
    readonly successRate: number;
    readonly failCount: number;
    readonly failLimit: number;
    readonly battleCaption: string;
    readonly battleEnabled: boolean;
    readonly upgradeCaption: string;
    readonly footerText: string;
    readonly upgrading?: boolean;
    readonly upgradeProgress?: number;
    readonly upgradeAttempt?: ITerritoryMonsterBoxAttempt | null;
    readonly whiteMaskMaterial?: Material | null;
    readonly rescueDialogId?: string;
    readonly heroRewardIndex?: number;
    readonly rescueBubbleText?: string;
    readonly rescueBubbleAlternation?: ITerritoryBubbleAlternation;
}

const BTN_DIM = TERRITORY_THEME_TOKENS.buttonDim;

interface IButtonVisual {
    readonly component: Sprite | Label;
    readonly normal: Color;
    readonly dim: Color;
}
const SHINE_FRAME_PATH = 'image/showReward/shine/spriteFrame';
const GOLD_UPGRADE_FRAME_PATH = 'image/main/chest/detail/btn_speed_up/spriteFrame';

const RESCUE_BUBBLE_PREFAB_PATH = 'ui/territory/TerritoryMonsterBubble';
const RESCUE_BUBBLE_FRAME_PATH = TERRITORY_DECORATION_BUBBLE_FRAME_PATH;
const RESCUE_BUBBLE_LIFT = territoryRescueBubbleLiftOf(TERRITORY_MONSTER_BOX_HERO_FRAME_TOP);
const _tmpRescueBubbleWorld = new Vec3();

const UPGRADE_FX_PREFAB_PATH = 'ui/territory/TerritoryMonsterBoxUpgradeFx';

const UPGRADE_FX_ANIMATION = 'shengji';

const INFO_CATCHER_NAME = '__MonsterInfoCatch';
const INFO_CATCHER_SCALE = 1.25;
const _tmpLayerOrigin = new Vec3();

let rewardGainColorCache: Color | null = null;
function rewardGainColor(): Color {
    const rgb = TERRITORY_MONSTER_BOX_GAIN_RGB;
    return (rewardGainColorCache ??= new Color(rgb[0], rgb[1], rgb[2], 255));
}

interface IMonsterBoxRollPlayback {
    readonly cellId: number;
    readonly fromSeq: number;
    readonly starIndex: number;
    readonly startedAt: number;
    resultAt: number | null;
    success: boolean | null;
    revealed: boolean;
}

interface IMonsterBoxShinePlay {
    readonly index: number;
    readonly startedAt: number;
    target: Node | null;
    node: Node | null;
    opacity: UIOpacity | null;
    labelWidth: number;
    bandWidth: number;
}

interface IMonsterBoxRewardSignature {
    readonly resId: number;
    readonly text: string;
}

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
    private openedGuardIndex = -1;
    private infoCatcher: Node | null = null;

    private rescueGuideRequested = false;

    private roll: IMonsterBoxRollPlayback | null = null;

    private pendingContent: ITerritoryMonsterBoxContent | null = null;

    private whiteMaskMaterial: Material | null = null;

    private battleHomeX = 0;

    private shownRate = -1;

    private rateRoll: { readonly from: number; readonly to: number; readonly startedAt: number } | null = null;

    private rewardSignatures: IMonsterBoxRewardSignature[] = [];

    private rewardShines: IMonsterBoxShinePlay[] = [];

    private shineFrame: SpriteFrame | null = null;
    private shineLoaded = false;

    private rescueBubbleNode: Node | null = null;
    private rescueBubbleView: TerritoryMonsterBubbleView | null = null;
    private rescueBubblePrefab: Prefab | null = null;
    private rescueBubbleFrame: SpriteFrame | null = null;
    private rescueBubbleLoaded = false;
    private rescueBubbleShownText = '';
    private rescueBubbleStartedAt = 0;

    private upgradeFxPrefab: Prefab | null = null;
    private upgradeFxLoaded = false;

    private upgradeFx: Node | null = null;

    private upgradeFxHideAt = 0;

    private auraPrefabs: Partial<Record<TerritoryMonsterBoxAuraKey, Prefab>> = {};
    private auraLoading: Partial<Record<TerritoryMonsterBoxAuraKey, boolean>> = {};

    private auraNode: Node | null = null;
    private auraKey: TerritoryMonsterBoxAuraKey | null = null;

    private closing = false;

    private chestHomeY = 0;

    private chestHomeScale = new Vec3(1, 1, 1);

    private chestBounceStartedAt = 0;

    private readonly handleHeaderClose = (): void => {
        this.closeByButton();
    };

    private battleVisuals: IButtonVisual[] = [];
    private upgradeVisuals: IButtonVisual[] = [];

    private upgradeDefaultFrame: SpriteFrame | null = null;
    private goldUpgradeFrame: SpriteFrame | null = null;
    private goldUpgradeFrameLoaded = false;

    protected onInit(): void {
        this.battleHomeX = this.battleButton.node.position.x;
        this.chestHomeY = this.chestSprite.node.position.y;
        this.chestHomeScale = this.chestSprite.node.scale.clone();
        this.upgradeDefaultFrame = this.upgradeSprite.spriteFrame;
        this.battleVisuals = this.collectButtonVisuals(this.battleButton.node, this.battleSprite);
        this.upgradeVisuals = this.collectButtonVisuals(this.upgradeButton.node, this.upgradeSprite);
        this.rewardList.renderItemFn = this.renderRewardItem;
        this.battleButton.node.on(Button.EventType.CLICK, this.handleBattle, this);
        this.upgradeButton.node.on(Button.EventType.CLICK, this.handleUpgrade, this);
        for (let index = 0; index < this.guardSlots.length; index += 1) {
            this.guardSlots[index].node.on(Button.EventType.CLICK, this.handleGuardTap, this);
        }
        this.header.bindClose(this.handleHeaderClose);
        this.attachGuideAnchors();
    }

    private attachGuideAnchors(): void {
        this.attachGuideAnchor(this.rewardGuideNode(), TERRITORY_CHEST_RESCUE_FOCUS.rewards, {
            alsoKey: TERRITORY_CHEST_RESCUE_FOCUS.upgrade,
            handKey: TERRITORY_CHEST_RESCUE_FOCUS.upgrade,
        });
        this.attachGuideAnchor(this.guardRoot, TERRITORY_CHEST_RESCUE_FOCUS.guards, { hideHand: true });
        this.attachGuideAnchor(this.upgradeButton?.node ?? null, TERRITORY_CHEST_RESCUE_FOCUS.upgrade);
    }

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
        this.shineFrame = null;
        this.shineLoaded = false;
        this.goldUpgradeFrame = null;
        this.goldUpgradeFrameLoaded = false;
        this.rescueBubblePrefab = null;
        this.rescueBubbleFrame = null;
        this.rescueBubbleLoaded = false;
        this.rescueBubbleShownText = '';
        this.rescueBubbleStartedAt = game.totalTime;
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
        this.closeMonsterInfo();
        this.rescueGuideRequested = false;
        this.loadShineFrame();
        this.loadUpgradeFx();
        if (userData) this.applyContent(userData as ITerritoryMonsterBoxContent);
    }

    protected onViewReady(): void {
        this.requestRescueGuide();
    }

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

    applyContent(content: ITerritoryMonsterBoxContent): void {
        if (this.content && this.content.cellId !== content.cellId) {
            this.clearNumberFx();
            this.closeMonsterInfo();
            this.rescueBubbleStartedAt = game.totalTime;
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

    private bindRollResult(roll: IMonsterBoxRollPlayback, attempt: ITerritoryMonsterBoxAttempt | null): void {
        if (!attempt || roll.success !== null) return;
        if (attempt.cellId !== roll.cellId || attempt.seq <= roll.fromSeq) return;
        roll.success = attempt.success;
        roll.resultAt = (game.totalTime - roll.startedAt) / 1000;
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
        const elapsed = (game.totalTime - roll.startedAt) / 1000;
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
        const openedIndex = this.openedGuardIndex;
        if (openedIndex >= 0) {
            const opened = guards[openedIndex];
            if (opened?.info && this.monsterInfo?.isOpen) {
                this.monsterInfo.show(opened.info, opened.icon, opened.countText);
            } else {
                this.closeMonsterInfo();
            }
        }
    }

    private handleGuardTap(button: Button): void {
        const slot = button.node.getComponent(TerritoryMonsterBoxGuardSlot);
        const index = slot ? this.guardSlots.indexOf(slot) : -1;
        const guard = index >= 0 ? this.content?.guards[index] : undefined;
        if (!guard?.info) return;
        this.openedGuardIndex = index;
        this.monsterInfo?.show(guard.info, guard.icon, guard.countText);
        this.showInfoCatcher();
    }

    private closeMonsterInfo(): void {
        this.openedGuardIndex = -1;
        this.monsterInfo?.hide();
        this.hideInfoCatcher();
    }

    private syncMonsterInfoState(): void {
        if (this.openedGuardIndex < 0) return;
        if (this.monsterInfo?.isOpen) return;
        this.closeMonsterInfo();
    }

    private showInfoCatcher(): void {
        const info = this.monsterInfo;
        const host = info?.node.parent ?? null;
        if (!info || !host || !host.isValid) return;

        let catcher = this.infoCatcher;
        if (!catcher || !catcher.isValid || catcher.parent !== host) {
            catcher = new Node(INFO_CATCHER_NAME);
            catcher.layer = host.layer;
            catcher.addComponent(UITransform);
            const button = catcher.addComponent(Button);
            button.transition = Button.Transition.NONE;
            button.target = null;
            catcher.on(Button.EventType.CLICK, this.handleInfoCatcherTap, this);
            this.infoCatcher = catcher;
        }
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

    private handleInfoCatcherTap(): void {
        this.closeMonsterInfo();
    }

    private renderRewards(content: ITerritoryMonsterBoxContent): void {
        const previous = this.rewardSignatures;
        const gain = rewardGainColor();
        this.rewards = content.rewards.map((reward) => (
            reward.amountSuffixColor ? reward : { ...reward, amountSuffixColor: gain }
        ));
        this.rewardSignatures = content.rewards.map((reward) => ({
            resId: reward.resId,
            text: `${reward.amountText ?? String(reward.amount)}${reward.amountSuffix ?? ''}`,
        }));
        this.rewardSection.active = content.rewards.length > 0;

        const startedAt = game.totalTime;
        for (let index = 0; index < this.rewardSignatures.length; index += 1) {
            const before = previous[index];
            const after = this.rewardSignatures[index];
            if (!before || before.resId !== after.resId || before.text === after.text) continue;
            this.startRewardShine(index, startedAt);
        }

        this.rewardList.setTotalCount(content.rewards.length);
    }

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
        const busy = content.upgrading === true || this.roll !== null;
        this.battleLabel.string = content.battleCaption;
        const battleUsable = content.battleEnabled && !busy;
        this.battleButton.interactable = battleUsable;
        this.tintButton(this.battleVisuals, battleUsable);

        const hasUpgrade = content.upgradeCost > 0 || content.upgrading === true || this.roll !== null;
        this.upgradeButton.node.active = hasUpgrade;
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
                ? TERRITORY_TEXTS.monsterBoxFailCount(content.failCount, content.failLimit)
                : TERRITORY_TEXTS.monsterBoxFailCount(content.failCount);
        } else {
            this.failLabel.string = hasFailLimit ? TERRITORY_TEXTS.monsterBoxFailLimit(content.failLimit) : '';
        }
    }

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
                if (!scope.disposed) console.warn('[TerritoryMonsterBoxPanel] 绿色升级按钮底图加载失败，保留原底图', error);
            });
    }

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
        this.rateRoll = { from: this.shownRate, to: target, startedAt: game.totalTime };
    }

    private stepRateRoll(): void {
        const roll = this.rateRoll;
        if (!roll) return;
        const elapsed = (game.totalTime - roll.startedAt) / 1000;
        const done = elapsed >= TERRITORY_MONSTER_BOX_FX.rateRollSeconds;
        const value = done ? roll.to : monsterBoxRateRollAt(roll.from, roll.to, elapsed);
        this.rateLabel.string = `${value}%`;
        const scale = done ? 1 : monsterBoxRatePunchAt(elapsed);
        this.rateLabel.node.setScale(scale, scale, 1);
        if (!done) return;
        this.shownRate = roll.to;
        this.rateRoll = null;
    }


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
                if (!scope.disposed) console.warn('[TerritoryMonsterBoxPanel] 数字刷光贴图加载失败，跳过刷光', error);
            });
    }

    private startRewardShine(index: number, startedAt: number): void {
        this.rewardShines = this.rewardShines.filter((play) => {
            if (play.index !== index) return true;
            this.destroyShine(play);
            return false;
        });
        this.rewardShines.push({ index, startedAt, target: null, node: null, opacity: null, labelWidth: 0, bandWidth: 0 });
    }

    private stepRewardShines(): void {
        if (this.rewardShines.length === 0) return;
        const now = game.totalTime;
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
            this.applyRewardPunch(play, elapsed);
        }
        this.rewardShines.length = activeCount;
    }

    private applyRewardPunch(play: IMonsterBoxShinePlay, elapsed: number): void {
        const target = play.target;
        if (!target || !target.isValid) return;
        const scale = monsterBoxRewardPunchAt(elapsed);
        target.setScale(scale, scale, 1);
    }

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
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                sprite.trim = false;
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
                if (!scope.disposed) {
                    console.warn('[TerritoryMonsterBoxPanel] 救救我气泡资源加载失败，跳过气泡', error);
                }
            });
    }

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
        const elapsed = (game.totalTime - this.rescueBubbleStartedAt) / 1000;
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
                node.setScale(TERRITORY_RESCUE_BUBBLE_SCALE, TERRITORY_RESCUE_BUBBLE_SCALE, 1);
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
                if (scope.disposed) return;
                console.warn('[TerritoryMonsterBoxPanel] 升级成功特效预制加载失败，跳过特效', error);
            });
    }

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
            this.upgradeFxHideAt = game.totalTime + TERRITORY_MONSTER_BOX_FX.upgradeFxSeconds * 1000;
            return true;
        } catch (error) {
            console.warn('[TerritoryMonsterBoxPanel] 升级成功特效播放失败', error);
            node.active = false;
            this.upgradeFxHideAt = 0;
            return false;
        }
    }

    private stepUpgradeFx(): void {
        if (this.upgradeFxHideAt <= 0) return;
        if (game.totalTime < this.upgradeFxHideAt) return;
        this.upgradeFxHideAt = 0;
        if (this.upgradeFx && this.upgradeFx.isValid) this.upgradeFx.active = false;
    }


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

    private syncChestAura(lv: number): void {
        const key = territoryMonsterBoxAuraKey(lv);
        const host: Node | null = this.chestSprite?.node ?? null;
        if (key === null || !host || !host.isValid || !this.chestSprite.spriteFrame) {
            this.dropChestAura();
            return;
        }
        const prefab = this.auraPrefabs[key] ?? null;
        if (!prefab) {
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

    protected canCloseOnBlank(): boolean {
        if (!this.monsterInfo?.isOpen) return true;
        this.closeMonsterInfo();
        return false;
    }

    protected onClose(): void {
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

    private handleUpgrade(): void {
        const content = this.content;
        const cellId = content?.cellId ?? 0;
        if (!content || cellId <= 0 || this.roll || content.upgrading) return;
        this.startRoll(content);
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.UpgradeMonsterBox, cellId } });
    }

    private startRoll(content: ITerritoryMonsterBoxContent): void {
        this.chestBounceStartedAt = 0;
        this.chestSprite.node.setScale(this.chestHomeScale);
        const starIndex = Math.max(0, Math.min(this.starOff.length - 1, Math.floor(content.lv)));
        this.roll = {
            cellId: content.cellId,
            fromSeq: content.upgradeAttempt?.seq ?? 0,
            starIndex,
            startedAt: game.totalTime,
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
        this.chestBounceStartedAt = game.totalTime;
        this.chestSprite.node.setScale(this.chestHomeScale);
        this.chestSprite.node.setPosition(0, this.chestHomeY, 0);
    }

    private stepChestSuccessBounce(): void {
        if (this.chestBounceStartedAt <= 0) return;
        const elapsed = (game.totalTime - this.chestBounceStartedAt) / 1000;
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
        if (pose.revealing && !roll.revealed) {
            roll.revealed = true;
            const next = this.pendingContent?.chestIcon ?? null;
            if (next) {
                this.chestSprite.spriteFrame = next;
                this.syncChestWhite();
                this.syncChestAura(this.pendingContent?.lv ?? 0);
            }
        }
    }
}
