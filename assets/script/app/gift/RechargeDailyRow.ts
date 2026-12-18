import { _decorator, Button, Component, Label, Node } from 'cc';
import { GiftRewardSlot, type IGiftSlotFrame } from './GiftRewardSlot';
import { RechargeProgressBar } from './RechargeProgressBar';
import { RechargeDailyButtonKey } from './RechargeDailyTable';

const { ccclass, property } = _decorator;

export interface IRechargeDailyButtonTexts {
    readonly locked: string;
    readonly goto: string;
    readonly claim: string;
    readonly taken: string;
}

@ccclass('RechargeDailyRow')
export class RechargeDailyRow extends Component {
    @property({ type: Label, tooltip: 'Desc：行描述' })
    descLabel: Label = null!;

    @property({ type: RechargeProgressBar, tooltip: 'Progress：金币进度条（仅「前往充值」态显示）' })
    progress: RechargeProgressBar = null!;

    @property({ type: GiftRewardSlot, tooltip: 'Goods0：第一个奖励格' })
    goods0: GiftRewardSlot = null!;

    @property({ type: GiftRewardSlot, tooltip: 'Goods1：第二个奖励格' })
    goods1: GiftRewardSlot = null!;

    @property({ type: Node, tooltip: 'BtnLock：未开启按钮（静态，不可点）' })
    btnLock: Node = null!;

    @property({ type: Label, tooltip: 'BtnLock 的文案' })
    btnLockLabel: Label = null!;

    @property({ type: Button, tooltip: 'BtnGoto：前往充值按钮' })
    btnGoto: Button = null!;

    @property({ type: Label, tooltip: 'BtnGoto 的文案' })
    btnGotoLabel: Label = null!;

    @property({ type: Button, tooltip: 'BtnClaim：领取按钮' })
    btnClaim: Button = null!;

    @property({ type: Label, tooltip: 'BtnClaim 的文案' })
    btnClaimLabel: Label = null!;

    @property({ type: Label, tooltip: 'TakenText：已领取文字' })
    takenText: Label = null!;

    onAction: (() => void) | null = null;

    protected onLoad(): void {
        for (const button of [this.btnGoto, this.btnClaim]) {
            button.node.on(Button.EventType.CLICK, this.onActionClick, this);
        }
    }

    private onActionClick(): void {
        this.onAction?.();
    }

    render(
        desc: string,
        state: RechargeDailyButtonKey,
        currentCoin: number,
        targetCoin: number,
        texts: IRechargeDailyButtonTexts,
        slots: readonly IGiftSlotFrame[],
    ): void {
        this.node.active = true;
        this.descLabel.string = desc;

        this.progress.node.active = state === RechargeDailyButtonKey.Goto;
        if (state === RechargeDailyButtonKey.Goto) this.progress.render(currentCoin, targetCoin);

        this.btnLock.active = state === RechargeDailyButtonKey.Locked;
        this.btnGoto.node.active = state === RechargeDailyButtonKey.Goto;
        this.btnClaim.node.active = state === RechargeDailyButtonKey.Claim;
        this.takenText.node.active = state === RechargeDailyButtonKey.Taken;

        this.btnLockLabel.string = texts.locked;
        this.btnGotoLabel.string = texts.goto;
        this.btnClaimLabel.string = texts.claim;
        this.takenText.string = texts.taken;

        const views = [this.goods0, this.goods1];
        for (let i = 0; i < views.length; i++) {
            const slot = slots[i];
            if (!slot || !slot.iconFrame) {
                views[i].hide();
                continue;
            }
            views[i].node.active = true;
            views[i].render(slot.qualityFrame, slot.iconFrame);
        }
    }

    hide(): void {
        this.node.active = false;
    }
}
