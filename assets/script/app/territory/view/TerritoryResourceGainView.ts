import { _decorator, Component, Label, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    territoryGainContentX,
    territoryGainFx,
    type ITerritoryGainFx,
} from './TerritoryResourceGain';

const { ccclass, property } = _decorator;

/** 领地「资源获得」读数 —— icon + 数字从起点升起、边升边淡出。 */
@ccclass('TerritoryResourceGainView')
export class TerritoryResourceGainView extends Component {
    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：资源图标（银币 / 体力）' })
    iconSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Amount：+N 数值' })
    amountLabel: Label = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '挂在根节点上的 cc.UIOpacity（整条一起淡出）' })
    opacity: UIOpacity = null!;

    /** < 0 = 空闲（可被复用）。 */
    private elapsed = -1;
    private baseY = 0;

    /** 从节点当前的 y 起飘。 */
    play(frame: SpriteFrame | null, amount: number): void {
        this.baseY = this.node.position.y;
        this.elapsed = 0;
        this.node.active = true;
        if (this.iconSprite.spriteFrame !== frame) this.iconSprite.spriteFrame = frame;
        const text = `+${Math.max(0, Math.round(amount))}`;
        if (this.amountLabel.string !== text) this.amountLabel.string = text;
        this.layoutContent();
        this.apply(territoryGainFx(0) as ITerritoryGainFx);
    }

    /** 按本次文本的实测宽度把 icon + 数字整组重新居中（组中心恒在节点原点）。 */
    private layoutContent(): void {
        const icon = this.iconSprite.node;
        const amount = this.amountLabel.node;
        const iconSize = icon.getComponent(UITransform);
        const amountSize = amount.getComponent(UITransform);
        this.amountLabel.updateRenderData(true);
        // 宽度为 0 / NaN（首帧还没排版）⇒ 返回 null，保持 prefab 摆位，别把整组甩到左边。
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

    /** 每帧推进。@returns 是否还在播（false = 已播完，调用方可回收）。 */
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

    /** 立刻收尾（换章 / 重渲染前调）：节点回池，位置留给下次 play 重设。 */
    stop(): void {
        this.elapsed = -1;
        this.node.active = false;
    }

    private apply(fx: ITerritoryGainFx): void {
        const node = this.node;
        node.setPosition(node.position.x, this.baseY + fx.offsetY, 0);
        node.setScale(fx.scale, fx.scale, 1);
        const alpha = Math.max(0, Math.min(255, Math.round(fx.opacity * 255)));
        if (this.opacity.opacity !== alpha) this.opacity.opacity = alpha;
    }
}
