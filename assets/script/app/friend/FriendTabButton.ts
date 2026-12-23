import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';

const { ccclass, property } = _decorator;

const TAB_FONT_SIZE = 32;
const TAB_COLOR_SELECTED = new Color(255, 248, 234, 255);
const TAB_COLOR_NORMAL = new Color(86, 54, 29, 255);
const TAB_OUTLINE_COLOR = new Color(86, 48, 22, 255);

@ccclass('FriendTabButton')
export class FriendTabButton extends Component {
    @property({ type: Sprite, tooltip: 'Bg：页签底图（选中 / 未选 两态切换）' })
    background: Sprite = null;

    @property({ type: Label, tooltip: 'Label：页签文案（好友列表 / 添加好友 / 黑名单）' })
    label: Label = null;

    @property({ type: Button, tooltip: 'Button：本节点上的 cc.Button' })
    button: Button = null;

    @property({ type: Node, tooltip: 'Badge：未读角标整节点（好友页签没有时可空）' })
    badgeRoot: Node | null = null;

    @property({ type: Label, tooltip: 'Badge/Label：未读数' })
    badgeLabel: Label | null = null;

    @property
    selectedHeight = 68;

    @property
    normalHeight = 60;

    private index = 0;

    private clickHandler: ((index: number) => void) | null = null;

    private baseX = 0;

    private baseWidth = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    bind(index: number, clickHandler: (index: number) => void): void {
        this.index = index;
        this.clickHandler = clickHandler;
        this.baseX = this.node.position.x;
        const transform = this.node.getComponent(UITransform);
        if (transform) this.baseWidth = transform.width;
    }

    render(
        text: string,
        selected: boolean,
        frameOff: SpriteFrame | null,
        frameOn: SpriteFrame | null,
        badge = '',
    ): void {
        const height = selected ? this.selectedHeight : this.normalHeight;
        if (this.baseWidth > 0) {
            const transform = this.node.getComponent(UITransform);
            if (transform) transform.setContentSize(this.baseWidth, height);
            const labelTransform = this.label.node.getComponent(UITransform);
            if (labelTransform) labelTransform.setContentSize(this.baseWidth, height);
        }
        this.node.setPosition(this.baseX, (height - this.selectedHeight) / 2, 0);

        this.label.string = text;
        this.label.fontSize = TAB_FONT_SIZE;
        this.label.isBold = true;
        this.label.color = selected ? TAB_COLOR_SELECTED : TAB_COLOR_NORMAL;
        this.label.enableOutline = selected;
        this.label.outlineColor = TAB_OUTLINE_COLOR;
        this.label.outlineWidth = 2;
        this.button.interactable = !selected;

        if (this.badgeRoot) {
            const showBadge = badge.length > 0;
            this.badgeRoot.active = showBadge;
            if (showBadge && this.badgeLabel) this.badgeLabel.string = badge;
        }

        if (selected) {
            if (frameOn) this.background.spriteFrame = frameOn;
        } else {
            if (frameOff) this.background.spriteFrame = frameOff;
        }
    }

    private emitClick(): void {
        this.clickHandler?.(this.index);
    }
}
