import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { RedDot } from '../common/RedDot';
import { ActivityBoxPhase } from './LayerActivityTable';

const { ccclass, property } = _decorator;

/** 宝箱三态 → 要用的图（宿主预加载好再传进来）。 */
export interface IActivityBoxArt {
    readonly taken: SpriteFrame | null;
    readonly claimable: SpriteFrame | null;
    readonly locked: SpriteFrame | null;
}

/** 呼吸动效一圈的时长（秒）；FGUI `t0` transition 是 48 帧 @ 24fps = 2s。 */
const BREATH_PERIOD = 2;
const BREATH_SCALE_MAX = 1.1;
const BREATH_SCALE_MIN = 0.9;

const WHITE = COMMON_THEME_COLORS.white;
const LOCKED_TINT = COMMON_THEME_COLORS.lockedTint;

/** 呼吸缩放：一圈四段等长 0.5s，1 → 1.1 → 1 → 0.9 → 1。 */
export function activityBreathScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 1;
    const phase = elapsed % BREATH_PERIOD;
    if (phase < 0.5) return 1 + (BREATH_SCALE_MAX - 1) * (phase / 0.5);
    if (phase < 1) return BREATH_SCALE_MAX - (BREATH_SCALE_MAX - 1) * ((phase - 0.5) / 0.5);
    if (phase < 1.5) return 1 - (1 - BREATH_SCALE_MIN) * ((phase - 1) / 0.5);
    return BREATH_SCALE_MIN + (1 - BREATH_SCALE_MIN) * ((phase - 1.5) / 0.5);
}

/**
 * 周活跃进度条上的一个宝箱（72×92，运行时由 `LayerActivityPage` 从模板 clone 出来）。
 *
 * 结构对齐 FGUI `活动/自定义组件/组件_活动_宝箱item.xml`：
 *   宝箱按钮（`by0/by1/by2` 三张脸，`状态` 控制器互斥）+ 达标积分（`lab_value`）
 *   + 已领取对勾（`tag_gou`，`scale=0.5`）+ 可领取红点 + 「可领取」字。
 *
 * 进度条是页面上的独立一层（`BarBg`/`BarFill` 九宫拉伸，宽度 = `barRatioOf`），宝箱按 `chestRatioOf`
 * 定位在条上；条宽 / 节点宽 / 宝箱图尺寸的互相约束见 `LayerActivityLayout.ACTIVITY_BAR_WIDTH`。
 *
 * 呼吸动效只在「可领取」时播放（其余两态静态），切态时停掉驱动并把 scale 写回 1，
 * 避免宝箱被复用到别的档位时带着半截缩放。
 */
@ccclass('ActivityProgressBox')
export class ActivityProgressBox extends Component {
    @property({ type: Node, tooltip: 'ChestBtn：宝箱本体（挂 cc.Button，呼吸动效作用在它身上）' })
    chestButton: Node = null!;

    @property({ type: Sprite, tooltip: 'ChestBtn/Bg：宝箱图（按状态换 by0/by1/by2）' })
    chestIcon: Sprite = null;

    @property({ type: Node, tooltip: 'ChestBtn/Check：已领取对勾（默认隐藏）' })
    checkMark: Node = null;

    @property({ type: RedDot, tooltip: 'ChestBtn/RedDot：可领取红点（工程通用红点，默认隐藏）' })
    redDot: RedDot = null;

    @property({ type: Label, tooltip: 'ChestBtn/Hint：可领取时显示「可领取」' })
    hintLabel: Label = null;

    @property({ type: Label, tooltip: 'CostLabel：达标积分（FGUI `lab_value`）' })
    costLabel: Label = null;

    /** 宝箱点击回调，由宿主在铺的时候重设。 */
    onClick: (() => void) | null = null;

    private breathing = false;

    private breathElapsed = 0;

    protected onLoad(): void {
        this.chestButton.on(Button.EventType.CLICK, this.emitClick, this);
    }

    private emitClick(): void {
        this.onClick?.();
    }

    /**
     * 把宝箱图的画布尺寸定下来（宿主在 clone 之后按 `LayerActivityLayout` 调）。
     *
     * 必须先 `sizeMode = CUSTOM` 再 `setContentSize`：`Sprite` 的 `_sizeMode` 默认是 `TRIMMED`，
     * `spriteFrame` 的 setter 会走 `_applySpriteSize()` 把宿主节点尺寸回写成贴图原始尺寸。
     */
    applyArtSize(size: number): void {
        if (!(size > 0)) return;
        this.chestIcon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.chestIcon.node.getComponent(UITransform).setContentSize(size, size);
    }

    /**
     * 铺一个宝箱。
     *
     * @param cost 达标所需积分（`dayChallengeActTaskProgress.cost`）
     * @param phase 三态
     * @param art  三张宝箱脸（宿主预加载）
     * @param hintText 可领取时的提示文案（`ACTIVITY_TEXTS`）
     */
    render(cost: number, phase: ActivityBoxPhase, art: IActivityBoxArt, hintText: string): void {
        this.costLabel.string = String(cost);

        const face = phase === ActivityBoxPhase.Taken ? art.taken : phase === ActivityBoxPhase.Claimable ? art.claimable : art.locked;
        if (face) this.chestIcon.spriteFrame = face;

        // 三态一律绝对赋值（宝箱会被反复复用）
        this.checkMark.active = phase === ActivityBoxPhase.Taken;
        this.redDot.setRedDot(phase === ActivityBoxPhase.Claimable);
        this.hintLabel.string = phase === ActivityBoxPhase.Claimable ? hintText : '';

        this.stopBreath();
        if (phase === ActivityBoxPhase.Claimable) this.startBreath();
        // 不可领取再压暗一档：FGUI 只是整块换 `by2` 那张脸，三态的差异在暗底框上不够明显
        this.chestIcon.color = phase === ActivityBoxPhase.Locked ? LOCKED_TINT : WHITE;
    }

    protected update(dt: number): void {
        if (!this.breathing) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.breathElapsed = (this.breathElapsed + step) % BREATH_PERIOD;
        const scale = activityBreathScale(this.breathElapsed);
        this.chestButton.setScale(scale, scale, 1);
    }

    private startBreath(): void {
        if (this.breathing) return;
        this.breathing = true;
        this.breathElapsed = 0;
        this.chestButton.setScale(1, 1, 1);
    }

    private stopBreath(): void {
        if (!this.breathing) return;
        this.breathing = false;
        this.breathElapsed = 0;
        // onDestroy 跑到这时子节点内部存缩放的 Vec3 可能已被释放：不判 isValid 会抛错并中断销毁流程。
        if (this.chestButton.isValid) this.chestButton.setScale(1, 1, 1);
    }

    onDestroy(): void {
        this.stopBreath();
    }
}