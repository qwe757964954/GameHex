import { _decorator, Button, Component, Label, Node } from 'cc';
import { RedDot } from '../common/RedDot';
import { osTargetNodeState } from './CelebrationViewState';
import { OSArtStrip } from './OSArtStrip';
import { targetDescTextOf, targetStateOf, type ICelebrationSnapshot, type ICelebrationTargetRow } from './CelebrationRepository';
import type { CelebrationFrames } from './CelebrationFrames';

const { ccclass, property } = _decorator;

export { osTargetNodeState } from './CelebrationViewState';
export type { IOsTargetNodeState } from './CelebrationViewState';

@ccclass('OSTargetItem')
export class OSTargetItem extends Component {
    @property({ type: Label, tooltip: 'Desc：{战力口径}达到{N}（FGUI lab_desc）' })
    desc: Label = null!;

    @property({ type: OSArtStrip, tooltip: 'RewardList：横向奖励条（FGUI list）' })
    strip: OSArtStrip = null!;

    @property({ type: Node, tooltip: 'ClaimBtn：领取按钮（FGUI 按钮_领取，状态 页 id 1）' })
    claimBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'ClaimBtn/RedDot：跟随领取按钮（工程通用红点）' })
    claimRedDot: RedDot = null!;

    @property({ type: Node, tooltip: 'GoBtn：前往按钮（FGUI 按钮_前往，状态 页 id 0）' })
    goBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'GoBtn/RedDot：老端从不点亮，恒隐藏（工程通用红点）' })
    goRedDot: RedDot = null!;

    @property({ type: Node, tooltip: 'ClaimedMark：已领取印章（FGUI n35，状态 页 id 2）' })
    claimedMark: Node = null!;

    onClaim: () => void = null!;

    onGoto: () => void = null!;

    protected onLoad(): void {
        this.claimBtn.on(Button.EventType.CLICK, this._emitClaim, this);
        this.goBtn.on(Button.EventType.CLICK, this._emitGoto, this);
    }

    private _emitClaim(): void {
        this.onClaim();
    }

    private _emitGoto(): void {
        this.onGoto();
    }

    render(snapshot: ICelebrationSnapshot, row: ICelebrationTargetRow, frames: CelebrationFrames): void {
        this.desc.string = targetDescTextOf(snapshot, row);

        const flags = osTargetNodeState(targetStateOf(snapshot, row));
        this.claimBtn.active = flags.claimVisible;
        this.goBtn.active = flags.goVisible;
        this.claimedMark.active = flags.claimedVisible;
        this.claimRedDot.setRedDot(flags.claimVisible);
        this.goRedDot.setRedDot(false);

        this.strip.render(snapshot, row.rewards, frames);
    }
}
