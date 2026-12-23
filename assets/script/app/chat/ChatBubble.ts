import { _decorator, Button, Component, Label, Node, RichText, Sprite, SpriteAtlas, SpriteFrame, UITransform } from 'cc';
import { FriendAvatarLoader } from '../friend/FriendAvatar';
import {
    CHAT_BUBBLE_FONT_SIZE,
    CHAT_BUBBLE_LINE_HEIGHT,
    CHAT_BUBBLE_PAD_X,
    CHAT_BUBBLE_PAD_Y,
    CHAT_BUBBLE_TOP,
    chatBubbleMetrics,
    chatTextWidth,
    type IChatBubbleMetrics,
} from './ChatTable';

const { ccclass, property } = _decorator;

const ROW_WIDTH = 540;
const LEFT_HEAD_X = -204;
const RIGHT_HEAD_X = 193;
const HEAD_TOP = 32;
const HEAD_HALF = 50;
const HEADER_TOP = 46;
const LEFT_TAG_X = -106;
const LEFT_NAME_WITH_TAG_X = -66;
const LEFT_NAME_X = -134;
const LEFT_TIME_LIMIT_X = 130;
const NAME_TIME_GAP = 10;
const LEFT_BUBBLE_X = -140;
const RIGHT_NAME_RIGHT = 44;
const RIGHT_TIME_RIGHT = 122;
const RIGHT_BUBBLE_EDGE = 131;
const MSG_TOP = CHAT_BUBBLE_TOP + CHAT_BUBBLE_PAD_Y;

export interface IChatBubbleMeta {
    readonly roleId?: string;
    readonly serverId?: number;
    readonly serverText?: string;
    readonly level?: number;
    readonly timeText?: string;
    readonly frame?: SpriteFrame | null;
    readonly emojiAtlas?: SpriteAtlas | null;
}

@ccclass('ChatBubble')
export class ChatBubble extends Component {
    @property({ type: Node, tooltip: 'Left：别人发的（540×自适应）' })
    leftGroup: Node = null!;

    @property({ type: Node, tooltip: 'Left/Head：头像框整节点（可点击）' })
    leftHeadNode: Node = null!;

    @property({ type: Node, tooltip: 'Left/Name：玩家名节点（可点击）' })
    leftNameNode: Node = null!;

    @property({ type: Sprite, tooltip: 'Left/Head/Icon：头像' })
    leftHead: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Left/Head/Frame：头像框' })
    leftFrame: Sprite = null!;

    @property({ type: Node, tooltip: 'Left/Head/Level：等级角标' })
    leftLevelRoot: Node = null!;

    @property({ type: Label, tooltip: 'Left/Head/Level/Label：等级数字' })
    leftLevelLabel: Label = null!;

    @property({ type: Node, tooltip: 'Left/ServerTag：区服胶囊' })
    leftServerTag: Node = null!;

    @property({ type: Label, tooltip: 'Left/ServerTag/Label：区服文案' })
    leftServerLabel: Label = null!;

    @property({ type: Label, tooltip: 'Left/Name：玩家名' })
    leftName: Label = null!;

    @property({ type: Label, tooltip: 'Left/Time：时间' })
    leftTime: Label = null!;

    @property({ type: Sprite, tooltip: 'Left/Bg：气泡底（九宫格）' })
    leftBg: Sprite = null!;

    @property({ type: RichText, tooltip: 'Left/Msg：正文（必须是 RichText，表情与艾特都靠它）' })
    leftMsg: RichText = null!;

    @property({ type: Node, tooltip: 'Right：自己发的（540×自适应）' })
    rightGroup: Node = null!;

    @property({ type: Sprite, tooltip: 'Right/Head/Icon：头像' })
    rightHead: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Right/Head/Frame：头像框' })
    rightFrame: Sprite = null!;

    @property({ type: Node, tooltip: 'Right/Head/Level：等级角标' })
    rightLevelRoot: Node = null!;

    @property({ type: Label, tooltip: 'Right/Head/Level/Label：等级数字' })
    rightLevelLabel: Label = null!;

    @property({ type: Label, tooltip: 'Right/Name：玩家名' })
    rightName: Label = null!;

    @property({ type: Label, tooltip: 'Right/Time：时间' })
    rightTime: Label = null!;

    @property({ type: Sprite, tooltip: 'Right/Bg：气泡底（九宫格）' })
    rightBg: Sprite = null!;

    @property({ type: RichText, tooltip: 'Right/Msg：正文（必须是 RichText）' })
    rightMsg: RichText = null!;

    onPlayer: ((roleId: string, serverId: number, anchor: Node | null) => void) | null = null;

    private avatar: FriendAvatarLoader | null = null;

    private lastSelf: boolean | null = null;

    private roleId = '';

    private serverId = 0;

    protected onLoad(): void {
        this.avatar = new FriendAvatarLoader(() => (this.lastSelf ? this.rightHead : this.leftHead));
        this.bindTrigger(this.leftHeadNode);
        this.bindTrigger(this.leftNameNode);
    }

    render(isSelf: boolean, name: string, rich: string, avatarId: string, meta: IChatBubbleMeta = {}): number {
        if (this.lastSelf !== isSelf) {
            this.lastSelf = isSelf;
            this.avatar?.invalidate();
        }
        this.roleId = meta.roleId ?? '';
        this.serverId = meta.serverId ?? 0;

        this.leftGroup.active = !isSelf;
        this.rightGroup.active = isSelf;

        const estimated = chatBubbleMetrics(rich);
        const message = isSelf ? this.rightMsg : this.leftMsg;
        const msgWidth = Math.max(1, estimated.width - CHAT_BUBBLE_PAD_X * 2);
        this.applyRichText(message, rich, msgWidth, meta.emojiAtlas ?? null);
        // RichText measures the actual font, word wrapping and atlas images after activation.
        const height = Math.max(estimated.height,
            Math.ceil(message.node.getComponent(UITransform).height) + CHAT_BUBBLE_PAD_Y * 2);
        const rowHeight = estimated.rowHeight + height - estimated.height;
        const metrics = { ...estimated, height, rowHeight };
        this.resizeNode(this.node, ROW_WIDTH, rowHeight);
        this.resizeNode(this.leftGroup, ROW_WIDTH, rowHeight);
        this.resizeNode(this.rightGroup, ROW_WIDTH, rowHeight);

        const level = meta.level ?? 0;
        const levelText = level > 0 ? String(level) : '';
        this.leftLevelRoot.active = level > 0;
        this.rightLevelRoot.active = level > 0;
        this.leftLevelLabel.string = levelText;
        this.rightLevelLabel.string = levelText;

        if (meta.frame) {
            this.leftFrame.spriteFrame = meta.frame;
            this.rightFrame.spriteFrame = meta.frame;
        }

        if (isSelf) this.layoutRight(metrics, rowHeight, meta, name);
        else this.layoutLeft(metrics, rowHeight, meta, name);

        this.avatar?.apply(avatarId);
        return rowHeight;
    }

    hide(): void {
        this.node.active = false;
    }

    protected onDestroy(): void {
        this.avatar?.invalidate();
        this.avatar = null;
    }

    private layoutLeft(
        metrics: IChatBubbleMetrics,
        rowHeight: number,
        meta: IChatBubbleMeta,
        name: string,
    ): void {
        const half = rowHeight / 2;
        this.place(this.leftHeadNode, LEFT_HEAD_X, half - HEAD_TOP - HEAD_HALF);
        const serverText = meta.serverText ?? '';
        this.leftServerTag.active = serverText.length > 0;
        this.leftServerLabel.string = serverText;
        this.place(this.leftServerTag, LEFT_TAG_X, half - HEADER_TOP);
        const nameX = serverText ? LEFT_NAME_WITH_TAG_X : LEFT_NAME_X;
        const nameWidth = Math.min(LEFT_TIME_LIMIT_X - nameX - NAME_TIME_GAP,
            Math.ceil(chatTextWidth(name, this.leftName.fontSize)) + 6);
        this.place(this.leftName.node, nameX, half - HEADER_TOP);
        this.resizeNode(this.leftName.node, Math.max(1, nameWidth), 34);
        this.place(this.leftTime.node, nameX + nameWidth + NAME_TIME_GAP, half - HEADER_TOP);
        this.leftName.string = name;
        this.leftTime.string = meta.timeText ?? '';

        const bubbleX = LEFT_BUBBLE_X + metrics.width / 2;
        const bubbleY = half - CHAT_BUBBLE_TOP - metrics.height / 2;
        this.place(this.leftBg.node, bubbleX, bubbleY);
        this.resizeNode(this.leftBg.node, metrics.width, metrics.height);

        this.place(this.leftMsg.node, LEFT_BUBBLE_X + CHAT_BUBBLE_PAD_X, half - MSG_TOP);
    }

    private layoutRight(
        metrics: IChatBubbleMetrics,
        rowHeight: number,
        meta: IChatBubbleMeta,
        name: string,
    ): void {
        const half = rowHeight / 2;
        this.place(this.rightHead.node.parent, RIGHT_HEAD_X, half - HEAD_TOP - HEAD_HALF);
        this.place(this.rightName.node, RIGHT_NAME_RIGHT, half - HEADER_TOP);
        this.place(this.rightTime.node, RIGHT_TIME_RIGHT, half - HEADER_TOP);
        this.rightName.string = name;
        this.rightTime.string = meta.timeText ?? '';

        const bubbleX = RIGHT_BUBBLE_EDGE - metrics.width / 2;
        const bubbleY = half - CHAT_BUBBLE_TOP - metrics.height / 2;
        this.place(this.rightBg.node, bubbleX, bubbleY);
        this.resizeNode(this.rightBg.node, metrics.width, metrics.height);

        this.place(this.rightMsg.node, RIGHT_BUBBLE_EDGE - metrics.width + CHAT_BUBBLE_PAD_X, half - MSG_TOP);
    }

    private applyRichText(target: RichText, rich: string, width: number, atlas: SpriteAtlas | null): void {
        target.fontSize = CHAT_BUBBLE_FONT_SIZE;
        target.lineHeight = CHAT_BUBBLE_LINE_HEIGHT;
        target.maxWidth = width;
        target.imageAtlas = atlas;
        target.string = rich;
    }

    private place(node: Node, x: number, y: number): void {
        node.setPosition(x, y, node.position.z);
    }

    private resizeNode(node: Node, width: number, height: number): void {
        const ui = node.getComponent(UITransform);
        if (ui) ui.setContentSize(width, height);
    }

    private bindTrigger(node: Node | null): void {
        if (!node) return;
        const button = node.getComponent(Button);
        if (!button) return;
        button.node.on(Button.EventType.CLICK, this.onPlayerTrigger, this);
    }

    private onPlayerTrigger(): void {
        if (!this.roleId || this.lastSelf) return;
        this.onPlayer?.(this.roleId, this.serverId, this.leftHeadNode);
    }
}
