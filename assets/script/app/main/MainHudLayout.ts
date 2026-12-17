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
        // 节点销毁时同节点更早的 UITransform 组件已先销毁并清空 node。
        if (this.viewport.node) this.viewport.node.off(Node.EventType.SIZE_CHANGED, this.applyLayout, this);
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
        // 入场期间 TopHud 的 Widget 被播放器关掉接管位置，这里再对齐会抹掉入场偏移；
        // `top` 已经写进去了，等播放器交还时按新值落位。
        if (this.topHudWidget.enabled) this.topHudWidget.updateAlignment();
        this.realignChildren();
    }

    /**
     * 页面根被撑到实际可见高之后，请 `ON_WINDOW_RESIZE` 的子模块再对齐一次。
     *
     * `ArenaRoot` 与 `EntranceLayer` / `OSRankEntry` / `BeginGame` / `ChestBar` 的 `Widget`
     * 都是 `ON_WINDOW_RESIZE`：引擎只在画布尺寸变化时重算，**不跟父节点尺寸走**。
     * 根从设计高 1280 撑到可见高（长屏 ≈1598）时，这些模块还停在 1280 的坐标系里，底边会差
     * `(可见高 − 1280) / 2` —— 用户 2026-12-04 报的「新手引导结束，UI 适配会偏高」。
     * `TopHud` / `BottomHud` 是 `ALWAYS`，父节点尺寸一变它们自己就跟上，这一发对它们是幂等的。
     *
     * 根节点的 `SIZE_CHANGED` 正好是「撑好了」的那一刻；只碰直接子节点，并跳过被入场播放器
     * 临时接管的（`enabled = false`）模块 —— 那一帧的位置由播放器写。
     */
    private realignChildren(): void {
        for (const child of this.node.children) {
            const widget = child.getComponent(Widget);
            if (widget && widget.isValid && widget.enabled) widget.updateAlignment();
        }
    }
}
