import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    ZC_EFFECT_PATHS,
    ZC_TOWER_ATTACK_FX,
    zcEffectAnchorOf,
    zcEffectLayerOfPath,
    zcEffectNodeScaleOf,
    zcEffectTrailOf,
    zcTowerAttackFxOf,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZC_EFFECT_SCALE, ZC_TOWER_FIRE_PULSE_STRETCH } from '../assets/script/app/zcds/model/ZCEffectTuning';
import { zcTowerRangeHex } from '../assets/script/app/zcds/model/ZCPvpConfigCompiler';
import { readRefRows } from './helpers/ref-kvc';

/**
 * 守卫塔四座的表现（2026-12-02 第 83 批）。
 *
 * 需求原文（用户四条）：
 * 1. 69001「顶部发射子弹，子弹模型是通用的弓兵箭矢，带白色三角形拖尾，飞行轨迹呈抛物线」；
 * 2. 69002「敌人进入攻击距离时，**直接在敌人的坐标位置**播放雷武将的闪电特效（序列帧）」；
 * 3. 69003「子弹模型是镭射飞龙的导弹（飞行过程持续循环帧），带白色三角形拖尾，抛物线；
 *    落地播放导弹技能命中（判定范围 60px，特效有颜色的部分需要和判定范围一样大），
 *    特效范围内敌人受到该塔的一半伤害」；
 * 4. 69004「子弹模型是镭射飞龙的普通攻击，特效长度匹配塔的攻击距离，命中敌人后敌人身上
 *    播放法师受击特效」；
 * 四条共性：「攻击时塔的顶部播放缩放动画，做不了就按建筑整体抖动做整个塔的抖动」。
 *
 * 本用例只钉**代码侧**的判据（路径 / 锚点 / 层 / 拖尾 / 观感参数 / 射程换算）。
 * 表侧的 `mode` / `areaRadius` / `effectPrefabPath` 在 `PVP-技能.xlsx`，不在单测覆盖面内 ——
 * 那边靠 `json/client` 与 `remoteRef` 两份产物比对，见文末最后一条。
 */

/** 守卫塔 30691~30694 —— 由 `30690 + (towerId - 69000)` 推出来，与 `towerDefence.unitSkillId` 同源。*/
const TOWER_SKILLS = [30691, 30692, 30693, 30694] as const;

test('射程：atkRange 接进索敌后，230 → 2 格、130 → 1 格', () => {
    //  combatDistanceScale 取表值 0.3（pvpGlobal），行距 42。
    //  230 × 0.3 = 69 世界 px ÷ 42 = 1.64 ⇒ 2 格（与旧的全局 towerRangeHex 一致）
    //  130 × 0.3 = 39 世界 px ÷ 42 = 0.93 ⇒ 1 格
    assert.equal(zcTowerRangeHex(230, 0.3), 2);
    assert.equal(zcTowerRangeHex(130, 0.3), 1);
    //  下限 1 格：130 逻辑不足一整格，若允许四舍五入到 0 就等于「塔永远打不到相邻格」，
    //  配错一个数字会变成「塔不出手、还不报错」。
    assert.equal(zcTowerRangeHex(1, 0.3), 1);
    assert.equal(zcTowerRangeHex(0, 0.3), 1);
    //  上限不设：射程想拉多远由表决定。
    assert.equal(zcTowerRangeHex(1400, 0.3), 10);
});

test('观感参数：四座塔各有一条档案，未登记的技能号返回 null', () => {
    for (const skillId of TOWER_SKILLS) {
        assert.ok(zcTowerAttackFxOf(skillId), `技能 ${skillId} 缺观感档案`);
        assert.equal(zcTowerAttackFxOf(skillId), ZC_TOWER_ATTACK_FX[skillId]);
    }
    assert.equal(zcTowerAttackFxOf(30701), null, '普通卡牌的普攻不该走塔的观感表');
    assert.equal(zcTowerAttackFxOf(null), null);
    assert.equal(zcTowerAttackFxOf(undefined), null);
    //  表的键集合就是这四条，写死在这里是为了「新增档案时必须回来确认」。
    assert.deepEqual(Object.keys(ZC_TOWER_ATTACK_FX).map(Number).sort(), [...TOWER_SKILLS]);
});

test('69001 / 69003 是抛物线：arcOffset 为正，箭矢比导弹浅', () => {
    const arrow = zcTowerAttackFxOf(30691)!;
    const missile = zcTowerAttackFxOf(30693)!;
    assert.ok((arrow.arcOffset ?? 0) > 0, '69001 要抛物线');
    assert.ok((missile.arcOffset ?? 0) > 0, '69003 要抛物线');
    //  箭塔射程只有 2 格（≈84 世界 px），摆幅必须小于导弹 —— 否则会绕着塔画圈。
    assert.ok((arrow.arcOffset ?? 0) < (missile.arcOffset ?? 0),
        `箭矢弧高 ${arrow.arcOffset} 应小于导弹 ${missile.arcOffset}`);
    //  69002 没有弹体（落点直接钉在敌人身上），不该登记任何弹道参数。
    const lightning = zcTowerAttackFxOf(30692)!;
    assert.equal(lightning.arcOffset, undefined);
    assert.equal(lightning.splashDamageRate, undefined);
});

test('69002 的落雷播在敌人坐标：锚点 target、层级 top', () => {
    //  需求「**直接在敌人的坐标位置**播放」⇒ 锚点是判据本身。
    //  写成 `caster` 的话闪电会劈在塔身上，且不会报错。
    assert.equal(zcEffectAnchorOf(ZC_EFFECT_PATHS.thunderGeneral), 'target');
    assert.equal(zcEffectLayerOfPath(ZC_EFFECT_PATHS.thunderGeneral), 'top');
});

test('69001 的箭矢：置顶层 + 白色三角形拖尾', () => {
    assert.equal(zcEffectLayerOfPath(ZC_EFFECT_PATHS.towerArrow), 'top');
    const trail = zcEffectTrailOf(ZC_EFFECT_PATHS.towerArrow);
    assert.ok(trail, '69001 要白色三角形拖尾（用户原话）');
    assert.deepEqual([...trail.color], [255, 255, 255], '拖尾必须是 255 纯白');
    //  锥形方向：贴弹体那端宽、远端收尖（与 68010 导弹同一口径）。
    assert.ok(trail.rootHalfWidth > trail.tipHalfWidth);
    assert.ok(trail.length > 0);
});

test('69003 的落点：半伤 + 命中特效「有颜色的部分」和判定范围一样大', () => {
    const fx = zcTowerAttackFxOf(30693)!;
    assert.equal(fx.splashDamageRate, 0.5, '需求「范围内敌人受到该塔的一半伤害」');
    assert.equal(fx.impactEffectPrefabPath, ZC_EFFECT_PATHS.missileImpact,
        '落地要播「导弹技能命中」');

    /**
     * 尺寸换算链（三处同源，改一处必须改另两处）：
     * · 表侧 `pvpSkill 30693.areaRadius = 60`（逻辑 px）
     * · 屏上直径 = 2 × 60 × `screenPxPerLogic`(0.76875) = 92.25 px
     * · prefab 在目录 `nodeScale` 下的屏上可见宽 = `missileImpactScreenWidth` = 123 px
     *   （= 可见 202 × 123/202，见 `ZC_EFFECT_SPECS` 里那条 notes）
     * ⇒ 事件级倍率 = 92.25 / 123 = 0.75
     */
    const judgeRadiusLogic = 60;
    const wanted = 2 * judgeRadiusLogic * ZC_EFFECT_SCALE.screenPxPerLogic;
    assert.ok(Math.abs(wanted - 92.25) < 1e-9, `判定直径应折成 92.25 屏上 px，实际 ${wanted}`);
    const scale = wanted / ZC_EFFECT_SCALE.missileImpactScreenWidth;
    assert.ok(Math.abs(scale - 0.75) < 1e-9, `命中特效倍率应为 0.75，实际 ${scale}`);

    //  `missileImpactScreenWidth` 必须真的等于「可见宽 × 目录 nodeScale」，
    //  否则上面那个倍率就是拍脑袋的常数。
    const visibleWidth = 202;
    const fromCatalog = visibleWidth * zcEffectNodeScaleOf(ZC_EFFECT_PATHS.missileImpact);
    assert.ok(Math.abs(fromCatalog - ZC_EFFECT_SCALE.missileImpactScreenWidth) < 1e-6,
        `目录 nodeScale × 可见宽 = ${fromCatalog}，但 ZC_EFFECT_SCALE 写的是 ${ZC_EFFECT_SCALE.missileImpactScreenWidth}`);
});

test('69004 命中按法师播受击：职业由弹道自带', () => {
    //  塔是建筑、没有 `pvpCard.traits`，`pushHitFx` 拿不到职业就直接 return
    //  ⇒ 需求「命中敌人后敌人身上播放法师受击特效」只能由弹道带一个职业过来。
    assert.equal(zcTowerAttackFxOf(30694)!.attackerTrait, 3);
    //  其余三座不登记：它们不需要强制职业（69001/69003 没有受击要求，
    //  69002 是即时落雷、走 `damageUnit` 那条链而不是弹道）。
    for (const skillId of [30691, 30692, 30693] as const) {
        assert.equal(zcTowerAttackFxOf(skillId)!.attackerTrait, undefined, `${skillId} 不该带职业`);
    }
});

test('开火表现：整塔缩放脉冲 110%，比产金抖动那一档轻', () => {
    //  需求「塔的顶部播放缩放动画，做不了就按建筑整体抖动」—— 塔没有独立节点
    //  （整座塔是 `ZCHexView.buildingSprite` 一张 SpriteFrame），所以走整塔脉冲。
    assert.ok(Math.abs(ZC_TOWER_FIRE_PULSE_STRETCH - 1.1) < 1e-9);
    //  必须严格小于产兵 / 产金的 120%：塔每 1.8 秒抖一次、四座一起抖，同档会吵。
    assert.ok(ZC_TOWER_FIRE_PULSE_STRETCH < 1.2);
    assert.ok(ZC_TOWER_FIRE_PULSE_STRETCH > 1);
});

//#region 源码守卫（改这几行就会红，逼着回来确认「是不是又变回去了」）
const ROOT = join(__dirname, '..');
const read = (relative: string): string => readFileSync(join(ROOT, relative), 'utf8');

test('模型侧：索敌半径听 atkRange、开火推整塔抖动、弹体带上四条观感参数', () => {
    const source = read('assets/script/app/zcds/model/ZCGameModel.ts');
    //  射程：不能再回退到全局 `towerRangeHex`（那会让四座塔又变成同一个射程）。
    assert.match(source, /unitsInRadius\(tower\.id, this\.towerRangeHexOf\(towerDef\)\)/,
        '塔的索敌半径必须走 towerRangeHexOf（atkRange），不是全局 towerRangeHex');
    assert.match(source, /private towerRangeHexOf\([\s\S]{0,400}?zcTowerRangeHex\(towerDef\.atkRange/,
        'towerRangeHexOf 必须真的调 zcTowerRangeHex');
    //  开火表现：整塔脉冲（110% 那一档）。
    assert.match(source, /pushBuildingShake\(tower\.id, ZC_TOWER_FIRE_PULSE_STRETCH\)/,
        '开火要推一条建筑抖动通知（退化成整塔脉冲）');
    //  弹体参数：四个字段缺一个就是一处需求静默丢失。
    for (const [needle, why] of [
        ['arcOffset: fx.arcOffset', '抛物线'],
        ['splashRadius, splashDamageRate: splashRate', '落点半伤'],
        ['impactEffectPrefabPath: fx.impactEffectPrefabPath', '落地命中特效'],
        ['attackerTrait: fx.attackerTrait', '法师受击'],
    ] as const) {
        assert.ok(source.includes(needle), `fireTowerProjectile 缺「${why}」：${needle}`);
    }
});

test('视图侧：抖动峰值逐次传参，不在 advanceBuildingShake 里写死常量', () => {
    const view = read('assets/script/app/zcds/view/ZCHexView.ts');
    assert.match(view, /playBuildingShake\(now: number, stretch\?: number\): void/,
        'playBuildingShake 要能收 stretch');
    assert.match(view, /spawnShakeScaleX\(elapsed, this\.buildingShakeStretch\)/,
        '推进时读实例上的峰值，不能写死 BUILDING_SHAKE_STRETCH');
    const world = read('assets/script/app/zcds/view/ZCGameRenderWorld.ts');
    assert.match(world, /view\.playBuildingShake\(now, stretch\)/, '渲染层要把通知里的 stretch 传下去');
    assert.match(world, /triggerBuildingShake\(event\.hexId, now, event\.stretch\)/,
        '取走通知时要带上 stretch');
});
//#endregion

//#region 三写一致：remoteRef 产物必须真的带上这四条（配表改了但没导 = 屏上还是没表现）
test('表侧：pvpSkill 30691~30694 的 mode / 半径 / 特效路径与需求一一对应', () => {
    const rows = readRefRows('pvpSkill');
    const byId = new Map(rows.map((row) => [Number(row.skillId), row]));

    const expected: Readonly<Record<number, { mode: number; areaRadius: number; prefab: string }>> = {
        // 69001 箭塔：抛物线箭矢（拖尾在目录里）。
        30691: { mode: 2, areaRadius: 0, prefab: ZC_EFFECT_PATHS.towerArrow },
        // 69002 电塔：**必须 melee** —— 需求是「直接在敌人坐标播放」，projectile 会让电球飞。
        30692: { mode: 1, areaRadius: 0, prefab: ZC_EFFECT_PATHS.thunderGeneral },
        // 69003 守卫塔：抛物线导弹 + 60 逻辑半径的落点判定。
        30693: { mode: 2, areaRadius: 60, prefab: ZC_EFFECT_PATHS.missileBody },
        // 69004 机器守卫：镭射飞龙普攻（光束，目录里有 beam spec）。
        30694: { mode: 2, areaRadius: 0, prefab: ZC_EFFECT_PATHS.laserAttack },
    };
    for (const [skillId, want] of Object.entries(expected)) {
        const row = byId.get(Number(skillId));
        assert.ok(row, `pvpSkill 缺技能行 ${skillId}（塔会退化成「只掉血、零表现」）`);
        assert.equal(row.mode, want.mode, `${skillId}.mode`);
        assert.equal(row.areaRadius, want.areaRadius, `${skillId}.areaRadius`);
        assert.equal(row.effectPrefabPath, want.prefab, `${skillId}.effectPrefabPath`);
    }
});

test('表侧：towerDefence 四行都能换算出至少 1 格射程', () => {
    const rows = readRefRows('towerDefence');
    assert.equal(rows.length, 4, '守卫塔定义应为 4 行');
    for (const row of rows) {
        const atkRange = Number(row.atkRange);
        assert.ok(Number.isFinite(atkRange) && atkRange > 0, `${row.id}.atkRange 必须是正数`);
        //  `atkRange` 在 2026-12-02 之前一个消费方都没有，所以这条同时守着「别又被删掉」。
        const hex = zcTowerRangeHex(atkRange, 0.3);
        assert.ok(hex >= 1, `${row.id} 射程换算成 ${hex} 格`);
    }
});
//#endregion
