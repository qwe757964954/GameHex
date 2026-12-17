import { Animation, AssetManager, assetManager, Color, Graphics, instantiate, Node, Prefab, resources, sp, UITransform, Vec3 } from 'cc';
import { zcEffectAnchorOf, zcEffectLiftYOf, zcEffectNodeScaleOf, ZCEffectAnchor } from '../model/ZCEffectCatalog';
import type { ITestKapaiStageLayout } from '../model/ZCTestKapaiModel';
import { ZC_SPINE_CANVAS_TARGET_HEIGHT } from '../view/ZCUnitView';
import { zcCachedAlphaColor, zcMutableColor } from '../view/ZCTheme';

const UI_2D_LAYER = 1 << 25;

const GRID_CELL_WIDTH = 36;
const GRID_CELL_HEIGHT = 42;

const SPINE_NODE_NAME = 'spine';

const BATTLE_BUNDLE = 'battle';

const EFFECT_TAIL_SECONDS = 0.35;

const EFFECT_MAX_SECONDS = 3;

interface IStageEffect {
    readonly node: Node;
    readonly expireAt: number;
    readonly animation: Animation | null;
    readonly skeleton: sp.Skeleton | null;
}

export interface IZCTestKapaiStageRefs {
    readonly host: Node;
    readonly grid: Graphics;
    readonly rangeRing: Graphics;
    readonly aoeRing: Graphics;
    readonly unitAnchor: Node;
    readonly targetAnchor: Node;
    readonly effectAnchor: Node;
    readonly targetRing: Graphics;
}

export class ZCTestKapaiStage {
    private unitNode: Node | null = null;
    private unitSkeleton: sp.Skeleton | null = null;
    private unitPrefabPath = '';

    private unitBaseScale = 0;
    private unitPrefabSize = 1;

    private unitVisualHeight = 0;

    private lastAttackRange = 0;
    private lastAreaRadius = 0;

    private unitToken = 0;

    private effectRoot: Node | null = null;
    private readonly effects: IStageEffect[] = [];

    private readonly prefabCache = new Map<string, Prefab>();
    private battleBundle: AssetManager.Bundle | null = null;
    private elapsed = 0;
    private disposed = false;
    private paused = false;
    private effectGeneration = 0;

    private viewScale: number;

    private modelScale = 1;
    private effectScale = 1;

    constructor(
        private readonly refs: IZCTestKapaiStageRefs,
        private readonly layout: ITestKapaiStageLayout,
        private readonly onStatus: (text: string, color: string) => void,
    ) {
        this.viewScale = layout.viewScale > 0 ? layout.viewScale : 1;
        this.effectRoot = refs.effectAnchor;
    }

    initialize(): void {
        this.refs.unitAnchor.setPosition(this.layout.unitOffsetX, this.layout.groundOffsetY, 0);
        this.refs.targetAnchor.setPosition(this.layout.targetOffsetX, this.layout.groundOffsetY, 0);
        this.refs.effectAnchor.setPosition(0, this.layout.effectOffsetY, 0);
        this.paintStage();
        this.setRanges(0, 0);
    }

    setViewScale(scale: number): void {
        if (!(scale > 0) || scale === this.viewScale) return;
        this.viewScale = scale;
        this.paintStage();
        this.setRanges(this.lastAttackRange, this.lastAreaRadius);
        this.applyUnitScale();
        this.onStatus(`视图 ×${formatScale(scale)}（1.0 = 战场 1:1）`, this.layout.guideColor);
    }

    setModelScale(scale: number): void {
        if (!(scale > 0)) return;
        this.modelScale = scale;
        this.applyUnitScale();
    }

    setEffectScale(scale: number): void {
        if (!(scale > 0)) return;
        this.effectScale = scale;
        this.onStatus(`特效 ×${formatScale(scale)}（下一次释放生效）`, this.layout.guideColor);
    }

    viewScaleOf(): number {
        return this.viewScale;
    }

    unitSizeOf(): { height: number; cells: number } | null {
        if (!this.unitNode?.isValid || this.unitVisualHeight <= 0) return null;
        const height = this.unitVisualHeight * this.unitNode.scale.x;
        return { height, cells: height / (GRID_CELL_HEIGHT * this.viewScale) };
    }

    private paintStage(): void {
        const grid = this.refs.grid;
        const size = this.refs.host.getComponent(UITransform).contentSize;
        const scale = this.viewScale;
        grid.clear();
        grid.fillColor = toColor(this.layout.gridFillColor);
        grid.rect(-size.width / 2, -size.height / 2, size.width, size.height);
        grid.fill();

        const cellWidth = GRID_CELL_WIDTH * scale;
        const cellHeight = GRID_CELL_HEIGHT * scale;
        const halfW = cellWidth / 2;
        const halfH = cellHeight / 2;
        const quarterW = cellWidth / 4;
        const rows = Math.ceil(size.height / cellHeight) + 1;
        const columns = Math.ceil(size.width / cellWidth) + 1;
        grid.strokeColor = toColor(this.layout.gridColor);
        grid.lineWidth = 2;
        for (let row = -1; row <= rows; row += 1) {
            const centerY = row * cellHeight;
            for (let column = -1; column <= columns; column += 1) {
                const centerX = column * cellWidth + (row % 2 === 0 ? 0 : cellWidth / 2);
                grid.moveTo(centerX - halfW, centerY);
                grid.lineTo(centerX - quarterW, centerY + halfH);
                grid.lineTo(centerX + quarterW, centerY + halfH);
                grid.lineTo(centerX + halfW, centerY);
                grid.lineTo(centerX + quarterW, centerY - halfH);
                grid.lineTo(centerX - quarterW, centerY - halfH);
                grid.close();
            }
        }
        grid.stroke();

        grid.strokeColor = toColor(this.layout.gridColor);
        grid.lineWidth = 2;
        grid.moveTo(-size.width / 2 + 16, this.layout.groundOffsetY);
        grid.lineTo(size.width / 2 - 16, this.layout.groundOffsetY);
        grid.stroke();

        const cellColor = toColor(this.layout.gridColor);
        grid.fillColor = zcCachedAlphaColor(cellColor, 55);
        grid.rect(
            this.layout.unitOffsetX - cellWidth / 2,
            this.layout.groundOffsetY - cellHeight / 2,
            cellWidth,
            cellHeight,
        );
        grid.fill();

        grid.strokeColor = toColor(this.layout.gridColor);
        grid.lineWidth = 1.2;
        grid.moveTo(this.layout.unitOffsetX, this.layout.groundOffsetY + 14);
        grid.lineTo(this.layout.targetOffsetX, this.layout.groundOffsetY + 14);
        grid.stroke();

        const targetRing = this.refs.targetRing;
        const radius = GRID_CELL_WIDTH * scale * 0.55;
        targetRing.clear();
        targetRing.strokeColor = toColor(this.layout.guideColor);
        targetRing.lineWidth = 2;
        targetRing.ellipse(0, 0, radius, radius * 0.42);
        targetRing.stroke();
    }

    setRanges(attackRange: number, areaRadius: number): void {
        this.lastAttackRange = attackRange;
        this.lastAreaRadius = areaRadius;
        const range = this.refs.rangeRing;
        range.clear();
        if (attackRange > 0) {
            const radius = attackRange * this.viewScale;
            const centerX = this.layout.unitOffsetX;
            const centerY = this.layout.groundOffsetY;
            range.strokeColor = toColor(this.layout.guideColor);
            range.lineWidth = 2.2;
            this.strokeCircleClipped(range, centerX, centerY, radius);
            range.strokeColor = toColor(this.layout.gridColor);
            range.lineWidth = 1.4;
            this.strokeCircleClipped(range, centerX, centerY, radius - 2.5);
        }

        const aoe = this.refs.aoeRing;
        aoe.clear();
        if (areaRadius > 0) {
            const radius = areaRadius * this.viewScale;
            const centerX = this.layout.targetOffsetX;
            const centerY = this.layout.groundOffsetY;
            aoe.strokeColor = toColor(this.layout.errorColor);
            aoe.lineWidth = 2.2;
            this.strokeCircleClipped(aoe, centerX, centerY, radius);
        }
    }

    private strokeCircleClipped(graphics: Graphics, centerX: number, centerY: number, radius: number): void {
        const size = this.refs.host.getComponent(UITransform).contentSize;
        const halfWidth = size.width / 2 - 1;
        const halfHeight = size.height / 2 - 1;
        const segments = Math.max(64, Math.ceil(radius / 6));
        let drawing = false;
        for (let index = 0; index <= segments; index += 1) {
            const angle = index / segments * Math.PI * 2;
            const x = centerX + Math.cos(angle) * radius;
            const y = centerY + Math.sin(angle) * radius;
            if (Math.abs(x) <= halfWidth && Math.abs(y) <= halfHeight) {
                if (!drawing) {
                    graphics.moveTo(x, y);
                    drawing = true;
                } else {
                    graphics.lineTo(x, y);
                }
            } else {
                drawing = false;
            }
        }
        graphics.stroke();
    }

    async showUnit(prefabPath: string, prefabSize: number): Promise<void> {
        if (!prefabPath) {
            this.clearUnit();
            this.onStatus('该卡没有 unitPrefabPath（建筑卡不出兵）', this.layout.errorColor);
            return;
        }
        if (this.unitPrefabPath === prefabPath && this.unitNode?.isValid) {
            this.setModelScale(this.modelScale);
            return;
        }
        this.unitPrefabPath = prefabPath;
        this.unitToken += 1;
        const token = this.unitToken;
        this.onStatus('模型加载中…', this.layout.loadingColor);

        let prefab: Prefab;
        try {
            prefab = await this.loadResourcePrefab(prefabPath);
        } catch (error) {
            if (token !== this.unitToken) return;
            this.clearUnit();
            this.onStatus(`模型加载失败：${prefabPath}（${errorText(error)}）`, this.layout.errorColor);
            return;
        }
        if (token !== this.unitToken || this.disposed || !this.refs.unitAnchor.isValid) return;

        this.clearUnit();
        const node = instantiate(prefab);
        node.setParent(this.refs.unitAnchor);
        node.setPosition(Vec3.ZERO);
        applyLayer(node);

        const skeletonNode = node.getChildByName(SPINE_NODE_NAME);
        const skeleton = skeletonNode?.getComponent(sp.Skeleton) ?? node.getComponentInChildren(sp.Skeleton);
        if (!skeleton || !skeleton.skeletonData) {
            node.removeFromParent();
            node.destroy();
            this.onStatus(`模型缺少 spine 骨架：${prefabPath}`, this.layout.errorColor);
            return;
        }

        const canvasHeight = skeletonHeightOf(skeleton);
        if (!(canvasHeight > 0)) {
            node.removeFromParent();
            node.destroy();
            this.onStatus(`骨架 canvas 高度无效：${prefabPath}`, this.layout.errorColor);
            return;
        }
        const size = Number.isFinite(prefabSize) && prefabSize > 0 ? prefabSize : 1;
        const visual = (skeletonNode ?? node).getComponent(UITransform);
        this.unitVisualHeight = visual ? visual.contentSize.height : 0;
        this.unitPrefabSize = size;
        this.unitBaseScale = ZC_SPINE_CANVAS_TARGET_HEIGHT / canvasHeight * size;
        this.unitNode = node;

        const clip = pickSkeletonAnimation(skeleton, 'idle');
        if (clip) skeleton.setAnimation(0, clip, true);
        skeleton.paused = this.paused;
        this.unitSkeleton = skeleton;
        this.applyUnitScale();
        this.setRanges(this.lastAttackRange, this.lastAreaRadius);
    }

    private applyUnitScale(): void {
        const node = this.unitNode;
        if (!node || !node.isValid || this.unitBaseScale <= 0) return;
        const scale = this.unitBaseScale * this.modelScale * this.viewScale;
        node.setScale(scale, scale, 1);
        const rendered = this.unitVisualHeight > 0 ? this.unitVisualHeight * scale : 0;
        const distance = Math.abs(this.layout.targetOffsetX - this.layout.unitOffsetX);
        const rangeText = this.lastAttackRange > 0
            ? ` · 射程 ${round1(this.lastAttackRange)} / 目标 ${round1(distance)}`
                + (distance > this.lastAttackRange ? '（范围外）' : '')
            : '';
        this.onStatus(
            `模型 ${round1(rendered)}px · ${round2(rendered / (GRID_CELL_HEIGHT * this.viewScale))} 格${rangeText}`,
            this.layout.guideColor,
        );
    }

    clearUnit(): void {
        if (this.unitNode?.isValid) {
            this.unitNode.removeFromParent();
            this.unitNode.destroy();
        }
        this.unitNode = null;
        this.unitSkeleton = null;
        this.unitBaseScale = 0;
    }

    async playEffect(effectPrefabPath: string): Promise<{ battle: number; total: number } | null> {
        if (!effectPrefabPath || !this.effectRoot?.isValid) return null;
        const generation = this.effectGeneration;
        let prefab: Prefab;
        try {
            prefab = await this.loadBattlePrefab(effectPrefabPath);
        } catch (error) {
            if (generation !== this.effectGeneration) return null;
            this.onStatus(`特效加载失败：${effectPrefabPath}（${errorText(error)}）`, this.layout.errorColor);
            return null;
        }
        if (generation !== this.effectGeneration || this.disposed || !this.effectRoot?.isValid) return null;

        const anchor = zcEffectAnchorOf(effectPrefabPath) === ZCEffectAnchor.Caster ? this.refs.unitAnchor : this.refs.effectAnchor;
        const node = instantiate(prefab);
        node.setParent(anchor);
        node.setPosition(0, zcEffectLiftYOf(effectPrefabPath) * this.viewScale, 0);
        applyLayer(node);

        const battleScale = zcEffectNodeScaleOf(effectPrefabPath);
        const scale = battleScale * this.effectScale * this.viewScale;
        node.setScale(scale, scale, 1);

        const animation = node.getComponent(Animation) ?? node.getComponentInChildren(Animation);
        const clipName = animation?.defaultClip?.name || animation?.clips?.[0]?.name || '';
        if (animation && clipName) {
            animation.stop();
            animation.play(clipName);
        }
        const skeleton = node.getComponent(sp.Skeleton) ?? node.getComponentInChildren(sp.Skeleton);
        if (!animation && skeleton) {
            const clip = pickSkeletonAnimation(skeleton, 'animation');
            if (clip) skeleton.setAnimation(0, clip, false);
        }

        const clipSeconds = animation?.defaultClip?.duration;
        const life = Number.isFinite(clipSeconds) && clipSeconds > 0
            ? Math.min(EFFECT_MAX_SECONDS, clipSeconds + EFFECT_TAIL_SECONDS)
            : EFFECT_MAX_SECONDS;
        const effect: IStageEffect = { node, expireAt: this.elapsed + life, animation, skeleton };
        if (this.paused) this.setEffectPaused(effect, true);
        this.effects.push(effect);
        return { battle: battleScale, total: scale };
    }

    update(dt: number): void {
        this.elapsed += dt;
        for (let index = this.effects.length - 1; index >= 0; index -= 1) {
            const effect = this.effects[index];
            if (this.elapsed < effect.expireAt) continue;
            if (effect.node.isValid) {
                effect.node.removeFromParent();
                effect.node.destroy();
            }
            this.effects.splice(index, 1);
        }
    }

    setPaused(paused: boolean): void {
        if (paused === this.paused) return;
        this.paused = paused;
        if (this.unitSkeleton) this.unitSkeleton.paused = paused;
        for (const effect of this.effects) this.setEffectPaused(effect, paused);
    }

    private setEffectPaused(effect: IStageEffect, paused: boolean): void {
        if (effect.animation) {
            if (paused) effect.animation.pause();
            else effect.animation.resume();
        }
        if (effect.skeleton) effect.skeleton.paused = paused;
    }

    clearEffects(): void {
        this.effectGeneration += 1;
        for (const effect of this.effects) {
            if (!effect.node.isValid) continue;
            effect.node.removeFromParent();
            effect.node.destroy();
        }
        this.effects.length = 0;
    }

    dispose(): void {
        this.disposed = true;
        this.unitToken += 1;
        this.clearUnit();
        this.clearEffects();
        this.prefabCache.clear();
        this.battleBundle = null;
        this.effectRoot = null;
    }

    private loadResourcePrefab(path: string): Promise<Prefab> {
        const cached = this.prefabCache.get(`res:${path}`);
        if (cached) return Promise.resolve(cached);
        return new Promise<Prefab>((resolve, reject) => {
            resources.load(path, Prefab, (error: Error | null, prefab: Prefab) => {
                if (error || !prefab) {
                    reject(error ?? new Error('返回空 prefab'));
                    return;
                }
                this.prefabCache.set(`res:${path}`, prefab);
                resolve(prefab);
            });
        });
    }

    private async loadBattlePrefab(path: string): Promise<Prefab> {
        const cached = this.prefabCache.get(`battle:${path}`);
        if (cached) return cached;
        const bundle = await this.ensureBattleBundle();
        const prefab = await new Promise<Prefab>((resolve, reject) => {
            bundle.load(path, Prefab, (error: Error | null, asset: Prefab) => {
                if (error || !asset) {
                    reject(error ?? new Error(`battle 包内不存在：${path}`));
                    return;
                }
                resolve(asset);
            });
        });
        this.prefabCache.set(`battle:${path}`, prefab);
        return prefab;
    }

    private ensureBattleBundle(): Promise<AssetManager.Bundle> {
        if (this.battleBundle) return Promise.resolve(this.battleBundle);
        return new Promise<AssetManager.Bundle>((resolve, reject) => {
            assetManager.loadBundle(BATTLE_BUNDLE, (error: Error | null, bundle: AssetManager.Bundle) => {
                if (error || !bundle) {
                    reject(error ?? new Error('battle 包加载失败'));
                    return;
                }
                this.battleBundle = bundle;
                resolve(bundle);
            });
        });
    }
}

function applyLayer(node: Node): void {
    node.layer = UI_2D_LAYER;
    for (const child of node.children) applyLayer(child);
}

interface ISpineRuntimeData {
    readonly height?: number;
    readonly animations?: readonly { readonly name?: string }[];
}

function spineRuntimeOf(skeleton: sp.Skeleton): ISpineRuntimeData | null {
    const data = skeleton.skeletonData;
    if (!data) return null;
    try {
        return data.getRuntimeData(true) as ISpineRuntimeData | null;
    } catch {
        return null;
    }
}

function skeletonHeightOf(skeleton: sp.Skeleton): number {
    const runtime = spineRuntimeOf(skeleton);
    const height = runtime?.height;
    return typeof height === 'number' && Number.isFinite(height) ? height : 0;
}

function pickSkeletonAnimation(skeleton: sp.Skeleton, preferred: string): string {
    const animations = spineRuntimeOf(skeleton)?.animations ?? [];
    if (!animations.length) return '';
    const names = animations.map((item) => item?.name ?? '');
    return names.includes(preferred) ? preferred : (names[0] ?? '');
}

export function toColor(hex: string): Color {
    const value = hex.startsWith('#') ? hex.slice(1) : hex;
    const r = parseInt(value.substring(0, 2), 16) || 0;
    const g = parseInt(value.substring(2, 4), 16) || 0;
    const b = parseInt(value.substring(4, 6), 16) || 0;
    const a = value.length >= 8 ? parseInt(value.substring(6, 8), 16) : 255;
    return zcMutableColor(r, g, b, Number.isFinite(a) ? a : 255);
}

export function errorText(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
}

function round1(value: number): number {
    return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

export function formatScale(value: number, decimals: 1 | 2 = 2): string {
    if (Number.isInteger(value)) return String(value);
    return String(decimals === 1 ? round1(value) : round2(value));
}
