/**
 * 冒险（领地）页与基地 / 大地图顶栏共用的顶部留白口径。
 *
 * 三处 TopHud 必须落在同一纵向位置：普通屏留 `edgeMargin`，长屏按
 * 超出标准宽高比的高度折半补，但不超过 `longScreenTop`；安全区更大时取安全区。
 * 抽成纯 TS 供 `MainHudLayout` 与 `BigMapPageLayout` 共用，避免两份公式漂移。
 */
export interface IHudTopLayoutConfig {
    readonly edgeMargin: number;
    readonly longScreenTop: number;
    readonly standardAspect: number;
}

export const MAIN_HUD_TOP_LAYOUT: IHudTopLayoutConfig = Object.freeze({
    edgeMargin: 16,
    longScreenTop: 131,
    standardAspect: 1280 / 720,
});

export function resolveMainHudTop(
    width: number,
    height: number,
    safeTop: number,
    config: IHudTopLayoutConfig = MAIN_HUD_TOP_LAYOUT,
): number {
    const extraHeight = Math.max(0, height - width * config.standardAspect);
    const longScreenInset = Math.min(
        config.longScreenTop - config.edgeMargin,
        extraHeight / 2,
    );
    return config.edgeMargin + Math.max(longScreenInset, safeTop);
}
