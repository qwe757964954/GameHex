import { _decorator, Button, Component, Label } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';

const { ccclass, property } = _decorator;

export interface ITowerActionBarState {
    readonly showLevel: boolean;
    readonly canLevel: boolean;
    readonly levelCost: string;
    readonly canGrade: boolean;
    readonly gradeText: string;
    readonly gradeCost: string;
    readonly showDeploy: boolean;
    readonly canDeploy: boolean;
    readonly deployText: string;
}

/** 防御塔操作条：升级/升星/上阵三个按钮与费用文案。 */
@ccclass('TowerActionBar')
export class TowerActionBar extends Component {
    @property(Button) levelButton: Button = null!;
    @property(Button) gradeButton: Button = null!;
    @property(Button) deployButton: Button = null!;
    @property(Label) levelCost: Label = null!;
    @property(Label) gradeText: Label = null!;
    @property(Label) gradeCost: Label = null!;
    @property(Label) deployText: Label = null!;

    protected onLoad(): void {
        this.levelButton.node.on(Button.EventType.CLICK, this.onLevel, this);
        this.gradeButton.node.on(Button.EventType.CLICK, this.onGrade, this);
        this.deployButton.node.on(Button.EventType.CLICK, this.onDeploy, this);
    }

    render(state: ITowerActionBarState): void {
        this.levelButton.node.active = state.showLevel;
        this.levelButton.interactable = state.canLevel;
        this.levelCost.string = state.levelCost;
        this.gradeButton.interactable = state.canGrade;
        this.gradeText.string = state.gradeText;
        this.gradeCost.string = state.gradeCost;
        this.deployButton.node.active = state.showDeploy;
        this.deployButton.interactable = state.canDeploy;
        this.deployText.string = state.deployText;
    }

    private onLevel(): void {
        this.emit({ kind: TowerIntent.Level });
    }

    private onGrade(): void {
        this.emit({ kind: TowerIntent.Grade });
    }

    private onDeploy(): void {
        this.emit({ kind: TowerIntent.Deployment });
    }

    private emit(intent: TowerIntentEvent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
