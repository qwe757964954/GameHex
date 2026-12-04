import { Color, Label } from 'cc';
import { formatPowerText } from './CardLineupPower';
import {
    formatLineupPowerDelta,
    lineupPowerDeltaFx,
    lineupPowerTickFx,
} from './CardLineupPowerFx';

/** 战力上涨的提示色（草绿）：压得住金色数字，又不至于像报错。 */
const GAIN_COLOR: readonly [number, number, number] = Object.freeze([126, 226, 90] as const);

/** 战力下跌的提示色（珊瑚红）：与上涨同一明度，只差色相。 */
const LOSS_COLOR: readonly [number, number, number] = Object.freeze([255, 106, 90] as const);

/**
 * 阵容页顶部队力的变化反馈：数字从旧值滚到新值（带弹跳）+ 右侧浮出「+N」再收起。
 *
 * 用户 2026-12-04：
 * > 「更换阵容（点击保存后），全队攻击力变化的提示没做……做 当前攻击力 + 变化攻击力 合并、
 * >   数字跳动，展示加成后的攻击力，和关闭提示」
 *
 * 口径三条：
 * 1. **只有真的变了才演** —— 首帧 / 读表刷新 / 同值重刷一律直接落值，否则每次进页都在跳；
 * 2. **数字与提示同一条时间轴起播**（都从 `elapsed = 0` 算），不是「先跳完再浮字」；
 * 3. **提示自己会收**（`LINEUP_POWER_DELTA_SECONDS`）—— 结束时把节点 `active = false` 并归位，
 *    不留半透明残影给下一次复用。
 *
 * 不进 `update` 的常驻判断：`isPlaying` 为假时页面那一帧什么都不做，没有每帧开销。
 */
export class LineupPowerFeedback {
    private readonly label: Label;
    private readonly deltaLabel: Label;
    private readonly baseScale: number;
    private readonly baseDeltaY: number;
    private readonly gainColor: Color;
    private readonly lossColor: Color;

    /** 上一次落定的原始战力（`null` = 还没落定，下一帧只建基线不演）。 */
    private settled: number | null = null;

    private tickElapsed = -1;
    private tickFrom = 0;
    private tickTo = 0;

    private deltaElapsed = -1;
    private deltaAmount = 0;

    constructor(label: Label, deltaLabel: Label) {
        this.label = label;
        this.deltaLabel = deltaLabel;
        this.baseScale = label.node.scale.x;
        this.baseDeltaY = deltaLabel.node.position.y;
        this.gainColor = new Color(GAIN_COLOR[0], GAIN_COLOR[1], GAIN_COLOR[2], 255);
        this.lossColor = new Color(LOSS_COLOR[0], LOSS_COLOR[1], LOSS_COLOR[2], 255);
        deltaLabel.node.active = false;
    }

    get isPlaying(): boolean {
        return this.tickElapsed >= 0 || this.deltaElapsed >= 0;
    }

    /**
     * 直接落值（首屏缓存 / 无数据）：`null` 写 `--`，同时清基线。
     *
     * `0` 是合法战力（空阵容），写 `0` 不是 `--` —— 只有「不知道」才占位。
     */
    set(value: number | null): void {
        this.cancel();
        this.settled = value;
        this.label.string = value === null ? '--' : formatPowerText(value);
    }

    /**
     * 数据刷新时同步战力：与上次落定值不同才起播，否则保持现状。
     *
     * `undefined` / 非法值 = 这次没有可用战力（沿用 `--` 口径），清基线 ——
     * 之后再拿到真值属于「首次落定」，不该演。
     */
    sync(value: number | undefined): void {
        if (value === undefined || !Number.isFinite(value) || value < 0) {
            this.set(null);
            return;
        }
        const next = Math.round(value);
        if (this.settled === null) {
            this.set(next);
            return;
        }
        if (next === this.settled) return;
        const previous = this.settled;
        this.settled = next;
        this.begin(previous, next);
    }

    /** 逐帧推进两条时间轴；true = 还在播。 */
    step(dt: number): boolean {
        const safe = Number.isFinite(dt) && dt > 0 ? dt : 0;
        let busy = false;
        if (this.tickElapsed >= 0) {
            this.tickElapsed += safe;
            if (!this.applyTick()) this.finishTick();
            else busy = true;
        }
        if (this.deltaElapsed >= 0) {
            this.deltaElapsed += safe;
            if (!this.applyDelta()) this.finishDelta();
            else busy = true;
        }
        return busy;
    }

    /** 立刻中止（切页 / 重进）：把数字与提示都归位，不演完。 */
    cancel(): void {
        this.tickElapsed = -1;
        this.deltaElapsed = -1;
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
        this.hideDelta();
    }

    private begin(from: number, to: number): void {
        //  上一次没演完就来了新值（快速连点保存）：从头起播，不叠两条时间轴。
        this.tickElapsed = 0;
        this.tickFrom = from;
        this.tickTo = to;
        this.deltaElapsed = 0;
        this.deltaAmount = to - from;
        const deltaLabel = this.deltaLabel;
        const text = formatLineupPowerDelta(this.deltaAmount);
        deltaLabel.string = text;
        deltaLabel.color = this.deltaAmount > 0 ? this.gainColor : this.lossColor;
        deltaLabel.node.active = text !== '';
        deltaLabel.node.setPosition(deltaLabel.node.position.x, this.baseDeltaY, 0);
        this.applyTick();
        this.applyDelta();
    }

    /** 写一帧跳动；时间轴已走完返回 false（调用方据此收尾）。 */
    private applyTick(): boolean {
        const fx = lineupPowerTickFx(this.tickElapsed);
        if (!fx) return false;
        const scale = this.baseScale * fx.labelScale;
        this.label.node.setScale(scale, scale, 1);
        const value = this.tickFrom + (this.tickTo - this.tickFrom) * fx.countRatio;
        this.label.string = formatPowerText(Math.round(value));
        return true;
    }

    private finishTick(): void {
        this.tickElapsed = -1;
        this.label.node.setScale(this.baseScale, this.baseScale, 1);
        this.label.string = formatPowerText(this.tickTo);
    }

    /** 写一帧提示；时间轴已走完返回 false。 */
    private applyDelta(): boolean {
        const deltaLabel = this.deltaLabel;
        if (!deltaLabel.node.active) return false;
        const fx = lineupPowerDeltaFx(this.deltaElapsed);
        if (!fx) return false;
        deltaLabel.node.setPosition(deltaLabel.node.position.x, this.baseDeltaY + fx.rise, 0);
        const color = deltaLabel.color;
        deltaLabel.color = new Color(color.r, color.g, color.b, Math.round(255 * fx.alpha));
        return true;
    }

    private finishDelta(): void {
        this.deltaElapsed = -1;
        this.hideDelta();
    }

    /** 收起提示：停表 + 藏节点 + 位置与透明度归位（下次复用不带着上一轮的半透明）。 */
    private hideDelta(): void {
        const deltaLabel = this.deltaLabel;
        deltaLabel.node.active = false;
        deltaLabel.node.setPosition(deltaLabel.node.position.x, this.baseDeltaY, 0);
        deltaLabel.color = this.deltaAmount >= 0 ? this.gainColor : this.lossColor;
    }
}
