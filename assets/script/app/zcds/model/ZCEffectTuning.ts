export const ZC_EFFECT_TUNING = {
    blinkSeconds: 0.75,
    boltSeconds: 20 / 30,
    chainSeconds: 20 / 30,
    chainStepSeconds: 0.05,
    chainFadeStep: 0.12,
    chainFadeFloor: 0.4,
    dashSeconds: 0.3,
    dashGuardSeconds: 17 / 12,
    quakeStrikeSeconds: 29 / 24,
    fanSweepSeconds: 19 / 24,
    meteorSlamSeconds: 33 / 24,

    healAuraSeconds: 1.0,
    singleStrikeSeconds: 8 / 12,
    trapSpawnSeconds: 12 / 30,
    trapExpireSeconds: 18 / 30,
    hurricaneTouchSeconds: 0.05,
    barrageScatterRadius: 15,
    barrageFlightSpeed: 300,
    barrageDefaultInterval: 0.4,
    barrageMinFlightSeconds: 0.12,
    barrageImpactReferenceRadius: 80,
    impactEffectSeconds: 0.5,
    projectileFadeSeconds: 0.18,
    eventSeconds: 0.3,
    shockwaveEventSeconds: 0.35,
    defaultAttackTravelSeconds: 0.32,
    defaultProjectileSpeed: 500,
} as const;

export const ZC_EFFECT_SCALE = {

    screenPxPerLogic: 0.76875,

    burstPrefabScreenWidth: 282,

    rayBeamReferenceHalfLength: 374,

    rangeRingReferenceRadius: 256,
    beamMinLength: 6,

    missileImpactScreenWidth: 123,
    summonAuraCoverScale: 1.99,
    summonAuraRingHalfScreenX: 91.9,
    summonAuraRingHalfScreenY: 36.05,
    selfAuraLandingAngleDegrees: 180,
    selfAuraLandingSeconds: 0.5,
} as const;

export const ZC_EFFECT_STATUS_PREFIX = {
    boltNumb: 'numb',
    burstGuard: '__burstguard',
    dashGuard: '__dashguard',
    dashVulnerable: '__dashvuln',
    fanSlow: '__fanslow',
    splashSlow: '__shotslow',
    singleStrikeStun: '__stunstrike',
    singleStrikeHaste: '__strikehaste',
} as const;

export const ZC_IMPACT_ANCHOR_RATIO = {
    target: 0,
    midpoint: 0.5,
} as const;

export const ZC_TOWER_FIRE_PULSE_STRETCH = 1.1;
