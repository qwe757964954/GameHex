import { instantiate, Label, Node, Prefab, Sprite, type SpriteFrame } from 'cc';
import {
    TERRITORY_CONDITION_TICK_SECONDS,
    territoryConditionBubbleLiftOf,
    territoryConditionFlightOriginIndex,
    territoryConditionTickScale,
    territoryConditionTickValue,
    writeTerritoryConditionHitOffset,
    type ITerritoryConditionBubble,
    type ITerritoryConditionHitOffset,
} from '../model/TerritoryConditionBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TerritoryConditionFlightView } from './TerritoryConditionFlightView';

/** prefab 里四个子节点的名字（结构与 `TerritoryConditionBubble.prefab` 一一对应）。 */
const FRAME_NODE_NAME = 'Frame';
const ICON_NODE_NAME = 'Icon';
const VALUE_NODE_NAME = 'Value';
const CHECK_NODE_NAME = 'Check';

/** 三张图都由页面加载后传进来（prefab 里留空，不在资源里硬绑 uuid）。 */
export interface ITerritoryConditionBubbleArt {
    /** 米白水滴底图。 */
    readonly frame: SpriteFrame | null;
    /** 气泡里的地块 icon（`img_land_01` 缩略）。 */
    readonly icon: SpriteFrame | null;
    /** 达成后那颗居中对号。 */
    readonly check: SpriteFrame | null;
}

interface ITerritoryConditionBubbleVisual {
    readonly node: Node;
    readonly frameSprite: Sprite | null;
    readonly iconNode: Node | null;
    readonly iconSprite: Sprite | null;
    readonly label: Label | null;
    readonly checkNode: Node | null;
    readonly checkSprite: Sprite | null;
    /** 上一次画的指纹（数字 + 达成 + 三张图），变了才重写节点。 */
    key: string;
    /** 这一格是否与「救救我」气泡交替（只有巡逻宝箱 1-1 那种两颗都有的格为真）。 */
    alternate: boolean;
    /** 屏上**当前**显示的数字（滚动动画的起点，也是"变没变"的判据）。 */
    shownValue: number;
    /** 这一颗气泡最终该不该只画对号（滚动过程中先不改，落地滚完再切）。 */
    targetDone: boolean;
    /** 等飞行落地才落地的新内容；`null` = 不在等待。 */
    pending: ITerritoryConditionBubble | null;
    /** ≥ 0 = 正在滚动；< 0 = 静止。 */
    tickElapsed: number;
    /** 数字滚动的起终点（只在 `tickElapsed >= 0` 时有意义）。 */
    tickFrom: number;
    tickTo: number;
    /**
     * 这一拍的**落点**（格心 + 模型顶 + 空隙）。
     *
     * 单独存一份是因为受击抖动要往它上面叠位移 —— 每拍 `sync` 都会重写这个基准，
     * 直接 `setPosition` 抖动会在下一次重绘时被抹掉（看上去只抖了半帧）。
     */
    baseX: number;
    baseY: number;
    /** ≥ 0 = 受击抖动在跑；< 0 = 静止。 */
    hitElapsed: number;
    /** 逐帧复用的抖动位移（`writeTerritoryConditionHitOffset` 的 sink）。 */
    readonly hitOffset: ITerritoryConditionHitOffset;
}

/**
 * 锁住地块头顶的「解锁条件」水滴气泡（`ui/territory/TerritoryConditionBubble.prefab`）。
 *
 * 与 `TerritoryUnlockProgressLayer` 的关系：**同一份数据的另一种画法**（2026-12-11 第 186 批
 * 用户口径「不要现在的进度条了」）—— 进度条整层已撤，条件统一走这颗气泡。
 *
 * 层级：挂在 `StationBadgeLayer`（与「救救我」/ 关卡编号气泡同层），压在宝箱、锁标与模型之上，
 * 不吃站点的缩放与摇摆。落点 = `layout.points` 的原始 `y` + `territoryConditionBubbleLiftOf(模型可见顶)`
 * —— 模型顶由调用方逐格给（`TerritoryMapView.cellModelTop`，**已统一到 `point.y` 口径**，
 * 含 `HEX_GRID_CONTENT_LIFT`；见 `model/TerritoryConditionBubble` 的🔴），气泡底边离它 2px。
 *
 * 第 186d 批（2026-12-11）再补一段因果：**解锁一格**那一拍，从那格飞一枚地块小图标到
 * 每颗气泡上，落地后数字才滚动到新值（`TerritoryConditionFlightView` + `step(dt)`）。
 */
export class TerritoryConditionBubbleView {
    private readonly visuals = new Map<number, ITerritoryConditionBubbleVisual>();
    /** 上一次应用的交替相位（`null` = 还没应用过）。 */
    private alternationVisible: boolean | null = null;
    /** 飞进气泡的地块图标（与气泡同层 ⇒ 坐标直接可用）。 */
    private readonly flights: TerritoryConditionFlightView | null;
    /** 正在滚数字的颗数（`step` 的零成本闸）。 */
    private activeTicks = 0;
    /** 正在受击抖动的颗数（同上）。 */
    private activeHits = 0;
    /** 最近一次 `sync` 传进来的三张图：落地时才用得着（此时不会再 sync 一次）。 */
    private art: ITerritoryConditionBubbleArt | null = null;

    constructor(
        private readonly parent: Node,
        private readonly prefab: Prefab | null = null,
    ) {
        this.flights = prefab ? new TerritoryConditionFlightView(parent) : null;
    }

    /**
     * 对齐这一拍：缺的建、多的收、在的每拍重写内容与落点。
     *
     * @param alternateCells 同时挂「救救我」气泡的格（两颗交替展示）；不传 = 全部常驻。
     * @param topOf 这一格的**模型可见顶**（相对格心，地图像素）：气泡压在它上面 2px。
     *        由 `TerritoryMapView` 逐格问站点视图（BOSS / 预告虚影 / 普通建筑三档实测），
     *        不传或返回 `null` ⇒ 贴格心之上（没有模型就不该飘在半空）。
     * @param activationCells 这一拍「刚激活」的格（起飞的起点）：银币解锁的固定格 / 随机格，
     *        以及各类关卡**胜利通过**收进来的格（由 `TerritoryMapView` 合并后递过来）。
     *        只为**内容会变**（或这一拍刚激活）的气泡补一枚地块图标，落地后才改数字 + 抖一下。
     *        不传 = 不飞（首帧 / 换章 / 服务端快照重连）。
     */
    sync(
        layout: ITerritoryMapLayout,
        bubbles: readonly ITerritoryConditionBubble[],
        art: ITerritoryConditionBubbleArt,
        alternateCells?: ReadonlySet<number> | null,
        topOf?: ((cellId: number) => number | null) | null,
        activationCells?: readonly number[] | null,
    ): void {
        this.art = art;
        if (!this.prefab || !art.frame || bubbles.length === 0) {
            this.clear();
            return;
        }
        const seen = new Set<number>();
        let bubbleIndex = 0;
        for (const bubble of bubbles) {
            const point = layout.points.get(bubble.cellId);
            if (!point) continue;
            seen.add(bubble.cellId);
            let visual = this.visuals.get(bubble.cellId);
            if (!visual) {
                visual = this.instantiateVisual();
                if (!visual) continue;
                this.visuals.set(bubble.cellId, visual);
            }
            visual.alternate = !!alternateCells && alternateCells.has(bubble.cellId);
            // 落点先写：`tryFly` 拿的是气泡**当前**位置（起飞终点据它定死）。
            const modelTop = topOf ? topOf(bubble.cellId) : null;
            visual.baseX = point.x;
            visual.baseY = point.y + territoryConditionBubbleLiftOf(modelTop);
            this.writePosition(visual);
            this.render(visual, bubble, art, layout, activationCells, bubbleIndex);
            bubbleIndex += 1;
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
    }

    /**
     * 交替相位：条件气泡该不该露脸。
     *
     * 只作用于 `alternate` 的那几格（巡逻宝箱 1-1）；其余格条件气泡常驻。
     * 与 `TerritoryChestRescueBubbleView.applyAlternation` 传相反的值即可互补。
     */
    applyAlternation(showCondition: boolean): void {
        for (const visual of this.visuals.values()) {
            const active = visual.alternate ? showCondition : true;
            if (visual.node.active !== active) visual.node.active = active;
        }
        this.alternationVisible = showCondition;
    }

    /** 供更新循环判「这一帧要不要推交替时钟」。 */
    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /** 有飞行、数字滚动或受击抖动在跑（`TerritoryMapView.update` 每帧问一次）。 */
    get hasAnimations(): boolean {
        return this.activeTicks > 0 || this.activeHits > 0 || !!this.flights?.hasFlights;
    }

    /**
     * 每帧推进：先飞（落地当帧就会启动数字滚动与受击抖动），再滚，最后抖。
     * 这条链只在 `hasAnimations` 为真时被调，静止时不写任何节点。
     */
    step(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.flights?.step(step);
        if (this.activeTicks <= 0 && this.activeHits <= 0) return;
        for (const visual of this.visuals.values()) {
            if (visual.tickElapsed >= 0) this.stepTick(visual, step);
            if (visual.hitElapsed >= 0) this.stepHit(visual, step);
        }
    }

    /** 当前这一拍条件气泡是否在露脸（没有交替格时恒 `true`）；给调用方省一次状态判断。 */
    get alternationVisibleNow(): boolean {
        return this.alternationVisible !== false;
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
        this.alternationVisible = null;
        this.activeTicks = 0;
        this.activeHits = 0;
        this.flights?.clear();
    }

    /**
     * 内容 + 显隐一次写全（幂等）：达成只留对号，未达成是「地块 icon + 数字」。
     *
     * 这一拍**刚激活**（银币解锁 / 关卡胜利通过）⇒ 不立即改内容：先从那格飞一枚图标过来，
     * 挂进 `pending`，等落地回调 {@link arrive} 再写（数字滚动 + 气泡受击抖动）。
     * 关卡胜利通过的格不改「还差几格」，所以这一路也可能是"内容没变、只补一枚粒子"。
     */
    private render(
        visual: ITerritoryConditionBubbleVisual,
        bubble: ITerritoryConditionBubble,
        art: ITerritoryConditionBubbleArt,
        layout: ITerritoryMapLayout,
        activationCells: readonly number[] | null | undefined,
        bubbleIndex: number,
    ): void {
        const key = `${bubble.value}|${bubble.done ? 1 : 0}`;
        const changed = visual.key !== key;
        const activated = !!activationCells && activationCells.length > 0;
        // 内容没变、这一拍也没激活 ⇒ 什么都没发生，别重写节点。
        if (!changed && !activated) return;
        if (changed) visual.key = key;
        // 三张图先铺好（落地时不再持有这一拍的 `art` 引用也不怕）。
        if (visual.frameSprite && visual.frameSprite.spriteFrame !== art.frame) {
            visual.frameSprite.spriteFrame = art.frame;
        }
        if (visual.iconSprite && visual.iconSprite.spriteFrame !== art.icon) {
            visual.iconSprite.spriteFrame = art.icon;
        }
        if (visual.checkSprite && visual.checkSprite.spriteFrame !== art.check) {
            visual.checkSprite.spriteFrame = art.check;
        }
        // 已在等某次落地 ⇒ 只更新"最终该是什么"（连续解锁时会换目标，落地一次性对齐）。
        if (visual.pending) {
            if (changed) visual.pending = bubble;
            return;
        }
        if (this.tryFly(visual, bubble, layout, activationCells, bubbleIndex)) {
            visual.pending = bubble;
            return;
        }
        if (!changed) return;
        this.applyContent(visual, bubble, false);
    }

    /**
     * 这一拍激活过就起飞（一颗气泡一枚）；返回是否真的起了飞（起了 ⇒ 内容延后）。
     *
     * 三处不飞：
     * · 首帧新建的气泡 `shownValue` 还是 NaN —— 没有"旧值"，飞过去也没东西可跳；
     * · 数字**变大**（服务端回退 / 换章重算）—— 不该演"补进气泡"；
     * · 这一拍没有激活格（`TerritoryMapView` 的观察窗已经过期）。
     *
     * 数字**持平**仍然飞：关卡胜利通过收地不改「还差几格」，但玩家刚打完一关，
     * 这颗气泡要给出"挨了一下"的反馈（受击抖动），不能什么都不发生。
     */
    private tryFly(
        visual: ITerritoryConditionBubbleVisual,
        bubble: ITerritoryConditionBubble,
        layout: ITerritoryMapLayout,
        activationCells: readonly number[] | null | undefined,
        bubbleIndex: number,
    ): boolean {
        const flights = this.flights;
        if (!flights || !activationCells?.length) return false;
        if (!Number.isFinite(visual.shownValue)) return false;
        if (bubble.value > visual.shownValue) return false;
        // 起点按气泡序号轮转 ⇒ 多颗气泡同时挂时是"复制多枚、分别飞向不同气泡"，
        // 而不是都从同一格挤出来（用户第 186e 批口径）。
        const count = activationCells.length;
        const start = territoryConditionFlightOriginIndex(bubbleIndex, count);
        if (start < 0) return false;
        // 轮转到的起点万一没有布局点（不在图上 / 布局还没算），顺延到下一格，别整颗气泡不飞。
        for (let i = 0; i < count; i += 1) {
            const point = layout.points.get(activationCells[(start + i) % count]);
            if (!point) continue;
            flights.play({ x: point.x, y: point.y }, visual.node,
                this.art?.icon ?? null, bubble.cellId, this.arrive);
            return true;
        }
        return false;
    }

    /** 飞行的落地回调：这一颗气泡此刻才改数字（滚动）并被撞一下（受击抖动）。 */
    private readonly arrive = (cellId: number): void => {
        const visual = this.visuals.get(cellId);
        if (!visual?.pending) return;
        const bubble = visual.pending;
        visual.pending = null;
        this.startHit(visual);
        this.applyContent(visual, bubble, true);
    };

    /** 写内容与显隐；`animate` = 从屏上旧值滚到新值 + 数字弹一下（落地那一刻才走这条）。 */
    private applyContent(
        visual: ITerritoryConditionBubbleVisual,
        bubble: ITerritoryConditionBubble,
        animate: boolean,
    ): void {
        visual.targetDone = bubble.done;
        // 数字持平（关卡胜利通过那种）也走滚动：`from === to` 时读数不动，但那一弹照旧 ——
        // 这是"气泡挨了一下"的视觉凭证，不是白演。
        if (animate && Number.isFinite(visual.shownValue)) {
            visual.tickFrom = visual.shownValue;
            visual.tickTo = bubble.value;
            visual.tickElapsed = 0;
            this.activeTicks += 1;
            this.writeValue(visual, visual.shownValue);
            // 滚动期间先保持"icon + 数字"的形态，滚完再按 `targetDone` 切对号。
            this.setActive(visual.iconNode, true);
            this.setActive(visual.label ? visual.label.node : null, true);
            this.setActive(visual.checkNode, false);
            return;
        }
        visual.tickElapsed = -1;
        visual.shownValue = bubble.value;
        this.writeValue(visual, bubble.value);
        if (visual.label) this.resetValueScale(visual.label);
        // 达成 ⇒ 只留居中对号；未达成 ⇒ 地块 icon + 数字（没有进度底，数字越小 = 差得越少）。
        this.setActive(visual.iconNode, !bubble.done);
        this.setActive(visual.label ? visual.label.node : null, !bubble.done);
        this.setActive(visual.checkNode, bubble.done);
    }

    /** 数字滚动一帧。 */
    private stepTick(visual: ITerritoryConditionBubbleVisual, step: number): void {
        visual.tickElapsed += step;
        const elapsed = visual.tickElapsed;
        const value = territoryConditionTickValue(visual.tickFrom, visual.tickTo, elapsed);
        this.writeValue(visual, value);
        if (visual.label) {
            const scale = territoryConditionTickScale(elapsed);
            if (visual.label.node.scale.x !== scale) visual.label.node.setScale(scale, scale, 1);
        }
        if (elapsed < TERRITORY_CONDITION_TICK_SECONDS) return;
        // 滚完：落定到新值，再按目标切"数字 / 对号"的形态。
        this.activeTicks -= 1;
        visual.tickElapsed = -1;
        visual.shownValue = visual.tickTo;
        this.writeValue(visual, visual.tickTo);
        if (visual.label) this.resetValueScale(visual.label);
        this.setActive(visual.iconNode, !visual.targetDone);
        this.setActive(visual.label ? visual.label.node : null, !visual.targetDone);
        this.setActive(visual.checkNode, visual.targetDone);
    }

    private writeValue(visual: ITerritoryConditionBubbleVisual, value: number): void {
        const label = visual.label;
        if (!label) return;
        const text = String(value);
        if (label.string !== text) label.string = text;
    }

    /** 起手一次「受击抖动」（飞行的粒子刚撞上来的那一拍）。 */
    private startHit(visual: ITerritoryConditionBubbleVisual): void {
        if (visual.hitElapsed < 0) this.activeHits += 1;
        visual.hitElapsed = 0;
        writeTerritoryConditionHitOffset(0, visual.hitOffset);
        this.writePosition(visual);
    }

    /** 受击抖动一帧：位移按二次衰减，抖完把落点复位（别留半个像素的偏移）。 */
    private stepHit(visual: ITerritoryConditionBubbleVisual, step: number): void {
        visual.hitElapsed += step;
        if (!writeTerritoryConditionHitOffset(visual.hitElapsed, visual.hitOffset)) {
            visual.hitElapsed = -1;
            visual.hitOffset.x = 0;
            visual.hitOffset.y = 0;
            if (this.activeHits > 0) this.activeHits -= 1;
        }
        this.writePosition(visual);
    }

    /**
     * 落点 = 基准 + 当前抖动位移。
     *
     * 每拍 `sync` 都会重写基准（地图每秒全量重绘一次），所以抖动必须是**叠加**上去的
     * 偏移量；直接写绝对位置会在下一次重绘时被抹平。
     */
    private writePosition(visual: ITerritoryConditionBubbleVisual): void {
        const dx = visual.hitElapsed >= 0 ? visual.hitOffset.x : 0;
        const dy = visual.hitElapsed >= 0 ? visual.hitOffset.y : 0;
        visual.node.setPosition(visual.baseX + dx, visual.baseY + dy, 0);
    }

    private resetValueScale(label: Label): void {
        if (label.node.scale.x !== 1) label.node.setScale(1, 1, 1);
    }

    private setActive(node: Node | null, active: boolean): void {
        if (node && node.isValid !== false && node.active !== active) node.active = active;
    }

    private instantiateVisual(): ITerritoryConditionBubbleVisual | null {
        const prefab = this.prefab;
        if (!prefab) return null;
        const node = instantiate(prefab);
        const frameSprite = node.getChildByName(FRAME_NODE_NAME)?.getComponent(Sprite) ?? null;
        if (!frameSprite) {
            node.destroy();
            return null;
        }
        const iconNode = node.getChildByName(ICON_NODE_NAME) ?? null;
        const valueNode = node.getChildByName(VALUE_NODE_NAME) ?? null;
        const checkNode = node.getChildByName(CHECK_NODE_NAME) ?? null;
        node.layer = this.parent.layer;
        node.setParent(this.parent);
        return {
            node,
            frameSprite,
            iconNode,
            iconSprite: iconNode ? iconNode.getComponent(Sprite) : null,
            label: valueNode ? valueNode.getComponent(Label) : null,
            checkNode,
            checkSprite: checkNode ? checkNode.getComponent(Sprite) : null,
            key: '',
            alternate: false,
            // 首帧不飞：`shownValue` 直接取这一拍的值，`tryFly` 的"变小才飞"就恒假。
            shownValue: Number.NaN,
            targetDone: false,
            pending: null,
            tickElapsed: -1,
            tickFrom: 0,
            tickTo: 0,
            baseX: 0,
            baseY: 0,
            hitElapsed: -1,
            hitOffset: { x: 0, y: 0 },
        };
    }

    /** 只收自己的节点；`isValid` 必须判（`onDestroy → clear` 时引擎已先收过子节点）。 */
    private destroyVisual(visual: ITerritoryConditionBubbleVisual): void {
        // 滚动 / 抖动中就被收掉（这一格的条件跨过去了）⇒ 账要减回来，否则 `hasAnimations` 永远为真。
        if (visual.tickElapsed >= 0) {
            visual.tickElapsed = -1;
            if (this.activeTicks > 0) this.activeTicks -= 1;
        }
        if (visual.hitElapsed >= 0) {
            visual.hitElapsed = -1;
            if (this.activeHits > 0) this.activeHits -= 1;
        }
        // 气泡先消失（激活后这一格自己的条件跨过去了）⇒ 还在飞向它的图标不能"飞向空处"。
        this.flights?.cancel(visual.node);
        if (visual.node.isValid) visual.node.destroy();
    }
}
