import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

@ccclass('ChatPrivateHead')
export class ChatPrivateHead extends Component {
    @property({ type: Sprite, tooltip: 'Bg：底框（fd_row_bg，九宫格）' })
    background: Sprite = null;

    @property({ type: Sprite, tooltip: 'Head/Icon：头像（运行时按 img 加载）' })
    headIcon: Sprite = null;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null;

    @property({ type: Node, tooltip: 'RemoveBtn：删除按钮（右上角）' })
    removeButton: Node = null;

    onSelect: (() => void) | null = null;
    onRemove: (() => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.headIcon);
        this.node.on(Button.EventType.CLICK, this.onSelectClick, this);
        this.removeButton.on(Button.EventType.CLICK, this.onRemoveTouch, this);
    }

    render(name: string, avatarId: string): void {
        this.nameLabel.string = name;
        this.avatar?.apply(avatarId);
    }

    hide(): void {
        this.node.active = false;
    }

    private onSelectClick(): void {
        this.onSelect?.();
    }

    private onRemoveTouch(): void {
        this.onRemove?.();
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
