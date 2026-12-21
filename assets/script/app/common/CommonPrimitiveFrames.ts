import { Rect, SpriteFrame, Texture2D } from 'cc';

const WHITE_SIZE = 2;
const SOFT_GLOW_SIZE = 32;
const RING_SIZE = 64;
const CIRCLE_SIZE = 32;

let cachedWhiteFrame: SpriteFrame | null = null;
let cachedSoftGlowFrame: SpriteFrame | null = null;
let cachedRingFrame: SpriteFrame | null = null;
let cachedCircleFrame: SpriteFrame | null = null;

function clamp01(v: number): number {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function smoothstep(e0: number, e1: number, x: number): number {
    const t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
}

function buildBufferSpriteFrame(size: number, pixels: Uint8Array): SpriteFrame | null {
    if (typeof Texture2D !== 'function' || typeof SpriteFrame !== 'function') {
        return null;
    }
    const texture = new Texture2D();
    texture.reset({
        width: size,
        height: size,
        format: Texture2D.PixelFormat.RGBA8888,
    });
    texture.uploadData(pixels);
    const frame = new SpriteFrame();
    frame.packable = false;
    frame.texture = texture;
    if (typeof Rect === 'function') {
        frame.rect = new Rect(0, 0, size, size);
    }
    return frame;
}

function buildSoftGlowPixels(size: number): Uint8Array {
    const data = new Uint8Array(size * size * 4);
    const half = size / 2;
    const maxR = half - 1;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const dist = Math.hypot(x + 0.5 - half, y + 0.5 - half) / maxR;
            let alpha = 0;
            if (dist < 1) {
                const falloff = 1 - smoothstep(0, 1, dist);
                alpha = Math.round(falloff * falloff * 255);
            }
            const idx = (y * size + x) * 4;
            data[idx] = 255;
            data[idx + 1] = 255;
            data[idx + 2] = 255;
            data[idx + 3] = alpha;
        }
    }
    return data;
}

function buildRingPixels(size: number): Uint8Array {
    const data = new Uint8Array(size * size * 4);
    const half = size / 2;
    const ringRadius = half - 4.5;
    const halfStroke = 2.0;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const d = Math.hypot(x + 0.5 - half, y + 0.5 - half);
            const dist = Math.abs(d - ringRadius) - halfStroke;
            const alpha = Math.round((1 - smoothstep(-0.75, 0.75, dist)) * 255);
            const idx = (y * size + x) * 4;
            data[idx] = 255;
            data[idx + 1] = 255;
            data[idx + 2] = 255;
            data[idx + 3] = alpha;
        }
    }
    return data;
}

function buildCirclePixels(size: number): Uint8Array {
    const data = new Uint8Array(size * size * 4);
    const half = size / 2;
    const radius = half - 1;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const d = Math.hypot(x + 0.5 - half, y + 0.5 - half) - radius;
            const alpha = Math.round((1 - smoothstep(-0.75, 0.75, d)) * 255);
            const idx = (y * size + x) * 4;
            data[idx] = 255;
            data[idx + 1] = 255;
            data[idx + 2] = 255;
            data[idx + 3] = alpha;
        }
    }
    return data;
}

export function getSharedWhiteFrame(): SpriteFrame | null {
    if (cachedWhiteFrame && cachedWhiteFrame.isValid !== false) return cachedWhiteFrame;
    const pixels = new Uint8Array(WHITE_SIZE * WHITE_SIZE * 4).fill(255);
    cachedWhiteFrame = buildBufferSpriteFrame(WHITE_SIZE, pixels);
    return cachedWhiteFrame;
}

export function setSharedWhiteFrame(frame: SpriteFrame | null): void {
    cachedWhiteFrame = frame;
}

export function getSharedSoftGlowFrame(): SpriteFrame | null {
    if (cachedSoftGlowFrame && cachedSoftGlowFrame.isValid !== false) return cachedSoftGlowFrame;
    cachedSoftGlowFrame = buildBufferSpriteFrame(SOFT_GLOW_SIZE, buildSoftGlowPixels(SOFT_GLOW_SIZE));
    return cachedSoftGlowFrame;
}

export function setSharedSoftGlowFrame(frame: SpriteFrame | null): void {
    cachedSoftGlowFrame = frame;
}

export function getSharedRingFrame(): SpriteFrame | null {
    if (cachedRingFrame && cachedRingFrame.isValid !== false) return cachedRingFrame;
    cachedRingFrame = buildBufferSpriteFrame(RING_SIZE, buildRingPixels(RING_SIZE));
    return cachedRingFrame;
}

export function setSharedRingFrame(frame: SpriteFrame | null): void {
    cachedRingFrame = frame;
}

export function getSharedCircleFrame(): SpriteFrame | null {
    if (cachedCircleFrame && cachedCircleFrame.isValid !== false) return cachedCircleFrame;
    cachedCircleFrame = buildBufferSpriteFrame(CIRCLE_SIZE, buildCirclePixels(CIRCLE_SIZE));
    return cachedCircleFrame;
}

export function setSharedCircleFrame(frame: SpriteFrame | null): void {
    cachedCircleFrame = frame;
}
