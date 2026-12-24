import { devLog } from '../../../framework/log/DevLog';
export const GUIDE_CLICK_TAG = '[guide-click]';

let probeEnabled = true;
let lastTouchUI: { readonly x: number; readonly y: number } | null = null;
const tracedOnce = new Set<string>();

export function setGuideClickProbeEnabled(on: boolean): void {
    probeEnabled = on;
    if (!on) tracedOnce.clear();
}

export function resetGuideClickProbe(): void {
    tracedOnce.clear();
    lastTouchUI = null;
}

export function isGuideClickProbeEnabled(): boolean {
    return probeEnabled;
}

export function noteGuideClickTouch(x: number, y: number): void {
    if (Number.isFinite(x) && Number.isFinite(y)) lastTouchUI = { x: Math.round(x), y: Math.round(y) };
}

export function lastGuideClickTouch(): { readonly x: number; readonly y: number } | null {
    return lastTouchUI;
}

function formatFields(fields: Readonly<Record<string, string | number | boolean | null | undefined>>): string {
    const parts: string[] = [];
    for (const key of Object.keys(fields)) {
        const value = fields[key];
        if (value === undefined || value === '') continue;
        parts.push(`${key}=${typeof value === 'number' ? Math.round(value * 100) / 100 : value}`);
    }
    return parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
}

export function guideClickTrace(stage: string,
    fields: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): void {
    if (!probeEnabled) return;
    const touch = lastTouchUI;
    const at = touch ? { ui: `${touch.x},${touch.y}` } : {};
    devLog(`${GUIDE_CLICK_TAG} ${stage}${formatFields({ ...at, ...fields })}`);
}

export function guideClickTraceOnce(key: string, stage: string,
    fields: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): void {
    if (!probeEnabled || tracedOnce.has(key)) return;
    tracedOnce.add(key);
    guideClickTrace(stage, fields);
}

export function rectBrief(rect: { x: number; y: number; width: number; height: number } | null | undefined): string {
    if (!rect) return '-';
    const r = (v: number): number => Math.round(v);
    return `${r(rect.x)},${r(rect.y)} ${r(rect.width)}x${r(rect.height)}`;
}
