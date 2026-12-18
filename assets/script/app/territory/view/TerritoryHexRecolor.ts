import { type Node, type SpriteFrame } from 'cc';
import { TerritoryHexItem } from './TerritoryHexItem';
import {
    TERRITORY_HEX_RECOLOR_SECONDS,
    territoryHexRecolorFrame,
} from './TerritoryHexRecolorCurve';
import { stepActiveItems } from './TerritoryViewUtil';

interface ITerritoryHexRecolorActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    readonly toFrame: SpriteFrame;
    elapsed: number;
}

export class TerritoryHexRecolor {
    private readonly actives: ITerritoryHexRecolorActive[] = [];

    isPlaying(node: Node): boolean {
        for (const active of this.actives) {
            if (active.node === node) return true;
        }
        return false;
    }

    get playingCount(): number {
        return this.actives.length;
    }

    play(
        node: Node,
        from: SpriteFrame | null,
        to: SpriteFrame | null,
        delay = 0,
        itemOverride: TerritoryHexItem | null = null,
    ): boolean {
        if (!node || !node.isValid || this.isPlaying(node)) return false;
        if (!from || !to) return false;
        const item = itemOverride ?? node.getComponent(TerritoryHexItem);
        if (!item || !item.prepareRecolor(from, to)) return false;
        const active: ITerritoryHexRecolorActive = {
            node,
            item,
            toFrame: to,
            elapsed: -(Number.isFinite(delay) && delay > 0 ? delay : 0),
        };
        this.actives.push(active);
        this.apply(active, 0);
        return true;
    }

    hideGround(node: Node, itemOverride: TerritoryHexItem | null = null): void {
        const item = itemOverride ?? (node?.isValid ? node.getComponent(TerritoryHexItem) : null);
        item?.setGroundVisible(false);
    }

    stop(node: Node): void {
        for (let index = this.actives.length - 1; index >= 0; index -= 1) {
            const active = this.actives[index];
            if (active.node !== node) continue;
            this.settle(active);
            this.actives.splice(index, 1);
        }
    }

    reset(): void {
        for (const active of this.actives) this.settle(active);
        this.actives.length = 0;
    }

    step(dt: number): boolean {
        return stepActiveItems(
            this.actives,
            dt,
            () => TERRITORY_HEX_RECOLOR_SECONDS,
            (active, elapsed) => this.apply(active, elapsed),
            (active) => this.settle(active),
        );
    }

    private apply(active: ITerritoryHexRecolorActive, seconds: number): void {
        const frame = territoryHexRecolorFrame(seconds);
        active.item.applyRecolorFrame(frame.outScale, frame.outOpacity, frame.inScale, frame.inOpacity);
    }

    private settle(active: ITerritoryHexRecolorActive): void {
        active.item.settleRecolor(active.toFrame);
    }
}
