import { _decorator, Component, Label, Node, Sprite, view } from 'cc';
import { normalizedProgress } from './PostLoginContract';

const { ccclass, property } = _decorator;

const DESIGN_HEIGHT = 1610;
/** 蓝湖「登录加载图」(720×1610)：进度条中心距底 236，状态文字中心距底 279（文字底边距轨道顶 17）。 */
const BAR_CENTER_FROM_BOTTOM = 236;
const STATUS_CENTER_FROM_BOTTOM = 279;

@ccclass('LaunchProgressPage')
export class LaunchProgressPage extends Component {
    @property({ type: Sprite, tooltip: '全屏登录底图' })
    splashBg: Sprite | null = null;

    @property({ type: Sprite, tooltip: '进度条轨道' })
    progressTrack: Sprite | null = null;

    @property({ type: Sprite, tooltip: '横向填充的进度条' })
    progressFill: Sprite | null = null;

    @property({ type: Label, tooltip: '百分比文本' })
    progressLabel: Label | null = null;

    @property({ type: Label, tooltip: '加载状态' })
    statusLabel: Label | null = null;

    private ratio = 0;
    private prefabCleanup: (() => void) | null = null;

    get currentRatio(): number {
        return this.ratio;
    }

    setPrefabCleanup(cleanup: () => void): void {
        this.prefabCleanup = cleanup;
    }

    onLoad(): void {
        this.node.on(Node.EventType.SIZE_CHANGED, this.fitToScreen, this);
        view.on('canvas-resize', this.fitToScreen, this);
        this.fitToScreen();
        this.setProgress(0);
    }

    protected onDestroy(): void {
        this.node.off(Node.EventType.SIZE_CHANGED, this.fitToScreen, this);
        view.off('canvas-resize', this.fitToScreen, this);
        const cleanup = this.prefabCleanup;
        this.prefabCleanup = null;
        if (cleanup) cleanup();
    }

    setProgress(ratio: number | null): void {
        const normalized = ratio === null ? 0 : normalizedProgress(ratio);
        this.ratio = normalized;
        if (this.progressFill) this.progressFill.fillRange = normalized;
        if (this.progressLabel) {
            this.progressLabel.string = ratio === null ? '' : `${Math.round(normalized * 100)}%`;
        }
    }

    setStatus(message: string): void {
        if (this.statusLabel) this.statusLabel.string = message;
    }

    private fitToScreen(): void {
        const visible = view.getVisibleSize();
        const height = visible.height;
        if (!(height > 0)) return;

        if (this.splashBg && this.splashBg.spriteFrame) {
            const frameSize = this.splashBg.spriteFrame.originalSize;
            const cover = Math.max(visible.width / frameSize.width, height / frameSize.height);
            this.splashBg.node.setScale(cover, cover, 1);
        }

        const barY = -height / 2 + (height * BAR_CENTER_FROM_BOTTOM) / DESIGN_HEIGHT;
        const statusY = -height / 2 + (height * STATUS_CENTER_FROM_BOTTOM) / DESIGN_HEIGHT;
        if (this.progressTrack) this.progressTrack.node.setPosition(0, barY, 0);
        if (this.progressLabel) this.progressLabel.node.setPosition(0, barY, 0);
        if (this.statusLabel) this.statusLabel.node.setPosition(0, statusY, 0);
    }
}