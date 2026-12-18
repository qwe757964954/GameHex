import { _decorator, Button, Component, Label, Node, Sprite, Vec3 } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';

const { ccclass, property } = _decorator;

@ccclass('ChatRecruitRow')
export class ChatRecruitRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：招募项底板（ct_recruit_bg，九宫格）' })
    background: Sprite = null;

    @property({ type: Node, tooltip: 'Head：头像框整节点（框 + 头像一起挪）' })
    headNode: Node = null;

    @property({ type: Sprite, tooltip: 'Head/Icon：头像（运行时按 img 加载）' })
    headIcon: Sprite = null;

    @property({ type: Label, tooltip: 'Name：玩家名（自己右对齐、别人左对齐）' })
    nameLabel: Label = null;

    @property({ type: Node, tooltip: 'InfoGroup：关卡名 / 宣言 / 战力 / 加入按钮的容器（整组平移）' })
    infoGroup: Node = null;

    @property({ type: Label, tooltip: 'InfoGroup/Stage：关卡名' })
    stageLabel: Label = null;

    @property({ type: Label, tooltip: 'InfoGroup/Declare：宣言（老端恒写空串）' })
    declareLabel: Label = null;

    @property({ type: Label, tooltip: 'InfoGroup/Power：战力文案' })
    powerLabel: Label = null;

    @property({ type: Node, tooltip: 'InfoGroup/JoinBtn：点击加入（挂 cc.Button）' })
    joinButton: Node = null;

    @property({ type: Label, tooltip: 'InfoGroup/JoinBtn/Label：按钮文案' })
    joinLabel: Label = null;

    onJoin: (() => void) | null = null;
    onHead: (() => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;
    private selfLayout: Node | null = null;
    private readonly normalPositions = new Map<Node, Vec3>();

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => this.headIcon);
        this.selfLayout = this.node.getChildByName('SelfLayout');
        this.normalPositions.set(this.background.node, this.background.node.position.clone());
        this.normalPositions.set(this.headNode, this.headNode.position.clone());
        this.normalPositions.set(this.nameLabel.node, this.nameLabel.node.position.clone());
        this.normalPositions.set(this.infoGroup, this.infoGroup.position.clone());
        this.joinButton.on(Button.EventType.CLICK, this.emitJoin, this);
        this.headNode.on(Button.EventType.CLICK, this.emitHead, this);
    }

    private applyLayout(isSelf: boolean): void {
        const apply = (node: Node, markerName: string): void => {
            const marker = isSelf ? this.selfLayout?.getChildByName(markerName) : null;
            const local = marker?.position ?? this.normalPositions.get(node);
            if (local) node.setPosition(local.x, local.y, node.position.z);
        };
        apply(this.background.node, 'Background');
        apply(this.headNode, 'Head');
        apply(this.nameLabel.node, 'Name');
        apply(this.infoGroup, 'InfoGroup');
    }

    render(
        name: string,
        stageName: string,
        powerText: string,
        avatarId: string,
        isSelf: boolean,
        buttonText: string,
    ): void {
        this.applyLayout(isSelf);

        this.nameLabel.string = name;
        this.nameLabel.horizontalAlign = isSelf ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.LEFT;

        this.stageLabel.string = stageName;
        this.declareLabel.string = '';
        this.powerLabel.string = powerText;

        this.avatar?.apply(avatarId);

        this.joinLabel.string = buttonText;
        const button = this.joinButton.getComponent(Button);
        button.interactable = !isSelf;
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
