import { _decorator, Component, Label, Sprite, view } from 'cc';

const { ccclass, property } = _decorator;

/** 设计稿画布高度（蓝湖「登录加载图1」720×1610）。 */
const DESIGN_HEIGHT = 1610;
/** 进度条中心到画布底部的距离（progress_02：1359 + 30 / 2）。 */
const BAR_CENTER_FROM_BOTTOM = 236;
/** 状态文字中心到画布底部的距离（文字框顶 1258、高 21）。 */
const STATUS_CENTER_FROM_BOTTOM = 341.5;

/**
 * 启动进度页组件（热更 + 登录后资源加载共用）。
 *
 * 挂在 `LaunchProgress.prefab` 根节点上，视觉按蓝湖「登录加载图1」还原：
 * 全屏登录底图（`image/login/login_bg`）+ 深色白描边轨道（`login_loading_progress_track`）
 * + 黄条填充（`login_loading_progress_fill`，FILLED 横向裁剪）+ 状态/百分比文字。
 *
 * 屏高适配：
 * - 背景以 720 宽为基准等比铺满：常规屏上下裁切，高于 1610 的屏按高度补足；
 * - 进度条/状态文字按设计稿距画布底部的比例贴底，短屏不会被裁到屏幕外。
 *
 * 两个启动流程通过 `LaunchProgressUI` 驱动它；`setStatus` 供热更阶段展示具体状态，
 * `setProgress(null)` 表示无确定进度（检查/校验/提交阶段）——填充归零、不显示百分比。
 *
 * prefab 放 `resources`（首包内置，**不进远程热更 bundle**），因此热更阶段
 * （`ProcedureUpdate`）可以直接加载使用，不依赖任何远端资源。
 */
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

    onLoad(): void {
        // 颜色/描边/字号已按设计稿写在 prefab 中；这里只兜底填充方式与屏幕适配。
        if (this.progressFill) {
            this.progressFill.type = Sprite.Type.FILLED;
            this.progressFill.fillType = Sprite.FillType.HORIZONTAL;
            this.progressFill.fillStart = 0;
        }
        this.fitToScreen();
        this.setProgress(0);
    }

    /**
     * 进度条填充（0~1）。`null` = 无确定进度（检查/校验/提交阶段），填充归零、不显示百分比。
     */
    setProgress(ratio: number | null): void {
        const normalized = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));
        if (this.progressFill) this.progressFill.fillRange = normalized;
        if (this.progressLabel) {
            this.progressLabel.string = ratio === null ? '' : `${Math.round(normalized * 100)}%`;
        }
    }

    /** 状态文本（热更阶段：检查/下载/校验等具体文案）。 */
    setStatus(message: string): void {
        if (this.statusLabel) this.statusLabel.string = message;
    }

    showError(): void {
        this.setStatus('加载失败，请重新进入游戏');
    }

    /** 背景铺满 + 进度条/状态文字按设计稿比例贴底。 */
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
