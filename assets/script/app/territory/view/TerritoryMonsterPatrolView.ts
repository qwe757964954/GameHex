import { Color, instantiate, Node, Prefab, sp, UITransform, type Material, type SpriteFrame } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../../../core/hex/HexGridLayout';
import {
    TERRITORY_MONSTER_PATROL_STEP_MS,
    TERRITORY_PATROL_OUTLINE_SCALE,
    type ITerritoryMonsterPatrol,
} from '../model/TerritoryMonsterPatrol';
import {
    territoryMonsterBubbleLift,
    territoryMonsterBubblePhaseSeconds,
    territoryMonsterBubbleVisible,
    TERRITORY_MONSTER_BUBBLE_HEAD_RATIO,
} from '../model/TerritoryMonsterBubble';
import { TERRITORY_TEXTS } from '../model/TerritoryTexts';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import { TERRITORY_PATROL_COLORS } from './TerritoryTheme';
import { TerritoryMonsterBubbleView } from './TerritoryMonsterBubbleView';
import { ensureUiLayerRecursive } from './TerritoryViewUtil';

const PATROL_DIM = TERRITORY_PATROL_COLORS.dim;
const PATROL_EDGE = TERRITORY_PATROL_COLORS.edge;

interface ITerritoryPatrolOutline {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
}

interface ITerritoryPatrolBubble {
    readonly node: Node;
    readonly view: TerritoryMonsterBubbleView;
    readonly startedAt: number;
}

interface ITerritoryPatrolVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    readonly originalData: sp.SkeletonData;
    readonly outline: ITerritoryPatrolOutline | null;
    bubble: ITerritoryPatrolBubble | null;
    readonly bubbleLift: number;
    cleared: boolean;
    readonly monsterId: number;
    readonly prefabSize: number;
    scale: number;
    footOffset: number;
    readonly route: readonly number[];
    readonly startedAt: number;
}

export interface ITerritoryPatrolRenderOptions {
    readonly redSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    readonly outlineMaterial?: Material | null;
    readonly prefabSizes?: ReadonlyMap<number, number>;
    readonly clearedCells?: ReadonlySet<number>;
    readonly bubbleFrame?: SpriteFrame | null;
}

export class TerritoryMonsterPatrolView {
    private readonly visuals = new Map<number, ITerritoryPatrolVisual>();
    private map: object | null = null;
    private layout: ITerritoryMapLayout | null = null;
    private bubbleFrame: SpriteFrame | null = null;

    constructor(
        private readonly parent: Node,
        private readonly bubbleLayer: Node = parent,
        private readonly bubblePrefab: Prefab | null = null,
    ) {}

    sync(map: object, layout: ITerritoryMapLayout, patrols: readonly ITerritoryMonsterPatrol[],
        prefabs: ReadonlyMap<number, Prefab>, now: number,
        options: ITerritoryPatrolRenderOptions = {}): void {
        if (this.map !== map) this.clear();
        this.map = map;
        this.layout = layout;
        const clearedCells = options.clearedCells;
        const material = options.outlineMaterial ?? null;
        const prefabSizes = options.prefabSizes;
        const nextBubbleFrame = options.bubbleFrame ?? null;
        if (this.bubbleFrame !== nextBubbleFrame) {
            this.bubbleFrame = nextBubbleFrame;
            this.destroyBubbles();
        }
        const seen = new Set<number>();
        for (const patrol of patrols) {
            seen.add(patrol.cellId);
            const cleared = clearedCells?.has(patrol.cellId) ?? false;
            const redData = options.redSkeletons?.get(patrol.monsterId) ?? null;
            const prefabSize = prefabSizes?.get(patrol.monsterId) ?? 1;
            let visual = this.visuals.get(patrol.cellId);
            if (visual && (visual.monsterId !== patrol.monsterId || visual.prefabSize !== prefabSize)) {
                this.destroyVisual(visual);
                this.visuals.delete(patrol.cellId);
                visual = undefined;
            }
            if (!visual) {
                const prefab = prefabs.get(patrol.monsterId);
                if (!prefab) continue;
                const node = instantiate(prefab);
                const skeleton = node.getComponentInChildren(sp.Skeleton);
                if (!skeleton || !skeleton.skeletonData) {
                    node.destroy();
                    throw new Error(`[Territory] 巡逻野怪 ${patrol.monsterId} 缺少骨骼`);
                }
                const originalData = skeleton.skeletonData;
                if (!cleared && redData) skeleton.skeletonData = redData;
                const runtime = skeleton.skeletonData.getRuntimeData(true);
                let hasIdle = false;
                let hasMove = false;
                if (runtime && runtime.animations) {
                    for (let i = 0; i < runtime.animations.length; i++) {
                        const name = runtime.animations[i].name;
                        if (name === 'idle') hasIdle = true;
                        else if (name === 'move') hasMove = true;
                    }
                }
                if (!(runtime.height > 0) || !hasIdle || !hasMove) {
                    node.destroy();
                    throw new Error(`[Territory] 巡逻野怪 ${patrol.monsterId} 缺少 idle/move 动画或有效尺寸`);
                }
                ensureUiLayerRecursive(node, this.parent.layer, UITransform);
                node.setParent(this.parent);
                const scale = HEX_GRID_FACE_HEIGHT * 0.8 / runtime.height * prefabSize;
                const clip = patrol.route.length > 1 ? 'move' : 'idle';
                skeleton.setAnimation(0, clip, true);
                visual = {
                    node, skeleton, originalData, monsterId: patrol.monsterId, prefabSize, scale,
                    outline: this.attachOutline(node, prefab, material, clip, redData),
                    bubble: null,
                    bubbleLift: territoryMonsterBubbleLift(HEX_GRID_FACE_HEIGHT * 0.8 * prefabSize),
                    footOffset: (Number.isFinite(runtime.y) ? runtime.y : 0) * scale,
                    cleared: false,
                    route: patrol.route, startedAt: now,
                };
                this.visuals.set(patrol.cellId, visual);
            }
            if (!visual.bubble && this.bubbleFrame) {
                visual.bubble = this.createBubble(now, patrol.cellId, patrol.monsterId);
            }
            this.applyLook(visual, cleared, redData);
        }
        for (const [id, visual] of this.visuals) {
            if (seen.has(id)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(id);
        }
        this.step(now);
    }

    private createBubble(now: number, cellId: number, monsterId: number): ITerritoryPatrolBubble | null {
        const frame = this.bubbleFrame;
        const prefab = this.bubblePrefab;
        if (!frame || !prefab) return null;
        const node = instantiate(prefab);
        const view = node.getComponent(TerritoryMonsterBubbleView);
        if (!view) {
            node.destroy();
            return null;
        }
        node.layer = this.bubbleLayer.layer;
        node.setParent(this.bubbleLayer);
        view.render(TERRITORY_TEXTS.monsterTaunt, frame);
        const phaseMs = territoryMonsterBubblePhaseSeconds(cellId, monsterId) * 1000;
        return { node, view, startedAt: now - phaseMs };
    }

    private attachOutline(
        node: Node, prefab: Prefab, material: Material | null, clip: string, redData: sp.SkeletonData | null,
    ): ITerritoryPatrolOutline | null {
        if (!material) return null;
        const copy = instantiate(prefab);
        const skeleton = copy.getComponentInChildren(sp.Skeleton);
        if (!skeleton) {
            copy.destroy();
            return null;
        }
        if (redData) skeleton.skeletonData = redData;
        ensureUiLayerRecursive(copy, this.parent.layer, UITransform);
        copy.setParent(node);
        copy.setSiblingIndex(0);
        copy.setPosition(0, 0, 0);
        copy.setScale(TERRITORY_PATROL_OUTLINE_SCALE, TERRITORY_PATROL_OUTLINE_SCALE, 1);
        skeleton.customMaterial = material;
        skeleton.premultipliedAlpha = true;
        skeleton.color = PATROL_EDGE;
        skeleton.setAnimation(0, clip, true);
        return { node: copy, skeleton };
    }

    private applyLook(visual: ITerritoryPatrolVisual, cleared: boolean, redData: sp.SkeletonData | null): void {
        const data = cleared || !redData ? visual.originalData : redData;
        const skeleton = visual.skeleton;
        if (skeleton.skeletonData !== data) {
            const time = skeleton.getCurrent(0)?.trackTime ?? 0;
            skeleton.skeletonData = data;
            const runtime = data.getRuntimeData(true);
            visual.scale = HEX_GRID_FACE_HEIGHT * 0.8 / runtime.height * visual.prefabSize;
            visual.footOffset = (Number.isFinite(runtime.y) ? runtime.y : 0) * visual.scale;
            const entry = skeleton.setAnimation(0, visual.route.length > 1 ? 'move' : 'idle', true);
            if (entry) entry.trackTime = time;
        }
        skeleton.color = cleared || redData ? Color.WHITE : PATROL_DIM;
        if (visual.outline) visual.outline.node.active = !cleared;
        visual.cleared = cleared;
    }

    private destroyVisual(visual: ITerritoryPatrolVisual): void {
        if (visual.outline?.skeleton && visual.outline.skeleton.isValid !== false) {
            visual.outline.skeleton.customMaterial = null;
        }
        if (visual.node.isValid) visual.node.destroy();
        const bubble = visual.bubble;
        if (bubble && bubble.node.isValid) bubble.node.destroy();
        visual.bubble = null;
    }

    private destroyBubbles(): void {
        for (const visual of this.visuals.values()) {
            const bubble = visual.bubble;
            if (bubble && bubble.node.isValid) bubble.node.destroy();
            visual.bubble = null;
        }
    }

    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    footOffsetOf(cellId: number): number | null {
        const visual = this.visuals.get(cellId);
        if (!visual) return null;
        return HEX_GRID_CONTENT_LIFT + visual.footOffset;
    }

    modelTopAnchor(cellId: number): { readonly x: number; readonly y: number } | null {
        let visual = this.visuals.get(cellId);
        if (!visual) {
            for (const candidate of this.visuals.values()) {
                if (candidate.route.includes(cellId)) {
                    visual = candidate;
                    break;
                }
            }
        }
        if (!visual || visual.node.isValid === false) return null;
        const position = visual.node.position;
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
        const bodyHeight = HEX_GRID_FACE_HEIGHT * 0.8 * visual.prefabSize;
        return { x: position.x, y: position.y + bodyHeight * TERRITORY_MONSTER_BUBBLE_HEAD_RATIO };
    }

    step(now: number): void {
        if (this.visuals.size === 0 || !this.layout) return;
        for (const visual of this.visuals.values()) {
            if (visual.route.length === 0) continue;
            const elapsed = Math.max(0, now - visual.startedAt);
            const index = Math.floor(elapsed / TERRITORY_MONSTER_PATROL_STEP_MS) % visual.route.length;
            const from = this.layout.points.get(visual.route[index]);
            const to = this.layout.points.get(visual.route[(index + 1) % visual.route.length]);
            if (!from || !to) continue;
            const progress = elapsed % TERRITORY_MONSTER_PATROL_STEP_MS / TERRITORY_MONSTER_PATROL_STEP_MS;
            const x = from.x + (to.x - from.x) * progress;
            const y = from.y + (to.y - from.y) * progress + HEX_GRID_CONTENT_LIFT;
            visual.node.setPosition(x, y, 0);
            visual.node.setScale(to.x < from.x ? -visual.scale : visual.scale, visual.scale, visual.scale);
            if (visual.bubble) {
                visual.bubble.view.setPosition(x, y + visual.bubbleLift);
                visual.bubble.view.setVisible(!visual.cleared
                    && territoryMonsterBubbleVisible((now - visual.bubble.startedAt) / 1000));
            }
            const outline = visual.outline;
            if (!outline || !outline.node.active) continue;
            const mainEntry = visual.skeleton.getCurrent?.(0);
            const copyEntry = outline.skeleton.getCurrent?.(0);
            if (mainEntry && copyEntry) copyEntry.trackTime = mainEntry.trackTime;
        }
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
        this.map = null;
        this.layout = null;
    }
}
