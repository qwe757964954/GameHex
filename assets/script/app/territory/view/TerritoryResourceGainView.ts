import { _decorator, Component, Label, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    territoryGainContentX,
    territoryGainFx,
    type ITerritoryGainFx,
} from './TerritoryResourceGain';

const { ccclass, property } = _decorator;

@ccclass('TerritoryResourceGainView')
export class TerritoryResourceGainView extends Component {
    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：资源图标（银币 / 体力）' })
    iconSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Amount：+N 数值' })
    amountLabel: Label = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '挂在根节点上的 cc.UIOpacity（整条一起淡出）' })
    opacity: UIOpacity = null!;

    private elapsed = -1;
    private baseY = 0;

    play(frame: SpriteFrame | null, amount: number): void {
        this.baseY = this.node.position.y;
        this.elapsed = 0;
        this.node.active = true;
        this.iconSprite.spriteFrame = frame;
        this.amountLabel.string = `+${Math.max(0, Math.round(amount))}`;
        this.layoutContent();
        this.apply(territoryGainFx(0) as ITerritoryGainFx);
    }

    private layoutContent(): void {
        const icon = this.iconSprite.node;
        const amount = this.amountLabel.node;
        const iconSize = icon.getComponent(UITransform);
        const amountSize = amount.getComponent(UITransform);
        this.amountLabel.updateRenderData(true);
        const x = territoryGainContentX(
            iconSize.width,
            amountSize.width,
            iconSize.anchorX,
            amountSize.anchorX,
        );
        if (!x) return;
        icon.setPosition(x.iconX, icon.position.y, 0);
        amount.setPosition(x.textX, amount.position.y, 0);
    }

    step(dt: number): boolean {
        if (this.elapsed < 0) return false;
        this.elapsed += dt;
        const fx = territoryGainFx(this.elapsed);
        if (!fx) {
            this.stop();
            return false;
        }
        this.apply(fx);
        return true;
    }

    stop(): void {
        this.elapsed = -1;
        this.node.active = false;
    }

    private apply(fx: ITerritoryGainFx): void {
        const node = this.node;
        node.setPosition(node.position.x, this.baseY + fx.offsetY, 0);
        node.setScale(fx.scale, fx.scale, 1);
        this.opacity.opacity = Math.max(0, Math.min(255, Math.round(fx.opacity * 255)));
    }
}
