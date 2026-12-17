import { _decorator, Button, Component, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';

const { ccclass, property } = _decorator;

export interface ITowerActionBarState {
    readonly showLevel: boolean;
    readonly canLevel: boolean;
    readonly hasLevelCost: boolean;
    readonly levelBlueprintAffordable: boolean;
    readonly levelGoldAffordable: boolean;
    readonly levelBlueprintText: string;
    readonly levelGoldText: string;
    readonly levelMaxText: string;
    readonly canGrade: boolean;
    readonly hasGradeCost: boolean;
    readonly gradeAffordable: boolean;
    readonly gradeText: string;
    readonly gradeCost: string;
    readonly gradeCostIcon: SpriteFrame | null;
    readonly gradeMaxText: string;
    readonly showGradeReady: boolean;
    readonly gradeReadyText: string;
}

/** 防御塔操作条：升级/升星按钮（横向 Layout 自动居中）、物品图标材料消耗与可升星气泡。 */
@ccclass('TowerActionBar')
export class TowerActionBar extends Component {
    @property(Layout) buttonsLayout: Layout = null!;
    @property(Button) levelButton: Button = null!;
    @property(Button) gradeButton: Button = null!;
    @property(Node) levelCostRow: Node = null!;
    @property(Label) levelBlueprintCost: Label = null!;
    @property(Label) levelGoldCost: Label = null!;
    @property(Label) levelMaxLabel: Label = null!;
    @property(Label) gradeText: Label = null!;
    @property(Node) gradeCostRow: Node = null!;
    @property(Sprite) gradeCostIcon: Sprite = null!;
    @property(Label) gradeCost: Label = null!;
    @property(Label) gradeMaxLabel: Label = null!;
    @property(Node) gradeReadyBadge: Node = null!;
    @property(Label) gradeReadyLabel: Label = null!;

    protected onLoad(): void {
        this.levelButton.node.on(Button.EventType.CLICK, this.onLevel, this);
        this.gradeButton.node.on(Button.EventType.CLICK, this.onGrade, this);
    }

    render(state: ITowerActionBarState): void {
        this.levelButton.node.active = state.showLevel;
        this.levelButton.interactable = state.canLevel;
        this.levelCostRow.active = state.hasLevelCost;
        this.levelMaxLabel.node.active = !state.hasLevelCost;
        this.levelMaxLabel.string = state.levelMaxText;
        this.levelBlueprintCost.string = state.levelBlueprintText;
        this.levelBlueprintCost.color = state.levelBlueprintAffordable
            ? COMMON_THEME_COLORS.white : COMMON_THEME_COLORS.hintError;
        this.levelGoldCost.string = state.levelGoldText;
        this.levelGoldCost.color = state.levelGoldAffordable
            ? COMMON_THEME_COLORS.white : COMMON_THEME_COLORS.hintError;

        this.gradeButton.interactable = state.canGrade;
        this.gradeText.string = state.gradeText;
        this.gradeCostRow.active = state.hasGradeCost;
        this.gradeCostIcon.spriteFrame = state.gradeCostIcon;
        this.gradeMaxLabel.node.active = !state.hasGradeCost;
        this.gradeMaxLabel.string = state.gradeMaxText;
        this.gradeCost.string = state.gradeCost;
        this.gradeCost.color = !state.hasGradeCost || state.gradeAffordable
            ? COMMON_THEME_COLORS.white : COMMON_THEME_COLORS.hintError;
        this.gradeReadyBadge.active = state.showGradeReady;
        this.gradeReadyLabel.string = state.gradeReadyText;
        this.buttonsLayout.updateLayout(true);
    }

    private onLevel(): void {
        this.emit({ kind: TowerIntent.Level });
    }

    private onGrade(): void {
        this.emit({ kind: TowerIntent.Grade });
    }

    private emit(intent: TowerIntentEvent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
