import { _decorator, Button, CCInteger, Component, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { SevenDayBoxSlot } from './SevenDayTypes';
import { SevenDayBoxState } from './SevenDayTable';

const { ccclass, property } = _decorator;

@ccclass('SevenDayPointBox')
export class SevenDayPointBox extends Component {
    @property({ type: CCInteger, tooltip: '第几档宝箱（0..4，等于表里 boxes 的下标）' })
    slot: SevenDayBoxSlot = SevenDayBoxSlot.First;

    @property({ type: Sprite, tooltip: 'BoxIcon：宝箱图（`sd_box_glow`）' })
    boxIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'BoxBtn：宝箱点击区（挂 cc.Button）' })
    boxButton: Node = null!;

    @property({ type: Node, tooltip: 'ProgressBar：填充条（锚点必须 (0,0.5)）' })
    progressBar: Node = null!;

    @property({ type: Node, tooltip: 'ProgressBg：进度条底（满宽，用来取宽度上限）' })
    progressBg: Node = null!;

    @property({ type: Label, tooltip: 'NeedLabel：达标积分数字' })
    needLabel: Label = null!;

    @property({ type: Node, tooltip: 'CheckMark：已领取对勾（默认隐藏）' })
    checkMark: Node = null!;

    @property({ type: Node, tooltip: 'Ray：可领取时的旋转光效（默认隐藏）' })
    ray: Node = null!;

    @property({ type: Sprite, tooltip: 'BoxBtn 里的品质框 Sprite（复用 `image/frame/common_img_pzk_*`）' })
    qualityFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'BoxBtn/Icon：奖励物品图标（这一档能领到什么）；没有映射图时整块隐藏' })
    rewardIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'BoxBtn/RedDot：可领取时的红点（默认隐藏；prefab 中可不存在）' })
    redDot: Node | null = null;

    private defaultFrame: SpriteFrame | null = null;
    private defaultFrameCaptured = false;
    private progressBgTransform: UITransform = null!;
    private progressBarTransform: UITransform = null!;
    private boxButtonComp: Button = null!;
    private boxOpacity: UIOpacity = null!;

    protected onLoad(): void {
        this.progressBgTransform = this.progressBg.getComponent(UITransform);
        this.progressBarTransform = this.progressBar.getComponent(UITransform);
        this.boxButtonComp = this.boxButton.getComponent(Button);
        this.boxOpacity = this.boxIcon.getComponent(UIOpacity);
    }

    render(
        need: number,
        progress: number,
        state: SevenDayBoxState,
        qualityFrame: SpriteFrame | null,
        iconFrame: SpriteFrame | null,
    ): void {
        if (!this.defaultFrameCaptured) {
            this.defaultFrameCaptured = true;
            this.defaultFrame = this.qualityFrame.spriteFrame;
        }
        this.needLabel.string = String(need);
        this.qualityFrame.spriteFrame = qualityFrame ?? this.defaultFrame;

        if (iconFrame) {
            this.rewardIcon.spriteFrame = iconFrame;
            this.rewardIcon.node.active = true;
        } else {
            this.rewardIcon.node.active = false;
        }

        const full = this.progressBgTransform.contentSize.width;
        if (full > 0) {
            this.progressBarTransform.setContentSize(Math.max(0, Math.min(1, progress)) * full, this.progressBarTransform.contentSize.height);
        }

        this.checkMark.active = state === SevenDayBoxState.Taken;
        this.ray.active = state === SevenDayBoxState.Claimable;
        if (this.redDot) this.redDot.active = state === SevenDayBoxState.Claimable;
        this.boxButtonComp.interactable = true;
        this.boxOpacity.opacity = state === SevenDayBoxState.Locked ? 160 : 255;
    }

    hide(): void {
        this.node.active = false;
    }
}
