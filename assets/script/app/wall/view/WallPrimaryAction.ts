import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { IWallAction } from '../model/WallModel';
import { formatWallCost } from './WallPresentation';
import { WALL_COST_OK, WALL_COST_SHORT } from './WallTheme';

const { ccclass, property } = _decorator;

/** 城墙主操作按钮（升级/升级皮肤）：底图、文案、货币图标一起收敛。 */
@ccclass('WallPrimaryAction')
export class WallPrimaryAction extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) art: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) cost: Label = null!;
    @property(Sprite) costIcon: Sprite = null!;

    private skin = false;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(
        action: IWallAction,
        pending: boolean,
        skin: boolean,
        visible: boolean,
        artFrame: SpriteFrame | null,
        costFrame: SpriteFrame | null,
    ): void {
        this.skin = skin;
        this.node.active = visible;
        this.button.interactable = action.enabled && !pending;
        this.art.spriteFrame = artFrame;
        this.title.string = pending ? '处理中…' : action.text;
        this.cost.string = formatWallCost(action, true);
        this.cost.color = action.affordable ? WALL_COST_OK : WALL_COST_SHORT;
        this.costIcon.spriteFrame = costFrame;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: this.skin ? WallIntent.UpgradeSkin : WallIntent.Upgrade };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
