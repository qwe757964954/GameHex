import { ZCCombatEventType } from '../assets/script/app/generated/refGen/ZCConfigEnums';
import { towerSpriteOf } from '../assets/script/app/tower/TowerModel';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configureZCMap } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZC_SKILL_BEHAVIOR_KEYS, ZC_SKILL_BEHAVIORS } from '../assets/script/app/zcds/model/ZCSkillBehaviors';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { compileZCCombatBuild, getZCModifierCatalogs, parseZCModifierCatalogs, selectZCSkillPlans } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import type { ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { compileZCMatchRuntime } from '../assets/script/app/zcds/model/ZCMatchRuntimeCompiler';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { assetPath } from './helpers/asset-paths';
import { withoutLineupCrit } from './helpers/lineup-crit';

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function prepare() {
    const names = [
        'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
        'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
        'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan',
    ];
    loadPvpTables(Object.fromEntries(names.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));
    return captureZCMatchConfig();
}

function startSkillDuel(config: ReturnType<typeof prepare>, playerId: string, distance: number,
    skillState: Partial<ZCUnitState>, lockedEnemyDistance?: number) {
    const random = () => 0.25;
    const initial = ZCGameModel.createInitialState(random, config);
    const makeUnit = (id: number, owner: 'player' | 'enemy', unitId: string, x: number): ZCUnitState => ({
        id, owner, unitId, cardId: config.playerDeck.find(card => card.unitId === unitId).id,
        tier: 1, sourceHexId: owner === 'player' ? config.map.playerHomeId : config.map.enemyHomeId,
        targetHexId: null, progress: 0, hp: 10000, maxHp: 10000, battleState: 'idle', stateTime: 0,
        targetUnitId: owner === 'player' ? 2 : 1, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 999, waitUntil: 999, attackHitDone: false, hatredUnitId: null, hatredUntil: 0,
        facingRadians: 0, deathRemoveAt: 0, marchAngle: null, completedAttackCount: 0, freeX: x, freeY: 0,
    });
    initial.units = [
        { ...makeUnit(1, 'player', playerId, 0), ...skillState },
        makeUnit(2, 'enemy', '68021', distance),
    ];
    if (lockedEnemyDistance !== undefined) initial.units.push(makeUnit(3, 'enemy', '68021', lockedEnemyDistance));
    initial.nextUnitId = initial.units.length + 1;
    return new ZCGameModel(initial, random, config);
}

test('battle model casts the cactus aura beyond attack range and waits outside its shape', () => {
    const config = prepare();
    const unitId = '68021';
    const player = compileZCCombatBuild({ unitId, heroLevel: 36 }, config.units);
    const match = captureZCMatchConfig({ ...config, modifiers: { player },
        rules: { ...config.rules, combatDistanceScale: 1 } });
    const withinAura = startSkillDuel(match, unitId, 90, { auraReadyAt: 0 });
    withinAura.tick(0.1);
    assert.equal(withinAura.snapshot.groundZones.length, 1);
    assert.equal(withinAura.snapshot.groundZones[0].radius, 120);
    assert.ok(withinAura.snapshot.units[0].auraReadyAt > 12);

    const outsideAura = startSkillDuel(match, unitId, 240, { auraReadyAt: 0 });
    outsideAura.tick(0.1);
    assert.equal(outsideAura.snapshot.groundZones.length, 0);
    assert.equal(outsideAura.snapshot.units[0].auraReadyAt, 0);
});

test('bolt strike commits cooldown and announces only after resolution succeeds', () => {
    const config = prepare();
    const unitId = '68016';
    const player = compileZCCombatBuild({ unitId, heroLevel: 36 }, config.units);
    const match = captureZCMatchConfig({ ...config, modifiers: { player },
        rules: { ...config.rules, combatDistanceScale: 1 } });
    const outOfRange = startSkillDuel(match, unitId, 150, { boltReadyAt: 0 });
    outOfRange.tick(0.1);
    assert.equal(outOfRange.snapshot.units[0].boltReadyAt, 0);
    assert.equal(outOfRange.createRenderFrame().skillAnnounces.length, 0);

    const invalidPlayer = player.map(loadout => ({
        ...loadout,
        skillPlans: loadout.skillPlans.map(plan => plan.behaviorKey === 'bolt_strike'
            ? { ...plan, skillParams: { ...plan.skillParams, boltCount: 0 } } : plan),
    }));
    const invalid = startSkillDuel(captureZCMatchConfig({ ...match, modifiers: { player: invalidPlayer } }),
        unitId, 50, { boltReadyAt: 0 });
    invalid.tick(0.1);
    assert.equal(invalid.snapshot.units[0].boltReadyAt, 0);
    assert.equal(invalid.createRenderFrame().skillAnnounces.length, 0);

    const ready = startSkillDuel(match, unitId, 50, { boltReadyAt: 0, targetUnitId: 3 }, 60);
    ready.tick(0.1);
    const { skillAnnounces } = ready.createRenderFrame();
    assert.equal(skillAnnounces.length, 1);
    assert.match(skillAnnounces[0].skillName, /\u4e94\u96f7/);
    assert.ok(ready.snapshot.units[0].boltReadyAt > 12);
    assert.equal(ready.snapshot.units[0].targetUnitId, 3);
    assert.ok(ready.snapshot.combatEvents.some(event => event.sourceUnitId === 1 && event.targetUnitId === 2));
    ready.tick(0.1);
    assert.equal(ready.createRenderFrame().skillAnnounces.length, 1);
});

test('missile skill uses the actual hero level in a match build', () => {
    const config = prepare();
    const unitId = '68010';
    const chainId = 101003;
    const tiers = getZCModifierCatalogs().adapters.skillPlans
        .filter(row => row.enabled && row.unitId === unitId && row.skillChainId === chainId);
    assert.equal(tiers.length, 3);
    const firstUnlock = Math.min(...tiers.map(row => row.unlockHeroLevel));
    const runtimeAt = (heroLevel: number) => {
        const player = compileZCCombatBuild({ unitId, heroLevel }, config.units);
        const runtime = compileZCMatchRuntime(captureZCMatchConfig({ ...config, modifiers: { player } }));
        const profile = runtime.effectiveDefinitions.player.get(unitId).attackProfile;
        return runtime.skillRuntime.player.get(`${unitId}:${profile.skillId}`);
    };
    assert.equal(runtimeAt(1)?.parameters.strikeCooldown, undefined);
    assert.equal(runtimeAt(firstUnlock - 1)?.parameters.strikeCooldown, undefined);
    assert.equal(runtimeAt(firstUnlock).parameters.strikeCooldown, tiers.find(row => row.unlockHeroLevel === firstUnlock).skillParams.strikeCooldown);
});

test('a parameter-only combo keeps damage scaling before the first active skill unlocks', () => {
    const config = prepare();
    const unitId = '68005';
    const player = compileZCCombatBuild({ unitId, heroLevel: 2 }, config.units);
    const runtime = compileZCMatchRuntime(captureZCMatchConfig({ ...config, modifiers: { player } }));
    const profile = runtime.effectiveDefinitions.player.get(unitId).attackProfile;
    assert.equal(runtime.unitStatPatches.player.get(unitId).multiHitFlat, 1);
    const { parameters } = runtime.skillRuntime.player.get(`${unitId}:${profile.skillId}`);
    assert.equal(parameters.comboDamage, 60);
    assert.equal(parameters.comboFalloff, 0.4);
});

test('runtime parameter conflicts identify both skill chains', () => {
    const config = prepare();
    const unitId = '68005';
    const player = compileZCCombatBuild({ unitId, heroLevel: 2 }, config.units).map(loadout => ({
        ...loadout,
        skillPlans: loadout.skillPlans.flatMap(plan => plan.skillChainId === 100501
            ? [plan, { ...plan, skillChainId: 990005, skillParams: { comboDamage: 80 } }]
            : [plan]),
    }));
    assert.throws(() => compileZCMatchRuntime(captureZCMatchConfig({ ...config, modifiers: { player } })),
        /68005:30707 parameter comboDamage: skill chains 100501 and 990005 conflict/);
});

test('existing splash chain precedence does not depend on table row order', () => {
    const config = prepare();
    const unitId = '68016';
    const loadouts = compileZCCombatBuild({ unitId, heroLevel: 36 }, config.units);
    for (const player of [loadouts, loadouts.map(loadout => ({
        ...loadout, skillPlans: [...loadout.skillPlans].reverse(),
    }))]) {
        const runtime = compileZCMatchRuntime(captureZCMatchConfig({ ...config, modifiers: { player } }));
        const { parameters } = runtime.skillRuntime.player.get('68016:30231');
        assert.equal(parameters.splashDamageRate, 0.38);
        assert.equal(parameters.splashRadius, 55);
        assert.ok(runtime.effectiveDefinitions.player.get(unitId).attack > config.units.find(unit => unit.unitId === unitId).attack);
    }
});

test('an active self-cast survives a round trip through the battle snapshot', () => {
    const config = prepare();
    const unitId = '68007';
    const player = compileZCCombatBuild({ unitId, heroLevel: 36 }, config.units);
    const match = captureZCMatchConfig({ ...config, modifiers: { player } });
    const random = () => 0.25;
    const initial = ZCGameModel.createInitialState(random, match);
    initial.units = [{
        id: 1, owner: 'player', unitId, cardId: match.playerDeck.find(card => card.unitId === unitId).id,
        tier: 1, sourceHexId: match.map.playerHomeId, targetHexId: null, progress: 0,
        hp: 1000, maxHp: 1000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 999, waitUntil: 999, attackHitDone: false, hatredUnitId: null, hatredUntil: 0,
        facingRadians: 0, deathRemoveAt: 0, marchAngle: null, completedAttackCount: 0, selfCastReadyAt: 0,
    }];
    initial.nextUnitId = 2;
    const model = new ZCGameModel(initial, random, match);
    model.advance(0.1);
    const snapshot = model.exportSnapshot();
    const instance = snapshot.statusEffects.units[0].instances[0];
    assert.match(instance.defId, /^__selfcast:/);
    assert.ok(instance.remainingSeconds > 0);
    const def = snapshot.statusEffects.runtimeDefinitions.find(item => item.id === instance.defId);
    assert.ok(def.statMods.damageRatePct > 0);

    const restored = new ZCGameModel(snapshot, random, match);
    assert.deepEqual(restored.exportSnapshot().statusEffects, snapshot.statusEffects);
    model.advance(0.5);
    restored.advance(0.5);
    assert.deepEqual(restored.exportSnapshot().statusEffects, model.exportSnapshot().statusEffects);

    delete snapshot.statusEffects.runtimeDefinitions;
    const legacy = new ZCGameModel(snapshot, random, match).exportSnapshot().statusEffects;
    assert.deepEqual(legacy.units, snapshot.statusEffects.units);
    assert.deepEqual(legacy.runtimeDefinitions[0].statMods, def.statMods);
});

test('四座守卫塔的技能档位和塔身素材从运行表读取', () => {
    prepare();
    const catalogs = getZCModifierCatalogs();
    const skills = readRows('pvpSkill');
    const guards = readRows('towerDefence');
    const towers = [
        { id: 69001, skillId: 30691, stat: 'maxHp', level: 60, values: [0.20] },
        { id: 69002, skillId: 30692, stat: 'attack', level: 70, values: [0.025, 0.025, 0.025, 0.025] },
        { id: 69003, skillId: 30693, stat: 'attack', level: 60, values: [0.18] },
        { id: 69004, skillId: 30694, stat: 'damageRate', level: 60, values: [0.12] },
    ];
    for (const tower of towers) {
        assert.deepEqual(selectZCSkillPlans(String(tower.id), 9, catalogs), []);
        const selected = selectZCSkillPlans(String(tower.id), tower.level, catalogs);
        assert.deepEqual(selected.map(row => [row.statId, row.value]), tower.values.map(value => [tower.stat, value]));
        assert.ok(selected.every(row => row.pvpSkillId === tower.skillId && !row.behaviorKey));
        assert.equal(skills.find(row => row.skillId === tower.skillId)?.mode,
            tower.id === 69002 ? ZCCombatEventType.Melee : ZCCombatEventType.Projectile);
        const guard = guards.find(row => row.id === tower.id);
        assert.ok(guard);
        const sprite = towerSpriteOf({ id: Number(guard.id), towerSprite: guard.towerSprite as string | undefined });
        assert.equal(sprite, `tower-${tower.id}`);
        const meta = JSON.parse(readFileSync(`assets/resources/image/buildings/${sprite}.png.meta`, 'utf8'));
        assert.ok(Object.values(meta.subMetas).some(sub => (sub as { importer: string }).importer === 'sprite-frame'));
    }
});

test('技能 Range / All 通过现有参数袋编译，非法枚举在配置边界报错', () => {
    const config = prepare();
    const row = {
        enabled: 1, modifierId: 99000003, unitId: '68001', skillChainId: 100101, skillLevel: 1,
        unlockHeroLevel: 1, progressionMode: 1, pvpSkillId: 30701,
        skillParamJson: '{"secondaryTargetMode":1,"strikeTargetMode":2}',
    };
    const catalogs = parseZCModifierCatalogs([], [], { pvpSkillPlan: [row] });
    const selected = selectZCSkillPlans('68001', 1, catalogs);
    assert.deepEqual(selected[0].skillParams, { secondaryTargetMode: 1, strikeTargetMode: 2 });
    assert.ok(compileZCCombatBuild({ unitId: '68001', heroLevel: 1 }, config.units, catalogs).length > 0);
    for (const value of [0, 3, -1, 1.5]) {
        assert.throws(() => parseZCModifierCatalogs([], [], {
            pvpSkillPlan: [{ ...row, skillParamJson: JSON.stringify({ secondaryTargetMode: value }) }],
        }), /Range\(1\).*All\(2\)/);
    }
});

test('behaviorKey 白名单单一真源：注册表全部键可通过 schema 校验，未注册键在配置边界报错', () => {
    const base = {
        enabled: 1, unitId: '68001', skillChainId: 100101, skillLevel: 1,
        unlockHeroLevel: 1, progressionMode: 1, pvpSkillId: 30701,
    };
    let index = 0;
    for (const key of ZC_SKILL_BEHAVIOR_KEYS) {
        index += 1;
        parseZCModifierCatalogs([], [], { pvpSkillPlan: [{ ...base, modifierId: 99010000 + index, behaviorKey: key }] });
    }
    assert.equal(ZC_SKILL_BEHAVIOR_KEYS.size, ZC_SKILL_BEHAVIORS.length, '键集合与注册表条目一一对应');
    assert.throws(
        () => parseZCModifierCatalogs([], [], {
            pvpSkillPlan: [{ ...base, modifierId: 99019999, behaviorKey: 'not_a_behavior' }],
        }),
        /未注册 behaviorKey：not_a_behavior/,
    );
});

test('英雄等级自动选择 accumulate/replace 技能升级档并编译被动属性', () => {
    const config = prepare();
    const catalogs = getZCModifierCatalogs();
    const selected = withoutLineupCrit(selectZCSkillPlans('68001', 30, catalogs));
    //  100101「超视孢子」自 2026-11-16 起改成 `replace` 三档递进 14/18/24%：
    //  只取命中的最高档（91001013）。此前是 accumulate 三档同值 10%，会一次性选中三行。
    //  解锁等级自 2026-11-17 统一为「技能1 2/10/22、技能2 3/16/26、技能3 5/18/27、
    //  技能4 7/24/36」⇒ 要三条成长技能全到 III 档需 ≥27 级（100104 的 III 要 36，
    //  所以它停在 II）。这里取 30 级，正是「四格同时接近满档」的典型档位。
    assert.deepEqual(selected.map((row) => row.modifierId), [
        91001013,
        91001023,
        91001033,
        91001042,
    ]);
    const currentSkillId = config.units.find((item) => item.unitId === '68001')?.attackProfile?.skillId;
    assert.ok(currentSkillId);
    assert.ok(selected.every((row) => row.pvpSkillId === currentSkillId));

    const loadouts = compileZCCombatBuild({
        unitId: '68001', heroLevel: 30, generalStar: { generalId: 68001, star: 1 },
    }, config.units, catalogs);
    const plan = loadouts.find((loadout) => loadout.sourceKey.startsWith('skillPlan:'));
    assert.ok(plan);
    assert.equal(plan.typedModifiers.filter((item) => item.statId === 'attackRange').length, 1);
    //  100103 自 2026-11-17 起是「异种猎杀协议」（对蘑菇阵营增伤 + 暴击率 6%），不再加攻击，
    //  也不再挂 `hunger_slow_*` 减速状态 ⇒ 攻击只剩 100102 的那一条。
    assert.deepEqual(
        plan.typedModifiers.filter((item) => item.statId === 'attack').map((item) => item.value),
        [0.12],
    );
    assert.deepEqual(
        plan.typedModifiers.filter((item) => item.statId === 'counterCamp2').map((item) => item.value),
        [13],
        '对蘑菇阵营（ZC_CAMP_TRAITS 第 2 位）+13%',
    );
    assert.deepEqual(
        plan.typedModifiers.filter((item) => item.statId === 'critRate').map((item) => item.value),
        [6],
    );
    //  换机制时旧状态必须一起摘掉：100103 以前挂 `hunger_slow_l3`（命中减速 2 秒），
    //  现在是纯数值被动，行上不该再有 statusId。`pvpStatus` 表里那条定义还在（别硬删），
    //  所以这里断言的是「计划行不再引用它」，不是「表里没有它」。
    assert.equal(selected.find((row) => row.skillChainId === 100103)?.statusId, undefined);
});

test('未达到解锁等级时不提前下发技能计划', () => {
    prepare();
    //  68001 的技能链首档（100101）2026-11-26 起要 2 级（设计案口径 2/10/22）；
    //  「全队暴击伤害增幅」（109001）从 1 级起就按级累加，不属这条用例的语义，先剔掉。
    assert.deepEqual(withoutLineupCrit(selectZCSkillPlans('68001', 1)), []);
});

test('首档要解锁等级，未到等级不下发；到档才逐格推进', () => {
    prepare();
    const catalogs = getZCModifierCatalogs();
    // 解锁等级按设计案（2026-11-26）统一后，101301（槽 1）首档要 2 级、101302（槽 2）首档要 3 级，
    // 全表已经没有 unlock=0 的技能档 ⇒ 1 级一个技能都拿不到。
    assert.deepEqual(withoutLineupCrit(selectZCSkillPlans('68013', 1, catalogs)).map((row) => row.modifierId), []);
    // 14 级：101301 够 II 档（10），101302 还停在 L1（它的 II 档要 16），
    // 101303「孢爆箭」首档 5 级、II 档 18 ⇒ 停在 L1（2026-11-17 第 12 批落地）；
    // 101304「连射导弹」首档 7 级、II 档 24 ⇒ 也停在 L1（2026-11-18 第 16 批落地，
    // 它此前只有 K 表占位行，本批才进 J 表 ⇒ 这张期望表必须同步多一格）。
    assert.deepEqual(withoutLineupCrit(selectZCSkillPlans('68013', 14, catalogs)).map((row) => row.modifierId), [
        94013012, 94013021, 94013031, 94013041,
    ]);
    // 16 级：101302 也进 II 档（101304 仍停在 L1，它的 II 档要 24）。
    assert.deepEqual(withoutLineupCrit(selectZCSkillPlans('68013', 16, catalogs)).map((row) => row.modifierId), [
        94013012, 94013022, 94013031, 94013041,
    ]);
});


test('skillParamJson 的 mix.<statId> 编译成第二条单位属性（同条混搭）', () => {
    const config = prepare();
    const catalogs = parseZCModifierCatalogs([], [], {
        pvpSkillPlan: [{
            enabled: 1, modifierId: 99000001, unitId: '68001', skillChainId: 100101, skillLevel: 1,
            unlockHeroLevel: 1, progressionMode: 1, pvpSkillId: 30701,
            statId: 'attack', operation: 2, value: 0.14,
            skillParamJson: '{"mix.critRate.add":4,"mix.maxHp.addRate":0.06}',
        }],
    });
    const loadouts = compileZCCombatBuild({ unitId: '68001', heroLevel: 1 }, config.units, catalogs);
    const plan = loadouts.find((loadout) => loadout.sourceKey.startsWith('skillPlan:'));
    assert.ok(plan);
    const mixed = new Map(plan.typedModifiers
        .filter((item) => item.sourceId === 99000001)
        .map((item) => [item.statId, item]));
    assert.equal(mixed.get('attack')?.value, 0.14, '主属性仍走 statId 那一格');
    assert.equal(mixed.get('critRate')?.operation, 1, 'mix.<statId> 缺省 add');
    assert.equal(mixed.get('critRate')?.value, 4);
    assert.equal(mixed.get('maxHp')?.operation, 2);
    assert.equal(mixed.get('maxHp')?.value, 0.06);
});

test('mix 键写错 statId 时直接抛错，不静默忽略', () => {
    const config = prepare();
    assert.throws(() => {
        const catalogs = parseZCModifierCatalogs([], [], {
            pvpSkillPlan: [{
                enabled: 1, modifierId: 99000002, unitId: '68001', skillChainId: 100101, skillLevel: 1,
                unlockHeroLevel: 1, progressionMode: 1, pvpSkillId: 30701,
                skillParamJson: '{"mix.attackPct":10}',
            }],
        });
        compileZCCombatBuild({ unitId: '68001', heroLevel: 1 }, config.units, catalogs);
    }, /混搭/);
});

//  ── 武将技解锁门控（2026-11-19） ─────────────────────────────────────────────
//  用户口径：「所有的卡牌角色没有达到技能解锁以前，都不能释放技能」。
//  施放与否只看基表 `pvpSkill.empoweredEvery` / `empoweredSkillId`，与等级完全无关；
//  「几级解锁」只写在 `pvpSkillPlan` 上 ⇒ 没解锁的技能照样放，缺的只是参数。
//  规则：主链（`100000~109999`）里只要还有一条没解锁，这个单位的强化那一击就不许放。
//  实测依据：每卡最后一条主链是 `100x04`（解锁 7/24/36），它的参数正是那个武将技的行为参数。

/** 主链 id 区间，与 `ZCModifierRuntime.ZC_MAIN_CHAIN_*` 同口径 —— 这里从原始表独立算一遍。 */
function mainChainRows(unitId: string): Array<Record<string, unknown>> {
    return readRows('pvpSkillPlan').filter((row) => {
        const chainId = Number(row.skillChainId);
        return String(row.unitId) === unitId && Number(row.enabled) === 1
            && chainId >= 100000 && chainId < 110000;
    });
}

test('武将技解锁门控：全表每张卡的「强化那一击」都按主链解锁情况开关', () => {
    const config = prepare();
    const catalogs = getZCModifierCatalogs();
    const units = new Set(config.units.map((unit) => unit.unitId));
    const cards = readRows('pvpCard').filter((row) => Number(row.enabled) === 1 && units.has(String(row.id)));
    assert.ok(cards.length > 20, `样本太少（${cards.length} 张），先确认配表加载成功`);

    let checked = 0;
    for (const card of cards) {
        const unitId = String(card.id);
        const rows = mainChainRows(unitId);
        if (!rows.length) continue;
        for (const level of [1, 3, 6, 9, 12, 24, 36, 50]) {
            const loadout = compileZCCombatBuild({ unitId, heroLevel: level }, config.units, catalogs)
                .find((item) => item.empoweredBagKey);
            if (!loadout) continue;
            //  `replace` 模式按「链里最高已解锁档」生效 ⇒ 一条链只看它**最低**那档的解锁等级。
            //  按行比会把 `100101@22` 当成「22 级才解锁」，误判 12 级也该锁。
            const firstUnlock = new Map<number, number>();
            for (const row of rows) {
                const chainId = Number(row.skillChainId);
                const unlock = Number(row.unlockHeroLevel);
                const current = firstUnlock.get(chainId);
                if (current === undefined || unlock < current) firstUnlock.set(chainId, unlock);
            }
            const expected = [...firstUnlock.values()].some((unlock) => unlock > level);
            assert.equal(
                loadout.empoweredLocked === true, expected,
                `${unitId} @Lv${level}：` + [...firstUnlock].map(([id, unlock]) => `${id}@${unlock}`).join(' '),
            );
            checked += 1;
        }
    }
    assert.ok(checked > 100, `只验到 ${checked} 个组合，覆盖面不够`);
});

test('武将技解锁门控：椰蛋战士 12 级前锁、12 级起放；雷蕉同一条规则', () => {
    const config = prepare();
    const catalogs = getZCModifierCatalogs();
    const lockedAt = (unitId: string, heroLevel: number): boolean => compileZCCombatBuild(
        { unitId, heroLevel }, config.units, catalogs,
    ).find((item) => item.empoweredBagKey)?.empoweredLocked === true;

    //  68005 椰蛋战士：暴风 100504 是 7 / 24 / 36 ⇒ 7 级前锁。
    assert.equal(lockedAt('68005', 6), true, '6 级不该放暴风');
    assert.equal(lockedAt('68005', 7), false, '7 级解锁暴风');
    //  门控挂在该单位的普攻袋上（不是随便一条链的袋）。
    const bagKey = compileZCCombatBuild({ unitId: '68005', heroLevel: 8 }, config.units, catalogs)
        .find((item) => item.empoweredBagKey)?.empoweredBagKey;
    assert.equal(bagKey, '68005:30707', '门控写进椰蛋战士普攻袋');

    //  68022 雷蕉：主链 102201(2) / 102202(3) / 102203(5) / 102204(7) ⇒ 7 级起才放武将技。
    assert.equal(lockedAt('68022', 6), true, '6 级不该放武将技');
    assert.equal(lockedAt('68022', 7), false, '7 级起放');
});
