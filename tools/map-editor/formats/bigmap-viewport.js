/** 按屏幕坐标锚定缩放。画布比窗口小时居中，不能把留白当成地图的一部分。 */
export function zoomScrollOffset(pointer, scroll, viewport, previousSize, nextSize) {
    if (previousSize <= 0 || nextSize <= viewport) return 0;
    const margin = Math.max(0, (viewport - previousSize) / 2);
    const fraction = Math.max(0, Math.min(1, (scroll + pointer - margin) / previousSize));
    return Math.max(0, Math.min(nextSize - viewport, fraction * nextSize - pointer));
}

/** 缩略图和主图共用同一套逻辑坐标。 */
export function visibleInterval(scroll, viewport, pixels, units) {
    if (pixels <= viewport) return { start: 0, size: units };
    return { start: scroll * units / pixels, size: viewport * units / pixels };
}
