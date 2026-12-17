import type { Color, Node, sp, Sprite, UIOpacity, UITransform } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';

/** 将帧增量规范为非负有限秒数，脏值按 0 处理。 */
export function sanitizeDelta(dt: number): number {
    return Number.isFinite(dt) && dt > 0 ? dt : 0;
}

/** 将 [0, 1] 浮点透明度换算为 0~255 字节。 */
export function opacityByteOf(alpha01: number): number {
    return Math.round(clamp01Finite(alpha01) * 255);
}

/** 幂等写入 UIOpacity 透明度（入参按 [0, 1] 夹取）。 */
export function applyUiOpacity(opacity: UIOpacity | null | undefined, alpha01: number): void {
    if (!opacity || !opacity.isValid) return;
    opacity.opacity = opacityByteOf(alpha01);
}

/** 幂等写入 Sprite 透明度（复用调用方 scratchColor，避免热路径分配 Color）。 */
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

/** 统一推进地格多动画活跃表：剔除失效节点、累加 dt、收口或写入当前帧。 */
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

/** 递归为 Spine 等动态预制体节点统一图层并确保挂有 UITransform。 */
export function ensureUiLayerRecursive(
    child: Node,
    layer: number,
    transformCtor: new () => UITransform,
): void {
    child.layer = layer;
    if (!child.getComponent(transformCtor)) child.addComponent(transformCtor);
    for (const item of child.children) ensureUiLayerRecursive(item, layer, transformCtor);
}

/** 选取骨骼默认待机动画名：优先 `idle`，其次首条动画，无动画时返回空串。 */
export function resolveIdleSkeletonClip(skeleton: sp.Skeleton): string {
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return '';
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'idle') return 'idle';
    }
    return animations[0].name;
}

/** 选取骨骼攻击动画名：只认 `attack`，没有时返回空串（该模型只播待机）。 */
export function resolveAttackSkeletonClip(skeleton: sp.Skeleton): string {
    const runtime = skeleton.skeletonData?.getRuntimeData(true);
    const animations = runtime?.animations;
    if (!animations || animations.length === 0) return '';
    for (let i = 0; i < animations.length; i += 1) {
        if (animations[i].name === 'attack') return 'attack';
    }
    return '';
}

/** 读取骨骼某条动画的时长（秒）；取不到 / 非正数返回 0（调用方给兜底）。 */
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
