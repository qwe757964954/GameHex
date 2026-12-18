import { _decorator, Component, Label, Node, RichText, Sprite } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

@ccclass('ChatPrivateBubble')
export class ChatPrivateBubble extends Component {
    @property({ type: Node, tooltip: 'Left：对方发的（425×143）' })
    leftGroup: Node = null;

    @property({ type: Sprite, tooltip: 'Left/Head/Icon：头像' })
    leftHead: Sprite = null;

    @property({ type: Label, tooltip: 'Left/Name：玩家名' })
    leftName: Label = null;

    @property({ type: RichText, tooltip: 'Left/Msg：正文（必须是 RichText）' })
    leftMsg: RichText = null;

    @property({ type: Node, tooltip: 'Right：我发的（425×113）' })
    rightGroup: Node = null;

    @property({ type: Sprite, tooltip: 'Right/Head/Icon：头像' })
    rightHead: Sprite = null;

    @property({ type: Label, tooltip: 'Right/Name：玩家名' })
    rightName: Label = null;

    @property({ type: RichText, tooltip: 'Right/Msg：正文（必须是 RichText）' })
    rightMsg: RichText = null;

    private avatar: FriendAvatarLoader | null = null;

    private lastSelf: boolean | null = null;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => (this.lastSelf ? this.rightHead : this.leftHead));
    }

    render(isSelf: boolean, name: string, rich: string, avatarId: string): void {
        if (this.lastSelf !== isSelf) {
            this.lastSelf = isSelf;
            this.avatar?.invalidate();
        }

        this.leftGroup.active = !isSelf;
        this.rightGroup.active = isSelf;

        this.leftName.string = name;
        this.leftMsg.string = rich;
        this.rightName.string = name;
        this.rightMsg.string = rich;

        this.avatar?.apply(avatarId);
    }

    hide(): void {
        this.node.active = false;
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}
