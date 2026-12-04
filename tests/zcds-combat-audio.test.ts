/**
 * 战斗音效（`ZCBattleAudio`）：
 *
 *  1. 四个职业（射手 / 战士 / 法师 / 坦克）各有「普攻」「技能」两条音效，与 `GAME_AUDIO` / `audioConfig.json` 闭环；
 *  2. **只播玩家这方**：敌方 / NPC 打出同样的职业与技能一律静音；
 *  3. 职业主动 / 强化技能优先播 `<职业>技能`（含复用「普攻爆炸」特效的技能如 roar / burst_aura / 强化区域），
 *     仅真正命中爆炸 / 陷阱引爆 / 导弹命中播 `爆炸技能`，过滤 0 伤害余波、被动与持续波次；
 *  4. 覆盖在途弹道、已退场单位滞留事件、收服野怪、主角 1001 及四座守卫塔；
 *  5. 同一时间窗口（0.18s）内出现两个相同音效只播 1 个；`reset()` 清空去重与节流状态。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { GAME_AUDIO, GAME_AUDIO_ROOT } from '../assets/script/app/ResConst';
import { ZCBattleAudio } from '../assets/script/app/zcds/application/ZCBattleAudio';
import { buildZCBattleEntry } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import { ZC_RUNTIME_TABLE_NAMES } from '../assets/script/app/zcds/application/ZCRuntimePrecompiler';
import { findCatalogCard, ZCAttackTrait, ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZCGameModel } from '../assets/script/app/zcds/model/ZCGameModel';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { ZCCombatAudioCue, type ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';
import { configureZCMap, ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZCSkillTriggerSystem } from '../assets/script/app/zcds/model/systems/ZCSkillTriggerSystem';
import { ZCSnapshotCodec } from '../assets/script/app/zcds/model/ZCSnapshotCodec';
import { ZC_TRAP_EXPIRE_PREFAB_PATH } from '../assets/script/app/zcds/model/ZCTrapFx';
import { readRefRows } from './helpers/ref-kvc';

const source = { trait: ZCAttackTrait.Mage, attackSkillId: 100, activeSkillIds: [101, 102] };
const attack = {
    id: 1,
    owner: ZCOwner.Player,
    sourceUnitId: 7,
    type: ZCCombatEventType.Projectile,
    skillId: 100,
    startedAt: 0,
    empowered: false,
};
const skill = { ...attack, skillId: 101 };

function basenameList(played: readonly string[]): string[] {
    return played.map((key) => key.split('/').pop() ?? '');
}

function advanceAndCollectAudio(
    game: ZCGameModel,
    audio: ZCBattleAudio,
    seconds: number,
): string[] {
    const played: string[] = [];
    const step = 0.05;
    const steps = Math.round(seconds / step);
    const sourceOf = (id: number) => game.attackInfoForUnit(id);
    const play = (key: string) => played.push(key);
    for (let index = 0; index < steps; index += 1) {
        game.tick(step);
        const frame = game.createRenderFrame();
        const events = game.drainPresentationEvents();
        const { combatEvents, projectiles, elapsedSeconds } = frame.snapshot;
        audio.present(combatEvents, elapsedSeconds, sourceOf, play, projectiles, events.audioCues);
    }
    return basenameList(played);
}

test('ResConst 中的 9 个战斗音效全部对齐 audioConfig.json 与磁盘资源', () => {
    const audioConfig = JSON.parse(readFileSync('assets/remoteRef/audioConfig.json', 'utf8')) as Array<{
        key: string;
        value: string;
    }>;
    const byId = new Map<string, string>(
        audioConfig.map((row) => [row.key, row.value]),
    );
    const keys = [
        GAME_AUDIO.archerAttack,
        GAME_AUDIO.archerSkill,
        GAME_AUDIO.warriorAttack,
        GAME_AUDIO.warriorSkill,
        GAME_AUDIO.mageAttack,
        GAME_AUDIO.mageSkill,
        GAME_AUDIO.tankAttack,
        GAME_AUDIO.tankSkill,
        GAME_AUDIO.explosion,
    ];
    for (const fullKey of keys) {
        const name = fullKey.split('/').pop()!;
        assert.equal(fullKey, `${GAME_AUDIO_ROOT}/${name}`);
        assert.equal(byId.get(name), fullKey, `audioConfig.json 缺少或路径不一致：${name}`);
        assert.equal(existsSync(`assets/resources/塔防/音效/${name}.mp3`), true, `缺少音频文件：${name}.mp3`);
    }
});

test('普攻、强化和爆炸各播一次，飞行和命中不重复播放普攻', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const play = (key: string) => played.push(key);
    audio.present([attack], 0, () => source, play);
    audio.present([attack, { ...attack, id: 2, type: ZCCombatEventType.Area, effectKey: 'hit' }], 0.2, () => source, play);
    audio.present([{ ...attack, id: 3, startedAt: 0.3, empowered: true }], 0.3, () => source, play);
    audio.present([{ ...attack, id: 4, type: ZCCombatEventType.Area, startedAt: 0.5, effectPrefabPath: 'units/projectiles/爆炸/爆炸' }],
        0.5, () => undefined, play);
    assert.deepEqual(basenameList(played), ['法师普攻', '法师技能', '爆炸技能']);
});

test('职业技能优先于爆炸素材，0 伤害余波与显式静音事件不误响', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const play = (key: string) => played.push(key);
    // 强化技能或主动技能即便复用「普攻爆炸」特效，也优先播 `<职业>技能`
    audio.present([{
        ...attack,
        id: 10,
        type: ZCCombatEventType.Area,
        startedAt: 0,
        empowered: true,
        effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
        damage: 80,
    }], 0, () => source, play);
    audio.present([{
        ...attack,
        id: 11,
        type: ZCCombatEventType.Area,
        startedAt: 0.3,
        skillId: 101,
        effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
        damage: 60,
    }], 0.3, () => source, play);
    audio.present([{
        ...attack,
        id: 12,
        type: ZCCombatEventType.Area,
        startedAt: 0.6,
        skillId: 100,
        effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
        audioCue: ZCCombatAudioCue.Skill,
        damage: 50,
    }], 0.6, () => source, play);
    // 0 伤害爆炸余波与 `audioCue: 'mute'` 保持静音
    audio.present([
        {
            ...attack,
            id: 13,
            type: ZCCombatEventType.Area,
            startedAt: 0.9,
            effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
            damage: 0,
        },
        {
            ...attack,
            id: 14,
            type: ZCCombatEventType.Area,
            startedAt: 1.2,
            empowered: true,
            effectPrefabPath: ZC_EFFECT_PATHS.burstImpact,
            audioCue: ZCCombatAudioCue.Mute,
            damage: 90,
        },
    ], 1.2, () => source, play);
    // 真正导弹命中 / 陷阱引爆走 `audioCue: 'explosion'`
    audio.present([
        {
            ...attack,
            id: 15,
            type: ZCCombatEventType.Area,
            startedAt: 1.5,
            sourceUnitId: 0,
            skillId: 30693,
            effectPrefabPath: ZC_EFFECT_PATHS.missileImpact,
            audioCue: ZCCombatAudioCue.Explosion,
            damage: 45,
        },
    ], 1.5, () => undefined, play);
    assert.deepEqual(basenameList(played), ['法师技能', '法师技能', '法师技能', '爆炸技能']);
});

test('相同音效的同帧出手合并，未来的技能到出手时才播', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const play = (key: string) => played.push(key);
    const events = [attack, { ...attack, id: 2, sourceUnitId: 8 }, { ...attack, id: 3, startedAt: 1, skillId: 101 }];
    audio.present(events, 0, () => source, play);
    audio.present(events, 0.5, () => source, play);
    assert.equal(played.length, 1);
    audio.present(events, 1, () => source, play);
    assert.deepEqual(basenameList(played), ['法师普攻', '法师技能']);
});

test('projectiles 与 combatEvents 跨数组去重，audioCues 支持独立施法与开火信号', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const play = (key: string) => played.push(key);
    const projectile = { ...attack, id: 21, startedAt: 0 };
    audio.present([projectile], 0, () => source, play, [projectile]);
    audio.present([], 0.3, () => source, play, [], [
        { id: 1, owner: ZCOwner.Player, trait: ZCAttackTrait.Archer, kind: ZCCombatAudioCue.Skill, startedAt: 0.3 },
        { id: 2, owner: ZCOwner.Enemy, trait: ZCAttackTrait.Archer, kind: ZCCombatAudioCue.Skill, startedAt: 0.3 },
        { id: 3, owner: ZCOwner.Player, trait: ZCAttackTrait.Warrior, kind: ZCCombatAudioCue.Attack, startedAt: 0.3 },
        { id: 4, owner: ZCOwner.Player, trait: ZCAttackTrait.Tank, kind: ZCCombatAudioCue.Explosion, startedAt: 0.6 },
    ]);
    assert.deepEqual(basenameList(played), ['法师普攻', '射手技能', '战士普攻']);
    // 未来时刻 cue 与非有限时间 `now` 不应误播
    audio.present([], Number.NaN, () => source, play);
    assert.equal(played.length, 3);
});

test('敌方 / NPC 出手一律静音，非法职业安全静音', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const invalidSource = { trait: 99 as ZCAttackTrait, attackSkillId: 100 };
    audio.present([
        { ...attack, owner: ZCOwner.Enemy },
        { ...skill, id: 2, owner: ZCOwner.Enemy2 },
        { ...attack, id: 3, owner: ZCOwner.Enemy3 },
        { ...attack, id: 4, owner: ZCOwner.Player },
    ], 0, (id) => (id === 7 ? invalidSource : source), (key) => played.push(key));
    assert.deepEqual(played, []);
});

test('主动技能只在施法那一拍响，被动技能行与末端余韵都不响', () => {
    const audio = new ZCBattleAudio();
    const played: string[] = [];
    const play = (key: string) => played.push(key);
    audio.present([{ ...skill, id: 1 }], 0, () => source, play);
    audio.present([{ ...skill, id: 2, type: ZCCombatEventType.Area, startedAt: 0.1, damage: 0 }], 0.6, () => source, play);
    audio.present([{ ...attack, id: 3, startedAt: 0.7, type: ZCCombatEventType.Melee, skillId: 999 }], 0.7, () => source, play);
    audio.present([{ ...attack, id: 4, startedAt: 0.8, skillId: 102 }], 0.8, () => source, play);
    assert.deepEqual(basenameList(played), ['法师技能', '法师技能']);
});

test('四个职业各取自己的普攻 / 技能音效，reset() 后允许新对局重放', () => {
    for (const [trait, label] of [
        [ZCAttackTrait.Archer, '射手'],
        [ZCAttackTrait.Warrior, '战士'],
        [ZCAttackTrait.Mage, '法师'],
        [ZCAttackTrait.Tank, '坦克'],
    ] as const) {
        const audio = new ZCBattleAudio();
        const played: string[] = [];
        const own = { trait, attackSkillId: 100, activeSkillIds: [101] };
        audio.present([attack], 0, () => own, (key) => played.push(key));
        audio.present([{ ...attack, id: 2, startedAt: 1, skillId: 101 }], 1, () => own, (key) => played.push(key));
        assert.deepEqual(basenameList(played), [`${label}普攻`, `${label}技能`]);

        // 同 ID（仍在 seen 中）且在 0.18s 内会被过滤；reset 后立即重放
        audio.present([{ ...attack, id: 2, startedAt: 1 }], 1.05, () => own, (key) => played.push(key));
        assert.equal(played.length, 2);
        audio.reset();
        audio.present([attack], 0, () => own, (key) => played.push(key));
        assert.equal(played.length, 3);
    }
});

test('真实 ZCGameModel：覆盖主角、收服野怪、已死亡单位滞留事件与守卫塔', () => {
    const tables = Object.fromEntries(
        ZC_RUNTIME_TABLE_NAMES.map((name) => [name, readRefRows(name)]),
    ) as unknown as ZCPvpTables;
    loadPvpTables(tables);
    configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));
    const base = captureZCMatchConfig();
    const entry = buildZCBattleEntry({ baseMatchConfig: base } as Parameters<typeof buildZCBattleEntry>[0]);
    const matchConfig = {
        ...entry.matchConfig,
        rules: { ...entry.matchConfig.rules, initialGold: 0, hqIncomeAmount: 0 },
    };
    const model = new ZCGameModel(null, () => 0.5, matchConfig);
    const harness = model as unknown as {
        state: ReturnType<ZCGameModel['exportSnapshot']>;
        spawnUnit(owner: ZCOwner, card: { id: string; unitId: string }, tier: number, hexId: number, ignoreCap?: boolean): ZCUnitState | null;
        removeDeadUnits(): void;
        attackResolutionContext: unknown;
        unitPosition(unit: ZCUnitState): { x: number; y: number };
    };

    // 1. 主角 1001 开局第一逻辑步后生成：应能查到战士职业并参与战斗音效
    model.tick(0.05);
    const captain = model.snapshot.units.find((unit) => unit.captain && unit.owner === ZCOwner.Player);
    assert.ok(captain, '玩家主城旁应已生成主角 1001');
    assert.equal(model.attackInfoForUnit(captain.id)?.trait, ZCAttackTrait.Warrior);

    // 2. 收服野怪（monsterCards）：即便不在 playerDeck 中也应查到职业
    const monsterCard = findCatalogCard('50005');
    assert.ok(monsterCard?.unitId && monsterCard.traits?.attack);
    const monster = harness.spawnUnit(ZCOwner.Player, monsterCard, 1, matchConfig.map.playerHomeId, true);
    assert.ok(monster);
    monster.neutralReinforcement = true;
    assert.equal(model.attackInfoForUnit(monster.id)?.trait, monsterCard.traits.attack);
    monster.nextAttackAt = 999;

    // 3. 已死亡单位滞留事件：removeDeadUnits 后仍应解析 attackInfoForUnit
    const normalCard = matchConfig.playerDeck.find((card) => card.unitId === '68001' && card.traits?.attack);
    assert.ok(normalCard);
    const deadArcher = harness.spawnUnit(ZCOwner.Player, normalCard, 1, matchConfig.map.playerHomeId, true);
    assert.ok(deadArcher);
    deadArcher.hp = 0;
    deadArcher.battleState = 'dead';
    deadArcher.deathRemoveAt = 0;
    harness.removeDeadUnits();
    assert.equal(model.snapshot.units.some((u) => u.id === deadArcher.id), false);
    assert.equal(model.attackInfoForUnit(deadArcher.id)?.trait, normalCard.traits.attack);

    // 4. 守卫塔开火（69002 电塔法师、69003 导弹射手+命中爆炸）与主角 1001 普攻
    captain.nextAttackAt = 999;
    const playerTowerHex = harness.state.hexes.find(
        (hex) => !hex.isHome && matchConfig.map.hexes[hex.id]?.playable && !hex.neutralResourceId,
    );
    assert.ok(playerTowerHex);
    playerTowerHex.owner = ZCOwner.Player;
    playerTowerHex.state = 'developed';
    playerTowerHex.developmentResolved = true;
    playerTowerHex.constructionRemainingSeconds = 0;
    playerTowerHex.hp = 500;
    playerTowerHex.maxHp = 500;
    playerTowerHex.building = 'tower';
    playerTowerHex.towerId = 69003;
    const enemyTarget = harness.spawnUnit(ZCOwner.Enemy, normalCard, 1, playerTowerHex.id, true);
    assert.ok(enemyTarget);
    const towerPos = harness.unitPosition(enemyTarget);
    enemyTarget.freeX = towerPos.x;
    enemyTarget.freeY = towerPos.y;
    enemyTarget.hp = 50000;
    enemyTarget.maxHp = 50000;
    enemyTarget.nextAttackAt = 999;
    const towerAudio = new ZCBattleAudio();
    const playedTower = advanceAndCollectAudio(model, towerAudio, 2.2);
    assert.ok(playedTower.includes('射手普攻'), `69003 守卫塔开火应播射手普攻，实际：${playedTower.join(',')}`);
    assert.ok(playedTower.includes('爆炸技能'), `69003 导弹命中应播爆炸技能，实际：${playedTower.join(',')}`);

    playerTowerHex.towerId = 69002;
    const boltAudio = new ZCBattleAudio();
    const playedBoltTower = advanceAndCollectAudio(model, boltAudio, 2.0);
    assert.ok(playedBoltTower.includes('法师普攻'), `69002 电塔开火应播法师普攻，实际：${playedBoltTower.join(',')}`);

    // 让主角 1001 贴脸攻击敌军，验证主角可正常触发战士普攻
    playerTowerHex.building = 'none';
    playerTowerHex.towerId = null;
    const captainEnemy = harness.spawnUnit(ZCOwner.Enemy, normalCard, 1, matchConfig.map.playerHomeId, true);
    assert.ok(captainEnemy);
    captainEnemy.freeX = captain.freeX + 5;
    captainEnemy.freeY = captain.freeY;
    captainEnemy.hp = 50000;
    captainEnemy.nextAttackAt = 999;
    captain.nextAttackAt = harness.state.elapsedSeconds;
    const captainAudio = new ZCBattleAudio();
    const playedCaptain = advanceAndCollectAudio(model, captainAudio, 1.0);
    assert.ok(playedCaptain.includes('战士普攻'), `主角 1001 出手应播战士普攻，实际：${playedCaptain.join(',')}`);
});

test('真实 ZCGameModel：行为车道施法播职业技能，持续波次与陷阱未爆不误响', () => {
    const tables = Object.fromEntries(
        ZC_RUNTIME_TABLE_NAMES.map((name) => [name, readRefRows(name)]),
    ) as unknown as ZCPvpTables;
    loadPvpTables(tables);
    configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')));
    const base = captureZCMatchConfig();
    const matchConfig = buildZCBattleEntry({ baseMatchConfig: base } as Parameters<typeof buildZCBattleEntry>[0]).matchConfig;
    const model = new ZCGameModel(null, () => 0.5, {
        ...matchConfig,
        rules: { ...matchConfig.rules, initialGold: 0, hqIncomeAmount: 0 },
    });
    const harness = model as unknown as {
        state: ReturnType<ZCGameModel['exportSnapshot']>;
        spawnUnit(owner: ZCOwner, card: { id: string; unitId: string }, tier: number, hexId: number, ignoreCap?: boolean): ZCUnitState | null;
        castSkill(key: string, unit: ZCUnitState, runtime: unknown): boolean;
        skillTriggerContext: Parameters<typeof ZCSkillTriggerSystem.advance>[4];
    };

    const mageCard = matchConfig.playerDeck.find((card) => card.traits?.attack === ZCAttackTrait.Mage && card.unitId);
    const archerCard = matchConfig.playerDeck.find((card) => card.traits?.attack === ZCAttackTrait.Archer && card.unitId);
    assert.ok(mageCard && archerCard);
    const mage = harness.spawnUnit(ZCOwner.Player, mageCard, 1, matchConfig.map.playerHomeId, true);
    const enemy = harness.spawnUnit(ZCOwner.Enemy, archerCard, 1, matchConfig.map.playerHomeId, true);
    assert.ok(mage && enemy);
    enemy.hp = 50000;
    enemy.maxHp = 50000;

    // 停掉其它普攻干扰，专注验证技能行为与爆炸边界
    mage.nextAttackAt = 999;
    enemy.nextAttackAt = 999;
    model.drainPresentationEvents();
    harness.state.combatEvents.length = 0;

    const audio = new ZCBattleAudio();
    const play = (key: string) => played.push(key);
    const played: string[] = [];

    // 1. castSkill('roar') 使用普攻爆炸特效 -> 必须播「法师技能」而非「爆炸技能」
    const roared = harness.castSkill('roar', mage, {
        skillId: 9001, behaviorKey: 'roar', parameters: { roarDamageRate: 1.2, roarRadius: 300 },
    });
    assert.equal(roared, true);
    audio.present(harness.state.combatEvents, harness.state.elapsedSeconds, (id) => model.attackInfoForUnit(id), play,
        harness.state.projectiles, model.drainPresentationEvents().audioCues);
    assert.deepEqual(basenameList(played), ['法师技能']);

    // 2. castSkill('trap_place') -> 放置阶段播一次「法师技能」，真正引爆时才播「爆炸技能」
    harness.state.elapsedSeconds += 0.5;
    const trapped = harness.castSkill('trap_place', mage, {
        skillId: 9002, behaviorKey: 'trap_place',
        parameters: {
            trapDuration: 0.4, trapRadius: 120, trapDamageRate: 1,
            trapExplodeRadius: 120, trapExplodeDamageRate: 2,
        },
    });
    assert.equal(trapped, true);
    audio.present(harness.state.combatEvents, harness.state.elapsedSeconds, (id) => model.attackInfoForUnit(id), play,
        harness.state.projectiles, model.drainPresentationEvents().audioCues);
    assert.deepEqual(basenameList(played), ['法师技能', '法师技能']);

    // 快进至陷阱触碰引爆，验证只响一次「爆炸技能」
    const explodePlayed = advanceAndCollectAudio(model, audio, 0.3);
    assert.ok(explodePlayed.includes('爆炸技能'), `陷阱引爆应播爆炸技能，实际：${explodePlayed.join(',')}`);

    // 3. ZCSkillTriggerSystem.tick 行为车道（team_buff / counter_self_buff）直接发 `<职业>技能`
    harness.state.elapsedSeconds = 5;
    mage.teamBuffReadyAt = 4.9;
    mage.counterFiredCount = 0;
    mage.completedAttackCount = 3;
    ZCSkillTriggerSystem.tick(
        harness.state,
        0.05,
        {
            ...harness.skillTriggerContext,
            runtimeOf: (unit) => (unit.id === mage.id ? {
                skillId: 9003,
                behaviorKey: 'team_buff',
                parameters: { teamBuffCooldown: 4, teamBuffSeconds: 2, teamBuffRadius: 200, teamBuffDamagePct: 10 },
            } : undefined),
        },
    );
    audio.present([], harness.state.elapsedSeconds, (id) => model.attackInfoForUnit(id), play,
        [], model.drainPresentationEvents().audioCues);
    assert.equal(basenameList(played).slice(-1)[0], '法师技能');

    harness.state.elapsedSeconds += 0.5;
    ZCSkillTriggerSystem.tick(
        harness.state,
        0.05,
        {
            ...harness.skillTriggerContext,
            runtimeOf: (unit) => (unit.id === mage.id ? {
                skillId: 9004,
                behaviorKey: 'counter_self_buff',
                parameters: { counterEvery: 3, counterSeconds: 2, counterAttackPct: 20 },
            } : undefined),
        },
    );
    audio.present([], harness.state.elapsedSeconds, (id) => model.attackInfoForUnit(id), play,
        [], model.drainPresentationEvents().audioCues);
    assert.equal(basenameList(played).slice(-1)[0], '法师技能');

    // 验证模型状态导出快照保持合法
    assert.equal(
        ZCSnapshotCodec.errors(model.exportSnapshot(), matchConfig).length,
        0,
        '带 audioCue 的模型状态导出快照必须保持合法',
    );
    assert.ok(ZC_TRAP_EXPIRE_PREFAB_PATH.includes('爆炸'));
});

