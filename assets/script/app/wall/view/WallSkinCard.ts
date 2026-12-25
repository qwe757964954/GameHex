import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import { WALL_THEME } from './WallTheme';

const { ccclass, property } = _decorator;

type WallSkin = WallViewState['cards'][number];

/** 城墙皮肤切换卡（Card0~2）：等级、角标（使用中/可激活）、红点、缩略图、名称与选中框。 */
@ccclass('WallSkinCard')
export class WallSkinCard extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) picture: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) levelLabel: Label = null!;
    @property(Node) badge: Node = null!;
    @property(Sprite) badgeBg: Sprite = null!;
    @property(Label) badgeLabel: Label = null!;
    @property(Node) selected: Node = null!;
    @property(Node) redDot: Node = null!;

    private type = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: WallSkin, selected: boolean, pending: boolean, frame: SpriteFrame | null): void {
        this.type = card.type;
        this.button.interactable = !pending;
        this.picture.spriteFrame = frame;
        this.title.string = card.name;
        this.title.color = selected ? WALL_THEME.cardTitleSelected : WALL_THEME.cardTitleNormal;
        this.levelLabel.node.active = card.owned;
        if (card.owned) {
            this.levelLabel.string = `Lv.${card.level}`;
        }

        const showBadge = card.equipped || card.canActivate;
        this.badge.active = showBadge;
        if (showBadge) {
            this.badgeBg.color = card.equipped ? WALL_THEME.cardBadgeEquipped : WALL_THEME.cardBadgeActivate;
            this.badgeLabel.string = card.equipped ? '使用中' : '可激活';
            this.badgeLabel.color = WALL_THEME.cardBadgeTextDark;
        }

        this.selected.active = selected;
        this.redDot.active = card.hasRedDot && !pending;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.Preview, id: this.type };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
