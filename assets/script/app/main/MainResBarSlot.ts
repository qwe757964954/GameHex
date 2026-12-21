import { _decorator, Button, Color, Component, instantiate, Label, Node, Prefab, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { ResBarEvent } from '../common/ResTypes';
import { formatResBarAmountText, type ResBarSlot } from './MainResBarTypes';
import { loadResBarSprite } from './MainResBarArt';
import {
    formatResBarSpendFloat,
    resBarCountValue,
    resBarSpendFlashColor,
    resBarSpendFloatFx,
    resBarSpendFx,
} from './MainResBarFeedback';

const { ccclass, property } = _decorator;

@ccclass('MainResBarSlot')
export class MainResBarSlot extends Component {
    @property({ type: Sprite, tooltip: 'Icon：资源图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Value：数值（体力是 当前/上限）' })
    valueLabel: Label = null!;

    @property({ type: Node, tooltip: 'Plus：补货加号（只有可补货的格子才有，如体力格；没有就留空）' })
    plus: Node | null = null;

    @property({ type: Prefab, tooltip: 'SpendFloat：扣减飘字模板（字号/描边/锚点都在 prefab 里）' })
    spendFloatPrefab: Prefab | null = null;

    @property({ type: SpriteFrame, tooltip: 'Optional icon supplied by the host prefab; otherwise use the resource table icon' })
    iconOverride: SpriteFrame | null = null;

    @property({ tooltip: 'Keep the add affordance visible for this host appearance' })
    alwaysShowPlus = false;

    private token = 0;
    private loadedIconArt = '';

    private pendingSlot: ResBarSlot | null = null;
    private iconBaseScale = 1;
    private labelBaseScale = 1;

    private spendElapsed = -1;
    private spendFrom = 0;
    private spendTo = 0;
    private spendAmount = 0;
    private labelBaseY = 0;
    private readonly labelBaseColor = new Color(255, 255, 255, 255);
    private readonly spendColor = new Color(255, 255, 255, 255);
    private readonly floatColor = new Color(255, 255, 255, 255);
    private spendFloat: Node | null = null;
    private spendFloatLabel: Label | null = null;
    private spendFloatStartY = 0;
    private spendFloatX = 0;
    private settledValue: number | null = null;
    private settledKey = '';
    private settledCap = 0;

    onLoad(): void {
        this.iconBaseScale = this.icon.node.scale.x;
        this.labelBaseScale = this.valueLabel.node.scale.x;
        this.labelBaseY = this.valueLabel.node.position.y;
        this.labelBaseColor.set(this.valueLabel.color);
        this.node.on(Button.EventType.CLICK, this.onClickSlot, this);
    }

    get isFeedbackPlaying(): boolean {
        return this.spendElapsed >= 0;
    }

    spendDeltaOf(amount: number): number {
        if (this.settledValue === null) return 0;
        const next = Number.isFinite(amount) ? amount : 0;
        const delta = this.settledValue - next;
        return delta > 0 ? delta : 0;
    }

    playSpendFeedback(amount: number, next?: ResBarSlot | null): void {
        if (!this.node.active) return;
        if (!Number.isFinite(amount) || amount <= 0) return;
        this.spendTo = next ? next.amount : Math.max(0, this.settledValue ?? 0);
        this.spendAmount = Math.max(1, Math.round(amount));
        this.spendFrom = this.spendTo + this.spendAmount;
        this.settledValue = this.spendTo;
        if (next) {
            this.settledKey = next.key;
            this.settledCap = next.cap;
        }
        this.pendingSlot = next ?? null;
        this.spendElapsed = 0;
        this.prepareSpendFloat();
        this.applySpend();
    }

    step(dt: number): boolean {
        if (this.spendElapsed < 0) return false;
        const safe = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.spendElapsed += safe;
        if (!resBarSpendFx(this.spendElapsed)) {
            this.finishSpend();
            return false;
        }
        this.applySpend();
        return true;
    }

    cancelFeedback(): void {
        this.cancelSpend();
        this.hideSpendFloat();
        this.pendingSlot = null;
        this.settledValue = null;
        this.settledKey = '';
        this.settledCap = 0;
    }

    render(slot: ResBarSlot | null, iconFrame?: SpriteFrame | null): void {
        if (!slot) {
            this.cancelFeedback();
            this.loadedIconArt = '';
            this.node.active = false;
            return;
        }
        this.node.active = true;
        if (this.settledValue !== null && this.settledKey === slot.key) {
            const spent = this.spendDeltaOf(slot.amount);
            if (spent > 0) {
                this.playSpendFeedback(spent, slot);
            } else if (this.isFeedbackPlaying) {
                this.settledValue = slot.amount;
                this.settledCap = slot.cap;
                this.pendingSlot = slot;
            } else {
                this.applySlot(slot);
            }
        } else {
            if (this.isFeedbackPlaying) {
                this.cancelSpend();
                this.hideSpendFloat();
                this.pendingSlot = null;
            }
            this.applySlot(slot);
        }
        if (this.plus) this.plus.active = this.alwaysShowPlus || slot.showPlus;
        this.applyIcon(slot.iconArt, iconFrame);
    }

    private onClickSlot(): void {
        if (!this.settledKey) return;
        EventMgr.instance.emit(ResBarEvent.SlotClick, { key: this.settledKey }, this.node.parent ?? this);
    }

    private applyIcon(iconArt: string, iconFrame?: SpriteFrame | null): void {
        if (this.iconOverride) {
            this.icon.spriteFrame = this.iconOverride;
            return;
        }
        if (iconFrame !== undefined) {
            this.token++;
            this.loadedIconArt = '';
            this.icon.spriteFrame = iconFrame;
            return;
        }
        if (!iconArt) {
            this.token++;
            this.loadedIconArt = '';
            this.icon.spriteFrame = null;
            return;
        }
        if (iconArt === this.loadedIconArt && this.icon.spriteFrame) return;
        const current = ++this.token;
        void loadResBarSprite(iconArt).then((frame) => {
            if (!this.isValid || current !== this.token) return;
            if (frame) {
                this.loadedIconArt = iconArt;
                this.icon.spriteFrame = frame;
            }
        });
    }

    private applySlot(slot: ResBarSlot): void {
        this.settledKey = slot.key;
        this.settledCap = slot.cap;
        this.settledValue = slot.amount;
        this.valueLabel.string = slot.valueText;
    }

    private applySpend(): void {
        const fx = resBarSpendFx(this.spendElapsed);
        if (!fx) return;
        this.icon.node.setScale(this.iconBaseScale * fx.iconScale, this.iconBaseScale * fx.iconScale, 1);
        this.valueLabel.node.setScale(this.labelBaseScale * fx.labelScale, this.labelBaseScale * fx.labelScale, 1);
        this.valueLabel.node.setPosition(this.valueLabel.node.position.x, this.labelBaseY + fx.labelHop, 0);
        const [r, g, b] = resBarSpendFlashColor(
            [this.labelBaseColor.r, this.labelBaseColor.g, this.labelBaseColor.b],
            fx.whiteStrength,
        );
        const alpha = Math.round(this.labelBaseColor.a * fx.labelAlpha);
        this.spendColor.set(r, g, b, alpha);
        this.valueLabel.color = this.spendColor;
        const value = resBarCountValue(this.spendFrom, this.spendTo, fx.countRatio);
        this.valueLabel.string = formatResBarAmountText(this.settledKey, value, this.settledCap);
        this.applySpendFloat();
    }

    private ensureSpendFloat(): Label | null {
        if (this.spendFloatLabel) return this.spendFloatLabel;
        const host = this.valueLabel.node;
        if (!host.isValid || !this.spendFloatPrefab) return null;
        const node = instantiate(this.spendFloatPrefab);
        const gap = node.position.y;
        this.spendFloatStartY = this.node.getComponent(UITransform).height / 2 + gap;
        this.spendFloatX = host.position.x;

        node.name = 'SpendFloat';
        node.layer = host.layer;
        node.setParent(this.node);
        node.setPosition(this.spendFloatX, this.spendFloatStartY, 0);
        const label = node.getComponent(Label);
        if (!label) {
            node.destroy();
            return null;
        }
        node.active = false;
        this.spendFloat = node;
        this.spendFloatLabel = label;
        return label;
    }

    private prepareSpendFloat(): void {
        const label = this.ensureSpendFloat();
        if (!label || !this.spendFloat) return;
        label.string = formatResBarSpendFloat(this.spendAmount);
        this.spendFloat.setPosition(this.spendFloatX, this.spendFloatStartY, 0);
        this.spendFloat.active = true;
    }

    private applySpendFloat(): void {
        const node = this.spendFloat;
        if (!node) return;
        const fx = resBarSpendFloatFx(this.spendElapsed);
        if (!fx) {
            node.active = false;
            return;
        }
        node.setPosition(this.spendFloatX, this.spendFloatStartY + fx.rise, 0);
        if (this.spendFloatLabel) {
            this.floatColor.set(255, 255, 255, Math.round(255 * fx.alpha));
            this.spendFloatLabel.color = this.floatColor;
        }
    }

    private hideSpendFloat(): void {
        if (this.spendFloat) this.spendFloat.active = false;
    }

    private finishSpend(): void {
        this.spendElapsed = -1;
        this.hideSpendFloat();
        this.restoreSpendVisual();
        const pending = this.pendingSlot;
        this.pendingSlot = null;
        if (pending) {
            this.applySlot(pending);
            return;
        }
        this.settledValue = this.spendTo;
        this.valueLabel.string = formatResBarAmountText(this.settledKey, this.spendTo, this.settledCap);
    }

    private cancelSpend(): void {
        if (this.spendElapsed < 0) return;
        this.spendElapsed = -1;
        this.hideSpendFloat();
        this.restoreSpendVisual();
    }

    private restoreSpendVisual(): void {
        this.icon.node.setScale(this.iconBaseScale, this.iconBaseScale, 1);
        this.valueLabel.node.setScale(this.labelBaseScale, this.labelBaseScale, 1);
        this.valueLabel.node.setPosition(this.valueLabel.node.position.x, this.labelBaseY, 0);
        this.spendColor.set(
            this.labelBaseColor.r, this.labelBaseColor.g, this.labelBaseColor.b, this.labelBaseColor.a,
        );
        this.valueLabel.color = this.spendColor;
    }
}
