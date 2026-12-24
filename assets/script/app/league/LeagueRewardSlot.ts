import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('LeagueRewardSlot')
export class LeagueRewardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Icon：道具图标（没有映射图时整节点隐藏）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Count：数量（showCount=false 或数量<=0 时隐藏）' })
    countLabel: Label = null!;

    @property({ tooltip: '数量前缀（商店「×100」；留空 = 纯数字）' })
    countPrefix = '';

    private frame: Sprite | null = null;

    protected onLoad(): void {
        this.frame = this.getComponent(Sprite);
    }

    get frameSprite(): Sprite | null {
        return this.frame;
    }

    render(
        qualityFrame: SpriteFrame | null,
        iconFrame: SpriteFrame | null,
        count: number,
        showCount = true,
    ): void {
        if (qualityFrame && this.frame) this.frame.spriteFrame = qualityFrame;
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = !!iconFrame;
        this.setCount(count, showCount);
    }

    setCount(count: number, showCount = true): void {
        const n = Number.isFinite(count) ? Math.trunc(count) : 0;
        const show = showCount && n > 0;
        this.countLabel.node.active = show;
        if (show) this.countLabel.string = `${this.countPrefix}${n}`;
    }

    hide(): void {
        this.node.active = false;
    }
}
