import { formatDamageStatsValue } from '../../../core/math/CompactNumber';
import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { damageStatsBarRatio } from '../model/ZCDamageStats';

const { ccclass, property, disallowMultiple } = _decorator;

@ccclass('RunAwayUnitItem')
@disallowMultiple
export class RunAwayUnitItem extends Component {
    @property({ type: Sprite, tooltip: 'Base：品级底框（Avatar 容器内的整张 pzk，超出部分由 Mask 裁掉）' })
    base: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Avatar：单位头像（叠在品级底框上层）' })
    avatar: Sprite = null!;

    @property({ type: Label, tooltip: 'Value：当前页签的数值（伤害 / 承伤）' })
    valueLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Fill：进度条填充（Sprite Type = FILLED，横向）' })
    fill: Sprite = null!;

    private defaultBase: SpriteFrame | null = null;

    protected onLoad(): void {
        this.defaultBase = this.base.spriteFrame;
    }

    public render(
        value: number,
        total: number,
        frame: SpriteFrame | null,
        baseFrame: SpriteFrame | null,
    ): void {
        this.base.spriteFrame = baseFrame ?? this.defaultBase;
        this.avatar.spriteFrame = frame;
        this.valueLabel.string = formatDamageStatsValue(value);
        this.fill.fillRange = damageStatsBarRatio(value, total);
    }

    public clear(): void {
        this.base.spriteFrame = this.defaultBase;
        this.avatar.spriteFrame = null;
        this.valueLabel.string = '';
        this.fill.fillRange = 0;
    }
}
