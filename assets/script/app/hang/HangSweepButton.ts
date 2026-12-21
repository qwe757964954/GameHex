import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { HJ_SPRITE_SIMPLE } from './HangArt';

const { ccclass, property } = _decorator;

@ccclass('HangSweepButton')
export class HangSweepButton extends Component {
    @property({ type: Button, tooltip: '整块按钮' })
    button: Button = null!;

    @property({ type: Label, tooltip: '「快速征收」' })
    title: Label = null!;

    @property({ type: Node, tooltip: '看广告小图标（新版设计不展示，恒隐藏）' })
    adIcon: Node | null = null;

    @property({ type: Sprite, tooltip: '体力图标（新版设计不展示）' })
    costIcon: Sprite = null!;

    @property({ type: Label, tooltip: '体力花费文案（新版设计不展示）' })
    cost: Label = null!;

    @property({ type: RedDot, tooltip: '红点（本轮恒 `false`）' })
    redDot: RedDot = null!;

    private static readonly TITLE_POS = { x: 29, y: -1 };

    private _onTap: (() => void) | null = null;

    bindTap(handler: (() => void) | null): void {
        this._onTap = handler;
    }

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this._handleClick, this);
    }

    private _handleClick(): void {
        if (this._onTap) this._onTap();
    }

    renderFree(_hasFree: boolean): void {
        this.title.node.setPosition(HangSweepButton.TITLE_POS.x, HangSweepButton.TITLE_POS.y, 0);
        if (this.adIcon) this.adIcon.active = false;
    }

    renderCost(text: string): void {
        this.cost.string = text;
    }

    renderCostIcon(frame: SpriteFrame | null): void {
        this.costIcon.spriteFrame = frame;
        this.costIcon.type = HJ_SPRITE_SIMPLE;
        this.costIcon.node.active = false;
    }

    renderRedDot(visible: boolean): void {
        this.redDot.setRedDot(visible);
    }
}
