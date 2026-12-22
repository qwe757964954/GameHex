import { _decorator, BlockInputEvents, Button, Color, Component, Label, Layers, Node, Sprite, SpriteFrame, UITransform, Widget, view } from 'cc';
import type { GuideIntroSkipLayout } from '../model/GuideIntroVideoConfig';

const { ccclass } = _decorator;

export interface GuideIntroVideoViewOptions {
    readonly normalFrame: SpriteFrame | null;
    readonly pressedFrame: SpriteFrame | null;
    readonly layout: GuideIntroSkipLayout;
    readonly skipEnabled: boolean;
    readonly viewLayer?: number;
    readonly onSkip: () => void;
}

@ccclass('GuideIntroVideoView')
export class GuideIntroVideoView extends Component {
    private options: GuideIntroVideoViewOptions | null = null;
    private blockerNode: Node | null = null;
    private skipNode: Node | null = null;
    private skipSprite: Sprite | null = null;

    static mount(canvas: Node, options: GuideIntroVideoViewOptions): GuideIntroVideoView | null {
        if (!canvas?.isValid) return null;
        const root = new Node('GuideIntroVideo');
        root.layer = options.viewLayer ?? Layers.Enum.UI_2D;
        root.active = false;
        const component = root.addComponent(GuideIntroVideoView);
        component.options = options;
        canvas.addChild(root);
        root.active = true;
        return component;
    }

    onLoad(): void {
        const options = this.options;
        if (!options) return;
        const layer = options.viewLayer ?? Layers.Enum.UI_2D;
        this.node.layer = layer;
        const size = view.getVisibleSize();
        const transform = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
        transform.setContentSize(size.width, size.height);
        const rootWidget = this.node.addComponent(Widget);
        rootWidget.isAlignLeft = true;
        rootWidget.isAlignRight = true;
        rootWidget.isAlignTop = true;
        rootWidget.isAlignBottom = true;
        rootWidget.left = 0;
        rootWidget.right = 0;
        rootWidget.top = 0;
        rootWidget.bottom = 0;
        rootWidget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        rootWidget.updateAlignment();
        this.blockerNode = this.createBlocker(layer, size.width, size.height);
        if (options.skipEnabled) {
            this.skipNode = this.createSkipButton(options, layer);
        }
    }

    destroySelf(): void {
        if (this.node?.isValid) this.node.destroy();
    }

    private createBlocker(layer: number, width: number, height: number): Node {
        const blocker = new Node('Blocker');
        blocker.layer = layer;
        this.node.addChild(blocker);
        const transform = blocker.addComponent(UITransform);
        transform.setContentSize(width, height);
        blocker.addComponent(BlockInputEvents);
        const widget = blocker.addComponent(Widget);
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.left = 0;
        widget.right = 0;
        widget.top = 0;
        widget.bottom = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();
        return blocker;
    }

    private createSkipButton(options: GuideIntroVideoViewOptions, layer: number): Node {
        const skip = new Node('GuideSkipButton');
        skip.layer = layer;
        this.node.addChild(skip);
        const transform = skip.addComponent(UITransform);
        transform.setContentSize(options.layout.width, options.layout.height);
        if (options.normalFrame) {
            const sprite = skip.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.spriteFrame = options.normalFrame;
            this.skipSprite = sprite;
        } else {
            const label = skip.addComponent(Label);
            label.string = '跳过';
            label.fontSize = 24;
            label.lineHeight = options.layout.height;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.color = new Color(255, 255, 255, 255);
        }
        const widget = skip.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignRight = true;
        widget.top = options.layout.top;
        widget.right = options.layout.right;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        widget.updateAlignment();
        const button = skip.addComponent(Button);
        button.transition = Button.Transition.NONE;
        button.target = null;
        skip.on(Button.EventType.CLICK, this.onSkipClick, this);
        skip.on(Node.EventType.TOUCH_START, this.onSkipTouchStart, this);
        skip.on(Node.EventType.TOUCH_END, this.onSkipTouchEnd, this);
        skip.on(Node.EventType.TOUCH_CANCEL, this.onSkipTouchEnd, this);
        return skip;
    }

    private onSkipClick(): void {
        this.options?.onSkip();
    }

    private onSkipTouchStart(): void {
        const pressed = this.options?.pressedFrame;
        if (pressed && this.skipSprite) this.skipSprite.spriteFrame = pressed;
    }

    private onSkipTouchEnd(): void {
        const normal = this.options?.normalFrame;
        if (normal && this.skipSprite) this.skipSprite.spriteFrame = normal;
    }
}