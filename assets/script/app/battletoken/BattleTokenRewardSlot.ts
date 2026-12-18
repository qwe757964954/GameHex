import {_decorator, Button, Component, Node, Sprite, SpriteFrame} from 'cc';
import { RedDot } from '../common/RedDot';
import { BT_SPRITE_SIMPLE } from './BattleTokenArt';
import type { IRewardSlotState } from './BattleTokenTable';

const { ccclass, property } = _decorator;

@ccclass('BattleTokenRewardSlot')
export class BattleTokenRewardSlot extends Component {
    @property({ type: Sprite, tooltip: '品质框（`image/frame/common_img_pzk_*`）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: '道具图标（`item` / `roleProperty` 两支分流解析）' })
    icon: Sprite = null!;

    @property({ type: Node, tooltip: '已领取对勾（复用 sevenDay/sd_check）' })
    checkMark: Node = null!;

    @property({ type: Node, tooltip: '置灰遮罩（bt_icon_mask）' })
    mask: Node = null!;

    @property({ type: Node, tooltip: '未解锁的锁标（bt_lock）' })
    lockIcon: Node = null!;

    @property({ type: RedDot, tooltip: '可领取红点（工程通用红点）' })
    redDot: RedDot = null!;

    @property({ type: Button, tooltip: '整格的按钮（可领取时才 interactable）' })
    button: Button = null!;

    private _onTake: (() => void) | null = null;

    bindTake(handler: (() => void) | null): void {
        this._onTake = handler;
    }

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this._handleClick, this);
    }

    private _handleClick(): void {
        if (this._onTake) this._onTake();
    }

    render(state: IRewardSlotState, frame: SpriteFrame | null, iconFrame: SpriteFrame | null): void {
        this.frame.spriteFrame = frame;
        this.frame.type = BT_SPRITE_SIMPLE;
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = !!iconFrame;
        this.checkMark.active = state.taken;
        this.mask.active = state.masked;
        this.lockIcon.active = !state.unlocked;
        this.redDot.setRedDot(state.claimable);
        this.button.interactable = state.canTake;
    }

    hide(): void {
        this.node.active = false;
    }
}
