import { ZCCombatEventType, type ZCAttackTrait, type ZCCardRarity, type ZCCardType, type ZCUnitId, type ZCUnitDefinition } from './ZCCombatCatalog';
// 转出以保持既有 import 路径兼容
export type { ZCCombatEventType };
import type { ZCFaction, ZCOwner } from './ZCMapConfig';
import type { ZCGateEffect } from './ZCNeutralResourceGroup';
import type { ZCPvpTileType } from './ZCPvpTileRules';
import type { ZCStatusSystemSnapshot } from './ZCStatusEffect';
import type { ZCLegacyBuffApplication } from './ZCLegacySkillEffect';
import type { IZCAiArtifactState } from './systems/ZCArtifactSystem';

/** 渲染读取实时状态；只有 exportSnapshot() 返回可独立修改的存档。 */
export type DeepReadonly<T> = T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/** 伤害来源种类：单位 / 建筑 / 神器。 */
export enum ZCDamageSourceKind {
    Unit = 'unit',
    Building = 'building',
    Artifact = 'artifact',
}

export interface ZCDamageSource {
    owner: ZCFaction;
    kind: ZCDamageSourceKind;
    unitId?: number;
    /** 出手与命中日志关联的弹道 ID。 */
    projectileId?: number;
    /** 飘字表现类型。 */
    floatTextKind?: ZCCombatFloatTextKind;
    /** 同一次命中已显示的伤害偏移（用于秒杀等数值合并）。 */
    floatTextValueOffset?: number;
    /** 攻击方职业（对应卡表 traits.attack），用于匹配受击特效；留空则不播放。 */
    attackerTrait?: ZCAttackTrait;
    /**
     * 只结算、不出伤害飘字（血条照变、受击特效照播）。
     * 用于「别人之间的账」：敌方神器砸到第三方时，本机只需要看见自己头上跳的红字，
     * 别人被打出多少不归本机关心（见 `ZCGameModel.resolveArtifactImpact`）。
     */
    muteFloatText?: boolean;
    /** 是否为远程伤害（投射物/范围/持续区域），用于减伤计算；缺省为近战。 */
    ranged?: boolean;
}

/** 对局生命周期状态。 */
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

/** 攻击目标种类：单位 / 城墙 / 建筑。 */
export enum ZCCombatTargetKind {
    Unit = 'unit',
    Wall = 'wall',
    Building = 'building',
}

/** 战斗伤害飘字类型。 */
export enum ZCCombatFloatTextKind {
    Damage = 'damage',
    Critical = 'critical',
    Restraint = 'restraint',
    Resisted = 'resisted',
    Execute = 'execute',
    Artifact = 'artifact',
}

/** 非伤害类的战斗飘字类型（与 `ZCCombatFloatTextKind` 共同构成完整 `ZCFloatTextKind`）。 */
export enum ZCExtraFloatTextKind {
    Heal = 'heal',
    Miss = 'miss',
    Gold = 'gold',
    GoldIncome = 'goldincome',
}

/** 完整飘字类型，包含伤害、治疗、闪避及金币掉落/产出。 */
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
    /** 外围城墙独立耐久；归零后方可攻击本格建筑。 */
    wallHp: number;
    wallMaxHp: number;
    /** 该席位建造城墙时使用的等级，旧回包可省略。 */
    wallLevel?: number;
    /** 每格每局仅能触发一次，重建和易主时保留。*/
    wallBurstDone?: boolean;
    /** 城墙被击破的单边缺口索引（0 到 5）；null 表示完整或全毁。 */
    wallBreachedEdge?: number | null;
    developmentCost: number;
    /** PVP 地块类别；主城为 null。 */
    tileType: ZCPvpTileType | null;
    /** 本格是否已完成抽取开发（已消耗）。 */
    developmentResolved: boolean;
    cardId: string | null;
    /** 建成防御塔时的塔配置 ID（如 69001~69004）；非防御塔建筑缺省。 */
    towerId?: number;
    /** 本局抽中的中立资源项 ID；null 或缺省表示非资源点或已被领取。 */
    neutralResourceId?: number | null;
    /** 建造剩余秒数；> 0 时不可产出或攻击。 */
    constructionRemainingSeconds: number;
    constructionTotalSeconds: number;
    captureOwner: ZCOwner | null;
    /** 当前进攻阵营的占领进度（秒）。 */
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
    /** 召唤物到期时刻（绝对秒数）；缺省表示不过期（持续到阵亡）。 */
    summonUntil?: number;
    /** 召唤物的施法者单位实例 ID；跟随本体移动，本体阵亡后一同销毁。 */
    summonMasterId?: number;
    /** 跟随阵位编号（0~3：左上/右上/左下/右下）；缺省表示自由移动不绑定阵位。 */
    summonSlot?: number;
    /** 阵位角度列表（基准度数）；缺省走 SUMMON_SLOT_DEGREES。*/
    summonSlotAngles?: readonly number[];
    /** 阵位半径（世界 px，召唤时换算并固化）。 */
    summonSlotRadius?: number;
    /** 跟随型召唤物的拴绳横向半径（世界 px）；超出范围被拉回，缺省钉死在阵位。 */
    summonLeashRadius?: number;
    /** 拴绳纵向半轴（世界 px）；配合椭圆光环判定，缺省与横向半径一致（圆形）。 */
    summonLeashRadiusY?: number;
    /** 召唤物表现透明度（0~1，纯表现）；缺省为 1（不透明）。 */
    summonAlpha?: number;
    /** 是否为独立分身；为 true 时不跟随本体、独立寻路行动且不占人口。 */
    summonIndependent?: boolean;
    /** 普攻累计型召唤技能上次触发时的普攻次数快照。 */
    summonFiredCount?: number;
    /** 怒吼技能下次可用时刻（秒）。 */
    roarReadyAt?: number;
    /** 飓风技能下次可用时刻（秒）。 */
    stormReadyAt?: number;
    /** 射线集束技能上次触发时的普攻次数快照。 */
    rayFiredCount?: number;
    /** 文明之火技能上次触发时的普攻次数快照。 */
    fireFiredCount?: number;
    /** 自身击杀的单位数量（用于击杀增益延长等被动）。 */
    killCount?: number;
    /** 团队增益在施法者身上的冷却截止时刻（秒）。 */
    teamBuffReadyAt?: number;
    /** 团队增益窗口截止时刻（秒，窗口内每步给半径内友军刷新状态）。 */
    teamBuffWindowEnd?: number;
    /** 团队增益在受惠者身上的截止时刻（秒，含击杀延长）。 */
    teamBuffUntil?: number;
    /** 受惠者上次结算击杀延长时的 killCount 快照基准。 */
    teamBuffKillBase?: number;
    /** 受惠者已获得的累计延长秒数（用于上限封顶）。 */
    teamBuffExtendUsed?: number;
    /** 兵营传送批次表现时间轴。 */
    portalFlight?: { fromHexId: number; barracksHexId: number; startedAt: number };
    inheritedStats?: Pick<ZCUnitDefinition, 'attack' | 'moveSpeed' | 'attackInterval' | 'attackRange' | 'bodyRadius'>
        & Partial<Pick<ZCUnitDefinition, 'maxHp'>>;
    gateSize?: 'enlarge' | 'shrink';
    gateScale?: number;
    /** 技能驱动的表现体型缩放倍率（纯表现，不影响判定半径 bodyRadius）；缺省为 1。 */
    bodyScale?: number;
    gateMoveMultiplier?: number;
    gateAttackSpeedMultiplier?: number;
    gateDamageMultiplier?: number;
    gateHpFlat?: number;
    id: number;
    owner: ZCOwner;
    /** 卡牌单位 ID（对应 pvpCard.json 的 unitId）。 */
    unitId: ZCUnitId;
    cardId: string;
    tier: number;
    sourceHexId: number;
    targetHexId: number | null;
    progress: number;
    hp: number;
    maxHp: number;
    /** 领地塔防波次单位独立攻击倍率；缺省为 1。 */
    attackMultiplier?: number;
    /** 护盾吸收量（数值池）。 */
    shield?: number;
    battleState: ZCUnitBattleState;
    stateTime: number;
    targetUnitId: number | null;
    targetWallHexId: number | null;
    targetBuildingHexId: number | null;
    nextAttackAt: number;
    waitUntil: number;
    attackHitDone: boolean;
    /** 追击状态：离开射程后追击起点的坐标与起始时刻。 */
    chase?: { x: number; y: number; startedAt: number };
    /**
     * Move 状态的「无进展」窗口：窗起点坐标、起始时刻与连续未缓解次数。
     * 净位移长时间跟不上理论行程（原地来回 / 被挡打转）时先强制重算一步，再犯就换目标。
     */
    moveStall?: { x: number; y: number; since: number; retries: number };
    /** 行军被挡时选定的绕行目标格；走到该格即清除，重新朝最近的敌方主城取直。 */
    marchSteerHexId?: number;
    /** 行军跨越的上一格：绕行时禁止立刻掉头回这一格，否则会在墙角两格之间来回蹭。 */
    marchPrevHexId?: number;
    /** 结构目标（城墙/建筑/野怪格）走不通时的「暂时放弃」：该格在该时刻前不再参与索敌。 */
    unreachableHex?: { id: number; until: number };
    /** 追击脱战后暂时忽略的目标单位 ID 列表。 */
    disengagedUnitIds?: readonly number[];
    /** 本帧是否正在冲刺（表现层切换冲刺攻击动作；纯派生值，不进快照）。 */
    charging?: boolean;
    /** 冲刺目标终点世界坐标（起冲时固化，直线冲向此点）。 */
    dashX?: number;
    dashY?: number;
    /** 冲刺截止时刻（秒，超时保底）。 */
    dashUntil?: number;
    /** 冲刺命中或冲空后的原地硬直/后摇截止时刻（秒）。 */
    dashRecoverUntil?: number;
    hatredUnitId: number | null;
    hatredUntil: number;
    facingRadians: number;
    deathRemoveAt: number;
    /** 自由直线移动前进方向角；null 表示逐格移动（追敌/攻击）。 */
    marchAngle: number | null;
    /** 单位连续实际坐标（平滑移动，避免状态切换时回退）。 */
    freeX: number;
    freeY: number;
    /** 累计完成的普攻次数（用于强化普攻、按攻击计数技能判定）。 */
    completedAttackCount?: number;
    /** 强化普攻下次可用时刻（秒，基于 elapsedSeconds 绝对时刻）。 */
    empoweredReadyAt?: number;
    /** 副轨主动技能下次可用时刻（秒）。 */
    secondaryReadyAt?: number;
    /** 护盾到期时刻（秒）；缺省永不过期。 */
    shieldExpireAt?: number;
    /** 连发剩余发数；0 或缺省表示无连发计划。 */
    burstShotsLeft?: number;
    /** 下一发连发时刻（秒）。 */
    burstNextAt?: number;
    /** 连发间隔（秒）。 */
    burstInterval?: number;
    /** 连发每发相对普攻的伤害倍率。 */
    burstDamageRate?: number;
    /** 低血护体上次触发时刻（秒，用于内置冷却校验）。 */
    lowHpGuardFiredAt?: number;
    /** 常驻被动状态是否已挂载（避免每步重复施加）。 */
    passiveStatusApplied?: boolean;
    /** 受击反弹减攻速比例（0~1）；护体期间受击时降低攻击者攻速。 */
    retaliateSlowPct?: number;
    /** 受击反弹效果截止时刻（秒）。 */
    retaliateUntil?: number;
    /** 自身施法类主动（self_cast）下次可用时刻（秒）。 */
    selfCastReadyAt?: number;
    /** 自身光环下次可用时刻（秒，冷却型触发）。 */
    auraReadyAt?: number;
    /** 自身光环上次触发时的普攻次数快照（攻击计数型触发）。 */
    auraFiredCount?: number;
    /** 自身强化（counter_self_buff）上次触发时的普攻次数快照。 */
    counterFiredCount?: number;
    /** 陷阱投掷上次触发时的普攻次数快照（攻击计数型触发）。 */
    trapFiredCount?: number;
    /** 五雷轰顶下次可用时刻（秒）。 */
    boltReadyAt?: number;
    /** 陷阱技能下次可用时刻（秒，冷却型触发）。 */
    trapReadyAt?: number;
    /** 闪电链技能下次可用时刻（秒）。 */
    chainReadyAt?: number;
    /** 召唤技能下次可用时刻（秒，冷却型触发）。 */
    summonReadyAt?: number;
    /** 施法动作表现窗口截止时刻（秒，仅用于切换表现层动作）。 */
    castActionUntil?: number;
    /** 原地施法定身截止时刻（秒，期间不可位移，允许原地索敌与攻击）。 */
    castHoldUntil?: number;
    /** 多点打击下次可用时刻（秒，冷却型）。 */
    strikeReadyAt?: number;
    /** 多点打击上次触发时的普攻次数快照（攻击计数型）。 */
    strikeFiredCount?: number;
    /** 多点打击持续窗口截止时刻（秒）。 */
    strikeUntil?: number;
    /** 多点打击持续期内下一波时刻（秒）。 */
    strikeNextAt?: number;
    /** 多点打击打空后的重试退避时刻（秒）。 */
    strikeRetryAt?: number;
    /** 移形换影技能下次可用时刻（秒）。 */
    blinkReadyAt?: number;
    /** 范围爆裂弹技能下次可用时刻（秒）。 */
    splashReadyAt?: number;
    /** 爆发/击退类范围技能下次可用时刻（秒）。 */
    burstReadyAt?: number;
    /** 毒液喷吐技能下次可用时刻（秒）。 */
    venomReadyAt?: number;
    /** 扇形减速技能下次可用时刻（秒）。 */
    fanReadyAt?: number;
    /** 单体突刺技能下次可用时刻（秒）。 */
    singleReadyAt?: number;
    /** 菌盾冲锋技能下次可用时刻（秒）。 */
    chargeReadyAt?: number;
    /** 冲锋类技能下次可用时刻（秒）。 */
    dashReadyAt?: number;
    /** 风炮弹技能下次可用时刻（秒）。 */
    windReadyAt?: number;
    /** 连射弹幕技能上次触发时的普攻次数快照。 */
    barrageFiredCount?: number;
    /** 连射弹幕本轮剩余待发数量。 */
    barrageShotsLeft?: number;
    /** 连射弹幕下一发时刻（秒）。 */
    barrageNextAt?: number;
    /** 分身爆炸时刻（秒）。 */
    blinkCloneAt?: number;
    /** 分身原地爆炸世界坐标 X。 */
    blinkCloneX?: number;
    /** 分身原地爆炸世界坐标 Y。 */
    blinkCloneY?: number;
    /**
     * 腾云驾雾连击的起手待运行时刻。prepareAttack 强化攻击时记录时刻与首个目标，
     * 同帧由 ZCSkillTriggerSystem.applyDashChain 启动序列；缺省表示不在该序列中。
    */
    dashChainPendingAt?: number;
    /** 连击起手锁定的首个目标实例编号；后续 3 个目标从其周围选取。*/
    dashChainTargetId?: number;
    /** 四段突进的目标编号序列，dashChainIndex 指向当前逼近的段位；索引越界进入回程，序列空闲时三个字段一并清除。 */
    dashChainIds?: number[];
    dashChainIndex?: number;
    /** 回程落点坐标：固定取起手时刻首个目标所在的位置。*/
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

/** 短生命周期战斗事件对应的音效口径；缺省由表现层按事件身份兜底判定。 */
export enum ZCCombatAudioCue {
    Attack = 'attack',
    Skill = 'skill',
    Explosion = 'explosion',
    Mute = 'mute',
}

/** 一次性战斗音效事件（逻辑层在施法/开火当拍推入队列，取走即空，不进快照）。 */
export interface ZCCombatAudioCueEvent {
    id: number;
    owner: ZCOwner;
    trait: ZCAttackTrait;
    kind: Exclude<ZCCombatAudioCue, ZCCombatAudioCue.Mute>;
    startedAt: number;
}

/** 短生命周期战斗表现事件（逻辑层产生，视图层只读消费，不进快照）。 */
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
    /** 显式音效语义；技能复用爆炸素材时标 {@link ZCCombatAudioCue.Skill}，纯视觉或持续波次标 {@link ZCCombatAudioCue.Mute}。 */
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
    /**
     * 序列帧弹体的**飞行段**时长（秒）；缺省等于 `durationSeconds`。
     * 「飞行 + 落地演出」两段式的弹体（战士通用剑气）才带：
     * 位置插值只走这一段，剩下的尾段停在落点劈，不该继续往前飘。
     */
    flightSeconds?: number;
    /** 定格光束表现（长度固定，仅淡出，不参与判定与伤害）。 */
    beamHold?: boolean;
    /** 表现由小长大的时长（秒）；缺省为 0（不生长，直接为预制体尺寸）。 */
    growSeconds?: number;
    /** 生长起始尺寸比例（0~1）；配合 growSeconds 实现从初值按缓动膨胀。 */
    growFrom?: number;
    /** 指定播放的 Spine 动画名；缺省保留预制体默认动画。 */
    spineAnimation?: string;
    /**
     * spineAnimation 是否循环，缺省 true。一次性演出（通用治疗光环）必须给 false：
     * 循环会让「播完」不存在，事件寿命一到节点回池，中途重播就是一次可见抽帧。
     */
    spineLoop?: boolean;
    /** 是否点亮叠加层子节点；缺省不改变预制体自身状态。 */
    overlayFx?: boolean;
    /**
     * 这条表现挂在单位身上，每帧跟着走（缺省落在事件坐标上不动）。
     * 护盾 / 状态光环这类贴身表现用；区域圈（火圈 / 冰域）不用。
     * 跟的是 sourceUnitId（被挂上的人，不是施法者）；位置由 ZCGameRenderWorld 在 view.render 之后
     * 用世界坐标覆盖 —— 单位和特效在不同层，直接抄局部坐标会错位。
     */
    followSourceUnit?: boolean;
    /**
     * 序列帧特效「停在中间那一帧」的秒数（冰山陨落 102403）。
     * 只有登记了这条序列帧的事件才带，视图据 ZCIceSlamFx.zcIceSlamFrame 分段播放。
     * 值取冰域的 auraSeconds：两段必须是同一个数，否则会出现圈还在、冰山已化完。
     */
    iceSlamHoldSeconds?: number;
    /**
     * 纯表现的瞄准点（世界坐标）：素材长轴 +X 指向这里（运动霸能量光束）。
     * 只给「位置在施法者身上、方向要指着目标」这一档；angleDegrees 是模型算好的世界角。
     * 角度由视图在屏幕空间换算：地面透视分轴（横向 2.5625、纵向 2.142857），
     * 直接用世界角转长光束，末端会偏出 40~50px。
     */
    aimAtX?: number;
    aimAtY?: number;
    /** 特效朝向角度（度，逆时针，0 为 +X 方向）。 */
    angleDegrees?: number;
    /** 水平镜像（true 为朝 -X）。只翻转不旋转，避免地面单位移动时倾倒；旋转用 angleDegrees。 */
    flipX?: boolean;
    /** 特效竖直抬升高度（屏幕 px）。 */
    visualLiftPx?: number;
    /** 弹道从区域上方垂直下落的起始高度（屏幕 px）。视图按进度线性降到 0，只改表现不改判定。 */
    dropFromPx?: number;
    /**
     * 飞入段起点（世界坐标）：设置后视图从该施法者坐标插值飞向落点，
     * 用于需要从角色位置抛出的纯表现弹道；缺省时按原地或垂直下落规则播放。
     */
    flyFromX?: number;
    flyFromY?: number;
    /** 飞入时长（秒）；到点后钉在 `to` 上，剩下的事件寿命原地播。缺省 0 = 不飞。 */
    flyInSeconds?: number;
    /** 飞入段的抛物峰高（屏幕像素）；缺省 0 表示直线飞行。 */
    flyArcPx?: number;
    /**
     * 纯表现落点（世界坐标）：用于弹道雨在区域内散布落点，
     * 不影响区域判定圆心 to 与伤害结算逻辑。
     */
    flyToX?: number;
    flyToY?: number;
    /** 二次贝塞尔控制点的横向偏移（屏幕 px，相对起终点中点）。正右负左，与 flyArcPx 共同决定弧线。 */
    flySwayPx?: number;
    /**
     * 定点表现平滑移动的起点（世界坐标），用于技能范围指示环在目标间平移；缺省直接出现在 to。
     */
    slideFromX?: number;
    slideFromY?: number;
    /** 滑动起始时刻（秒）；缺省用 startedAt。 */
    slideStartAt?: number;
    /** 平移时长（秒，按距离 / 150 px 每秒）；0 或缺省不滑动。 */
    slideSeconds?: number;
    /** 特效整体尺寸缩放倍率；缺省为 1。 */
    effectScale?: number;
    /** 特效整体透明度（0~1）；缺省为 1（不透明）。 */
    effectAlpha?: number;
    /** 事件级颜色覆盖（[r, g, b]，0~255）；缺省使用预制体或配置表染色。 */
    tint?: readonly [number, number, number];
    /** 起点跟随的单位实例 ID；每帧将 from 坐标对齐该单位位置。 */
    followFromUnitId?: number | null;
    /** 终点跟随的单位实例 ID；每帧将 to 坐标对齐该单位位置。 */
    followToUnitId?: number | null;
    /** 多段跟随连线中的分段序号（0 起）。 */
    followPieceIndex?: number;
    /** 多段跟随连线的总段数。 */
    followPieceCount?: number;
    /** 仅沿长轴方向的拉伸倍率（等粗拉长）；缺省为 1（等比缩放）。 */
    stretchAlongAxis?: number;
}

/** 在途弹道状态（可恢复的战斗状态，碰撞后产生伤害，坐标为棋盘逻辑坐标）。 */
export interface ZCProjectileState extends ZCCombatEvent {
    type: typeof ZCCombatEventType.Projectile;
    targetKind: ZCCombatTargetKind;
    targetId: number;
    sourceCardId: string;
    /** 出手时的基础攻击伤害（克制系数在命中实际目标时计算）。 */
    baseDamage: number;
    x: number;
    y: number;
    previousX: number;
    previousY: number;
    velocityX: number;
    velocityY: number;
    collisionRadius: number;
    /** 弹体尺寸与判定半径倍率；缺省为 1。 */
    sizeScale?: number;
    canHitAir: boolean;
    /** 命中后在落点创建的持续区域存活时长（秒）。 */
    zoneDuration?: number;
    zoneWaves?: number;
    zoneSlow?: number;
    /** 命中后落点持续区域造成的伤害值。 */
    zoneDamage?: number;
    /** 首个目标命中后允许穿透的额外敌方单位数量。 */
    remainingPierces?: number;
    /** 穿透每命中一个单位后的伤害衰减比例（0~1）；缺省为 0（不衰减）。 */
    pierceFalloff?: number;
    /** 已经命中的单位 ID 列表（防止重复判定）。 */
    hitUnitIds?: number[];
    /** 穿透己方单位时的治疗比例（按目标最大生命百分比）；缺省不治疗。 */
    allyHealPct?: number;
    /** 弹道剩余可治疗己方单位数量。 */
    allyHealLeft?: number;
    /** 已被本弹道治疗过的己方单位 ID 列表。 */
    allyHealIds?: number[];
    /** 斩杀概率（0~1）。 */
    executeChance?: number;
    /** 是否暴击（出手时判定并固化在快照中）。 */
    criticalHit?: boolean;
    /** 命中时施加的状态 ID。 */
    onHitStatusId?: string;
    /** 出手时快照的 Buff 判定结果。 */
    legacyBuffs?: ZCLegacyBuffApplication[];
    /** 溅射范围半径（棋盘逻辑单位）。 */
    splashRadius?: number;
    /** 溅射伤害相对直击伤害的比例；缺省为 1。 */
    splashDamageRate?: number;
    /** 溅射多目标递减系数（0~1，按距离逐级衰减）；缺省为 0。 */
    splashFalloff?: number;
    /** 命中或到达落点时播放的爆炸特效预制体路径。 */
    impactEffectPrefabPath?: string | null;
    /** 命中爆炸判定半径（世界 px）。 */
    burstRadius?: number;
    /** 命中爆炸伤害值。 */
    burstDamage?: number;
    /** 第二段爆炸伤害值。 */
    burstSecondDamage?: number;
    /** 第二段爆炸延迟秒数。 */
    burstSecondDelay?: number;
    /** 爆炸表现持续时长（秒）。 */
    burstEffectSeconds?: number;
    /** 首目标重击伤害基数（仅首个命中的单位生效）。 */
    quakeDamage?: number;
    /** 首目标重击落点范围判定半径（世界 px，除首目标外的波及半径）。 */
    quakeRadius?: number;
    /** 首目标重击表现时长（秒）。 */
    quakeEffectSeconds?: number;
    /** 弧线飞行最大横向偏移（世界坐标，缺省为 0 直线飞行）。 */
    arcOffset?: number;
    /** 飞行途中是否忽略中途碰撞（仅在飞到终点时触发）。 */
    ignoresMidAirCollision?: boolean;
    /** 到达落点时是否自动引爆。 */
    explodeOnArrival?: boolean;
    /** 落点爆炸判定半径（世界 px）。 */
    arriveRadius?: number;
    /** 落点爆炸对范围内敌人的伤害值。 */
    arriveDamage?: number;
    /** 命中点留存的持续飓风区域半径（世界 px）。 */
    hurricaneRadius?: number;
    /** 持续飓风留存时长（秒）。 */
    hurricaneSeconds?: number;
    /** 持续飓风每次接触伤害。 */
    hurricaneDamage?: number;
    /** 持续飓风预制体路径。 */
    hurricanePrefabPath?: string | null;
    /** 命中爆炸特效尺寸倍率；缺省为 1。 */
    impactEffectScale?: number;
    /**
     * 命中时按这个职业播受击特效，覆盖「按攻击方卡牌职业」的缺省口径；留空不播。
     * 守卫塔 69004 用：塔是建筑、没有 pvpCard.traits，resolveProjectileHit 拿不到职业。
     */
    attackerTrait?: ZCAttackTrait;
}

/** 战斗飘字数据（纯瞬时表现，不进快照）。 */
export interface ZCFloatText {
    id: number;
    kind: ZCFloatTextKind;
    /** 造成伤害或获得金币的一方席位。 */
    owner: ZCOwner;
    /** 是否为本机席位受到伤害（红字负号表现）。 */
    takenFromPlayer?: true;
    /** 是否为玩家席位造成的伤害（显示暴击/克制/秒杀等前缀）。 */
    dealtByPlayer?: true;
    /** 实际结算数值；MISS 为 0，其余为正整数。 */
    value: number;
    /** 实际结算扣除的血量（供斩杀合并等逻辑追溯）。 */
    appliedDamage?: number;
    /** 飘字锚点逻辑坐标。 */
    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

/** 受击特效挂载目标类型（复用 `ZCCombatTargetKind` 单一真源）。 */
export type ZCHitFxSurface = ZCCombatTargetKind;

/** 受击特效展示项（纯表现，不进快照）。 */
export interface ZCHitFx {
    id: number;
    /** 攻击方职业，用于匹配对应受击特效预制体。 */
    trait: ZCAttackTrait;
    /** 受击方归属阵营。 */
    owner: ZCFaction;
    /** 受击附着表面，决定视图锚点偏移。 */
    surface: ZCHitFxSurface;
    /** 受击方体型缩放，特效按此等比适配。 */
    targetScale: number;
    /** 特效世界坐标。 */
    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

/**
 * 大招通报展示项（纯表现，不进快照）。玩家传说卡每局首次放主动技能时触发一次，
 * 由 ZCGameModel 按 cardId 去重。
 */
export interface ZCSkillAnnounce {
    id: number;
    /** 施法者所属卡 id；视图按它取 `icons/cardHead` 的卡面图。 */
    cardId: string;
    /** 真正放出去的那条技能行 id（武将技 `empoweredSkillId` / 副轨 / 普攻行之外的主动技能）。 */
    skillId: number;
    /** 技能表中的主动技能真名，不带强化后缀。 */
    skillName: string;
    /** 施法者所在位置的棋盘逻辑坐标（视图按地图位移换算成节点坐标）。 */
    x: number;
    y: number;
    startedAt: number;
    durationSeconds: number;
}

/**
 * 神器发动通报（纯表现，不进快照）。
 *
 * 全屏序列帧类神器（`effectType = freezeDamage`，如 69001「希瓦的守护」）**只有本地玩家**播特效：
 * 敌方释放时不出水浪（否则四个人的转场互相盖住，也看不清谁放的），改由这条通报 +
 * 伤害飘字表达「谁用了什么」。底板按 owner 取本色，与野怪击杀横栏同一套四色图。
 *
 * 只有**非本地玩家**入队：自己释放时全屏水浪就是提示，再弹一条横栏属于重复播报。
 */
export interface ZCArtifactCast {
    id: number;
    owner: ZCOwner;
    /** `pvpArtifact[].name` 原文（如「希瓦的守护」），视图直接拼进文案。 */
    artifactName: string;
    startedAt: number;
    durationSeconds: number;
}

/** 抽卡揭示表现展示项（纯表现，不进快照）。 */
export interface ZCCardReveal {
    monsterClaim?: boolean;
    /** 是否为问号格抽取。 */
    randomTile?: boolean;
    id: number;
    cardId: string;
    owner: ZCOwner;
    building: ZCBuildingType;
    tier: number;
    cardName: string;
    /** 兵种 ID；金矿/主城等无兵种建筑为 null。 */
    unitId: string | null;
    /** 问号地块抽取评语（非空时展示评语切图）。 */
    luckText: string;
    hexId: number;
    x: number;
    y: number;
    /** 卡牌弹出起点时刻（秒，地块点击脉冲动画结束后开始）。 */
    startedAt: number;
    durationSeconds: number;
}

/** 地块开发激活表现事件（纯表现，不进快照）。 */
export interface ZCHexActivation {
    id: number;
    hexId: number;
    /** 是否伴随卡牌揭示（决定脉冲后地块是否隐藏让位于卡牌）。 */
    hasCardReveal: boolean;
    /** 本次开发抽到的卡牌品阶（0 为未抽到，1~4 对应绿蓝紫金品质染色）。 */
    cardRarity: number;
    startedAt: number;
    durationSeconds: number;
}

/** 建筑抖动通知（纯表现，取走即空）。 */
export interface ZCBuildingShake {
    id: number;
    hexId: number;
    /**
     * 本次抖动的拉伸峰值（倍率）。留空 = BUILDING_SHAKE_STRETCH（120%，产兵/产金那档）；
     * 守卫塔开火用更轻的 110%（ZC_TOWER_FIRE_PULSE_STRETCH），塔每 1.8 秒抖一次，用产金档会吵。
     */
    stretch?: number;
}

/** 建筑被摧毁通知（纯表现，取走即空，渲染层据此播爆炸）。 */
export interface ZCBuildingDestruction {
    id: number;
    hexId: number;
}

/**
 * 中立资源野怪被打下的一次性通知（纯表现，不进快照）。
 * 与 ZCBuildingDestruction 同构：模型只报「哪一格」，屏幕坐标由渲染层取格心。
 * 必须专门报一条：野怪被打下那一拍 neutralResourceId 就清空，格内骨骼当场隐藏，
 * 视图只看得到「东西没了」，不知道该在哪儿补死亡特效。
 */
export interface ZCMonsterDeath {
    id: number;
    hexId: number;
}

/** 中立资源领取表现通知（纯表现，不进快照）。 */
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

/** 建筑冷却相位（纯表现，用于进度条颜色与文案）。 */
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
    /** 冻结配置版本；旧 version 4 存档缺省为 legacy。 */
    configHash?: string;
    elapsedSeconds: number;
    /** 尚未推进的固定步长余量；旧 version 4 存档默认为 0。 */
    pendingSeconds?: number;
    /** 实际已出塔防波数；旧存档缺省时按配置时间推导。 */
    nextDefenceWaveIndex?: number;
    durationSeconds: number;
    playerGold: number;
    enemyGold: number;
    /** 各席位独立金币。 */
    goldByOwner?: OwnerNumberRecord;
    /** 当前可储存并释放的神器可用次数。 */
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
    /** 独立的状态效果系统快照。 */
    statusEffects?: ZCStatusSystemSnapshot;
    /** 持续区域列表。 */
    groundZones: ZCGroundZoneState[];
    /** 排队待生成的召唤物队列（保证定时间隔和延迟生成在重连/读档后不丢失）。 */
    pendingSummons?: IZCPendingSummon[];
    /**
     * 已发动、还没结算的神器次数（每条 = 该次的结算时刻，elapsedSeconds 秒）。
     * 神器那一击要等全屏水浪播完才生效，点击只排队，到点由 ZCGameModel.flushArtifactImpacts 扣血 + 冻结。
     * 用数组而不是单值：冷却 1s 比特效 1.458s 短，连点两次时单值会被覆盖，白丢一次伤害。
     */
    artifactPendingAt?: number[];
}

/** 排队待生成的召唤物数据（包含延迟出现与出场表现时序）。 */
export interface IZCPendingSummon {
    /** 播放出生特效的时刻（秒）。 */
    fxAtSeconds: number;
    /** 实体真正出生的时刻（秒）。 */
    spawnAtSeconds: number;
    /** 特效是否已推给视图（避免重复推送）。 */
    fxPlayed?: boolean;
    owner: ZCOwner;
    cardId: string;
    tier: number;
    sourceHexId: number;
    /** 施法者实例 ID。 */
    masterId: number;
    skillId: number;
    skillName: string;
    /** 出生特效 Prefab 路径（缺省走分裂菇分身特效）。*/
    effectPrefabPath?: string;
    /** 出生世界坐标 X。 */
    x: number;
    /** 出生世界坐标 Y。 */
    y: number;
    maxHp: number;
    attack: number;
    moveSpeed: number;
    attackInterval: number;
    attackRange: number;
    bodyRadius: number;
    /** 到期时刻（秒）；缺省表示持续到阵亡。 */
    summonUntil?: number;
    /** 半透明度（0~1）；缺省为 1（不透明）。 */
    summonAlpha?: number;
    /** 是否为独立分身。 */
    summonIndependent?: boolean;
}

/** 持续伤害区域状态（暴风雪、地带等 area 技能，坐标为棋盘逻辑坐标）。 */
export interface ZCGroundZoneState {
    x: number;
    y: number;
    radius: number;
    /** 施术者阵营。 */
    owner: ZCOwner;
    sourceUnitId: number;
    skillId: number;
    skillName: string;
    effectPrefabPath?: string | null;
    /** 剩余存活秒数。 */
    remainingSeconds: number;
    /** 剩余波次数。 */
    wavesLeft: number;
    /** 下一波结算绝对时刻（秒）。 */
    nextWaveAt: number;
    /** 每波间隔秒数。 */
    waveInterval: number;
    /** 每波对每个敌人的伤害值。 */
    damage: number;
    /** 飘字类型。 */
    floatTextKind?: ZCCombatFloatTextKind;
    /** 每波命中减速比例（0~1）；0 为不减速。 */
    slowRatio: number;
    /** 区域到期单次结算伤害。 */
    expireDamage?: number;
    /** 区域到期施加的状态 ID。 */
    expireStatusId?: string;
    /** 区域到期施加状态的持续时长（秒）。 */
    expireStatusDuration?: number;
    /** 区域移动速度 X（世界坐标/秒）；缺省为 0。 */
    moveVelocityX?: number;
    /** 区域移动速度 Y（世界坐标/秒）；缺省为 0。 */
    moveVelocityY?: number;
    /** 移动区域已命中的单位 ID（防止单次穿过重复结算）。 */
    hitUnitIds?: number[];
    /** 移动区域最大命中人数上限；达到后提前消散，缺省为 0（不限）。 */
    maxHits?: number;
    /** 多目标命中伤害衰减比例（0~1）；缺省不衰减。 */
    damageFalloff?: number;
    /** 是否整段持有单一表现事件（跟随移动，避免每波刷新）。 */
    holdVisual?: boolean;
    /**
     * 区域一条波次表现事件都不建（整段画面交给另一条独立事件）。目前只给急冻瓜冰山陨落 68024 用。
     * 与 holdVisual 是两件事：holdVisual=false 是改为每波推一条；muteWaveVisual=true 是连每波都不推。
     * 不能用 effectPrefabPath === null 表达「不画」—— 空路径仍会推一条无美术事件，渲染侧照旧画白圈。
     */
    muteWaveVisual?: boolean;
    /** 持有的长效表现事件 ID（纯运行时维护，不进快照）。 */
    visualEventId?: number;
    /** 视觉入场从起始尺寸膨胀到全尺寸的时长（秒）。 */
    growSeconds?: number;
    /** 入场生长的起始尺寸比例（0~1）；配合 growSeconds。 */
    growFrom?: number;
    /** 追踪目标的慢速阶段速度（世界 px/秒）。 */
    approachSpeed?: number;
    /** 追踪目标单位 ID；目标死亡后自动切换最近敌人。 */
    approachTargetId?: number;
    /** 触发快档冲刺的距离阈值（世界 px）。 */
    sprintRange?: number;
    /** 快档冲刺速度（世界 px/秒）。 */
    sprintSpeed?: number;
    /** 到达目标后是否切换为随机游走。 */
    arriveWander?: boolean;
    /** 赶路追踪阶段已耗时（秒，用于落地结算扣除）。 */
    approachSeconds?: number;
    /** 目标丢失时继续飞往的最后已知目标坐标 X（世界 px）。 */
    chaseGoalX?: number;
    /** 目标丢失时继续飞往的最后已知目标坐标 Y（世界 px）。 */
    chaseGoalY?: number;
    /** 是否已切换至快档冲刺阶段。 */
    sprinting?: boolean;
    /** 表现层骨架动画名；阶段变化时同步至长效事件。 */
    visualAnimation?: string;
    /** 跟随的施法者单位 ID；区域每帧同步至该单位位置。 */
    followUnitId?: number;
    /** 跟随时保持的身前距离偏移（世界 px）。 */
    followForward?: number;
    /** 每波命中概率附加的状态 ID。 */
    hitStatusId?: string;
    /** 每波命中附加状态的概率（0~1）。 */
    hitStatusChance?: number;
    /** 命中状态持续时间（秒）；缺省使用状态配置默认值。 */
    hitStatusSeconds?: number;
    /** 每一波最多结算的目标数量；缺省为 0（不限）。 */
    waveMaxTargets?: number;
    /** 施法期间施法者整体竖直抬升（屏幕 px，仅影响视觉）。 */
    casterLiftPx?: number;
    /** 矩形判定半长（逻辑 px，rectHalfHeight > 0 启用矩形判定）。 */
    rectHalfLength?: number;
    /** 矩形判定半高（逻辑 px）。 */
    rectHalfHeight?: number;
    /** 区域朝向角度（度，逆时针）。 */
    angleDegrees?: number;
    /** 区域是否水平镜像朝左，由 ZCGroundZoneSystem.updateFacing 按移动速度与滞回死区计算。 */
    facingLeft?: boolean;
    /** 区域消散爆炸特效的独立尺寸倍率（缺省回落 effectScale），避免常驻拉伸影响到期爆炸。 */
    expireEffectScale?: number;
    /** 表现竖直抬升高度（屏幕 px）。 */
    visualLiftPx?: number;
    /** 触碰触发判定半径（世界 px，首个进入者触发）。 */
    contactRadius?: number;
    /** 触碰触发时造成的单次伤害值。 */
    contactDamage?: number;
    /** 区域到期或触发爆炸时播放的一次性预制体路径。 */
    expirePrefabPath?: string | null;
    /** 爆炸预制体播放时长（秒）。 */
    expireFxSeconds?: number;
    /** 常驻表现延迟出现秒数（避免与生成特效重叠）。 */
    visualDelaySeconds?: number;
    /** 是否每个敌人仅生效一次（持续接触不重复造成伤害）。 */
    hitOncePerUnit?: boolean;
    /** 投掷飞行阶段剩余秒数（> 0 表示处于空中）。 */
    flightSeconds?: number;
    /** 投掷飞行总时长（秒，用于计算抛物线进度）。 */
    flightTotalSeconds?: number;
    /** 抛掷弧线峰值抬升高度（屏幕 px）。 */
    flightArcPx?: number;
    /** 投掷飞行阶段的表现特效路径（落地后切换为常驻特效）。 */
    flightVisualPath?: string | null;
    /** 是否仅在被踩中触发时结算爆炸伤害（自然超时则直接消失）。 */
    expireRequiresContact?: boolean;
    /** 是否已被踩中触发。 */
    contactTriggered?: boolean;
    /** 随机游走速度（世界 px/秒）。 */
    wanderSpeed?: number;
    /** 游走换向间隔时间（秒）。 */
    wanderTurnSeconds?: number;
    /** 下次游走换向绝对时刻（秒）。 */
    wanderNextTurnAt?: number;
    /** 当前游走移动朝向角（弧度）。 */
    wanderAngleRadians?: number;
    /** 当前游走角速度（弧度/秒，正负表示左右转向）。 */
    wanderTurnRate?: number;
    /** 牵引速度（世界 px/秒）；向区域中心拖拽敌人。 */
    pullSpeed?: number;
    /** 牵引作用半径（世界 px）。 */
    pullRadius?: number;
    /** 区域表现整体缩放倍率；缺省为 1。 */
    effectScale?: number;
    /** 区域表现事件级颜色覆盖（[r, g, b]，0~255）。 */
    tint?: [number, number, number];
}

/** 动作失败机器可读原因码（表现层据此触发专属反馈，如金币不足抖动）。 */
export enum ZCActionFailureReason {
    InsufficientGold = 'insufficientGold',
}

export interface ZCActionResult {
    ok: boolean;
    /** 仅供主动点击类操作（神器按钮等）弹吐司；棋盘开格路径只读 reason，不构造文案。 */
    message?: string;
    /** 操作失败原因；成功或未分类时为 undefined。 */
    reason?: ZCActionFailureReason;
}

/**
 * 玩家点击地块开垦的结果（ZCGameModel.developHex）。
 * 额外带翻出的卡牌品阶，用于区分抽空与各品阶的翻牌音效；抽到卡但无法建造时仍保留品阶。
*/
export interface ZCDevelopResult extends ZCActionResult {
    /** 翻出来的卡牌品阶；抽空 / 失败时 `undefined`。*/
    readonly cardRarity?: ZCCardRarity;
}

export interface ZCScoreBreakdown {
    territory: number;
    mainCityHp: number;
    unitCount: number;
    totalUnitHp: number;
}
