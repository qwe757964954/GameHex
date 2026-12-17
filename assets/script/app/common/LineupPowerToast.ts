/**
 * 「阵容战力变化」缎带横幅 —— 屏幕正中弹出 `zhanli_bg` 底图，中间是战力数字，
 * 右上角是变化值「+402 / -402」（涨绿跌红），3 秒后自己收起。
 *
 * 用户 2026-12-10 第 181 批：
 * > 「当游戏内养成（宝石，装备，天赋），卡牌升级，上下阵容 影响到阵容内攻击力数值变化时，
 * >   在屏幕中间弹出提示框提示玩家，类似通用提示条的效果，展示 3s，
 * >   同步播放类似战斗中的边缘呼吸脉冲光线（色系和底框相近，边缘粗细约 5px），
 * >   数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 用户 2026-12-14 第 201 批：
 * > 「数字没有上下居中，需要相对这个红框部分做上下左右居中」
 * > 「外框还有个椭圆矩形的橙色线，删除掉这个橙色线」
 * > 「UI 提示弹出有个展开的生成动效」「数字 UI 放大 1.5 倍」
 *
 * 用户 2026-12-16 第 259 批（附参考录屏《何为仙·战力增加特效》）：
 * > 「根据视频战力增加的效果，优化游戏中 攻击力增加变化的提示动画」
 *
 * 优化后的播放顺序（曲线都在 `LineupPowerToastFx`，本文件只把 fx 写进节点）：
 * 1. **弹入 + 爆闪**：整条 `Ribbon` 从 0.42 倍弹到满大（0.2s，`easeOutBack` 过冲约 1.13）；
 *    后方 `Burst` 放射光同步炸开，底图 `Bg` 瞬间偏暖黄白再回正；
 * 2. **快速跳数 + 甩光带**：0.10s 起分 5 步从旧值跳到最终值（每步 0.085s），
 *    每步数字顶一下、身后 `Glow` 星芒一闪、右侧 `Streak` 横向光带甩出；
 * 3. **落定**：跳完再顶更大一下并补一次落定爆闪；
 * 4. **右上角「+N」**：延迟 0.07s 从三成半弹大过冲落定，之后常驻到收起；
 * 5. **火星**：`Embers` 下 8 颗暖色火星全程错开上浮，3s 到点收尾。
 *
 * 三条约定与 `Toast` 一致（都是「瞬时提示」而不是界面）：
 * 1. **不吃点击**：`closeOnBlank = false` + 根节点 `UITransform` 只有 1×1 —— 引擎只对
 *    `UITransform` 矩形命中的节点派发触摸，所以横幅结构性抢不到按钮。
 * 2. **走 TOP 层**：盖在各个养成页 / 弹窗之上（升级成功弹窗开着时也要看得见）。
 * 3. **同类单实例 + 覆盖式排队**：连点升级时后一次直接改写当前这条（数字从**屏幕上正在显示的
 *    那个值**变到新值），不排一长串已经过时的中间态；连点不重弹横幅（不闪屏）。
 *
 * 文案只写数字（用户 2026-12-10 二次确认：「不需要写出战力文案，只需要数字」）：中间是
 * 战力数字，右上角是变化值。
 */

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

/** 一颗火星的节点句柄（onInit 从 `Embers` 容器里收集一次）。 */
interface IEmberHandle {
    readonly index: number;
    readonly node: Node;
    readonly opacity: UIOpacity;
}

@ccclass('LineupPowerToast')
export class LineupPowerToast extends PopupBase {
    static prefabPath = 'ui/common/LineupPowerToast';

    /**
     * 与 `Toast` 同款：横幅活 3s，开合过渡会和存活时间抢拍，连着弹两条时还会看到
     * 前一条在淡出、后一条在淡入。统一过渡对它关掉，保持「说出就出、到点直接收」；
     * 出场动效由本类的 `applyPop` / `applyFx` 自己算。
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

    /**
     * 当前数字**起点**（左缘）的额外偏移（相对红框起点 `LINEUP_POWER_TEXT_START_X`，0 = 起点贴在红框）。
     *
     * 想再左 / 右挪一点就改这个值 —— **不要拖 `PowerLabel` 的 x**：
     * 它每帧跟着字宽重排（数字位数会变），手拖的值会被覆盖。
     */
    @property({ group: '战力横幅', tooltip: '数字起点 x 额外偏移（相对红框起点；0 = 左缘对齐红框，负数左移、正数右移）' })
    textCenterX = 0;

    /**
     * 当前数字块的垂直中心（相对横幅中心）。
     *
     * 默认取底图**可见橙区**的中心（`LINEUP_POWER_ART_CENTER_Y` = −13.65）—— 底图上下各有一条
     * 透明带，橙区并不在 `Ribbon` 正中，按 0 摆会明显偏高。
     */
    @property({ group: '战力横幅', tooltip: '当前数字中心 y（相对横幅中心；默认对齐底图橙区中线，负数下移）' })
    textCenterY = LINEUP_POWER_ART_CENTER_Y;

    @property({ group: '战力横幅', tooltip: '右上角「+N」中心 x（相对横幅中心；默认 150 = 压在缎带右上角）' })
    deltaAnchorX = LINEUP_POWER_DELTA_ANCHOR_X;

    @property({ group: '战力横幅', tooltip: '右上角「+N」中心 y（相对横幅中心；默认 56 = 骑在橙区上沿）' })
    deltaAnchorY = LINEUP_POWER_DELTA_ANCHOR_Y;

    /** 本条已播时长（秒）。 */
    private elapsed = 0;
    /** 起播值 / 落定值（已取整）。 */
    private from = 0;
    private to = 0;
    /** 弹出动效是否已收尾（收尾后每帧不再写缩放 / 透明度；连点重开不重置）。 */
    private popDone = false;
    /** 本次起播是否要补入场爆闪（连点重开时不闪第二次）。 */
    private introBurst = true;
    /** 当前是否在播（关闭后 update 迟到时不再写节点）。 */
    private playing = false;
    /** 两段文字的摆位是否已锁定（`begin` 摆位一次后锁住，跳数变宽不再重排）。 */
    private rowLocked = false;
    /** 屏幕上正在显示的战力（取整后的数值，**不从文本反解** —— 文本可能带 K 后缀）。 */
    private shownValue: number | null = null;
    /** 本次关闭是否「播完自己收」，用来决定要不要清 pending。 */
    private selfClosing = false;
    /** 火星节点句柄（`onInit` 收集一次）。 */
    private embers: IEmberHandle[] = [];
    /** 底图加热通信用复用色（不每帧 new）。 */
    private readonly tintColor = new Color(255, 255, 255, 255);

    /** 当前画面上的战力文本（调试 / 测试用）。 */
    get powerText(): string {
        return this.powerLabel.string;
    }

    /** 当前画面上的变化值文本（调试 / 测试用）。 */
    get deltaText(): string {
        return this.deltaLabel.string;
    }

    /** 首次实例化：不吃点击 + 开场状态摆好（连点重开时只重播跳数，不重弹横幅）。 */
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

    /** 每次打开：接管所有权，播最新那条，并把弹出动效重置到起点。 */
    protected onOpen(): void {
        LineupPowerToast.owner = this;
        this.popDone = false;
        this.playNext();
    }

    /** 关闭收尾：释放所有权；被外部强制关闭时丢弃 pending。 */
    protected onClose(_reason: PopupCloseReason): void {
        this.playing = false;
        if (LineupPowerToast.owner === this) LineupPowerToast.owner = null;
        if (!this.selfClosing) LineupPowerToast.pending = null;
        this.selfClosing = false;
    }

    /** 推进：弹出 / 跳数 & 光效 / 3s 倒计时。 */
    update(deltaTime: number): void {
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.elapsed += step;
        this.applyPop();
        if (this.playing) this.applyFx();
        if (this.elapsed < Math.max(0.1, this.duration)) return;
        this.stop();
    }

    /** 正在播的时候来了新值：用屏幕上**当前显示的数字**当新起点，接着跳到新值。 */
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

    /** 起播：写初始文本与字色，重置时间轴（弹出动效由 `onOpen` 控制，这里不重置 `popDone`）。 */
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

    /** 播完 / 被打断后的收尾。 */
    private stop(): void {
        this.playing = false;
        this.selfClosing = true;
        this.close();
    }

    /**
     * 一帧的弹出：整条横幅（`Ribbon`）等比缩放 + 整条淡入，收尾后不再进循环。
     *
     * 连点重开（`restart`）时 `popDone` 已是 true，横幅保持满大 —— 否则每次加一点战力
     * 都会重新弹一下，读成闪屏。
     */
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

    /**
     * 一帧的全部内容动效：跳数（数字 + 顶跳）、右上角「+N」弹出、爆闪 / 星芒 / 光带、
     * 火星上浮。全部是 `elapsed` 的纯函数，由 `begin()` 与 `update()` 驱动。
     */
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

    /** 爆闪（入场 / 落定）、底图加热、数字星芒、横向光带。 */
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

    /** 8 颗火星按各自相位上浮。 */
    private applyEmbers(): void {
        for (const ember of this.embers) {
            const fx = lineupPowerEmberFx(this.elapsed, ember.index);
            ember.node.setPosition(fx.x, fx.y, 0);
            ember.node.setScale(fx.scale, fx.scale, 1);
            this.setNodeAlpha(ember.opacity, fx.alpha);
        }
    }

    /** 把底图往暖黄白拉（`heat` 0..1），爆闪结束后回白。 */
    private writeBgHeat(heat: number): void {
        const h = Math.min(1, Math.max(0, Number.isFinite(heat) ? heat : 0));
        this.tintColor.r = 255;
        this.tintColor.g = Math.round(255 - 8 * h);
        this.tintColor.b = Math.round(255 - 96 * h);
        this.tintColor.a = 255;
        this.bgSprite.color = this.tintColor;
    }

    /** onInit 的静止态：所有光效透明、数字归零、底图回白。 */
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

    /** 收集 `Embers` 下的火星句柄（每次 onInit 只查一次组件，不每帧 getComponent）。 */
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

    /** 写整条横幅的等比缩放（`Ribbon` 下文字 / 光效跟着一起长大）。 */
    private setRibbonScale(value: number): void {
        if (!this.ribbon || !this.ribbon.isValid) return;
        this.ribbon.setScale(value, value, 1);
    }

    /** 写整条横幅的透明度（`UIOpacity` 会带上所有子节点）。 */
    private setRibbonAlpha(value: number): void {
        if (!this.ribbonOpacity || !this.ribbonOpacity.isValid) return;
        this.ribbonOpacity.opacity = value;
    }

    /** 写单个节点的透明度（0..1 会换算成 0..255）。 */
    private setNodeAlpha(opacity: UIOpacity, alpha: number): void {
        if (!opacity || !opacity.isValid) return;
        const clamped = Math.min(1, Math.max(0, alpha));
        opacity.opacity = Math.round(255 * clamped);
    }

    /** 写战力数字（不带「战力」二字）；位置只在 `begin` 锁定一次，跳数变宽不重排。 */
    private renderPower(value: number): void {
        this.shownValue = Math.round(value);
        this.powerLabel.string = formatPowerText(this.shownValue);
        if (!this.rowLocked) this.layoutRow();
    }

    /**
     * 摆位一次并锁定：
     * * `PowerLabel` 左缘（起点）贴红框（`LINEUP_POWER_TEXT_START_X` + `lineupPowerTextCenter`），y = `textCenterY`；
     * * `DeltaLabel` 固定在右上角（`deltaAnchorX/Y`，默认压着缎带上沿）；
     * * `Glow` 跟着数字中心；`Streak` 贴在数字右缘（锚点在左缘，向右甩）。
     *
     * `Label.overflow = NONE` 会把文本实测宽度回写 `UITransform`，所以先 `updateRenderData(true)`
     * 再读宽度才是这一帧的（不强制刷新会拿到上一帧的宽度）。
     */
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

    /** 缎带宽度（设计像素）；没绑 / 未就绪时退 540（与 prefab 一致）。 */
    private ribbonWidth(): number {
        const transform = this.ribbon ? this.ribbon.getComponent(UITransform) : null;
        return transform && transform.width > 0 ? transform.width : 540;
    }

    /** 屏幕上正在显示的战力（`null` = 还没写过数字）。 */
    private currentShownPower(): number | null {
        return this.shownValue;
    }
}
