import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
    buildTerritoryCampaign,
    readTerritoryIdleRewardMaxHours,
    readTerritoryLevelAutoStart,
    TERRITORY_LEVEL_AUTO_START_FALLBACK,
} from '../assets/script/app/territory/model/TerritoryCampaignConfig';

function rows(name: string): any[] {
    const file = new URL(`../assets/remoteRef/${name}.json`, import.meta.url);
    const parsed = existsSync(file)
        ? JSON.parse(readFileSync(file, 'utf8'))
        : (JSON.parse(readFileSync(new URL('../assets/remoteRef/refSmallAll.json', import.meta.url), 'utf8')) as Record<string, any>)[name];
    if (Array.isArray(parsed)) return parsed;
    return parsed.v.map((values: unknown[]) => Object.fromEntries(parsed.k.map((key: string, index: number) => [key, values[index]])));
}

test('territory campaign joins chapter levels, NPC teams and monster cards', () => {
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'),
        rows('monsterCard'),
        rows('npcTeam'),
        rows('pvpCard'),
        1,
        rows('defenceModWave'),
        [...rows('item'), ...rows('roleProperty')],
    );
    // chapterStage=0 的十关巡逻宝箱在前，主线前四关后插入四个异步据点。
    assert.equal(campaign.stages.length, 24);
    assert.deepEqual(campaign.stages.map(stage => stage.levelId), [
        60001, 60002, 60003, 60004, 60005, 60006, 60007, 60008, 60009, 60010,
        10001, 10002, 10003, 10004, 20001, 20002, 20003, 20004,
        10005, 10006, 10007, 10008, 10009, 10010,
    ]);
    const first = campaign.stages[10];
    assert.equal(first.mode, 'match');
    assert.equal(first.opponentCount, 1);
    assert.deepEqual(first.enemyTeamIds, [2001]);
    assert.equal(first.enemyTeamCardIds.length, 1);
    assert.ok(first.enemyTeamCardIds.every((cards) => cards.length > 0));
    assert.equal(first.enemies.length, 3, '10001 专属队伍 2001 只配 3 张卡');
    assert.ok(first.enemies.every((enemy) => Number.isInteger(enemy.pvpCardId)));
    const asyncBattle = campaign.stages.find((stage) => stage.levelId === 20001)!;
    assert.equal(asyncBattle.mode, 'match');
    assert.deepEqual(asyncBattle.enemyTeamIds, [3001]);
    assert.equal(asyncBattle.enemyTeamCardIds.length, 1);
    assert.ok(asyncBattle.enemyTeamCardIds[0].length > 0);
    assert.ok(asyncBattle.enemies.length >= 8);
    const firstBoss = campaign.stages.find((stage) => stage.levelId === 10005)!;
    assert.equal(firstBoss.isBoss, true);
    assert.equal(firstBoss.mode, 'defence');
    assert.equal(firstBoss.enemyTeamIds[0], 1001);
    assert.equal(firstBoss.waves.length, 7);
    assert.ok(firstBoss.enemies.some((enemy) => enemy.name === '豌豆游侠'), '波次怪应经 monsterCard 映射出名字');
    assert.ok(firstBoss.enemies.length >= 4);
    // 🔴 真实缺口（2026-11-03 发现）：`pvpCard` 只补到 68001~68035 的 18 只，
    //    新怪（狼骑兵 50021 / 乌瑞恩 50025 / 冰霜巨龙 50012…）只进了 `monsterCard`，
    //    没有同名 pvpCard 可映射 ⇒ `projectCard` 落进 `monster:` 兜底分支，`pvpCardId` 缺失。
    //    这里**不放宽**：缺卡就是缺卡，报错点名到「哪只怪」。修法在服务端补 pvpCard 行。
    const unmapped = (enemies: typeof firstBoss.enemies): string => enemies
        .filter((enemy) => !Number.isInteger(enemy.pvpCardId))
        .map((enemy) => `${enemy.name}(${enemy.cardId})`)
        .join('、');
    assert.equal(unmapped(firstBoss.enemies), '', `首领 10005 有怪没映射到 pvpCard：${unmapped(firstBoss.enemies)}`);
    assert.equal(firstBoss.idleRewards[0].name, '银币');
    // 关卡界面「占据奖励」的真源：`levelInfo.idleRewardShow`（表头「关卡挂机奖励展示」）。
    // 只钉「这一列被读进来了」，不钉具体文案 —— 那是策划随时会改的内容。
    const occupyShow = campaign.stages.find((stage) => stage.levelId === 10002)?.idleRewardShow;
    assert.ok(occupyShow === rows('levelInfo').find(row => row.levelId === 10002).idleRewardShow && occupyShow === '【挂机征收】银币+10', `10002 的 idleRewardShow 没读进来：${occupyShow}`);
    assert.equal(
        campaign.stages.find((stage) => stage.levelId === 20001)?.idleRewardShow,
        undefined,
        '没配展示文案的关卡不落键（消费方走硬币兜底）',
    );
    assert.equal(campaign.stages.find((stage) => stage.levelId === 10010)?.isBoss, true);
    const allUnmapped = new Set<string>();
    for (const stage of campaign.stages) {
        assert.equal(stage.opponentCount, 1, `level ${stage.levelId} must be a two-player battle`);
        assert.ok(stage.enemies.some((enemy) => Number.isInteger(enemy.pvpCardId)), `level ${stage.levelId} has no battle card`);
        for (const enemy of stage.enemies) {
            if (!Number.isInteger(enemy.pvpCardId)) allUnmapped.add(`${enemy.name}(${enemy.cardId})`);
        }
        if (stage.mode === 'defence') {
            assert.ok(stage.waves.length > 0, `level ${stage.levelId} has no defence wave`);
            assert.ok(stage.waves.every((wave) => Number.isInteger(wave.pvpCardId)), `level ${stage.levelId} has an unmapped wave`);
        } else {
            assert.equal(stage.enemyTeamIds.length, stage.opponentCount, `level ${stage.levelId} has too few NPC teams`);
            assert.equal(stage.enemyTeamCardIds.length, stage.opponentCount, `level ${stage.levelId} has too few NPC decks`);
            assert.ok(stage.enemyTeamCardIds.every((cards) => cards.length > 0), `level ${stage.levelId} has an empty NPC deck`);
        }
    }
    assert.equal(allUnmapped.size, 0, `这些怪在 monsterCard 里但没有同名 pvpCard：${[...allUnmapped].join('、')}`);
    assert.ok(campaign.playerCardCount > 0);
});

test('territory campaign builds chapter two with independent configured opponents', () => {
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'), rows('monsterCard'), rows('npcTeam'), rows('pvpCard'), 2, rows('defenceModWave'),
    );
    assert.equal(campaign.stages.length, 23);
    assert.deepEqual(campaign.stages.map((stage) => stage.levelId), [
        60011, 60012, 60013, 60014, 60015, 60016, 60017, 60018, 60019, 60020,
        10011, 10012, 10013, 10014, 20005, 20006, 20007, 10015, 10016, 10017, 10018, 10019, 10020,
    ]);
    // 2026-12-18：新增 10001 专属队伍 2001/2002，旧 2xxx 队伍 id 整体顺延 +2。
    assert.deepEqual(campaign.stages[10].enemyTeamIds, [2028]);
    assert.equal(campaign.stages.find((stage) => stage.levelId === 10015)?.enemyTeamIds[0], 1003);
});

test('territory idle accumulation cap comes from the current gameConfig JSON shape', () => {
    assert.equal(readTerritoryIdleRewardMaxHours(rows('gameConfig')), 8);
    assert.equal(readTerritoryIdleRewardMaxHours([]), 8);
    // 先 floor 再判正：0.5 不能被判成「0 小时」（那等于静默关掉挂机收益）。
    assert.equal(readTerritoryIdleRewardMaxHours([{ key: 'idleRewardMaxHour', value: 0.5 }]), 8);
    assert.equal(readTerritoryIdleRewardMaxHours([{ key: 'idleRewardMaxHour', value: 12.9 }]), 12);
});

// ============================================================
// 塔防 BOSS 波标记 + 关卡翻地块频率（2026-11-07 关卡功能检查）
// ============================================================

const levelRow = (over: Record<string, unknown>) => ({
    levelId: 1, levelChapter: 9, chapterStage: 1, levelMod: 2, levelModValue: 9001,
    levelCost: 1, openGrideTime: 18, ...over,
});
const waveRow = (over: Record<string, unknown>) => ({
    startId: 9001, waveId: 1, waveShowTime: 3, monsterId: 50003, monsterSize: 1,
    monsterNum: 5, hpRate: 1, atkRate: 1, ...over,
});

test('塔防每组只有最后一波是 BOSS：带 monsterType 时认 3，缺列时按最后一波兜底', () => {
    const build = (waves: Array<Record<string, unknown>>, levelOver: Record<string, unknown> = {}) => buildTerritoryCampaign(
        [levelRow(levelOver)], [], [], [], 9, waves,
    ).stages[0];

    // ① 表里带 monsterType（1 普通 / 3 BOSS）：只有 3 那波算 BOSS
    const declared = build([
        waveRow({ waveId: 1, monsterType: 1 }),
        waveRow({ waveId: 2, monsterType: 1 }),
        waveRow({ waveId: 3, monsterType: 3, monsterSize: 2, monsterNum: 1 }),
    ]);
    assert.deepEqual(declared.waves.map((wave) => wave.isBoss), [false, false, true]);
    // 怪物体型也要原样带到投影（对局拿它当模型缩放倍率，BOSS 那行填 2）。
    assert.deepEqual(declared.waves.map((wave) => wave.monsterSize), [1, 1, 2]);

    // ② 旧表缺少这一列 ⇒ 按「每组最后一波」兜底（口径与策划表一致）
    const fallback = build([waveRow({ waveId: 1 }), waveRow({ waveId: 2 })]);
    assert.deepEqual(fallback.waves.map((wave) => wave.isBoss), [false, true]);

    // ③ 一组里一个 3 都没有（忘填 / 脏数据）也必须是最后一波当 BOSS，
    //    否则「击败 BOSS 才算胜利」会变成永远打不赢。
    const dirty = build([waveRow({ waveId: 1, monsterType: 1 }), waveRow({ waveId: 2, monsterType: 1 })]);
    assert.deepEqual(dirty.waves.map((wave) => wave.isBoss), [false, true]);
});

test('关卡 openGrideTime 原样带到战役投影（NPC 翻地块限速用）', () => {
    const stage = buildTerritoryCampaign(
        [levelRow({ openGrideTime: 18 })], [], [], [], 9, [],
    ).stages[0];
    assert.equal(stage.openGrideTime, 18);
    // 🔴 2026-11-11：`openGrideTime` **只**管战斗内 NPC 点地块的频率，不再兼任格子的「探索中」时长。
    // 后者的真源是地图配置的 `site.unlock.exploreSeconds`（`TerritoryMapConfig`，缺省 2 秒）。
    assert.equal('exploreSeconds' in stage, false, '关卡表不许再往阶段上投影 exploreSeconds');
});

test('真表：每个塔防组都恰好有一波 BOSS，且必定是最后一波', () => {
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'), rows('monsterCard'), rows('npcTeam'), rows('pvpCard'), 1,
        rows('defenceModWave'), [...rows('item'), ...rows('roleProperty')],
    );
    const defence = campaign.stages.filter((stage) => stage.waves.length > 0);
    assert.ok(defence.length > 0);
    for (const stage of defence) {
        const bossFlags = stage.waves.map((wave) => wave.isBoss);
        assert.deepEqual(bossFlags.slice(0, -1), bossFlags.slice(0, -1).map(() => false),
            `关卡 ${stage.levelId} 的中间波次里出现了 BOSS`);
        assert.equal(bossFlags[bossFlags.length - 1], true, `关卡 ${stage.levelId} 的最后一波不是 BOSS`);
        // 现行波次表按普通 / 精英 / BOSS 三档声明体型，波次映射不能丢失精英档。
        const level = rows('levelInfo').find(row => row.levelId === stage.levelId);
        const source = rows('defenceModWave').filter(row => row.startId === level.levelModValue)
            .sort((a, b) => a.waveId - b.waveId);
        assert.deepEqual(stage.waves.map(wave => wave.monsterSize), source.map(row => row.monsterType));
        assert.equal(stage.waves[stage.waves.length - 1].monsterSize,
            stage.levelId >= 60001 && stage.levelId <= 60010 && stage.levelId % 2 === 1 ? 2 : 3);
        assert.deepEqual(stage.waves.slice(0, -1).map(wave => wave.monsterSize), source.slice(0, -1).map(() => 1));
    }
});

test('★ levelInfo.idleReward 是 {} 时必须归一成空奖励，不能让整章加载崩掉', () => {
    const levelRows = rows('levelInfo');
    const dirtyRow = levelRows.find((row) => row.levelId === 20001);
    assert.ok(dirtyRow, 'levelInfo should include async battle 20001');
    dirtyRow.idleReward = {};

    const campaign = buildTerritoryCampaign(
        levelRows, rows('monsterCard'), rows('npcTeam'), rows('pvpCard'), 1,
        rows('defenceModWave'), [...rows('item'), ...rows('roleProperty')],
    );
    assert.ok(Array.isArray(campaign.stages));
    const dirtyStage = campaign.stages.find((stage) => stage.levelId === 20001);
    assert.deepEqual(dirtyStage?.idleRewards, []);
});

test('campaign checks row fields before joining the tables', () => {
    assert.throws(
        () => buildTerritoryCampaign([levelRow({ levelChapter: '9' })], [], [], [], 9),
        /levelInfo\(levelId=1\)\.levelChapter/,
    );
    assert.throws(
        () => buildTerritoryCampaign([], [], [{ npcTeamId: 1001, npcTeamType: 2, npcTeamMatch: [], npcCard: {} }], [], 9),
        /npcTeam\(npcTeamId=1001\)\.npcCard/,
    );
});

test('排位 NPC 8001 通过配表校验，但不进入领地匹配或塔防卡组', () => {
    const rankTeam = rows('npcTeam').find((team) => team.npcTeamId === 8001);
    assert.ok(rankTeam);
    assert.equal(rankTeam.npcTeamType, 4);
    assert.deepEqual(rankTeam.npcTeamMatch, [1001, 1001]);
    assert.ok(rows('rankGrade').some((grade) => grade.gradeId === 1001));

    const campaign = buildTerritoryCampaign([
        levelRow({ levelId: 1001, levelMod: 1, chapterStage: 1 }),
        levelRow({ levelId: 1002, levelMod: 2, chapterStage: 2, extraCards: { enemy: 8001 } }),
    ], [], [rankTeam], rows('pvpCard'), 9);
    assert.equal(campaign.stages.length, 2);
    for (const stage of campaign.stages) {
        assert.deepEqual(stage.enemyTeamIds, []);
        assert.deepEqual(stage.enemyTeamCardIds, []);
    }
});

test('排位 NPC 仍校验卡组，未知或非整数的队伍类型仍报错', () => {
    const rankTeam = rows('npcTeam').find((team) => team.npcTeamId === 8001);
    assert.ok(rankTeam);
    assert.throws(
        () => buildTerritoryCampaign([], [], [{ ...rankTeam, npcCard: {} }], [], 9),
        /npcTeam\(npcTeamId=8001\)\.npcCard/,
    );
    for (const npcTeamType of [0, 5, '4', 4.5]) {
        assert.throws(
            () => buildTerritoryCampaign([], [], [{ ...rankTeam, npcTeamType }], [], 9),
            /npcTeam\(npcTeamId=8001\)\.npcTeamType/,
        );
    }
});

test('campaign reads NPC cards, enabled flags and wave rates from published rows', () => {
    const cards = rows('pvpCard');
    const waves = rows('defenceModWave');
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'), rows('monsterCard'), rows('npcTeam'), cards, 1,
        waves, rows('item'), rows('roleProperty'),
    );
    assert.equal(campaign.playerCardCount, cards.filter((card) => card.enabled === 1).length);
    const match = campaign.stages.find((stage) => stage.levelId === 10001);
    assert.ok(match?.enemyTeamCardIds[0]?.length);
    assert.deepEqual(match.enemyTeamIds, [2001]);
    assert.deepEqual(campaign.stages.find((stage) => stage.levelId === 20001)?.enemyTeamIds, [3001]);
    assert.equal(match.hpRate, 1);
    assert.equal(match.attackRate, 1);
    const defence = campaign.stages.find((stage) => stage.levelId === 10005);
    assert.ok(defence?.waves.length);
    assert.deepEqual(defence.enemyTeamIds, [1001]);
    const raw = waves.find((wave) => wave.startId === 1001 && wave.waveId === defence.waves[0].waveId);
    assert.ok(raw);
    assert.equal(defence.waves[0].hpRate, raw.hpRate);
    assert.equal(defence.waves[0].attackRate, raw.atkRate);
    assert.equal(defence.waves[0].restMonsterNum, raw.restMonsterNum, '场景剩余提前出怪阈值透传');
});

test('chapterLevelAutoStartConfig：1 开 / 0 关；缺行或脏值退回缺省（开）', () => {
    // 真表当前是 1 —— 策划表 `S-数据配置`：「章节地图【首次】激活关卡地块，自动进入战斗（1开 0关」。
    assert.equal(readTerritoryLevelAutoStart(rows('gameConfig')), true, '真表里这行必须是 1（改了这里的断言等于改需求）');
    assert.equal(readTerritoryLevelAutoStart([{ key: 'chapterLevelAutoStartConfig', value: 1 }]), true);
    assert.equal(readTerritoryLevelAutoStart([{ key: 'chapterLevelAutoStartConfig', value: 0 }]), false, '0 = 关');
    assert.equal(readTerritoryLevelAutoStart([{ key: 'chapterLevelAutoStartConfig', value: '0' }]), false,
        '表里下发成字符串 "0" 也必须认（不能 Number 之后又当字符串比）');
    assert.equal(readTerritoryLevelAutoStart([]), TERRITORY_LEVEL_AUTO_START_FALLBACK, '缺行 ⇒ 缺省');
    assert.equal(readTerritoryLevelAutoStart([{ key: 'chapterLevelAutoStartConfig', value: '' }]),
        TERRITORY_LEVEL_AUTO_START_FALLBACK, '脏值不许被当成「关」（静默关功能是最难查的一类 bug）');
    assert.equal(TERRITORY_LEVEL_AUTO_START_FALLBACK, true,
        '缺省必须是开：读不到配置就静默退回两步的话，没人会发现开关没生效');
});

/**
 * `levelInfo.gradeProModifier` 的真表投影（2026-11-09 接线）。
 *
 * 2026-11-18 重排：原先 190 关清一色 `{ blue: 3, green: 3 }`，缺紫关卡里 NPC 的高级兵营
 * 直接退化 100% 金卡。现在按章节难度给曲线（第 1 章绿蓝 ×4、往紫金放开），并且
 * **紫与金必须同系数** —— 乘同一个数「紫:金」比例才不变，高级兵营恒为 90/10。
 * 塔防关（`levelMod = 2`）本轮不重排：塔防 NPC 的翻地只影响背景建筑，难度由出怪表控制。
 */
test('★ gradeProModifier：真表投影成乘数，紫金必须同系数', () => {
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'), rows('monsterCard'), rows('npcTeam'), rows('pvpCard'),
        1, rows('defenceModWave'), [...rows('item'), ...rows('roleProperty')],
    );
    const filled = campaign.stages.find((stage) => stage.levelId === 10004);
    assert.ok(filled, '10004 必须在章节里');
    const gpm = filled.gradeProModifier;
    assert.ok(gpm, '10004 必须配了乘数');
    // 紫金同系数是「高级兵营 90/10 不被改掉」的唯一前提，单独钉住。
    assert.equal(gpm[4], gpm[3], '紫金系数必须相等，否则高级兵营的 90/10 会被改掉');
    // 第 1 章压绿蓝：系数 > 1 ⇒ 绿蓝占比抬高、紫金被稀释（难度曲线的前段）。
    assert.ok(gpm[1] > 1 && gpm[2] > 1, '第 1 章必须抬高绿蓝');

    // 开局三关原先留空（`{}` ⇒ undefined），现在也按章节曲线给值。
    for (const levelId of [10001, 10002, 10003, 10006]) {
        const stage = campaign.stages.find((item) => item.levelId === levelId);
        assert.ok(stage, `${levelId} 必须在章节里`);
        assert.ok(stage.gradeProModifier, `${levelId} 现在按章节曲线给值`);
        assert.equal(stage.gradeProModifier[4], stage.gradeProModifier[3],
            `${levelId} 紫金系数必须相等`);
    }
    // 塔防关保持原值不重排（10005 是首领关）。
    const defence = campaign.stages.find((stage) => stage.levelId === 10005);
    assert.equal(defence?.mode, 'defence');
    assert.deepEqual({ ...defence?.gradeProModifier }, { 1: 3, 2: 3 });
});

/**
 * 脏数据边界：0 / 负数 / 字符串 / 写错的大小写都不能悄悄变成乘数。
 * 0 按表说明是「没变化」，归一成 undefined；写错的键（`Green`）直接丢。
 */
test('★ gradeProModifier：0 / 负数 / 未知键一律不生效', () => {
    const [stage] = (() => {
        const levelRows = [{
            levelId: 90001, levelChapter: 99, chapterStage: 1, levelMod: 1, levelModValue: 1,
            levelHp: 1, levelAttack: 1, levelCost: 1, openGrideTime: 0,
            gradeProModifier: { green: 0, blue: -3, Green: 2, purple: 'abc' },
        }];
        const campaign = buildTerritoryCampaign(
            levelRows as any, [], [], [], 99, [], [],
        );
        return campaign.stages.filter((item) => item.levelId === 90001);
    })();
    assert.ok(stage, '构造的关卡应进入结果');
    assert.equal(stage.gradeProModifier, undefined, '全是脏值 ⇒ 等同于没配');
});

/**
 * 塔防关的 NPC 卡组必须能抽出**金矿卡**（`pvpCard.type === 1`）。
 *
 * 真实漏配（2026-11-11 定案）：`pvpTile.10005 金矿` 的 `eligibleCardTypes = [1]`，
 * 而全表只有一张金矿卡 `2001`；塔防关走 `ZCBattleEntryBuilder.clipToLevelCards` 把敌方卡组
 * 裁成 `enemyCardIds`，队伍里没配金矿卡时裁完就一张 type=1 都不剩 ⇒ `drawPvpTile` 的
 * `eligibleCards` 为空 ⇒ **金矿格 100% 空手**（实测 17/17）。
 * 雪上加霜的是 `pvpTileGenParams.initialGuaranteedMine = 1` 保证每个主城六邻格里必有一格金矿，
 * 所以每局 NPC 至少白扔一次开发。
 *
 * 口径：`npcTeam.npcCard`（塔防队伍）填的是**怪物卡牌** id，金矿是 `50002`，
 * 经 `projectCard` 的同名映射落到 `pvpCardId = 2001`。别再往这里写 `2001`（那是 pvpCard id 空间）。
 */
test('★ 塔防关的 NPC 卡组必须含金矿卡（type=1），否则保底金矿格必定空手', () => {
    const levelInfo = rows('levelInfo');
    const pvpCards = rows('pvpCard');
    const cardTypeOf = new Map(pvpCards.map((card) => [Number(card.id), String(card.type)]));
    const chapters = [...new Set(levelInfo.map((row) => Number(row.levelChapter)))];
    let checked = 0;
    for (const chapterId of chapters) {
        const campaign = buildTerritoryCampaign(
            levelInfo, rows('monsterCard'), rows('npcTeam'), pvpCards,
            chapterId, rows('defenceModWave'), [...rows('item'), ...rows('roleProperty')],
        );
        for (const stage of campaign.stages) {
            // 没有 `extraCards.enemy` 的塔防关不裁卡组（`requestedEnemyCards.size === 0`），
            // 用的是整份 36 张池子，天生带 2001，不在本守卫范围。
            if (stage.mode !== 'defence' || stage.enemyTeamIds.length === 0) continue;
            checked += 1;
            const mines = stage.enemies.filter((enemy) => cardTypeOf.get(Number(enemy.pvpCardId)) === '1');
            assert.equal(mines.length, 1,
                `塔防关 ${stage.levelId}（队伍 ${stage.enemyTeamIds[0]}）的 NPC 卡组缺金矿卡 type=1`);
            assert.deepEqual(stage.enemyTeamCardIds[0].filter(id => cardTypeOf.get(id) === '1'), [2001]);
        }
    }
    assert.ok(checked >= 14, `至少要检查到 14 个带 NPC 队伍的塔防关，实际 ${checked}`);
});

test('★ 表行数字：只认有限 number，数字字符串/非有限/缺失不参与 NPC 匹配', () => {
    const level = (over: Record<string, unknown> = {}) => levelRow({
        levelId: 101, levelMod: 1, levelModValue: 1, idleReward: [], ...over,
    });
    const team = (match: unknown, card: unknown = [{ cardID: 70001 }]) => ({
        npcTeamId: 1, npcTeamType: 1, npcTeamMatch: match, npcCard: card,
    });
    const pvp = { id: 70001, name: '测试卡', type: 1, enabled: 1 };
    const build = (match: unknown, card?: unknown, idleReward: unknown = []) => buildTerritoryCampaign(
        [level({ idleReward })], [], [team(match, card)],
        [pvp], 9, [],
    ).stages[0];

    const numeric = build([101]);
    assert.deepEqual(numeric.enemyTeamIds, [1]);
    assert.equal(numeric.enemies.length, 1);

    for (const dirty of [['101'], [NaN], [Infinity], undefined]) {
        const stage = build(dirty);
        assert.deepEqual(stage.enemyTeamIds, [], `npcTeamMatch=${String(dirty)} 不应匹配`);
        assert.equal(stage.enemies.length, 0);
    }

    const numericReward = build([101], [{ cardID: 70001 }], [{ resId: 60001, number: 2, pro: 10000 }]);
    assert.deepEqual(numericReward.idleRewards, [{ resId: 60001, name: '资源 60001', amount: 2, probability: 10000 }]);
    for (const dirty of [
        [{ resId: '60001', number: 2, pro: 10000 }],
        [{ resId: 60001, number: NaN, pro: 10000 }],
        [{}],
    ]) {
        const stage = build([101], [{ cardID: 70001 }], dirty);
        assert.deepEqual(stage.idleRewards, [], `idleReward=${JSON.stringify(dirty)} 不应进入投影`);
    }

    assert.equal(build([101], [{ cardID: 70001 }]).enemies[0].level, 1, '缺失等级走非零默认 1');
    assert.equal(build([101], [{ cardID: 70001, level: 3 }]).enemies[0].level, 3);
});

test('奖励名缺失或为空串不阻断整章：回落「资源 <id>」', () => {
    const idleReward = [{ resId: 60001, number: 2, pro: 10000 }];
    for (const items of [[{ resId: 60001 }], [{ resId: 60001, name: '' }], [{ resId: 60001, name: 42 }]]) {
        const [stage] = buildTerritoryCampaign(
            [levelRow({ levelChapter: 99, chapterStage: 1, idleReward })],
            [], [], [], 99, [], items, [],
        ).stages;
        assert.deepEqual(
            stage.idleRewards,
            [{ resId: 60001, name: '资源 60001', amount: 2, probability: 10000 }],
            `items=${JSON.stringify(items)} 应走展示兜底而不是让整章抛错`,
        );
    }
});

test('真表：塔防 BOSS 波已切到精英/领主克隆怪（10005 末波 50047 吞噬大嘴花领主）', () => {
    const campaign = buildTerritoryCampaign(
        rows('levelInfo'), rows('monsterCard'), rows('npcTeam'), rows('pvpCard'), 1,
        rows('defenceModWave'), [...rows('item'), ...rows('roleProperty')],
    );
    const stage = campaign.stages.find((entry) => entry.levelId === 10005);
    assert.ok(stage);
    const boss = stage.waves[stage.waves.length - 1];
    assert.equal(boss.isBoss, true);
    assert.equal(boss.monsterId, 50047);
    assert.equal(boss.pvpCardId, 50047, '克隆怪行没有同名 pvpCard，直接以自身 id 作为战斗卡');
    assert.equal(stage.enemies.find((enemy) => enemy.cardId === 50047)?.name, '吞噬大嘴花领主');

    // 全部 BOSS 波：有克隆行的怪必须已全部切到 50040~50064，无克隆行的怪保持原 id。
    const monsterNames = new Map(rows('monsterCard').map((row) => [row.id, String(row.name)]));
    const cloned = rows('defenceModWave')
        .filter((row) => row.monsterType === 3 && row.monsterId >= 50040 && row.monsterId <= 50064);
    assert.equal(cloned.length, 82, '8 个 BOSS 目标的 82 条 BOSS 波应全部替换为克隆 id');
    assert.ok(cloned.every((row) => /(精英|领主)$/.test(monsterNames.get(row.monsterId) ?? '')));
});

test('精英/领主怪行（无同名 pvpCard）：自身作为战斗卡，普攻说明退回自身 unitSkillId 的 desc', () => {
    const campaign = buildTerritoryCampaign(
        [levelRow({
            levelId: 9002, levelModValue: 9002,
            levelMonsterGroup: [{ monsterId: 50047, number: 2 }],
        })],
        rows('monsterCard'), [], rows('pvpCard'), 9,
        [waveRow({ startId: 9002, waveId: 1, monsterId: 50047, monsterType: 3 })],
        [], [], rows('pvpSkill'),
    );
    const stage = campaign.stages[0];
    assert.equal(stage.waves[0].pvpCardId, 50047);
    const enemy = stage.enemies.find((entry) => entry.cardId === 50047);
    assert.equal(enemy?.name, '吞噬大嘴花领主');
    assert.equal(enemy?.pvpCardId, 50047);
    const info = campaign.monsterGroupByLevelId.get(9002)?.[0]?.info;
    assert.equal(info?.attackDescription, '挥刀横斩，带出撕裂斩击特效。', '取怪物行自身 unitSkillId（31007）的 desc');
});
