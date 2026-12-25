import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { IWallAction } from '../model/WallModel';
import { formatWallCost } from './WallPresentation';
import { WALL_THEME } from './WallTheme';

const { ccclass, property } = _decorator;

/** 城墙底部主操作按钮（升1级/突破、升星、激活城墙）。 */
@ccclass('WallPrimaryAction')
export class WallPrimaryAction extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) art: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Node) costRow: Node = null!;
    @property(Label) cost: Label = null!;
    @property(Sprite) costIcon: Sprite = null!;
    @property(Node) redDot: Node | null = null;

    private intentKind: WallIntent.Upgrade | WallIntent.UpgradeSkin = WallIntent.Upgrade;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(
        action: IWallAction,
        pending: boolean,
        intentKind: WallIntent.Upgrade | WallIntent.UpgradeSkin,
        visible: boolean,
        showRedDot: boolean,
        artFrame: SpriteFrame | null,
        costFrame: SpriteFrame | null,
    ): void {
        this.intentKind = intentKind;
        this.node.active = visible;
        this.button.interactable = action.enabled && !pending;
        this.art.spriteFrame = artFrame;
        this.title.string = action.text;

        const hasCost = action.costs.length > 0;
        this.costRow.active = hasCost;
        if (hasCost) {
            this.cost.string = formatWallCost(action, true);
            this.cost.color = action.affordable ? WALL_THEME.costOk : WALL_THEME.costShort;
            this.costIcon.spriteFrame = costFrame;
        }

        if (this.redDot) {
            this.redDot.active = showRedDot && action.enabled && action.affordable && !pending;
        }
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: this.intentKind };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
