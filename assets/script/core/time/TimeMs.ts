import { toCount } from '../value/Coerce';

export const MS_PER_SECOND = 1000;
export const SECONDS_PER_DAY = 86400;
export const MS_PER_DAY = 86400000;
export const DAY_MS = MS_PER_DAY;
export const TICK_SECONDS = 1;

export function toMillis(value: unknown): number {
    return toCount(value, 0);
}

export function startOfDay(timeMs: number): number {
    const date = new Date(timeMs);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

export function startOfDayMs(timeMs: number): number {
    return startOfDay(timeMs);
}

export function pad2(value: number): string {
    return value < 10 ? `0${value}` : String(value);
}

export function formatHmsMs(ms: number): string {
    const totalSeconds = Math.ceil(Math.max(0, ms) / MS_PER_SECOND);
    const hh = Math.floor(totalSeconds / 3600);
    const mm = Math.floor((totalSeconds % 3600) / 60);
    const ss = totalSeconds % 60;
    return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}
