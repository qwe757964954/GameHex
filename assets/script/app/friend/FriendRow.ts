import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FriendAvatarLoader } from './FriendAvatar';
import { friendTint } from './FriendArt';
import { FriendRowEvent } from './FriendEvents';
import { FriendTab, type IFriendRowView } from './FriendTable';

const { ccclass, property } = _decorator;

const ACTION_WIDTH = 110;
const ACTION_HEIGHT = 55;
const ROW_HEIGHT = 122;
const ROW_WIDTH_ADD = 506;
const ROW_WIDTH_SCROLL = 493;
const GROUP_OFFSET_X_SCROLL = 6.5;
const CHAT_X_ADD = 75;
const CHAT_X_SCROLL = 81.5;
const ACTION_X_ADD = 177.5;
const ACTION_X_SCROLL = 172;
const DELETE_X_ADD = 165.5;
const DELETE_X_SCROLL = 172;
const CHECK_X_ADD = -227;
const CHECK_X_SCROLL = -220.5;

export interface IFriendRowArt {
    readonly actionGreen: SpriteFrame | null;
    readonly actionYellow: SpriteFrame | null;
    readonly actionTan: SpriteFrame | null;
    readonly frameBlue: SpriteFrame | null;
    readonly frameRed: SpriteFrame | null;
    readonly frameGreen: SpriteFrame | null;
    readonly frameMuted: SpriteFrame | null;
    readonly dotOnline: SpriteFrame | null;
    readonly dotOffline: SpriteFrame | null;
}

@ccclass('FriendRow')
export class FriendRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：行底框（九宫格）' })
    background: Sprite = null!;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像框（avatar_frame_*）' })
    headFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：头像（运行时按 CmdFriend.img 加载）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Lv：等级数字' })
    lvLabel: Label = null!;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Power：战力与在线状态' })
    powerLabel: Label = null!;

    @property({ type: Node, tooltip: 'Group：左侧那一组（删除模式下整组右移）' })
    shiftGroup: Node = null!;

    @property({ type: Sprite, tooltip: 'Dot：在线状态点' })
    onlineDot: Sprite = null!;

    @property({ type: Node, tooltip: 'ChatBtn：私聊按钮（仅好友列表页签显示）' })
    chatButton: Node = null!;

    @property({ type: Node, tooltip: 'ActionBtn：主按钮（赠体力 / 领体力 / 申请 / 移出）' })
    actionButton: Node = null!;

    @property({ type: Sprite, tooltip: 'ActionBtn：按钮底图' })
    actionBackground: Sprite = null!;

    @property({ type: Label, tooltip: 'ActionBtn/Label：主按钮文案' })
    actionLabel: Label = null!;

    @property({ type: Node, tooltip: 'CheckBtn：勾选框（仅好友列表页签的删除模式显示）' })
    checkButton: Node = null!;

    @property({ type: Node, tooltip: 'CheckBtn/Mark：对勾（勾选时显示）' })
    checkMark: Node = null!;

    @property({ type: Node, tooltip: 'DeleteBtn：删除按钮（仅好友列表页签的删除模式显示）' })
    deleteButton: Node = null!;

    private avatar: FriendAvatarLoader | null = null;
    private normalGroupPosition: Vec3 | null = null;
    private deleteGroupAnchor: Node | null = null;
    private friendId = '';

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.icon);
        this.normalGroupPosition = this.shiftGroup.position.clone();
        this.deleteGroupAnchor = this.node.getChildByName('DeleteGroupAnchor');
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
        this.chatButton.on(Button.EventType.CLICK, this.emitChat, this);
        this.checkButton.on(Button.EventType.CLICK, this.emitCheck, this);
        this.deleteButton.on(Button.EventType.CLICK, this.emitDelete, this);
    }

    render(view: IFriendRowView, art?: IFriendRowArt | null, tab: FriendTab = FriendTab.List): void {
        this.friendId = view.id;

        const tint = friendTint(view.actionGray);
        const gray = new Color(tint[0], tint[1], tint[2], 255);
        const white = new Color(255, 255, 255, 255);
        const tan = view.actionColor === 'tan';

        const frame = art
            ? view.actionColor === 'yellow' ? art.actionYellow : tan ? art.actionTan : art.actionGreen
            : null;
        if (frame) this.actionBackground.spriteFrame = frame;
        this.actionBackground.color = view.actionGray ? gray : white;

        const headFrame = art
            ? view.frameColor === 'red' ? art.frameRed
                : view.frameColor === 'green' ? art.frameGreen
                    : view.frameColor === 'muted' ? art.frameMuted : art.frameBlue
            : null;
        if (headFrame) this.headFrame.spriteFrame = headFrame;

        const dot = view.online ? art?.dotOnline ?? null : art?.dotOffline ?? null;
        if (dot) this.onlineDot.spriteFrame = dot;
        this.onlineDot.node.active = view.showOnlineDot;

        this.lvLabel.string = view.level;
        this.nameLabel.string = view.name;
        this.powerLabel.string = view.durationText ? `${view.powerText} · ${view.durationText}` : view.powerText;
        this.avatar?.apply(view.avatarId);

        const add = tab === FriendTab.Add;
        const rowWidth = add ? ROW_WIDTH_ADD : ROW_WIDTH_SCROLL;
        const groupOffsetX = add ? 0 : GROUP_OFFSET_X_SCROLL;
        const rowTransform = this.node.getComponent(UITransform);
        if (rowTransform) rowTransform.setContentSize(rowWidth, ROW_HEIGHT);
        const groupTransform = this.shiftGroup.getComponent(UITransform);
        if (groupTransform) groupTransform.setContentSize(rowWidth, ROW_HEIGHT);

        this.chatButton.active = view.showChat;
        this.deleteButton.active = view.showDelete;

        const target = view.showCheck ? this.deleteGroupAnchor?.position : this.normalGroupPosition;
        if (target) this.shiftGroup.setPosition(target.x + groupOffsetX, target.y, 0);
        this.chatButton.setPosition(add ? CHAT_X_ADD : CHAT_X_SCROLL, 0, 0);
        this.deleteButton.setPosition(add ? DELETE_X_ADD : DELETE_X_SCROLL, 0, 0);
        this.checkButton.setPosition(add ? CHECK_X_ADD : CHECK_X_SCROLL, 0, 0);

        this.actionButton.active = view.showAction;
        this.actionLabel.string = view.actionText;
        const size = this.actionButton.getComponent(UITransform);
        if (size) size.setContentSize(ACTION_WIDTH, ACTION_HEIGHT);
        this.actionButton.setPosition(add ? ACTION_X_ADD : ACTION_X_SCROLL, 0, 0);
        this.actionLabel.fontSize = 26;
        this.actionLabel.enableOutline = !tan;
        this.actionLabel.outlineColor = view.actionColor === 'green'
            ? new Color(38, 89, 35, 255)
            : new Color(106, 61, 18, 255);
        this.actionLabel.color = tan
            ? new Color(74, 51, 32, 255)
            : view.actionGray ? gray : new Color(255, 250, 240, 255);
        const button = this.actionButton.getComponent(Button);
        if (button) button.interactable = view.actionEnabled;

        this.checkButton.active = view.showCheck;
        this.checkMark.active = view.showCheck && view.checkSelected;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitAction(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Action, this.friendId);
    }

    private emitChat(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Chat, this.friendId);
    }

    private emitCheck(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Check, this.friendId);
    }

    private emitDelete(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.Remove, this.friendId);
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
