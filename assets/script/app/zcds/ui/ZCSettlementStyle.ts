export const ZC_SETTLEMENT_STYLE = {

    mvpArt: {

        spineNodeName: 'spine',

        idleAnimation: 'idle',

        artHeightRatio: 1.09,

        canvasFallbackRatio: 0.97,

        maxHeadTopInBlock: 91,
    } as const,
} as const;

export function calcMvpEffectiveArtHeight(
    desiredHeight: number,
    footInBlock: number,
    maxHeadTopInBlock: number = ZC_SETTLEMENT_STYLE.mvpArt.maxHeadTopInBlock,
): number {
    const maxAllowed = Math.max(0, maxHeadTopInBlock - footInBlock);
    return Math.min(desiredHeight, maxAllowed);
}
