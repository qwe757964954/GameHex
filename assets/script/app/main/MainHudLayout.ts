import { _decorator, Component, Node, sys, UITransform, view, Widget } from 'cc';

const { ccclass, property } = _decorator;
export interface IMainHudTopConfig {
    readonly edgeMargin: number;
    readonly longScreenTop: number;
    readonly standardAspect: number;
}

/** 普通屏贴顶；长屏使用额外高度留白，安全区较大时以安全区为准。 */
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

/** 顶栏整体适配，子节点保持蓝湖稿内的相对位置。 */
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
        this.viewport.node.off(Node.EventType.SIZE_CHANGED, this.applyLayout, this);
        view.off('canvas-resize', this.applyLayout, this);
    }

    private applyLayout(): void {
        const visible = view.getVisibleSize();
        if (visible.height <= 0 || this.viewport.width <= 0 || this.viewport.height <= 0) return;
        // Cocos 返回设计坐标系的安全区；换算为当前页面坐标，避免物理像素重复缩放。
        const safeArea = sys.getSafeAreaRect(false);
        const safeTop = Math.max(0, visible.height - safeArea.y - safeArea.height)
            * this.viewport.height / visible.height;
        this.topHudWidget.top = resolveMainHudTop(this.viewport.width, this.viewport.height, safeTop, {
            edgeMargin: this.edgeMargin,
            longScreenTop: this.longScreenTop,
            standardAspect: this.standardAspect,
        });
        this.topHudWidget.updateAlignment();
        this.realignChildren();
    }

    /**
     * 页面根从「设计高 1280」被撑到实际可见高之后，请所有布局型子模块再对齐一次。
     *
     * 为什么必须有这一发
     *
     * `BottomHud`（底栏 + 任务入口 + 闲聊条那一条）的 `Widget` 是 `ON_WINDOW_RESIZE`：
     * 它只在 `onEnable` 与画布尺寸变化时算，**不跟父节点尺寸走**。而 `ArenaRoot` 的 `Widget`
     * 是 `ALWAYS`，要到第一帧 `update()` 才把 prefab 的 1280 撑到可见高（长屏 ≈1598）。
     * 于是底栏按「1280 的底边」落了一次位就再也不动，长屏上永远悬在 `BottomNav` 上方
     * `(可见高 − 1280) / 2` —— 用户 2026-12-04 报的「新手引导结束，UI 适配会偏高」。
     *
     * 根节点的 `SIZE_CHANGED` 正好是「撑好了」的那一刻，在这里补一发就等于给它换上真实底边。
     * 只碰直接子节点的 `Widget`：这些模块的位置本来就由布局说了算，重算是幂等的。
     */
    private realignChildren(): void {
        for (const child of this.node.children) {
            const widget = child.getComponent(Widget);
            if (widget && widget.isValid && widget.enabled) widget.updateAlignment();
        }
    }
}
