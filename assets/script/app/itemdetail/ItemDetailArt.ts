export const ID_ART_DIR = 'itemdetail';

export const ID_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    panelBg: 'common/ui/panel/cu_tybg',
    rowBg: 'itemdetail/id_row_bg',
    titleGray: 'common/id_title_gray',
    titleGreen: 'itemdetail/id_title_green',
    titleBlue: 'itemdetail/id_title_blue',
    titlePurple: 'itemdetail/id_title_purple',
    titleYellow: 'itemdetail/id_title_yellow',
    titleRed: 'itemdetail/id_title_red',
    titleCaise: 'itemdetail/id_title_caise',

    btn2Gray: 'common/cu_ty_btn10',
    btn2Green: 'common/ui/button/cu_ty_btn21',
    btn2Blue: 'common/ui/button/cu_ty_btn22',
    btn2Red: 'common/cu_ty_btn24',
    redDot: 'common/cm_red_dot',

    arrow: 'itemdetail/id_arrow',
});

export const ID_ART_SLICED: ReadonlySet<string> = new Set<string>([
    'panelBg',
    'rowBg',
    'titleGray',
    'titleGreen',
    'titleBlue',
    'titlePurple',
    'titleYellow',
    'titleRed',
    'titleCaise',
    'btn2Gray',
    'btn2Green',
]);

export const ID_TITLE_KEYS: readonly string[] = Object.freeze([
    'titleGray', 'titleGreen', 'titleBlue', 'titlePurple', 'titleYellow', 'titleRed', 'titleCaise',
]);

export const ID_ART_TILED: ReadonlySet<string> = new Set<string>([]);

const TITLE_ART_PATHS: Readonly<Record<string, string>> = {
    gray: ID_ART_NAMES.titleGray,
    green: ID_ART_NAMES.titleGreen,
    blue: ID_ART_NAMES.titleBlue,
    purple: ID_ART_NAMES.titlePurple,
    yellow: ID_ART_NAMES.titleYellow,
    red: ID_ART_NAMES.titleRed,
    caise: ID_ART_NAMES.titleCaise,
};

export function titleArtPathOf(titleStep: string): string {
    return TITLE_ART_PATHS[titleStep] ?? ID_ART_NAMES.titleGray;
}

export const QUALITY_FRAME_ART_DIR = 'common';

export function qualityFrameArtPath(suffix: string): string {
    return `${QUALITY_FRAME_ART_DIR}/cu_quality_${suffix}`;
}
