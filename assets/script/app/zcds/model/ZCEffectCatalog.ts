/** 战斗特效资源与表现参数目录 */

import { ZC_EFFECT_TUNING } from './ZCEffectTuning';
import type { IZCBulletSpin } from './ZCBulletSpin';
import type { IZCBulletWobble } from './ZCBulletWobble';
//  只借类型（`import type` 编译期擦除，不会把 `ZCCombatCatalog` 拉进运行时依赖图）。
import { ZCAttackTrait } from './ZCCombatCatalog';

/** 特效锚点：`caster` = 出手方（既有口径）、`midpoint` = 攻击者与受击目标的连线中点、
 *  `target` = 受击方（「一定落在目标坐标」的重击类）。*/
export type ZCEffectAnchor = 'caster' | 'midpoint' | 'target';

/** 特效层级：`ground` = 铺在地上（棋盘之上、动态对象之下）；`top` = 动态对象最上层。*/
export type ZCEffectLayer = 'ground' | 'top';
export type ZCEffectTint = readonly [number, number, number];
export type ZCEffectHitSurface = 'unit' | 'wall' | 'building';

export interface IZCEffectFlight {
    readonly speed: number;               // 世界坐标 px/s
    readonly minSeconds: number;
    readonly maxSeconds: number;
    readonly facingOffsetDegrees: number; // 美术正前方与飞行方向夹角，逆时针为正
}

export interface IZCEffectMissileSpec {
    readonly missilePrefabPath: string;
    readonly impactPrefabPath: string;
    readonly arcOffset: number;           // 弧线中段最大横向偏移（世界坐标）
    readonly speed?: number;              // 缺省复用技能 projectileSpeed
    readonly count?: number;              // 缺省取配表 strikeCount
    /**
     * 是否进「开战预热」（首包预下载）。缺省 `true` = 进（既有镭射飞龙的状态）。
     *
     * 置 `false` 的场合：素材体积大、且只属于少数单位 —— 这类靠
     * `ZCVisualResourcePlan` 按本局阵容收（第 97 行 `zcEffectMissilePathsForUnit`），
     * 有那位单位才加载，不该让每一局都白下几 MB。
     */
    readonly warmup?: boolean;
}

export interface IZCEffectSpec {
    readonly prefabPath: string;
    readonly nodeScale?: number;
    readonly anchor?: ZCEffectAnchor;
    readonly liftY?: number;              // 视图 px，加在 mapToViewY 后
    readonly layer?: ZCEffectLayer;
    readonly overlayChild?: string;
    readonly flight?: IZCEffectFlight;
    readonly facingDegrees?: number;
    readonly fadeSeconds?: number;
    /** 一次性长演出下限寿命（秒）；近战/区域默认 0.32s，长动画需配置以防播到一半被摘除 */
    readonly durationSeconds?: number;
    readonly tint?: ZCEffectTint;         // [r, g, b], 0~255
    /**
     * 弹体飞行途中的挤压式缩放抖动配置。
     * 仅对配置了飞行段的弹体生效，视图层随存活时间作用于预制体 body 子节点，未登记则不启用抖动。
     */
    readonly wobble?: IZCBulletWobble;
    /**
     * 飞行途中绕**自身 Z 轴**持续自转（2026-11-30 第 65 批）。
     *
     * 只对**有飞行段**的弹体有意义：视图按事件已活时间算角度，写在 prefab 的 `body`
     * 子节点上（不写宿主 —— 宿主的 Z 是飞行朝向，转了会把弹道带歪）。
     * 不登记 = 不转，存量弹体一次都不碰。算法见 `ZCBulletSpin`。
     *
     * 🔴 能不能「绕自身中心」转，取决于 `body` 的 `_lpos` 有没有把内容中心补偿到原点 ——
     *    这正是第 57 批那七颗子弹（以及第 64 批三颗）的做法，别换成宿主自转。
     */
    readonly spin?: IZCBulletSpin;
    readonly notes?: string;
}

export interface IZCEffectBehaviorSpec {
    readonly behaviorKey: string;
    readonly prefabPaths: readonly string[];
    readonly unitPrefabPaths?: Readonly<Record<string, readonly string[]>>;
    /** 为 true 时进全局开战预热，否则随对局资源计划按需加载 */
    readonly warmup?: boolean;
    readonly notes?: string;
}

export interface IZCEffectTrailSpec {
    readonly startX: number;              // 本地 px
    readonly length: number;              // 本地 px，沿 -X
    readonly rootHalfWidth: number;
    readonly tipHalfWidth: number;
    readonly slices: number;
    readonly color: readonly [number, number, number];
    readonly alpha: number;
}

export interface IZCEffectBeamSpec {
    readonly muzzleForward: number;
    readonly muzzleLift: number;
    readonly contentStart: number;
    readonly contentEnd: number;
    readonly widthScale: number;
    readonly coreWidth: number;
    readonly tailLift?: number;
    readonly overShootBySkill?: Readonly<Record<number, number>>;
    readonly widthMultiplierBySkill?: Readonly<Record<number, number>>;
}

export const ZC_EFFECT_PATHS = {
    stormEgg: 'units/projectiles/椰蛋战士_暴风/椰蛋战士_暴风',
    missileImpact: 'units/projectiles/镭射飞龙_导弹技能命中/镭射飞龙_导弹技能命中',
    missileBody: 'units/projectiles/镭射飞龙_导弹技能/镭射飞龙_导弹技能',
    windHurricane: 'units/projectiles/风法师_龙卷风/风法师_龙卷风',
    deerGuard: 'units/projectiles/鹿神守护/鹿神守护',
    // 急冻瓜冰山陨落的序列帧壳，帧由视图按 ZCIceSlamFx 的时间轴切换，prefab 不含 Animation。
    iceSlam: 'units/projectiles/急冻瓜_冰山陨落/急冻瓜_冰山陨落',
    bigFist: 'units/projectiles/大拳飞冲子弹类特效/大拳飞冲子弹类特效',
    sustainedAura: 'units/projectiles/持续光环伤害效果/持续光环伤害效果',
    lightningBullet: 'units/projectiles/雷弹攻击/雷弹攻击',
    thunderBulletImpact: 'units/projectiles/雷弹命中/雷弹命中',
    // 独立美术（贴图已按屏上尺寸重烘，倍率 1），勿与 thunderBulletImpact 合并
    cidianBulletImpact: 'units/projectiles/磁电菇_子弹命中/磁电菇_子弹命中',
    // 与落雷 bolt（端头亮团+细丝）区分，链路各段需首尾相接
    chainArc: 'units/projectiles/闪电链水墨风/闪电链水墨风',
    chargeDash: 'units/projectiles/轻骑兵_冲锋/轻骑兵_冲锋',
    dashGuard: 'units/projectiles/刀盾兵_护盾/刀盾兵_护盾',
    nutAttack: 'units/projectiles/巨力坚果_普攻/巨力坚果_普攻',
    yulinDart: 'units/projectiles/玉林好汉_飞镖普攻/玉林好汉_飞镖普攻',
    yulinDartEmpowered: 'units/projectiles/玉林好汉_飞镖普攻_强化/玉林好汉_飞镖普攻_强化',
    clownDart: 'units/projectiles/三叶小丑_普攻/三叶小丑_普攻',
    axeBlade: 'units/projectiles/斧盾兵_反击气刃/斧盾兵_反击气刃',
    boxerStrike: 'units/projectiles/消灭学霸_普攻/消灭学霸_普攻',
    laserAttack: 'units/projectiles/镭射飞龙_普攻/镭射飞龙_普攻',
    /**
     * 守卫塔 69001 的普攻弹体（2026-12-02 第 83 批）：通用的弓兵箭矢。
     *
     * 与 `splashMissile` / `lanceArrow`（`子弹_新怪物/通用箭矢`）**不是同一份素材** ——
     * 那两个是旧怪物包里的弩矢贴图，这里是弓兵 30151 那份带 `body` 子节点的真箭矢，
     * 能跟着弹道转角、也能挂拖尾。表侧写在 `pvpSkill` 30691 的 `effectPrefabPath`。
     */
    towerArrow: 'units/projectiles/弓兵_通用箭矢/弓兵_通用箭矢',
    /**
     * 守卫塔 69002 的落雷（2026-12-02 第 83 批）：雷法师武将技那张序列帧。
     *
     * 表侧写在 `pvpSkill` 30692 的 `effectPrefabPath`；那一行的 `mode` 必须是 `melee`
     * （不是 `projectile`）—— 需求是「敌人进入射程就直接在敌人坐标播闪电」，不要让电球飞。
     * 目录这边靠 `anchor: 'target'` 把落点钉在受击者身上。
     */
    thunderGeneral: 'units/projectiles/雷法师_武将闪电/雷法师_武将闪电',
    blink: 'units/projectiles/瞬间移动特效/瞬间移动特效',
    bolt: 'units/projectiles/磁电菇_劈雷技能/磁电菇_劈雷技能',
    burstImpact: 'units/projectiles/普攻爆炸/普攻爆炸',
    singleStrike: 'units/projectiles/长戟兵_撕裂/长戟兵_撕裂',
    splashMissile: 'units/projectiles/子弹_新怪物/通用箭矢',
    trapSpawn: 'units/projectiles/科学家_陷阱/科学家_陷阱_出现',
    trapIdle: 'units/projectiles/科学家_陷阱/科学家_陷阱',
    trapExpire: 'units/projectiles/科学家_陷阱爆炸/科学家_陷阱爆炸',
    selfAuraFlame: 'units/projectiles/大威天芦_火焰光环/大威天芦_火焰光环',
    lightningImpact: 'units/projectiles/雷电冲击/雷电冲击',
    selfAuraFire: 'units/projectiles/麻辣铁锅_喷射火焰/麻辣铁锅_喷射火焰',
    // 预制体与动画由生成工具维护，尺寸已烘焙在 156 乘 156 的画布中，目录不额外配置缩放。
    fissionSpawn: 'units/projectiles/分裂菇_生成分身/分裂菇_生成分身',
    // prefab/anim 由 tools/build_xiantao_quake_fx.py 生成；地面裂纹半径 = 54 逻辑 px
    quakeStrike: 'units/projectiles/仙桃行者_重击技能/仙桃行者_重击技能',
    // 仙桃行者普攻刀光，走默认 caster / melee 兜底，不登记 spec
    spearSlash: 'units/projectiles/长枪兵普攻_刀光/长枪兵普攻_刀光',
    // 复用灼热地带素材，文明之火走事件级 tint 染蓝，保留原色给火焰树妖
    hotZone: 'units/projectiles/火焰树妖_灼热地带技能/火焰树妖_灼热地带技能',
    iceCone: 'units/projectiles/冰法师_冰锥/冰法师_冰锥',
    // 机甲菇武器绞杀扇形挥击特效，由专用构建脚本生成并对齐 150 逻辑像素判定半径。
    // 贴图锚点位于施法者脚下左端，美术尖端朝向横向正轴，通过零度朝向偏移旋转对齐目标方向。
    jiajiguFan: 'units/projectiles/机甲菇_武器绞杀/机甲菇_武器绞杀',
    // 技能范围指示白环预制体配置，原始生成半径为横向 256 屏幕像素、纵向 214 屏幕像素，实际尺寸仅通过事件级 effectScale 控制。
    skillRangeRing: 'units/projectiles/技能范围_白环/技能范围_白环',
    // 运动霸天外飞石砸落特效，冲击波锚点位于中心椭圆并按 80 逻辑像素判定半径匹配尺寸。
    yundongbaMeteor: 'units/projectiles/运动霸_砸落技能/运动霸_砸落技能',
    // 战士通用剑气特效，供菌盾冲锋、冲锋与尖刺冲锋共用。
    // 美术凸面朝向横向负轴，需配合飞行配置里的 180 度朝向偏移以正对前进方向。
    warriorQi: 'units/projectiles/战士通用剑气/战士通用剑气',
    // 冰法师通用子弹预制体，供急冻光线弹体与冰山陨落落地打击共用，采用双层节点与循环序列帧。
    iceMageBullet: 'units/projectiles/冰法师通用子弹/冰法师通用子弹',
    /** 上面那颗的命中爆炸（13 帧一次性 1.083s）。*/
    iceMageBulletImpact: 'units/projectiles/冰法师通用子弹命中/冰法师通用子弹命中',
    // 通用治疗光环骨骼特效，各治疗途径共享同一预制体且不使用染色与子节点叠加，避免多处表现相互干扰。
    healAura: 'units/projectiles/通用治疗特效/通用治疗特效',
    // 卡牌通用单体子弹系列（单张主体图加程序化白色三角形拖尾）。
    // 预制体统一采用根节点加 body 的双层结构由脚本生成，拖尾通过视图绘图挂在宿主节点上，因此目录不设 nodeScale，保持本地坐标等于屏幕像素。
    cardBulletPea: 'units/projectiles/卡牌常用子弹物件/豌豆游侠_子弹',
    cardBulletDujuan: 'units/projectiles/卡牌常用子弹物件/毒箭菇_子弹',
    cardBulletJack: 'units/projectiles/卡牌常用子弹物件/杰克藕_子弹',
    cardBulletMouth: 'units/projectiles/卡牌常用子弹物件/大嘴花_子弹',
    cardBulletPeach: 'units/projectiles/卡牌常用子弹物件/仙桃行者_子弹',
    cardBulletYulin: 'units/projectiles/卡牌常用子弹物件/玉林好汉_子弹',
    cardBulletCurse: 'units/projectiles/卡牌常用子弹物件/诅咒菇_子弹',
    // 榴莲 / 橄榄球 / 篮球：结构与上面七颗一致，仅文件名按美术交付原名不带「_子弹」后缀。
    cardBulletDurian: 'units/projectiles/卡牌常用子弹物件/榴莲',
    cardBulletRugby: 'units/projectiles/卡牌常用子弹物件/橄榄球',
    cardBulletBasket: 'units/projectiles/卡牌常用子弹物件/篮球',
    // 破阵术缺省弹体路径，供未登记专属美术的单位共用；专属覆盖表在 ZCLanceFx 中定义。
    lanceArrow: 'units/projectiles/子弹_新怪物/通用箭矢',
    // 风炮菇与水手菇系列循环序列帧弹体与命中特效。
    // 预制体由专用脚本生成为根节点加 offset 结构；拖尾由视图侧绘制，目录不设 nodeScale 以对齐同一组拖尾尺度参数。
    windCannonBullet: 'units/projectiles/风炮菇_子弹/风炮菇_子弹',
    windCannonBulletImpact: 'units/projectiles/风炮菇_子弹命中/风炮菇_子弹命中',
    sailorBullet: 'units/projectiles/水手菇_子弹/水手菇_子弹',
    sailorBulletImpact: 'units/projectiles/水手菇_子弹命中/水手菇_子弹命中',
} as const;

export const ZC_EFFECT_BEHAVIOR_KEYS = {
    blinkStrike: 'blink_strike',
    boltStrike: 'bolt_strike',
    chainDamage: 'chain_damage',
    selfAura: 'self_aura',
    trapPlace: 'trap_place',
    splashShot: 'splash_shot',
    sporeBurst: 'spore_burst',
    burstAura: 'burst_aura',
    burstKnockback: 'burst_knockback',
    fanSlow: 'fan_slow',
    singleStrike: 'single_strike',
    chargeShield: 'charge_shield',
    legacyDash: 'legacy_dash',
    windBolt: 'wind_bolt',
    missileBarrage: 'missile_barrage',
    stormZone: 'storm_zone',
    rayBeam: 'ray_beam',
    fireZone: 'fire_zone',
    /** 无独立 prefab，命中播 quakeStrike（路径随 unitPrefabPaths['68009'] 收取） */
    dashChain: 'dash_chain',
    /** 追踪打击（群星坠落 / 戈壁箭雨），弹体走 `zcMissileFxOf`，本身没有 castXxx 回调 */
    randomStrike: 'random_strike',
    summonUnit: 'summon_unit',
    /** 纯数据参数袋车道，按单位覆盖补收个别表现资源 */
    skillParams: 'skill_params',
    /** 按单位覆盖群体治疗的护盾表现，避免无护盾的同车道技能预载 */
    selfCast: 'self_cast',
    /** 通用治疗光环：不在任何技能车道上，靠预热常驻（治疗来自吸血 / 群体治疗等多条路） */
    healAura: 'heal_aura',
} as const;

/** wind_bolt / missile_barrage 合收四件套，防止双主动卡只加载一半资源 */
export const ZC_EFFECT_BEHAVIOR_SPECS: readonly IZCEffectBehaviorSpec[] = Object.freeze([
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike,
        prefabPaths: [ZC_EFFECT_PATHS.blink],
        notes: '施法瞬间闪现',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.selfAura,
        prefabPaths: [ZC_EFFECT_PATHS.sustainedAura],
        unitPrefabPaths: {
            '68025': [ZC_EFFECT_PATHS.selfAuraFlame],
            '68016': [ZC_EFFECT_PATHS.lightningImpact],
            '68026': [ZC_EFFECT_PATHS.selfAuraFire],
        },
        notes: '默认光柱；按单位覆盖，改半径需同步 auraRadius',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.boltStrike,
        prefabPaths: [ZC_EFFECT_PATHS.bolt],
        notes: '五雷轰顶落雷',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.chainDamage,
        prefabPaths: [ZC_EFFECT_PATHS.chainArc],
        notes: '首尾相接的水墨电弧，与落雷分开',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.trapPlace,
        prefabPaths: [
            ZC_EFFECT_PATHS.trapSpawn,
            ZC_EFFECT_PATHS.trapIdle,
            ZC_EFFECT_PATHS.trapExpire,
            // 蘑菇爆炸 101704 按 skillId 切用 burstImpact
            ZC_EFFECT_PATHS.burstImpact,
        ],
        notes: '生成/常驻/爆炸；101704 爆炸切用 burstImpact',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.splashShot,
        prefabPaths: [ZC_EFFECT_PATHS.splashMissile, ZC_EFFECT_PATHS.burstImpact],
        warmup: true,
        notes: '弹体 + 爆点；与 spore_burst 共用',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.sporeBurst,
        prefabPaths: [ZC_EFFECT_PATHS.splashMissile, ZC_EFFECT_PATHS.burstImpact],
        warmup: true,
        notes: '弹体 + 爆点；与 splash_shot 共用',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.burstAura,
        prefabPaths: [ZC_EFFECT_PATHS.burstImpact],
        warmup: true,
        notes: '自身圆心爆点',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.burstKnockback,
        prefabPaths: [ZC_EFFECT_PATHS.burstImpact],
        warmup: true,
        notes: '自身圆心爆点',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.fanSlow,
        // 武器绞杀已直接使用完整扇形挥击预制体，无需在本行为组重复登记爆点路径。
        prefabPaths: [ZC_EFFECT_PATHS.jiajiguFan],
        notes: '扇形挥击单条特效，尺寸 = fanRadius，锚点在施法者、尖端朝目标',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.singleStrike,
        prefabPaths: [ZC_EFFECT_PATHS.singleStrike],
        warmup: true,
        notes: '贴目标播放撕裂',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.chargeShield,
        // 轻骑兵冲锋残影路径仅供轻骑兵普攻技能表的直接路径引用，不作为默认冲锋车道预热资源。
        prefabPaths: [ZC_EFFECT_PATHS.warriorQi, ZC_EFFECT_PATHS.dashGuard],
        warmup: true,
        notes: '剑气飞行 + 落地护盾',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.legacyDash,
        prefabPaths: [ZC_EFFECT_PATHS.warriorQi, ZC_EFFECT_PATHS.dashGuard],
        warmup: true,
        notes: '剑气飞行 + 落地护盾；与 charge_shield 共用',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.windBolt,
        prefabPaths: [
            ZC_EFFECT_PATHS.clownDart,
            ZC_EFFECT_PATHS.windHurricane,
            ZC_EFFECT_PATHS.missileBody,
            ZC_EFFECT_PATHS.missileImpact,
        ],
        warmup: true,
        notes: '风弹/飓风/导弹/命中四件套；与 missile_barrage 共组',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.missileBarrage,
        prefabPaths: [
            ZC_EFFECT_PATHS.clownDart,
            ZC_EFFECT_PATHS.windHurricane,
            ZC_EFFECT_PATHS.missileBody,
            ZC_EFFECT_PATHS.missileImpact,
        ],
        warmup: true,
        notes: '风弹/飓风/导弹/命中四件套；与 wind_bolt 共组',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.stormZone,
        prefabPaths: [ZC_EFFECT_PATHS.windHurricane],
        notes: '移动飓风；预热由 wind_bolt 组覆盖',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.rayBeam,
        // 用镭射飞龙同图保持红色光束（青底素材无法靠乘法染色提纯红），半长同步 ZCEffectTuning.rayBeamReferenceHalfLength
        prefabPaths: [ZC_EFFECT_PATHS.laserAttack],
        notes: '矩形光束，共用镭射飞龙红图',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.fireZone,
        // 蓝色由事件级 tint 提供，目录不写死
        prefabPaths: [ZC_EFFECT_PATHS.hotZone],
        notes: '复用灼热地带素材，事件级 tint 染蓝',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.summonUnit,
        prefabPaths: [
            ZC_EFFECT_PATHS.fissionSpawn,
            // 舞王脚底光环复用 sustainedAura，仅在有该车道时按需加载
            ZC_EFFECT_PATHS.sustainedAura,
        ],
        notes: '分身生成爆点 + 舞王脚底光环（仅 68014 / 68031 按需加载）',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.skillParams,
        prefabPaths: [],
        unitPrefabPaths: {
            '68002': [ZC_EFFECT_PATHS.dashGuard],
            '68009': [ZC_EFFECT_PATHS.quakeStrike],
        },
        // 仅补对局资源清单；不设 warmup（dashGuard 已有冲锋组预热，公共路径置空防泛载）
        notes: '按单位补收：68002 护盾 / 68009 重击柱',
    },
    {
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.selfCast,
        prefabPaths: [],
        unitPrefabPaths: { '68006': [ZC_EFFECT_PATHS.dashGuard] },
        notes: '按单位补收：68006 群体治疗附带护盾',
    },
    {
        // 治疗光环由多条不同治疗规则统一在受治出口触发，无法按单个技能车道收集，因此直接纳入全局预热集合。
        behaviorKey: ZC_EFFECT_BEHAVIOR_KEYS.healAura,
        prefabPaths: [ZC_EFFECT_PATHS.healAura],
        warmup: true,
        notes: '通用治疗光环：跨四条治疗路径共用，只能预热；时长见 ZCEffectTuning.healAuraSeconds',
    },
]);

export const ZC_EFFECT_SPECS: readonly IZCEffectSpec[] = Object.freeze([
    {
        prefabPath: ZC_EFFECT_PATHS.stormEgg,
        nodeScale: 0.7,
        notes: '30831 暴风：改倍率需同步 pvpSkill.areaRadius',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.missileImpact,
        nodeScale: 123 / 202,
        notes: 'strikeSplashRadius 80 逻辑；分母取可见宽 202（非画布 225）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.missileBody,
        nodeScale: 0.8,
        notes: '与爆炸 0.609 配套',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.windHurricane,
        nodeScale: 0.5,
        tint: [96, 255, 128],
        notes: '36251 飓风：areaRadius 60->30 需同步；同路径用于 101303 区域',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.deerGuard,
        nodeScale: 100 / 685,
        layer: 'top',
        overlayChild: 'fx_火船',
        notes: '画布高 685->100px；层序按 area 置顶',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.bigFist,
        nodeScale: 2.5,
        notes: '仅视觉',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.sustainedAura,
        // 持续光环预制体已按实际屏幕尺寸导出，不再设置额外节点缩放；普通范围用原尺寸，舞王大范围通过事件级缩放系数 ZC_SUMMON_AURA_COVER_SCALE 控制。
        notes: '贴图即屏上尺寸（画布 215×90，环 184×72）；改大小走事件 effectScale',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.lightningBullet,
        nodeScale: 0.35,
        notes: '雷蕉电弹；与拖尾宽度配套调整',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.chargeDash,
        nodeScale: 0.4,
        anchor: 'midpoint',
        // 轻骑兵冲锋残影保留在此处仅用于给轻骑兵普攻配表路径提供锚点，三类冲锋技能已统一使用 warriorQi。
        notes: '线段中点残影（仅 30191 配表路径在用，已不在冲锋车道上）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.dashGuard,
        nodeScale: 0.55,
        notes: '落地护盾缩放',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.nutAttack,
        anchor: 'midpoint',
        notes: '30802/30803 播在出手与受击中点',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.yulinDart,
        liftY: 20,
        notes: '脚点到身体中心补偿 20 视图 px',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.yulinDartEmpowered,
        liftY: 20,
        notes: '与普攻高度一致',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.clownDart,
        liftY: 30,
        notes: '脚点到身体中心补偿 30 视图 px',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.axeBlade,
        flight: {
            speed: 420,
            minSeconds: 0.14,
            maxSeconds: 0.6,
            facingOffsetDegrees: 0,
        },
        notes: '30271；美术正面 +X',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.boxerStrike,
        facingDegrees: 180,
        notes: '30713/30852；美术正面 -X',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.laserAttack,
        fadeSeconds: 0.18,
        notes: '30719/30845 命中后定格 0.18s',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.thunderBulletImpact,
        nodeScale: 0.5,
        // 仅影响视觉，不改 areaRadius 判定；同图与雷弹攻击共享资产，勿直接改 prefab
        notes: '30231 命中爆点（烘焙 0.7 * 0.5 = 0.35）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cidianBulletImpact,
        // 火球贴图已按屏幕显示尺寸直接导出，目录层不额外挂载 nodeScale。
        notes: '30717 命中爆点（贴图即屏上尺寸 62×80，prefab 与目录倍率都是 1）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.quakeStrike,
        anchor: 'target',
        // area 默认压地面，重击柱需置顶
        layer: 'top',
        // 重击特效尺寸已按判定范围直接烘焙在画布中，改动判定半径时需同步更新构建脚本与技能参数。
        notes: '68009 重击；地面裂纹匹配判定圆',
        durationSeconds: ZC_EFFECT_TUNING.quakeStrikeSeconds,
    },
    {
        // 机甲菇武器绞杀扇形挥击配置；贴图尖端朝横向正轴，必须显式设置 facingDegrees 为 0 才能按施法方向旋转。
        prefabPath: ZC_EFFECT_PATHS.jiajiguFan,
        facingDegrees: 0,
        layer: 'top',
        // 一次性 19 帧 = 0.792s，与 `ZC_FAN_SWEEP_SECONDS` 同源（见 ZCFanSweepFx）。
        durationSeconds: ZC_EFFECT_TUNING.fanSweepSeconds,
        notes: '扇形挥击：前伸 = fanRadius（150 逻辑 = 115.31 屏上 px）',
    },
    {
        // 技能范围白环配置于地面层且不跟随单位，显示尺寸完全由事件级 effectScale 决定。
        prefabPath: ZC_EFFECT_PATHS.skillRangeRing,
        layer: 'ground',
        notes: '技能范围圈：scale 1 = 横向半径 256 屏上 px，纵向 214（透视 0.8361）',
    },
    {
        // 运动霸天外飞石特效配置，由技能配置表路径直接驱动；因表现包含空中坠落与火柱，需置于 top 层防止被落点单位遮挡，尺寸已烘焙在预制体内部。
        prefabPath: ZC_EFFECT_PATHS.yundongbaMeteor,
        layer: 'top',
        // 天外飞石完整动画为 33 帧（1.375 秒），通过指定固定播放时长覆盖区域零间隔配置导致的瞬时回收。
        durationSeconds: ZC_EFFECT_TUNING.meteorSlamSeconds,
        notes: '天外飞石：爆点外沿 = 判定圆（areaRadius 80 → 123 屏上 px）',
    },
    {
        // 通用治疗特效（Spine）配置：
        // 置于 top 层确保光环清晰压在单位身前不被地面角色遮挡；
        // 设置全局 nodeScale 为 0.5 使光环直径匹配半个角色身位，且不随缩放压低垂直抬升量 49，保持中心落在身体腰线。
        prefabPath: ZC_EFFECT_PATHS.healAura,
        nodeScale: 0.5,
        layer: 'top',
        durationSeconds: ZC_EFFECT_TUNING.healAuraSeconds,
        notes: '通用治疗光环：动画 eff_buff_heal（一次性 1.0s），基准 0.5 × 体型半程跟随',
    },
    {
        // 战士通用剑气配置：
        // 启用 flight 使其按起止点逐帧飞行并旋转；贴图凸面朝横向负轴，故朝向偏移设为 180 度；尺寸已烘焙在画布中，寿命沿用冲锋时间常数。
        prefabPath: ZC_EFFECT_PATHS.warriorQi,
        layer: 'top',
        flight: {
            speed: 420,
            minSeconds: 0.14,
            maxSeconds: 0.6,
            facingOffsetDegrees: 180,
        },
        notes: '冲锋三卡共用；飞行定格帧 skill_1_24，凸面朝 -X',
    },
    {
        // 冰法师通用子弹配置，供急冻光线（水平弹道）与冰山陨落（垂直下落）共用。
        // 启用 flight 以便弹道与落点表现都能读取朝向偏移；素材正向为纵向正轴，故朝向偏移设为负 90 度使弹头始终朝前；
        // 尺寸已在预制体内完成缩印，且禁用按距离拉伸以维持固定冰弹形态。
        prefabPath: ZC_EFFECT_PATHS.iceMageBullet,
        layer: 'top',
        flight: {
            speed: 420,
            minSeconds: 0.12,
            maxSeconds: 0.55,
            facingOffsetDegrees: -90,
        },
        notes: '急冻光线弹体 / 冰山陨落落地一击；素材正前方 +Y，循环序列帧 7 帧 @24',
    },
    {
        //  命中爆炸与弹体同一个 prefab 家族（13 帧一次性 1.083s @12）。
        //  不给 `flight`：命中是原地播的一次性演出，没有"飞行方向"可言。
        prefabPath: ZC_EFFECT_PATHS.iceMageBulletImpact,
        layer: 'top',
        notes: '冰法师通用子弹命中；13 帧一次性，尺寸烘焙在 prefab（0.5 ⇒ 屏上 88×128）',
    },
    // 七款通用卡牌子弹均已在预制体内烘焙缩放且素材正向为横向正轴，故目录不设 nodeScale 与 flight 偏移。
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletPea,
        layer: 'top',
        notes: '豌豆游侠子弹：绿球，屏上 23.5×23.5（第 58 批在整批口径上再 ×0.7）；普攻 30701 + 机关枪连发共用',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletDujuan,
        layer: 'top',
        // 毒箭菇子弹飞行中沿纵轴做挤压缩放抖动。
        wobble: { axis: 'y', amount: 0.05, periodSeconds: 0.28 },
        notes: '毒箭菇子弹：蘑菇，屏上 48×48；蘑菇爆炸 101704 的**飞行段**（落地仍播陷阱）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletJack,
        layer: 'top',
        notes: '杰克藕子弹：橙子弹头，屏上 63×37；普攻 30717 + 戈壁箭雨弹道雨共用',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletMouth,
        layer: 'top',
        // 杰克藕弹体飞行中沿横轴做伸缩摆动。
        wobble: { axis: 'x', amount: 0.05, periodSeconds: 0.28 },
        notes: '大嘴花子弹：蛇形藤，屏上 79×29；破阵术 100701 的投枪弹体',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletPeach,
        layer: 'top',
        notes: '仙桃行者子弹：红金箭，屏上 96×21；破阵术 100901 的投枪弹体',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletYulin,
        layer: 'top',
        notes: '玉林好汉子弹：玉米粒，屏上 59×39；普攻 30716',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletCurse,
        layer: 'top',
        notes: '诅咒菇子弹：弯刀，屏上 84×28；破阵术 101802 的投枪弹体（拖尾染紫）',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletDurian,
        layer: 'top',
        notes: '榴莲子弹：带刺球，屏上 34×33',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletRugby,
        layer: 'top',
        //  2 圈/秒：与篮球同一句需求（「1 秒转 2 圈」）。负号在纯函数里加，这里只写圈数。
        spin: { turnsPerSecond: 2 },
        notes: '橄榄球子弹：椭圆球，屏上 32×36',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.cardBulletBasket,
        layer: 'top',
        spin: { turnsPerSecond: 2 },
        notes: '篮球子弹：球，屏上 34×34',
    },
    // 风炮菇与水手菇子弹素材正向为横向正轴，因此无需配置飞行朝向偏移；缩放已烘焙在预制体内部。
    {
        prefabPath: ZC_EFFECT_PATHS.windCannonBullet,
        layer: 'top',
        notes: '风炮菇子弹：12 帧 @12fps 循环（1.0s），屏上 31.8×35.6；普攻 30401',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.windCannonBulletImpact,
        layer: 'top',
        anchor: 'target',
        //  12 帧 @28 = 0.429s：命中事件只活 0.35s（`pushImpactEffect`），按 12fps 播只会看见 4 帧。
        notes: '风炮菇命中：12 帧 @28 一次性（0.429s），屏上 85×100',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.sailorBullet,
        layer: 'top',
        notes: '水手菇子弹：6 帧 @12fps 循环（0.5s），屏上 45.9×24.6；普攻 30262',
    },
    {
        prefabPath: ZC_EFFECT_PATHS.sailorBulletImpact,
        layer: 'top',
        anchor: 'target',
        notes: '水手菇命中：10 帧 @24 一次性（0.417s），屏上 85×100',
    },
    // ── 守卫塔（2026-12-02 第 83 批）────────────────────────────────────────────
    // 三条塔的弹体（箭矢 / 导弹 / 光束）复用既有素材，不新登记尺寸：
    // 箭矢与光束的缩放烘在 prefab 自身，导弹走 `missileBody` 的 `nodeScale: 0.8`。
    // 只有下面这两条是新路径，理由是「塔要的落点/层序与它们原来的主人不同」。
    {
        // 69001 普通箭塔的箭矢。走 `projectile` 事件被带着飞 ⇒ `anchor` 不参与
        // （回落 `caster`，别读成「贴在塔身上」）；置顶才不会被弹道上的角色挡住。
        // 拖尾在 `ZC_EFFECT_TRAIL_SPECS`（白色三角形，与 68010 导弹同一族）。
        prefabPath: ZC_EFFECT_PATHS.towerArrow,
        layer: 'top',
        notes: '69001 箭塔弹体：弓兵通用箭矢，`pvpSkill` 30691；白三角拖尾在拖尾表',
    },
    {
        // 69002 电塔的落雷。需求原话「敌人进入守卫塔的攻击距离时，**直接在敌人的坐标位置**
        // 播放雷武将的闪电特效（序列帧）」⇒ 锚点必须是 `target`，不是 `caster`。
        // 层置顶：雷电从天上劈在单位身上，压地面层会被单位自己盖住。
        prefabPath: ZC_EFFECT_PATHS.thunderGeneral,
        layer: 'top',
        anchor: 'target',
        notes: '69002 电塔落雷：雷法师武将闪电序列帧，`pvpSkill` 30692（mode=melee）',
    },
]);

/** 未登记的弹体不画拖尾；数值为宿主本地 px */
export const ZC_EFFECT_TRAIL_SPECS: Readonly<Record<string, IZCEffectTrailSpec>> = Object.freeze({
    // 镭射飞龙与连射导弹弹体共用白色三角形拖尾，尺寸参数已按宿主 0.8 缩放反算，尖端收窄以贴合尾迹。
    [ZC_EFFECT_PATHS.missileBody]: {
        startX: -26,
        length: 100,
        rootHalfWidth: 20,
        tipHalfWidth: 1.3,
        slices: 12,
        color: [255, 255, 255],
        alpha: 0.62,
    },
    // 按宿主 0.35 缩放反算本地尺寸，维持屏上长 55、根半宽 8
    [ZC_EFFECT_PATHS.lightningBullet]: {
        startX: -57.142857,
        length: 157.142857,
        rootHalfWidth: 22.857143,
        tipHalfWidth: 2.857143,
        slices: 12,
        color: [255, 255, 255],
        alpha: 0.6,
    },
    // 通用卡牌子弹白色三角形拖尾配置：
    // 因预制体不设 nodeScale（宿主保持 1 倍），下列几何尺寸直接对应屏幕像素；
    // 各弹体共用相同的尾迹曲线，仅起点与根部半宽随各自子弹体型按比例调整（豌豆游侠弹体额外按 0.7 比例缩小）。
    [ZC_EFFECT_PATHS.cardBulletPea]: {
        startX: -10.0, length: 47.0, rootHalfWidth: 6.9, tipHalfWidth: 0.7, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletDujuan]: {
        startX: -14.3, length: 67.2, rootHalfWidth: 9.8, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletJack]: {
        startX: -18.8, length: 67.2, rootHalfWidth: 9.1, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletMouth]: {
        startX: -23.5, length: 67.2, rootHalfWidth: 7.7, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletPeach]: {
        startX: -28.5, length: 67.2, rootHalfWidth: 5.6, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletYulin]: {
        startX: -17.5, length: 67.2, rootHalfWidth: 9.8, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    // 诅咒菇使用专属紫色拖尾配置。
    [ZC_EFFECT_PATHS.cardBulletCurse]: {
        startX: -24.8, length: 67.2, rootHalfWidth: 7, tipHalfWidth: 1.05, slices: 12,
        color: [186, 140, 255], alpha: 0.6,
    },
    // 风炮菇（白色）与水手菇（青色）拖尾配置，使用统一几何比例与青色采样色值，且直接以屏幕像素配置。
    [ZC_EFFECT_PATHS.windCannonBullet]: {
        startX: -13.5, length: 67.2, rootHalfWidth: 13.4, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.sailorBullet]: {
        startX: -19.5, length: 67.2, rootHalfWidth: 12.3, tipHalfWidth: 1.05, slices: 12,
        color: [0, 224, 240], alpha: 0.55,
    },
    // 榴莲 / 橄榄球 / 篮球与上面七颗共用同一套拖尾曲线，rootHalfWidth 已顶到上限 13.4。
    [ZC_EFFECT_PATHS.cardBulletDurian]: {
        startX: -14.6, length: 67.2, rootHalfWidth: 13.4, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletRugby]: {
        startX: -13.6, length: 67.2, rootHalfWidth: 13.4, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    [ZC_EFFECT_PATHS.cardBulletBasket]: {
        startX: -14.3, length: 67.2, rootHalfWidth: 13.4, tipHalfWidth: 1.05, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
    //  2026-12-02 第 83 批：守卫塔 69001 的箭矢（用户「带白色三角形拖尾」）。
    //  宿主不设 `nodeScale`（目录里那条 spec 只有 `layer`）⇒ 下列几何就是屏幕像素。
    //  箭身比卡牌子弹长而细，所以根部半宽收到 7、长度给到 55 —— 再长会拖到塔身上，
    //  看起来像「箭后面还挂着一根杆」。
    [ZC_EFFECT_PATHS.towerArrow]: {
        startX: -19, length: 55, rootHalfWidth: 7, tipHalfWidth: 0.9, slices: 12,
        color: [255, 255, 255], alpha: 0.55,
    },
});

export const ZC_EFFECT_BEAM_SPECS: Readonly<Record<string, IZCEffectBeamSpec>> = Object.freeze({
    // 单位根在脚点，龙眼在 +44，末端补到模型中心 +30
    [ZC_EFFECT_PATHS.laserAttack]: {
        muzzleForward: 8,
        muzzleLift: 44,
        contentStart: 72 / 700,
        contentEnd: 628 / 700,
        widthScale: 0.8,
        coreWidth: 10,
        tailLift: 30,
        widthMultiplierBySkill: { 30845: 1.3 },
        overShootBySkill: { 30845: 1620 },
    },
});

/** 受击特效的锚点纵向补偿（视图 px），按受击表面而不是 prefab 路径。*/
const ZC_HIT_FX_SURFACE_LIFT_Y: Readonly<Record<ZCEffectHitSurface, number>> = {
    unit: 0,
    wall: 0,
    building: 15.651,
};

const SPEC_BY_PATH = new Map<string, IZCEffectSpec>();
for (const spec of ZC_EFFECT_SPECS) {
    if (SPEC_BY_PATH.has(spec.prefabPath)) {
        throw new Error(`ZCEffectCatalog: duplicate prefabPath ${spec.prefabPath}`);
    }
    SPEC_BY_PATH.set(spec.prefabPath, spec);
}

const BEHAVIOR_BY_KEY = new Map<string, IZCEffectBehaviorSpec>();
for (const spec of ZC_EFFECT_BEHAVIOR_SPECS) {
    if (BEHAVIOR_BY_KEY.has(spec.behaviorKey)) {
        throw new Error(`ZCEffectCatalog: duplicate behaviorKey ${spec.behaviorKey}`);
    }
    BEHAVIOR_BY_KEY.set(spec.behaviorKey, spec);
}

export function zcEffectSpecOfPath(
    effectPrefabPath: string | null | undefined,
): IZCEffectSpec | null {
    if (!effectPrefabPath) return null;
    return SPEC_BY_PATH.get(effectPrefabPath) ?? null;
}

export function zcEffectNodeScaleOf(
    effectPrefabPath: string | null | undefined,
): number {
    const scale = zcEffectSpecOfPath(effectPrefabPath)?.nodeScale;
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return 1;
    return scale;
}

export function zcEffectAnchorOf(
    effectPrefabPath: string | null | undefined,
): ZCEffectAnchor {
    return zcEffectSpecOfPath(effectPrefabPath)?.anchor ?? 'caster';
}

export function zcEffectLiftYOf(
    effectPrefabPath: string | null | undefined,
): number {
    const lift = zcEffectSpecOfPath(effectPrefabPath)?.liftY;
    return typeof lift === 'number' && Number.isFinite(lift) ? lift : 0;
}

/** 未登记返回 null，由调用方按事件类型回落 */
export function zcEffectLayerOfPath(
    effectPrefabPath: string | null | undefined,
): ZCEffectLayer | null {
    return zcEffectSpecOfPath(effectPrefabPath)?.layer ?? null;
}

export function zcEffectOverlayChildOf(
    effectPrefabPath: string | null | undefined,
): string | null {
    return zcEffectSpecOfPath(effectPrefabPath)?.overlayChild ?? null;
}

export function zcEffectFlightOf(
    effectPrefabPath: string | null | undefined,
): IZCEffectFlight | null {
    return zcEffectSpecOfPath(effectPrefabPath)?.flight ?? null;
}

/** 飞行段偏移优先于静态朝向偏移 */
export function zcEffectFacingOffsetOf(
    effectPrefabPath: string | null | undefined,
): number | null {
    const spec = zcEffectSpecOfPath(effectPrefabPath);
    if (!spec) return null;
    if (spec.flight) return spec.flight.facingOffsetDegrees;
    return spec.facingDegrees ?? null;
}

export function zcEffectFadeSecondsOf(
    effectPrefabPath: string | null | undefined,
): number {
    const seconds = zcEffectSpecOfPath(effectPrefabPath)?.fadeSeconds;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return 0;
    return seconds;
}

/** 一次性长演出寿命下限（秒）；0 表示沿用事件默认寿命 */
export function zcEffectDurationOf(
    effectPrefabPath: string | null | undefined,
): number {
    const seconds = zcEffectSpecOfPath(effectPrefabPath)?.durationSeconds;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return 0;
    return seconds;
}

export function zcEffectTintOf(
    effectPrefabPath: string | null | undefined,
): ZCEffectTint | null {
    const tint = zcEffectSpecOfPath(effectPrefabPath)?.tint;
    if (!tint) return null;
    for (const channel of tint) {
        if (!Number.isFinite(channel)) return null;
    }
    return tint;
}

/**
 * 弹体的飞行抖动配置；未登记 / 形态非法 ⇒ `null`（不抖）。
 *
 * 三处逐字段校验而不是直接把对象扔给视图：`amount` / `periodSeconds` 写错一个
 * （0 / 负数 / 字符串）在视图侧会变成 `Infinity` 或 `NaN` 写进 `setScale`，
 * 整颗子弹从屏幕上消失且**不报错** —— 这类「美术突然没了」最难查。
 */
export function zcEffectWobbleOf(
    effectPrefabPath: string | null | undefined,
): IZCBulletWobble | null {
    const wobble = zcEffectSpecOfPath(effectPrefabPath)?.wobble;
    if (!wobble) return null;
    if (wobble.axis !== 'x' && wobble.axis !== 'y') return null;
    if (!Number.isFinite(wobble.amount) || wobble.amount <= 0) return null;
    if (!Number.isFinite(wobble.periodSeconds) || wobble.periodSeconds <= 0) return null;
    return wobble;
}

/**
 * 弹体的 Z 轴自转配置；未登记 / 形态非法 ⇒ `null`（不转）。
 *
 * 与 `zcEffectWobbleOf` 同一条理由：`turnsPerSecond` 写成 0 / 负数 / 字符串时，
 * 视图侧会拿到 `Infinity` 或 `NaN` 角度，整颗子弹的变换矩阵变成 NaN ——
 * **子弹从屏幕上消失，且一行报错都没有**。
 */
export function zcEffectSpinOf(
    effectPrefabPath: string | null | undefined,
): IZCBulletSpin | null {
    const spin = zcEffectSpecOfPath(effectPrefabPath)?.spin;
    if (!spin) return null;
    if (!Number.isFinite(spin.turnsPerSecond) || spin.turnsPerSecond <= 0) return null;
    return spin;
}

export const ZC_EFFECT_MISSILE_BY_UNIT: Readonly<Record<string, IZCEffectMissileSpec>> = Object.freeze({
    '68010': {
        missilePrefabPath: ZC_EFFECT_PATHS.missileBody,
        impactPrefabPath: ZC_EFFECT_PATHS.missileImpact,
        //  弧线中段最大横向偏移（世界 px）。一格 = `HEX_GRID_LOGICAL_ROW_STEP` 42 ⇒ 96 ≈ 2.3 格。
        //  2026-11-30 用户口径「追踪导弹的曲线应该加大弧度，更加的弯曲」（附红线示意：
        //  导弹先向下兜出去、再抬回目标）。原值 36（≈0.86 格）在屏上只有 28px 摆幅，
        //  肉眼看就是「几乎直线」，所以 96 是照红线那张图的兜幅给的。
        //  🔴 这条弧线现在是**模型侧**的：`ZCProjectileSystem` 每步按同一个 `sin(π·flown)`
        //  把弹道本身平移 ⇒ 判定与画面完全同源，「擦到谁就炸谁」才成立。视图不再二次横推。
        arcOffset: 96,
        speed: 200,
        //  🔴 这里**不登记 `count`**（2026-12-02 去掉原值 3）。
        //  `count` 是「恒定发数」，会整体盖掉 `pvpSkillPlan.strikeCount` 的等级成长 ——
        //  登记 3 之后 L2 的 4 枚、L3 的 5 枚永远发不出来（设计案第 50 行 K/L/M 列写死 3/4/5）。
        //  去掉后发数 = 表里 `strikeCount`，每枚各锁一个目标，符合「发射 N 枚、每枚独立锁定」。
        //  历史：2026-11-05 曾用 `count: 3` 治「一次出现 6 颗」—— 那个 6 其实是**两条龙各自
        //  施法**（3+3），单次施法本身没错；用恒定发数压掉等级成长属于治错了地方。
        //  同类参照 68024：它的注释也明确「不登记 count」。
    },
    //  2026-11-25 第 51 批：急冻瓜 68024「急冻光线」102404。
    //  它原来是**没有弹体**的 —— `applyRandomStrike` 拿不到 missile spec 就走 else 分支
    //  「目标身上原地闪一下 + 立刻结算」。用户要「普通子弹飞行时箭头方向朝向目标」⇒
    //  必须真的飞，于是登记成 missile：`pushProjectile` 生成弹道，命中时结算伤害 + 麻痹。
    //  · `arcOffset: 0`：直线飞（弧线是镭射飞龙 68010 的口径，冰弹不需要）。
    //  · **不登记 `count`**：`strikeCount = 3` 要「三个目标各一发」，登记了 count 反而会
    //    从候选里重复取、把 3 发都砸在同几个人身上（见 `ZCSkillResolutionSystem` 的 volley）。
    //  · 不给 `speed`：复用 `attackProfile.projectileSpeed`，与普攻弹速一致。
    //  · `warmup: false`：两颗 prefab 合计 ~8MB 美术（13 帧命中帧每张 300~600KB），
    //    只服务急冻瓜一张卡 ⇒ 按阵容收（`zcEffectMissilePathsForUnit`），不进首包预热。
    '68024': {
        missilePrefabPath: ZC_EFFECT_PATHS.iceMageBullet,
        impactPrefabPath: ZC_EFFECT_PATHS.iceMageBulletImpact,
        arcOffset: 0,
        warmup: false,
    },
});

export function zcEffectMissileOf(unitId: string): IZCEffectMissileSpec | null {
    return ZC_EFFECT_MISSILE_BY_UNIT[unitId] ?? null;
}

export function zcEffectMissilePathsForUnit(unitId: string): readonly string[] {
    const fx = ZC_EFFECT_MISSILE_BY_UNIT[unitId];
    return fx ? [fx.missilePrefabPath, fx.impactPrefabPath] : [];
}

export function zcEffectMissilePaths(): readonly string[] {
    const paths = new Set<string>();
    for (const fx of Object.values(ZC_EFFECT_MISSILE_BY_UNIT)) {
        paths.add(fx.missilePrefabPath);
        paths.add(fx.impactPrefabPath);
    }
    return [...paths];
}

/**
 * 守卫塔攻击的「观感参数」（2026-12-02 第 83 批），按 `pvpSkill.skillId` 索引。
 *
 * 为什么按技能号而不是按塔号：四座塔的攻击档案就是 `30691~30694`（表由
 * `ZCPvpConfigCompiler` 的 `30690 + (towerId - 69000)` 推出来，与
 * `towerDefence.unitSkillId` 同源），一套塔换技能行就换表现，键跟着技能走才不错位。
 * 与 `ZC_EFFECT_MISSILE_BY_UNIT`（按 `unitId`）是同一套写法 —— 塔不是单位，另开一张。
 *
 * 🔴 这里**只放观感 / 表现**，不放数值：判定半径（`areaRadius`）、弹速
 * （`projectileSpeed`）、伤害倍率（`damageRate`）全部在 `PVP-技能.xlsx` 里配，
 * 表是唯一真源。`splashDamageRate` 之所以落在代码，是因为 `pvpSkill` 没有这一列，
 * 而为了它给全表加一列不值当（83 行都要补空）。
 */
export interface IZCTowerAttackFx {
    /** 弹道中段最大横向偏移（世界 px）。缺省 0 = 直线飞；算法见 `ZCProjectileSystem`。*/
    readonly arcOffset?: number;
    /** 落点溅射相对直击的伤害比例；与表里的 `areaRadius` 配套使用。*/
    readonly splashDamageRate?: number;
    /** 命中 / 落点播放的特效 prefab；缺省不播。*/
    readonly impactEffectPrefabPath?: string;
    /**
     * 命中特效的整体倍率。用来让「特效有颜色的部分」正好等于判定直径 ——
     * 目录里的 `nodeScale` 是按它原来的主人（镭射飞龙 68010）定的，塔的判定半径不同，
     * 只能在事件级补差（`area` 事件从不按 `radius` 自动缩放）。
    */
    readonly impactEffectScale?: number;
    /** 命中时按这个职业播受击特效（覆盖「按攻击方卡牌职业」的缺省口径）；缺省不播。*/
    readonly attackerTrait?: ZCAttackTrait;
}

export const ZC_TOWER_ATTACK_FX: Readonly<Record<number, IZCTowerAttackFx>> = Object.freeze({
    // 69001 普通箭塔：抛物线箭矢。
    //  `arcOffset` 取 22 而不是导弹的 96 —— 箭塔射程只有 2 格（`pvpSkill` 无关，
    //  是 `towerDefence.atkRange` 230 逻辑 ≈ 84 世界 px），摆幅再大会变成「绕着塔画圈」。
    //  `22 / 84 ≈ 26%` 的弦高，肉眼看得出是条弧、又不至于偏出目标。
    30691: {
        arcOffset: 22,
    },
    // 69002 电塔：无弹体。落点在目录用 `anchor: 'target'` 钉死，这里不需要任何弹道参数。
    //  留空对象而不是不登记：让「这座塔有档案」这件事在表里显式可见。
    30692: {},
    // 69003 守卫塔：抛物线导弹 + 落点范围半伤。
    30693: {
        arcOffset: 30,
        /**
         * 需求「特效范围内敌人受到该塔的一半伤害」。
         * 直击那一下是全额（走 `resolveProjectileHit` 的 `baseDamage`），
         * 溅射圈里的**其他**敌人各吃一半 —— 主目标不重复吃，见 `resolveProjectileHit` 里
         * `splash.id === target.id` 那条 continue。
         */
        splashDamageRate: 0.5,
        impactEffectPrefabPath: ZC_EFFECT_PATHS.missileImpact,
    },
    // 69004 机器守卫：镭射飞龙普攻那道红光束（`ZC_EFFECT_BEAM_SPECS` 里有它）。
    //  需求「命中敌人，敌人身上播放法师受击特效」⇒ 强制按法师播，不看塔本身有没有职业。
    //  塔是建筑、没有 `traits`，不写这一条的话受击特效整条链都进不去（`ZCGameModel.pushHitFx`
    //  第 2573 行拿不到职业就直接 return）。
    30694: {
        attackerTrait: ZCAttackTrait.Mage,
    },
});

export function zcTowerAttackFxOf(skillId: number | null | undefined): IZCTowerAttackFx | null {
    if (skillId == null) return null;
    return ZC_TOWER_ATTACK_FX[skillId] ?? null;
}

/** 与资源计划共用行为组路径查找（优先单位覆盖） */
export function zcEffectPathsForBehavior(
    behaviorKey: string | null | undefined,
    unitId?: string | null,
): readonly string[] {
    if (!behaviorKey) return [];
    const spec = BEHAVIOR_BY_KEY.get(behaviorKey);
    if (!spec) return [];
    if (unitId) {
        const override = spec.unitPrefabPaths?.[unitId];
        if (override) return override;
    }
    return spec.prefabPaths;
}

export function zcAllEffectPaths(): readonly string[] {
    const paths = new Set<string>();
    for (const spec of ZC_EFFECT_SPECS) paths.add(spec.prefabPath);
    for (const spec of ZC_EFFECT_BEHAVIOR_SPECS) {
        for (const path of spec.prefabPaths) paths.add(path);
        for (const unitPaths of Object.values(spec.unitPrefabPaths ?? {})) {
            for (const path of unitPaths) paths.add(path);
        }
    }
    for (const path of zcEffectMissilePaths()) paths.add(path);
    return [...paths];
}

/** 仅收集开战预热所需的导弹与 warmup 行为组，按需资源不入首包 */
export function zcWarmupEffectPaths(): readonly string[] {
    const paths = new Set<string>();
    // 导弹优先，保持与既有预热序列一致；`warmup: false` 的按阵容收（见 `IZCEffectMissileSpec.warmup`）
    for (const fx of Object.values(ZC_EFFECT_MISSILE_BY_UNIT)) {
        if (fx.warmup === false) continue;
        paths.add(fx.missilePrefabPath);
        paths.add(fx.impactPrefabPath);
    }
    for (const spec of ZC_EFFECT_BEHAVIOR_SPECS) {
        if (!spec.warmup) continue;
        for (const path of spec.prefabPaths) paths.add(path);
    }
    return [...paths];
}

export function zcEffectHitFxSurfaceLiftY(
    surface: ZCEffectHitSurface | null | undefined,
): number {
    if (!surface) return 0;
    const lift = ZC_HIT_FX_SURFACE_LIFT_Y[surface];
    return typeof lift === 'number' && Number.isFinite(lift) ? lift : 0;
}

export function zcEffectTrailOf(prefabPath: string | null | undefined): IZCEffectTrailSpec | null {
    if (!prefabPath) return null;
    return ZC_EFFECT_TRAIL_SPECS[prefabPath] ?? null;
}

export function zcEffectTrailPaths(): readonly string[] {
    return Object.keys(ZC_EFFECT_TRAIL_SPECS);
}

export function zcEffectBeamOf(effectPrefabPath: string | null | undefined): IZCEffectBeamSpec | null {
    if (!effectPrefabPath) return null;
    return ZC_EFFECT_BEAM_SPECS[effectPrefabPath] ?? null;
}

const SELF_AURA_LANDING_FX_BY_UNIT: Readonly<Record<string, string>> = {
    '68024': ZC_EFFECT_PATHS.iceMageBullet,
};

/** 自身光环技能的落地一次性表现路径；未登记单位返回 null。*/
export function zcSelfAuraLandingPath(
    behaviorKey: string | null | undefined,
    unitId?: string | null,
): string | null {
    if (behaviorKey !== ZC_EFFECT_BEHAVIOR_KEYS.selfAura) return null;
    return (unitId ? SELF_AURA_LANDING_FX_BY_UNIT[unitId] : undefined) ?? null;
}

/**
 * 技能范围指示白环的按单位名单。
 *
 * 白环标的是「这次技能的落点是**随机撒**出来的那一片」，所以只有「随机落点」的车道才该画。
 *
 * 🔴 2026-11-30 第 71 批：`68024`（急冻瓜【冰山陨落】）**移出**。
 * 用户原话：「冰山陨落这种没有随机范围伤害的隐藏掉白色圈」。
 * 冰山的落点是确定的（`auraAtTarget: 1` ⇒ 就是受击目标脚下），而且第 68 批之后冰体已经按
 * 1:1 铺满那个圈（可见宽 184.5px = 白圈直径）⇒ 白圈只是把冰山轮廓再描一遍，纯噪声。
 *
 * 留在名单里的两张都是真·随机撒：戈壁箭雨 `68008`、篮球火 `68030`。
 */
export const ZC_SKILL_RANGE_RING_UNITS: readonly string[] = Object.freeze(['68008', '68030']);

/** 单位是否启用技能范围指示白环。*/
export function zcRangeRingEnabledForUnit(unitId: string | null | undefined): boolean {
    return unitId != null && ZC_SKILL_RANGE_RING_UNITS.includes(unitId);
}

/** 单位所需预加载的技能范围环路径清单。*/
export function zcRangeRingPathsForUnit(unitId: string): readonly string[] {
    return zcRangeRingEnabledForUnit(unitId) ? [ZC_EFFECT_PATHS.skillRangeRing] : [];
}

/**
 * 「文明之火」（`fire_zone`）的蓝色（`[r, g, b]`，乘算叠色）。
 *
 * 原图主色是紫品红（最亮处 ≈ rgb(228,108,252)），乘这组数：
 * `228×70/255 ≈ 63`、`108×190/255 ≈ 80`、`252×255/255 = 252` ⇒ 亮蓝 rgb(63,80,252)。
 *
 * 🔴 为什么是「事件级 tint」而不是上面 `ZC_EFFECT_GROUPS` 里的路径色：灼热地带那张图
 * **同时**被火焰树妖 68003 自己的灼热地带（30811）用着，那边必须保持紫品红。
 * 同一张图两种颜色，染色只能跟着事件走（`ZCCombatEvent.tint` / `ZCGroundZoneState.tint`）。
 * 乘法只能压通道、不能提亮 —— 想要更亮的蓝得改美术，不是调这里。
 *
 * 🔴 常量本身放目录、不放 `ZCFireZoneFx`：目录是**被** façade 引用的那一层，
 * 反过来往目录里 `export ... from './ZCFireZoneFx'` 会形成编排器把 require 提到
 * 模块顶部的环，实测直接 TDZ 崩（`Cannot access 'ZC_EFFECT_BEHAVIOR_KEYS' before initialization`）。
 * façade 那边对同名常量做了转发，两处引用的是同一个数组。
 */
export const ZC_FIRE_ZONE_TINT: readonly [number, number, number] = Object.freeze([70, 190, 255] as const);

/**
 * 自身光环按单位覆盖造型：登记了就返回该单位的路径，否则退回通用光环图；不是这条车道返回 null。
 *
 * 与 `zcSelfAuraLandingPath` 的区别：这个是**常驻**光环（整段挂着），
 * 那个是落地那一刻的一次性表现。
 */
export function zcSelfAuraEffectPath(
    behaviorKey: string | null | undefined,
    unitId?: string | null,
): string | null {
    if (behaviorKey !== ZC_EFFECT_BEHAVIOR_KEYS.selfAura) return null;
    return zcEffectPathsForBehavior(behaviorKey, unitId)[0] ?? ZC_EFFECT_PATHS.sustainedAura;
}
