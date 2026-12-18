import { _decorator, Button, Component, Label, Sprite } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

@ccclass('ChatAtRow')
export class ChatAtRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：底框（fd_row_bg，九宫格）' })
    background: Sprite = null;

    @property({ type: Sprite, tooltip: 'Head/Icon：头像（运行时按 img 加载）' })
    headIcon: Sprite = null;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'Server：区服名' })
    serverLabel: Label = null;

    onPick: (() => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.headIcon);
        this.node.on(Button.EventType.CLICK, this.emitPick, this);
    }

    render(name: string, server: string, avatarId: string): void {
        this.nameLabel.string = name;
        this.serverLabel.string = server;
        this.avatar?.apply(avatarId);
    }

    hide(): void {
        this.node.active = false;
    }

    private emitPick(): void {
        this.onPick?.();
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
