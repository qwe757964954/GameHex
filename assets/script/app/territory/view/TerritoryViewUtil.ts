import type { Color, Node, sp, Sprite, UIOpacity, UITransform } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';

export function sanitizeDelta(dt: number): number {
    return Number.isFinite(dt) && dt > 0 ? dt : 0;
}

export function opacityByteOf(alpha01: number): number {
    return Math.round(clamp01Finite(alpha01) * 255);
}

export function applyUiOpacity(opacity: UIOpacity | null | undefined, alpha01: number): void {
    if (!opacity || !opacity.isValid) return;
    opacity.opacity = opacityByteOf(alpha01);
}

export function applySpriteAlpha(
    sprite: Sprite | null | undefined,
    alpha01: number,
    scratchColor: Color,
): void {
    if (!sprite || !sprite.isValid) return;
    const byte = opacityByteOf(alpha01);
    const current = sprite.color;
    if (current.a === byte) return;
    scratchColor.set(current.r, current.g, current.b, byte);
    sprite.color = scratchColor;
}

export function stepActiveItems<T extends { readonly node: Node; elapsed: number }>(
    actives: T[],
    dt: number,
    durationOf: (item: T) => number,
    apply: (item: T, elapsed: number) => void,
    settle: (item: T) => void,
): boolean {
    if (actives.length === 0) return false;
    const step = sanitizeDelta(dt);
    for (let index = actives.length - 1; index >= 0; index -= 1) {
        const item = actives[index];
        if (!item.node || !item.node.isValid) {
            actives.splice(index, 1);
            continue;
        }
        item.elapsed += step;
        if (item.elapsed >= durationOf(item)) {
            settle(item);
            actives.splice(index, 1);
            continue;
        }
        apply(item, item.elapsed);
    }
    return actives.length > 0;
}

export function ensureUiLayerRecursive(
    child: Node,
    layer: number,
    transformCtor: new () => UITransform,
): void {
    child.layer = layer;
    if (!child.getComponent(transformCtor)) child.addComponent(transformCtor);
    for (const item of child.children) ensureUiLayerRecursive(item, layer, transformCtor);
}

export function resolveIdleSkeletonClip(skeleton: sp.Skeleton): string {
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return '';
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'idle') return 'idle';
    }
    return animations[0].name;
}

export function resolveAttackSkeletonClip(skeleton: sp.Skeleton): string {
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return '';
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'attack') return 'attack';
    }
    return '';
}

export function resolveMoveSkeletonClip(skeleton: sp.Skeleton): string {
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return '';
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'move') return 'move';
    }
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'walk') return 'walk';
    }
    return '';
}

export function skeletonClipSeconds(skeleton: sp.Skeleton, clip: string): number {
    if (!clip) return 0;
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return 0;
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name !== clip) continue;
        const duration = Number((animations[i] as { readonly duration?: unknown }).duration);
        return Number.isFinite(duration) && duration > 0 ? duration : 0;
    }
    return 0;
}
