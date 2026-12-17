import { ZCCombatEventType, type ZCAttackTrait, type ZCCardRarity, type ZCCardType, type ZCUnitId, type ZCUnitDefinition } from './ZCCombatCatalog';

export type { ZCCombatEventType };
import type { ZCFaction, ZCOwner } from './ZCMapConfig';
import type { ZCGateEffect } from './ZCNeutralResourceGroup';
import type { ZCPvpTileType } from './ZCPvpTileRules';
import type { ZCStatusSystemSnapshot } from './ZCStatusEffect';
import type { ZCLegacyBuffApplication } from './ZCLegacySkillEffect';
import type { IZCAiArtifactState } from './systems/ZCArtifactSystem';

export type DeepReadonly<T> = T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

export enum ZCDamageSourceKind {
    Unit = 'unit',
    Building = 'building',
    Artifact = 'artifact',
}

export interface ZCDamageSource {
    owner: ZCFaction;
    kind: ZCDamageSourceKind;
    unitId?: number;

    projectileId?: number;

    floatTextKind?: ZCCombatFloatTextKind;

    floatTextValueOffset?: number;

    attackerTrait?: ZCAttackTrait;

    muteFloatText?: boolean;

    ranged?: boolean;
}

export enum ZCGameStatus {
    Playing = 'playing',
    Victory = 'victory',
    Defeat = 'defeat',
    Draw = 'draw',
}

export enum ZCBuildingType {
    None = 'none',
    Hq = 'hq',
    Mine = 'mine',
    Barracks = 'barracks',
    Tower = 'tower',
}

export enum ZCTileState {
    Occupied = 'occupied',
    Occupiable = 'occupiable',
    Developable = 'developable',
    Developed = 'developed',
    Ruins = 'ruins',
}

export enum ZCUnitBattleState {
    Born = 'born',
    Target = 'target',
    MoveForward = 'moveForward',
    Move = 'move',
    WaitAttack = 'waitAttack',
    Attack = 'attack',
    Idle = 'idle',
    Dead = 'dead',
}

export enum ZCCombatTargetKind {
    Unit = 'unit',
    Wall = 'wall',
    Building = 'building',
}

export enum ZCCombatFloatTextKind {
    Damage = 'damage',
    Critical = 'critical',
    Restraint = 'restraint',
    Resisted = 'resisted',
    Execute = 'execute',
    Artifact = 'artifact',
}

export enum ZCExtraFloatTextKind {
    Heal = 'heal',
    Miss = 'miss',
    Gold = 'gold',
    GoldIncome = 'goldincome',
}

export type ZCFloatTextKind = ZCCombatFloatTextKind | ZCExtraFloatTextKind;

export interface ZCHexState {
    neutralFeature?: IZCNeutralFeatureState;
    id: number;
    owner: ZCFaction;
    state: ZCTileState;
    building: ZCBuildingType;
    tier: number;
    hp: number;
    maxHp: number;

    wallHp: number;
    wallMaxHp: number;

    wallLevel?: number;

    wallBurstDone?: boolean;

    wallBreachedEdge?: number | null;
    developmentCost: number;

    tileType: ZCPvpTileType | null;

    developmentResolved: boolean;
    cardId: string | null;

    towerId?: number;

    neutralResourceId?: number | null;

    constructionRemainingSeconds: number;
    constructionTotalSeconds: number;
    captureOwner: ZCOwner | null;

    captureSeconds: number;
}

export interface ZCUnitState {
    captain?: boolean;
    captainPhase?: 'patrol' | 'combat' | 'return';
    captainAnchorHexId?: number | null;
    captainPatrolX?: number;
    captainPatrolY?: number;
    captainPatrolWaitUntil?: number;
    neutralReinforcement?: boolean;

    defenceBoss?: boolean;

    summonUntil?: number;

    summonMasterId?: number;

    summonSlot?: number;

    summonSlotAngles?: readonly number[];

    summonSlotRadius?: number;

    summonLeashRadius?: number;

    summonLeashRadiusY?: number;

    summonAlpha?: number;

    summonIndependent?: boolean;

    summonFiredCount?: number;

    roarReadyAt?: number;

    stormReadyAt?: number;

    rayFiredCount?: number;

    fireFiredCount?: number;

    killCount?: number;

    teamBuffReadyAt?: number;

    teamBuffWindowEnd?: number;

    teamBuffUntil?: number;

    teamBuffKillBase?: number;

    teamBuffExtendUsed?: number;

    portalFlight?: { fromHexId: number; barracksHexId: number; startedAt: number };
    inheritedStats?: Pick<ZCUnitDefinition, 'attack' | 'moveSpeed' | 'attackInterval' | 'attackRange' | 'bodyRadius'>
        & Partial<Pick<ZCUnitDefinition, 'maxHp'>>;
    gateSize?: 'enlarge' | 'shrink';
    gateScale?: number;

    bodyScale?: number;
    gateMoveMultiplier?: number;
    gateAttackSpeedMultiplier?: number;
    gateDamageMultiplier?: number;
    gateHpFlat?: number;
    id: number;
    owner: ZCOwner;

    unitId: ZCUnitId;
    cardId: string;
    tier: number;
    sourceHexId: number;
    targetHexId: number | null;
    progress: number;
    hp: number;
    maxHp: number;

    attackMultiplier?: number;

    shield?: number;
    battleState: ZCUnitBattleState;
    stateTime: number;
    targetUnitId: number | null;
    targetWallHexId: number | null;
    targetBuildingHexId: number | null;
    nextAttackAt: number;
    waitUntil: number;
    attackHitDone: boolean;

    chase?: { x: number; y: number; startedAt: number };

    moveStall?: { x: number; y: number; since: number; retries: number };

    marchSteerHexId?: number;

    marchPrevHexId?: number;

    unreachableHex?: { id: number; until: number };

    disengagedUnitIds?: readonly number[];

    charging?: boolean;

    dashX?: number;
    dashY?: number;

    dashUntil?: number;

    dashRecoverUntil?: number;
    hatredUnitId: number | null;
    hatredUntil: number;
    facingRadians: number;
    deathRemoveAt: number;

    marchAngle: number | null;

    freeX: number;
    freeY: number;

    completedAttackCount?: number;

    empoweredReadyAt?: number;

    secondaryReadyAt?: number;

    shieldExpireAt?: number;

    burstShotsLeft?: number;

    burstNextAt?: number;

    burstInterval?: number;

    burstDamageRate?: number;

    lowHpGuardFiredAt?: number;

    passiveStatusApplied?: boolean;

    retaliateSlowPct?: number;

    retaliateUntil?: number;

    selfCastReadyAt?: number;

    auraReadyAt?: number;

    auraFiredCount?: number;

    counterFiredCount?: number;

    trapFiredCount?: number;

    boltReadyAt?: number;

    trapReadyAt?: number;

    chainReadyAt?: number;

    summonReadyAt?: number;

    castActionUntil?: number;

    castHoldUntil?: number;

    strikeReadyAt?: number;

    strikeFiredCount?: number;

    strikeUntil?: number;

    strikeNextAt?: number;

    strikeRetryAt?: number;

    blinkReadyAt?: number;

    splashReadyAt?: number;

    burstReadyAt?: number;

    venomReadyAt?: number;

    fanReadyAt?: number;

    singleReadyAt?: number;

    chargeReadyAt?: number;

    dashReadyAt?: number;

    windReadyAt?: number;

    barrageFiredCount?: number;

    barrageShotsLeft?: number;

    barrageNextAt?: number;

    blinkCloneAt?: number;

    blinkCloneX?: number;

    blinkCloneY?: number;

    dashChainPendingAt?: number;

    dashChainTargetId?: number;

    dashChainIds?: number[];
    dashChainIndex?: number;

    dashChainReturnX?: number;
    dashChainReturnY?: number;
}

export interface IZCMonsterPatrolState {
    fromHexId: number;
    toHexId: number;
    startedAt: number;
    durationSeconds: number;
    pausedAt?: number;
}

export interface IZCNeutralFeatureState {
    claimed: boolean;
    gateId?: number;
    cooldownSeconds?: number;
    usesRemaining?: number;
    portalAt?: number;
    startedAt?: number;
    lineProgress?: number;
    lineDamage?: number;
    hitUnitIds?: number[];
    mowerOwner?: ZCOwner;
    effect?: ZCGateEffect;
    readyAt?: number;
    windowUntil?: number;
    insideUnitIds?: readonly number[];
    lineHexIds?: readonly number[];
    portalExitId?: number;
    awake?: boolean;
    targetUnitId?: number | null;
    nextAttackAt?: number;
    attackStartedAt?: number;
    attackTargetUnitId?: number;
    monsterFacing?: 1 | -1;
    monsterResourceId?: number;
    unlockedOwners?: ZCOwner[];
    focusOwners?: ZCOwner[];
    focusReadyAt?: Partial<Record<ZCOwner, number>>;
    retaliationUnitIds?: number[];
    disengagedAt?: number;
    regenUpdatedAt?: number;
    patrol?: IZCMonsterPatrolState;
}

export enum ZCCombatAudioCue {
    Attack = 'attack',
    Skill = 'skill',
    Explosion = 'explosion',
    Mute = 'mute',
}

export interface ZCCombatAudioCueEvent {
    id: number;
    owner: ZCOwner;
    trait: ZCAttackTrait;
    kind: Exclude<ZCCombatAudioCue, ZCCombatAudioCue.Mute>;
    startedAt: number;
}

export interface ZCCombatEvent {
    id: number;
    type: ZCCombatEventType;
    owner: ZCOwner;
    sourceUnitId: number;
    targetUnitId: number | null;
    skillId: number;
    skillName: string;
    effectKey: string | null;
    projectileKey: string | null;
    effectPrefabPath?: string | null;

    audioCue?: ZCCombatAudioCue;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    radius: number;
    damage: number;
    empowered: boolean;
    startedAt: number;
    durationSeconds: number;

    flightSeconds?: number;

    beamHold?: boolean;

    growSeconds?: number;

    growFrom?: number;

    spineAnimation?: string;

    spineLoop?: boolean;

    overlayFx?: boolean;

    followSourceUnit?: boolean;

    iceSlamHoldSeconds?: number;

    aimAtX?: number;
    aimAtY?: number;

    angleDegrees?: number;

    flipX?: boolean;

    visualLiftPx?: number;

    dropFromPx?: number;

    flyFromX?: number;
    flyFromY?: number;

    flyInSeconds?: number;

    flyArcPx?: number;

    flyToX?: number;
    flyToY?: number;

    flySwayPx?: number;

    slideFromX?: number;
    slideFromY?: number;

    slideStartAt?: number;

    slideSeconds?: number;

    effectScale?: number;

    effectAlpha?: number;

    tint?: readonly [number, number, number];

    followFromUnitId?: number | null;

    followToUnitId?: number | null;

    followPieceIndex?: number;

    followPieceCount?: number;

    stretchAlongAxis?: number;
}

export interface ZCProjectileState extends ZCCombatEvent {
    type: typeof ZCCombatEventType.Projectile;
    targetKind: ZCCombatTargetKind;
    targetId: number;
    sourceCardId: string;

    baseDamage: number;
    x: number;
    y: number;
    previousX: number;
    previousY: number;
    velocityX: number;
    velocityY: number;
    collisionRadius: number;

    sizeScale?: number;
    canHitAir: boolean;

    zoneDuration?: number;
    zoneWaves?: number;
    zoneSlow?: number;

    zoneDamage?: number;

    remainingPierces?: number;

    pierceFalloff?: number;

    hitUnitIds?: number[];

    allyHealPct?: number;

    allyHealLeft?: number;

    allyHealIds?: number[];

    executeChance?: number;

    criticalHit?: boolean;

    onHitStatusId?: string;

    legacyBuffs?: ZCLegacyBuffApplication[];

    splashRadius?: number;

    splashDamageRate?: number;

    splashFalloff?: number;

    impactEffectPrefabPath?: string | null;

    burstRadius?: number;

    burstDamage?: number;

    burstSecondDamage?: number;

    burstSecondDelay?: number;

    burstEffectSeconds?: number;

    quakeDamage?: number;

    quakeRadius?: number;

    quakeEffectSeconds?: number;

    arcOffset?: number;

    ignoresMidAirCollision?: boolean;

    explodeOnArrival?: boolean;

    arriveRadius?: number;

    arriveDamage?: number;

    hurricaneRadius?: number;

    hurricaneSeconds?: number;

    hurricaneDamage?: number;

    hurricanePrefabPath?: string | null;

    impactEffectScale?: number;

    attackerTrait?: ZCAttackTrait;
}

export interface ZCFloatText {
    id: number;
    kind: ZCFloatTextKind;

    owner: ZCOwner;

    takenFromPlayer?: true;

    dealtByPlayer?: true;

    value: number;

    appliedDamage?: number;

    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

export type ZCHitFxSurface = ZCCombatTargetKind;

export interface ZCHitFx {
    id: number;

    trait: ZCAttackTrait;

    owner: ZCFaction;

    surface: ZCHitFxSurface;

    targetScale: number;

    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

export interface ZCSkillAnnounce {
    id: number;

    cardId: string;

    skillId: number;

    skillName: string;

    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

export interface ZCArtifactCast {
    id: number;
    owner: ZCOwner;

    artifactName: string;
    startedAt: number;
    durationSeconds: number;
}

export interface ZCCardReveal {
    monsterClaim?: boolean;

    randomTile?: boolean;
    id: number;
    cardId: string;
    owner: ZCOwner;
    building: ZCBuildingType;
    tier: number;
    cardName: string;

    unitId: string | null;

    luckText: string;
    hexId: number;
    x: number;
    y: number;

    startedAt: number;
    durationSeconds: number;
}

export interface ZCHexActivation {
    id: number;
    hexId: number;

    owner?: ZCOwner;

    hasCardReveal: boolean;

    cardRarity: number;
    startedAt: number;
    durationSeconds: number;
}

export interface ZCBuildingShake {
    id: number;
    hexId: number;

    stretch?: number;
}

export interface ZCBuildingDestruction {
    id: number;
    hexId: number;
}

export interface ZCMonsterDeath {
    id: number;
    hexId: number;
}

export interface ZCNeutralReward {
    id: number;
    hexId: number;
    itemId: number;
    owner: ZCOwner;
    gold: number;
    artifactCharge: number;
    startedAt: number;
    durationSeconds: number;
}

export interface ZCArtifactChargeGain {
    id: number;
    hexId: number;

    amount: number;
    startedAt: number;
    durationSeconds: number;
}

export enum ZCBuildingPhase {
    Construction = 'construction',
    Income = 'income',
    Spawn = 'spawn',
    Attack = 'attack',
}

export interface ZCBuildingCooldownState {
    phase: ZCBuildingPhase;
    progress: number;
    remainingSeconds: number;
    totalSeconds: number;
    ready: boolean;
}

export type OwnerNumberRecord = Record<ZCOwner, number>;
type OwnerTypeRecord = Record<ZCOwner, Record<Exclude<ZCCardType, ZCCardType.Captain>, number>>;

export interface ZCCombatTarget {
    kind: ZCCombatTargetKind;
    id: number;
    x: number;
    y: number;
    bodyRadius: number;
    cardId: string | null;
}

export interface ZCSnapshot {
    version: 4;
    mapId?: string;

    configHash?: string;
    elapsedSeconds: number;

    pendingSeconds?: number;

    nextDefenceWaveIndex?: number;
    durationSeconds: number;
    playerGold: number;
    enemyGold: number;

    goldByOwner?: OwnerNumberRecord;

    artifactReadyUses: number;
    artifactCharge: number;
    artifactCooldown: number;
    enemyFrozenSeconds: number;
    aiArtifacts?: Partial<Record<ZCOwner, IZCAiArtifactState>>;
    status: ZCGameStatus;
    resultReason: string;
    hexes: ZCHexState[];
    units: ZCUnitState[];
    nextUnitId: number;
    incomeClock: number;
    aiClock: number;
    towerClock: number;
    spawnClocks: Record<string, number>;
    drawCursor: OwnerNumberRecord;
    allRandomNonGoldDraws: OwnerNumberRecord;
    builtTypeCounts: OwnerTypeRecord;
    combatEvents: ZCCombatEvent[];
    projectiles: ZCProjectileState[];
    nextCombatEventId: number;

    statusEffects?: ZCStatusSystemSnapshot;

    groundZones: ZCGroundZoneState[];

    pendingSummons?: IZCPendingSummon[];

    pendingBarracksSpawns?: IZCPendingBarracksSpawn[];

    artifactPendingAt?: number[];
}

export interface IZCPendingBarracksSpawn {

    spawnAtSeconds: number;
    owner: ZCOwner;
    cardId: string;
    tier: number;

    spawnHexId: number;

    portalHexId?: number;

    barracksHexId: number;
    x: number;
    y: number;

    maxCount: number;
}

export interface IZCPendingSummon {

    fxAtSeconds: number;

    spawnAtSeconds: number;

    fxPlayed?: boolean;
    owner: ZCOwner;
    cardId: string;
    tier: number;
    sourceHexId: number;

    masterId: number;
    skillId: number;
    skillName: string;

    effectPrefabPath?: string;

    x: number;

    y: number;
    maxHp: number;
    attack: number;
    moveSpeed: number;
    attackInterval: number;
    attackRange: number;
    bodyRadius: number;

    summonUntil?: number;

    summonAlpha?: number;

    summonIndependent?: boolean;
}

export interface ZCGroundZoneState {
    x: number;
    y: number;
    radius: number;

    owner: ZCOwner;
    sourceUnitId: number;
    skillId: number;
    skillName: string;
    effectPrefabPath?: string | null;

    remainingSeconds: number;

    wavesLeft: number;

    nextWaveAt: number;

    waveInterval: number;

    damage: number;

    floatTextKind?: ZCCombatFloatTextKind;

    slowRatio: number;

    expireDamage?: number;

    expireStatusId?: string;

    expireStatusDuration?: number;

    moveVelocityX?: number;

    moveVelocityY?: number;

    hitUnitIds?: number[];

    maxHits?: number;

    damageFalloff?: number;

    holdVisual?: boolean;

    muteWaveVisual?: boolean;

    visualEventId?: number;

    growSeconds?: number;

    growFrom?: number;

    approachSpeed?: number;

    approachTargetId?: number;

    sprintRange?: number;

    sprintSpeed?: number;

    arriveWander?: boolean;

    approachSeconds?: number;

    chaseGoalX?: number;

    chaseGoalY?: number;

    sprinting?: boolean;

    visualAnimation?: string;

    followUnitId?: number;

    followForward?: number;

    hitStatusId?: string;

    hitStatusChance?: number;

    hitStatusSeconds?: number;

    waveMaxTargets?: number;

    casterLiftPx?: number;

    rectHalfLength?: number;

    rectHalfHeight?: number;

    angleDegrees?: number;

    facingLeft?: boolean;

    expireEffectScale?: number;

    visualLiftPx?: number;

    contactRadius?: number;

    contactDamage?: number;

    expirePrefabPath?: string | null;

    expireFxSeconds?: number;

    visualDelaySeconds?: number;

    hitOncePerUnit?: boolean;

    flightSeconds?: number;

    flightTotalSeconds?: number;

    flightArcPx?: number;

    flightVisualPath?: string | null;

    expireRequiresContact?: boolean;

    contactTriggered?: boolean;

    wanderSpeed?: number;

    wanderTurnSeconds?: number;

    wanderNextTurnAt?: number;

    wanderAngleRadians?: number;

    wanderTurnRate?: number;

    pullSpeed?: number;

    pullRadius?: number;

    effectScale?: number;

    tint?: [number, number, number];
}

export enum ZCActionFailureReason {
    InsufficientGold = 'insufficientGold',
}

export interface ZCActionResult {
    ok: boolean;

    message?: string;

    reason?: ZCActionFailureReason;
}

export interface ZCDevelopResult extends ZCActionResult {

    readonly cardRarity?: ZCCardRarity;
}

export interface ZCScoreBreakdown {
    territory: number;
    mainCityHp: number;
    unitCount: number;
    totalUnitHp: number;
}
