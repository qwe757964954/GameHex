import { instantiate, Node, sp, UITransform, type Prefab } from 'cc';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT, HEX_GRID_IMAGE_WIDTH } from '../../../core/hex/HexGridLayout';
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
import {
    TERRITORY_RESCUE_HERO_POP_SECONDS,
    territoryRescueHeroPopScale,
} from '../model/TerritoryChestRescueHero';
import type { ITerritoryMapLayout } from '../model/TerritoryMapLayout';
import {
    createTerritoryCardIdleAttackState,
    stepTerritoryCardIdleAttack,
    territoryCardAttackSecondsOf,
    type ITerritoryCardIdleAttackState,
} from '../model/TerritoryCardIdleAttack';
import { bossGuardVisibleTop } from './TerritoryBossGuardView';
import {
    ensureUiLayerRecursive,
    resolveAttackSkeletonClip,
    resolveIdleSkeletonClip,
    resolveMoveSkeletonClip,
    skeletonClipSeconds,
} from './TerritoryViewUtil';

const RESCUE_HERO_FACE_FILL = 0.8;

const TERRITORY_RESCUE_HERO_OFFSET_X = HEX_GRID_IMAGE_WIDTH * 0.24;

export const TERRITORY_RESCUE_HERO_MOVE_SPEED = 50;

export interface ITerritoryRescueHeroVisualInput {
    readonly cellId: number;
    readonly cardId: number;
    readonly rescueCellId?: number;
    /**
     * 只播待机循环（持续呼吸），不切 10s 一次的普通攻击段。
     * 2026-12-22：起始格（367）的篮球少年模型用；救援主角 / 预告格卡牌形象不传。
     */
    readonly idleOnly?: boolean;
    /** 在 `prefabSize` 之上再乘的显示倍率（默认 1；起始格装饰模型传 `TERRITORY_START_MODEL_SCALE`）。 */
    readonly modelScale?: number;
}

interface ITerritoryRescueHeroVisual {
    readonly node: Node;
    readonly skeleton: sp.Skeleton;
    readonly cardId: number;
    readonly prefabSize: number;
    readonly modelScale: number;
    readonly scale: number;
    readonly height: number;
    readonly top: number;
    readonly idleClip: string;
    readonly attackClip: string;
    readonly idleOnly: boolean;
    readonly moveClip: string;
    readonly attackSeconds: number;
    readonly anim: ITerritoryCardIdleAttackState;
    readonly rescueCellId: number;
    targetCellId: number;
    x: number;
    y: number;
    destX: number;
    destY: number;
    waitingMove: boolean;
    moving: boolean;
    popElapsed: number;
    popping: boolean;
}

export class TerritoryChestRescueHeroView {
    private readonly visuals = new Map<number, ITerritoryRescueHeroVisual>();
    private popSettled: ((cellId: number) => void) | null = null;
    private canStartMove: ((cellId: number) => boolean) | null = null;

    constructor(
        private readonly parent: Node,
        private readonly offsetX = TERRITORY_RESCUE_HERO_OFFSET_X,
    ) {}

    setPopSettledHandler(handler: ((cellId: number) => void) | null): void {
        this.popSettled = handler;
    }

    sync(
        layout: ITerritoryMapLayout,
        heroes: readonly ITerritoryRescueHeroVisualInput[],
        prefabs: ReadonlyMap<number, Prefab> | undefined,
        prefabSizes: ReadonlyMap<number, number> | undefined,
        canStartMove?: (cellId: number) => boolean,
    ): void {
        this.canStartMove = canStartMove ?? null;
        const seen = new Set<number>();
        for (const hero of heroes) {
            const prefab = prefabs?.get(hero.cardId);
            if (!prefab) continue;
            const prefabSize = prefabSizes?.get(hero.cardId) ?? 1;
            const point = layout.points.get(hero.cellId);
            if (!point) continue;
            const rescueCellId = hero.rescueCellId ?? 0;
            const key = rescueCellId > 0 ? rescueCellId : hero.cellId;
            seen.add(key);
            const destX = point.x + this.offsetX;
            const destY = point.y + HEX_GRID_CONTENT_LIFT;
            let visual = this.visuals.get(key);
            if (visual && (visual.cardId !== hero.cardId || visual.prefabSize !== prefabSize
                || visual.idleOnly !== (hero.idleOnly === true)
                || visual.modelScale !== (hero.modelScale ?? 1))) {
                this.destroyVisual(visual);
                this.visuals.delete(key);
                visual = undefined;
            }
            if (!visual) {
                visual = this.createVisual(hero, prefab, prefabSize, key, hero.cellId, destX, destY);
                if (!visual) continue;
                this.visuals.set(key, visual);
                continue;
            }
            const targetChanged = visual.targetCellId !== hero.cellId;
            visual.targetCellId = hero.cellId;
            visual.destX = destX;
            visual.destY = destY;
            if (targetChanged) {
                if (!visual.moving) visual.waitingMove = true;
                continue;
            }
            if (visual.moving || visual.waitingMove) continue;
            visual.x = destX;
            visual.y = destY;
            visual.node.setPosition(destX, destY, 0);
        }
        for (const [key, visual] of this.visuals) {
            if (seen.has(key)) continue;
            this.destroyVisual(visual);
            this.visuals.delete(key);
        }
        for (const visual of this.visuals.values()) {
            if (!visual.node.isValid || visual.node.parent !== this.parent) continue;
            if (visual.node.getSiblingIndex() !== this.parent.children.length - 1) {
                visual.node.setSiblingIndex(this.parent.children.length - 1);
            }
        }
    }

    get hasVisuals(): boolean {
        return this.visuals.size > 0;
    }

    modelTopOffset(cellId: number): number | null {
        for (const visual of this.visuals.values()) {
            if (visual.targetCellId !== cellId) continue;
            if (!visual.node.isValid) return null;
            return Number.isFinite(visual.top) ? visual.top : null;
        }
        return null;
    }

    modelTopAnchor(cellId: number): { readonly x: number; readonly y: number } | null {
        for (const visual of this.visuals.values()) {
            if (visual.targetCellId !== cellId) continue;
            if (!visual.node.isValid) return null;
            const topY = visual.y + (visual.top - HEX_GRID_CONTENT_LIFT);
            if (!Number.isFinite(visual.x) || !Number.isFinite(topY)) return null;
            return { x: visual.x, y: topY };
        }
        return null;
    }

    playPop(cellId: number): boolean {
        const visual = this.visualAt(cellId);
        if (!visual) return false;
        if (visual.popping || visual.popElapsed > 0) return true;
        this.startPop(visual);
        return true;
    }

    hasVisual(cellId: number): boolean {
        return this.visualAt(cellId) !== undefined;
    }

    step(dt: number): void {
        if (!(dt > 0)) return;
        let settled: number[] | null = null;
        for (const visual of this.visuals.values()) {
            if (visual.waitingMove && (!this.canStartMove || this.canStartMove(visual.targetCellId))) {
                this.beginMove(visual);
            }
            if (visual.moving) {
                this.stepMove(visual, dt);
            } else {
                this.stepIdleAttack(visual, dt);
            }
            if (!visual.popping) continue;
            visual.popElapsed += dt;
            const factor = territoryRescueHeroPopScale(visual.popElapsed);
            const done = visual.popElapsed >= TERRITORY_RESCUE_HERO_POP_SECONDS;
            const scale = done ? visual.scale : visual.scale * factor;
            visual.node.setScale(scale, scale, 1);
            if (!done) continue;
            visual.popping = false;
            (settled ??= []).push(visual.rescueCellId);
        }
        if (!settled) return;
        for (const cellId of settled) this.popSettled?.(cellId);
    }

    private visualAt(cellId: number): ITerritoryRescueHeroVisual | undefined {
        const byKey = this.visuals.get(cellId);
        if (byKey) return byKey;
        for (const visual of this.visuals.values()) {
            if (visual.targetCellId === cellId) return visual;
        }
        return undefined;
    }

    private beginMove(visual: ITerritoryRescueHeroVisual): void {
        visual.waitingMove = false;
        visual.moving = true;
        visual.anim.clip = 'idle';
        visual.anim.elapsed = 0;
        if (visual.moveClip) visual.skeleton.setAnimation(0, visual.moveClip, true);
    }

    private stepMove(visual: ITerritoryRescueHeroVisual, dt: number): void {
        const dx = visual.destX - visual.x;
        const dy = visual.destY - visual.y;
        const distance = Math.hypot(dx, dy);
        const stepLength = TERRITORY_RESCUE_HERO_MOVE_SPEED * dt;
        if (!(distance > 0) || distance <= stepLength) {
            visual.x = visual.destX;
            visual.y = visual.destY;
            visual.node.setPosition(visual.x, visual.y, 0);
            this.finishMove(visual);
            return;
        }
        visual.x += dx / distance * stepLength;
        visual.y += dy / distance * stepLength;
        visual.node.setPosition(visual.x, visual.y, 0);
    }

    private finishMove(visual: ITerritoryRescueHeroVisual): void {
        visual.moving = false;
        visual.anim.clip = 'idle';
        visual.anim.elapsed = 0;
        if (visual.idleClip) visual.skeleton.setAnimation(0, visual.idleClip, true);
    }

    private stepIdleAttack(visual: ITerritoryRescueHeroVisual, dt: number): void {
        // 只播待机（起始格装饰模型）：骨架创建时已 `setAnimation(0, idle, true)` 循环，
        // 这里不推进 idle↔attack 状态机 ⇒ 一直留在待机呼吸段。
        if (visual.idleOnly) return;
        if (!visual.idleClip || !visual.attackClip) return;
        if (!stepTerritoryCardIdleAttack(visual.anim, dt, visual.attackSeconds)) return;
        const attacking = visual.anim.clip === 'attack';
        visual.skeleton.setAnimation(0, attacking ? visual.attackClip : visual.idleClip, !attacking);
    }

    private startPop(visual: ITerritoryRescueHeroVisual): void {
        visual.popping = true;
        visual.popElapsed = 0;
        visual.node.setScale(0, 0, 1);
    }

    clear(): void {
        for (const visual of this.visuals.values()) this.destroyVisual(visual);
        this.visuals.clear();
    }

    private createVisual(
        hero: ITerritoryRescueHeroVisualInput,
        prefab: Prefab,
        prefabSize: number,
        rescueCellId: number,
        targetCellId: number,
        x: number,
        y: number,
    ): ITerritoryRescueHeroVisual | null {
        const node = instantiate(prefab);
        const skeleton = node.getComponentInChildren(sp.Skeleton);
        if (!skeleton || !skeleton.skeletonData) {
            node.destroy();
            console.warn(`[Territory] 救援主角卡 ${hero.cardId} 缺少骨骼，这一格只留宝箱`);
            return null;
        }
        const runtime = skeleton.skeletonData.getRuntimeData(true);
        if (!runtime || !(runtime.height > 0)) {
            node.destroy();
            console.warn(`[Territory] 救援主角卡 ${hero.cardId} 骨架尺寸无效，这一格只留宝箱`);
            return null;
        }
        ensureUiLayerRecursive(node, this.parent.layer, UITransform);
        node.setParent(this.parent);
        const modelScale = hero.modelScale && Number.isFinite(hero.modelScale) && hero.modelScale > 0
            ? hero.modelScale : 1;
        const scale = HEX_GRID_FACE_HEIGHT * RESCUE_HERO_FACE_FILL / runtime.height * prefabSize * modelScale;
        node.setScale(scale, scale, 1);
        node.setPosition(x, y, 0);
        const clip = resolveIdleSkeletonClip(skeleton);
        if (clip) skeleton.setAnimation(0, clip, true);
        const attackClip = resolveAttackSkeletonClip(skeleton);
        const attackSeconds = attackClip
            ? territoryCardAttackSecondsOf(skeletonClipSeconds(skeleton, attackClip))
            : 0;
        const moveClip = resolveMoveSkeletonClip(skeleton);
        const height = HEX_GRID_FACE_HEIGHT * RESCUE_HERO_FACE_FILL * prefabSize * modelScale;
        const anchor = typeof node.getChildByName === 'function'
            ? node.getChildByName(TERRITORY_MODEL_BUBBLE_ANCHOR) : null;
        const anchorY = anchor ? anchor.position.y : 0;
        const measured = Number.isFinite(anchorY) && anchorY > 0
            ? anchorY * scale : bossGuardVisibleTop(runtime, scale, height / 2);
        return {
            node, skeleton, cardId: hero.cardId, prefabSize, modelScale, scale, height,
            top: HEX_GRID_CONTENT_LIFT + measured,
            idleClip: clip, attackClip, moveClip, idleOnly: hero.idleOnly === true, attackSeconds,
            anim: createTerritoryCardIdleAttackState(),
            rescueCellId,
            targetCellId,
            x, y, destX: x, destY: y,
            waitingMove: false, moving: false,
            popElapsed: 0, popping: false,
        };
    }

    private destroyVisual(visual: ITerritoryRescueHeroVisual): void {
        if (visual.node.isValid) visual.node.destroy();
    }
}
