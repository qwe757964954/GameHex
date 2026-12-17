import { _decorator, Button, Component, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import type { TowerViewState } from './TowerModel';
import { TOWER_FORMATION_COLORS } from './TowerTheme';

const { ccclass, property } = _decorator;
const WHITE = COMMON_THEME_COLORS.white;
const LOCKED = COMMON_THEME_COLORS.tabDisabledTint;

type TowerCardData = TowerViewState['cards'][number];

/** 编队页防御塔小卡：113×113 品质框、塔图、右上等级角标、已上阵勾与底部黑底条（已上阵/碎片进度）。 */
@ccclass('TowerFormationCard')
export class TowerFormationCard extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) frame: Sprite = null!;
    @property(Sprite) image: Sprite = null!;
    @property(Node) levelBg: Node = null!;
    @property(Label) levelLabel: Label = null!;
    @property(Node) dim: Node = null!;
    @property(Node) checkmark: Node = null!;
    @property(Node) footerBg: Node = null!;
    @property(Label) deployedLabel: Label = null!;
    @property(Node) pieceRow: Node = null!;
    @property(Layout) pieceRowLayout: Layout = null!;
    @property(Label) pieceOwned: Label = null!;
    @property(Label) pieceTarget: Label = null!;

    private index = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: TowerCardData, index: number, deployed: boolean, pending: boolean,
        frame: SpriteFrame | null, qualityFrame: SpriteFrame | null): void {
        this.index = index;
        this.button.interactable = !pending;
        const unlocked = card.level > 0;
        this.frame.spriteFrame = qualityFrame;
        this.image.spriteFrame = frame;
        this.image.color = unlocked ? WHITE : LOCKED;
        this.levelBg.active = unlocked;
        this.levelLabel.string = unlocked ? `${card.level}级` : '';
        this.dim.active = deployed;
        this.checkmark.active = deployed;
        this.footerBg.active = deployed || !unlocked;
        this.deployedLabel.node.active = deployed;
        this.pieceRow.active = !unlocked;
        this.pieceOwned.string = String(card.pieces);
        this.pieceOwned.color = card.pieces >= card.activationCost
            ? TOWER_FORMATION_COLORS.deployedGreen : TOWER_FORMATION_COLORS.pieceShort;
        this.pieceTarget.string = `/${card.activationCost}`;
        if (!unlocked) {
            this.pieceOwned.updateRenderData(true);
            this.pieceTarget.updateRenderData(true);
            this.pieceRowLayout.updateLayout(true);
        }
    }

    private onClick(): void {
        const intent: TowerIntentEvent = { kind: TowerIntent.FormationCard, index: this.index };
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
