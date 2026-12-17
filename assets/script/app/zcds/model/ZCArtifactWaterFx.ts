export const ZC_ARTIFACT_WATER_ART_WIDTH = 330;
export const ZC_ARTIFACT_WATER_ART_HEIGHT = 578;

export const ZC_ARTIFACT_WATER_FPS = 24;

export const ZC_ARTIFACT_WATER_FRAME_COUNT = 35;

export const ZC_ARTIFACT_WATER_IMPACT_SECONDS = ZC_ARTIFACT_WATER_FRAME_COUNT / ZC_ARTIFACT_WATER_FPS;

export const ZC_ARTIFACT_WATER_DESIGN_WIDTH = 720;
export const ZC_ARTIFACT_WATER_DESIGN_HEIGHT = 1280;

export const ZC_ARTIFACT_WATER_DESIGN_SCALE = ZC_ARTIFACT_WATER_DESIGN_HEIGHT / ZC_ARTIFACT_WATER_ART_HEIGHT;

export function zcArtifactWaterScale(
    canvasWidth: number | null | undefined,
    canvasHeight: number | null | undefined,
): number {
    const w = typeof canvasWidth === 'number' && Number.isFinite(canvasWidth) ? canvasWidth : 0;
    const h = typeof canvasHeight === 'number' && Number.isFinite(canvasHeight) ? canvasHeight : 0;
    if (w <= 0 || h <= 0) return ZC_ARTIFACT_WATER_DESIGN_SCALE;
    return Math.max(w / ZC_ARTIFACT_WATER_ART_WIDTH, h / ZC_ARTIFACT_WATER_ART_HEIGHT);
}

export function zcArtifactWaterTotalSeconds(frameCount: number): number {
    if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
    return Math.floor(frameCount) / ZC_ARTIFACT_WATER_FPS;
}

export interface IZCArtifactWaterFrame {

    readonly index: number;
    readonly visible: boolean;
}

export function zcArtifactWaterFrame(frameCount: number, startedAt: number, now: number): IZCArtifactWaterFrame {
    const total = zcArtifactWaterTotalSeconds(frameCount);
    if (total <= 0) return { index: -1, visible: false };
    const local = now - startedAt;

    if (!Number.isFinite(local) || local < 0 || local >= total - 1e-9) return { index: -1, visible: false };
    const count = Math.floor(frameCount);
    return { index: Math.min(count - 1, Math.floor(local * ZC_ARTIFACT_WATER_FPS)), visible: true };
}
