/**
 * 第 63 批（2026-11-27）：运动霸「能量光束」的位置与朝向。
 *
 * 需求原文：
 * > 「运动霸的射线技能的位置需要在角色眼睛部分，射线尾端要朝向敌人」
 *
 * 这条技能是**副轨扇形**（`103303` → `castFanSkill`），事件贴在**脚点**、
 * `from == to`、也不给方向 ⇒ `镭射飞龙_普攻` 那张「锚点在左端、朝 +X 伸出」的红光
 * 就固定「从地上横着射出去」：目标在斜上方时方向完全不对。
 *
 * 这一批只补两件**纯表现**（判定一个字节没动）：
 *  1. `visualLiftPx` = 素材登记的「龙眼高度」`muzzleLift`（44）× `prefabSize`；
 *  2. `aimAtX/Y` = 目标坐标，角度由**视图**在屏幕空间算（地面是分轴透视）。
 *
 * 用例钉住的四件事：
 *  ① 素材口径：30852 挂的就是登记在 `ZC_EFFECT_BEAM_SPECS` 里的那张光束图；
 *  ② 模型侧：事件带 lift + aim、**不带** `angleDegrees`（世界角会算歪，见 ④）；
 *  ③ 零外溢：另外三条副轨（30832 / 30850 / 30856）两样都不带；
 *  ④ 视图侧：屏幕空间 atan2 + 素材左端留白前推 + `aimAt` 时不许被 heading 覆盖。
 */
import { skillRuntimeForTest } from './helpers/zcds-skill-runtime';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZC_EFFECT_PATHS, ZC_EFFECT_BEAM_SPECS, zcEffectBeamOf } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZCSkillResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCSkillResolutionSystem';
import { zcBeamAimLimitPx } from '../assets/script/app/zcds/view/ZCBeamEffect';

const ROOT = process.cwd();

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function makeUnit(id: number, x: number, y: number, owner = ZCOwner.Enemy): ZCUnitState {
    return {
        id, owner, unitId: '68001', cardId: '68001', tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 500, maxHp: 500, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: y, completedAttackCount: 0,
    } as ZCUnitState;
}

/**
 * 只够跑 `castFanSkill` 的最小上下文。
 *
 * `secondaryProfile.effectPrefabPath` 是这一批的**开关**：模型侧拿它去查
 * `ZC_EFFECT_BEAM_SPECS`，查到才补 lift + aim。
 */
function fanContext(caster: ZCUnitState, enemies: ZCUnitState[],
    secondary: { skillId: number; name: string; effectPrefabPath: string | null },
    params: Record<string, number> = { secondaryCooldown: 9, secondaryDamageRate: 1, secondaryFanDeg: 50, secondaryRadiusScale: 1.6 }) {
    const hits: number[] = [];
    caster.unitId = '68033';
    caster.cardId = '68033';
    const units = [caster, ...enemies];
    const definition = {
        unitId: '68033', name: '运动霸', maxHp: 1000, attack: 130, moveSpeed: 25,
        attackRange: 45, attackInterval: 0.7, attackDuration: 0.667, attackHitTime: 0.345,
        bodyRadius: 24, spawnSeconds: 0, flying: false, canAttackAir: true, hero: true,
        prefabPath: 'skel/消灭学霸/消灭学霸', prefabSize: 1.1,
        attackProfile: { skillId: 30713, name: '运动霸普攻', mode: 'melee' },
        secondaryProfile: { mode: 'area', areaRadius: 70, ...secondary },
    } as unknown as ZCUnitDefinition;
    const target = { kind: 'unit' as const, id: 99, x: 0, y: 0, bodyRadius: 6, cardId: '68001' };
    const context = {
        rules: {
            combatDistanceScale: 0.3, combatDamageMultiplier: 1, unitAttackPerTier: 0.16,
            counterDamageMultiplier: 1.3,
        },
        counters: [],
        cards: { [ZCOwner.Player]: new Map(), [ZCOwner.Enemy]: new Map() },
        deckBonuses: {
            [ZCOwner.Player]: {
                activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1, moveSpeedMultiplier: 1,
                towerAttackMultiplier: 1, incomeBonus: 0, spawnIntervalMultiplier: 1,
            },
            [ZCOwner.Enemy]: {
                activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1, moveSpeedMultiplier: 1,
                towerAttackMultiplier: 1, incomeBonus: 0, spawnIntervalMultiplier: 1,
            },
        },
        statPatches: { [ZCOwner.Player]: new Map(), [ZCOwner.Enemy]: new Map() },
        skillRuntime: {
            [ZCOwner.Player]: new Map([['68033:30713', { parameters: params }]]),
            [ZCOwner.Enemy]: new Map(),
        },
        unitById: new Map(units.map((unit) => [unit.id, unit])),
        statusSystem: { statModsOf: () => ({}), controlOf: () => null },
        geometry: { hexIdAt: () => 0 },
        random: () => 1,
        effectiveDefinition: () => definition,
        unitPosition: (unit: ZCUnitState) => ({ x: unit.freeX, y: unit.freeY }),
        currentTarget: () => target,
        evaluateLegacySkill: () => ({ buffs: [], hitCount: 0, hasDamageFormula: false }),
        applyLegacySelfBuffs: () => [],
        damageUnit: (victim: ZCUnitState, damage: number) => {
            hits.push(victim.id);
            return {
                id: hits.length, kind: 'damage', owner: victim.owner, value: damage,
                x: 0, y: 0, startedAt: 0, durationSeconds: 1,
            };
        },
        tryExecuteUnit: () => undefined,
        applyHitStatus: () => undefined,
        applyLegacyBuffs: () => undefined,
        damageWall: () => undefined,
        damageBuilding: () => undefined,
        unitsInRadius: () => enemies,
        healUnit: () => undefined,
        applyKnockback: () => undefined,
    };
    return { context, hits, target, definition };
}

function fanState(units: ZCUnitState[]): ZCSnapshot {
    return {
        version: 4, elapsedSeconds: 0, nextCombatEventId: 1,
        units, projectiles: [], groundZones: [], combatEvents: [], hexes: {},
    } as unknown as ZCSnapshot;
}

/* ───────────────────────── 一、素材口径：哪张图才算「射线」 ───────────────────────── */

test('① 30852 能量光束挂的是登记过光束口径的那张图（内容留白 72/700）', () => {
    const skills = readRows('pvpSkill');
    const beam = skills.find((row) => Number(row.skillId) === 30852);
    assert.ok(beam, '30852 必须在 pvpSkill 里');
    assert.equal(beam!.name, '能量光束');
    assert.equal(beam!.effectPrefabPath, ZC_EFFECT_PATHS.laserAttack, '就是镭射飞龙那张红光');

    const spec = zcEffectBeamOf(ZC_EFFECT_PATHS.laserAttack);
    assert.ok(spec, '这张图必须登记在 ZC_EFFECT_BEAM_SPECS 里 —— 它就是「这是射线」的开关');
    assert.equal(spec!.muzzleLift, 44, '脚点 → 龙眼 44 视图 px（这批的「眼睛高度」真源）');
    assert.ok(Math.abs(spec!.contentStart - 72 / 700) < 1e-9, '素材左端留白：72/700');
    assert.deepEqual(Object.keys(ZC_EFFECT_BEAM_SPECS), [ZC_EFFECT_PATHS.laserAttack],
        '目前只有这一张按「射线」处理；别的副轨不能跟着变');
});

/* ───────────────────── 二、模型：抬到眼睛 + 指向目标（不带世界角） ───────────────────── */

test('② 能量光束事件：lift = 44 × prefabSize、aimAt = 目标、angleDegrees 不写', () => {
    const caster = makeUnit(1, 0, 0, ZCOwner.Player);
    const enemy = makeUnit(2, 30, 18);
    const { context, target, definition } = fanContext(caster, [enemy], {
        skillId: 30852, name: '能量光束', effectPrefabPath: ZC_EFFECT_PATHS.laserAttack,
    });
    const state = fanState([caster, enemy]);
    assert.equal(ZCSkillResolutionSystem.castFanSkill(state, caster, context as never, skillRuntimeForTest(caster, context as never)), true);
    assert.equal(state.combatEvents.length, 1);
    const event = state.combatEvents[0] as Record<string, unknown>;

    //  ① 位置：脚点 → 眼睛
    assert.ok(Math.abs((event.visualLiftPx as number) - 44 * definition.prefabSize) < 1e-9,
        '抬升 = 龙眼高度 × 该卡的 prefabSize（运动霸 1.1 ⇒ 48.4）');
    assert.ok(Math.abs((event.visualLiftPx as number) - 48.4) < 1e-9);
    //  ② 朝向：给瞄准点，不给世界角
    assert.equal(event.angleDegrees, undefined,
        '🔴 不许在模型侧写世界角：地面 x/y 换算比不同，700px 长的光束末端会偏 40~50px');
    assert.equal(event.aimAtX, target.x, '瞄准点 = 目标坐标');
    assert.equal(event.aimAtY, target.y);
    //  ③ 姿态本身没动：仍然贴施法者、仍然是一个 area 事件（判定在命中集合里，不在这条事件上）
    assert.deepEqual([event.fromX, event.fromY, event.toX, event.toY], [0, 0, 0, 0],
        '事件仍然贴施法者脚下 —— 换成目标坐标就会被 `slide` 搬到敌人身上去');
});

test('② 判定一个字节没动：扇形半径 / 半角 / 命中集合与改前同源', () => {
    const build = (prefabPath: string | null) => {
        const caster = makeUnit(1, 0, 0, ZCOwner.Player);
        const front = makeUnit(2, 20, 0);         // 正前方
        const diagonal = makeUnit(3, 14, 10);     // 斜坡，落在 50° 半角内
        const sideways = makeUnit(4, 0, 20);      // 90°，扇形外
        const { context, hits } = fanContext(caster, [front, diagonal, sideways], {
            skillId: 30852, name: '能量光束', effectPrefabPath: prefabPath,
        });
        const state = fanState([caster, front, diagonal, sideways]);
        assert.equal(ZCSkillResolutionSystem.castFanSkill(state, caster, context as never, skillRuntimeForTest(caster, context as never)), true);
        return { hits: [...hits].sort((a, b) => a - b), radius: (state.combatEvents[0] as Record<string, unknown>).radius };
    };
    const withBeam = build(ZC_EFFECT_PATHS.laserAttack);
    const withoutBeam = build(null);
    assert.deepEqual(withBeam.hits, withoutBeam.hits, '命中集合不许因为换了个朝向就变');
    assert.equal(withBeam.radius, withoutBeam.radius, '扇形半径与素材无关');
    assert.ok(withBeam.hits.length >= 1, '正前方那个必须吃上');
});

/* ───────────────────────── 三、零外溢：另外三条副轨两样都不带 ───────────────────────── */

test('③ 30832 / 30850 / 30856 三条副轨不带 lift / aimAt（逐帧不变）', () => {
    const others = [
        { skillId: 30832, name: '椰蛋战士·横扫', prefab: 'units/projectiles/椰蛋战士_横扫/椰蛋战士_横扫' },
        { skillId: 30850, name: '声波扫射', prefab: 'units/projectiles/吉他手_普攻/吉他手_普攻' },
        { skillId: 30856, name: '射线集束', prefab: 'units/projectiles/科学家_普攻/科学家_普攻' },
    ];
    for (const other of others) {
        const caster = makeUnit(1, 0, 0, ZCOwner.Player);
        const enemy = makeUnit(2, 20, 0);
        const { context } = fanContext(caster, [enemy], {
            skillId: other.skillId, name: other.name, effectPrefabPath: other.prefab,
        });
        const state = fanState([caster, enemy]);
        assert.equal(ZCSkillResolutionSystem.castFanSkill(state, caster, context as never, skillRuntimeForTest(caster, context as never)), true);
        const event = state.combatEvents[0] as Record<string, unknown>;
        assert.equal(event.visualLiftPx, undefined, `${other.skillId} 不许被抬起来`);
        assert.equal(event.aimAtX, undefined, `${other.skillId} 不许被瞄准点接管`);
        assert.equal(event.aimAtY, undefined);
    }
});

/* ───────────────────── 四、视图：屏幕空间角度 + 素材留白前推 ───────────────────── */

test('④ 屏幕空间角度：世界 45° 在屏上是 39.9°，差 5° —— 这就是不许用世界角的原因', () => {
    //  地面透视：横向 92.25 / 36 = 2.5625、纵向 90 / 42 = 2.142857（`HexGridLayout`）
    const scaleX = 92.25 / 36;
    const scaleY = 90 / 42;
    const world = Math.atan2(1, 1) * 180 / Math.PI;
    const screen = Math.atan2(1 * scaleY, 1 * scaleX) * 180 / Math.PI;
    assert.equal(world, 45);
    assert.ok(Math.abs(screen - 39.9) < 0.15, `屏幕角应约 39.9°，实得 ${screen}`);
    assert.ok(world - screen > 4, '差 5° 在 700px 长的光束上就是末端偏 60px —— 肉眼看得出来');
});

test('④ 视图接线：aimAt 走 mapToViewX/Y 的 atan2，长度取「到敌人」与「有效距离」的较小者', () => {
    const source = readFileSync(`${ROOT}/assets/script/app/zcds/view/ZCCombatEffectView.ts`, 'utf8');
    //  只截 area/melee 那一段（projectile 分支里有自己的角度算式，别混进来）
    const body = source.slice(source.indexOf('const slide = zcCombatEffectSlidePoint'), source.indexOf('if (event.type === .melee.)'));
    assert.match(body, /event\.aimAtX !== undefined && event\.aimAtY !== undefined/, '要先认瞄准点');
    assert.match(body, /Math\.atan2\(mapToViewY\(event\.aimAtY as number - event\.fromY\),\s*mapToViewX\(event\.aimAtX as number - event\.fromX\)\)/,
        '角度必须在屏幕空间算（两个 map 都在）');
    //  长度：到目标的屏上距离，截到「有效伤害距离在该方向上的屏上长度」
    assert.match(body, /zcBeamAimLimitPx\(event\.radius, aimDegrees, mapToViewX\(1\), mapToViewY\(1\)\)/,
        '上限要按半径在该方向上的屏上长度算（分轴透视，不能拿世界半径当像素）');
    assert.match(body, /Math\.min\(aimLength, limit\)/, '不穿透：超过有效距离就截断');
    assert.match(body, /this\.applyBeamStretch\(/, '长度归一化复用光束那条路（offsetX 顺带把左侧留白推出去）');
    //  🔴 不许再手写「回退留白」：`zcBeamStretchOf` 的负 `offsetX` 已经干了这件事，叠一份就是两倍。
    assert.ok(!/beamBack/.test(body), '留白补偿只能有一处（applyBeamStretch 的 offsetX）');
    //  heading 那条不许回头覆盖已经定好的瞄准角
    const tail = source.slice(source.indexOf('// ── 朝向 ──'));
    assert.match(tail, /event\.angleDegrees !== undefined \|\| hasAim \? null : zcCombatEffectHeadingDegrees/,
        '带瞄准点时 heading 必须返回 null（否则会把角度冲掉）');
});

test('④ 长度上限：L3 正右 ≈ 87.6px（用户口径「最长 90px」），斜着会更短', () => {
    //  地面透视：横向 92.25 / 36 = 2.5625、纵向 90 / 42 = 2.142857
    const scaleX = 92.25 / 36;
    const scaleY = 90 / 42;
    //  运动霸：attackRange 45 + 目标半径 24×0.5 = 57 表值 px，×0.3 = 17.1 世界 px
    const reachWorld = (45 + 24 * 0.5) * 0.3;
    const radiusL3 = reachWorld * 2.0;                    // 34.2 世界 px
    const right = zcBeamAimLimitPx(radiusL3, 0, scaleX, scaleY);
    const up = zcBeamAimLimitPx(radiusL3, 90, scaleX, scaleY);
    const diagonal = zcBeamAimLimitPx(radiusL3, 45, scaleX, scaleY);
    assert.ok(Math.abs(right - 87.6375) < 1e-6, `正右应 87.6px，实得 ${right}`);
    assert.ok(right < 90 && right > 85, '「最长 90px」说的是 L3 正右这一档');
    assert.ok(Math.abs(up - 73.2857) < 1e-3, `正上应 73.3px，实得 ${up}`);
    assert.ok(diagonal < right && diagonal > up, '斜向落在两者之间（分轴透视）');
    //  三档递增：70.1 / 78.9 / 87.6 —— 与「有效伤害距离比较长」对得上
    const tiers = [1.6, 1.8, 2.0].map((k) => zcBeamAimLimitPx(reachWorld * k, 0, scaleX, scaleY));
    assert.ok(tiers[0] < tiers[1] && tiers[1] < tiers[2], '档位越高射得越远');
    assert.ok(Math.abs(tiers[0] - 70.11) < 0.01, `L1 应 70.1px，实得 ${tiers[0]}`);
    //  非法入参退回 0 ⇒ 调用方按「到目标的距离」画，不崩、也不会画成 0 长度
    assert.equal(zcBeamAimLimitPx(0, 0, scaleX, scaleY), 0);
    assert.equal(zcBeamAimLimitPx(Number.NaN, 0, scaleX, scaleY), 0);
    assert.equal(zcBeamAimLimitPx(radiusL3, Number.NaN, scaleX, scaleY), right, '角度脏值按 0° 处理');
});

test('④ 103303 三档参数仍在册（本批只动表现，不动数值）', () => {
    const rows = readRows('pvpSkillPlan').filter((row) => Number(row.skillChainId) === 103303);
    assert.equal(rows.length, 3);
    const tiers = rows.sort((a, b) => Number(a.skillLevel) - Number(b.skillLevel))
        .map((row) => JSON.parse(String(row.skillParamJson)) as Record<string, number>);
    assert.deepEqual(tiers.map((tier) => tier.secondaryCooldown), [9, 9, 9], '冷却未动');
    assert.deepEqual(tiers.map((tier) => tier.secondaryFanDeg), [50, 55, 60], '扇角未动');
    assert.deepEqual(tiers.map((tier) => tier.secondaryRadiusScale), [1.6, 1.8, 2.0], '半径倍率未动');
    assert.deepEqual(tiers.map((tier) => tier.secondaryDamageRate), [1, 1.3, 1.6], '伤害未动');
});
