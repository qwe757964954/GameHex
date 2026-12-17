import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';

export const ZC_WARRIOR_QI_FPS = 24;

export const ZC_WARRIOR_QI_FRAME_COUNT = 12;

export const ZC_WARRIOR_QI_HEAD_FRAMES = 2;

export const ZC_WARRIOR_QI_HOLD_INDEX = 1;

export function zcWarriorQiHeadSeconds(): number {
    return ZC_WARRIOR_QI_HEAD_FRAMES / ZC_WARRIOR_QI_FPS;
}

export function zcWarriorQiTailSeconds(): number {
    return Math.max(0, ZC_WARRIOR_QI_FRAME_COUNT - ZC_WARRIOR_QI_HOLD_INDEX) / ZC_WARRIOR_QI_FPS;
}

export function zcWarriorQiTotalSeconds(flightSeconds: number): number {
    const flight = Number.isFinite(flightSeconds) && flightSeconds > 0 ? flightSeconds : 0;
    return flight + zcWarriorQiTailSeconds();
}

export function zcIsWarriorQiPrefabPath(path: string | null | undefined): boolean {
    return typeof path === 'string' && path === ZC_EFFECT_PATHS.warriorQi;
}

export function zcWarriorQiFrame(
    frameCount: number,
    elapsedSeconds: number,
    flightSeconds: number,
): { index: number; visible: boolean } {
    const total = Math.max(0, Math.round(frameCount));
    if (total <= 0) return { index: 0, visible: false };
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return { index: 0, visible: false };
    const hold = Math.min(Math.max(0, ZC_WARRIOR_QI_HOLD_INDEX), total - 1);
    const flight = Number.isFinite(flightSeconds) && flightSeconds > 0 ? flightSeconds : 0;
    const headSeconds = Math.min(zcWarriorQiHeadSeconds(), flight);
    const tailSeconds = Math.max(0, total - hold) / ZC_WARRIOR_QI_FPS;

    if (elapsedSeconds >= flight + tailSeconds - 1e-9) {
        return { index: total - 1, visible: false };
    }
    if (elapsedSeconds < headSeconds) {

        const index = Math.min(hold, Math.floor(elapsedSeconds * ZC_WARRIOR_QI_FPS));
        return { index: Math.max(0, index), visible: true };
    }
    if (elapsedSeconds < flight) {

        return { index: hold, visible: true };
    }
    const tailElapsed = elapsedSeconds - flight;
    const tailIndex = hold + Math.floor(tailElapsed * ZC_WARRIOR_QI_FPS);
    return { index: Math.min(total - 1, tailIndex), visible: true };
}
