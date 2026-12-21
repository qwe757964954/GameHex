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

const FRAME_NODE_NAME = 'Frame';
const ICON_NODE_NAME = 'Icon';
const VALUE_NODE_NAME = 'Value';
const CHECK_NODE_NAME = 'Check';

export interface ITerritoryConditionBubbleArt {
    readonly frame: SpriteFrame | null;
    readonly icon: SpriteFrame | null;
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
    key: string;
    alternate: boolean;
    shownValue: number;
    targetDone: boolean;
    pending: ITerritoryConditionBubble | null;
    tickElapsed: number;
    tickFrom: number;
    tickTo: number;
    baseX: number;
    baseY: number;
    hitElapsed: number;
    readonly hitOffset: ITerritoryConditionHitOffset;
}

export class TerritoryConditionBubbleView {
    private readonly visuals = new Map<number, ITerritoryConditionBubbleVisual>();
    private alternationVisible: boolean | null = null;
    private readonly flights: TerritoryConditionFlightView | null;
    private activeTicks = 0;
    private activeHits = 0;
    private art: ITerritoryConditionBubbleArt | null = null;

    constructor(
        private readonly parent: Node,
        private readonly prefab: Prefab | null = null,
    ) {
        this.flights = prefab ? new TerritoryConditionFlightView(parent) : null;
    }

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

    applyAlternation(showCondition: boolean): void {
        for (const visual of this.visuals.values()) {
            const active = visual.alternate ? showCondition : true;
            if (visual.node.active !== active) visual.node.active = active;
        }
        this.alternationVisible = showCondition;
    }

    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    /**
     * 某格的「解锁条件」气泡根节点（没建 / 已失效 ⇒ `null`）。
     * 与救援气泡同挂 `StationBadgeLayer`，引导光圈并集时一起取。
     */
    getBubbleNode(cellId: number): Node | null {
        const visual = this.visuals.get(cellId);
        return visual && visual.node.isValid ? visual.node : null;
    }

    get hasAnimations(): boolean {
        return this.activeTicks > 0 || this.activeHits > 0 || !!this.flights?.hasFlights;
    }

    step(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.flights?.step(step);
        if (this.activeTicks <= 0 && this.activeHits <= 0) return;
        for (const visual of this.visuals.values()) {
            if (visual.tickElapsed >= 0) this.stepTick(visual, step);
            if (visual.hitElapsed >= 0) this.stepHit(visual, step);
        }
    }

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
        if (!changed && !activated) return;
        if (changed) visual.key = key;
        if (visual.frameSprite && visual.frameSprite.spriteFrame !== art.frame) {
            visual.frameSprite.spriteFrame = art.frame;
        }
        if (visual.iconSprite && visual.iconSprite.spriteFrame !== art.icon) {
            visual.iconSprite.spriteFrame = art.icon;
        }
        if (visual.checkSprite && visual.checkSprite.spriteFrame !== art.check) {
            visual.checkSprite.spriteFrame = art.check;
        }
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
        const count = activationCells.length;
        const start = territoryConditionFlightOriginIndex(bubbleIndex, count);
        if (start < 0) return false;
        for (let i = 0; i < count; i += 1) {
            const point = layout.points.get(activationCells[(start + i) % count]);
            if (!point) continue;
            flights.play({ x: point.x, y: point.y }, visual.node,
                this.art?.icon ?? null, bubble.cellId, this.arrive);
            return true;
        }
        return false;
    }

    private readonly arrive = (cellId: number): void => {
        const visual = this.visuals.get(cellId);
        if (!visual?.pending) return;
        const bubble = visual.pending;
        visual.pending = null;
        this.startHit(visual);
        this.applyContent(visual, bubble, true);
    };

    private applyContent(
        visual: ITerritoryConditionBubbleVisual,
        bubble: ITerritoryConditionBubble,
        animate: boolean,
    ): void {
        visual.targetDone = bubble.done;
        if (animate && Number.isFinite(visual.shownValue)) {
            visual.tickFrom = visual.shownValue;
            visual.tickTo = bubble.value;
            visual.tickElapsed = 0;
            this.activeTicks += 1;
            this.writeValue(visual, visual.shownValue);
            this.setActive(visual.iconNode, true);
            this.setActive(visual.label ? visual.label.node : null, true);
            this.setActive(visual.checkNode, false);
            return;
        }
        visual.tickElapsed = -1;
        visual.shownValue = bubble.value;
        this.writeValue(visual, bubble.value);
        if (visual.label) this.resetValueScale(visual.label);
        this.setActive(visual.iconNode, !bubble.done);
        this.setActive(visual.label ? visual.label.node : null, !bubble.done);
        this.setActive(visual.checkNode, bubble.done);
    }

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

    private startHit(visual: ITerritoryConditionBubbleVisual): void {
        if (visual.hitElapsed < 0) this.activeHits += 1;
        visual.hitElapsed = 0;
        writeTerritoryConditionHitOffset(0, visual.hitOffset);
        this.writePosition(visual);
    }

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

    private destroyVisual(visual: ITerritoryConditionBubbleVisual): void {
        if (visual.tickElapsed >= 0) {
            visual.tickElapsed = -1;
            if (this.activeTicks > 0) this.activeTicks -= 1;
        }
        if (visual.hitElapsed >= 0) {
            visual.hitElapsed = -1;
            if (this.activeHits > 0) this.activeHits -= 1;
        }
        this.flights?.cancel(visual.node);
        if (visual.node.isValid) visual.node.destroy();
    }
}
