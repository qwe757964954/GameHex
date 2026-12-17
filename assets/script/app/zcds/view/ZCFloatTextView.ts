import { formatBattleFloatAmount } from '../../../core/math/CompactNumber';
import { _decorator, Component, Label, Sprite, UITransform, UIOpacity } from 'cc';
import { ZCCombatFloatTextKind, ZCExtraFloatTextKind, type ZCFloatText } from '../model/ZCGameTypes';
import {
    FLOAT_TEXT_DRIFT_DISTANCE,
    FLOAT_TEXT_ENTRANCE_PROGRESS,
    FLOAT_TEXT_GOLD_INCOME_TOP_PX,
    floatTextDrift,
    floatTextEntrance,
    floatTextFade,
    floatTextGoldDrop,
    floatTextGoldRise,
    mapToViewX,
    mapToViewY,
} from './ZCGameViewUtil';
import { ZC_FLOAT_TEXT_COLOR_BY_KIND, ZC_FLOAT_TEXT_COLORS, zcMutableColor } from './ZCTheme';

const { ccclass, property } = _decorator;

@ccclass('ZCFloatTextView')
export class ZCFloatTextView extends Component {

    private static readonly DAMAGE_LANES = [0, -1, 1, -2, 2] as const;
    private static readonly DEFAULT_FONT_SIZE = 30;

    private static readonly CRITICAL_FONT_SIZE = Math.round(ZCFloatTextView.DEFAULT_FONT_SIZE * 1.7);

    private static readonly EXECUTE_FONT_SIZE = 34;

    private static readonly PREFIX_FONT_RATIO = 0.5;

    private static readonly PREFIX_GAP = 6;

    private static readonly DAMAGE_ROW_STEP = 30;
    private static readonly DAMAGE_ROW_DROP_EXTRA = 6;
    private static readonly DAMAGE_ROW_SWAY_CENTER = 4;
    private static readonly DAMAGE_ROW_SWAY_OFFSET = 3;

    private static readonly GOLD_ICON_SPINS = 1;

    private static readonly GOLD_ICON_HALF_SIZE = 15;

    private static readonly GOLD_ICON_TEXT_GAP = 4;

    private static readonly TEXT_WIDTH_MAX = 200;

    private static readonly TEXT_WIDTH_FALLBACK = 40;

    private static battleText(text: Readonly<ZCFloatText>): { prefix: string; value: string } {
        const value = formatBattleFloatAmount(text.value);

        const sign = text.takenFromPlayer ? '-' : '';

        const mark = (prefix: string): string => (text.dealtByPlayer && !text.takenFromPlayer ? prefix : '');
        switch (text.kind) {

            case ZCExtraFloatTextKind.Gold: return { prefix: '', value: '' };

            case ZCExtraFloatTextKind.GoldIncome: return { prefix: '', value: `+${value}` };

            case ZCExtraFloatTextKind.Heal: return { prefix: '', value: `+${value}` };
            case ZCExtraFloatTextKind.Miss: return { prefix: '', value: 'MISS' };

            case ZCCombatFloatTextKind.Critical: return { prefix: mark('暴击'), value: `${sign}${value}` };

            case ZCCombatFloatTextKind.Restraint: return { prefix: mark('克制'), value: `${sign}${value}` };
            case ZCCombatFloatTextKind.Resisted: return { prefix: mark('抵抗'), value: `${sign}${value}` };
            case ZCCombatFloatTextKind.Execute: return { prefix: mark('秒杀'), value: `${sign}${value}` };
            default: return { prefix: '', value: `${sign}${value}` };
        }
    }

    private static damageTravelSign(text: Readonly<ZCFloatText>): 1 | -1 {
        return text.dealtByPlayer === true && text.takenFromPlayer !== true ? 1 : -1;
    }

    @property({ type: Label, group: '节点引用', tooltip: 'Text：显示数值的 Label（必填）' })
    textLabel: Label = null!;

    @property({
        type: Label,
        group: '节点引用',
        tooltip: 'Text/Prefix：暴击 / 克制 / 抵抗 / 秒杀 的小字号前缀（只在我方打出去的伤害上显示）',
    })
    prefixLabel: Label = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'GoldIcon：金币飘字的金币图标（挂在 Text 下自动跟随；gold 与 goldincome 都显示）' })
    goldIcon: Sprite = null!;

    @property({ group: '数值表现', tooltip: '兵种视觉 Prefab 的统一宽高，用于计算头顶和散落范围' })
    damageTargetSize = 98;

    @property({ group: '数值表现', tooltip: '伤害数字与人物头顶之间保留的距离' })
    damageHeadPadding = 6;

    @property({ group: '数值表现', tooltip: '伤害数字的纵向位移距离：我方造成向上飞 / 挨打向下坠（同一距离、方向相反）' })
    damageDropDistance = 100;

    @property({ group: '数值表现', tooltip: '治疗数字的直线上升距离（像素）：匀速走完整条时长，不分轨道不摇摆' })
    healRiseDistance = 75;

    @property({ group: '数值表现', tooltip: '同位置连续伤害的横向轨道间距' })
    damageLaneSpacing = 24;

    @property({ group: '数值表现', tooltip: '起手弹出倍率，1 = 不弹' })
    popScale = 1.25;

    @property({ group: '数值表现', tooltip: '入场段占比（0~1）：前这么久完成位移 + 缩放，之后淡出' })
    entranceProgress = FLOAT_TEXT_ENTRANCE_PROGRESS;

    @property({ group: '数值表现', tooltip: '慢出段的收尾漂移距离（像素）：随该条飘字的方向 —— 我方造成继续上浮 / 挨打继续下沉' })
    driftDistance = FLOAT_TEXT_DRIFT_DISTANCE;

    private readonly tint = zcMutableColor();

    private goldIconOpacity: UIOpacity | null = null;

    private get goldCenterY(): number {
        return this.damageTargetSize * 0.5;
    }

    render(text: Readonly<ZCFloatText>, now: number): void {
        const duration = Math.max(0.001, text.durationSeconds);
        const progress = Math.max(0, Math.min(1, (now - text.startedAt) / duration));

        const parts = ZCFloatTextView.battleText(text);
        this.textLabel.string = parts.value;

        const fontSize = text.takenFromPlayer ? ZCFloatTextView.DEFAULT_FONT_SIZE
            : text.kind === ZCCombatFloatTextKind.Critical || text.kind === ZCCombatFloatTextKind.Artifact ? ZCFloatTextView.CRITICAL_FONT_SIZE
                : text.kind === ZCCombatFloatTextKind.Execute ? ZCFloatTextView.EXECUTE_FONT_SIZE
                    : ZCFloatTextView.DEFAULT_FONT_SIZE;
        this.textLabel.fontSize = fontSize;

        const gold = text.kind === ZCExtraFloatTextKind.Gold ? floatTextGoldDrop(progress) : null;

        const goldIncome = text.kind === ZCExtraFloatTextKind.GoldIncome ? floatTextGoldRise(progress) : null;

        const fade = this.applyColor(
            text, progress, gold ? gold.fade : goldIncome ? goldIncome.fade : null);

        this.renderPrefix(parts.prefix, fontSize, fade);

        this.node.setPosition(mapToViewX(text.x), mapToViewY(text.y), 0);

        this.goldIcon.enabled = gold !== null || goldIncome !== null;

        if (gold) this.renderGoldIcon(gold.spin, fade);
        else if (goldIncome) this.renderGoldIcon(0, fade, this.goldIncomeIconX);
        if (gold) {

            this.textLabel.enabled = false;

            this.textLabel.node.setPosition(0, this.goldCenterY + gold.drop, 0);
            this.textLabel.node.setScale(gold.scale, gold.scale, 1);
            return;
        }
        if (goldIncome) {

            this.textLabel.node.setPosition(
                0, FLOAT_TEXT_GOLD_INCOME_TOP_PX + goldIncome.rise, 0);

            this.textLabel.node.setScale(1, 1, 1);
            return;
        }

        const enter = floatTextEntrance(progress, this.entranceProgress);

        if (text.kind === ZCExtraFloatTextKind.Heal) {
            const headY = this.damageTargetSize * 0.5 + this.damageHeadPadding;

            const rise = this.healRiseDistance * progress;
            const scale = this.popScaleAt(enter);
            this.textLabel.node.setPosition(0, headY + rise, 0);
            this.textLabel.node.setScale(scale, scale, 1);
            return;
        }
        const drift = floatTextDrift(progress, this.entranceProgress);
        const sequence = Math.max(0, text.id - 1);
        const lane = ZCFloatTextView.DAMAGE_LANES[sequence % ZCFloatTextView.DAMAGE_LANES.length];
        const row = Math.floor(sequence / ZCFloatTextView.DAMAGE_LANES.length) % 3;

        const spreadProgress = 0.55 + 0.45 * enter;
        const sway = Math.sin(enter * Math.PI) * (lane === 0 ? (row - 1) * ZCFloatTextView.DAMAGE_ROW_SWAY_CENTER : Math.sign(lane) * ZCFloatTextView.DAMAGE_ROW_SWAY_OFFSET);
        const x = lane * this.damageLaneSpacing * spreadProgress + sway;

        const headY = this.damageTargetSize * 0.5 + this.damageHeadPadding;

        const dir = ZCFloatTextView.damageTravelSign(text);

        const travel = enter * (this.damageDropDistance + row * ZCFloatTextView.DAMAGE_ROW_DROP_EXTRA)
            + drift * this.driftDistance;
        const y = headY + row * ZCFloatTextView.DAMAGE_ROW_STEP + dir * travel;
        this.textLabel.node.setPosition(x, y, 0);

        const scale = this.popScaleAt(enter);
        this.textLabel.node.setScale(scale, scale, 1);
    }

    private renderPrefix(prefix: string, fontSize: number, fade: number): void {
        const label = this.prefixLabel;
        const show = prefix.length > 0;
        label.node.active = show && fade > 0;
        if (!show) return;
        const prefixSize = Math.max(1, Math.round(fontSize * ZCFloatTextView.PREFIX_FONT_RATIO));
        label.string = prefix;
        label.fontSize = prefixSize;

        label.color = this.tint;
        const textWidth = this.readTextWidth();
        const prefixWidth = prefix.length * prefixSize;
        label.node.setPosition(
            -(textWidth * 0.5 + ZCFloatTextView.PREFIX_GAP + prefixWidth * 0.5), 0, 0);
    }

    private popScaleAt(enter: number): number {
        return 1 + (this.popScale - 1) * (1 - enter);
    }

    private renderGoldIcon(spin: number, fade: number, x = 0): void {
        const icon = this.goldIcon;
        icon.node.setPosition(x, 0, 0);
        icon.node.setRotationFromEuler(0, 0, spin * ZCFloatTextView.GOLD_ICON_SPINS * 360);
        const opacity = this.getGoldIconOpacity();
        opacity.opacity = Math.round(255 * fade);
    }

    private get goldIncomeIconX(): number {
        return -(this.readTextWidth() * 0.5
            + ZCFloatTextView.GOLD_ICON_TEXT_GAP
            + ZCFloatTextView.GOLD_ICON_HALF_SIZE);
    }

    private readTextWidth(): number {

        const width = this.textLabel.node.getComponent(UITransform).width;
        return width > 0 && width <= ZCFloatTextView.TEXT_WIDTH_MAX
            ? width : ZCFloatTextView.TEXT_WIDTH_FALLBACK;
    }

    private getGoldIconOpacity(): UIOpacity {
        if (!this.goldIconOpacity) {
            this.goldIconOpacity = this.goldIcon.node.getComponent(UIOpacity)
                ?? this.goldIcon.node.addComponent(UIOpacity);
        }
        return this.goldIconOpacity;
    }

    private applyColor(text: Readonly<ZCFloatText>, progress: number, fadeOverride: number | null = null): number {

        const base = text.takenFromPlayer
            ? ZC_FLOAT_TEXT_COLORS.playerLoss
            : ZC_FLOAT_TEXT_COLOR_BY_KIND[text.kind];

        const fade = fadeOverride === null ? floatTextFade(progress, this.entranceProgress) : fadeOverride;
        this.tint.set(base.r, base.g, base.b, Math.round(base.a * fade));
        this.textLabel.color = this.tint;
        this.textLabel.enabled = fade > 0;
        return fade;
    }
}
