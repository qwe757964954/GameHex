import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FriendAvatarLoader } from './FriendAvatar';
import { FriendRowEvent } from './FriendEvents';
import type { IFriendRowView } from './FriendTable';

const { ccclass, property } = _decorator;

@ccclass('FriendGetEndRow')
export class FriendGetEndRow extends Component {
    @property({ type: Sprite, tooltip: 'Background：行底框（本节点上的 cc.Sprite，`fd_row_bg` 九宫格）' })
    background: Sprite = null;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像框（`fd_head_frame`，81×81）' })
    headFrame: Sprite = null;

    @property({ type: Sprite, tooltip: 'Icon：头像（50×50，运行时按 `CmdFriend.img` 加载）' })
    icon: Sprite = null;

    @property({ type: Sprite, tooltip: 'LvTag：等级标签底（`fd_lv_tag`，40×40）' })
    lvTag: Sprite = null;

    @property({ type: Label, tooltip: 'Lv：等级数字' })
    lvLabel: Label = null;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'Power：战力文案' })
    powerLabel: Label = null;

    @property({ type: Label, tooltip: 'EndNum：右侧「体力数:N」（右对齐，空串时整块隐藏）' })
    endNumLabel: Label = null;

    @property({ type: Node, tooltip: 'ActionBtn：领取按钮（金色底图）' })
    actionButton: Node = null;

    private avatar: FriendAvatarLoader | null = null;
    private friendId = '';

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.icon);
        this.actionButton.on(Button.EventType.CLICK, this.emitAction, this);
    }

    render(view: IFriendRowView): void {
        this.friendId = view.id;
        this.lvLabel.string = view.level;
        this.nameLabel.string = view.name;
        this.powerLabel.string = view.powerText;
        this.avatar?.apply(view.avatarId);

        this.endNumLabel.string = view.endNumText;
        this.endNumLabel.node.active = view.endNumText.length > 0;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitAction(): void {
        if (!this.friendId) return;
        EventMgr.instance.emit(FriendRowEvent.GetEnd, this.friendId);
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
