import { instantiate, Node, Prefab, type SpriteFrame } from 'cc';
import type { ITerritoryMapPoint } from '../model/TerritoryMapLayout';
import { TerritoryHexItem } from './TerritoryHexItem';

const TERRITORY_HEX_POOL_MAX = 400;
const TERRITORY_HEX_POOL_NODE = 'HexPool';

export interface IHexGridPoolReleaseHooks {
    isFlipPlaying(node: Node): boolean;
    resetFlip(): void;
    stopRecolor(node: Node): void;
    stopSpawn(node: Node): void;
}

/** 六边格节点池与组件索引协作者：只管池化与布局排布，单格渲染与复位全部委托给 `TerritoryHexItem`。 */
export class TerritoryHexGridPool {
    nodes = new Map<number, Node>();
    readonly items = new WeakMap<Node, TerritoryHexItem>();
    readonly pool: TerritoryHexItem[] = [];
    poolRoot: Node | null = null;

    get(cellId: number): Node | undefined {
        return this.nodes.get(cellId);
    }

    itemOf(node: Node): TerritoryHexItem | null {
        const cached = this.items.get(node);
        if (cached) return cached;
        const resolved = node.getComponent(TerritoryHexItem);
        if (resolved) this.items.set(node, resolved);
        return resolved ?? null;
    }

    groundFrameOf(node: Node): SpriteFrame | null {
        return this.itemOf(node)?.groundFrame ?? null;
    }

    cellIds(): readonly number[] {
        return Array.from(this.nodes.keys());
    }

    clearReferences(): void {
        this.pool.length = 0;
        this.poolRoot = null;
    }

    syncLayout(
        gridLayer: Node,
        hexPrefab: Prefab | null,
        points: ReadonlyMap<number, ITerritoryMapPoint>,
        paintOrder: readonly number[],
        hooks: IHexGridPoolReleaseHooks,
        onRemoved?: (cellId: number) => void,
    ): Set<number> {
        const seen = new Set<number>();
        for (const cellId of points.keys()) seen.add(cellId);
        // 先回收再创建，保证换章节点可当帧复用进池。
        for (const [cellId, node] of this.nodes) {
            if (seen.has(cellId)) continue;
            this.nodes.delete(cellId);
            this.releaseHexNode(node, gridLayer, hooks);
            onRemoved?.(cellId);
        }
        for (const [cellId, point] of points) {
            const node = this.nodes.get(cellId) ?? this.createHex(cellId, gridLayer, hexPrefab);
            node.setPosition(point.x, point.y, 0);
        }
        let paintIndex = 0;
        for (const cellId of paintOrder) {
            const node = this.nodes.get(cellId);
            if (node) node.setSiblingIndex(paintIndex++);
        }
        return seen;
    }

    createHex(cellId: number, gridLayer: Node, hexPrefab: Prefab | null): Node {
        const item = this.acquireHexItem(gridLayer, hexPrefab);
        item.prepareForCell(cellId, gridLayer);
        this.nodes.set(cellId, item.node);
        return item.node;
    }

    applyTileFrame(node: Node, frame: SpriteFrame | null): void {
        this.itemOf(node)?.applyGroundFrame(frame);
    }

    applyHexFrame(cellId: number, frame: SpriteFrame | null): void {
        const hex = this.nodes.get(cellId);
        if (!hex) return;
        this.itemOf(hex)?.applyBorderFrame(frame);
    }

    private acquireHexItem(gridLayer: Node, hexPrefab: Prefab | null): TerritoryHexItem {
        const pooled = this.pool.pop() ?? null;
        return pooled ?? this.instantiateHexItem(gridLayer, hexPrefab);
    }

    private instantiateHexItem(gridLayer: Node, hexPrefab: Prefab | null): TerritoryHexItem {
        if (!hexPrefab) {
            const fallback = TerritoryHexItem.createFallback(gridLayer.layer);
            this.items.set(fallback.node, fallback);
            return fallback;
        }
        const node = instantiate(hexPrefab);
        const item = node.getComponent(TerritoryHexItem);
        if (!item) {
            node.destroy();
            throw new Error('[TerritoryHexGridPool] hexPrefab 缺少 TerritoryHexItem 组件');
        }
        item.applyLayer(gridLayer.layer);
        this.items.set(node, item);
        return item;
    }

    private releaseHexNode(node: Node, gridLayer: Node, hooks: IHexGridPoolReleaseHooks): void {
        if (!node.isValid) return;
        hooks.stopRecolor(node);
        hooks.stopSpawn(node);
        if (hooks.isFlipPlaying(node)) hooks.resetFlip();
        const item = this.itemOf(node);
        if (!item || this.pool.length >= TERRITORY_HEX_POOL_MAX) {
            node.destroy();
            return;
        }
        item.recycleToPool(this.ensurePoolRoot(gridLayer));
        this.pool.push(item);
    }

    private ensurePoolRoot(gridLayer: Node): Node {
        if (this.poolRoot?.isValid) return this.poolRoot;
        const root = new Node(TERRITORY_HEX_POOL_NODE);
        root.layer = gridLayer.layer;
        root.active = false;
        root.setParent(gridLayer);
        this.poolRoot = root;
        return root;
    }
}
