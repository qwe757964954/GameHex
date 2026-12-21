import { _decorator, Component, Node, sys, UITransform, view, Widget } from 'cc';

const { ccclass, property } = _decorator;
export interface IMainHudTopConfig {
    readonly edgeMargin: number;
    readonly longScreenTop: number;
    readonly standardAspect: number;
}

export function resolveMainHudTop(
    width: number,
    height: number,
    safeTop: number,
    config: IMainHudTopConfig,
): number {
    const extraHeight = Math.max(0, height - width * config.standardAspect);
    const longScreenInset = Math.min(
        config.longScreenTop - config.edgeMargin,
        extraHeight / 2,
    );
    return config.edgeMargin + Math.max(longScreenInset, safeTop);
}

@ccclass('MainHudLayout')
export class MainHudLayout extends Component {
    @property({ type: UITransform, tooltip: '主界面全屏视口' })
    viewport: UITransform = null;

    @property({ type: Widget, tooltip: 'TopHud 的顶部对齐组件' })
    topHudWidget: Widget = null;

    @property({ group: '安全区', tooltip: '普通屏顶边距' })
    edgeMargin = 16;

    @property({ group: '安全区', tooltip: '长屏最大顶部留白' })
    longScreenTop = 131;

    @property({ group: '安全区', tooltip: '标准设计宽高比（1280/720）' })
    standardAspect = 1280 / 720;

    onEnable(): void {
        this.viewport.node.on(Node.EventType.SIZE_CHANGED, this.applyLayout, this);
        view.on('canvas-resize', this.applyLayout, this);
        this.applyLayout();
    }

    onDisable(): void {
        if (this.viewport.node) this.viewport.node.off(Node.EventType.SIZE_CHANGED, this.applyLayout, this);
        view.off('canvas-resize', this.applyLayout, this);
    }

    private applyLayout(): void {
        const visible = view.getVisibleSize();
        if (visible.height <= 0 || this.viewport.width <= 0 || this.viewport.height <= 0) return;
        const safeArea = sys.getSafeAreaRect(false);
        const safeTop = Math.max(0, visible.height - safeArea.y - safeArea.height)
            * this.viewport.height / visible.height;
        this.topHudWidget.top = resolveMainHudTop(this.viewport.width, this.viewport.height, safeTop, {
            edgeMargin: this.edgeMargin,
            longScreenTop: this.longScreenTop,
            standardAspect: this.standardAspect,
        });
        if (this.topHudWidget.enabled) this.topHudWidget.updateAlignment();
        this.realignChildren();
    }

    private realignChildren(): void {
        for (const child of this.node.children) {
            const widget = child.getComponent(Widget);
            if (widget && widget.isValid && widget.enabled) widget.updateAlignment();
        }
    }
}
