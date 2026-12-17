import { Color, Label, Node, UITransform } from 'cc';
import { type IBigMapTopResourceSource, formatBigMapResourceAmount } from './BigMapTopHudTypes';
import {
    formatResBarSpendFloat,
    resBarCountValue,
    resBarHitFx,
    resBarSpendFlashColor,
    resBarSpendFloatFx,
    resBarSpendFx,
} from '../../main/MainResBarFeedback';
import { BigMapResType } from '../model/BigMapTypes';

const FLOAT_OUTLINE_WIDTH = 2;

const FLOAT_GAP = 2;

export class BigMapResourceFeedback {
    private readonly label: Label;
    private readonly baseScale: number;
    private readonly baseY: number;
    private readonly baseR: number;
    private readonly baseG: number;
    private readonly baseB: number;
    private readonly baseA: number;

    private hitElapsed = -1;
    private hitFrom = 0;
    private hitTo = 0;

    private spendElapsed = -1;
    private spendFrom = 0;
    private spendTo = 0;
    private spendAmount = 0;

    private suffix = '';

    private settledAmount: number | null = null;

    private floatNode: Node | null = null;
    private floatLabel: Label | null = null;
    private floatConfigured = false;
    private floatStartY = 0;
    private floatX = 0;

    constructor(label: Label) {
        this.label = label;
        this.baseScale = label.node.scale.x;
        this.baseY = label.node.position.y;
        const color = label.color;
        this.baseR = color.r;
        this.baseG = color.g;
        this.baseB = color.b;
        this.baseA = color.a;

        const floatNode = label.node.getChildByName('SpendFloat');
        this.floatNode = floatNode;
        this.floatLabel = floatNode ? floatNode.getComponent(Label) : null;
    }

    get isPlaying(): boolean {
        return this.hitElapsed >= 0 || this.spendElapsed >= 0;
    }

    sync(view: IBigMapTopResourceSource): boolean {
        if (view.amountKnown === false) {
            this.cancel();
            return false;
        }
        const amount = Math.floor(view.amount);
        if (this.settledAmount === null) {
            this.settledAmount = amount;
            return false;
        }
        const previous = this.settledAmount;
        if (amount === previous) return this.isPlaying;
        this.settledAmount = amount;
        if (amount < previous) this.beginSpend(previous, amount, view);
        else this.beginHit(previous, amount, view);
        return true;
    }

    step(dt: number): boolean {
        const safe = Number.isFinite(dt) && dt > 0 ? dt : 0;
        let busy = false;
        if (this.hitElapsed >= 0) {
            this.hitElapsed += safe;
            if (!resBarHitFx(this.hitElapsed)) this.finishHit();
            else {
                this.applyHit();
                busy = true;
            }
        }
        if (this.spendElapsed >= 0) {
            this.spendElapsed += safe;
            if (!resBarSpendFx(this.spendElapsed)) this.finishSpend();
            else {
                this.applySpend();
                busy = true;
            }
        }
        return busy;
    }

    cancel(): void {
        this.cancelHit();
        this.cancelSpend();
        this.hideFloat();
        this.settledAmount = null;
    }

    private beginHit(from: number, to: number, view: IBigMapTopResourceSource): void {
        this.cancelSpend();
        this.hitFrom = from;
        this.hitTo = to;
        this.suffix = this.suffixOf(view);
        this.hitElapsed = 0;
        this.applyHit();
    }

    private beginSpend(from: number, to: number, view: IBigMapTopResourceSource): void {
        this.cancelHit();
        this.spendFrom = from;
        this.spendTo = to;
        this.spendAmount = Math.max(1, from - to);
        this.suffix = this.suffixOf(view);
        this.spendElapsed = 0;
        this.prepareFloat();
        this.applySpend();
    }

    private suffixOf(view: IBigMapTopResourceSource): string {
        if (view.type !== BigMapResType.Stamina || !Number.isFinite(view.cap)) return '';
        return `/${Math.floor(view.cap)}`;
    }

    private applyHit(): void {
        const fx = resBarHitFx(this.hitElapsed);
        if (!fx) return;
        const scale = this.baseScale * fx.labelScale;
        this.label.node.setScale(scale, scale, 1);
        const value = resBarCountValue(this.hitFrom, this.hitTo, fx.countRatio);
        this.label.string = formatBigMapResourceAmount(value) + this.suffix;
    }

    private finishHit(): void {
        this.hitElapsed = -1;
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
        this.label.string = formatBigMapResourceAmount(this.hitTo) + this.suffix;
    }

    private applySpend(): void {
        const fx = resBarSpendFx(this.spendElapsed);
        if (!fx) return;
        const scale = this.baseScale * fx.labelScale;
        this.label.node.setScale(scale, scale, 1);
        this.label.node.setPosition(this.label.node.position.x, this.baseY + fx.labelHop, 0);
        const [r, g, b] = resBarSpendFlashColor([this.baseR, this.baseG, this.baseB], fx.whiteStrength);
        this.label.color = new Color(r, g, b, Math.round(this.baseA * fx.labelAlpha));
        const value = resBarCountValue(this.spendFrom, this.spendTo, fx.countRatio);
        this.label.string = formatBigMapResourceAmount(value) + this.suffix;
        this.applyFloat();
    }

    private finishSpend(): void {
        this.spendElapsed = -1;
        this.hideFloat();
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
        this.label.node.setPosition(this.label.node.position.x, this.baseY, 0);
        this.label.color = new Color(this.baseR, this.baseG, this.baseB, this.baseA);
        this.label.string = formatBigMapResourceAmount(this.spendTo) + this.suffix;
    }

    private cancelHit(): void {
        if (this.hitElapsed < 0) return;
        this.hitElapsed = -1;
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
    }

    private cancelSpend(): void {
        if (this.spendElapsed < 0) return;
        this.spendElapsed = -1;
        this.hideFloat();
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
        this.label.node.setPosition(this.label.node.position.x, this.baseY, 0);
        this.label.color = new Color(this.baseR, this.baseG, this.baseB, this.baseA);
    }

    private prepareFloat(): void {
        const node = this.floatNode;
        const floatLabel = this.floatLabel;

        if (!node || !floatLabel) return;

        const valueTransform = this.label.node.getComponent(UITransform);
        this.floatStartY = (valueTransform ? valueTransform.height / 2 : 0) + FLOAT_GAP;
        this.floatX = 0;
        if (!this.floatConfigured) {
            node.getComponent(UITransform).setAnchorPoint(0.5, 0);
            this.copyTypography(floatLabel);
            floatLabel.enableOutline = true;
            floatLabel.outlineColor = new Color(0, 0, 0, 255);
            floatLabel.outlineWidth = FLOAT_OUTLINE_WIDTH;
            this.floatConfigured = true;
        }
        floatLabel.string = formatResBarSpendFloat(this.spendAmount);
        node.setPosition(this.floatX, this.floatStartY, 0);
        node.active = true;
    }

    private applyFloat(): void {
        const node = this.floatNode;
        if (!node || !this.floatLabel) return;
        const fx = resBarSpendFloatFx(this.spendElapsed);
        if (!fx) {
            node.active = false;
            return;
        }
        node.setPosition(this.floatX, this.floatStartY + fx.rise, 0);
        this.floatLabel.color = new Color(255, 255, 255, Math.round(255 * fx.alpha));
    }

    private hideFloat(): void {
        if (this.floatNode) this.floatNode.active = false;
    }

    private copyTypography(label: Label): void {
        const source = this.label;
        label.useSystemFont = source.useSystemFont;
        label.font = source.font;
        label.fontFamily = source.fontFamily;
        label.fontSize = source.fontSize;
        label.lineHeight = source.lineHeight;
        label.isBold = source.isBold;
        label.isItalic = source.isItalic;
        label.horizontalAlign = source.horizontalAlign;
        label.verticalAlign = source.verticalAlign;
        label.enableWrapText = false;
        label.overflow = Label.Overflow.NONE;
    }
}
