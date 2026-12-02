/** 战斗特效时长（秒）、缩放基准与状态 ID 前缀 */

export const ZC_EFFECT_TUNING = {
    blinkSeconds: 0.75,              // 18 帧 @ 24fps
    boltSeconds: 20 / 30,            // 20 帧 @ 30fps，boltDelay 0.15 落在第 5 帧
    chainSeconds: 20 / 30,
    chainStepSeconds: 0.05,          // 仅表现错帧，结算仍同帧完成
    chainFadeStep: 0.12,
    chainFadeFloor: 0.4,
    dashSeconds: 0.3,
    dashGuardSeconds: 17 / 12,       // 17 帧 @ 12fps
    quakeStrikeSeconds: 29 / 24,     // 29 帧 @ 24fps，需覆盖完整 clip
    fanSweepSeconds: 19 / 24,        // 19 帧 @ 24fps（机甲菇_武器绞杀，全透明帧已剔除）
    meteorSlamSeconds: 33 / 24,      // 33 帧 @ 24fps（运动霸_砸落技能，无全透明帧）
    /**
     * 通用治疗特效的骨骼动画片段时长（1.0 秒），需与骨骼二进制数据内最长槽位时间轴保持严格一致，否则会导致提前截断或首尾停帧。
     */
    healAuraSeconds: 1.0,
    singleStrikeSeconds: 8 / 12,     // 8 帧 @ 12fps
    trapSpawnSeconds: 12 / 30,       // 12 帧 @ 30fps
    trapExpireSeconds: 18 / 30,      // 18 帧 @ 30fps
    hurricaneTouchSeconds: 0.05,     // 20Hz 每步判定一次
    barrageScatterRadius: 15,        // 逻辑 px
    barrageFlightSpeed: 300,         // 逻辑 px/s
    barrageDefaultInterval: 0.4,
    barrageMinFlightSeconds: 0.12,   // 防止贴脸出手帧瞬爆
    barrageImpactReferenceRadius: 80,// 逻辑 px，缩放 1.0 基准
    impactEffectSeconds: 0.5,
    projectileFadeSeconds: 0.18,
    eventSeconds: 0.3,
    shockwaveEventSeconds: 0.35,
    defaultAttackTravelSeconds: 0.32,
    defaultProjectileSpeed: 500,     // 逻辑 px/s
} as const;

/** 屏上 px 与逻辑 px 换算及 prefab 缩放基准 */
export const ZC_EFFECT_SCALE = {
    /** combatDistanceScale(0.3) * 视图缩放比(2.5625) */
    screenPxPerLogic: 0.76875,
    /** 普攻爆炸 prefab 屏上宽：UITransform 141 * 节点缩放 2.0 */
    burstPrefabScreenWidth: 282,
    /** 射线集束 prefab 基准半长（逻辑 px，对应可见宽 575 屏上 px） */
    rayBeamReferenceHalfLength: 374,
    /** 技能范围白环在基础倍率下的横向屏幕像素半径（纵向按透视比 0.8361 等比缩放）。 */
    rangeRingReferenceRadius: 256,
    beamMinLength: 6,                // 视图 px，防止贴脸缩成 0 不可见
    /**
     * `镭射飞龙_导弹技能命中` 在目录 `nodeScale` 下的屏上可见宽（px）。
     *
     * 推法：prefab 可见宽 202 × 目录 `nodeScale`（123/202）= 123。改目录那条 `nodeScale`
     * 必须同步这里，否则守卫塔 69003 的落点特效会和判定圆对不上（`zcds-tower-attack.test.ts`
     * 有一条用例把两个数字钉在一起）。
     */
    missileImpactScreenWidth: 123,
    summonAuraCoverScale: 1.99,
    summonAuraRingHalfScreenX: 91.9, // effectScale = 1 时的可见环半轴（屏上 px）
    summonAuraRingHalfScreenY: 36.05,
    selfAuraLandingAngleDegrees: 180,
    selfAuraLandingSeconds: 0.5,
} as const;

export const ZC_EFFECT_STATUS_PREFIX = {
    boltNumb: 'numb',                // 落雷软控：禁攻 + 减速
    burstGuard: '__burstguard',
    dashGuard: '__dashguard',
    dashVulnerable: '__dashvuln',
    fanSlow: '__fanslow',
    splashSlow: '__shotslow',
    singleStrikeStun: '__stunstrike',
    singleStrikeHaste: '__strikehaste',
} as const;

/** 命中附加特效的落点比例（与 pvpSkill.impactEffectAnchor 0~1 一致） */
export const ZC_IMPACT_ANCHOR_RATIO = {
    target: 0,
    midpoint: 0.5,
} as const;

/**
 * 守卫塔开火时整座塔的缩放脉冲峰值（2026-12-02 第 83 批）。
 *
 * 需求原话是「塔的**顶部**播放缩放动画，做不了就按建筑整体抖动做整个塔的抖动」——
 * 塔在视图层没有独立节点（整座塔就是 `ZCHexView.buildingSprite` 一张 `SpriteFrame`，
 * 见 `docs/zcds-表现层与领地规范.md` §92.2），切不出「顶部」，所以走整塔脉冲。
 *
 * 110% 是用户拍的档位：比产兵 / 产金的建筑抖动（`BUILDING_SHAKE_STRETCH` 120%）轻一档 ——
 * 塔每 `intervalSeconds`（1.8s）就要抖一次，四座塔一起播，120% 会吵。
 */
export const ZC_TOWER_FIRE_PULSE_STRETCH = 1.1;
