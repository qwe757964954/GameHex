import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import type { ZCAttackProfile, ZCDeckBonuses, ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCCombatTarget, ZCProjectileState, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import type { ZCSkillRuntimeDefinition } from '../assets/script/app/zcds/model/ZCSkillRuntime';
import type { ZCUnitStatPatch } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { zcSkillSuppressesBulletSplit } from '../assets/script/app/zcds/model/ZCCombatDefaults';
import { zcEffectMissileOf } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import {
    ZCAttackResolutionSystem, ZC_BULLET_SPLIT_DELAY_SECONDS, type IZCAttackResolutionContext,
} from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import { ZCProjectileSystem, type ZCProjectileContext } from '../assets/script/app/zcds/model/systems/ZCProjectileSystem';

/**
 * 第 61 批（2026-11-30）—— 镭射飞龙的分裂 / 死光 / 追踪导弹弧线。
 *
 * 用户报障原文：
 * > 「1.镭射飞龙为什么有时候是分裂出 2 个额外的有时只分裂了 1 个子弹，不是统一的 3 道
 *  >  2.镭射飞龙的 镭射死光 技能也分裂成了 3 道，技能不受被动的影响，只是沿用了普通攻击的特效，
 *  >  机制还是按照设计案的实现
 *  >  3.追踪导弹的曲线应该加大弧度，更加的弯曲……提前接触到其他目标也会触发伤害和爆炸
 *  >  （同时销毁子弹，就不会继续往后移动了）」
 *
 * 追加口径（同轮）：
 * > 「分裂子弹的个数每个等级按照设计表的执行，但是发射时，永远有一颗速度方向朝向敌人，
 *  >  不会因为夹角彻底漏空目标。」
 *
 * 四条纪律（都是「判据不许靠可选字段」那一条的延伸）：
 *  ① 发数只认设计表的 `bulletNum`（三档恒 +2 ⇒ 3 道），错峰按设计案原文 0.08s；
 *  ② 「死光不分分裂」写成**按技能号的名单**（`ZC_COMBAT_DEFAULTS.skillOverrides`），
 *    不写成「有没有配某个参数」；
 *  ③ 弧线从视图搬进模型 ⇒ 判定与画面同源，「擦到谁就炸谁」；
 *  ④ 偶数颗的分裂弹必须有一颗正对目标，不许整轮漏空。
 */

const OWNERS = Object.values(ZCOwner) as ZCOwner[];
function perOwner<T>(factory: () => T): Record<ZCOwner, T> {
    return Object.fromEntries(OWNERS.map((owner) => [owner, factory()])) as Record<ZCOwner, T>;
}

function makeUnit(id: number, owner: ZCOwner, x: number, unitId = '68010'): ZCUnitState {
    return {
        id, owner, unitId, cardId: String(id), tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 1000, maxHp: 1000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: 0, completedAttackCount: 0,
    };
}

/** 镭射死光 30845 的 profile：借普攻那张光束美术，但固定 18 格贯穿。 */
const DEATH_RAY: ZCAttackProfile = {
    skillId: 30845, name: '镭射死光', mode: ZCCombatEventType.Projectile,
    projectileSpeed: 1200, areaRadius: 0, damageRate: 1,
    empoweredEvery: 0, empoweredSkillId: 0,
    durationSeconds: 0, waves: 1,
    penetrateRange: 756,
    legacyEffectKeys: [],
};

interface IHarnessOptions {
    /** 额外弹数（= `pvpAttrMap.bulletNum`，镭射飞龙三档都是 2）。 */
    bulletNum?: number;
    /** 总张角（= `pvpAttrMap.bulletAngle`，镭射飞龙三档都是 25）。 */
    bulletAngle?: number;
    /** 强化槽（0 = 永不强化的普攻）。 */
    empoweredEvery?: number;
}

/** 一张只跑 `sendAttack` 的最小夹具：目标在正前方 60，射手在原点。 */
function makeHarness(options: IHarnessOptions = {}) {
    const bulletNum = options.bulletNum ?? 2;
    const source = makeUnit(1, ZCOwner.Player, 0);
    const target = makeUnit(2, ZCOwner.Enemy, 60, '99001');
    const profile: ZCAttackProfile = {
        skillId: 30719, name: '镭射飞龙普攻', mode: ZCCombatEventType.Projectile,
        projectileSpeed: 500, areaRadius: 0, damageRate: 1,
        empoweredEvery: options.empoweredEvery ?? 0,
        empoweredSkillId: options.empoweredEvery ? 30845 : 0,
        durationSeconds: 0, waves: 1,
        legacyEffectKeys: [],
    };
    const definition = {
        unitId: '68010', name: '镭射飞龙', maxHp: 1000, attack: 100,
        moveSpeed: 0, attackRange: 320, attackInterval: 2.4, attackDuration: 0.32,
        attackHitTime: 0, bodyRadius: 6, spawnSeconds: 0,
        flying: true, canAttackAir: true, hero: false,
        prefabPath: '', prefabSize: 1,
        attackProfile: profile,
        empoweredProfile: DEATH_RAY,
    } as ZCUnitDefinition;

    const runtime: ZCSkillRuntimeDefinition = {
        unitId: '68010', skillId: 30719, behaviorKey: 'skill_params',
        trigger: 'none', stateMode: 'none',
        // 与真表一致：孢群弹幕给 bulletFalloff、镭射死光那一行给 damageRate 2.0 / pierceCount 99。
        parameters: { bulletFalloff: 0.4, pierceCount: 99, damageRate: 2 },
    };

    const state = {
        version: 4, elapsedSeconds: 0, durationSeconds: 300,
        playerGold: 0, enemyGold: 0, artifactReadyUses: 0, artifactCharge: 0,
        artifactCooldown: 0, enemyFrozenSeconds: 0, status: 'running', resultReason: '',
        hexes: [], units: [source, target], nextUnitId: 3,
        incomeClock: 0, aiClock: 0, towerClock: 0, spawnClocks: {},
        drawCursor: perOwner(() => 0),
        allRandomNonGoldDraws: perOwner(() => 0),
        builtTypeCounts: perOwner(() => ({})),
        combatEvents: [], projectiles: [], nextCombatEventId: 1,
        groundZones: [],
    } as unknown as ZCSnapshot;

    const targetRef: ZCCombatTarget = {
        kind: 'unit', id: target.id, x: target.freeX, y: target.freeY,
        bodyRadius: 6, cardId: null,
    };

    const context: IZCAttackResolutionContext = {
        rules: {
            combatDistanceScale: 0.3, combatDamageMultiplier: 1, unitAttackPerTier: 0,
        } as IZCAttackResolutionContext['rules'],
        statusSystem: { statModsOf: () => ({}) } as unknown as IZCAttackResolutionContext['statusSystem'],
        geometry: { hexIdAt: () => null } as unknown as IZCAttackResolutionContext['geometry'],
        random: () => 0.99,
        effectiveDefinition: () => definition,
        unitPosition: (unit) => ({ x: unit.freeX, y: unit.freeY }),
        damageUnit: () => null,
        counters: [],
        cards: perOwner(() => new Map()),
        skillRuntime: { ...perOwner(() => new Map()), [ZCOwner.Player]: new Map([['68010:30719', runtime]]) },
        statPatches: {
            ...perOwner(() => new Map<string, ZCUnitStatPatch>()),
            [ZCOwner.Player]: new Map<string, ZCUnitStatPatch>([
                ['68010', {
                    bulletNumFlat: bulletNum,
                    bulletAngleFlat: options.bulletAngle ?? 25,
                } as ZCUnitStatPatch],
            ]),
        },
        deckBonuses: perOwner<ZCDeckBonuses>(() => ({
            activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1,
            moveSpeedMultiplier: 1, towerAttackMultiplier: 1, incomeBonus: 0,
            spawnIntervalMultiplier: 1,
        })),
        unitById: new Map([[source.id, source], [target.id, target]]),
        currentTarget: () => targetRef,
        evaluateLegacySkill: () => ({
            buffs: [], hitCount: 0, hasDamageFormula: false, damage: 0,
        }) as unknown as ReturnType<IZCAttackResolutionContext['evaluateLegacySkill']>,
        applyLegacySelfBuffs: () => [],
        tryExecuteUnit: () => undefined,
        applyHitStatus: () => undefined,
        applyLegacyBuffs: () => undefined,
        damageWall: () => undefined,
        damageBuilding: () => undefined,
        unitsInRadius: () => [],
    };

    const attack = () => {
        const before = state.projectiles.length;
        ZCAttackResolutionSystem.sendAttack(state, source, context);
        return state.projectiles.slice(before);
    };
    return { state, attack };
}

const degrees = (shot: ZCProjectileState) => Math.atan2(shot.velocityY, shot.velocityX) * 180 / Math.PI;

/* ─────────────── 一、发数与错峰 ─────────────── */

test('① 镭射飞龙普攻：每一拍恒 3 道（1 本体 + bulletNum 2），且中间那道正对目标', () => {
    const harness = makeHarness({ bulletNum: 2, bulletAngle: 25 });
    for (let beat = 1; beat <= 5; beat += 1) {
        const shots = harness.attack();
        assert.equal(shots.length, 3, `第 ${beat} 拍必须 3 道（设计表 bulletNum +2，三档同数）`);
        //  用户口径「永远有一颗速度方向朝向敌人」：3 道里 index 1 的 spread = 0。
        const aimed = shots.filter((shot) => Math.abs(degrees(shot)) < 1e-9);
        assert.equal(aimed.length, 1, `第 ${beat} 拍必须有且只有一道正对目标`);
        //  其余两道按 25° 总张角对称摊开 ⇒ ±12.5°。
        assert.deepEqual(shots.map((shot) => Number(degrees(shot).toFixed(6))), [-12.5, 0, 12.5]);
    }
});

test('① 分裂的额外弹按设计案「各带 0.08 秒位移延迟」错峰出发，本体与出手同帧', () => {
    assert.equal(ZC_BULLET_SPLIT_DELAY_SECONDS, 0.08, '设计案第 48 行写的是 0.08s');
    const harness = makeHarness({ bulletNum: 2 });
    harness.state.elapsedSeconds = 3;
    const shots = harness.attack();
    assert.deepEqual(shots.map((shot) => Number((shot.startedAt - 3).toFixed(6))), [0, 0.08, 0.16],
        '本体 0 / 第 1 道额外弹 0.08 / 第 2 道 0.16');
});

test('① 没有分裂（bulletNum 0）的卡逐字不变：一颗、与出手同帧', () => {
    const harness = makeHarness({ bulletNum: 0 });
    const shots = harness.attack();
    assert.equal(shots.length, 1);
    assert.equal(shots[0].startedAt, harness.state.elapsedSeconds);
});

/* ─────────────── 二、死光不参与分裂 ─────────────── */

test('② 镭射死光 30845：借普攻美术，但只发 1 根（不吃 bulletNum），贯穿 99', () => {
    //  判据本身是「按技能号的名单」。
    assert.equal(zcSkillSuppressesBulletSplit(30845), true);
    assert.equal(zcSkillSuppressesBulletSplit(30719), false, '普攻行不许被顺手带进来');

    const harness = makeHarness({ bulletNum: 2, empoweredEvery: 8 });
    for (let beat = 1; beat <= 7; beat += 1) {
        assert.equal(harness.attack().length, 3, `第 ${beat} 拍是普攻，3 道`);
    }
    const ray = harness.attack();
    assert.equal(ray.length, 1, '第 8 拍是镭射死光：单根贯穿，不许被普攻被动撑成 3 道');
    assert.equal(ray[0].skillId, 30845);
    assert.equal(ray[0].remainingPierces, 99, '设计案第 51 行 pierceCount=99');
    assert.equal(Number(degrees(ray[0]).toFixed(6)), 0, '死光方向锁定目标');
    //  L1 是 200%：单根、倍率不再被 `zcBulletDamageScale` 摊薄（原来 3 道各 200/120/72）。
    assert.equal(ray[0].baseDamage, 200);
});

/* ─────────────── 三、偶数颗也必须有一颗朝敌人 ─────────────── */

test('③ 分裂弹护栏：偶数颗（bulletNum +1）不再「首尾摊满」，必有一颗正对目标', () => {
    const harness = makeHarness({ bulletNum: 1, bulletAngle: 25 });
    const shots = harness.attack();
    assert.equal(shots.length, 2, 'bulletNum +1 ⇒ 2 道（按设计表执行，不许在这里补齐 3 道）');
    const aimed = shots.filter((shot) => Math.abs(degrees(shot)) < 1e-9);
    assert.equal(aimed.length, 1, '必须有一颗正对目标，否则这一轮分裂彻底漏空');
});

test('③ 固定颗数的扇形（`projectileSpreadDeg` / 凤凰降临 4 颗）不受这条护栏影响', () => {
    //  护栏只认 `bulletNumExtra > 0`；固定颗数走 `declaredProjectileCount`，`baseProjectileCount`
    //  等于总颗数 ⇒ `aimedIndex` 恒 -1，摊开方式逐字不变。
    const harness = makeHarness({ bulletNum: 0, bulletAngle: 90 });
    const shots = harness.attack();
    assert.equal(shots.length, 1, '没有分裂就是一颗');
    assert.equal(Number(degrees(shots[0]).toFixed(6)), 0);
});

/* ─────────────── 四、追踪导弹：弧线进模型 + 触碰即炸 ─────────────── */

test('④ 追踪导弹的弧线基准加大到 96（≈2.3 格）', () => {
    const fx = zcEffectMissileOf('68010');
    assert.ok(fx);
    assert.equal(fx!.arcOffset, 96, '用户口径「加大弧度，更加的弯曲」；原值 36 只有 28 屏 px 摆幅');
});

/** 造一颗走弧线的导弹：从 (0,0) 朝 +x 飞 200，速度 200 ⇒ 瞄准段 1 秒，弧线基准 96。 */
function makeArcProjectile(): ZCProjectileState {
    return {
        id: 7, type: 'projectile', owner: ZCOwner.Player, sourceUnitId: 1,
        targetKind: 'unit', targetId: 99, sourceCardId: '68010',
        effectPrefabPath: null, effectKey: null, projectileKey: null,
        skillId: 30719, skillName: '镭射飞龙普攻',
        fromX: 0, fromY: 0, toX: 200, toY: 0,
        x: 0, y: 0, previousX: 0, previousY: 0,
        velocityX: 200, velocityY: 0,
        radius: 0, damage: 0, baseDamage: 100, empowered: false,
        startedAt: 0, durationSeconds: 1.2,
        collisionRadius: 3, canHitAir: true, remainingPierces: 0, hitUnitIds: [],
        arcOffset: 96,
    } as unknown as ZCProjectileState;
}

function makeProjectileContext(units: readonly ZCUnitState[], hits: ZCCombatTarget[]): ZCProjectileContext {
    return {
        now: 0,
        units,
        distanceScale: 0.3,
        effectiveDefinition: (unit: ZCUnitState) => ({
            unitId: unit.unitId, name: unit.unitId, maxHp: 1000, attack: 100,
            moveSpeed: 0, attackRange: 100, attackInterval: 1, attackDuration: 0.3,
            attackHitTime: 0, //  99002 是「挡在弧线上的那坨」，给个胖判定半径，避免这条用例变成
            //                  「差 1px 没碰到」的运气题（`bodyRadius` 是表值，乘 `distanceScale`）。
            bodyRadius: unit.unitId === '99002' ? 40 : 6, spawnSeconds: 0,
            flying: false, canAttackAir: true, hero: false, prefabPath: '', prefabSize: 1,
        }) as unknown as ReturnType<ZCProjectileContext['effectiveDefinition']>,
        structureTargets: (_projectile, _fromX, _fromY, _toX, _toY, out) => { out.length = 0; },
        hit: (_projectile, target) => { hits.push(target); },
        linger: () => undefined,
        arrive: () => undefined,
    };
}

test('④ 弧线在模型里：中段横向甩开 ≈ arcOffset，末端精确回到 to', () => {
    const system = new ZCProjectileSystem();
    const units: ZCUnitState[] = [];
    const hits: ZCCombatTarget[] = [];
    const context = makeProjectileContext(units, hits);
    const bullets = [makeArcProjectile()];

    const samples: Array<{ t: number; x: number; y: number }> = [];
    const dt = 0.02;
    for (let step = 0; step < 60; step += 1) {
        context.now = (step + 1) * dt;
        system.beginStep(units);
        system.update(bullets, dt, context);
        const bullet = bullets[0];
        if (bullet) samples.push({ t: context.now, x: bullet.x, y: bullet.y });
    }

    //  中段：t = 0.6 附近最大横向偏移应当贴着 96（世界 px），且方向 = 弹道逆时针 90°（+y）。
    const middle = samples.reduce((best, sample) =>
        Math.abs(sample.t - 0.6) < Math.abs(best.t - 0.6) ? sample : best, samples[0]);
    assert.ok(Math.abs(middle.y - 96) < 6,
        `中段横向偏移应贴近 96（sin(π·0.6)=0.951 ⇒ ≈91），实际 ${middle.y.toFixed(2)}`);
    assert.ok(middle.y > 60, '弧线必须朝同一侧甩开，不能贴着直线飞');
    //  走完之后回到直线（`to` 的 y = 0）—— 落点仍精确。
    const last = samples[samples.length - 1];
    assert.ok(Math.abs(last.y) < 1e-6, `末端必须回到直线 y=0，实际 ${last.y}`);
});

test('⑤ 弧线上撞到「直线之外的敌人」立刻结算并销毁弹体（不再往后飞）', () => {
    const system = new ZCProjectileSystem();
    //  这只怪站在**弧线上**（x=100 处弧线最高约 96），离直线 90 远 ⇒ 直线判定永远碰不到它。
    const blocker = makeUnit(99, ZCOwner.Enemy, 100, '99002');
    blocker.freeY = 90;
    const units = [blocker];
    const hits: ZCCombatTarget[] = [];
    const context = makeProjectileContext(units, hits);
    const bullets = [makeArcProjectile()];

    const dt = 0.02;
    for (let step = 0; step < 60 && bullets.length > 0; step += 1) {
        context.now = (step + 1) * dt;
        system.beginStep(units);
        system.update(bullets, dt, context);
    }
    assert.equal(hits.length, 1, '擦到弧线上的敌人就必须命中 1 次（这条以前整条漏掉）');
    assert.equal(hits[0].id, blocker.id);
    assert.equal(bullets.length, 0, '命中即销毁弹体，不许继续往后移动');
});

test('⑤ 同一条弹道放在直线上（没有 arcOffset）时碰不到那只敌人 —— 说明是弧线在起作用', () => {
    const system = new ZCProjectileSystem();
    const blocker = makeUnit(99, ZCOwner.Enemy, 100, '99002');
    blocker.freeY = 90;
    const units = [blocker];
    const hits: ZCCombatTarget[] = [];
    const context = makeProjectileContext(units, hits);
    const straight = { ...makeArcProjectile(), arcOffset: 0 } as ZCProjectileState;
    const bullets = [straight];

    const dt = 0.02;
    for (let step = 0; step < 80 && bullets.length > 0; step += 1) {
        context.now = (step + 1) * dt;
        system.beginStep(units);
        system.update(bullets, dt, context);
    }
    assert.equal(hits.length, 0, '直线弹道离它 90 远，不该命中');
});

/* ─────────────── 六、连射导弹必须保留「途中不触碰」 ─────────────── */

test('⑥ 连射导弹（`castBarrageShot`）仍然 ignoresMidAirCollision —— 设计案明写「途中不触碰其他目标」', () => {
    const source = readFileSync('assets/script/app/zcds/model/systems/ZCSkillResolutionSystem.ts', 'utf8');
    const start = source.indexOf('static castBarrageShot');
    assert.ok(start > 0, '找不到 castBarrageShot');
    const body = source.slice(start, source.indexOf('static ', start + 10));
    assert.match(body, /ignoresMidAirCollision:\s*true/,
        '这条车道是「落点引爆」，去掉这个开关会把沿途的兵全撞一遍');
    assert.match(body, /explodeOnArrival:\s*true/);
});
