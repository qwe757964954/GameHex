import { _decorator, Color, Label, Node, Sprite, UITransform, UIOpacity } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { formatPowerText } from '../../core/math/CompactNumber';
import {
    LINEUP_POWER_ART_CENTER_Y,
    LINEUP_POWER_BURST_FROM,
    LINEUP_POWER_DELTA_ANCHOR_X,
    LINEUP_POWER_DELTA_ANCHOR_Y,
    LINEUP_POWER_POWER_FADE_SECONDS,
    LINEUP_POWER_STREAK_GAP,
    LINEUP_POWER_TOAST_SECONDS,
    lineupPowerCountFx,
    lineupPowerDeltaPopFx,
    lineupPowerDeltaRgb,
    lineupPowerDeltaText,
    lineupPowerEmberFx,
    lineupPowerGlowFx,
    lineupPowerLandBurstFx,
    lineupPowerPopBurstFx,
    lineupPowerPopFx,
    lineupPowerStreakFx,
    lineupPowerTextCenter,
} from './LineupPowerToastFx';

const { ccclass, property } = _decorator;

interface IEmberHandle {
    readonly index: number;
    readonly node: Node;
    readonly opacity: UIOpacity;
}

@ccclass('LineupPowerToast')
export class LineupPowerToast extends PopupBase {
    static prefabPath = 'ui/common/LineupPowerToast';

    motionEnabled = false;

    private static pending: { readonly from: number; readonly to: number } | null = null;
    private static owner: LineupPowerToast | null = null;

    static show(from: number, to: number): void {
        if (!Number.isFinite(from) || !Number.isFinite(to)) return;
        const start = Math.round(from);
        const end = Math.round(to);
        if (start === end) return;
        LineupPowerToast.pending = { from: start, to: end };

        const current = LineupPowerToast.owner;
        if (current && current.isValid) {
            current.restart();
            return;
        }
        void LineupPowerToast.open().catch((error) => {
            console.error('[LineupPowerToast] 打开失败', error);
            LineupPowerToast.pending = null;
        });
    }

    static clear(): void {
        LineupPowerToast.pending = null;
    }

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon：缎带容器（底图 + 光效 + 两段文字的共同父节点），弹出时整条从小到大缩放' })
    ribbon: Node = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'Ribbon 上的 UIOpacity：弹出时整条淡入' })
    ribbonOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '战力横幅', tooltip: 'Ribbon/Bg 的 Sprite：爆闪瞬间把底图往暖黄白拉（烧热），再回到白色' })
    bgSprite: Sprite = null!;

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon/Burst：缎带后方的放射光（hdyx_guang 拉扁），入场与落定各炸一次' })
    burstNode: Node = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'Burst 上的 UIOpacity：爆闪强弱' })
    burstOpacity: UIOpacity = null!;

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon/Glow：数字背后的星芒（glow），每跳一步闪一下' })
    glowNode: Node = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'Glow 上的 UIOpacity：星芒淡出' })
    glowOpacity: UIOpacity = null!;

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon/Streak：数字右侧甩出的横向亮光带（锚点在左缘，scaleX 向右甩）' })
    streakNode: Node = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'Streak 上的 UIOpacity：光带淡出' })
    streakOpacity: UIOpacity = null!;

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon/Embers：火星容器，子节点 Ember0..7 各带 Sprite + UIOpacity' })
    emberRoot: Node = null!;

    @property({ type: Label, group: '战力横幅', tooltip: 'Ribbon/PowerLabel：当前战力数字，快速跳数到最终值；只写数字，不带「战力」二字' })
    powerLabel: Label = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'PowerLabel 上的 UIOpacity：弹出稍晚一点淡入' })
    powerOpacity: UIOpacity = null!;

    @property({ type: Label, group: '战力横幅', tooltip: 'Ribbon/DeltaLabel：右上角变化值「+402 / -402」，上涨绿、下跌红；弹出后常驻到收起' })
    deltaLabel: Label = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'DeltaLabel 上的 UIOpacity：右上角「+N」弹出淡入用' })
    deltaOpacity: UIOpacity = null!;

    @property({ group: '战力横幅', tooltip: '横幅停留时长（秒）。用户口径 3s' })
    duration = LINEUP_POWER_TOAST_SECONDS;

    @property({ group: '战力横幅', tooltip: '数字起点 x 额外偏移（相对红框起点；0 = 左缘对齐红框，负数左移、正数右移）' })
    textCenterX = 0;

    @property({ group: '战力横幅', tooltip: '当前数字中心 y（相对横幅中心；默认对齐底图橙区中线，负数下移）' })
    textCenterY = LINEUP_POWER_ART_CENTER_Y;

    @property({ group: '战力横幅', tooltip: '右上角「+N」中心 x（相对横幅中心；默认 150 = 压在缎带右上角）' })
    deltaAnchorX = LINEUP_POWER_DELTA_ANCHOR_X;

    @property({ group: '战力横幅', tooltip: '右上角「+N」中心 y（相对横幅中心；默认 56 = 骑在橙区上沿）' })
    deltaAnchorY = LINEUP_POWER_DELTA_ANCHOR_Y;

    private elapsed = 0;
    private from = 0;
    private to = 0;
    private popDone = false;
    private introBurst = true;
    private playing = false;
    private rowLocked = false;
    private shownValue: number | null = null;
    private selfClosing = false;
    private embers: IEmberHandle[] = [];
    private readonly tintColor = new Color(255, 255, 255, 255);

    get powerText(): string {
        return this.powerLabel.string;
    }

    get deltaText(): string {
        return this.deltaLabel.string;
    }

    protected onInit(): void {
        this.closeOnBlank = false;
        this.embers = this.collectEmbers();
        this.elapsed = 0;
        this.popDone = false;
        this.playing = false;
        this.introBurst = true;
        this.resetFx();
        this.applyPop();
    }

    protected onOpen(): void {
        LineupPowerToast.owner = this;
        this.popDone = false;
        this.playNext();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.playing = false;
        if (LineupPowerToast.owner === this) LineupPowerToast.owner = null;
        if (!this.selfClosing) LineupPowerToast.pending = null;
        this.selfClosing = false;
    }

    update(deltaTime: number): void {
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed += step;
        this.applyPop();
        if (this.playing) this.applyFx();
        if (this.elapsed < Math.max(0.1, this.duration)) return;
        this.stop();
    }

    private restart(): void {
        const next = LineupPowerToast.pending;
        if (!next) return;
        const current = this.currentShownPower();
        const start = current === null || current === next.to ? next.from : current;
        LineupPowerToast.pending = null;
        this.begin(start, next.to);
    }

    private playNext(): void {
        const next = LineupPowerToast.pending;
        LineupPowerToast.pending = null;
        if (!next) {
            this.stop();
            return;
        }
        this.begin(next.from, next.to);
    }

    private begin(from: number, to: number): void {
        this.from = from;
        this.to = to;
        this.elapsed = 0;
        this.playing = true;
        this.rowLocked = false;
        this.introBurst = !this.popDone;

        const delta = to - from;
        const text = lineupPowerDeltaText(delta);
        this.deltaLabel.string = text;
        this.deltaLabel.node.active = text !== '';
        this.deltaLabel.node.setScale(1, 1, 1);
        this.setNodeAlpha(this.deltaOpacity, 1);
        const rgb = lineupPowerDeltaRgb(delta);
        this.deltaLabel.color = new Color(rgb[0], rgb[1], rgb[2], 255);

        this.powerLabel.node.setScale(1, 1, 1);
        this.setNodeAlpha(this.powerOpacity, 1);
        this.shownValue = null;
        this.applyPop();
        this.applyFx();
    }

    private stop(): void {
        this.playing = false;
        this.selfClosing = true;
        this.close();
    }

    private applyPop(): void {
        if (this.popDone) return;
        const fx = lineupPowerPopFx(this.elapsed);
        if (!fx) {
            this.popDone = true;
            this.setRibbonScale(1);
            this.setRibbonAlpha(255);
            return;
        }
        this.setRibbonScale(fx.scale);
        this.setRibbonAlpha(Math.round(255 * fx.alpha));
    }

    private applyFx(): void {
        const count = lineupPowerCountFx(this.elapsed, this.from, this.to);
        if (this.shownValue !== count.value) this.renderPower(count.value);
        this.powerLabel.node.setScale(count.scale, count.scale, 1);
        this.setNodeAlpha(this.powerOpacity, Math.min(1, Math.max(0, this.elapsed / LINEUP_POWER_POWER_FADE_SECONDS)));

        if (this.deltaLabel.node.active) {
            const delta = lineupPowerDeltaPopFx(this.elapsed);
            this.deltaLabel.node.setScale(delta.scale, delta.scale, 1);
            this.setNodeAlpha(this.deltaOpacity, delta.alpha);
        }

        this.applyFlares();
        this.applyEmbers();
    }

    private applyFlares(): void {
        const intro = this.introBurst ? lineupPowerPopBurstFx(this.elapsed) : null;
        const land = lineupPowerLandBurstFx(this.elapsed);
        let burst = intro;
        if (land && (!burst || land.alpha > burst.alpha)) burst = land;
        if (burst) {
            this.burstNode.setScale(burst.scale, burst.scale, 1);
            this.setNodeAlpha(this.burstOpacity, burst.alpha);
            this.writeBgHeat(burst.heat);
        } else {
            this.burstNode.setScale(LINEUP_POWER_BURST_FROM, LINEUP_POWER_BURST_FROM, 1);
            this.setNodeAlpha(this.burstOpacity, 0);
            this.writeBgHeat(0);
        }

        const glow = lineupPowerGlowFx(this.elapsed);
        this.glowNode.setScale(glow.scale, glow.scale, 1);
        this.setNodeAlpha(this.glowOpacity, glow.alpha);

        const streak = lineupPowerStreakFx(this.elapsed);
        this.streakNode.setScale(streak.scaleX, 1, 1);
        this.setNodeAlpha(this.streakOpacity, streak.alpha);
    }

    private applyEmbers(): void {
        for (const ember of this.embers) {
            const fx = lineupPowerEmberFx(this.elapsed, ember.index);
            ember.node.setPosition(fx.x, fx.y, 0);
            ember.node.setScale(fx.scale, fx.scale, 1);
            this.setNodeAlpha(ember.opacity, fx.alpha);
        }
    }

    private writeBgHeat(heat: number): void {
        const h = Math.min(1, Math.max(0, Number.isFinite(heat) ? heat : 0));
        this.tintColor.r = 255;
        this.tintColor.g = Math.round(255 - 8 * h);
        this.tintColor.b = Math.round(255 - 96 * h);
        this.tintColor.a = 255;
        this.bgSprite.color = this.tintColor;
    }

    private resetFx(): void {
        this.deltaLabel.node.active = false;
        this.setNodeAlpha(this.powerOpacity, 1);
        this.setNodeAlpha(this.deltaOpacity, 1);
        this.setNodeAlpha(this.burstOpacity, 0);
        this.setNodeAlpha(this.glowOpacity, 0);
        this.setNodeAlpha(this.streakOpacity, 0);
        this.writeBgHeat(0);
        for (const ember of this.embers) this.setNodeAlpha(ember.opacity, 0);
    }

    private collectEmbers(): IEmberHandle[] {
        const list: IEmberHandle[] = [];
        if (!this.emberRoot) return list;
        const children = this.emberRoot.children;
        for (let i = 0; i < children.length; i++) {
            const node = children[i];
            const opacity = node.getComponent(UIOpacity);
            if (!opacity) continue;
            list.push({ index: i, node, opacity });
        }
        return list;
    }

    private setRibbonScale(value: number): void {
        if (!this.ribbon || !this.ribbon.isValid) return;
        this.ribbon.setScale(value, value, 1);
    }

    private setRibbonAlpha(value: number): void {
        if (!this.ribbonOpacity || !this.ribbonOpacity.isValid) return;
        this.ribbonOpacity.opacity = value;
    }

    private setNodeAlpha(opacity: UIOpacity, alpha: number): void {
        if (!opacity || !opacity.isValid) return;
        const clamped = Math.min(1, Math.max(0, alpha));
        opacity.opacity = Math.round(255 * clamped);
    }

    private renderPower(value: number): void {
        this.shownValue = Math.round(value);
        this.powerLabel.string = formatPowerText(this.shownValue);
        if (!this.rowLocked) this.layoutRow();
    }

    private layoutRow(): void {
        const powerTransform = this.powerLabel.node.getComponent(UITransform);
        if (!powerTransform) return;
        this.powerLabel.updateRenderData(true);
        const powerWidth = powerTransform.width;
        const center = lineupPowerTextCenter(powerWidth, this.ribbonWidth(), this.textCenterX);
        const y = this.textCenterY;
        this.powerLabel.node.setPosition(center, y, 0);
        this.deltaLabel.node.setPosition(this.deltaAnchorX, this.deltaAnchorY, 0);
        this.glowNode.setPosition(center, y, 0);
        this.streakNode.setPosition(center + powerWidth / 2 + LINEUP_POWER_STREAK_GAP, y, 0);
        this.rowLocked = true;
    }

    private ribbonWidth(): number {
        const transform = this.ribbon ? this.ribbon.getComponent(UITransform) : null;
        return transform && transform.width > 0 ? transform.width : 540;
    }

    private currentShownPower(): number | null {
        return this.shownValue;
    }
}
