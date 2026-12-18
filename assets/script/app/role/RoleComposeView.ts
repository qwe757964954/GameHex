import type { IRoleGemEntry } from './RoleTypes';

export interface IRoleComposeMaterial {
    readonly id: string;
    readonly count: number;
}

export interface IRoleComposeGem {
    readonly quality: number;
    readonly iconKey: string;
}

export interface IRoleComposeChip {
    readonly quality: number;
    readonly count: number;
    readonly iconKey: string;
}

export interface IRoleComposeQuality {
    readonly quality: number;
    readonly consume: number;
    readonly iconKey: string;
}

export interface IRoleComposeView {
    readonly materials: readonly IRoleComposeChip[];
    readonly outputs: readonly IRoleComposeChip[];
    readonly gemCount: number;
    readonly outputCount: number;
    readonly topQuality: number;
}

export const ROLE_COMPOSE_HIGH_QUALITY = 5;

export function buildRoleComposeView(
    materials: readonly IRoleComposeMaterial[],
    find: (id: string) => IRoleComposeGem | null,
    qualities: readonly IRoleComposeQuality[],
): IRoleComposeView {
    const countById = new Map<string, number>();
    let gemCount = 0;
    for (const material of materials) {
        const count = Math.max(0, Math.floor(material.count) || 0);
        if (count <= 0) continue;
        countById.set(material.id, (countById.get(material.id) ?? 0) + count);
        gemCount += count;
    }

    const materialByQuality = new Map<number, IRoleComposeChip>();
    let topQuality = 0;
    for (const [id, count] of countById) {
        const gem = find(id);
        const quality = Math.max(0, Math.floor(gem?.quality ?? 0) || 0);
        const iconKey = gem?.iconKey ?? '';
        if (quality <= 0) continue;
        if (quality > topQuality) topQuality = quality;
        const prev = materialByQuality.get(quality);
        materialByQuality.set(quality, {
            quality,
            count: (prev?.count ?? 0) + count,
            iconKey: prev?.iconKey || iconKey,
        });
    }

    const qualityInfo = new Map<number, IRoleComposeQuality>();
    for (const row of qualities) {
        const q = Math.floor(row.quality) || 0;
        if (q > 0) qualityInfo.set(q, row);
    }

    const outputByQuality = new Map<number, IRoleComposeChip>();
    for (const chip of materialByQuality.values()) {
        const next = qualityInfo.get(chip.quality + 1);
        const consume = Math.max(0, Math.floor(next?.consume ?? 0) || 0);
        if (!next || consume <= 0) continue;
        const produced = Math.floor(chip.count / consume);
        if (produced <= 0) continue;
        const prev = outputByQuality.get(next.quality);
        outputByQuality.set(next.quality, {
            quality: next.quality,
            count: (prev?.count ?? 0) + produced,
            iconKey: prev?.iconKey || next.iconKey,
        });
    }

    const sortedMaterials = Array.from(materialByQuality.values())
        .sort((a, b) => a.quality - b.quality);
    const sortedOutputs = Array.from(outputByQuality.values())
        .sort((a, b) => a.quality - b.quality);
    const outputCount = sortedOutputs.reduce((sum, chip) => sum + chip.count, 0);

    return {
        materials: sortedMaterials,
        outputs: sortedOutputs,
        gemCount,
        outputCount,
        topQuality,
    };
}

export function composeGemOf(gem: IRoleGemEntry): IRoleComposeGem {
    return { quality: gem.quality, iconKey: gem.iconKey };
}
