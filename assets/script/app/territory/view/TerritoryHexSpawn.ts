import { type Node } from 'cc';
import { TerritoryHexItem } from './TerritoryHexItem';
import {
    TERRITORY_HEX_SPAWN_TIMING,
    territoryHexSpawnFrame,
    type ITerritoryHexSpawnTiming,
} from './TerritoryHexSpawnCurve';
import { stepActiveItems } from './TerritoryViewUtil';

interface ITerritoryHexSpawnActive {
    readonly node: Node;
    readonly item: TerritoryHexItem;
    readonly timing: ITerritoryHexSpawnTiming;
    elapsed: number;
    lastOpacity: number;
    readonly onFrame: ((opacity: number) => void) | null;
}

export class TerritoryHexSpawn {
    private readonly actives: ITerritoryHexSpawnActive[] = [];

    isPlaying(node: Node): boolean {
        for (const active of this.actives) {
            if (active.node === node) return true;
        }
        return false;
    }

    get playingCount(): number {
        return this.actives.length;
    }

    remainingSeconds(): number {
        let remaining = 0;
        for (const active of this.actives) {
            const left = active.timing.seconds - active.elapsed;
            if (left > remaining) remaining = left;
        }
        return remaining;
    }

    play(
        node: Node,
        delay = 0,
        onFrame: ((opacity: number) => void) | null = null,
        timing: ITerritoryHexSpawnTiming = TERRITORY_HEX_SPAWN_TIMING,
        itemOverride: TerritoryHexItem | null = null,
    ): boolean {
        if (!node || !node.isValid || this.isPlaying(node)) return false;
        const item = itemOverride ?? node.getComponent(TerritoryHexItem);
        if (!item) return false;
        const active: ITerritoryHexSpawnActive = {
            node,
            item,
            timing: timing?.seconds > 0 ? timing : TERRITORY_HEX_SPAWN_TIMING,
            elapsed: -(Number.isFinite(delay) && delay > 0 ? delay : 0),
            lastOpacity: 0,
            onFrame,
        };
        this.actives.push(active);
        this.apply(active, 0);
        return true;
    }

    opacityOf(node: Node): number | null {
        for (const active of this.actives) {
            if (active.node === node) return active.lastOpacity;
        }
        return null;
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
            (active) => active.timing.seconds,
            (active, elapsed) => this.apply(active, elapsed),
            (active) => this.settle(active),
        );
    }

    private apply(active: ITerritoryHexSpawnActive, seconds: number): void {
        const frame = territoryHexSpawnFrame(seconds, active.timing);
        active.lastOpacity = frame.opacity;
        active.item.applySpawnVisual(frame.scale, frame.opacity);
        active.onFrame?.(frame.opacity);
    }

    private settle(active: ITerritoryHexSpawnActive): void {
        active.lastOpacity = 1;
        active.item.resetSpawnVisual();
        active.onFrame?.(1);
    }
}
