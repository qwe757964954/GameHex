import { _decorator, Component, Sprite, SpriteFrame, UITransform } from 'cc';
import { RedDot } from '../common/RedDot';
import { RdExprBinding } from '../rd/RedDotBinding';
import { ENTRANCE_ITEM_SIZE } from './MainEntranceTypes';

const { ccclass, property } = _decorator;

@ccclass('MainEntranceItemView')
export class MainEntranceItemView extends Component {
    @property({ type: Sprite, tooltip: 'Icon：入口图标 Sprite' })
    icon: Sprite = null!;

    @property({ type: UITransform, tooltip: 'Icon：入口图标的 UITransform' })
    iconTransform: UITransform = null!;

    @property({ type: RedDot, tooltip: 'RedDot：红点组件' })
    redDot: RedDot = null!;

    private binding: RdExprBinding = null!;

    protected onLoad(): void {
        this.binding = new RdExprBinding(this.redDot);
    }

    protected onDestroy(): void {
        if (this.binding) this.binding.unbind();
    }

    render(frame: SpriteFrame | null, expr: string): void {
        this.icon.spriteFrame = frame;

        const raw = frame?.originalSize;
        if (!raw || raw.width <= 0 || raw.height <= 0) {
            this.iconTransform.setContentSize(ENTRANCE_ITEM_SIZE, ENTRANCE_ITEM_SIZE);
        } else {
            const fit = Math.min(ENTRANCE_ITEM_SIZE / raw.width, ENTRANCE_ITEM_SIZE / raw.height);
            this.iconTransform.setContentSize(raw.width * fit, raw.height * fit);
        }

        if (this.binding.currentExpr === expr) return;
        this.binding.bind(expr);
    }
}