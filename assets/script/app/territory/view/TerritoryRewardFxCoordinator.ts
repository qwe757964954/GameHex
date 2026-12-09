import { instantiate, Node, Prefab, UITransform, Vec3 } from 'cc';
import {
    TerritoryHeroFlight,
    type ITerritoryHeroFlightEntry,
    type ITerritoryHeroFlightPoint,
} from './TerritoryHeroFlight';

const TERRITORY_REWARD_FX_NODE = 'TerritoryRewardFx';

export interface IChestHeroFlightBatch {
    readonly cellId: number;
    readonly entries: readonly ITerritoryHeroFlightEntry[];
}

/** 领地奖励飞行协作者：管理顶层奖励宿主、英雄图标对象池与固定宝箱改道批次。 */
export class TerritoryRewardFxCoordinator {
    host: Node | null = null;
    hostTransform: UITransform | null = null;
    ownedLayer: Node | null = null;
    target: ITerritoryHeroFlightPoint | null = null;
    landedHandler: (() => void) | null = null;
    activeFlights: TerritoryHeroFlight[] = [];
    flightPool: TerritoryHeroFlight[] = [];
    pendingChestFlight: IChestHeroFlightBatch | null = null;

    mountLayer(root: Node | null): Node | null {
        if (this.host?.isValid) return this.host;
        if (!root?.isValid) return null;
        const node = new Node(TERRITORY_REWARD_FX_NODE);
        node.layer = root.layer;
        const size = root.getComponent(UITransform)?.contentSize;
        const transform = node.addComponent(UITransform);
        transform.setContentSize(size?.width ?? 720, size?.height ?? 1280);
        node.setParent(root);
        node.setSiblingIndex(root.children.length - 1);
        this.ownedLayer = node;
        this.hostTransform = transform;
        this.setHost(node, transform);
        return node;
    }

    disposeLayer(): void {
        const owned = this.ownedLayer;
        this.setHost(null);
        if (owned?.isValid) owned.destroy();
        this.ownedLayer = null;
        this.hostTransform = null;
    }

    setHost(host: Node | null, transform: UITransform | null = null): void {
        const next = host?.isValid ? host : null;
        if (this.host === next) return;
        this.host = next;
        this.hostTransform = next ? (transform ?? next.getComponent(UITransform)) : null;
        this.reset();
        for (const flight of this.flightPool) {
            if (flight.isValid !== false && flight.node?.isValid) flight.node.destroy();
        }
        this.flightPool.length = 0;
        this.target = null;
    }

    layer(fallbackOverlay: () => Node): Node {
        return this.host?.isValid ? this.host : fallbackOverlay();
    }

    resolveTransform(host: Node, overlayHost: Node | null, overlayTransform: UITransform | null): UITransform | null {
        if (host === overlayHost) return overlayTransform;
        if (host === this.host) return this.hostTransform;
        return host.getComponent(UITransform);
    }

    setTargetWorld(
        world: Vec3 | null,
        resolveLayer: () => Node,
        resolveHostTransform: (host: Node) => UITransform | null,
    ): void {
        if (!world) {
            this.target = null;
            return;
        }
        const host = resolveLayer();
        const transform = resolveHostTransform(host);
        if (!transform || transform.isValid === false) {
            this.target = null;
            return;
        }
        const local = transform.convertToNodeSpaceAR(world, new Vec3());
        this.target = { x: local.x, y: local.y };
    }

    armChestFlight(cellId: number, entries: readonly ITerritoryHeroFlightEntry[]): void {
        this.pendingChestFlight = Number.isFinite(cellId) && cellId >= 0 && entries.length > 0
            ? { cellId, entries }
            : null;
    }

    clearPendingChestFlight(): void {
        this.pendingChestFlight = null;
    }

    takePendingChestFlight(): IChestHeroFlightBatch | null {
        const pending = this.pendingChestFlight;
        this.pendingChestFlight = null;
        return pending;
    }

    playHeroFlight(
        cellId: number,
        entries: readonly ITerritoryHeroFlightEntry[],
        resolveLayer: () => Node,
        resolveOrigin: (cellId: number, host: Node) => Vec3 | null,
        acquireFlight: (host: Node) => TerritoryHeroFlight,
    ): boolean {
        if (!entries.length || !this.target) return false;
        const host = resolveLayer();
        const origin = resolveOrigin(cellId, host);
        if (!origin) return false;
        return acquireFlight(host).play(
            { x: origin.x, y: origin.y },
            this.target,
            entries,
            this.landedHandler,
        );
    }

    launchChestFlight(
        playFlight: (cellId: number, entries: readonly ITerritoryHeroFlightEntry[]) => boolean,
    ): void {
        const pending = this.takePendingChestFlight();
        if (!pending) return;
        playFlight(pending.cellId, pending.entries);
    }

    acquireFlight(layer: Node, prefab: Prefab | null): TerritoryHeroFlight {
        const reused = this.flightPool.pop();
        if (reused) {
            this.activeFlights.push(reused);
            return reused;
        }
        const root = instantiate(prefab);
        root.layer = layer.layer;
        root.setParent(layer);
        const flight = root.getComponent(TerritoryHeroFlight);
        this.activeFlights.push(flight);
        return flight;
    }

    step(dt: number): void {
        if (this.activeFlights.length === 0) return;
        for (let index = this.activeFlights.length - 1; index >= 0; index -= 1) {
            const flight = this.activeFlights[index];
            if (flight.step(dt)) continue;
            this.activeFlights.splice(index, 1);
            this.flightPool.push(flight);
        }
    }

    reset(): void {
        for (const flight of this.activeFlights) {
            if (flight.isValid !== false) flight.stop();
            this.flightPool.push(flight);
        }
        this.activeFlights.length = 0;
        this.pendingChestFlight = null;
    }
}
