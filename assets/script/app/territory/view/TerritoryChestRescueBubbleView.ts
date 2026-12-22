import { instantiate, Node, Prefab, type SpriteFrame } from 'cc';
import { uiIdleShakeFactor } from '../../../framework/ui/IdleShake';
import {
    TERRITORY_RESCUE_BUBBLE_SCALE,
    territoryRescueBubbleLiftOf,
    type ITerritoryChestRescueBubble,
} from '../model/TerritoryChestRescueBubble';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';

interface ITerritoryRescueBubbleVisual {
    readonly node: Node;
    readonly view: TerritoryMonsterBubbleView;
    text: string;
    clock: number;
    baseX: number;
    baseY: number;
    offsetX: number;
    alternate: boolean;
}

export class TerritoryChestRescueBubbleView {
    private readonly visuals = new Map<number, ITerritoryRescueBubbleVisual>();
    private bubbleFrame: SpriteFrame | null = null;

    constructor(
        private readonly parent: Node,
        private readonly bubblePrefab: Prefab | null = null,
    ) {}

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
            visual.baseY = point.y + territoryRescueBubbleLiftOf(topOf ? topOf(bubble.cellId) : null);
            visual.view.setPosition(visual.baseX + visual.offsetX, visual.baseY);
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
    }

    applyAlternation(showSelf: boolean): void {
        for (const visual of this.visuals.values()) {
            const active = visual.alternate ? showSelf : true;
            if (visual.node.active !== active) visual.node.active = active;
        }
    }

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

    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /**
     * 某格的「救救我！」气泡根节点（没建 / 已失效 ⇒ `null`）。
     * 只给引导光圈做并集用：气泡挂在 `StationBadgeLayer`，不与地块同父 ⇒ 要单独取。
     */
    getBubbleNode(cellId: number): Node | null {
        const visual = this.visuals.get(cellId);
        return visual && visual.node.isValid ? visual.node : null;
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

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
        // 「救救我！」整颗气泡（米白底图 + 文案字号）一起放大 1.5 倍。
        node.setScale(TERRITORY_RESCUE_BUBBLE_SCALE, TERRITORY_RESCUE_BUBBLE_SCALE, 1);
        view.render(bubble.text, frame);
        view.setPosition(baseX, 0);
        return { node, view, text: bubble.text, clock: 0, baseX, baseY: 0, offsetX: 0, alternate: false };
    }

    private destroyVisual(visual: ITerritoryRescueBubbleVisual): void {
        if (visual.node.isValid) visual.node.destroy();
    }
}
