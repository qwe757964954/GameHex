/**
 * 「阵容战力变化」缎带横幅 —— 屏幕正中弹出 `zhanli_bg` 底图，中间「<最终值>」，
 * 右侧变化值「+402 / -402」（涨绿跌红），3 秒后自己收起；同时沿缎带外框走一圈
 * 橙色呼吸脉冲光（线宽 5px，色系与底图同族）。
 *
 * 用户 2026-12-10 第 181 批：
 * > 「当游戏内养成（宝石，装备，天赋），卡牌升级，上下阵容 影响到阵容内攻击力数值变化时，
 * >   在屏幕中间弹出提示框提示玩家，类似通用提示条的效果，展示 3s，
 * >   同步播放类似战斗中的边缘呼吸脉冲光线（色系和底框相近，边缘粗细约 5px），
 * >   数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 三条约定与 `Toast` 一致（都是「瞬时提示」而不是界面）：
 * 1. **不吃点击**：`closeOnBlank = false` + 根节点 `UITransform` 只有 1×1 —— 引擎只对
 *    `UITransform` 矩形命中的节点派发触摸，所以横幅结构性抢不到按钮。
 * 2. **走 TOP 层**：盖在各个养成页 / 弹窗之上（升级成功弹窗开着时也要看得见）。
 * 3. **同类单实例 + 覆盖式排队**：连点升级时后一次直接改写当前这条（数字从**屏幕上正在显示的
 *    那个值**滚到新值，视觉上是一条连续上涨），不排一长串已经过时的中间态。
 *
 * 文案只写数字（用户 2026-12-10 二次确认：「不需要写出战力文案，只需要数字」）：左侧是滚动到
 * 最终值的**战力数字**，右侧是变化值；两块合起来**相对横幅居中**（中心可在 prefab 里手调）。
 *
 * 数字滚动 / 呼吸曲线都在 `LineupPowerToastFx`（零 `cc`、可单测），本文件只把 fx 写进节点。
 */

import { _decorator, Color, Graphics, Label, Node, UITransform, UIOpacity } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { formatPowerText } from '../../core/math/CompactNumber';
import {
    LINEUP_POWER_EDGE_CORNER_RATIO,
    LINEUP_POWER_EDGE_RGB,
    LINEUP_POWER_EDGE_WIDTH,
    LINEUP_POWER_TOAST_SECONDS,
    lineupPowerBreathAlpha,
    lineupPowerDeltaRgb,
    lineupPowerDeltaText,
    lineupPowerRollFx,
    lineupPowerTextCenter,
} from './LineupPowerToastFx';

const { ccclass, property } = _decorator;

/** 战力数字与变化值之间的间距（设计像素）。 */
const TEXT_GAP = 14;

@ccclass('LineupPowerToast')
export class LineupPowerToast extends PopupBase {
    static prefabPath = 'ui/common/LineupPowerToast';

    /**
     * 与 `Toast` 同款：横幅活 3s，开合过渡会和存活时间抢拍，连着弹两条时还会看到
     * 前一条在淡出、后一条在淡入。统一过渡对它关掉，保持「说出就出、到点直接收」。
     */
    motionEnabled = false;

    /** 待播的一条（覆盖式：只留最新，不积压中间态）。 */
    private static pending: { readonly from: number; readonly to: number } | null = null;
    /** 正在播的实例；非空时新值直接改写它。 */
    private static owner: LineupPowerToast | null = null;

    /**
     * 播一条战力变化：`from` = 变化前、`to` = 变化后（都已取整）。
     *
     * 非有限值 / 两边相等一律静默忽略 —— 拉开横幅却写着「+0」比不弹更糟。
     */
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

    /** 丢弃还没播的那条（不影响正在播的）。 */
    static clear(): void {
        LineupPowerToast.pending = null;
    }

    @property({ type: Node, group: '战力横幅', tooltip: 'Ribbon：缎带容器（底图 + 两段文字 + 边缘光的共同父节点）' })
    ribbon: Node = null!;

    @property({ type: Label, group: '战力横幅', tooltip: 'Ribbon/PowerLabel：战力数字（滚动到最终值），白色；只写数字，不带「战力」二字' })
    powerLabel: Label = null!;

    @property({ type: Label, group: '战力横幅', tooltip: 'Ribbon/DeltaLabel：右侧变化值「+402 / -402」，上涨绿、下跌红' })
    deltaLabel: Label = null!;

    @property({ type: Graphics, group: '战力横幅', tooltip: 'Ribbon/Edge 上的 Graphics：沿缎带外框描一圈 5px 呼吸光' })
    edgeGraphics: Graphics = null!;

    @property({ type: UIOpacity, group: '战力横幅', tooltip: 'Ribbon/Edge 上的 UIOpacity：呼吸只改这一个值' })
    edgeOpacity: UIOpacity = null!;

    @property({ group: '战力横幅', tooltip: '横幅停留时长（秒）。用户口径 3s' })
    duration = LINEUP_POWER_TOAST_SECONDS;

    /**
     * 整行文字块的中心 x（相对横幅中心，0 = 正好居中）。
     *
     * 默认 0（用户口径「文字要相对居中」）。想在编辑器里把文字整体往左 / 往右挪一点，直接改这个值 ——
     * **不要拖 `PowerLabel` / `DeltaLabel` 的 x**：那两个位置每帧按实测字宽重排（数字位数会变），
     * 手拖的值会被覆盖。左侧星形拳套另有安全线，文字太长时会自动右移躲开。
     */
    @property({ group: '战力横幅', tooltip: '文字块中心 x（相对横幅中心；0 = 居中。负数左移、正数右移）' })
    textCenterX = 0;

    /** 本条已播时长（秒）。 */
    private elapsed = 0;
    /** 起播值 / 落定值（已取整）。 */
    private from = 0;
    private to = 0;
    /** 上一次写进 UIOpacity 的值（同值不写，省一次标脏）。 */
    private edgeAlphaApplied = -1;
    /** 屏幕上正在显示的战力（取整后的数值，**不从文本反解** —— 文本可能带 K 后缀）。 */
    private shownValue: number | null = null;
    /** 数字是否已滚完并落定过（落定后不必每帧重排文字）。 */
    private rolledDone = false;
    /** 本次关闭是否「播完自己收」，用来决定要不要清 pending。 */
    private selfClosing = false;

    /** 当前画面上的战力文本（调试 / 测试用）。 */
    get powerText(): string {
        return this.powerLabel.string;
    }

    /** 当前画面上的变化值文本（调试 / 测试用）。 */
    get deltaText(): string {
        return this.deltaLabel.string;
    }

    /** 首次实例化：不吃点击 + 画一次边框（路径不变，之后只改透明度）。 */
    protected onInit(): void {
        this.closeOnBlank = false;
        this.deltaLabel.node.active = false;
        this.drawEdge();
    }

    /** 每次打开：接管所有权，播最新那条。 */
    protected onOpen(): void {
        LineupPowerToast.owner = this;
        this.playNext();
    }

    /** 关闭收尾：释放所有权；被外部强制关闭时丢弃 pending。 */
    protected onClose(_reason: PopupCloseReason): void {
        if (LineupPowerToast.owner === this) LineupPowerToast.owner = null;
        if (!this.selfClosing) LineupPowerToast.pending = null;
        this.selfClosing = false;
    }

    /** 推进三件事：数字滚动、边缘呼吸、3s 倒计时。 */
    update(deltaTime: number): void {
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed += step;
        this.applyRoll();
        this.applyBreath();
        if (this.elapsed < Math.max(0.1, this.duration)) return;
        this.stop();
    }

    /** 正在播的时候来了新值：用屏幕上**当前显示的数字**当新起点，接着滚到新值。 */
    private restart(): void {
        const next = LineupPowerToast.pending;
        if (!next) return;
        const current = this.currentShownPower();
        LineupPowerToast.pending = null;
        this.begin(current === null ? next.from : current, next.to);
    }

    /** 取下一条；没有就收尾。 */
    private playNext(): void {
        const next = LineupPowerToast.pending;
        LineupPowerToast.pending = null;
        if (!next) {
            this.stop();
            return;
        }
        this.begin(next.from, next.to);
    }

    /** 起播：写初始文本与字色，重置两条时间轴。 */
    private begin(from: number, to: number): void {
        this.from = from;
        this.to = to;
        this.elapsed = 0;
        this.edgeAlphaApplied = -1;
        this.rolledDone = false;

        const delta = to - from;
        const text = lineupPowerDeltaText(delta);
        this.deltaLabel.string = text;
        this.deltaLabel.node.active = text !== '';
        const rgb = lineupPowerDeltaRgb(delta);
        this.deltaLabel.color = new Color(rgb[0], rgb[1], rgb[2], 255);

        this.renderPower(from);
        this.applyRoll();
        this.applyBreath();
    }

    /** 播完 / 被打断后的收尾。 */
    private stop(): void {
        this.selfClosing = true;
        this.close();
    }

    /** 一帧的滚动：写缩放 + 数字；滚完落定最终值（只落定一次，之后每帧不再重排文字）。 */
    private applyRoll(): void {
        const fx = lineupPowerRollFx(this.elapsed);
        if (!fx) {
            if (this.rolledDone) return;
            this.rolledDone = true;
            this.powerLabel.node.setScale(1, 1, 1);
            this.renderPower(this.to);
            return;
        }
        this.rolledDone = false;
        this.powerLabel.node.setScale(fx.scale, fx.scale, 1);
        this.renderPower(this.from + (this.to - this.from) * fx.ratio);
    }

    /** 一帧的呼吸光：只写 `UIOpacity.opacity`，路径在 `onInit` 已画好。 */
    private applyBreath(): void {
        const alpha = Math.round(255 * lineupPowerBreathAlpha(this.elapsed));
        if (alpha === this.edgeAlphaApplied) return;
        this.edgeAlphaApplied = alpha;
        if (this.edgeOpacity && this.edgeOpacity.isValid) this.edgeOpacity.opacity = alpha;
    }

    /** 写战力数字（不带「战力」二字）并把两段文字重新摆到横幅中间。 */
    private renderPower(value: number): void {
        this.shownValue = Math.round(value);
        this.powerLabel.string = formatPowerText(this.shownValue);
        this.layoutRow();
    }

    /**
     * 两段文字按实测宽度重新居中。
     *
     * `Label.overflow = NONE` 会把文本实测宽度回写 `UITransform`，所以先 `updateRenderData(true)`
     * 再读宽度才是这一帧的（不强制刷新会拿到上一帧的宽度，滚动时数字位数一变就错位）。
     *
     * 中心默认就是横幅正中（`textCenterX = 0`），只有整块字压到左侧星形拳套时才整体右移，见
     * `lineupPowerTextCenter`。
     */
    private layoutRow(): void {
        const powerTransform = this.powerLabel.node.getComponent(UITransform);
        const deltaTransform = this.deltaLabel.node.getComponent(UITransform);
        if (!powerTransform || !deltaTransform) return;
        this.powerLabel.updateRenderData(true);
        if (this.deltaLabel.node.active) this.deltaLabel.updateRenderData(true);

        const powerWidth = powerTransform.width;
        const deltaWidth = this.deltaLabel.node.active ? deltaTransform.width : 0;
        const total = powerWidth + (deltaWidth > 0 ? TEXT_GAP + deltaWidth : 0);
        const center = lineupPowerTextCenter(total, this.ribbonWidth(), this.textCenterX);
        this.powerLabel.node.setPosition(center - total / 2 + powerWidth / 2, 0, 0);
        if (deltaWidth > 0) {
            this.deltaLabel.node.setPosition(center + total / 2 - deltaWidth / 2, 0, 0);
        }
    }

    /** 缎带宽度（设计像素）；没绑 / 未就绪时退 540（与 prefab 一致）。 */
    private ribbonWidth(): number {
        const transform = this.ribbon ? this.ribbon.getComponent(UITransform) : null;
        return transform && transform.width > 0 ? transform.width : 540;
    }

    /** 屏幕上正在显示的战力（`null` = 还没写过数字）。 */
    private currentShownPower(): number | null {
        return this.shownValue;
    }

    /**
     * 沿缎带外框描一圈呼吸光（画一次，之后只改透明度）。
     *
     * 线宽 5px：描边以路径为中线，内外各溢出 2.5px —— 正好压在底图的深橙描边上，
     * 看起来是「描边在发光」而不是「外面套了一圈框」。
     */
    private drawEdge(): void {
        const graphics = this.edgeGraphics;
        if (!graphics || !graphics.isValid) return;
        const transform = this.ribbon ? this.ribbon.getComponent(UITransform) : null;
        const width = this.ribbonWidth();
        const height = transform && transform.height > 0 ? transform.height : 138;
        const corner = Math.max(0, Math.min(height * LINEUP_POWER_EDGE_CORNER_RATIO, Math.min(width, height) / 2));
        const rgb = LINEUP_POWER_EDGE_RGB;

        graphics.clear();
        graphics.lineWidth = LINEUP_POWER_EDGE_WIDTH;
        graphics.strokeColor = new Color(rgb[0], rgb[1], rgb[2], 255);
        graphics.roundRect(-width / 2, -height / 2, width, height, corner);
        graphics.stroke();
        if (this.edgeOpacity && this.edgeOpacity.isValid) {
            this.edgeOpacity.opacity = Math.round(255 * lineupPowerBreathAlpha(0));
            this.edgeAlphaApplied = this.edgeOpacity.opacity;
        }
    }
}
