import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';

const { ccclass, property } = _decorator;

type WallMaterial = WallViewState['materials'][number];

/** 顶部材料格（Material1~3）：只负责单格显示与点击意图。 */
@ccclass('WallMaterialItem')
export class WallMaterialItem extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) count: Label = null!;

    private id = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(material: WallMaterial, frame: SpriteFrame | null): void {
        this.id = material.id;
        this.icon.spriteFrame = frame;
        this.count.string = String(material.count);
        this.node.active = true;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.Item, id: this.id };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
