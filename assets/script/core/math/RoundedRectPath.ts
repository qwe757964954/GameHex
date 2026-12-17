export interface IRoundedRect {
    readonly halfWidth: number;
    readonly halfHeight: number;
    readonly radius: number;
}

export interface IRoundedRectPoint {
    readonly x: number;
    readonly y: number;
}

function segmentLengthAt(index: number, straightX: number, straightY: number, arc: number): number {
    switch (index) {
        case 0:
        case 8:
            return straightX;
        case 1:
        case 3:
        case 5:
        case 7:
            return arc;
        case 2:
        case 6:
            return straightY * 2;
        default:
            return straightX * 2;
    }
}

function roundedRectTotal(halfWidth: number, halfHeight: number, radius: number): number {
    const straightX = Math.max(0, halfWidth - radius);
    const straightY = Math.max(0, halfHeight - radius);
    return 4 * (straightX + straightY) + 2 * Math.PI * radius;
}

export function roundedRectOf(
    width: number, height: number, inset: number, cornerRadius: number,
): IRoundedRect {
    const w = Number.isFinite(width) && width > 0 ? width : 2;
    const h = Number.isFinite(height) && height > 0 ? height : 2;
    const pad = Number.isFinite(inset) && inset > 0 ? inset : 0;
    const corner = Number.isFinite(cornerRadius) && cornerRadius > 0 ? cornerRadius : 0;
    const halfWidth = Math.max(0.5, w / 2 - pad);
    const halfHeight = Math.max(0.5, h / 2 - pad);
    const radius = Math.max(0, Math.min(corner - pad, halfWidth * 0.5, halfHeight * 0.5));
    return { halfWidth, halfHeight, radius };
}

export function roundedRectPerimeter(rect: IRoundedRect): number {
    return roundedRectTotal(rect.halfWidth, rect.halfHeight, rect.radius);
}

export function roundedRectPointAt(arc: number, rect: IRoundedRect): IRoundedRectPoint {
    return roundedRectPointInto(arc, rect, { x: 0, y: 0 });
}

export interface IRoundedRectPointBuffer {
    x: number;
    y: number;
}

export function roundedRectPointInto(
    arc: number, rect: IRoundedRect, out: IRoundedRectPointBuffer,
): IRoundedRectPointBuffer {
    const straightX = Math.max(0, rect.halfWidth - rect.radius);
    const straightY = Math.max(0, rect.halfHeight - rect.radius);
    const arcLength = (Math.PI * rect.radius) / 2;
    const total = roundedRectTotal(rect.halfWidth, rect.halfHeight, rect.radius);
    if (!(total > 0)) {
        out.x = 0;
        out.y = 0;
        return out;
    }
    const distance = Number.isFinite(arc) ? ((arc % total) + total) % total : 0;

    const r = rect.radius;
    const cx = Math.max(0, rect.halfWidth - r);
    const cy = Math.max(0, rect.halfHeight - r);
    let walked = 0;
    for (let index = 0; index < 9; index += 1) {
        const length = segmentLengthAt(index, straightX, straightY, arcLength);
        if (length <= 0) continue;
        if (distance > walked + length) {
            walked += length;
            continue;
        }
        const u = (distance - walked) / length;
        switch (index) {

            case 0:
                out.x = u * cx;
                out.y = rect.halfHeight;
                return out;

            case 1: {
                const phi = (Math.PI / 2) * (1 - u);
                out.x = cx + r * Math.cos(phi);
                out.y = cy + r * Math.sin(phi);
                return out;
            }

            case 2:
                out.x = rect.halfWidth;
                out.y = cy - u * 2 * cy;
                return out;

            case 3: {
                const phi = -(Math.PI / 2) * u;
                out.x = cx + r * Math.cos(phi);
                out.y = -cy + r * Math.sin(phi);
                return out;
            }

            case 4:
                out.x = cx - u * 2 * cx;
                out.y = -rect.halfHeight;
                return out;

            case 5: {
                const phi = -Math.PI / 2 - (Math.PI / 2) * u;
                out.x = -cx + r * Math.cos(phi);
                out.y = -cy + r * Math.sin(phi);
                return out;
            }

            case 6:
                out.x = -rect.halfWidth;
                out.y = -cy + u * 2 * cy;
                return out;

            case 7: {
                const phi = Math.PI - (Math.PI / 2) * u;
                out.x = -cx + r * Math.cos(phi);
                out.y = cy + r * Math.sin(phi);
                return out;
            }

            default:
                out.x = -cx + u * cx;
                out.y = rect.halfHeight;
                return out;
        }
    }
    out.x = 0;
    out.y = rect.halfHeight;
    return out;
}

export function roundedRectHalfHeightAt(x: number, rect: IRoundedRect): number {
    const ax = Math.abs(Number.isFinite(x) ? x : Number.POSITIVE_INFINITY);
    const straight = Math.max(0, rect.halfWidth - rect.radius);
    if (ax <= straight) return rect.halfHeight;
    const dx = ax - straight;
    if (dx >= rect.radius) return 0;
    return rect.halfHeight - rect.radius + Math.sqrt(Math.max(0, rect.radius * rect.radius - dx * dx));
}

const CAP_ARC_STEPS = 3;

function writeCapPoint(out: IRoundedRectPointBuffer[], index: number, x: number, y: number): void {
    let point = out[index];
    if (!point) {
        point = { x: 0, y: 0 };
        out[index] = point;
    }
    point.x = x;
    point.y = y;
}

export interface IRoundedRectCapPathBuffer {
    readonly points: IRoundedRectPointBuffer[];
    count: number;
}

export function createRoundedRectCapPathBuffer(): IRoundedRectCapPathBuffer {
    return { points: [], count: 0 };
}

export function roundedRectCapPath(
    head: number, width: number, rect: IRoundedRect, capRadius: number,
): readonly IRoundedRectPoint[] {
    const buffer = createRoundedRectCapPathBuffer();
    roundedRectCapPathInto(head, width, rect, capRadius, buffer);
    return buffer.points.slice(0, buffer.count);
}

export function roundedRectCapPathInto(
    head: number, width: number, rect: IRoundedRect, capRadius: number, out: IRoundedRectCapPathBuffer,
): IRoundedRectCapPathBuffer {
    const w = Number.isFinite(width) && width > 0 ? width : 0;
    if (!(w > 0)) {
        out.count = 0;
        return out;
    }
    const limit = Number.isFinite(capRadius) && capRadius > 0 ? capRadius : 0;
    const r = Math.min(limit, w / 2);
    if (!(r > 0)) {
        out.count = 0;
        return out;
    }
    const straight = r;
    const points = out.points;
    const scratch = points.length > 0 ? points[0] : (points[0] = { x: 0, y: 0 });
    roundedRectPointInto(head, rect, scratch);
    const tipX = scratch.x;
    const tipY = scratch.y;
    roundedRectPointInto(head - 1, rect, scratch);
    const backX = scratch.x;
    const backY = scratch.y;
    let tx = tipX - backX;
    let ty = tipY - backY;
    const length = Math.hypot(tx, ty);
    if (length > 0) {
        tx /= length;
        ty /= length;
    } else {
        tx = 1;
        ty = 0;
    }
    const nx = -ty;
    const ny = tx;
    const halfWidth = w / 2;

    let count = 0;
    writeCapPoint(points, count++, tipX + nx * -halfWidth, tipY + ny * -halfWidth);
    writeCapPoint(points, count++, tipX + nx * halfWidth, tipY + ny * halfWidth);
    writeCapPoint(points, count++, tipX + tx * straight + nx * halfWidth,
        tipY + ty * straight + ny * halfWidth);
    for (let index = 1; index <= CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / CAP_ARC_STEPS);
        const along = straight + r * Math.sin(phi);
        const across = halfWidth - r + r * Math.cos(phi);
        writeCapPoint(points, count++, tipX + tx * along + nx * across,
            tipY + ty * along + ny * across);
    }
    for (let index = 0; index <= CAP_ARC_STEPS; index += 1) {
        const phi = (Math.PI / 2) * (index / CAP_ARC_STEPS);
        const along = straight + r * Math.cos(phi);
        const across = -(halfWidth - r) - r * Math.sin(phi);
        writeCapPoint(points, count++, tipX + tx * along + nx * across,
            tipY + ty * along + ny * across);
    }
    out.count = count;
    return out;
}
