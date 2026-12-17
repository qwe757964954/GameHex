export interface IZCSpineSkeletonDataLike {
    getRuntimeData?(ignore?: boolean): unknown;
}

export const ZC_UI_BANNER_WIDTH = 720;

function bannerRuntimeOf(data: IZCSpineSkeletonDataLike | null | undefined): {
    width?: number;
    animations?: readonly { name?: string; duration?: number }[];
} | null {
    if (!data || typeof data.getRuntimeData !== 'function') return null;
    try {
        return data.getRuntimeData(true) as {
            width?: number;
            animations?: readonly { name?: string; duration?: number }[];
        } | null;
    } catch {
        return null;
    }
}

export function zcUiBannerCanvasWidthOf(data: IZCSpineSkeletonDataLike | null | undefined): number {
    const width = bannerRuntimeOf(data)?.width;
    return typeof width === 'number' && Number.isFinite(width) ? width : 0;
}

export function zcUiBannerClipSecondsOf(data: IZCSpineSkeletonDataLike | null | undefined, name: string): number {
    const animations = bannerRuntimeOf(data)?.animations;
    if (!animations || !name) return 0;
    const clip = animations.find((item) => item?.name === name);
    const duration = clip?.duration;
    return typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0;
}

export function zcUiBannerScale(canvasWidth: number | null | undefined): number {
    if (typeof canvasWidth !== 'number' || !Number.isFinite(canvasWidth) || canvasWidth <= 0) return 1;
    return ZC_UI_BANNER_WIDTH / canvasWidth;
}

export function zcUiBannerTimeScale(clipSeconds: number | null | undefined, durationSeconds: number): number {
    if (typeof clipSeconds !== 'number' || !Number.isFinite(clipSeconds) || clipSeconds <= 0) return 1;
    if (!(durationSeconds > 0)) return 1;
    return durationSeconds / clipSeconds;
}

export function zcUiBannerCenterOf(size: number, anchor: number): number {
    const safeSize = Number.isFinite(size) ? size : 0;
    const safeAnchor = Number.isFinite(anchor) ? anchor : 0.5;
    return (0.5 - safeAnchor) * safeSize;
}
