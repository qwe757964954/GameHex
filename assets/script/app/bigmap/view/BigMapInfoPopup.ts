import { _decorator, Button, Color, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { EventMgr } from '../../../framework/event/EventMgr';
import { CommonTips } from '../../common/CommonTips';
import { RewardItemView } from '../../common/RewardItemView';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { BIGMAP_BUTTON_COLORS } from './BigMapTheme';

const { ccclass, property } = _decorator;

export interface IBigMapInfoPopupAction {
    readonly text: string;
    readonly enabled: boolean;
}

export interface IBigMapInfoPopupDrop {
    readonly resId: number;
    readonly amount: number;
}

/** 己方出战阵容战力 vs 目标推荐战力的三档评估。 */
export type BigMapInfoPopupPowerEdge = 'advantage' | 'even' | 'disadvantage';

/** 目标详情模式（野怪）数据；缺省时弹窗走纯文字详情模式。 */
export interface IBigMapInfoPopupDetail {
    readonly unlocked: boolean;
    readonly statusText: string;
    readonly modeText: string;
    readonly monsterArt: SpriteFrame | null;
    readonly powerText: string;
    readonly staminaText: string;
    readonly advantageText: string;
    readonly advantageEdge: BigMapInfoPopupPowerEdge;
    readonly firstKillDrops: readonly IBigMapInfoPopupDrop[];
    readonly normalDrops: readonly IBigMapInfoPopupDrop[];
    readonly firstKillClaimed: boolean;
    readonly firstKillTabText: string;
    readonly normalTabText: string;
    readonly lineupPowerText: string;
}

export interface IBigMapInfoPopupContent {
    readonly eventScope?: string;
    readonly title: string;
    readonly body: string;
    readonly icon: SpriteFrame | null;
    readonly primary: IBigMapInfoPopupAction | null;
    readonly secondary: IBigMapInfoPopupAction | null;
    readonly attack?: (IBigMapInfoPopupAction & { readonly roleId: string }) | null;
    readonly detail?: IBigMapInfoPopupDetail | null;
}

type BigMapInfoTab = 'firstKill' | 'normal';

const TAB_TEXT_COLORS: Record<'active' | 'inactive', Readonly<Color>> = {
    active: new Color(75, 48, 27, 255),
    inactive: new Color(92, 64, 40, 255),
};

const STATUS_DOT_COLORS: Record<'unlocked' | 'locked', Readonly<Color>> = {
    unlocked: new Color(255, 255, 255, 255),
    locked: new Color(120, 120, 120, 255),
};

const INFO_POPUP_HELP_TEXT = Object.freeze({
    title: '挑战说明',
    content: '首杀奖励：首次击败目标可领取全部首杀奖励，领取后不再显示「必得」角标。\n'
        + '战力对比：己方出战阵容战力达到推荐战力的 1.2 倍为「战力优势」，0.8~1.2 倍为「势均力敌」，低于 0.8 倍为「战力不足」。\n'
        + '攻打将消耗对应行动力；点击出战阵容可切换编队，战力会同步刷新。',
    sureText: '知道了',
});

@ccclass('BigMapInfoPopup')
export class BigMapInfoPopup extends PopupBase {
    static prefabPath = 'ui/BigMapInfoPopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Label) private infoBody: Label = null!;
    @property(Sprite) private infoThumbnail: Sprite = null!;
    @property(Button) private closeButton: Button = null!;
    @property(Button) private primaryButton: Button = null!;
    @property(Button) private secondaryButton: Button = null!;
    @property(Label) private primaryLabel: Label = null!;
    @property(Label) private secondaryLabel: Label = null!;
    @property(Button) private attackButton: Button = null!;
    @property(Label) private attackLabel: Label = null!;

    @property(Node) private infoLayout: Node = null!;
    @property([Node]) private detailNodes: Node[] = [];

    @property(Label) private statusLabel: Label = null!;
    @property(Sprite) private statusDot: Sprite = null!;
    @property(Label) private modeLabel: Label = null!;
    @property(Button) private helpButton: Button = null!;
    @property(Sprite) private monsterArt: Sprite = null!;
    @property(Label) private powerLabel: Label = null!;
    @property(Sprite) private advantageBadge: Sprite = null!;
    @property(Label) private advantageLabel: Label = null!;
    @property(Label) private staminaLabel: Label = null!;

    @property(Button) private firstTabButton: Button = null!;
    @property(Label) private firstTabLabel: Label = null!;
    @property(Button) private normalTabButton: Button = null!;
    @property(Label) private normalTabLabel: Label = null!;
    @property(Node) private mustDropBadge: Node = null!;
    @property([Node]) private rewardSlots: Node[] = [];
    @property(Button) private lineupButton: Button = null!;
    @property(Label) private lineupPowerLabel: Label = null!;

    @property(SpriteFrame) private tabActiveFrame: SpriteFrame | null = null;
    @property(SpriteFrame) private tabInactiveFrame: SpriteFrame | null = null;
    @property(SpriteFrame) private badgeAdvantageFrame: SpriteFrame | null = null;
    @property(SpriteFrame) private badgeEvenFrame: SpriteFrame | null = null;
    @property(SpriteFrame) private badgeDisadvantageFrame: SpriteFrame | null = null;

    private eventScope = '';
    private attackRoleId = '';
    private primaryBaseColor: Color = null!;
    private secondaryBaseColor: Color = null!;
    private currentDetail: IBigMapInfoPopupDetail | null = null;
    private activeTab: BigMapInfoTab = 'firstKill';
    private firstTabSprite: Sprite | null = null;
    private normalTabSprite: Sprite | null = null;
    private defaultMonsterFrame: SpriteFrame | null = null;
    private rewardViews: (RewardItemView | null)[] = [];

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.primaryButton.node.on(Button.EventType.CLICK, this.onPrimary, this);
        this.secondaryButton.node.on(Button.EventType.CLICK, this.onSecondary, this);
        this.attackButton.node.on(Button.EventType.CLICK, this.onAttack, this);
        this.firstTabButton.node.on(Button.EventType.CLICK, this.onSelectFirstTab, this);
        this.normalTabButton.node.on(Button.EventType.CLICK, this.onSelectNormalTab, this);
        this.helpButton.node.on(Button.EventType.CLICK, this.onHelp, this);
        this.lineupButton.node.on(Button.EventType.CLICK, this.onEditLineup, this);
        this.firstTabSprite = this.firstTabButton.node.getComponent(Sprite);
        this.normalTabSprite = this.normalTabButton.node.getComponent(Sprite);
        this.defaultMonsterFrame = this.monsterArt.spriteFrame;
        this.rewardViews = this.rewardSlots.map((slot) => slot.getComponent(RewardItemView));
        this.primaryBaseColor = this.primaryLabel.color.clone();
        this.secondaryBaseColor = this.secondaryLabel.color.clone();
    }

    protected onOpen(content?: IBigMapInfoPopupContent): void {
        if (content?.eventScope) this.eventScope = content.eventScope;
        this.render(content ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }

    private onAttack(): void { this.sendIntent({ kind: BigMapIntent.AttackPlayer, roleId: this.attackRoleId }); }
    private onPrimary(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private onSecondary(): void { this.sendIntent({ kind: BigMapIntent.Secondary }); }
    private onSelectFirstTab(): void { this.selectTab('firstKill'); }
    private onSelectNormalTab(): void { this.selectTab('normal'); }
    private onEditLineup(): void {
        if (!this.currentDetail) return;
        this.sendIntent({ kind: BigMapIntent.EditLineup });
    }
    private onHelp(): void {
        void CommonTips.open({
            userData: {
                title: INFO_POPUP_HELP_TEXT.title,
                content: INFO_POPUP_HELP_TEXT.content,
                sureText: INFO_POPUP_HELP_TEXT.sureText,
                showCancel: false,
            },
        });
    }

    setEventScope(scope: string): void { this.eventScope = scope; }
    private sendIntent(intent: BigMapIntentEvent): void {

        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }

    render(content: IBigMapInfoPopupContent | null): void {
        if (!content) return;
        this.titleLabel.string = content.title;
        this.attackRoleId = content.attack?.roleId ?? '';
        if (content.detail) {
            this.renderDetail(content.detail);
        } else {
            this.renderTextContent(content);
        }
        this.renderButton(this.attackButton, this.attackLabel, content.attack ?? null, this.primaryBaseColor);
        this.renderButton(this.primaryButton, this.primaryLabel, content.primary, this.primaryBaseColor);
        this.renderButton(this.secondaryButton, this.secondaryLabel, content.secondary, this.secondaryBaseColor);
    }

    /** 纯文字详情（驻守玩家 / 其他基地防御 / 迁城确认 / 无战斗配置的野怪）。 */
    private renderTextContent(content: IBigMapInfoPopupContent): void {
        this.currentDetail = null;
        this.showDetailMode(false);
        this.infoLayout.active = true;
        this.infoBody.string = content.body;
        this.infoThumbnail.spriteFrame = content.icon;
        this.infoThumbnail.node.active = !!content.icon;
    }

    /** 目标详情模式（野怪）：战情卡 + 双页签奖励 + 出战阵容条。 */
    private renderDetail(detail: IBigMapInfoPopupDetail): void {
        this.currentDetail = detail;
        this.infoLayout.active = false;
        this.showDetailMode(true);
        this.infoBody.string = '';
        this.statusLabel.string = detail.statusText;
        this.statusDot.color = detail.unlocked ? STATUS_DOT_COLORS.unlocked : STATUS_DOT_COLORS.locked;
        this.modeLabel.string = detail.modeText;
        this.monsterArt.spriteFrame = detail.monsterArt ?? this.defaultMonsterFrame;
        this.powerLabel.string = detail.powerText;
        this.staminaLabel.string = detail.staminaText;
        this.advantageLabel.string = detail.advantageText;
        this.advantageBadge.spriteFrame = this.edgeFrameOf(detail.advantageEdge);
        this.lineupPowerLabel.string = detail.lineupPowerText;
        if (this.activeTab === 'firstKill' && detail.firstKillDrops.length === 0) this.activeTab = 'normal';
        if (this.activeTab === 'normal' && detail.normalDrops.length === 0) this.activeTab = 'firstKill';
        this.applyTab();
    }

    private showDetailMode(visible: boolean): void {
        for (const node of this.detailNodes) node.active = visible;
    }

    private selectTab(tab: BigMapInfoTab): void {
        if (!this.currentDetail || this.activeTab === tab) return;
        if (tab === 'firstKill' && this.currentDetail.firstKillDrops.length === 0) return;
        if (tab === 'normal' && this.currentDetail.normalDrops.length === 0) return;
        this.activeTab = tab;
        this.applyTab();
    }

    private applyTab(): void {
        const detail = this.currentDetail;
        if (!detail) return;
        const firstActive = this.activeTab === 'firstKill';
        if (this.firstTabSprite) this.firstTabSprite.spriteFrame = firstActive ? this.tabActiveFrame : this.tabInactiveFrame;
        if (this.normalTabSprite) this.normalTabSprite.spriteFrame = firstActive ? this.tabInactiveFrame : this.tabActiveFrame;
        this.firstTabLabel.string = detail.firstKillTabText;
        this.normalTabLabel.string = detail.normalTabText;
        this.firstTabLabel.color = firstActive ? TAB_TEXT_COLORS.active : TAB_TEXT_COLORS.inactive;
        this.normalTabLabel.color = firstActive ? TAB_TEXT_COLORS.inactive : TAB_TEXT_COLORS.active;
        this.mustDropBadge.active = firstActive && !detail.firstKillClaimed;
        this.renderRewards(firstActive ? detail.firstKillDrops : detail.normalDrops);
    }

    private renderRewards(drops: readonly IBigMapInfoPopupDrop[]): void {
        for (let i = 0; i < this.rewardSlots.length; i++) {
            const slot = this.rewardSlots[i];
            const drop = drops[i];
            if (!drop) {
                slot.active = false;
                continue;
            }
            slot.active = true;
            this.rewardViews[i]?.render({ resId: drop.resId, amount: drop.amount });
        }
    }

    private edgeFrameOf(edge: BigMapInfoPopupPowerEdge): SpriteFrame | null {
        if (edge === 'even') return this.badgeEvenFrame ?? this.badgeAdvantageFrame;
        if (edge === 'disadvantage') return this.badgeDisadvantageFrame ?? this.badgeAdvantageFrame;
        return this.badgeAdvantageFrame;
    }

    private renderButton(button: Button, label: Label, action: IBigMapInfoPopupAction | null, baseColor: Color): void {
        button.node.active = action !== null;
        label.string = action?.text ?? '';
        const enabled = action?.enabled ?? false;
        button.interactable = enabled;
        label.color = enabled ? baseColor : BIGMAP_BUTTON_COLORS.disabledText;
    }
}