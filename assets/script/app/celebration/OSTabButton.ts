import { _decorator, Button, Component, Node } from 'cc';
import { RedDot } from '../common/RedDot';
import { osTabVisual } from './CelebrationViewState';

const { ccclass, property } = _decorator;

export { osTabVisual } from './CelebrationViewState';
export type { IOsTabVisual } from './CelebrationViewState';

@ccclass('OSTabButton')
export class OSTabButton extends Component {
    @property({ type: Node, tooltip: 'PlateUp：未选中底板（FGUI n10，TY_btn13）' })
    plateUp: Node = null!;

    @property({ type: Node, tooltip: 'PlateDown：选中底板（FGUI n11，TY_btn14）' })
    plateDown: Node = null!;

    @property({ type: Node, tooltip: 'IconOff：未选中图标（FGUI icon，100×100）' })
    iconOff: Node = null!;

    @property({ type: Node, tooltip: 'IconOn：选中图标（FGUI selectIcon，80×80）' })
    iconOn: Node = null!;

    @property({ type: RedDot, tooltip: 'RedDot：页签红点（工程通用红点）。只有「庆典目标」页签会被点亮，见 OSRankPage' })
    redDot: RedDot = null!;

    onTap: () => void = null!;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this._emitTap, this);
    }

    render(selected: boolean, redDot: boolean): void {
        const vis = osTabVisual(selected);
        this.plateUp.active = vis.plateUp;
        this.plateDown.active = vis.plateDown;
        this.iconOff.active = vis.iconOff;
        this.iconOn.active = vis.iconOn;
        this.redDot.setRedDot(redDot);
    }

    private _emitTap(): void {
        this.onTap();
    }
}
