import { instantiate, Node, Prefab, type SpriteFrame } from 'cc';
import { uiIdleShakeFactor } from '../../../framework/ui/IdleShake';
import {
    territoryRescueBubbleLiftOf,
    type ITerritoryChestRescueBubble,
} from '../model/TerritoryChestRescueBubble';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';

/**
 * 一句气泡的全部状态。
 *
 * `baseX / baseY` 是**去掉抖动**的落点：地图每次重画 / 换章都会重写它，
 * 抖动只叠在 `baseX` 上（`offsetX`）。
 */
interface ITerritoryRescueBubbleVisual {
    readonly node: Node;
    readonly view: TerritoryMonsterBubbleView;
    /** 建这颗时用的文案（表改了 ⇒ 重建，不复用旧字宽）。 */
    text: string;
    /** 抖动时钟（秒）：建节点时为 0，`step(dt)` 累加 —— 换章 / 重画都不重置。 */
    clock: number;
    baseX: number;
    baseY: number;
    /** 当前写进节点的 x 偏移（静止段恒 0；与上一拍相同就跳过写入）。 */
    offsetX: number;
    /** 这一格是否与「解锁条件」气泡交替（两颗都挂的格为真，如巡逻宝箱 1-1）。 */
    alternate: boolean;
}

/**
 * 救援宝箱头顶常驻的「救救我！」白气泡。
 * 复用 `ui/territory/TerritoryMonsterBubble.prefab` 与 `TerritoryMonsterBubbleView`，
 * 样式与排版完全交由预制体与气泡组件维护，本类只负责按模型集合同步实例与驱动抖动时钟。
 */
export class TerritoryChestRescueBubbleView {
    private readonly visuals = new Map<number, ITerritoryRescueBubbleVisual>();
    private bubbleFrame: SpriteFrame | null = null;

    /**
     * @param parent 气泡所在的层（地图的 `StationBadgeLayer`：与关卡编号气泡同层）。
     * @param bubblePrefab 公共地图对白气泡预制体（`TerritoryMonsterBubble.prefab`）。
     */
    constructor(
        private readonly parent: Node,
        private readonly bubblePrefab: Prefab | null = null,
    ) {}

    /** 对齐这一拍的救援气泡：缺的建、多的收、在的每拍重写落点与内容。 */
    sync(
        layout: ITerritoryMapLayout,
        bubbles: readonly ITerritoryChestRescueBubble[],
        frame: SpriteFrame | null,
        alternateCells?: ReadonlySet<number> | null,
        topOf?: ((cellId: number) => number | null) | null,
    ): void {
        const frameChanged = frame !== this.bubbleFrame;
        this.bubbleFrame = frame;
        if (!frame) {
            this.clear();
            return;
        }
        const seen = new Set<number>();
        for (const bubble of bubbles) {
            const point = layout.points.get(bubble.cellId);
            if (!point) continue;
            seen.add(bubble.cellId);
            let visual = this.visuals.get(bubble.cellId);
            if (!visual) {
                visual = this.instantiateBubble(bubble, point.x, frame);
                if (!visual) continue;
                this.visuals.set(bubble.cellId, visual);
            } else if (frameChanged || visual.text !== bubble.text) {
                visual.text = bubble.text;
                visual.view.render(bubble.text, frame);
            }
            visual.alternate = !!alternateCells && alternateCells.has(bubble.cellId);
            visual.baseX = point.x;
            // 落点跟「解锁条件」气泡**同一把尺**（模型可见顶 + 2px）：两颗在同一格交替，
            // 写死各自的高度差，切换那一拍就会跳一下（2026-12-11 第 186c 批）。
            visual.baseY = point.y + territoryRescueBubbleLiftOf(topOf ? topOf(bubble.cellId) : null);
            visual.view.setPosition(visual.baseX + visual.offsetX, visual.baseY);
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
    }

    /**
     * 交替相位：这颗气泡该不该露脸（2026-12-11）。
     *
     * 只作用于 `alternate` 的那几格（与「解锁条件」气泡轮播的那一格）；
     * 其余格照旧常驻。调用方传相反的值给 `TerritoryConditionBubbleView.applyAlternation` 即互补。
     */
    applyAlternation(showSelf: boolean): void {
        for (const visual of this.visuals.values()) {
            const active = visual.alternate ? showSelf : true;
            if (visual.node.active !== active) visual.node.active = active;
        }
    }

    /** 推抖动时钟：静止段（`uiIdleShakeFactor` 恒 0）不标脏徽标层；交替让位时整个跳过。 */
    step(dt: number): void {
        if (!(dt > 0)) return;
        for (const visual of this.visuals.values()) {
            if (!visual.node.active) continue;
            visual.clock += dt;
            const offsetX = uiIdleShakeFactor(visual.clock) * TERRITORY_CHEST_BUBBLE_SHAKE_PX;
            if (offsetX === visual.offsetX) continue;
            visual.offsetX = offsetX;
            visual.view.setPosition(visual.baseX + offsetX, visual.baseY);
        }
    }

    /** 当前是否有在渲染的气泡（供更新循环判「这一帧要不要推时钟」）。 */
    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

    /** 实例化公共对白气泡预制体并交由 `TerritoryMonsterBubbleView` 自洽渲染。 */
    private instantiateBubble(
        bubble: ITerritoryChestRescueBubble,
        baseX: number,
        frame: SpriteFrame,
    ): ITerritoryRescueBubbleVisual | null {
        const prefab = this.bubblePrefab;
        if (!prefab) return null;
        const node = instantiate(prefab);
        const view = node.getComponent(TerritoryMonsterBubbleView);
        if (!view) {
            node.destroy();
            return null;
        }
        node.layer = this.parent.layer;
        node.setParent(this.parent);
        view.render(bubble.text, frame);
        view.setPosition(baseX, 0);
        return { node, view, text: bubble.text, clock: 0, baseX, baseY: 0, offsetX: 0, alternate: false };
    }

    /** 只收自己的节点；`isValid` 必须判（`onDestroy → clear` 时引擎已先收过子节点）。 */
    private destroyVisual(visual: ITerritoryRescueBubbleVisual): void {
        if (visual.node.isValid) visual.node.destroy();
    }
}
