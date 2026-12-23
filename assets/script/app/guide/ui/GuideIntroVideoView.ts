import { _decorator, Button, Color, Component, instantiate, Label, Layers, Node, Prefab, Sprite, SpriteFrame, UITransform, Widget, view } from 'cc';
import type { GuideIntroSkipLayout } from '../model/GuideIntroVideoConfig';

const { ccclass, property } = _decorator;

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
    @property({ type: UITransform, tooltip: '根节点 GuideIntroVideo 上的 UITransform' })
    rootTransform: UITransform = null!;

    @property({ type: Node, tooltip: 'Blocker：全屏点击拦截层' })
    blockerNode: Node = null!;

    @property({ type: UITransform, tooltip: 'Blocker 上的 UITransform' })
    blockerTransform: UITransform = null!;

    @property({ type: Node, tooltip: 'GuideSkipButton：跳过按钮（默认隐藏）' })
    skipButtonNode: Node = null!;

    @property({ type: UITransform, tooltip: 'GuideSkipButton 上的 UITransform' })
    skipButtonTransform: UITransform = null!;

    @property({ type: Widget, tooltip: 'GuideSkipButton 上的 Widget' })
    skipButtonWidget: Widget = null!;

    @property({ type: Sprite, tooltip: 'GuideSkipButton 上的 Sprite' })
    skipButtonSprite: Sprite = null!;

    @property({ type: Label, tooltip: 'SkipLabel 上的 Label（无切图时回退「跳过」文字）' })
    skipButtonLabel: Label = null!;

    private options: GuideIntroVideoViewOptions | null = null;

    static mount(prefab: Prefab, canvas: Node, options: GuideIntroVideoViewOptions): GuideIntroVideoView | null {
        if (!prefab || !canvas?.isValid) return null;
        const root = instantiate(prefab) as Node;
        root.active = false;
        root.layer = options.viewLayer ?? Layers.Enum.UI_2D;
        const component = root.getComponent(GuideIntroVideoView);
        if (!component) {
            root.destroy();
            return null;
        }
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
        this.blockerNode.layer = layer;
        this.skipButtonNode.layer = layer;
        this.skipButtonLabel.node.layer = layer;
        const size = view.getVisibleSize();
        this.rootTransform.setContentSize(size.width, size.height);
        this.blockerTransform.setContentSize(size.width, size.height);
        this.applySkipButton(options);
    }

    destroySelf(): void {
        if (this.node?.isValid) this.node.destroy();
    }

    private applySkipButton(options: GuideIntroVideoViewOptions): void {
        const skip = this.skipButtonNode;
        if (!options.skipEnabled) {
            skip.active = false;
            return;
        }
        skip.active = true;
        this.skipButtonTransform.setContentSize(options.layout.width, options.layout.height);
        this.skipButtonWidget.isAlignTop = true;
        this.skipButtonWidget.isAlignRight = true;
        this.skipButtonWidget.top = options.layout.top;
        this.skipButtonWidget.right = options.layout.right;
        this.skipButtonWidget.updateAlignment();
        if (options.normalFrame) {
            this.skipButtonSprite.enabled = true;
            this.skipButtonSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            this.skipButtonSprite.type = Sprite.Type.SIMPLE;
            this.skipButtonSprite.spriteFrame = options.normalFrame;
            this.skipButtonLabel.enabled = false;
        } else {
            this.skipButtonSprite.enabled = false;
            this.skipButtonLabel.enabled = true;
            this.skipButtonLabel.string = '跳过';
            this.skipButtonLabel.fontSize = 24;
            this.skipButtonLabel.lineHeight = options.layout.height;
            this.skipButtonLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
            this.skipButtonLabel.verticalAlign = Label.VerticalAlign.CENTER;
            this.skipButtonLabel.color = new Color(255, 255, 255, 255);
        }
        skip.on(Button.EventType.CLICK, this.onSkipClick, this);
        skip.on(Node.EventType.TOUCH_START, this.onSkipTouchStart, this);
        skip.on(Node.EventType.TOUCH_END, this.onSkipTouchEnd, this);
        skip.on(Node.EventType.TOUCH_CANCEL, this.onSkipTouchEnd, this);
    }

    private onSkipClick(): void {
        this.options?.onSkip();
    }

    private onSkipTouchStart(): void {
        const pressed = this.options?.pressedFrame;
        if (pressed && this.skipButtonSprite.enabled) this.skipButtonSprite.spriteFrame = pressed;
    }

    private onSkipTouchEnd(): void {
        const normal = this.options?.normalFrame;
        if (normal && this.skipButtonSprite.enabled) this.skipButtonSprite.spriteFrame = normal;
    }
}