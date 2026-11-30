import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { HJ_SPRITE_SIMPLE } from './HangArt';

const { ccclass, property } = _decorator;

/**
 * 「快速征收」按钮（蓝湖 218×90）。
 *
 * 按钮内只剩标题；倍率角标 `HangGearSwitch` 由 `HangPage` 作为**兄弟节点**叠在左侧，
 * 避免嵌套按钮同时吃点击。体力花费/看广告小图标在新版设计里不展示 ⇒ 节点保留在
 * prefab 里但恒隐藏，`renderCost` / `renderCostIcon` 只更新数据不亮节点。
 */
@ccclass('HangSweepButton')
export class HangSweepButton extends Component {
    @property({ type: Button, tooltip: '整块按钮' })
    button: Button = null;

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

    /** 标题在按钮内的固定局部坐标（蓝湖 `快速征收` 居中偏右）。 */
    private static readonly TITLE_POS = { x: 29, y: -1 };

    private _onTap: (() => void) | null = null;

    /** 绑定点击回调（防抖 / 体力校验 / 广告二次确认都在 `HangPage`）。 */
    bindTap(handler: (() => void) | null): void {
        this._onTap = handler;
    }

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this._handleClick, this);
    }

    private _handleClick(): void {
        if (this._onTap) this._onTap();
    }

    /**
     * 铺免费状态。
     *
     * @param _hasFree 还有免费次数吗；新版设计不再移动标题，也不再看广告小图标。
     */
    renderFree(_hasFree: boolean): void {
        this.title.node.setPosition(HangSweepButton.TITLE_POS.x, HangSweepButton.TITLE_POS.y, 0);
        if (this.adIcon) this.adIcon.active = false;
    }

    /** 铺花费文案（`x10`，节点不显示）。 */
    renderCost(text: string): void {
        this.cost.string = text;
    }

    /** 铺体力图标（节点不显示）。 */
    renderCostIcon(frame: SpriteFrame | null): void {
        this.costIcon.spriteFrame = frame;
        this.costIcon.type = HJ_SPRITE_SIMPLE;
        this.costIcon.node.active = false;
    }

    /** 红点显隐（本轮恒 `false`）。 */
    renderRedDot(visible: boolean): void {
        this.redDot.setRedDot(visible);
    }
}
