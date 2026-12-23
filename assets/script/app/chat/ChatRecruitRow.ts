import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

export interface IChatRecruitView {
    readonly name: string;
    readonly stageName: string;
    readonly powerText: string;
    readonly avatarId: string;
    readonly isSelf: boolean;
    readonly buttonText: string;
    readonly tagText: string;
    readonly timeText: string;
    readonly level: number;
    readonly frame?: SpriteFrame | null;
}

@ccclass('ChatRecruitRow')
export class ChatRecruitRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：招募项底板（bg_chat_card，九宫格）' })
    background: Sprite = null!;

    @property({ type: Node, tooltip: 'Head：头像框整节点（可点击）' })
    headNode: Node = null!;

    @property({ type: Sprite, tooltip: 'Head/Icon：头像（运行时按 img 加载）' })
    headIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Head/Frame：头像框' })
    headFrame: Sprite = null!;

    @property({ type: Node, tooltip: 'Head/Level：等级角标' })
    levelRoot: Node = null!;

    @property({ type: Label, tooltip: 'Head/Level/Label：等级数字' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'Name：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Node, tooltip: 'Tag：招募类型标签' })
    tagNode: Node = null!;

    @property({ type: Label, tooltip: 'Tag/Label：标签文案' })
    tagLabel: Label = null!;

    @property({ type: Label, tooltip: 'Time：发布时间' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: 'Stage：关卡名' })
    stageLabel: Label = null!;

    @property({ type: Label, tooltip: 'Power：战力文案' })
    powerLabel: Label = null!;

    @property({ type: Node, tooltip: 'JoinBtn：点击加入（挂 cc.Button）' })
    joinButton: Node = null!;

    @property({ type: Label, tooltip: 'JoinBtn/Label：按钮文案' })
    joinLabel: Label = null!;

    onJoin: (() => void) | null = null;
    onHead: (() => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.headIcon);
        const join = this.joinButton.getComponent(Button);
        if (join) join.node.on(Button.EventType.CLICK, this.emitJoin, this);
        const head = this.headNode.getComponent(Button);
        if (head) head.node.on(Button.EventType.CLICK, this.emitHead, this);
    }

    render(view: IChatRecruitView): void {
        this.nameLabel.string = view.name;
        this.tagNode.active = view.tagText.length > 0;
        this.tagLabel.string = view.tagText;
        this.timeLabel.string = view.timeText;
        this.stageLabel.string = view.stageName;
        this.powerLabel.string = view.powerText;

        const level = view.level > 0 ? view.level : 0;
        this.levelRoot.active = level > 0;
        this.levelLabel.string = level > 0 ? String(level) : '';
        if (view.frame) this.headFrame.spriteFrame = view.frame;

        this.avatar?.apply(view.avatarId);

        this.joinLabel.string = view.buttonText;
        const button = this.joinButton.getComponent(Button);
        if (button) button.interactable = !view.isSelf;
    }

    hide(): void {
        this.node.active = false;
    }

    private emitJoin(): void {
        this.onJoin?.();
    }

    private emitHead(): void {
        this.onHead?.();
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }
}