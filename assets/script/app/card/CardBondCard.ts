import { _decorator, Component, Label, Node, Sprite } from 'cc';
import type { ZCCardFrames } from './CardLineupCard';
import type { ICardBondCardView } from './CardLineupEvents';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import { CARD_THEME_COLORS } from './CardTheme';

const { ccclass, property } = _decorator;

@ccclass('CardBondCard')
export class CardBondCard extends Component {
    @property(Sprite) face: Sprite = null!;
    @property(Sprite) hero: Sprite = null!;
    @property(Sprite) badge: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Node) highlight: Node = null!;
    @property(Node) onField: Node = null!;
    @property(Label) onFieldLabel: Label = null!;
    @property(Node) lock: Node = null!;
    @property(Label) lockedLabel: Label = null!;

    render(item: ICardBondCardView): void {
        const isLocked = !item.onField && item.level <= 0;
        this.nameLabel.string = item.card.name;
        this.highlight.active = item.onField;
        this.onField.active = item.onField;
        this.lock.active = isLocked;
        this.lockedLabel.node.active = isLocked;
        this.onFieldLabel.string = CARD_LINEUP_TEXTS.bondOnField;
        this.lockedLabel.string = CARD_LINEUP_TEXTS.detailChainLocked;
        this.face.grayscale = isLocked;
        this.face.color = isLocked ? CARD_THEME_COLORS.bondLockedArt : CARD_THEME_COLORS.normal;
        this.hero.color = isLocked ? CARD_THEME_COLORS.bondLockedArt : CARD_THEME_COLORS.normal;
    }

    setArt(frames: ZCCardFrames): void {
        this.face.spriteFrame = frames.face;
        this.hero.spriteFrame = frames.hero;
        this.badge.spriteFrame = frames.badge;
    }
}
