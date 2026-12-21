import { Color, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { clamp01 } from '../../../core/hex/HexFlipPresentation';
import { hashNoise01 } from '../../../core/math/DeterministicNoise';
import { ZC_ARTIFACT_FLY_FX_COLORS } from './ZCTheme';

export const ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND = 300;

const ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT = 1;

export const ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS = 0.05;

export const ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS = 0.3;

export const ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE = 3;

const RING_TEXTURE_RADIUS_RATIO = 0.8;

const SPAWN_JITTER_PX = 10;

const BEND_RATIO = 0.22;
const BEND_MIN_PX = 28;
const BEND_MAX_PX = 110;

const ARC_SAMPLES = 16;

const TRAIL_DOTS = 3;
const TRAIL_SPACING_PX = 8 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;

const FADE_IN_SECONDS = 0.08;

const HALO_RADIUS = 10.5 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
const INNER_RADIUS = 6.2 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
const CORE_RADIUS = 3.2 * ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;

const TRAIL_HALO_RADIUS = HALO_RADIUS * 0.55;
const TRAIL_INNER_RADIUS = INNER_RADIUS * 0.42;

const BODY_HALO_ALPHA = 0.20;
const BODY_INNER_ALPHA = 0.48;
const BODY_CORE_ALPHA = 0.95;
const TRAIL_HALO_ALPHA = 0.16;
const TRAIL_INNER_ALPHA = 0.36;

const FLASH_RING_START_RADIUS_PX = 10;
const FLASH_RING_EXPAND_PX = 24;
const FLASH_INNER_START_RADIUS_PX = 16;
const FLASH_INNER_SHRINK_PX = 6;
const FLASH_CORE_START_RADIUS_PX = 7;
const FLASH_CORE_SHRINK_PX = 3;
const FLASH_INNER_ALPHA = 0.5;
const FLASH_CORE_ALPHA = 0.9;
const MAX_POOLED_VIEWS = 16;

export interface IZCArtifactFlyPoint {
    readonly x: number;
    readonly y: number;
}

export interface IZCArtifactFlyPath {
    readonly start: IZCArtifactFlyPoint;
    readonly control: IZCArtifactFlyPoint;
    readonly end: IZCArtifactFlyPoint;

    readonly lengths: readonly number[];

    readonly length: number;
}

export interface IZCArtifactFlyParticleFrame {
    readonly x: number;
    readonly y: number;

    readonly distance: number;
    readonly opacity: number;
    readonly arrived: boolean;

    readonly arrivalFlash: number;
    readonly visible: boolean;
}

interface IZCArtifactFlyMutablePoint {
    x: number;
    y: number;
}

interface IZCArtifactFlyMutableFrame {
    x: number;
    y: number;
    distance: number;
    opacity: number;
    arrived: boolean;
    arrivalFlash: number;
    visible: boolean;
}

const artifactFlyPointScratch: IZCArtifactFlyMutablePoint = { x: 0, y: 0 };
const artifactFlyFrameScratch: IZCArtifactFlyMutableFrame = {
    x: 0,
    y: 0,
    distance: 0,
    opacity: 0,
    arrived: false,
    arrivalFlash: -1,
    visible: false,
};

function writeArtifactFlyQuadraticPoint(
    start: IZCArtifactFlyPoint,
    control: IZCArtifactFlyPoint,
    end: IZCArtifactFlyPoint,
    t: number,
    out: IZCArtifactFlyMutablePoint,
): void {
    const u = 1 - t;
    out.x = u * u * start.x + 2 * u * t * control.x + t * t * end.x;
    out.y = u * u * start.y + 2 * u * t * control.y + t * t * end.y;
}

export function zcArtifactFlyQuadraticPoint(
    start: IZCArtifactFlyPoint,
    control: IZCArtifactFlyPoint,
    end: IZCArtifactFlyPoint,
    t: number,
): IZCArtifactFlyPoint {
    const point: IZCArtifactFlyMutablePoint = { x: 0, y: 0 };
    writeArtifactFlyQuadraticPoint(start, control, end, t, point);
    return point;
}

export function zcArtifactFlyPathLengths(
    start: IZCArtifactFlyPoint,
    control: IZCArtifactFlyPoint,
    end: IZCArtifactFlyPoint,
): number[] {
    const lengths: number[] = [0];
    let previousX = start.x;
    let previousY = start.y;
    let total = 0;
    for (let index = 1; index <= ARC_SAMPLES; index += 1) {
        writeArtifactFlyQuadraticPoint(start, control, end, index / ARC_SAMPLES, artifactFlyPointScratch);
        total += Math.hypot(artifactFlyPointScratch.x - previousX, artifactFlyPointScratch.y - previousY);
        lengths.push(total);
        previousX = artifactFlyPointScratch.x;
        previousY = artifactFlyPointScratch.y;
    }
    return lengths;
}

export function zcArtifactFlyBuildPath(
    origin: IZCArtifactFlyPoint,
    target: IZCArtifactFlyPoint,
    seed: number,
    index: number,
): IZCArtifactFlyPath {
    const jitterX = (hashNoise01(seed, index, 1) - 0.5) * 2 * SPAWN_JITTER_PX;
    const jitterY = (hashNoise01(seed, index, 2) - 0.5) * 2 * SPAWN_JITTER_PX;
    const start: IZCArtifactFlyPoint = { x: origin.x + jitterX, y: origin.y + jitterY };
    const end: IZCArtifactFlyPoint = { x: target.x, y: target.y };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const chord = Math.hypot(dx, dy);
    let nx = 0;
    let ny = 1;
    if (chord > 1e-6) {
        nx = -dy / chord;
        ny = dx / chord;

        if (ny < 0) {
            nx = -nx;
            ny = -ny;
        }
    }
    const bendLimit = Math.max(0, chord * 0.5);
    const baseBend = Math.min(
        bendLimit,
        Math.max(BEND_MIN_PX, Math.min(BEND_MAX_PX, chord * BEND_RATIO)),
    );
    const bend = baseBend * (0.72 + 0.56 * hashNoise01(seed, index, 3));
    const slide = (hashNoise01(seed, index, 4) - 0.5) * 0.24;
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const control: IZCArtifactFlyPoint = {
        x: midX + nx * bend + dx * slide,
        y: midY + ny * bend + dy * slide,
    };
    const lengths = zcArtifactFlyPathLengths(start, control, end);
    return { start, control, end, lengths, length: lengths[lengths.length - 1] };
}

function writeArtifactFlyPointAtDistance(
    path: IZCArtifactFlyPath,
    distance: number,
    out: IZCArtifactFlyMutablePoint,
): void {
    if (!(distance > 0) || path.length <= 0) {
        out.x = path.start.x;
        out.y = path.start.y;
        return;
    }
    if (distance >= path.length) {
        out.x = path.end.x;
        out.y = path.end.y;
        return;
    }
    const lengths = path.lengths;
    const segments = lengths.length - 1;
    if (segments <= 0) {
        out.x = path.start.x;
        out.y = path.start.y;
        return;
    }
    let low = 0;
    let high = segments;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (lengths[middle] <= distance) low = middle;
        else high = middle;
    }
    const span = lengths[high] - lengths[low];
    const ratio = span > 0 ? (distance - lengths[low]) / span : 0;
    const t = (low + ratio) / segments;
    writeArtifactFlyQuadraticPoint(path.start, path.control, path.end, t, out);
}

export function zcArtifactFlyPointAtDistance(path: IZCArtifactFlyPath, distance: number): IZCArtifactFlyPoint {
    const point: IZCArtifactFlyMutablePoint = { x: 0, y: 0 };
    writeArtifactFlyPointAtDistance(path, distance, point);
    return point;
}

function writeArtifactFlyParticleFrame(
    path: IZCArtifactFlyPath,
    index: number,
    startedAt: number,
    now: number,
    out: IZCArtifactFlyMutableFrame,
): void {
    const local = now - startedAt - index * ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS;
    if (!Number.isFinite(local) || local < 0) {
        out.x = path.start.x;
        out.y = path.start.y;
        out.distance = 0;
        out.opacity = 0;
        out.arrived = false;
        out.arrivalFlash = -1;
        out.visible = false;
        return;
    }
    const duration = path.length / ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
    // 用 local < duration 而非 local * SPEED < path.length，避免 IEEE-754 1 ULP 误差导致到达临界帧 flash < 0 闪烁
    if (local < duration) {
        const distance = local * ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
        writeArtifactFlyPointAtDistance(path, distance, artifactFlyPointScratch);
        out.x = artifactFlyPointScratch.x;
        out.y = artifactFlyPointScratch.y;
        out.distance = distance;
        out.opacity = clamp01(local / FADE_IN_SECONDS);
        out.arrived = false;
        out.arrivalFlash = -1;
        out.visible = true;
        return;
    }
    const flash = (local - duration) / ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS;
    if (!Number.isFinite(flash) || flash < 0 || flash >= 1) {
        out.x = path.end.x;
        out.y = path.end.y;
        out.distance = path.length;
        out.opacity = 0;
        out.arrived = true;
        out.arrivalFlash = -1;
        out.visible = false;
        return;
    }
    out.x = path.end.x;
    out.y = path.end.y;
    out.distance = path.length;
    out.opacity = 1;
    out.arrived = true;
    out.arrivalFlash = clamp01(flash);
    out.visible = true;
}

export function zcArtifactFlyParticleFrame(
    path: IZCArtifactFlyPath,
    index: number,
    startedAt: number,
    now: number,
): IZCArtifactFlyParticleFrame {
    const frame: IZCArtifactFlyMutableFrame = {
        x: 0,
        y: 0,
        distance: 0,
        opacity: 0,
        arrived: false,
        arrivalFlash: -1,
        visible: false,
    };
    writeArtifactFlyParticleFrame(path, index, startedAt, now, frame);
    return frame;
}

export function zcArtifactFlyTotalSeconds(paths: readonly IZCArtifactFlyPath[]): number {
    let total = 0;
    for (let index = 0; index < paths.length; index += 1) {
        const duration = paths[index].length / ZC_ARTIFACT_CHARGE_FLY_SPEED_PX_PER_SECOND;
        total = Math.max(
            total,
            index * ZC_ARTIFACT_CHARGE_FLY_STAGGER_SECONDS + duration + ZC_ARTIFACT_CHARGE_FLY_ARRIVAL_FLASH_SECONDS,
        );
    }
    return total;
}

export interface IZCArtifactFlySpritePart {
    readonly node: Node;
    readonly sprite: Sprite;
    readonly transform: UITransform;
    readonly opacity: UIOpacity;
}

export interface IZCArtifactFlyTrailView {
    readonly halo: IZCArtifactFlySpritePart;
    readonly inner: IZCArtifactFlySpritePart;
}

export interface IZCArtifactFlyParticleView {
    readonly halo: IZCArtifactFlySpritePart | null;
    readonly inner: IZCArtifactFlySpritePart | null;
    readonly core: IZCArtifactFlySpritePart | null;
    readonly trail: readonly IZCArtifactFlyTrailView[];
    readonly flashRing: IZCArtifactFlySpritePart | null;
}

export interface IZCArtifactFlyEntryView {
    readonly root: Node;
    readonly particles: readonly IZCArtifactFlyParticleView[];
}

interface IZCArtifactFlyEntry {
    readonly id: number;
    readonly startedAt: number;
    readonly paths: readonly IZCArtifactFlyPath[];
    readonly totalSeconds: number;
    view: IZCArtifactFlyEntryView | null;
}

function artifactFlyFlashRingDiameter(radius: number): number {
    return (2 * radius) / RING_TEXTURE_RADIUS_RATIO;
}

function createArtifactFlyPart(
    parent: Node,
    name: string,
    frame: SpriteFrame,
    color: Color,
    diameter: number,
): IZCArtifactFlySpritePart {
    const node = new Node(name);
    node.layer = parent.layer;
    node.setParent(parent);
    const transform = node.addComponent(UITransform);
    const sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.trim = false;
    sprite.spriteFrame = frame;
    sprite.color = color;
    transform.setContentSize(diameter, diameter);
    const opacity = node.addComponent(UIOpacity);
    opacity.opacity = 0;
    node.active = false;
    return { node, sprite, transform, opacity };
}

export function createArtifactFlyEntryView(
    parent: Node,
    name: string,
    paths: readonly IZCArtifactFlyPath[],
    glowFrame: SpriteFrame | null,
    ringFrame: SpriteFrame | null,
): IZCArtifactFlyEntryView {
    const root = new Node(name);
    root.layer = parent.layer;
    root.setParent(parent);
    root.addComponent(UITransform);
    const palette = ZC_ARTIFACT_FLY_FX_COLORS;
    const scale = ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
    const particles: IZCArtifactFlyParticleView[] = [];
    for (let index = 0; index < paths.length; index += 1) {
        const trail: IZCArtifactFlyTrailView[] = [];
        if (glowFrame) {
            for (let dot = 0; dot < TRAIL_DOTS; dot += 1) {
                trail.push({
                    halo: createArtifactFlyPart(root, 'ArtifactFlyTrailHalo', glowFrame, palette.halo, TRAIL_HALO_RADIUS * 2),
                    inner: createArtifactFlyPart(root, 'ArtifactFlyTrailInner', glowFrame, palette.inner, TRAIL_INNER_RADIUS * 2),
                });
            }
        }
        const halo = glowFrame
            ? createArtifactFlyPart(root, 'ArtifactFlyHalo', glowFrame, palette.halo, HALO_RADIUS * 2)
            : null;
        // 暖环挂在 inner / core 之前：飞行期隐藏不影响本体层级，到达闪光期复用 inner / core 叠加在暖环之上
        const flashRing = ringFrame
            ? createArtifactFlyPart(
                root,
                'ArtifactFlyFlashRing',
                ringFrame,
                palette.ring,
                artifactFlyFlashRingDiameter(FLASH_RING_START_RADIUS_PX * scale),
            )
            : null;
        const inner = glowFrame
            ? createArtifactFlyPart(root, 'ArtifactFlyInner', glowFrame, palette.inner, INNER_RADIUS * 2)
            : null;
        const core = glowFrame
            ? createArtifactFlyPart(root, 'ArtifactFlyCore', glowFrame, palette.core, CORE_RADIUS * 2)
            : null;
        particles.push({ halo, inner, core, trail, flashRing });
    }
    return { root, particles };
}

function applyArtifactFlyPart(part: IZCArtifactFlySpritePart, x: number, y: number, diameter: number, alpha: number): void {
    if (alpha <= 0.003 || diameter <= 0.3) {
        hideArtifactFlyPart(part);
        return;
    }
    part.node.active = true;
    part.node.setPosition(x, y, 0);
    part.transform.setContentSize(diameter, diameter);
    part.opacity.opacity = Math.round(255 * clamp01(alpha));
}

function hideArtifactFlyPart(part: IZCArtifactFlySpritePart): void {
    part.node.active = false;
    part.opacity.opacity = 0;
}

function hideArtifactFlyTrail(particle: IZCArtifactFlyParticleView): void {
    for (let index = 0; index < particle.trail.length; index += 1) {
        hideArtifactFlyPart(particle.trail[index].halo);
        hideArtifactFlyPart(particle.trail[index].inner);
    }
}

function hideArtifactFlyParticle(particle: IZCArtifactFlyParticleView): void {
    if (particle.halo) hideArtifactFlyPart(particle.halo);
    if (particle.inner) hideArtifactFlyPart(particle.inner);
    if (particle.core) hideArtifactFlyPart(particle.core);
    if (particle.flashRing) hideArtifactFlyPart(particle.flashRing);
    hideArtifactFlyTrail(particle);
}

function applyArtifactFlyBody(
    particle: IZCArtifactFlyParticleView,
    path: IZCArtifactFlyPath,
    frame: IZCArtifactFlyParticleFrame,
): void {
    if (particle.halo) {
        applyArtifactFlyPart(particle.halo, frame.x, frame.y, HALO_RADIUS * 2, frame.opacity * BODY_HALO_ALPHA);
    }
    if (particle.inner) {
        applyArtifactFlyPart(particle.inner, frame.x, frame.y, INNER_RADIUS * 2, frame.opacity * BODY_INNER_ALPHA);
    }
    if (particle.core) {
        applyArtifactFlyPart(particle.core, frame.x, frame.y, CORE_RADIUS * 2, frame.opacity * BODY_CORE_ALPHA);
    }
    for (let dot = 1; dot <= particle.trail.length; dot += 1) {
        const trail = particle.trail[dot - 1];
        const distance = frame.distance - dot * TRAIL_SPACING_PX;
        if (distance <= 0) {
            hideArtifactFlyPart(trail.halo);
            hideArtifactFlyPart(trail.inner);
            continue;
        }
        writeArtifactFlyPointAtDistance(path, distance, artifactFlyPointScratch);
        const fade = frame.opacity * (1 - dot / (TRAIL_DOTS + 1));
        applyArtifactFlyPart(
            trail.halo,
            artifactFlyPointScratch.x,
            artifactFlyPointScratch.y,
            TRAIL_HALO_RADIUS * 2,
            fade * TRAIL_HALO_ALPHA,
        );
        applyArtifactFlyPart(
            trail.inner,
            artifactFlyPointScratch.x,
            artifactFlyPointScratch.y,
            TRAIL_INNER_RADIUS * 2,
            fade * TRAIL_INNER_ALPHA,
        );
    }
}

function applyArtifactFlyFlash(particle: IZCArtifactFlyParticleView, path: IZCArtifactFlyPath, progress: number): void {
    const scale = ZC_ARTIFACT_CHARGE_FLY_SIZE_SCALE;
    const fade = (1 - progress) ** 1.5;
    const radius = (FLASH_RING_START_RADIUS_PX + FLASH_RING_EXPAND_PX * (1 - (1 - progress) ** 3)) * scale;
    if (particle.flashRing) {
        applyArtifactFlyPart(particle.flashRing, path.end.x, path.end.y, artifactFlyFlashRingDiameter(radius), fade);
    }
    const innerRadius = (FLASH_INNER_START_RADIUS_PX - FLASH_INNER_SHRINK_PX * progress) * scale;
    if (particle.inner) {
        applyArtifactFlyPart(particle.inner, path.end.x, path.end.y, innerRadius * 2, fade * FLASH_INNER_ALPHA);
    }
    const coreRadius = (FLASH_CORE_START_RADIUS_PX - FLASH_CORE_SHRINK_PX * progress) * scale;
    if (particle.core) {
        applyArtifactFlyPart(particle.core, path.end.x, path.end.y, coreRadius * 2, fade * FLASH_CORE_ALPHA);
    }
}

export function renderArtifactFlyEntryView(
    view: IZCArtifactFlyEntryView,
    paths: readonly IZCArtifactFlyPath[],
    startedAt: number,
    now: number,
): boolean {
    let visible = false;
    const count = Math.min(view.particles.length, paths.length);
    for (let index = 0; index < count; index += 1) {
        const path = paths[index];
        const particle = view.particles[index];
        writeArtifactFlyParticleFrame(path, index, startedAt, now, artifactFlyFrameScratch);
        if (!artifactFlyFrameScratch.visible) {
            hideArtifactFlyParticle(particle);
            continue;
        }
        visible = true;
        if (artifactFlyFrameScratch.arrived) {
            if (particle.halo) hideArtifactFlyPart(particle.halo);
            hideArtifactFlyTrail(particle);
            applyArtifactFlyFlash(particle, path, artifactFlyFrameScratch.arrivalFlash);
            continue;
        }
        if (particle.flashRing) hideArtifactFlyPart(particle.flashRing);
        applyArtifactFlyBody(particle, path, artifactFlyFrameScratch);
    }
    return visible;
}

export class ZCArtifactChargeFlyFx {
    private canvasNode: Node | null = null;
    private readonly entries: IZCArtifactFlyEntry[] = [];
    private readonly viewPool: IZCArtifactFlyEntryView[] = [];

    constructor(
        private readonly host: Node | null,
        private readonly glowFrame: SpriteFrame | null,
        private readonly ringFrame: SpriteFrame | null,
    ) {}

    get size(): number {
        return this.entries.length;
    }

    spawn(id: number, startedAt: number, start: IZCArtifactFlyPoint, target: IZCArtifactFlyPoint): void {
        if (!this.glowFrame && !this.ringFrame) return;
        const paths: IZCArtifactFlyPath[] = [];
        for (let index = 0; index < ZC_ARTIFACT_CHARGE_FLY_PARTICLE_COUNT; index += 1) {
            paths.push(zcArtifactFlyBuildPath(start, target, id, index));
        }
        this.entries.push({
            id,
            startedAt,
            paths,
            totalSeconds: zcArtifactFlyTotalSeconds(paths),
            view: null,
        });
    }

    render(now: number): void {
        let write = 0;
        for (let index = 0; index < this.entries.length; index += 1) {
            const entry = this.entries[index];
            if (now < entry.startedAt + entry.totalSeconds) this.entries[write++] = entry;
            else this.releaseEntryView(entry);
        }
        this.entries.length = write;
        if (!this.entries.length) {
            this.setCanvasActive(false);
            return;
        }
        const canvas = this.ensureCanvas();
        if (!canvas) return;
        canvas.active = true;
        for (let index = 0; index < this.entries.length; index += 1) {
            const entry = this.entries[index];
            if (!entry.view || !entry.view.root.isValid) {
                entry.view = this.acquireEntryView(canvas, entry);
            }
            renderArtifactFlyEntryView(entry.view, entry.paths, entry.startedAt, now);
        }
    }

    clear(): void {
        for (let index = 0; index < this.entries.length; index += 1) this.releaseEntryView(this.entries[index]);
        this.entries.length = 0;
        this.setCanvasActive(false);
    }

    destroy(): void {
        this.clear();
        for (let index = 0; index < this.viewPool.length; index += 1) {
            const view = this.viewPool[index];
            if (view.root.isValid) view.root.destroy();
        }
        this.viewPool.length = 0;
        if (this.canvasNode && this.canvasNode.isValid) this.canvasNode.destroy();
        this.canvasNode = null;
    }

    private ensureCanvas(): Node | null {
        if (this.canvasNode && this.canvasNode.isValid) return this.canvasNode;
        if (this.canvasNode) {
            this.invalidateEntryViews();
            this.viewPool.length = 0;
        }
        this.canvasNode = null;
        const host = this.host;
        if (!host || !host.isValid) return null;
        const node = new Node('ZCArtifactChargeFlyFx');
        node.layer = host.layer;
        node.setParent(host);
        node.addComponent(UITransform);
        this.canvasNode = node;
        return node;
    }

    private acquireEntryView(canvas: Node, entry: IZCArtifactFlyEntry): IZCArtifactFlyEntryView {
        const expectedParticles = entry.paths.length;
        while (this.viewPool.length > 0) {
            const pooled = this.viewPool.pop();
            if (!pooled) break;
            if (pooled.root.isValid && pooled.root.parent === canvas && pooled.particles.length === expectedParticles) {
                pooled.root.name = `ZCArtifactFlyEntry_${entry.id}`;
                pooled.root.active = true;
                return pooled;
            }
            if (pooled.root.isValid) pooled.root.destroy();
        }
        return createArtifactFlyEntryView(
            canvas,
            `ZCArtifactFlyEntry_${entry.id}`,
            entry.paths,
            this.glowFrame,
            this.ringFrame,
        );
    }

    private invalidateEntryViews(): void {
        for (let index = 0; index < this.entries.length; index += 1) this.entries[index].view = null;
    }

    private setCanvasActive(active: boolean): void {
        const node = this.canvasNode;
        if (node && node.isValid) node.active = active;
    }

    private releaseEntryView(entry: IZCArtifactFlyEntry): void {
        const view = entry.view;
        entry.view = null;
        if (!view || !view.root.isValid) return;
        for (let index = 0; index < view.particles.length; index += 1) {
            hideArtifactFlyParticle(view.particles[index]);
        }
        view.root.active = false;
        const canvas = this.canvasNode;
        if (canvas && canvas.isValid && view.root.parent === canvas && this.viewPool.length < MAX_POOLED_VIEWS) {
            this.viewPool.push(view);
            return;
        }
        view.root.destroy();
    }
}
