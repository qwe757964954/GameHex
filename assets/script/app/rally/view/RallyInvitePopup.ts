import { _decorator, Button, Color, Label, Node, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { FriendAvatarLoader } from '../../friend/FriendAvatar';
import {
    RallyIntent,
    RallyUiEvent,
    RallyViewEvent,
    type IRallyIntentEvent,
    type IRallyRenderEvent,
    type RallyIntentEvent,
} from '../application/RallyEvents';
import type { IRallyInvitePickerView, IRallyInviteTargetView, IRallyViewState } from '../application/RallyViewState';
import { RallyInviteTab } from '../model/RallyTypes';
import { RALLY_TEXT } from './RallyText';

const { ccclass, property } = _decorator;

const INVITE_SLOT_COUNT = 15;
const INVITE_ROW_HEIGHT = 116;
const INVITE_ROW_PITCH = 128;
const INVITE_TOP_PAD = 8;
const INVITE_WIDTH = 536;
const TAB_NORMAL_COLOR = new Color(107, 74, 34, 255);
const TAB_SELECTED_COLOR = new Color(255, 244, 216, 255);
const INVITED_TEXT_COLOR = new Color(138, 98, 56, 255);
const INVITE_TEXT_COLOR = new Color(255, 255, 255, 255);

export interface IRallyInvitePopupData {
    readonly eventScope: string;
    readonly state: IRallyViewState | null;
}

@ccclass('RallyInvitePopup')
export class RallyInvitePopup extends PopupBase {
    static prefabPath = 'ui/RallyInvitePopup';

    @property(Label) private titleLabel: Label = null!;
    @property(Button) private recommendTabButton: Button = null!;
    @property(Button) private friendTabButton: Button = null!;
    @property(Sprite) private recommendTabSprite: Sprite = null!;
    @property(Sprite) private friendTabSprite: Sprite = null!;
    @property(Label) private recommendTabLabel: Label = null!;
    @property(Label) private friendTabLabel: Label = null!;
    @property(SpriteFrame) private tabNormalFrame: SpriteFrame = null!;
    @property(SpriteFrame) private tabSelectedFrame: SpriteFrame = null!;
    @property(Label) private emptyLabel: Label = null!;
    @property(Node) private listContent: Node = null!;
    @property(ScrollView) private listScroll: ScrollView = null!;
    @property({ type: [Node] }) private listRows: Node[] = [];
    @property({ type: [Sprite] }) private rowAvatars: Sprite[] = [];
    @property({ type: [Node] }) private rowLevelBadges: Node[] = [];
    @property({ type: [Label] }) private rowLevelLabels: Label[] = [];
    @property({ type: [Node] }) private rowOnlineDots: Node[] = [];
    @property({ type: [Label] }) private rowNameLabels: Label[] = [];
    @property({ type: [Label] }) private rowDetailLabels: Label[] = [];
    @property({ type: [Button] }) private inviteButtons: Button[] = [];
    @property({ type: [Label] }) private rowInviteCaptions: Label[] = [];
    @property(SpriteFrame) private inviteFrame: SpriteFrame = null!;
    @property(SpriteFrame) private invitedFrame: SpriteFrame = null!;
    @property(Button) private recruitButton: Button = null!;
    @property(Button) private inviteAllButton: Button = null!;
    @property(Label) private recruitHintLabel: Label = null!;
    @property(Label) private inviteAllHintLabel: Label = null!;
    @property(Button) private closeButton: Button = null!;

    private eventScope = '';
    private picker: IRallyInvitePickerView | null = null;
    private targetIds: string[] = [];
    private avatarLoaders: FriendAvatarLoader[] = [];
    private inviteSprites: Array<Sprite | null> = [];
    private renderedTab: RallyInviteTab | null = null;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseButton, this);
        this.recruitButton.node.on(Button.EventType.CLICK, this.onRecruitButton, this);
        this.inviteAllButton.node.on(Button.EventType.CLICK, this.onInviteAllButton, this);
        this.recommendTabButton.node.on(Button.EventType.CLICK, this.onRecommendTabButton, this);
        this.friendTabButton.node.on(Button.EventType.CLICK, this.onFriendTabButton, this);
        this.recruitHintLabel.string = RALLY_TEXT.inviteRecruitHint;
        this.inviteAllHintLabel.string = RALLY_TEXT.inviteAllHint;
        this.avatarLoaders = this.rowAvatars.map((sprite) => new FriendAvatarLoader(() => sprite));
        this.inviteSprites = this.inviteButtons.map((button) => button.getComponent(Sprite));
        this.bindInviteButtons();
    }

    protected onOpen(userData?: IRallyInvitePopupData): void {
        this.eventScope = userData?.eventScope ?? '';
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        this.render(userData?.state ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        EventMgr.instance.offTarget(this);
        this.targetIds = [];
        this.renderedTab = null;
        for (const loader of this.avatarLoaders) loader.invalidate();
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: RallyIntent.CloseInvite });
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (!event || event.scope !== this.eventScope) return;
        this.render(event.state);
    }

    render(state: IRallyViewState | null): void {
        this.titleLabel.string = RALLY_TEXT.inviteTitle;
        const picker = state?.invitePicker ?? null;
        this.picker = picker;
        if (!picker) {
            this.renderEmpty();
            return;
        }
        this.renderTabs(picker.activeTab);
        this.emptyLabel.node.active = picker.loading || picker.empty;
        this.emptyLabel.string = picker.loading ? RALLY_TEXT.inviteLoading : RALLY_TEXT.inviteEmpty;
        const targets = picker.targets;
        const contentTransform = this.listContent.getComponent(UITransform);
        if (contentTransform) {
            const contentHeight = INVITE_TOP_PAD * 2 + targets.length * INVITE_ROW_HEIGHT
                + Math.max(0, targets.length - 1) * (INVITE_ROW_PITCH - INVITE_ROW_HEIGHT);
            const viewport = this.listScroll.node.getComponent(UITransform);
            contentTransform.setContentSize(INVITE_WIDTH, Math.max(contentHeight, viewport.height));
        }
        this.targetIds = [];
        for (let index = 0; index < INVITE_SLOT_COUNT; index += 1) {
            const row = this.listRows[index];
            const target = targets[index];
            row.active = !!target;
            if (!target) {
                this.inviteButtons[index].interactable = false;
                this.rowNameLabels[index].string = '';
                this.rowDetailLabels[index].string = '';
                this.rowLevelBadges[index].active = false;
                this.rowOnlineDots[index].active = false;
                this.avatarLoaders[index]?.apply('');
                continue;
            }
            this.targetIds[index] = target.roleId;
            this.renderRow(index, target, picker);
        }
        this.recruitButton.interactable = picker.canInvite && !picker.loading;
        this.inviteAllButton.interactable = picker.canInviteAll && !picker.loading;
        if (!picker.loading && this.renderedTab !== picker.activeTab) {
            this.renderedTab = picker.activeTab;
            this.listScroll.scrollToTop(0);
        }
    }

    private renderEmpty(): void {
        this.emptyLabel.node.active = true;
        this.emptyLabel.string = RALLY_TEXT.inviteEmpty;
        this.recruitButton.interactable = false;
        this.inviteAllButton.interactable = false;
        for (let index = 0; index < INVITE_SLOT_COUNT; index += 1) {
            this.listRows[index].active = false;
            this.inviteButtons[index].interactable = false;
            this.avatarLoaders[index]?.apply('');
        }
        this.targetIds = [];
    }

    private renderTabs(activeTab: RallyInviteTab): void {
        const friendActive = activeTab !== RallyInviteTab.Recommend;
        this.friendTabSprite.spriteFrame = friendActive ? this.tabSelectedFrame : this.tabNormalFrame;
        this.recommendTabSprite.spriteFrame = friendActive ? this.tabNormalFrame : this.tabSelectedFrame;
        this.friendTabLabel.color = friendActive ? TAB_SELECTED_COLOR : TAB_NORMAL_COLOR;
        this.recommendTabLabel.color = friendActive ? TAB_NORMAL_COLOR : TAB_SELECTED_COLOR;
    }

    private renderRow(index: number, target: IRallyInviteTargetView, picker: IRallyInvitePickerView): void {
        const hasLevel = target.level > 0;
        this.rowLevelBadges[index].active = hasLevel;
        this.rowLevelLabels[index].string = hasLevel ? String(target.level) : '';
        this.rowOnlineDots[index].active = target.online;
        this.rowNameLabels[index].string = target.name || target.roleId;
        const power = target.power || '0';
        const onlineText = target.online ? RALLY_TEXT.inviteOnline : RALLY_TEXT.inviteOffline;
        this.rowDetailLabels[index].string = `${RALLY_TEXT.inviteIncomingPower} ${power} · ${onlineText}`;
        this.rowInviteCaptions[index].string = target.invited ? RALLY_TEXT.inviteAlready : RALLY_TEXT.invite;
        this.rowInviteCaptions[index].color = target.invited ? INVITED_TEXT_COLOR : INVITE_TEXT_COLOR;
        this.rowInviteCaptions[index].enableOutline = !target.invited;
        const sprite = this.inviteSprites[index];
        if (sprite) sprite.spriteFrame = target.invited ? this.invitedFrame : this.inviteFrame;
        this.inviteButtons[index].interactable = picker.canInvite && !target.invited;
        this.avatarLoaders[index]?.apply(target.avatarId);
    }

    private bindInviteButtons(): void {
        const handlers = [
            this.onInviteSlot0, this.onInviteSlot1, this.onInviteSlot2, this.onInviteSlot3, this.onInviteSlot4,
            this.onInviteSlot5, this.onInviteSlot6, this.onInviteSlot7, this.onInviteSlot8, this.onInviteSlot9,
            this.onInviteSlot10, this.onInviteSlot11, this.onInviteSlot12, this.onInviteSlot13, this.onInviteSlot14,
        ];
        for (let index = 0; index < INVITE_SLOT_COUNT; index += 1) {
            this.inviteButtons[index].node.on(Button.EventType.CLICK, handlers[index], this);
        }
    }

    private sendIntent(intent: RallyIntentEvent): void {
        EventMgr.instance.emit(RallyUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent } satisfies IRallyIntentEvent);
    }

    private inviteSlot(slot: number): void {
        const targetId = this.targetIds[slot];
        if (!targetId || !this.picker || !this.picker.canInvite) return;
        this.sendIntent({ kind: RallyIntent.Invite, targetId });
    }

    private onCloseButton(): void { this.closeByButton(); }
    private onRecruitButton(): void { if (this.picker?.canInvite) this.sendIntent({ kind: RallyIntent.Recruit }); }
    private onInviteAllButton(): void { if (this.picker?.canInviteAll) this.sendIntent({ kind: RallyIntent.InviteAllOnline }); }
    private onRecommendTabButton(): void { this.sendIntent({ kind: RallyIntent.SetInviteTab, tab: RallyInviteTab.Recommend }); }
    private onFriendTabButton(): void { this.sendIntent({ kind: RallyIntent.SetInviteTab, tab: RallyInviteTab.Friend }); }
    private onInviteSlot0(): void { this.inviteSlot(0); }
    private onInviteSlot1(): void { this.inviteSlot(1); }
    private onInviteSlot2(): void { this.inviteSlot(2); }
    private onInviteSlot3(): void { this.inviteSlot(3); }
    private onInviteSlot4(): void { this.inviteSlot(4); }
    private onInviteSlot5(): void { this.inviteSlot(5); }
    private onInviteSlot6(): void { this.inviteSlot(6); }
    private onInviteSlot7(): void { this.inviteSlot(7); }
    private onInviteSlot8(): void { this.inviteSlot(8); }
    private onInviteSlot9(): void { this.inviteSlot(9); }
    private onInviteSlot10(): void { this.inviteSlot(10); }
    private onInviteSlot11(): void { this.inviteSlot(11); }
    private onInviteSlot12(): void { this.inviteSlot(12); }
    private onInviteSlot13(): void { this.inviteSlot(13); }
    private onInviteSlot14(): void { this.inviteSlot(14); }
}
