import { Color, Graphics, Node, UITransform } from 'cc';
import { ZCEffectLayer } from '../model/ZCEffectCatalog';
import { zcCombatEffectSiblingIndex } from './ZCCombatEffectPlacement';
import { ZC_SLOW_FOOTPRINT_BASE_COLOR, zcCachedAlphaColor } from './ZCTheme';

export const SLOW_FOOTPRINT_LIFE_SECONDS = 0.34;

export const SLOW_FOOTPRINT_INTERVAL_SECONDS = 0.11;

export const SLOW_FOOTPRINT_RADIUS = 2.6;

export const SLOW_FOOTPRINT_LATERAL_PX = 6;

export const SLOW_FOOTPRINT_TRAIL_PX = 30;

export const SLOW_FOOTPRINT_STEP_PX = 0.6;

export const SLOW_FOOTPRINT_RGB: readonly [number, number, number] = Object.freeze([96, 190, 255]);
export const SLOW_FOOTPRINT_MAX_ALPHA = 0.72;

export const SLOW_FOOTPRINT_ALPHA_STEPS = 6;

export function zcSlowFootprintAge(bornAt: number, now: number): number {
    const age = (now - bornAt) / SLOW_FOOTPRINT_LIFE_SECONDS;
    if (!Number.isFinite(age)) return 1;
    return Math.max(0, Math.min(1, age));
}

export function zcSlowFootprintAlpha(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    return SLOW_FOOTPRINT_MAX_ALPHA * (1 - clamped);
}

export function zcSlowFootprintRadius(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    return SLOW_FOOTPRINT_RADIUS * (1 + 0.35 * clamped);
}

export function zcSlowFootprintAlphaStep(age: number): number {
    const clamped = Number.isFinite(age) ? Math.max(0, Math.min(1, age)) : 1;
    const step = Math.floor((1 - clamped) * SLOW_FOOTPRINT_ALPHA_STEPS);
    return Math.max(0, Math.min(SLOW_FOOTPRINT_ALPHA_STEPS - 1, step));
}

export function zcSlowFootprintStepAlpha(step: number): number {
    const clamped = Math.max(0, Math.min(SLOW_FOOTPRINT_ALPHA_STEPS - 1, step));
    return (SLOW_FOOTPRINT_MAX_ALPHA * (clamped + 1) / SLOW_FOOTPRINT_ALPHA_STEPS) * 255;
}

interface ISlowFootprintStamp {

    readonly unitId: number;
    readonly x: number;
    readonly y: number;
    readonly bornAt: number;
}

interface ISlowFootprintTrack {
    x: number;
    y: number;

    lastStampAt: number;

    foot: 0 | 1;

    travel: number;

    dirX: number;
    dirY: number;

    seenAt: number;
}

export class ZCSlowFootprintFx {
    private readonly stamps: ISlowFootprintStamp[] = [];
    private readonly tracks = new Map<number, ISlowFootprintTrack>();
    private node: Node | null = null;
    private graphics: Graphics | null = null;

    constructor(private readonly deps: { readonly mapLayer: Node; readonly board: Node | null }) {}

    track(unitId: number, x: number, y: number, slowed: boolean, now: number): void {
        const track = this.tracks.get(unitId);
        if (!track) {
            this.tracks.set(unitId, {
                x, y, lastStampAt: now, foot: 0, travel: 0, dirX: 0, dirY: 1, seenAt: now,
            });
            return;
        }
        track.seenAt = now;
        const dx = x - track.x;
        const dy = y - track.y;
        const moved = Math.hypot(dx, dy);
        track.x = x;
        track.y = y;

        if (!slowed) {
            track.travel = 0;
            return;
        }
        if (moved > 1e-6) {
            track.dirX = dx / moved;
            track.dirY = dy / moved;
        }
        track.travel += moved;
        if (track.travel < SLOW_FOOTPRINT_STEP_PX) return;
        if (now - track.lastStampAt < SLOW_FOOTPRINT_INTERVAL_SECONDS) return;
        track.lastStampAt = now;
        track.travel = 0;

        const normalX = -track.dirY;
        const normalY = track.dirX;
        const side = track.foot === 0 ? -1 : 1;
        track.foot = track.foot === 0 ? 1 : 0;
        this.stamps.push({
            unitId,
            x: x + normalX * SLOW_FOOTPRINT_LATERAL_PX * side,
            y: y + normalY * SLOW_FOOTPRINT_LATERAL_PX * side,
            bornAt: now,
        });
    }

    advance(now: number): void {
        let write = 0;
        for (let read = 0; read < this.stamps.length; read += 1) {
            const stamp = this.stamps[read];
            if (now - stamp.bornAt >= SLOW_FOOTPRINT_LIFE_SECONDS) continue;

            const track = this.tracks.get(stamp.unitId);
            if (track && Math.hypot(stamp.x - track.x, stamp.y - track.y) > SLOW_FOOTPRINT_TRAIL_PX) continue;
            this.stamps[write++] = stamp;
        }
        this.stamps.length = write;

        for (const [unitId, track] of this.tracks) {
            if (now - track.seenAt > 1) this.tracks.delete(unitId);
        }
        this.draw(now);
    }

    clear(): void {
        this.stamps.length = 0;
        this.tracks.clear();
        if (this.graphics) {
            this.graphics.clear();
            this.graphics.enabled = false;
        }
    }

    destroy(): void {
        this.clear();
        if (this.node && this.node.isValid) this.node.destroy();
        this.node = null;
        this.graphics = null;
    }

    private draw(now: number): void {

        if (!this.stamps.length) {
            if (this.graphics) {
                this.graphics.clear();
                this.graphics.enabled = false;
            }
            return;
        }
        const graphics = this.graphics ?? this.ensureGraphics();
        if (!graphics) return;
        graphics.enabled = true;
        graphics.clear();

        for (let step = SLOW_FOOTPRINT_ALPHA_STEPS - 1; step >= 0; step -= 1) {
            let drew = false;
            for (const stamp of this.stamps) {
                const age = zcSlowFootprintAge(stamp.bornAt, now);
                if (zcSlowFootprintAlphaStep(age) !== step) continue;
                graphics.circle(stamp.x, stamp.y, zcSlowFootprintRadius(age));
                drew = true;
            }
            if (!drew) continue;
            graphics.fillColor = this.colorOf(step);
            graphics.fill();
        }
    }

    private ensureGraphics(): Graphics | null {
        if (this.node && this.node.isValid && this.graphics) return this.graphics;
        const mapLayer = this.deps.mapLayer;
        if (!mapLayer || !mapLayer.isValid) return null;
        const node = new Node('SlowFootprints');
        node.layer = mapLayer.layer;
        node.addComponent(UITransform);
        const graphics = node.addComponent(Graphics);
        node.setParent(mapLayer);
        const board = this.deps.board;
        node.setSiblingIndex(zcCombatEffectSiblingIndex(
            ZCEffectLayer.Ground,
            board && board.isValid ? board.getSiblingIndex() : 0,
            mapLayer.children.length,
        ));
        this.node = node;
        this.graphics = graphics;
        return graphics;
    }

    private colorOf(step: number): Color {
        return zcCachedAlphaColor(ZC_SLOW_FOOTPRINT_BASE_COLOR, Math.round(zcSlowFootprintStepAlpha(step)));
    }
}
