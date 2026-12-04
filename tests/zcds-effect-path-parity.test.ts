import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    ZC_EFFECT_BEAM_SPECS,
    ZC_EFFECT_BEHAVIOR_KEYS,
    ZC_EFFECT_BEHAVIOR_SPECS,
    ZC_EFFECT_PATHS,
    ZC_EFFECT_TRAIL_SPECS,
    zcEffectMissilePathsForUnit,
    zcEffectPathsForBehavior,
    zcWarmupEffectPaths,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { buildZCBattleWarmupPaths } from '../assets/script/app/zcds/model/ZCGameResourcePlan';

const ROOT = join(__dirname, '..');
const FX_DIRECTORY = join(ROOT, 'assets/script/app/zcds/model');

/** 旧实现的手工预热顺序（`buildZCBattleWarmupPaths([],[],[])` 含击杀横栏实测 30 条）。*/
const EXPECTED_WARMUP = [
    'ui/ZCGameHUD',
    'ui/ZCGameBoard',
    'ui/ZCGameHex',
    'ui/ZCGameUnit',
    'ui/ZCGameEffect',
    'ui/ZCGameWall',
    'ui/ZCGameWallLayer',
    'ui/ZCGameFloatText',
    'ui/ZCGameCardReveal',
    'ui/ZCGameLegendBanner',
    'ui/ZCGameKillBanner',
    // 2026-12-04：神器发动横栏（「玩家名 使用了神器 【神器名】」），与击杀横栏同一批四色底板。
    'ui/ZCGameArtifactBanner',
    'ui/ZCGameDecor',
    'units/effects/出生特效/出生特效',
    'units/effects/死亡特效/死亡特效',
    'units/effects/建筑死亡特效/建筑死亡特效',
    'units/effects/受击特效/射手受击/射手受击',
    'units/effects/受击特效/战士受击/战士受击',
    'units/effects/受击特效/法师受击/法师受击',
    'units/effects/受击特效/坦克受击/坦克受击',
    'ui/ZCSpawnSelection',
    'ui/ZCBossPanel',
    'units/projectiles/镭射飞龙_导弹技能/镭射飞龙_导弹技能',
    'units/projectiles/镭射飞龙_导弹技能命中/镭射飞龙_导弹技能命中',
    'units/projectiles/子弹_新怪物/通用箭矢',
    'units/projectiles/普攻爆炸/普攻爆炸',
    'units/projectiles/长戟兵_撕裂/长戟兵_撕裂',
    // 2026-11-25 第 49 批：冲锋三卡统一换【战士通用剑气】（原为 轻骑兵_冲锋 残影）。
    'units/projectiles/战士通用剑气/战士通用剑气',
    'units/projectiles/刀盾兵_护盾/刀盾兵_护盾',
    'units/projectiles/三叶小丑_普攻/三叶小丑_普攻',
    'units/projectiles/风法师_龙卷风/风法师_龙卷风',
    // 2026-11-25 第 47 批：治疗光环（详见 EXPECTED_BEHAVIOR_PATHS 里 heal_aura 的注释）。
    'units/projectiles/通用治疗特效/通用治疗特效',
];

/** 改造前 `ZCEffectCatalog` 各语义键对应的字面量路径（快照，不跟着实现改）。*/
const PATH_LITERALS = {
    stormEgg: 'units/projectiles/椰蛋战士_暴风/椰蛋战士_暴风',
    missileImpact: 'units/projectiles/镭射飞龙_导弹技能命中/镭射飞龙_导弹技能命中',
    missileBody: 'units/projectiles/镭射飞龙_导弹技能/镭射飞龙_导弹技能',
    windHurricane: 'units/projectiles/风法师_龙卷风/风法师_龙卷风',
    deerGuard: 'units/projectiles/鹿神守护/鹿神守护',
    bigFist: 'units/projectiles/大拳飞冲子弹类特效/大拳飞冲子弹类特效',
    sustainedAura: 'units/projectiles/持续光环伤害效果/持续光环伤害效果',
    lightningBullet: 'units/projectiles/雷弹攻击/雷弹攻击',
    // 2026-11-20：30231 的命中爆点（68016 / 68022 共用），单独挂 nodeScale 0.5。
    thunderBulletImpact: 'units/projectiles/雷弹命中/雷弹命中',
    // 2026-11-20 同轮：30717 的命中爆点（68008 杰克藕），同一口径 0.5。
    cidianBulletImpact: 'units/projectiles/磁电菇_子弹命中/磁电菇_子弹命中',
    // 2026-11-25 第 49 批前：冲锋车道播的是这张骑兵残影。
    // 现在只剩配表 30191「轻骑兵普攻」按字面量取它（不走目录、不预热）。
    chargeDash: 'units/projectiles/轻骑兵_冲锋/轻骑兵_冲锋',
    // 2026-11-25 第 49 批：三条冲锋车道统一换【战士通用剑气】。
    // 飞行定格帧 = `070-1-Skill_1_24`（1 帧），凸面朝 -X ⇒ 飞行朝向偏移 180°。
    warriorQi: 'units/projectiles/战士通用剑气/战士通用剑气',
    dashGuard: 'units/projectiles/刀盾兵_护盾/刀盾兵_护盾',
    nutAttack: 'units/projectiles/巨力坚果_普攻/巨力坚果_普攻',
    yulinDart: 'units/projectiles/玉林好汉_飞镖普攻/玉林好汉_飞镖普攻',
    yulinDartEmpowered: 'units/projectiles/玉林好汉_飞镖普攻_强化/玉林好汉_飞镖普攻_强化',
    clownDart: 'units/projectiles/三叶小丑_普攻/三叶小丑_普攻',
    axeBlade: 'units/projectiles/斧盾兵_反击气刃/斧盾兵_反击气刃',
    boxerStrike: 'units/projectiles/消灭学霸_普攻/消灭学霸_普攻',
    laserAttack: 'units/projectiles/镭射飞龙_普攻/镭射飞龙_普攻',
    // 2026-12-02 第 83 批：守卫塔两条新路径（69001 箭矢 / 69002 落雷）。
    // 箭矢 = 弓兵 30151 那份带 `body` 的真箭矢；落雷 = 雷法师武将技那张序列帧。
    // 都不进开战预热（塔是建筑、不在 `ZCVisualResourcePlan` 的按阵容清单里），
    // 靠 `pvpSkill` 30691/30692 两行的 `effectPrefabPath` 由
    // `buildZCBattleWarmupPaths` 的 skills 扫描收进首包 —— 那条路径与本用例无关
    // （它是传空 skills 调用的），但改这两行值时要记得同步。
    towerArrow: 'units/projectiles/弓兵_通用箭矢/弓兵_通用箭矢',
    thunderGeneral: 'units/projectiles/雷法师_武将闪电/雷法师_武将闪电',
    blink: 'units/projectiles/瞬间移动特效/瞬间移动特效',
    bolt: 'units/projectiles/磁电菇_劈雷技能/磁电菇_劈雷技能',
    // 2026-11-19 第 23 批：闪电链换【闪电链水墨风】，与落雷分家（快照里也补上这一条）。
    chainArc: 'units/projectiles/闪电链水墨风/闪电链水墨风',
    burstImpact: 'units/projectiles/普攻爆炸/普攻爆炸',
    singleStrike: 'units/projectiles/长戟兵_撕裂/长戟兵_撕裂',
    splashMissile: 'units/projectiles/子弹_新怪物/通用箭矢',
    trapSpawn: 'units/projectiles/科学家_陷阱/科学家_陷阱_出现',
    trapIdle: 'units/projectiles/科学家_陷阱/科学家_陷阱',
    trapExpire: 'units/projectiles/科学家_陷阱爆炸/科学家_陷阱爆炸',
    selfAuraFlame: 'units/projectiles/大威天芦_火焰光环/大威天芦_火焰光环',
    lightningImpact: 'units/projectiles/雷电冲击/雷电冲击',
    selfAuraFire: 'units/projectiles/麻辣铁锅_喷射火焰/麻辣铁锅_喷射火焰',
    // 2026-11-20 第 33 批：101404 分裂菇的「生成分身」爆点（散帧序列，见 build_fission_spawn_fx.py）。
    fissionSpawn: 'units/projectiles/分裂菇_生成分身/分裂菇_生成分身',
    // 2026-11-23 第 42 批：仙桃行者 68009 的「重击」落地柱（大地之力 100904 首目标 + 武将技 36241）。
    // 散帧序列，见 tools/build_xiantao_quake_fx.py；锚点/层在 ZCEffectCatalog 里按路径覆盖。
    quakeStrike: 'units/projectiles/仙桃行者_重击技能/仙桃行者_重击技能',
    // 2026-11-23 第 42 批续：仙桃行者 68009 的**普通攻击**造型。
    // 🔴 用户纠正口径后的值：「搞错了，应该使用的是 旧值 长枪兵普攻_刀光」。
    // 它只作为路径常量流通（`pvpSkill 30718` 的 `effectPrefabPath`），目录里**没有 spec** ——
    // 锚点/层/尺寸/寿命全是兜底默认值，与长枪兵行 30171 逐字一致。
    spearSlash: 'units/projectiles/长枪兵普攻_刀光/长枪兵普攻_刀光',
    // 2026-11-23 第 43 批：文明之火（103503 改造）直接复用灼热地带那张图。
    // 同一个路径被火焰树妖 68003 自己的灼热地带（30811）用着 ⇒ 蓝色只能按事件染，
    // 目录里**不登记** tint（否则 68003 也会变蓝）。
    hotZone: 'units/projectiles/火焰树妖_灼热地带技能/火焰树妖_灼热地带技能',
    iceCone: 'units/projectiles/冰法师_冰锥/冰法师_冰锥',
    // 2026-11-25 第 45 批：机甲菇 68015 的「三尖两刃 / 武器绞杀」换成专属扇形挥击
    // （25 张散图剔 6 张全透明帧 ⇒ 19 帧，见 tools/build_jiajigu_fan_fx.py）。
    // 目录登记 `facingDegrees: 0`（美术尖端在 +X），锚点由事件的 `from = 施法者` 决定。
    jiajiguFan: 'units/projectiles/机甲菇_武器绞杀/机甲菇_武器绞杀',
    // 2026-11-25 第 45 批：技能范围白环（戈壁狂箭 / 冰山陨落 / 篮球火共用一张）。
    // 程序化生成，见 tools/build_range_ring_fx.py；半轴比 0.8361 = 透视系数，scale 1 = 半径 256 屏上 px。
    skillRangeRing: 'units/projectiles/技能范围_白环/技能范围_白环',
    // 2026-11-25 第 46 批：运动霸 68033「天外飞石」30853 换成砸落爆炸
    // （33 帧，见 tools/build_yundongba_meteor_fx.py）。只从 `pvpSkill.effectPrefabPath`
    // 配进数据，模型侧没有代码引用 —— 登记在这里是为了让「路径增删」留痕，
    // 并且防止有人把它挂到 behaviorKey 上（那会把资源收进别的卡的首包）。
    yundongbaMeteor: 'units/projectiles/运动霸_砸落技能/运动霸_砸落技能',
    // 2026-11-25 第 47 批：通用治疗特效（Spine `eff_cost_01`，动画 `eff_buff_heal`）。
    // 🔴 它**必须**登记在 `heal_aura` 行为组里并进预热：治疗来自吸血 / 吃口菠萝 / 群体治疗 /
    // 贯穿滋养四条不同的路，没有任何一条技能车道能认领它；不预热就是「治疗了但没特效」。
    healAura: 'units/projectiles/通用治疗特效/通用治疗特效',
    // 2026-11-25 第 51 批：急冻瓜 68024 的【急冻光线】弹体 + 【冰山陨落】落地一击共用一颗子弹
    // （见 tools/build_ice_mage_bullet_fx.py，7 帧循环 @24）。命中是同一套素材的 13 帧爆炸。
    // 🔴 两条都**不进**开战预热（`IZCEffectMissileSpec.warmup: false`）：8MB 只服务一张卡，
    // 按阵容由 `ZCVisualResourcePlan` 收。
    iceMageBullet: 'units/projectiles/冰法师通用子弹/冰法师通用子弹',
    iceMageBulletImpact: 'units/projectiles/冰法师通用子弹命中/冰法师通用子弹命中',
    // 2026-11-27 第 62 批：急冻瓜【冰山陨落】的**区域本体**换成自己的 27 帧序列帧
    // （停在 `197_12` 等冰域走完再播尾段，见 `ZCIceSlamFx`）。它替代了原来那条
    // `holdVisual` 光环 + `landingPath` 落地一击的组合，因此按阵容由
    // `ZCVisualResourcePlan` 收，同样**不进**开战预热。
    iceSlam: 'units/projectiles/急冻瓜_冰山陨落/急冻瓜_冰山陨落',
    // 2026-11-26 第 57 批：卡牌常用子弹统一格式（七张卡各一颗）。
    // prefab 由 `tools/build_card_bullet_fx.py` 从同目录碎图批量生成，结构「根 + body」；
    // 拖尾在 `ZC_EFFECT_TRAIL_SPECS`（白色，诅咒菇紫），不进 prefab。
    // 七条都**不进**开战预热：pvpSkill 表里写了的那几行由 `attackProfile.effectPrefabPath`
    // 按阵容收，破阵术与陷阱飞行段两条由 `ZCLanceFx` / `ZCTrapFx` 的按单位函数补收。
    cardBulletPea: 'units/projectiles/卡牌常用子弹物件/豌豆游侠_子弹',
    cardBulletDujuan: 'units/projectiles/卡牌常用子弹物件/毒箭菇_子弹',
    cardBulletJack: 'units/projectiles/卡牌常用子弹物件/杰克藕_子弹',
    cardBulletMouth: 'units/projectiles/卡牌常用子弹物件/大嘴花_子弹',
    cardBulletPeach: 'units/projectiles/卡牌常用子弹物件/仙桃行者_子弹',
    cardBulletYulin: 'units/projectiles/卡牌常用子弹物件/玉林好汉_子弹',
    cardBulletCurse: 'units/projectiles/卡牌常用子弹物件/诅咒菇_子弹',
    // 2026-11-30 第 64 批：同目录新增三张图，prefab 由同一份生成器产出（结构同构）。
    cardBulletDurian: 'units/projectiles/卡牌常用子弹物件/榴莲',
    cardBulletRugby: 'units/projectiles/卡牌常用子弹物件/橄榄球',
    cardBulletBasket: 'units/projectiles/卡牌常用子弹物件/篮球',
    // 破阵术（投枪）的缺省弹体：第 57 批从 `ZCAttackResolutionSystem` 的字面量迁进目录，
    // 因为弹体表搬去了 `ZCLanceFx.ts`，而守卫不允许 `*Fx.ts` 里出现路径字面量。
    // 值与 `splashMissile` **同一条路径**，但语义是两个键（一个是溅射弹、一个是投枪缺省）。
    lanceArrow: 'units/projectiles/子弹_新怪物/通用箭矢',
    // 2026-11-27 第 59 批：蘑菇族普攻子弹（风炮菇 68013 / 水手菇 68011）。
    // 四份 prefab 由 `tools/build_mushroom_bullet_fx.py` 生成，结构「根 + offset」，
    // 尺寸烘在 `offset._lscale`；拖尾只在 `ZC_EFFECT_TRAIL_SPECS`（风炮菇白、水手菇青），不进 prefab。
    // 都**不进**开战预热：pvpSkill 的 30401 / 30262 两行由 `attackProfile.effectPrefabPath`
    // 与 `impactEffectPrefabPath` 按阵容收（`ZCVisualResourcePlan`）。
    windCannonBullet: 'units/projectiles/风炮菇_子弹/风炮菇_子弹',
    windCannonBulletImpact: 'units/projectiles/风炮菇_子弹命中/风炮菇_子弹命中',
    sailorBullet: 'units/projectiles/水手菇_子弹/水手菇_子弹',
    sailorBulletImpact: 'units/projectiles/水手菇_子弹命中/水手菇_子弹命中',
} as const;

/** 行为键 → 目录给出的路径；与改造前每个 `ZC*Fx` 模块的输出逐项一致。*/
const EXPECTED_BEHAVIOR_PATHS: Readonly<Record<string, readonly string[]>> = {
    [ZC_EFFECT_BEHAVIOR_KEYS.blinkStrike]: [PATH_LITERALS.blink],
    [ZC_EFFECT_BEHAVIOR_KEYS.boltStrike]: [PATH_LITERALS.bolt],
    [ZC_EFFECT_BEHAVIOR_KEYS.chainDamage]: [PATH_LITERALS.chainArc],
    [ZC_EFFECT_BEHAVIOR_KEYS.selfAura]: [PATH_LITERALS.sustainedAura],
    //  2026-11-19 蘑菇爆炸 101704：炸开的 prefab 按单位换成了通用爆点
    //  （`ZCTrapFx.ZC_TRAP_EXPIRE_PREFAB_BY_UNIT`）⇒ 清单多收一条 `burstImpact`。
    [ZC_EFFECT_BEHAVIOR_KEYS.trapPlace]: [
        PATH_LITERALS.trapSpawn, PATH_LITERALS.trapIdle, PATH_LITERALS.trapExpire,
        PATH_LITERALS.burstImpact,
    ],
    [ZC_EFFECT_BEHAVIOR_KEYS.splashShot]: [PATH_LITERALS.splashMissile, PATH_LITERALS.burstImpact],
    [ZC_EFFECT_BEHAVIOR_KEYS.sporeBurst]: [PATH_LITERALS.splashMissile, PATH_LITERALS.burstImpact],
    [ZC_EFFECT_BEHAVIOR_KEYS.burstAura]: [PATH_LITERALS.burstImpact],
    [ZC_EFFECT_BEHAVIOR_KEYS.burstKnockback]: [PATH_LITERALS.burstImpact],
    //  2026-11-25 第 45 批：扇形甩击从「铺 3 发普攻爆炸」换成专属挥击特效。
    [ZC_EFFECT_BEHAVIOR_KEYS.fanSlow]: [PATH_LITERALS.jiajiguFan],
    [ZC_EFFECT_BEHAVIOR_KEYS.singleStrike]: [PATH_LITERALS.singleStrike],
    //  2026-11-25 第 49 批：两条冲锋车道的残影 → 剑气。`dashGuard` 位置不变。
    [ZC_EFFECT_BEHAVIOR_KEYS.chargeShield]: [PATH_LITERALS.warriorQi, PATH_LITERALS.dashGuard],
    [ZC_EFFECT_BEHAVIOR_KEYS.legacyDash]: [PATH_LITERALS.warriorQi, PATH_LITERALS.dashGuard],
    [ZC_EFFECT_BEHAVIOR_KEYS.windBolt]: [
        PATH_LITERALS.clownDart, PATH_LITERALS.windHurricane,
        PATH_LITERALS.missileBody, PATH_LITERALS.missileImpact,
    ],
    [ZC_EFFECT_BEHAVIOR_KEYS.missileBarrage]: [
        PATH_LITERALS.clownDart, PATH_LITERALS.windHurricane,
        PATH_LITERALS.missileBody, PATH_LITERALS.missileImpact,
    ],
    [ZC_EFFECT_BEHAVIOR_KEYS.stormZone]: [PATH_LITERALS.windHurricane],
    //  2026-11-23 第 43 批换图：射线集束要「和镭射飞龙普攻颜色一致」（用户口径），
    //  原来那张【雷电冲击】是青蓝、镭射飞龙是正红，乘算做不到 ⇒ 直接用同一张红图。
    [ZC_EFFECT_BEHAVIOR_KEYS.rayBeam]: [PATH_LITERALS.laserAttack],
    //  文明之火（103503 改造）：目标点周围撒 3 块火焰区域，图同灼热地带。
    [ZC_EFFECT_BEHAVIOR_KEYS.fireZone]: [PATH_LITERALS.hotZone],
    //  2026-11-20 第 33 批：召唤（`summon_unit`）的分身生成爆点。
    //  第 34 批追加「舞王脚底持续光环」（借用 self_aura 那份 prefab，但那条车道只覆盖
    //  self_aura 自己的单位，召唤这一组必须自己再收一次）。
    //  不进预热（`warmup` 未标）⇒ 本局没有分裂菇 / 艺术家就不下这些资源。
    [ZC_EFFECT_BEHAVIOR_KEYS.summonUnit]: [PATH_LITERALS.fissionSpawn, PATH_LITERALS.sustainedAura],
    //  2026-11-21 第 37 批：`skill_params`（只带数据的参数袋车道）本身没有造型，但巨力坚果 68002
    //  的「巨力护盾」（2026-11-25 前叫「亡者护盾」）挂在这条车道上 ⇒ 按单位覆盖补收 `刀盾兵_护盾`。公共清单仍是空，
    //  其余卡在这条车道一个资源都不多收。
    [ZC_EFFECT_BEHAVIOR_KEYS.skillParams]: [],
    //  2026-11-21 第 38 批：`self_cast`（冷却型自身施法）同样没造型槽。波利奥 68006 的
    //  「吃口菠萝」100603 是群体治疗，视觉上要给半径内每个己方单位挂一圈刀盾兵_护盾 ⇒
    //  按单位覆盖补收。嗜血 100703 / 迅击 100903 同车道但零资源。
    [ZC_EFFECT_BEHAVIOR_KEYS.selfCast]: [],
    //  2026-11-25 第 47 批：治疗光环。公共清单一条（不按单位覆盖 —— 它是全局表现，
    //  任何单位都可能被治疗），且 `warmup: true`。
    [ZC_EFFECT_BEHAVIOR_KEYS.healAura]: [PATH_LITERALS.healAura],
};

test('路径语义键的字面量保持改造前快照', () => {
    assert.deepEqual(ZC_EFFECT_PATHS, PATH_LITERALS);
});

test('预热路径保持集合与顺序（含击杀 / 神器横栏；第 47 批起 32 条）', () => {
    assert.deepEqual(buildZCBattleWarmupPaths([], [], []), EXPECTED_WARMUP);
});

test('目录 warmup 子集只含行为技能与治疗光环新增的 10 条，不把按需资源塞进首包', () => {
    assert.deepEqual(zcWarmupEffectPaths(), [
        ZC_EFFECT_PATHS.missileBody,
        ZC_EFFECT_PATHS.missileImpact,
        ZC_EFFECT_PATHS.splashMissile,
        ZC_EFFECT_PATHS.burstImpact,
        ZC_EFFECT_PATHS.singleStrike,
        ZC_EFFECT_PATHS.warriorQi,
        ZC_EFFECT_PATHS.dashGuard,
        ZC_EFFECT_PATHS.clownDart,
        ZC_EFFECT_PATHS.windHurricane,
        //  2026-11-25 第 47 批：治疗光环。**故意**放进预热 —— 它是唯一一条收不拢到
        //  技能车道的表现（治疗出口统一在 `healUnit`），不进预热就必然漏载。
        ZC_EFFECT_PATHS.healAura,
    ]);
});

test('每个 behaviorKey 的路径组与改造前逐项一致', () => {
    assert.equal(ZC_EFFECT_BEHAVIOR_SPECS.length, Object.keys(EXPECTED_BEHAVIOR_PATHS).length);
    for (const spec of ZC_EFFECT_BEHAVIOR_SPECS) {
        const expected = EXPECTED_BEHAVIOR_PATHS[spec.behaviorKey];
        assert.ok(expected, `目录出现未登记期望的行为键 ${spec.behaviorKey}`);
        assert.deepEqual(zcEffectPathsForBehavior(spec.behaviorKey), expected, spec.behaviorKey);
        assert.deepEqual(spec.prefabPaths, expected, `${spec.behaviorKey} 的目录值与期望不一致`);
    }
});

test('self_aura 按单位覆盖，未登记单位回落默认光柱', () => {
    assert.deepEqual(zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, '68025'), [
        ZC_EFFECT_PATHS.selfAuraFlame,
    ]);
    assert.deepEqual(zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, '68016'), [
        ZC_EFFECT_PATHS.lightningImpact,
    ]);
    assert.deepEqual(zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, '68026'), [
        ZC_EFFECT_PATHS.selfAuraFire,
    ]);
    assert.deepEqual(zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.selfAura, '68099'), [
        ZC_EFFECT_PATHS.sustainedAura,
    ]);
});

test('追踪导弹只在按单位表里登记 68010 的弹体 / 命中', () => {
    assert.deepEqual(zcEffectMissilePathsForUnit('68010'), [
        ZC_EFFECT_PATHS.missileBody, ZC_EFFECT_PATHS.missileImpact,
    ]);
    assert.deepEqual(zcEffectMissilePathsForUnit('68013'), []);
});

test('68013 同时带 wind_bolt 与 missile_barrage 时只收四条唯一路径', () => {
    const wind = zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.windBolt);
    const barrage = zcEffectPathsForBehavior(ZC_EFFECT_BEHAVIOR_KEYS.missileBarrage);
    assert.deepEqual([...new Set([...wind, ...barrage])], [
        ZC_EFFECT_PATHS.clownDart, ZC_EFFECT_PATHS.windHurricane,
        ZC_EFFECT_PATHS.missileBody, ZC_EFFECT_PATHS.missileImpact,
    ]);
});

test('弹道拖尾与光束数值仍与改造前逐项一致', () => {
    assert.deepEqual(ZC_EFFECT_TRAIL_SPECS[ZC_EFFECT_PATHS.missileBody], {
        //  2026-11-27 第 60 批：只把末端从 2 收到 1.3（屏上 3.2 → 2.08），
        //  与第 57/59 批那九条「白色三角形」的尖端同一口径；其余逐字不变。
        startX: -26, length: 100, rootHalfWidth: 20, tipHalfWidth: 1.3,
        slices: 12, color: [255, 255, 255], alpha: 0.62,
    });
    //  2026-11-19 第二轮：用户「三角形拖尾要保留」⇒ 恢复登记；宿主 0.35，本地值 = 屏上 ÷ 0.35。
    assert.deepEqual(ZC_EFFECT_TRAIL_SPECS[ZC_EFFECT_PATHS.lightningBullet], {
        startX: -57.142857, length: 157.142857,
        rootHalfWidth: 22.857143, tipHalfWidth: 2.857143,
        slices: 12, color: [255, 255, 255], alpha: 0.6,
    });
    assert.deepEqual(ZC_EFFECT_BEAM_SPECS[ZC_EFFECT_PATHS.laserAttack], {
        muzzleForward: 8, muzzleLift: 44,
        contentStart: 72 / 700, contentEnd: 628 / 700,
        widthScale: 0.8, coreWidth: 10, tailLift: 30,
        widthMultiplierBySkill: { 30845: 1.3 },
        overShootBySkill: { 30845: 1620 },
    });
});

test('Fx 域模块不再自带路径字面量，路径统一由目录提供', () => {
    const files = readdirSync(FX_DIRECTORY).filter(file => file.startsWith('ZC') && file.endsWith('Fx.ts'));
    assert.ok(files.length >= 7, `Fx 模块数量异常：${files.length}`);
    for (const file of files) {
        const source = readFileSync(join(FX_DIRECTORY, file), 'utf8');
        assert.equal(source.includes('units/projectiles/'), false, `${file} 仍写死特效路径`);
        assert.equal(source.includes('units/effects/'), false, `${file} 仍写死受击/出生特效路径`);
    }
});
