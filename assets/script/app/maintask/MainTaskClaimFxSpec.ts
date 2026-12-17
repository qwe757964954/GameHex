import { MAIN_TASK_THEME_COLORS } from './MainTaskPalette';

export const MAIN_TASK_CLAIM_FX = Object.freeze({

    edgePeriod: 1.8,
    edgeAlphaMin: 72,
    edgeAlphaMax: 255,

    edgeLineWidth: 2,

    edgeGlowWidth: 6,
    edgeGlowAlpha: 78,

    edgeInset: 1,

    edgeRadius: 5,

    sweepPeriod: 3.2,
    sweepBandRatio: 0.34,
    sweepFadeRatio: 0.2,
    sweepAlphaMax: 176,

    sweepAngleDeg: -16,
    sweepBands: Object.freeze([Object.freeze([26, 0.26] as const), Object.freeze([15, 0.55] as const), Object.freeze([7, 1] as const)]),

    sweepHeightRatio: 0.9,

    sweepOverrun: 34,

    sweepAlphaThreshold: 0.1,

    rgb: MAIN_TASK_THEME_COLORS.claimEdge,

    sweepRgb: MAIN_TASK_THEME_COLORS.sweep,
} as const);

export const MAIN_TASK_SPARK = Object.freeze({

    count: 7,

    lifeSeconds: 1.2,

    birthSpreadRatio: 0.6,

    birthOffsetRatio: -0.3,

    easeOut: 1,

    driftPx: 3.5,

    radiusMin: 1.6,
    radiusMax: 3,

    haloRadiusScale: 1.9,
    haloAlphaScale: 0.55,

    growInRatio: 0.3,

    fadeInRatio: 0.16,
    fadeOutRatio: 0.62,

    alphaMax: 235,

    peakAboveEdgeGlowPx: 7,

    rgb: MAIN_TASK_THEME_COLORS.spark,

    haloRgb: MAIN_TASK_THEME_COLORS.sparkHalo,
} as const);

export const MAIN_TASK_EDGE_PATROL = Object.freeze({

    trailPx: 150,

    cycleSeconds: 5.6,

    insetPx: 2,

    coreWidthPx: 8,
    haloWidthPx: 11,

    haloAlpha: 0.34,

    headRadiusPx: 3,

    segments: 25,

    rgb: MAIN_TASK_THEME_COLORS.patrol,
} as const);
