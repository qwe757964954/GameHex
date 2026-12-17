import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

export const ZC_ICE_SLAM_UNIT_ID = '68024';

export function zcIceSlamPathsForUnit(unitId: string | null | undefined): readonly string[] {
    return unitId === ZC_ICE_SLAM_UNIT_ID ? [ZC_EFFECT_PATHS.iceSlam] : [];
}

export const ZC_ICE_SLAM_FPS = 20;

export const ZC_ICE_SLAM_HOLD_INDEX = 12;

export const ZC_ICE_SLAM_ART_WIDTH = 833;
export const ZC_ICE_SLAM_ART_HEIGHT = 812;

export const ZC_ICE_SLAM_VISIBLE_WIDTH = 542;

export const ZC_ICE_SLAM_RANGE_DIAMETER_PX = 184.5;

export const ZC_ICE_SLAM_PREFAB_SCALE = ZC_ICE_SLAM_RANGE_DIAMETER_PX / ZC_ICE_SLAM_VISIBLE_WIDTH;

export const ZC_ICE_SLAM_FRAME_COUNT = 27;

export function zcIceSlamHeadFrames(frameCount: number): number {
    if (!Number.isFinite(frameCount) || frameCount <= 0) return 0;
    return Math.min(Math.round(frameCount), ZC_ICE_SLAM_HOLD_INDEX + 1);
}

export function zcIceSlamHeadSeconds(frameCount: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    return head > 0 ? head / ZC_ICE_SLAM_FPS : 0;
}

export function zcIceSlamTailSeconds(frameCount: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    if (!(head > 0)) return 0;
    return Math.max(0, Math.round(frameCount) - head) / ZC_ICE_SLAM_FPS;
}

export function zcIceSlamTotalSeconds(frameCount: number, holdSeconds: number): number {
    const head = zcIceSlamHeadFrames(frameCount);
    if (!(head > 0)) return 0;
    const hold = Number.isFinite(holdSeconds) && holdSeconds > 0 ? holdSeconds : 0;
    return head / ZC_ICE_SLAM_FPS + hold + zcIceSlamTailSeconds(frameCount);
}

export function zcIceSlamHoldSecondsOf(holdSeconds: unknown, totalSeconds: unknown): number {
    if (typeof holdSeconds === 'number' && Number.isFinite(holdSeconds) && holdSeconds > 0) {
        return holdSeconds;
    }
    const total = typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) ? totalSeconds : 0;
    const head = zcIceSlamHeadSeconds(ZC_ICE_SLAM_FRAME_COUNT);
    return Math.max(0, total - head - zcIceSlamTailSeconds(ZC_ICE_SLAM_FRAME_COUNT));
}

export function zcIsIceSlamPrefabPath(path: string | null | undefined): boolean {
    return typeof path === 'string' && path === ZC_EFFECT_PATHS.iceSlam;
}

export function zcIceSlamFrame(
    frameCount: number,
    elapsedSeconds: number,
    holdSeconds: number,
): { index: number; visible: boolean } {
    const total = Math.max(0, Math.round(frameCount));
    const head = zcIceSlamHeadFrames(total);
    if (head <= 0) return { index: 0, visible: false };
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return { index: 0, visible: false };
    const hold = Number.isFinite(holdSeconds) && holdSeconds > 0 ? holdSeconds : 0;
    const headSeconds = head / ZC_ICE_SLAM_FPS;
    const tail = total - head;

    if (elapsedSeconds >= headSeconds + hold + tail / ZC_ICE_SLAM_FPS - 1e-9) {
        return { index: total - 1, visible: false };
    }
    if (elapsedSeconds < headSeconds) {
        return { index: Math.min(head - 1, Math.floor(elapsedSeconds * ZC_ICE_SLAM_FPS)), visible: true };
    }
    if (elapsedSeconds < headSeconds + hold) {

        return { index: head - 1, visible: true };
    }
    const tailElapsed = elapsedSeconds - headSeconds - hold;
    const tailIndex = head + Math.floor(tailElapsed * ZC_ICE_SLAM_FPS);
    return { index: Math.min(total - 1, tailIndex), visible: true };
}
