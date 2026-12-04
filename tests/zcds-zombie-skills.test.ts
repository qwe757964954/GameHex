import { skillRuntimeForTest } from './helpers/zcds-skill-runtime';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configureZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { compileZCCombatBuild, getZCModifierCatalogs, resolveZCUnitCombatStats } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import type { ZCAttackProfile, ZCDeckBonuses, ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import type { ZCCombatTarget, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import type { ZCSkillRuntimeDefinition } from '../assets/script/app/zcds/model/ZCSkillRuntime';
import { ZCSkillRuntimeRegistry } from '../assets/script/app/zcds/model/ZCSkillRuntime';
import type { ZCUnitStatPatch } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { ZCControlKind, ZCStatusSystem } from '../assets/script/app/zcds/model/ZCStatusEffect';
import {
    ZCAttackResolutionSystem, type IZCAttackResolutionContext } from '../assets/script/app/zcds/model/systems/ZCAttackResolutionSystem';
import { ZCSkillResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCSkillResolutionSystem';
import { teamAuraStatusId } from '../assets/script/app/zcds/model/ZCTeamAuraFx';
import { ZCSkillTriggerSystem } from '../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';
import { assetPath } from './helpers/asset-paths';

/**
 * 僵尸 68028~68035 的配置落地（2026-10-30）。
 *
 * 这八张卡原来都把 `empoweredSkillId` 指在**别人的**武将技上
 * （30705/30706 指 36271 饥饿战士武将技、30704 指 36211 刀盾兵护盾、30702/30709 指 36151
 * 弓兵武将技、30708 指 36201 冰法师冰雕、30713 指 36241 重骑兵武将技、30710 指 36401
 * 驭兽师巨象践踏），本轮按设计案逐卡改链。
 *
 * 同时钉住本轮新增/修正的三个点：
 *
 *  1. `team_aura`：友军光环（共生信号·攻 / 守 / 矩阵），带 `teamAura{k}*` 槽位下标；
 *  2. `secondaryAppliesHitStatus`：副轨扇形的命中挂状态闸门（声波扫射 II/III 级减速）；
 *  3. `pvpStatus.control`：眩晕/减速这类状态必须真的写进 `control` 列，
 *     否则 `ZCStatusSystem.controlOf` 读不到、表现为「表填了、人不晕」。
 */

const TABLE_NAMES = [
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan',
];

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function prepare() {
    loadPvpTables(Object.fromEntries(TABLE_NAMES.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));
    return captureZCMatchConfig();
}

function skillRow(id: number): Record<string, unknown> {
    const row = readRows('pvpSkill').find((item) => Number(item.skillId) === id);
    assert.ok(row, `pvpSkill 缺少 ${id}`);
    return row!;
}

// ── 一、配表真值 ───────────────────────────────────────────────────────────────

test('僵尸八卡：普攻行各归各家，遗留的武将技线全部摘掉', () => {
    prepare();
    const expect: Record<string, { row: number; mode: string; trigger: string; skill: number; secondary?: number }> = {
        '68028': { row: 30705, mode: 1, trigger: 1, skill: 30846 },
        '68029': { row: 30704, mode: 1, trigger: 1, skill: 30847 },
        '68030': { row: 30702, mode: 2, trigger: 2, skill: 30848 },
        '68031': { row: 30706, mode: 1, trigger: 2, skill: 30849 },
        '68032': { row: 30708, mode: 2, trigger: 2, skill: 30851, secondary: 30850 },
        '68033': { row: 30713, mode: 1, trigger: 2, skill: 30853, secondary: 30852 },
        //  2026-11-06：魔术师按新版设计案改链 —— 强化槽给「鹿神守护」（累计 8 次普攻，
        //  所以 trigger 从 every_seconds 改成 every_n_attacks），原副轨「空间置换」下线
        //  （设计案里的第四条技能换成了「移形换影」，走的是独立的 `blink_strike` 车道，
        //  不占副槽），因此 secondary 变成 null。
        '68034': { row: 30710, mode: 2, trigger: 1, skill: 30854 },
        '68035': { row: 30709, mode: 2, trigger: 2, skill: 30857, secondary: 30856 },
    };
    const legacy = [36271, 36211, 36151, 36201, 36241, 36401];
    const cards = new Map(readRows('pvpCard').map((row) => [String(row.id), row]));
    for (const [unitId, meta] of Object.entries(expect)) {
        const card = cards.get(unitId);
        assert.ok(card, `${unitId} 必须存在`);
        assert.equal(Number(card!.unitSkillId), meta.row, `${unitId} 的普攻行`);

        const attack = skillRow(meta.row);
        assert.equal(attack.mode, meta.mode, `${unitId} 普攻形态`);
        assert.equal(attack.trigger, meta.trigger);
        assert.equal(Number(attack.empoweredSkillId), meta.skill, `${unitId} 强化槽指向自己的主动`);
        assert.equal(attack.secondarySkillId ?? null,
            meta.secondary ?? null, `${unitId} 副槽`);

        for (const old of legacy) {
            assert.notEqual(Number(attack.empoweredSkillId), old, `${unitId} 还在指旧武将技 ${old}`);
        }
        for (const id of [meta.skill, meta.secondary].filter(Boolean) as number[]) {
            const active = skillRow(id);
            assert.ok(String(active.effectPrefabPath || '').length > 0, `${id} 必须有特效路径`);
        }
    }
});

test('友军光环：同一张卡的不同光环技能必须落在不同槽位（整卡共用一份参数袋，不能重名）', () => {
    prepare();
    //  槽位是**整卡共用**的：`ZCStatusStatMods` 按 `teamAura{k}*` 取值，两条技能抢同一个 k
    //  就会互相覆盖，所以这里钉「槽位 → 技能链」是一对一。
    //  🔴 2026-11-16 之前这条用例钉的是 68030 篮球天才的三路光环（103001/103002/103003），
    //  V5 把 103001/103002 换成「废土铁芽 / 超视孢子」，只剩 103003 还是光环（职业猎杀协议落地时再换）。
    const slotOwner = new Map<string, string>();
    const auraChains = new Map<string, Set<number>>();
    for (const row of readRows('pvpSkillPlan')) {
        const params = row.skillParamJson
            ? JSON.parse(String(row.skillParamJson)) as Record<string, number>
            : {};
        const slots = Object.keys(params)
            .map((key) => /^teamAura(\d)(?:Radius|AttackPct|MaxHpPct|AttackSpeedPct|MoveSpeedPct)$/.exec(key)?.[1])
            .filter((slot): slot is string => slot !== undefined);
        if (!slots.length) continue;
        const unit = String(row.unitId);
        const chain = `${unit}:${row.skillChainId}`;
        if (!auraChains.has(unit)) auraChains.set(unit, new Set());
        auraChains.get(unit)!.add(Number(row.skillChainId));
        for (const slot of new Set(slots)) {
            const key = `${unit}#${slot}`;
            const owner = slotOwner.get(key);
            assert.ok(owner === undefined || owner === chain,
                `${unit} 的槽位 ${slot} 被 ${owner} 与 ${chain} 同时占用`);
            slotOwner.set(key, chain);
        }
    }
    //  共生信号·迅 家族（金/蓝/紫三档同一条机制）统一走 0 号槽位。
    for (const [unit, chain] of [['68006', 100602], ['68023', 102301], ['68031', 103101]] as const) {
        assert.ok(auraChains.get(unit)?.has(chain), `${unit}:${chain} 必须是友军光环`);
        assert.equal(slotOwner.get(`${unit}#0`), `${unit}:${chain}`, `${unit} 的光环应落在 0 号槽位`);
    }
});

test('科学家 26 级：多弹 / 攻速 / 伤害 / 范围四路词缀进了 statPatch，处决已从卡牌链路移除', () => {
    const config = prepare();
    const catalogs = getZCModifierCatalogs();
    const loadout = compileZCCombatBuild({
        unitId: '68035', heroLevel: 26,
    }, config.units, catalogs).find((item) => item.sourceKey.startsWith('skillPlan:'));
    assert.ok(loadout, '必须编译出技能计划 loadout');
    const unit = config.units.find((item) => item.unitId === '68035');
    assert.ok(unit);
    const { definition, statPatch: patch } = resolveZCUnitCombatStats(unit, [loadout]);
    //  2026-11-17 第 5 批：103502 由旧「枯萎收割（暴击率 20/28/36）」改成「苔针双连」多弹，
    //  暴击率整段消失（旧值 20 还越了 15% 上限）。
    //  103501 穿甲苔刺：攻速 22% / 伤害 14%；103502 苔针双连：额外 2 发 + 攻击 18% + 伤害 15% + 范围 25%。
    assert.equal(patch.bulletNumFlat, 2, '103502 额外 2 发（本体 1 + 2 = 3 颗）');
    assert.equal(definition.attackInterval, unit.attackInterval * 0.78, '103501 攻速 22%');
    assert.equal(patch.damageRatePct, 29, '103501 伤害 14% + 103502 混搭尾 15%');
    assert.equal(definition.attack, unit.attack * 1.18, '103502 攻击尾巴由子链 193502 承载');
    assert.equal(definition.attackRange, unit.attackRange * 1.25, '103502 范围尾巴走 mix');
    assert.equal(patch.critRatePct, undefined, '暴击率随「枯萎收割」一起退场');
    //  2026-11-14 口径：处决只留给其他养成系统，卡牌链路（`pvpSkillPlan`）不再带 executeChance。
    const plan = loadout!.skillPlans.find((row) => row.skillChainId === 103502 && row.skillLevel === 3);
    assert.ok(plan, '103502 三档必须仍在计划里');
    assert.equal(plan?.skillParams?.executeChance, undefined, '卡牌链路已移除处决');
});

test('眩晕状态必须写进 control 列，否则 controlOf 读不到', () => {
    prepare();
    const statuses = new Map(readRows('pvpStatus').map((row) => [String(row.statusId), row]));
    for (const id of ['stun_1', 'stun_1_5', 'stun_2s', 'stun_2_5', 'stun_3', 'stun_4']) {
        const row = statuses.get(id);
        assert.ok(row, `pvpStatus 缺少 ${id}`);
        assert.equal(row!.control, ZCControlKind.Stun, `${id} 的 control 必须是 stun`);
    }
    for (const id of ['slow_mucus_l1', 'slow_wave_l3']) {
        const row = statuses.get(id);
        assert.ok(row, `pvpStatus 缺少 ${id}`);
        assert.equal(row!.control ?? null, null, `${id} 只是减速，不是硬控`);
        assert.ok(String(row!.statJson).includes('moveSpeedPct'), `${id} 必须带移速修正`);
    }
});

// ── 二、team_aura 运行时 ───────────────────────────────────────────────────────

const OWNERS = Object.values(ZCOwner) as ZCOwner[];

function perOwner<T>(factory: () => T): Record<ZCOwner, T> {
    return Object.fromEntries(OWNERS.map((owner) => [owner, factory()])) as Record<ZCOwner, T>;
}

function makeUnit(id: number, owner: ZCOwner, x: number, unitId = '68030'): ZCUnitState {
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

function auraHarness(parameters: Record<string, number>) {
    const caster = makeUnit(1, ZCOwner.Player, 0);
    const near = makeUnit(2, ZCOwner.Player, 10);
    const far = makeUnit(3, ZCOwner.Player, 500);
    const enemy = makeUnit(4, ZCOwner.Enemy, 5);
    const state = {
        version: 4, elapsedSeconds: 1, durationSeconds: 300,
        units: [caster, near, far, enemy],
        projectiles: [], combatEvents: [], groundZones: [], statusEffects: [],
        nextCombatEventId: 1,
    } as unknown as ZCSnapshot;
    const statusSystem = new ZCStatusSystem();
    const runtime: ZCSkillRuntimeDefinition = {
        unitId: '68030', skillId: 30702, behaviorKey: 'team_aura',
        trigger: 'none', stateMode: 1, parameters,
    };
    ZCSkillTriggerSystem.tick(state, 0.1, {
        statusSystem,
        runtimeOf: (unit) => (unit.id === caster.id ? runtime : undefined),
        fireBurst: () => undefined,
        cast: () => false,
        distanceScale: 0.3,
    });
    return { statusSystem, near, far, enemy, caster };
}

test('友军光环：半径内同阵营挂上攻击加成，半径外与敌方都不挂', () => {
    const { statusSystem, near, far, enemy } = auraHarness({
        teamAura0Radius: 252, teamAura0AttackPct: 20,
    });
    assert.equal(statusSystem.statModsOf(String(near.id)).attackPct, 20, '半径内友军 +20% 攻击');
    assert.equal(statusSystem.statModsOf(String(far.id)).attackPct, undefined, '半径外不挂');
    assert.equal(statusSystem.statModsOf(String(enemy.id)).attackPct, undefined, '敌方不挂');
    // 半径 252 × 0.3 = 75.6 世界单位：10 在圈内、500 在圈外
    assert.ok(statusSystem.hasDef(teamAuraStatusId({ attackPct: 20 })));
});

test('友军光环：多个槽位互不覆盖（攻 / 守 / 矩阵可以同时挂）', () => {
    const { statusSystem, near } = auraHarness({
        teamAura0Radius: 252, teamAura0AttackPct: 20,
        teamAura1Radius: 252, teamAura1MaxHpPct: 12,
        teamAura2Radius: 252, teamAura2AttackPct: 8, teamAura2MaxHpPct: 8,
    });
    const mods = statusSystem.statModsOf(String(near.id));
    assert.equal(mods.attackPct, 28, '20 + 8 两路攻击光环叠加');
    assert.equal(mods.maxHpPct, 20, '12 + 8 两路生命光环叠加');
});

test('友军光环：一个槽位都没配时整段不执行', () => {
    const { statusSystem, near } = auraHarness({ damageRate: 1.4 });
    assert.deepEqual(statusSystem.statModsOf(String(near.id)), {});
});

// ── 三、副轨扇形的命中状态闸门 ─────────────────────────────────────────────────

function fanHarness(options: { appliesHitStatus: number; statusId?: string }) {
    const source = makeUnit(1, ZCOwner.Player, 0, '68032');
    const target = makeUnit(2, ZCOwner.Enemy, 60, '68028');
    const profile: ZCAttackProfile = {
        skillId: 30708, name: '吉他手普攻', mode: ZCCombatEventType.Projectile,
        projectileSpeed: 500, areaRadius: 0, damageRate: 1,
        empoweredEvery: 0, empoweredSkillId: 30851, secondarySkillId: 30850,
        durationSeconds: 0, waves: 1, legacyEffectKeys: [],
    };
    const secondary: ZCAttackProfile = {
        skillId: 30850, name: '声波扫射', mode: ZCCombatEventType.Area,
        projectileSpeed: 0, areaRadius: 60, damageRate: 0.9,
        empoweredEvery: 0, empoweredSkillId: 0,
        durationSeconds: 0, waves: 1, legacyEffectKeys: [],
    };
    const definition = {
        unitId: '68032', name: '吉他手', maxHp: 600, attack: 120,
        moveSpeed: 0, attackSpeed: 500, attackRange: 500, attackInterval: 1.8,
        attackDuration: 0.667, attackHitTime: 0.345, bodyRadius: 6, spawnSeconds: 0,
        flying: false, canAttackAir: true, hero: false, prefabPath: '', prefabSize: 1,
        attackProfile: profile, secondaryProfile: secondary,
    } as unknown as ZCUnitDefinition;

    const runtime: ZCSkillRuntimeDefinition = {
        unitId: '68032', skillId: 30708, behaviorKey: 'team_aura',
        trigger: 'none', stateMode: 1,
        parameters: {
            secondaryCooldown: 10, secondaryDamageRate: 1.2, secondaryFanDeg: 120,
            secondaryRadiusScale: 0.6, secondaryAppliesHitStatus: options.appliesHitStatus,
        },
        ...(options.statusId ? { statusId: options.statusId } : {}),
    };

    const state = {
        version: 4, elapsedSeconds: 1, durationSeconds: 300,
        units: [source, target], projectiles: [], combatEvents: [], groundZones: [],
        nextCombatEventId: 1,
    } as unknown as ZCSnapshot;

    const applied: Array<{ unitId: number; statusId: string | undefined }> = [];
    const context: IZCAttackResolutionContext = {
        rules: { combatDistanceScale: 0.3, combatDamageMultiplier: 1, unitAttackPerTier: 0 } as IZCAttackResolutionContext['rules'],
        statusSystem: { statModsOf: () => ({}) } as unknown as IZCAttackResolutionContext['statusSystem'],
        geometry: { hexIdAt: () => null } as unknown as IZCAttackResolutionContext['geometry'],
        random: () => 0.99,
        effectiveDefinition: () => definition,
        unitPosition: (unit) => ({ x: unit.freeX, y: unit.freeY }),
        damageUnit: () => null,
        counters: [],
        cards: perOwner(() => new Map()),
        skillRuntime: perOwner(() => new Map()) as IZCAttackResolutionContext['skillRuntime'],
        statPatches: perOwner(() => new Map<string, ZCUnitStatPatch>()),
        deckBonuses: perOwner<ZCDeckBonuses>(() => ({
            activeBonds: [], unitHpMultiplier: 1, unitAttackMultiplier: 1,
            moveSpeedMultiplier: 1, towerAttackMultiplier: 1, incomeBonus: 0,
            spawnIntervalMultiplier: 1,
        })),
        unitById: new Map([[source.id, source], [target.id, target]]),
        currentTarget: () => ({ kind: 'unit', id: target.id, x: target.freeX, y: target.freeY, bodyRadius: 6, cardId: null }) as ZCCombatTarget,
        evaluateLegacySkill: () => ({ buffs: [], hitCount: 0, hasDamageFormula: false, damage: 0 }) as unknown as ReturnType<IZCAttackResolutionContext['evaluateLegacySkill']>,
        applyLegacySelfBuffs: () => [],
        tryExecuteUnit: () => undefined,
        applyHitStatus: (unit, id) => { applied.push({ unitId: unit.id, statusId: id }); },
        applyLegacyBuffs: () => undefined,
        damageWall: () => undefined,
        damageBuilding: () => undefined,
        unitsInRadius: () => [],
        healUnit: () => undefined,
        applyKnockback: () => undefined,
    };
    context.skillRuntime[ZCOwner.Player] = new Map([['68032:30708', runtime]]);

    return {
        cast: () => ZCSkillResolutionSystem.castFanSkill(state, source, context, skillRuntimeForTest(source, context)),
        applied,
    };
}

test('副轨扇形：开了 secondaryAppliesHitStatus 才挂命中状态', () => {
    const on = fanHarness({ appliesHitStatus: 1, statusId: 'slow_wave_l3' });
    assert.equal(on.cast(), true);
    assert.deepEqual(on.applied.map((item) => item.statusId), ['slow_wave_l3'], 'II/III 级声波扫射要挂减速');

    // 关掉闸门：同一张卡另一条技能的 statusId 不会被副轨顺手打出去
    const off = fanHarness({ appliesHitStatus: 0, statusId: 'stun_4' });
    assert.equal(off.cast(), true);
    assert.deepEqual(off.applied, [], '未开闸门时副轨不挂任何状态');
});

// ── 四、behaviorKey 注册 ───────────────────────────────────────────────────────

test('team_aura 已进 SKILL_BEHAVIORS 与运行时注册表', () => {
    const registry = new ZCSkillRuntimeRegistry();
    const runtime = registry.compile({
        legacySkillId: 0, pvpSkillId: 30702, targetUnitId: '68030',
        behaviorKey: 'team_aura', trigger: 'none', stateMode: 1, enabled: true,
    }, []);
    assert.equal(runtime.behaviorKey, 'team_aura');
});
