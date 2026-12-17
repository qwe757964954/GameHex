export interface ISpineArtAttachment {

    worldVerticesLength?: number;
    width?: number;
    height?: number;

    endSlot?: unknown;

    lengths?: unknown;
    computeWorldVertices(...args: unknown[]): void;
}

export interface ISpineArtSlot {
    bone?: unknown;

    color?: { a: number };
    getAttachment(): ISpineArtAttachment | null;
}

export interface ISpineArtSkeleton {
    slots: readonly ISpineArtSlot[];
}

export interface ISpineArtBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
}

export function measureSpineArtBounds(skeleton: ISpineArtSkeleton): ISpineArtBounds | null {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    for (const slot of skeleton.slots) {
        if (slot.color && slot.color.a <= 0.05) continue;
        const attachment = slot.getAttachment();
        if (!attachment) continue;
        if (attachment.endSlot !== undefined || attachment.lengths !== undefined) continue;
        const meshLength = attachment.worldVerticesLength;
        let vertices: Float32Array | null = null;

        if (typeof meshLength === 'number' && meshLength > 0 && meshLength % 2 === 0) {
            vertices = new Float32Array(meshLength);
            attachment.computeWorldVertices(slot, 0, meshLength, vertices, 0, 2);
        } else if ((attachment.width ?? 0) > 0 && (attachment.height ?? 0) > 0) {
            vertices = new Float32Array(8);
            attachment.computeWorldVertices(slot.bone, vertices, 0, 2);
        }

        if (!vertices) continue;
        for (let i = 0; i + 1 < vertices.length; i += 2) {
            const x = vertices[i], y = vertices[i + 1];
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    const width = maxX - minX, height = maxY - minY;
    if (!(width > 0) || !(height > 0)) return null;
    return { minX, minY, maxX, maxY, width, height };
}
