import type { SpriteFrame } from 'cc';

let frames: readonly SpriteFrame[] = [];

export function setZCIceSlamFrames(next: readonly SpriteFrame[] | null | undefined): void {
    frames = next && next.length ? next : [];
}

export function zcIceSlamFrames(): readonly SpriteFrame[] {
    return frames;
}

export function zcIceSlamFrameAt(index: number): SpriteFrame | null {
    if (!frames.length) return null;
    const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(index)));
    return frames[clamped] ?? null;
}
