/**
 * 第 67 批（2026-11-30）：魔术师召唤鹿的「火船」叠层 + 运动霸能量光束的朝向。
 *
 * 需求原文：
 * > 「魔术师的召唤鹿在冲刺阶段还是没有叠加到火法师火船特效」
 * > 「1.火船特效要匹配鹿的大小，并且层级在鹿的上方」
 * > 「2.运动霸的能量光束要从面朝向发出，敌人在后方时（另一个水平面，运动霸的朝向需要翻转再发射）」
 *
 * 这一批查出来三件事，前两件是**外部进程把视图整份回退了**（不是需求本身没做）：
 *
 * | 现象 | 真因 | 判据 |
 * | :-- | :-- | :-- |
 * | 火船「亮一下就停在第 5 帧」/看着没叠上 | `applyOverlayFx` 里 `animation.play` 被回退掉 | ③ 与 `zcds-batch62-freeze-deer` ⑥ |
 * | 光束方向完全不对（又横在地上了） | `aimAt*` 写了没人读（视图那段被回退掉） | ④ 与 `zcds-batch63-boxer-beam` ④ |
 * | 火船只有脚下一小撮 | `_lscale 1.2` ⇒ 可见内容 35×19px，而小鹿是 96×100 | ① |
 *
 * 新增的两条真改动：**火船放大到与小鹿同宽**（①）、**光束发射前先把朝向掰到目标那一侧**（②）。
 */
import { skillRuntimeForTest } from './helpers/zcds-skill-runtime';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZC_EFFECT_PATHS, zcEffectNodeScaleOf } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZCSkillResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCSkillResolutionSystem';
import { readPngAlphaBox } from './helpers/png-alpha';

const ROOT = process.cwd();
const DEER_PREFAB = 'assets/bundles/battle/units/projectiles/鹿神守护/鹿神守护.prefab';
const FIRE_ATLAS = 'assets/bundles/battle/units/projectiles/火法师_火船/atlas';

interface IPrefabNode {
    __type__: string;
    _name?: string;
    _children?: Array<{ __id__: number }>;
    _lscale?: { x: number; y: number };
    _lpos?: { x: number; y: number };
    _active?: boolean;
    _contentSize?: { width: number; height: number };
    node?: { __id__: number };
}

function readPrefab(): IPrefabNode[] {
    return JSON.parse(readFileSync(`${ROOT}/${DEER_PREFAB}`, 'utf8')) as IPrefabNode[];
}

/* ───────────────────── 一、火船要跟小鹿一个大小 ───────────────────── */

test('① 火船可见内容 ≈ 小鹿可见宽度（1.2 → 3.25，从 35px 拉到 96px）', () => {
    const prefab = readPrefab();
    const root = prefab[1];
    const rootTransform = prefab[(root as unknown as { _components: Array<{ __id__: number }> })._components[0].__id__];
    assert.equal(rootTransform._contentSize!.width, 657, '小鹿画布宽（spine 骨骼包围盒）');

    const children = (root._children as Array<{ __id__: number }>).map((ref) => prefab[ref.__id__]);
    const boat = children.find((node) => node._name === 'fx_火船');
    assert.ok(boat, 'prefab 里必须有 fx_火船');

    //  宿主整体倍率：`ZC_EFFECT_SPECS` 里 deerGuard 登记的是 100/685（画布高落到 100px）。
    const nodeScale = zcEffectNodeScaleOf(ZC_EFFECT_PATHS.deerGuard);
    assert.ok(Math.abs(nodeScale - 100 / 685) < 1e-9, `deerGuard 的整体倍率应 100/685，实得 ${nodeScale}`);

    //  🔴 尺寸判据必须回到 PNG 本身：`.meta` 是 `trimType: none`，量不出可见边。
    const box = readPngAlphaBox(`${ROOT}/${FIRE_ATLAS}/火法师武将_火船_attack_05.png`, 8);
    assert.deepEqual([box.width, box.height], [396, 126], '画布尺寸与 prefab 的 _contentSize 必须是同一块');
    const boatContentWidth = box.right - box.left;
    assert.ok(boatContentWidth > 180 && boatContentWidth < 230, `可见宽应约 202，实得 ${boatContentWidth}`);

    const deerScreenWidth = 657 * nodeScale;                                   // 95.9
    const boatScreenWidth = boatContentWidth * boat._lscale!.x * nodeScale;    // 202 × 3.25 × 0.146 = 95.8
    assert.ok(Math.abs(boatScreenWidth - deerScreenWidth) / deerScreenWidth < 0.03,
        `火船屏上可见宽 ${boatScreenWidth.toFixed(1)} 必须与小鹿 ${deerScreenWidth.toFixed(1)} 同一量级（±3%）`);
    //  钉住绝对量：改前是 35.4px（用户口径「匹配鹿的大小」就是把它拉上来）。
    assert.ok(boatScreenWidth > 90 && boatScreenWidth < 100,
        `火船屏上可见宽应 90~100px，实得 ${boatScreenWidth.toFixed(1)}`);

    //  等比：`_lscale` 两轴必须一致，否则火船会被拉扁（画布 396:126 不等于船身 202:110）。
    assert.equal(boat._lscale!.x, boat._lscale!.y, '两轴等比缩放');
    assert.equal(boat._lscale!.x, 3.25, '生成器 `FIRE_SCALE` 与 prefab 必须同源');

    //  水平摆位：火船中心要落在小鹿的视觉中心上（锚点 0.3595 ⇒ 中心在本地 +92.2）。
    assert.equal(boat._lpos!.x, 88.6, '摆位不动 —— 已验证中心对齐，只改大小');
    assert.equal(boat._lpos!.y, 153.6);
});

test('① 生成器常量与 prefab 同步（改一处不改另一处 ⇒ 下次重跑就回退）', () => {
    const script = readFileSync(`${ROOT}/tools/build_deer_guard_fx.py`, 'utf8');
    assert.match(script, /^FIRE_SCALE = 3\.25$/m, 'tools/build_deer_guard_fx.py 的 FIRE_SCALE 必须是新值');
    assert.match(script, /^FIRE_UI_WIDTH = 396$/m);
    assert.match(script, /^FIRE_UI_HEIGHT = 126$/m);
});

/* ───────────────────── 二、层级：火船在小鹿之上 ───────────────────── */

test('② 绘制顺序：spine 在前、fx_火船 在后（Cocos 同层兄弟按 _children 顺序画）', () => {
    const prefab = readPrefab();
    const root = prefab[1];
    const children = (root._children as Array<{ __id__: number }>).map((ref) => prefab[ref.__id__]);
    assert.deepEqual(children.map((node) => node._name), ['spine', 'fx_火船'],
        '🔴 顺序反了火船就被小鹿盖住 —— 用户口径「层级在鹿的上方」就是这一条');
    assert.equal(children[1]._active, false, '出厂仍要关着：只在冲刺段由 `overlayFx` 点亮');
});

/* ───────────────────── 三、光束：先转身，再发射 ───────────────────── */

function makeUnit(id: number, x: number, y: number, owner = ZCOwner.Enemy): ZCUnitState {
    return {
        id, owner, unitId: '68033', cardId: '68033', tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 500, maxHp: 500, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: y, completedAttackCount: 0,
    } as ZCUnitState;
}

/** 只够跑 `castFanSkill` 的最小上下文（与 `zcds-batch63-boxer-beam` 同一份夹具）。 */
function fanContext(caster: ZCUnitState, enemies: ZCUnitState[], target: ZCUnitState,
    secondary: { skillId: number; name: string; effectPrefabPath: string | null }) {
    const units = [caster, ...enemies];
    const definition = {
        unitId: '68033', name: '运动霸', maxHp: 1000, attack: 130, moveSpeed: 25,
        attackRange: 45, attackInterval: 0.7, attackDuration: 0.667, attackHitTime: 0.345,
        bodyRadius: 24, spawnSeconds: 0, flying: false, canAttackAir: true, hero: true,
        prefabPath: 'skel/消灭学霸/消灭学霸', prefabSize: 1.1,
        attackProfile: { skillId: 30713, name: '运动霸普攻', mode: 'melee' },
        secondaryProfile: { mode: 'area', areaRadius: 70, ...secondary },
    } as unknown as ZCUnitDefinition;
    const aim = { kind: 'unit' as const, id: target.id, x: target.freeX, y: target.freeY, bodyRadius: 6, cardId: '68001' };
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
            [ZCOwner.Player]: new Map([['68033:30713', {
                parameters: { secondaryCooldown: 9, secondaryDamageRate: 1, secondaryFanDeg: 50, secondaryRadiusScale: 1.6 },
            }]]),
            [ZCOwner.Enemy]: new Map(),
        },
        unitById: new Map(units.map((unit) => [unit.id, unit])),
        statusSystem: { statModsOf: () => ({}), controlOf: () => null },
        geometry: { hexIdAt: () => 0 },
        random: () => 1,
        effectiveDefinition: () => definition,
        unitPosition: (unit: ZCUnitState) => ({ x: unit.freeX, y: unit.freeY }),
        currentTarget: () => aim,
        evaluateLegacySkill: () => ({ buffs: [], hitCount: 0, hasDamageFormula: false }),
        applyLegacySelfBuffs: () => [],
        damageUnit: (victim: ZCUnitState, damage: number) => ({
            id: victim.id, kind: 'damage', owner: victim.owner, value: damage,
            x: 0, y: 0, startedAt: 0, durationSeconds: 1,
        }),
        tryExecuteUnit: () => undefined,
        applyHitStatus: () => undefined,
        applyLegacyBuffs: () => undefined,
        damageWall: () => undefined,
        damageBuilding: () => undefined,
        unitsInRadius: () => enemies,
        healUnit: () => undefined,
        applyKnockback: () => undefined,
    };
    const state = {
        version: 4, elapsedSeconds: 0, nextCombatEventId: 1,
        units, projectiles: [], groundZones: [], combatEvents: [], hexes: {},
    } as unknown as ZCSnapshot;
    return { context, state };
}

function castBeam(casterX: number, casterY: number, enemyX: number, enemyY: number): {
    facing: number;
    event: Record<string, unknown>;
} {
    const caster = makeUnit(1, casterX, casterY, ZCOwner.Player);
    const enemy = makeUnit(2, enemyX, enemyY);
    const { context, state } = fanContext(caster, [enemy], enemy, {
        skillId: 30852, name: '能量光束', effectPrefabPath: ZC_EFFECT_PATHS.laserAttack,
    });
    assert.equal(ZCSkillResolutionSystem.castFanSkill(state, caster, context as never, skillRuntimeForTest(caster, context as never)), true);
    return { facing: caster.facingRadians, event: state.combatEvents[0] as Record<string, unknown> };
}

test('③ 敌人绕到背后：发射前先把朝向掰过去（改前从后脑勺射出来）', () => {
    //  施法者朝右（`facingRadians = 0`），敌人在左后方 ⇒ 必须先翻成朝左。
    const behind = castBeam(0, 0, -30, -18);
    assert.ok(Math.cos(behind.facing) < -0.5,
        `朝左的八方向值 cos 应 ≈ -0.707，实得 ${Math.cos(behind.facing).toFixed(3)}（${(behind.facing * 180 / Math.PI).toFixed(0)}°）`);
    //  八方向吸附：-149° 落在 -135° 那一档，与 `ZCTargetingSystem.face` 同一套算式。
    assert.ok(Math.abs(behind.facing * 180 / Math.PI + 135) < 1e-6,
        `应吸附到 -135°，实得 ${(behind.facing * 180 / Math.PI).toFixed(1)}°`);
    //  朝向变了，瞄准点仍是目标（角度取自 aimAt，不取自 facing）。
    assert.equal(behind.event.aimAtX, -30);
    assert.equal(behind.event.aimAtY, -18);
    assert.equal(behind.event.angleDegrees, undefined, '世界角一律不写（分轴透视，见第 63 批）');

    //  敌人本来就在前面 ⇒ 不翻（cos 仍为正），但同样吸附到那一档。
    const front = castBeam(0, 0, 30, 18);
    assert.ok(Math.cos(front.facing) > 0.5, '前方不翻转');
    assert.ok(Math.abs(front.facing * 180 / Math.PI - 45) < 1e-6, '吸附到 +45°');
});

test('③ 零外溢：另外三条副轨的 facingRadians 一个字节都不动', () => {
    const others = [
        { skillId: 30832, name: '椰蛋战士·横扫', prefab: 'units/projectiles/椰蛋战士_横扫/椰蛋战士_横扫' },
        { skillId: 30850, name: '声波扫射', prefab: 'units/projectiles/吉他手_普攻/吉他手_普攻' },
        { skillId: 30856, name: '射线集束', prefab: 'units/projectiles/科学家_普攻/科学家_普攻' },
    ];
    for (const other of others) {
        const caster = makeUnit(1, 0, 0, ZCOwner.Player);
        const enemy = makeUnit(2, -30, -18);
        const { context, state } = fanContext(caster, [enemy], enemy, other);
        assert.equal(ZCSkillResolutionSystem.castFanSkill(state, caster, context as never, skillRuntimeForTest(caster, context as never)), true);
        assert.equal(caster.facingRadians, 0, `${other.skillId} 不许因为放技能就转身`);
    }
});

test('③ 朝向写在事件之前（同一帧渲染就能看到翻过来的美术）', () => {
    const source = readFileSync(`${ROOT}/assets/script/app/zcds/model/systems/ZCSkillResolutionSystem.ts`, 'utf8');
    const body = source.slice(source.indexOf('static castFanSkill'), source.indexOf('static castSelfAura'));
    const faceAt = body.indexOf('unit.facingRadians = Math.round(raw');
    const pushAt = body.indexOf('state.combatEvents.push({');
    assert.ok(faceAt > 0, '必须有「掰朝向」那一段');
    assert.ok(faceAt < pushAt, '🔴 朝向要在推事件之前写：事件是同帧渲染的，写在后面这一帧就白写了');
    //  只在梁车道里转身：外面那圈 `if (beamSpec)` 不能丢。
    assert.match(body.slice(faceAt - 200, faceAt), /if \(beamSpec\)/,
        '转身只能对登记过光束口径的车道生效');
});
