import { _decorator, Button, Component } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { battleTokenTabRdExpr } from '../battletoken/BattleTokenTable';
import { RedDot } from '../common/RedDot';
import { RdExprBinding } from '../rd/RedDotBinding';
import { FundEvent } from './FundEvents';
import { FUND_TYPE } from './FundModel';

const { ccclass, property } = _decorator;

@ccclass('FundEntry')
export class FundEntry extends Component {
    @property(Button) button: Button = null!;
    @property(RedDot) redDot: RedDot = null!;

    private binding: RdExprBinding = null!;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.open, this);
        this.binding = new RdExprBinding(this.redDot);
        this.binding.bind(battleTokenTabRdExpr(FUND_TYPE));
    }

    protected onDestroy(): void {
        this.binding.unbind();
    }

    private open(): void {
        EventMgr.instance.emit(FundEvent.Open);
    }
}
