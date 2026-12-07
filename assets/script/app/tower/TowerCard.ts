import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import type { TowerViewState } from './TowerModel';

const { ccclass, property } = _decorator;
const WHITE = COMMON_THEME_COLORS.white;
const LOCKED = COMMON_THEME_COLORS.tabDisabledTint;

type TowerCardData = TowerViewState['cards'][number];

/** 防御塔卡（TowerCard1~4）：名称、等级/碎片、立绘、选中与锁定。 */
@ccclass('TowerCard')
export class TowerCard extends Component {
    @property(Button) button: Button = null!;
    @property(Label) title: Label = null!;
    @property(Label) state: Label = null!;
    @property(Sprite) image: Sprite = null!;
    @property(Node) selected: Node = null!;
    @property(Node) lock: Node = null!;

    private index = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: TowerCardData, index: number, selected: boolean, pending: boolean, frame: SpriteFrame | null): void {
        this.index = index;
        this.button.interactable = !pending;
        this.title.string = card.name;
        this.state.string = card.slot ? `上阵中 · ${card.slot}`
            : card.level ? `Lv.${card.level}` : `${card.pieces}/${card.activationCost}`;
        this.image.spriteFrame = frame;
        this.image.color = card.level ? WHITE : LOCKED;
        this.selected.active = selected;
        this.lock.active = !card.level;
    }

    private onClick(): void {
        const intent: TowerIntentEvent = { kind: TowerIntent.Select, index: this.index };
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
