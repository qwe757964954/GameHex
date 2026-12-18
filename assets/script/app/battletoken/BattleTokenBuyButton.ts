import { _decorator, Button, CCInteger, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PlanPrice } from './BattleTokenTable';

const { ccclass, property } = _decorator;

@ccclass('BattleTokenBuyButton')
export class BattleTokenBuyButton extends Component {
    @property({ type: Sprite, tooltip: '底图（bt_btn_yellow / bt_btn_red / bt_btn_free）' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: '货币 / 道具小图标（无图标时整节点隐藏）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '金额（￥6）或数量（680）' })
    title: Label = null!;

    @property({ type: Button, tooltip: '按钮本体' })
    button: Button = null!;

    @property({ type: Node, tooltip: '已开通的对勾（FGUI n21，挂 `gearDisplay controller="解锁" pages="1"`）' })
    checkMark: Node = null!;

    @property({ type: SpriteFrame, tooltip: '黄底（生成器写入）' })
    yellowFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '红底（生成器写入）' })
    redFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '免费档底图（生成器写入）' })
    freeFrame: SpriteFrame = null!;

    @property({ type: CCInteger, tooltip: '有图标时文字左边缘的 x' })
    titleXWithIcon = 0;

    @property({ type: CCInteger, tooltip: '无图标时文字左边缘的 x' })
    titleXNoIcon = 0;

    @property({ type: CCInteger, tooltip: '有图标时图标的 x' })
    iconX = 0;

    private _onBuy: (() => void) | null = null;

    bindBuy(handler: (() => void) | null): void {
        this._onBuy = handler;
    }

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this._handleClick, this);
    }

    private _handleClick(): void {
        if (this._onBuy) this._onBuy();
    }

    render(
        kind: PlanPrice,
        text: string,
        iconFrame: SpriteFrame | null,
        unlocked: boolean,
        red: boolean,
    ): void {
        const frame = kind === PlanPrice.Free ? this.freeFrame : (red ? this.redFrame : this.yellowFrame);
        this.bg.spriteFrame = frame;
        this.title.string = text;
        const pos = this.title.node.position;
        this.title.node.setPosition(iconFrame ? this.titleXWithIcon : this.titleXNoIcon, pos.y, pos.z);
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = !!iconFrame;
        if (iconFrame) {
            const iconPos = this.icon.node.position;
            this.icon.node.setPosition(this.iconX, iconPos.y, iconPos.z);
        }
        this.checkMark.active = unlocked;
    }
}
