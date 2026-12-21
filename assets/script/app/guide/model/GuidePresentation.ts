export function guideHintMotion(startedAt: number, now: number): { hintScale: number; handLift: number; ringAlpha: number } {
    const seconds = Math.max(0, now - startedAt) / 1000;
    const wave = (1 - Math.cos(seconds * Math.PI * 2 / 1.2)) / 2;
    return { hintScale: 1 + 0.025 * wave, handLift: 7 * wave, ringAlpha: 0.55 + 0.45 * wave };
}

export const PINCH_HINT_PHASE_SECONDS = 2;

const PINCH_GAP_NEAR = 34;
const PINCH_GAP_FAR = 96;

export interface IGuidePinchMotion {
    readonly gap: number;
    readonly zoomIn: boolean;
    readonly alpha: number;
}

export function pinchHintMotion(startedAt: number, now: number): IGuidePinchMotion {
    const seconds = Math.max(0, now - startedAt) / 1000;
    const phaseTime = seconds % (PINCH_HINT_PHASE_SECONDS * 2);
    const local = (phaseTime % PINCH_HINT_PHASE_SECONDS) / PINCH_HINT_PHASE_SECONDS;
    const zoomIn = phaseTime < PINCH_HINT_PHASE_SECONDS;
    const eased = (1 - Math.cos(local * Math.PI)) / 2;
    const span = PINCH_GAP_FAR - PINCH_GAP_NEAR;
    const gap = zoomIn ? PINCH_GAP_NEAR + span * eased : PINCH_GAP_FAR - span * eased;
    const edge = Math.min(local, 1 - local) / 0.12;
    return { gap, zoomIn, alpha: 0.35 + 0.65 * Math.min(1, edge) };
}

export interface IGuideFocusRect {
    readonly x: number;
    readonly y: number;
    readonly halfWidth: number;
    readonly halfHeight: number;
}

export function unionGuideFocusRects(rects: readonly IGuideFocusRect[]): IGuideFocusRect | null {
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (const rect of rects) {
        if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue;
        if (!(rect.halfWidth > 0) || !(rect.halfHeight > 0)) continue;
        left = Math.min(left, rect.x - rect.halfWidth);
        right = Math.max(right, rect.x + rect.halfWidth);
        bottom = Math.min(bottom, rect.y - rect.halfHeight);
        top = Math.max(top, rect.y + rect.halfHeight);
    }
    if (!(right > left) || !(top > bottom)) return null;
    return { x: (left + right) / 2, y: (bottom + top) / 2, halfWidth: (right - left) / 2, halfHeight: (top - bottom) / 2 };
}

export interface IGuideMaskRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export function maskRectsAroundHoles(hostWidth: number, hostHeight: number,
    holes: readonly IGuideFocusRect[]): IGuideMaskRect[] {
    const left = -hostWidth / 2, right = hostWidth / 2;
    const bottom = -hostHeight / 2, top = hostHeight / 2;
    if (!(right > left) || !(top > bottom)) return [];
    const spans: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }[] = [];
    for (const hole of holes) {
        if (!Number.isFinite(hole.x) || !Number.isFinite(hole.y)) continue;
        if (!(hole.halfWidth > 0) || !(hole.halfHeight > 0)) continue;
        const x0 = Math.max(left, hole.x - hole.halfWidth), x1 = Math.min(right, hole.x + hole.halfWidth);
        const y0 = Math.max(bottom, hole.y - hole.halfHeight), y1 = Math.min(top, hole.y + hole.halfHeight);
        if (!(x1 > x0) || !(y1 > y0)) continue;
        spans.push({ x0, x1, y0, y1 });
    }
    if (spans.length === 0) return [{ x: 0, y: 0, width: hostWidth, height: hostHeight }];
    const edges = [bottom, top];
    for (const span of spans) edges.push(span.y0, span.y1);
    edges.sort((a, b) => a - b);
    const rects: IGuideMaskRect[] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
        const y0 = edges[i], y1 = edges[i + 1];
        if (!(y1 > y0)) continue;
        const mid = (y0 + y1) / 2;
        const gaps: { x0: number; x1: number }[] = [];
        for (const span of spans) if (mid > span.y0 && mid < span.y1) gaps.push({ x0: span.x0, x1: span.x1 });
        gaps.sort((a, b) => a.x0 - b.x0);
        let cursor = left;
        for (const gap of gaps) {
            if (gap.x0 > cursor) {
                rects.push({ x: (cursor + gap.x0) / 2, y: (y0 + y1) / 2, width: gap.x0 - cursor, height: y1 - y0 });
            }
            cursor = Math.max(cursor, gap.x1);
        }
        if (right > cursor) {
            rects.push({ x: (cursor + right) / 2, y: (y0 + y1) / 2, width: right - cursor, height: y1 - y0 });
        }
    }
    return rects;
}

export function guideDialogBottom(height: number, dialogHeight: number, defaultBottom: number,
    focusY: number, halfHeight: number): number {
    const bottom = defaultBottom - height / 2;
    const focusBottom = focusY - halfHeight - 24;
    const focusTop = focusY + halfHeight + 220;
    if (bottom > focusTop || bottom + dialogHeight < focusBottom) return defaultBottom;
    const above = focusTop + 16 + height / 2;
    if (above + dialogHeight <= height - 16) return above;
    return Math.max(16, focusBottom - 16 - dialogHeight + height / 2);
}

/**
 * 巡逻宝箱（救援格，`Map/Chest_Rescue` / 战斗 1001）的引导手指上抬量（设计像素，+y 向上）。
 *
 * 宝箱头顶挂着「救救我！」/ 解锁条件讲话气泡；手指默认尖指格心，手掌会把气泡整个盖住
 * （用户 2026-12-18 截图：1-1 救援宝箱 1001 的气泡被手指挡住）。格心往上抬 50px 让出气泡；
 * 只作用于真指着宝箱的那一步，前置未通关回退指关卡格（`levelFallback`）时不抬。
 */
export const RESCUE_CHEST_GUIDE_HAND_LIFT = 50;

/**
 * 首个手指引导（`Map/Tile_1`，翻第 1 块地）的引导手指上抬量（设计像素，+y 向上）。
 *
 * 开场地块格心正压着紫宝箱（格子 348 / `fixedResource_3`），手指默认尖指格心会盖住宝箱
 * （用户 2026-12-21 截图）；格心往上抬 20px 让出宝箱。仅作用于首个翻地焦点，
 * 后续 `Map/Tile_2` / `Map/Tile_3` 及其它地图焦点照旧落格心。
 */
export const FIRST_TILE_GUIDE_HAND_LIFT = 20;

export function guideFocusHintText(focusNode: string, requireAction: string, rescueLevelFallback = false): string {
    if (focusNode === 'Battle/DrawnCard') return '当前抽到的卡牌';
    if (requireAction === 'drag') return '拖拽卡牌到指定格子';
    if (rescueLevelFallback && focusNode.startsWith('Map/Chest')) return '点击关卡';
    if (focusNode.startsWith('Map/Chest')) return '点击打开宝箱';
    if (focusNode.startsWith('Map/Level')) return '点击关卡';
    if (focusNode.startsWith('Map/Tile')) return '点击地图上的地块';
    if (focusNode === 'Main/TaskEntry') return '点击任务入口';
    return '';
}

export const GUIDE_OPTION_BUTTON_HEIGHT = 72;
export const GUIDE_OPTION_BUTTON_MIN_WIDTH = 320;
export const GUIDE_OPTION_BUTTON_MAX_WIDTH = 620;
export const GUIDE_OPTION_GAP = 18;

function guideOptionTextWidth(text: string): number {
    let halfUnits = 0;
    for (let at = 0; at < text.length; at += 1) {
        halfUnits += text.charCodeAt(at) < 0x2e80 ? 1 : 2;
    }
    return halfUnits * 13;
}

export function guideOptionButtonWidth(text: string): number {
    const wanted = guideOptionTextWidth(text) + 96;
    return Math.round(Math.min(GUIDE_OPTION_BUTTON_MAX_WIDTH, Math.max(GUIDE_OPTION_BUTTON_MIN_WIDTH, wanted)));
}

export function guideOptionButtonY(index: number, count: number, dialogTop: number): number {
    const bottom = dialogTop + GUIDE_OPTION_GAP + GUIDE_OPTION_BUTTON_HEIGHT / 2;
    return bottom + (Math.max(0, count - 1 - index)) * (GUIDE_OPTION_BUTTON_HEIGHT + GUIDE_OPTION_GAP);
}

export function guideOptionButtonX(width: number, dialogWidth: number): number {
    return dialogWidth / 2 - width / 2;
}

export const PORTRAIT_BOX_WIDTH_RATIO = 149 / 720;

export function fitGuidePortrait(rawWidth: number, rawHeight: number,
    boxWidth: number, boxHeight: number): { readonly width: number; readonly height: number } {
    if (!(rawWidth > 0) || !(rawHeight > 0) || !(boxWidth > 0) || !(boxHeight > 0)) return { width: 0, height: 0 };
    const scale = Math.min(boxWidth / rawWidth, boxHeight / rawHeight);
    return { width: rawWidth * scale, height: rawHeight * scale };
}
