const BIGMAP_INFO_TITLE_TOP_GAP = 46;

const BIGMAP_INFO_ICON_GAP = 30;

const BIGMAP_INFO_ICON_BODY_GAP = 12;

const BIGMAP_INFO_ACTION_BOTTOM_GAP = 46;

const BIGMAP_INFO_BODY_BOTTOM_GAP_ACTIONS = 78;

const BIGMAP_INFO_BODY_BOTTOM_GAP_IDLE = 30;

const BIGMAP_INFO_PADDING_X = 28;

const BIGMAP_INFO_MIN_ICON_HEIGHT = 56;

const BIGMAP_INFO_MIN_BODY_HEIGHT = 40;

const BIGMAP_INFO_ACTION_GAP = 76;

export interface IBigMapInfoLayoutInput {
    readonly panelWidth: number;
    readonly panelHeight: number;

    readonly lines: number;
    readonly lineHeight: number;

    readonly hasPrimary: boolean;

    readonly hasSecondary: boolean;

    readonly iconHeight: number;
}

export interface IBigMapInfoLayout {

    readonly centerX: number;
    readonly titleY: number;
    readonly iconVisible: boolean;
    readonly iconSize: number;
    readonly iconY: number;
    readonly bodyY: number;
    readonly bodyHeight: number;
    readonly bodyWidth: number;
    readonly actionY: number;
    readonly secondaryX: number;
    readonly primaryX: number;

    readonly bodyClipped: boolean;
}

export function bigMapInfoLayout(input: IBigMapInfoLayoutInput): IBigMapInfoLayout {
    const panelWidth = Math.max(1, input.panelWidth);
    const panelHeight = Math.max(1, input.panelHeight);
    const lineHeight = Math.max(1, input.lineHeight);
    const lines = Math.max(1, Math.floor(input.lines) || 1);
    const hasActions = input.hasPrimary || input.hasSecondary;

    const titleY = panelHeight / 2 - BIGMAP_INFO_TITLE_TOP_GAP;
    const bodyBottom = -panelHeight / 2
        + (hasActions ? BIGMAP_INFO_BODY_BOTTOM_GAP_ACTIONS : BIGMAP_INFO_BODY_BOTTOM_GAP_IDLE);

    const bodyTopLimit = titleY - 34;
    const bodyNeeded = lines * lineHeight + 8;

    const room = Math.max(0, bodyTopLimit - (bodyBottom + bodyNeeded) - BIGMAP_INFO_ICON_BODY_GAP);
    const iconVisible = input.iconHeight > 0 && room >= BIGMAP_INFO_MIN_ICON_HEIGHT;
    const iconSize = iconVisible ? Math.min(input.iconHeight, room) : 0;
    const iconY = iconVisible ? titleY - BIGMAP_INFO_ICON_GAP - iconSize / 2 : titleY - BIGMAP_INFO_ICON_GAP;
    const bodyTop = iconVisible ? iconY - iconSize / 2 - BIGMAP_INFO_ICON_BODY_GAP : bodyTopLimit;
    const bodyHeight = Math.max(BIGMAP_INFO_MIN_BODY_HEIGHT, bodyTop - bodyBottom);

    const actionY = -panelHeight / 2 + BIGMAP_INFO_ACTION_BOTTOM_GAP;

    const bothActions = input.hasPrimary && input.hasSecondary;
    const secondaryX = bothActions ? -BIGMAP_INFO_ACTION_GAP : 0;
    const primaryX = bothActions ? BIGMAP_INFO_ACTION_GAP : 0;

    return {
        centerX: 0,
        titleY,
        iconVisible,
        iconSize,
        iconY,
        bodyY: (bodyTop + bodyBottom) / 2,
        bodyHeight,
        bodyWidth: Math.max(1, panelWidth - BIGMAP_INFO_PADDING_X * 2),
        actionY,
        secondaryX,
        primaryX,
        bodyClipped: bodyHeight < bodyNeeded,
    };
}
