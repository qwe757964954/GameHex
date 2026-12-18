export interface IRewardAmountPairLayout {
    readonly groupWidth: number;
    readonly numX: number;
    readonly suffixX: number;
}

export function rewardAmountPairLayout(
    baseWidth: number,
    suffixWidth: number,
    baseX: number,
    anchorX = 0.5,
): IRewardAmountPairLayout | null {
    if (!Number.isFinite(baseWidth) || !Number.isFinite(suffixWidth) || !Number.isFinite(baseX)) return null;
    if (!Number.isFinite(anchorX) || anchorX < 0 || anchorX > 1) return null;
    if (!(baseWidth > 0) || !(suffixWidth > 0)) return null;
    const groupWidth = baseWidth + suffixWidth;
    const center = baseX + (0.5 - anchorX) * baseWidth;
    const left = center - groupWidth / 2;
    return { groupWidth, numX: left + anchorX * groupWidth, suffixX: left + baseWidth };
}
