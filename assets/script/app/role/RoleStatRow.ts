import { _decorator, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { ROLE_STAT_TONE_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;

export enum RoleStatTone {
    Normal = 'normal',
    Attack = 'attack',
    Life = 'life',
    Defense = 'defense',
    Gem = 'gem',
}

const TONE_COLORS: Readonly<Record<RoleStatTone | 'muted', Color>> = ROLE_STAT_TONE_COLORS;

/** 把「攻击 +12」拆成键与值；没有空格/冒号分隔时整行作为键。 */
export function splitStatLine(line: string): { key: string; value: string } {
    const text = line.trim();
    if (!text) return { key: '', value: '' };

    const colon = Math.max(text.lastIndexOf('：'), text.lastIndexOf(':'));
    if (colon > 0 && colon < text.length - 1) {
        return { key: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim() };
    }

    const match = text.match(/^(.+?)\s+([+\-]?\d+(?:\.\d+)?%?)$/);
    if (match) return { key: match[1].trim(), value: match[2].trim() };
    return { key: text, value: '' };
}

/**
 * 装备弹窗里的一行属性卡片。
 *
 * 行节点为浅米色圆角卡片，左侧显示对应属性图标，右侧显示数值；
 * 宝石附加属性在末尾追加「宝石」小标签。所有子控件与图标帧均在 Prefab 中绑定，运行时只做幂等赋值。
 */
@ccclass('RoleStatRow')
export class RoleStatRow extends Component {
    @property({ type: Label, tooltip: '属性名' })
    keyLabel: Label = null!;

    @property({ type: Label, tooltip: '属性值' })
    valueLabel: Label = null!;

    @property({ type: Sprite, tooltip: '左侧属性图标' })
    iconSprite: Sprite = null!;

    @property({ type: SpriteFrame, tooltip: '攻击图标（剑）' })
    iconAttack: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '生命图标（红心）' })
    iconLife: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '强化/防御图标（铁锤）' })
    iconEnhance: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '通用附加属性图标' })
    iconExtra: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '宝石附加属性图标' })
    iconGem: SpriteFrame = null!;

    @property({ type: Node, tooltip: '「宝石」来源标签容器' })
    tagNode: Node = null!;

    @property({ type: Label, tooltip: '「宝石」来源标签文字' })
    tagLabel: Label = null!;

    public setData(key: string, value: string, tone: RoleStatTone = RoleStatTone.Normal, tag?: string): void {
        this.node.active = true;
        this.keyLabel.string = key;
        this.valueLabel.string = value;

        this.valueLabel.color = value === '—' ? TONE_COLORS.muted : TONE_COLORS[tone];
        this.iconSprite.spriteFrame = this.resolveIcon(tone, tag);

        // 标签一律全量写（没有 tag 就清空）：只「有值才写」会把上一行的「宝石」带到别的行上。
        this.tagNode.active = !!tag;
        this.tagLabel.string = tag ?? '';
    }

    public setLine(line: string, tone: RoleStatTone = RoleStatTone.Normal, tag?: string): void {
        const parsed = splitStatLine(line);
        if (!parsed.key) {
            this.clear();
            return;
        }
        this.setData(parsed.key, parsed.value, tone, tag);
    }

    public clear(): void {
        this.node.active = false;
    }

    private resolveIcon(tone: RoleStatTone, tag?: string): SpriteFrame {
        if (tag || tone === RoleStatTone.Gem) return this.iconGem;
        if (tone === RoleStatTone.Attack) return this.iconAttack;
        if (tone === RoleStatTone.Life) return this.iconLife;
        if (tone === RoleStatTone.Defense) return this.iconEnhance;
        return this.iconExtra;
    }
}
