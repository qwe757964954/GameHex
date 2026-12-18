import { instantiate, Node, sp, UITransform, type Material, type Prefab } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import type { ITerritoryBossGuard } from '../model/TerritoryBossGuard';
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TERRITORY_PATROL_OUTLINE_SCALE } from '../model/TerritoryMonsterPatrol';
import { TERRITORY_PATROL_COLORS } from './TerritoryTheme';
import { ensureUiLayerRecursive, resolveIdleSkeletonClip } from './TerritoryViewUtil';

export const TERRITORY_BOSS_GUARD_SCALE_MAX = 2;

export const TERRITORY_BOSS_BUBBLE_ANCHOR = TERRITORY_MODEL_BUBBLE_ANCHOR;

const BOSS_GUARD_FACE_FILL = 0.8;

interface ITerritoryBossOutline {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
}

interface ITerritoryBossVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    outline: ITerritoryBossOutline | null;
    readonly clip: string;
    readonly monsterId: number;
    readonly prefabSize: number;
    readonly monsterSize: number;
    readonly scale: number;
    readonly height: number;
    readonly footOffset: number;
    readonly top: number;
}

export class TerritoryBossGuardView {
    private readonly visuals = new Map<number, ITerritoryBossVisual>();

    constructor(private readonly parent: Node) {}

    sync(
        layout: ITerritoryMapLayout,
        guards: readonly ITerritoryBossGuard[],
        prefabs: ReadonlyMap<number, Prefab> | undefined,
        prefabSizes: ReadonlyMap<number, number> | undefined,
        outlineMaterial: Material | null = null,
    ): void {
        const seen = new Set<number>();
        for (const guard of guards) {
            const prefab = prefabs?.get(guard.monsterId);
            if (!prefab) continue;
            const prefabSize = prefabSizes?.get(guard.monsterId) ?? 1;
            const sizeScale = bossGuardSizeScale(guard.monsterSize);
            const point = layout.points.get(guard.cellId);
            if (!point) continue;
            seen.add(guard.cellId);
            let visual = this.visuals.get(guard.cellId);
            if (visual && (visual.monsterId !== guard.monsterId
                || visual.prefabSize !== prefabSize || visual.monsterSize !== sizeScale)) {
                this.destroyVisual(visual);
                this.visuals.delete(guard.cellId);
                visual = undefined;
            }
            if (!visual) {
                visual = this.createVisual(guard, prefab, prefabSize, sizeScale);
                if (!visual) continue;
                this.visuals.set(guard.cellId, visual);
            }
            if (!visual.outline) {
                visual.outline = this.attachOutline(visual.node, prefab, outlineMaterial, visual.clip);
            }
            visual.node.setPosition(point.x, point.y + HEX_GRID_CONTENT_LIFT, 0);
        }
        for (const [cellId, visual] of this.visuals) {
            if (seen.has(cellId)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(cellId);
        }
    }

    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    heightOf(cellId: number): number {
        return this.visuals.get(cellId)?.height ?? 0;
    }

    topOf(cellId: number): number {
        return this.visuals.get(cellId)?.top ?? 0;
    }

    footOffsetOf(cellId: number): number | null {
        const visual = this.visuals.get(cellId);
        if (!visual) return null;
        return HEX_GRID_CONTENT_LIFT + visual.footOffset;
    }

    modelTopAnchor(cellId: number): { readonly x: number; readonly y: number } | null {
        const visual = this.visuals.get(cellId);
        if (!visual || visual.node.isValid === false) return null;
        const position = visual.node.position;
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
        return { x: position.x, y: position.y + visual.top };
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

    private createVisual(
        guard: ITerritoryBossGuard, prefab: Prefab, prefabSize: number, sizeScale: number,
    ): ITerritoryBossVisual | null {
        const node = instantiate(prefab);
        const skeleton = node.getComponentInChildren(sp.Skeleton);
        if (!skeleton || !skeleton.skeletonData) {
            node.destroy();
            console.warn(`[Territory] BOSS 形象 ${guard.monsterId} 缺少骨骼，这一格保留建筑样式`);
            return null;
        }
        const runtime = skeleton.skeletonData.getRuntimeData(true);
        if (!runtime || !(runtime.height > 0)) {
            node.destroy();
            console.warn(`[Territory] BOSS 形象 ${guard.monsterId} 骨架尺寸无效，这一格保留建筑样式`);
            return null;
        }
        ensureUiLayerRecursive(node, this.parent.layer, UITransform);
        node.setParent(this.parent);
        const scale = HEX_GRID_FACE_HEIGHT * BOSS_GUARD_FACE_FILL / runtime.height * prefabSize * sizeScale;
        node.setScale(scale, scale, 1);
        const clip = resolveIdleSkeletonClip(skeleton);
        if (clip) skeleton.setAnimation(0, clip, true);
        skeleton.color = TERRITORY_PATROL_COLORS.dim;
        const height = HEX_GRID_FACE_HEIGHT * BOSS_GUARD_FACE_FILL * prefabSize * sizeScale;
        return {
            node, skeleton, outline: null, clip,
            monsterId: guard.monsterId, prefabSize, monsterSize: sizeScale, scale,
            height,
            footOffset: (Number.isFinite(runtime.y) ? runtime.y : 0) * scale,
            top: this.measureTop(node, runtime, scale, height),
        };
    }

    private attachOutline(
        node: Node, prefab: Prefab, material: Material | null, clip: string,
    ): ITerritoryBossOutline | null {
        if (!material) return null;
        const copy = instantiate(prefab);
        const skeleton = copy.getComponentInChildren(sp.Skeleton);
        if (!skeleton) {
            copy.destroy();
            return null;
        }
        ensureUiLayerRecursive(copy, this.parent.layer, UITransform);
        copy.setParent(node);
        copy.setSiblingIndex(0);
        copy.setPosition(0, 0, 0);
        copy.setScale(TERRITORY_PATROL_OUTLINE_SCALE, TERRITORY_PATROL_OUTLINE_SCALE, 1);
        skeleton.customMaterial = material;
        skeleton.premultipliedAlpha = true;
        skeleton.color = TERRITORY_PATROL_COLORS.edge;
        if (clip) skeleton.setAnimation(0, clip, true);
        return { node: copy, skeleton };
    }

    private measureTop(
        node: Node,
        runtime: { readonly y: number; readonly height: number },
        scale: number,
        height: number,
    ): number {
        const anchor = typeof node.getChildByName === 'function'
            ? node.getChildByName(TERRITORY_BOSS_BUBBLE_ANCHOR) : null;
        const anchorY = anchor ? anchor.position.y : 0;
        if (Number.isFinite(anchorY) && anchorY > 0) return anchorY * scale;
        return bossGuardVisibleTop(runtime, scale * TERRITORY_PATROL_OUTLINE_SCALE, height / 2);
    }

    private destroyVisual(visual: ITerritoryBossVisual): void {
        if (visual.outline?.skeleton && visual.outline.skeleton.isValid !== false) {
            visual.outline.skeleton.customMaterial = null;
        }
        if (visual.node.isValid) visual.node.destroy();
    }
}

export function bossGuardSizeScale(monsterSize: number | null | undefined): number {
    const size = Number(monsterSize);
    if (!Number.isFinite(size) || size <= 1) return 1;
    return Math.min(TERRITORY_BOSS_GUARD_SCALE_MAX, size);
}

export function bossGuardVisibleTop(
    box: { readonly y: number; readonly height: number } | null | undefined,
    scale: number,
    fallback: number,
): number {
    if (!box || !(box.height > 0)) return fallback;
    const top = (box.y + box.height) * scale;
    return Number.isFinite(top) && top > 0 ? top : fallback;
}
