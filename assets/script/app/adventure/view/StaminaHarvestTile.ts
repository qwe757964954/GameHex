import { _decorator, Component, Label, Sprite } from 'cc';
import { STAMINA_HARVEST_TEXT } from '../application/StaminaHarvestEvents';
import { formatHarvestCountdown, type IStaminaHarvestSlot } from '../model/StaminaHarvest';

const { ccclass, property } = _decorator;

/**
 * 粮仓虚拟列表单格视图（`ui/adventure/StaminaHarvestTile.prefab`）。
 *
 * 交互由宿主 `VirtualScrollView` 的 `VScrollViewItem` + `onItemClickFn` 统一处理，
 * 避免格根节点挂 `cc.Button` 吞掉触摸导致无法拖动滚动；本组件只做全量幂等渲染。
 */
@ccclass('StaminaHarvestTile')
export class StaminaHarvestTile extends Component {
    @property(Sprite) card: Sprite = null!;
    @property(Sprite) well: Sprite = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) hour: Label = null!;
    @property(Label) amount: Label = null!;
    @property(Label) countdown: Label = null!;

    render(slot: IStaminaHarvestSlot, amount: number): void {
        const text = STAMINA_HARVEST_TEXT;
        const ready = slot.id !== null;
        this.hour.string = `${slot.hour}${text.harvest}`;
        this.amount.string = String(amount);
        this.countdown.string = `${formatHarvestCountdown(slot.remainingMs)}${ready ? text.untilExpired : text.untilReady}`;
        this.card.grayscale = !ready;
        this.well.grayscale = !ready;
        this.icon.grayscale = !ready;
    }
}
