import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerritoryCampaign } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { configureTerritoryMap, TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import {
    applyTerritoryStageUnlocks,
    bindTerritoryBattleStages,
    bindTerritoryStages,
    chapterFinalBossCell,
    expandBindingsToAreaSites,
    findCurrentTerritoryLevel,
    findHighestPassedTerritoryLevel,
    territoryChapterCompletion,
} from '../assets/script/app/territory/model/TerritoryStageBinding';

function rows(name: string): any[] {
    const payload = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    if (Array.isArray(payload)) return payload;
    return payload.v.map((values: unknown[]) => Object.fromEntries(payload.k.map((key: string, index: number) => [key, values[index]])));
}

function campaign(chapterId: number) {
    return buildTerritoryCampaign(
        rows('levelInfo'),
        rows('monsterCard'),
        rows('npcTeam'),
        rows('pvpCard'),
        chapterId,
        rows('defenceModWave'),
        [...rows('item'), ...rows('roleProperty')],
    );
}

function chapter(number: number) {
    return configureTerritoryMap(JSON.parse(readFileSync(
        new URL(`../assets/resources/config/territory-maps/chapter_${String(number).padStart(2, '0')}.json`, import.meta.url),
        'utf8',
    )));
}

test('sweep target = highest PASSED stage cell（不是「下一关」）', () => {
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const progress = new TerritoryProgress(map);
    const sites = [...map.sites].reverse();

    // 一格都没通 ⇒ 没有可扫的目标。不许退到第 1 关 —— 那是发一个必然被服务端拒的 cellId。
    assert.equal(findHighestPassedTerritoryLevel(sites, byCell, progress), null);

    progress.markCellPassed(327);   // 第 1 关
    assert.equal(findHighestPassedTerritoryLevel(sites, byCell, progress)?.site.cellId, 327,
        '第 1 关整片算通过 ⇒ 取 cellId 小的那格（结果不随 sites 顺序漂）');

    progress.markCellPassed(288);   // 第 2 关
    assert.equal(findHighestPassedTerritoryLevel(sites, byCell, progress)?.site.cellId, 288);

    // 🔴 两条口径必须分开：快速寻敌跳到第 3 关（未通关），扫荡留在第 2 关（已通关最高的）
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 270);
    assert.equal(findHighestPassedTerritoryLevel(sites, byCell, progress)?.site.cellId, 288,
        '扫荡是「把已推进的进度再收一次」，不能跳到未通关的下一关');

    progress.markCellPassed(269);   // 第 3 关
    assert.equal(findHighestPassedTerritoryLevel(sites, byCell, progress)?.site.cellId, 269);
});

test('quick find walks the whole level chain, not just Bosses', () => {
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const progress = new TerritoryProgress(map);
    // 入参故意倒序：定位结果不许依赖 `sites` 的遍历顺序
    const sites = [...map.sites].reverse();
    // 2026-10-31 用户口径：「跳到当前章节地图上最新一个未通过的关卡」——
    // 第一章的关卡链是 1…10（Boss 在 5 和 10），开局的目标必须是**第 1 关**，
    // 不是像老逻辑那样一步跳到第 5 关的 Boss。
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 328,
        '开局停在第 1 关（同一关绑了多格 ⇒ 取带建筑的那格）');
    progress.markCellPassed(327);
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 309,
        '通过同区域任意一格 = 整片通过，目标推进到第 2 关');
    progress.markCellPassed(288);
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 270, '推进到第 3 关');
    progress.markCellPassed(269);
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 252, '推进到第 4 关');
    progress.markCellPassed(252);
    assert.equal(findCurrentTerritoryLevel(sites, byCell, progress)?.site.cellId, 213,
        '1~4 关全通后推进到第 5 关（Boss）——普通关卡与 Boss 一视同仁');
    assert.equal(findCurrentTerritoryLevel(sites, new Map(), new TerritoryProgress(map)), null,
        '没有 stage 绑定的站点不得打开空详情');
});

test('quick find skips disabled level cells instead of parking on them', () => {
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const cellsOfStage = (stage: number): number[] => map.sites
        .filter((site) => byCell.get(site.cellId)?.stage === stage)
        .map((site) => site.cellId);
    const progress = new TerritoryProgress(map, {
        ownedCells: [1, 2, 3, 4].flatMap(cellsOfStage),
        disabledCells: cellsOfStage(5),
    });
    assert.equal(findCurrentTerritoryLevel(map.sites, byCell, progress)?.site.cellId, 155,
        '第 5 关整片 disabled ⇒ 直接跳到第 6 关，而不是停在一格点不动的 Boss 上');
    assert.equal(findCurrentTerritoryLevel([], byCell, progress), null);
});

test('quick find only picks unlocked levels: a locked frontier falls back to the cleared one', () => {
    // 2026-10-31 用户追加「只挑已解锁的」。服务端状态**已确认**时才收紧
    // （`markServerStateKnown()` ⇒ `isUnlockable` 变成严格集合）。
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const progress = new TerritoryProgress(map);
    progress.markServerStateKnown();
    // 只解锁第 1 关（328）和它带建筑的那格 —— 其余关卡都还锁着。
    progress.markCellUnlocked(328);
    assert.equal(findCurrentTerritoryLevel(map.sites, byCell, progress)?.site.cellId, 328);
    // 通过第 1 关：第 2 关没解锁 ⇒ 不许跳到锁着的 309 / 288，回落到刚通过的第 1 关。
    progress.markCellPassed(328);
    assert.equal(findCurrentTerritoryLevel(map.sites, byCell, progress)?.site.cellId, 328,
        '锁着的第 2 关不进候选 —— 宁可回放第 1 关，也不弹一个只能看「解锁后开战」的详情');
    // 解锁第 2 关之后立刻推进过去（区域扩散会把同关的兄弟格一并算上）。
    progress.markCellUnlocked(288);
    progress.markCellUnlocked(309);
    progress.markCellUnlocked(310);
    assert.equal(findCurrentTerritoryLevel(map.sites, byCell, progress)?.site.cellId, 309,
        '解锁后第 2 关才是目标');
});

test('quick find fails open before the server state arrives', () => {
    // 解锁状态没拉回来（`serverStateKnown === false`）时一律放行 —— 否则弱网下
    // 快速寻敌会一个候选都没有，按钮直接变死。这是「只挑已解锁的」的**唯一**例外。
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const progress = new TerritoryProgress(map);
    assert.equal(progress.serverStateKnown, false);
    assert.equal(findCurrentTerritoryLevel(map.sites, byCell, progress)?.site.cellId, 328,
        '状态未知 ⇒ 仍按关卡链推进，不返回 null');
});
test('all levels cleared: quick find falls back to the highest level for a replay', () => {
    const map = chapter(1);
    const byCell = expandBindingsToAreaSites(map.sites, bindTerritoryBattleStages(map.sites, campaign(1).stages));
    const progress = new TerritoryProgress(map);
    for (const cellId of byCell.keys()) progress.markCellPassed(cellId);
    const target = findCurrentTerritoryLevel(map.sites, byCell, progress);
    assert.equal(target?.stage.stage, 10, '没有未通关的关卡 ⇒ 回到关卡序号最高的那一关');
    assert.equal(target?.site.cellId, 105, '同一关多格 ⇒ 取带建筑的那格（与老逻辑一致）');
});

test('chapter one has exactly ten explicit playable level bindings', () => {
    const map = chapter(1);
    const numericIds = map.sites
        .filter((site) => site.type === 'stage' || site.type === 'boss')
        .map((site) => site.configId)
        .filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id))
        .map(Number)
        .sort((a, b) => a - b);
    assert.deepEqual([...new Set(numericIds)], [10001, 10002, 10003, 10004, 10005, 10006, 10007, 10008, 10009, 10010]);
    const asyncPvpSites = map.sites.filter((site) => [372, 373, 392].includes(site.cellId))
        .sort((a, b) => a.cellId - b.cellId);
    assert.deepEqual(asyncPvpSites.map((site) => [site.cellId, site.type, site.configId]), [
        [372, 'asyncPvp', '20001'],
        [373, 'asyncPvp', '20001'],
        [392, 'asyncPvp', '20001'],
    ], 'these three asyncPvp cells share battle configId 20001');
    const bindings = bindTerritoryStages(map.sites, campaign(1).stages);
    assert.equal(bindings.length, 10);
    assert.deepEqual(
        bindings.map(({ site, stage }) => [stage.levelId, site.cellId]).sort((a, b) => a[0] - b[0]),
        [[10001, 327], [10002, 288], [10003, 269], [10004, 252], [10005, 213],
            [10006, 155], [10007, 95], [10008, 70], [10009, 8], [10010, 105]],
    );
});

test('async PvP cells bind to shared levelInfo battles without joining campaign progression', () => {
    const map = chapter(1);
    const stages = campaign(1).stages;
    const configuredAsyncBattle = stages.find((stage) => stage.levelId === 20001);
    assert.ok(configuredAsyncBattle, 'levelInfo.json should provide battle 20001');
    assert.equal(configuredAsyncBattle.mode, 'match');
    assert.ok(configuredAsyncBattle.enemyTeamIds.length > 0, 'battle 20001 should include its configured NPC team');
    const progressionBindings = bindTerritoryStages(map.sites, stages);
    const battleBindings = bindTerritoryBattleStages(map.sites, stages);
    const byCell = expandBindingsToAreaSites(map.sites, battleBindings);

    assert.equal(progressionBindings.length, 10, 'async PvP must not inflate the chapter progression chain');
    assert.deepEqual(battleBindings.filter(({ stage }) => stage.levelId === 20001)
        .map(({ site }) => site.cellId), [373]);
    for (const cellId of [372, 373, 392]) {
        assert.equal(byCell.get(cellId)?.levelId, 20001, `cell ${cellId} should use the configured battle`);
    }
    assert.equal(territoryChapterCompletion(progressionBindings, []).total, 10);

    const progress = new TerritoryProgress(map);
    progress.markCellPassed(372);
    for (const cellId of [372, 373, 392]) {
        assert.equal(progress.isAreaPassed(cellId), true, `passing async cell 372 should clear area cell ${cellId}`);
    }
});

test('chapter two now binds ten explicit levels in the same shape as chapter one', () => {
    // ⚠️ 2026-10-31 起这条用例的口径反了：`chapter_02.json` 的关卡站点已经补齐 `configId`
    // （10011~10020），老断言「绑定 0 条 ⇒ 第二章只做展示」的前提过期、必然变红。
    // 现在守的是「本章数据必须和第一章同形」：十个序号齐全、Boss 仍在第 5 / 10 关、各占一格。
    // 数据回退（有人把 configId 删了）会让这条立刻红 —— 那正是要拦的事。
    const map = chapter(2);
    const bindings = bindTerritoryStages(map.sites, campaign(2).stages)
        .sort((a, b) => a.stage.stage - b.stage.stage);
    assert.equal(bindings.length, 10);
    assert.deepEqual(bindings.map(({ stage }) => stage.stage), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(bindings.filter(({ stage }) => stage.isBoss).map(({ stage }) => stage.stage), [5, 10],
        'Boss 仍在第 5 / 10 关（与第一章同形）');
    assert.equal(new Set(bindings.map(({ site }) => site.cellId)).size, 10, '十个关卡各占一格，不许叠格');
});

test('chapter one can advance through ten levels from a fresh save without placeholder sites', () => {
    const sourceMap = chapter(1);
    const bindings = bindTerritoryStages(sourceMap.sites, campaign(1).stages)
        .sort((a, b) => a.stage.stage - b.stage.stage);
    const map = applyTerritoryStageUnlocks(sourceMap, bindings);
    const progress = new TerritoryProgress(map);
    assert.deepEqual(progress.ownedCells, [map.startCellId]);
    for (const [index, binding] of bindings.entries()) {
        assert.equal(progress.checkExplore(binding.site.cellId, 0).ok, true, `level ${binding.stage.levelId} is blocked`);
        if (index + 1 < bindings.length) {
            assert.equal(progress.checkExplore(bindings[index + 1].site.cellId, 0).ok, false);
        }
        const started = progress.startExplore(binding.site.cellId, 0, 1_000);
        assert.equal(started.ok, true);
        assert.deepEqual(progress.settle(1_000_000), [binding.site.cellId]);
    }
    assert.deepEqual(territoryChapterCompletion(bindings, progress.ownedCells), {
        occupied: 10, total: 10, complete: true,
    });
});

test('mainline sites with an opened-count requirement keep their configured prerequisites', () => {
    const sourceMap = chapter(1);
    const stages = campaign(1).stages;
    for (const requiredCells of [[], [347]]) {
        const configured = {
            ...sourceMap,
            sites: sourceMap.sites.map(site => site.configId === '10001'
                ? { ...site, unlock: { ...site.unlock, requiredCells, requiredOpenedCellCount: 5 } }
                : site),
        };
        const bindings = bindTerritoryStages(configured.sites, stages);
        const map = applyTerritoryStageUnlocks(configured, bindings);
        for (const cellId of [327, 328]) {
            const unlock = map.sites.find(site => site.cellId === cellId)?.unlock;
            assert.equal(unlock?.requiredOpenedCellCount, 5);
            assert.deepEqual(unlock?.requiredCells, requiredCells);
        }
        assert.deepEqual(map.sites.find(site => site.cellId === 288)?.unlock.requiredCells, [327]);
    }
});

test('duplicate display stations stay unbound and keep their configured gates', () => {
    const sourceMap = chapter(1);
    const bindings = bindTerritoryStages(sourceMap.sites, campaign(1).stages);
    const map = applyTerritoryStageUnlocks(sourceMap, bindings);
    const activeCells = new Set(bindings.map(({ site }) => site.cellId));
    assert.equal(bindings.length, 10);
    assert.deepEqual(map.sites.find((site) => site.cellId === 155)?.unlock.requiredCells, [213]);
    for (const site of sourceMap.sites) {
        if (activeCells.has(site.cellId)) continue;
        assert.deepEqual(map.sites.find((candidate) => candidate.cellId === site.cellId)?.unlock, site.unlock);
    }
});

test('missing explicit level ID never assigns a battle to a decorative site', () => {
    const map = chapter(1);
    const stages = campaign(1).stages;
    const sites = map.sites.filter((site) => site.configId !== '10005');
    const bindings = bindTerritoryStages(sites, stages);
    assert.equal(bindings.length, 9);
    assert.equal(bindings.some(({ stage }) => stage.levelId === 10005), false);
});

test('chapter completion uses only stations present and bound in the current map JSON', () => {
    const bindings = bindTerritoryStages(chapter(1).sites, campaign(1).stages);
    const partial = territoryChapterCompletion(bindings, [bindings[0].site.cellId]);
    assert.deepEqual(partial, { occupied: 1, total: 10, complete: false });

    const completed = territoryChapterCompletion(bindings, bindings.map(({ site }) => site.cellId));
    assert.deepEqual(completed, { occupied: 10, total: 10, complete: true });
    assert.deepEqual(territoryChapterCompletion([], []), { occupied: 0, total: 0, complete: false });
});

// ============================================================
// 章节通关判据：**本章最后一个首领关卡**（2026-11-04 用户口径）
// ============================================================

test('★★★通关判据取「链尾那个首领」：chapter_01 是 105（第 10 关），不是 213（第 5 关）', () => {
    const bindings = bindTerritoryStages(chapter(1).sites, campaign(1).stages);
    const bosses = bindings.filter(({ site }) => site.type === TERRITORY_SITE_TYPE.Boss);
    assert.deepEqual(bosses.map(({ stage }) => stage.stage).sort((a, b) => a - b), [5, 10],
        '第一章有两个首领（第 5 / 第 10 关）—— 少了这条用例就退化成"随便挑一个 boss"');
    assert.equal(bosses.find(({ stage }) => stage.stage === 10)?.site.cellId, 105);
    assert.equal(bosses.find(({ stage }) => stage.stage === 5)?.site.cellId, 213);

    // 🔴 入参故意倒序：结果不许依赖 `sites` 的遍历顺序（第一章的绑定点就是乱序的）。
    assert.equal(chapterFinalBossCell(bindings), 105);
    assert.equal(chapterFinalBossCell([...bindings].reverse()), 105);
});

test('★★★一章没有可打的首领 ⇒ 返回 null（调用方必须退回「全部站点占领」，别当成已通关）', () => {
    const bindings = bindTerritoryStages(chapter(1).sites, campaign(1).stages);
    const noBoss = bindings.filter(({ site }) => site.type !== TERRITORY_SITE_TYPE.Boss);
    assert.ok(noBoss.length > 0, '夹具里应有普通关');
    assert.equal(chapterFinalBossCell(noBoss), null);
    assert.equal(chapterFinalBossCell([]), null);
});

test('★★★同 stage 撞车按 levelId、再按 cellId 兜底（三个字段全用上，不依赖入参顺序）', () => {
    const site = (cellId: number, type: 'stage' | 'boss') => ({ cellId, type, id: `s${cellId}`, footprint: [cellId] });
    const stageOf = (levelId: number, stage: number) => ({ levelId, stage });
    const bindings = [
        { site: site(7, 'boss'), stage: stageOf(9001, 6) },
        { site: site(3, 'boss'), stage: stageOf(9002, 6) },
        { site: site(5, 'boss'), stage: stageOf(9002, 6) },
        { site: site(9, 'stage'), stage: stageOf(9999, 99) },
    ] as any;
    // 第 9 格的普通关 stage=99 再大也不算（只认 boss）；两个 boss 同为 stage 6 ⇒ levelId 9002 > 9001；
    // 其中 3 与 5 的 levelId 也相同 ⇒ 取 cellId 大的 5。
    assert.equal(chapterFinalBossCell(bindings), 5);
    assert.equal(chapterFinalBossCell([...bindings].reverse()), 5);
});

test('★★★异步据点不是首领：`bindTerritoryStages` 压根不绑它，判据里也永远轮不到它', () => {
    const map = chapter(1);
    const asyncSites = map.sites.filter((site) => site.type === TERRITORY_SITE_TYPE.AsyncPvp);
    assert.ok(asyncSites.length > 0, 'chapter_01 应有异步据点');
    const bindings = bindTerritoryStages(map.sites, campaign(1).stages);
    const bound = new Set(bindings.map(({ site }) => site.cellId));
    assert.equal(asyncSites.some((site) => bound.has(site.cellId)), false, '异步据点不许进关卡链');
    assert.equal(chapterFinalBossCell(bindings), chapterFinalBossCell(
        bindings.filter(({ site }) => site.type === TERRITORY_SITE_TYPE.Boss),
    ), '有没有把异步据点混进来，结果都一样');
});


// ============================================================
// 同区域格子的关卡扩散（2026-10-12）
// ============================================================

test('★★★cellId 328 必须绑到 10001 的关卡（配了 configId 就不该再弹「待补齐」）', () => {
    const map = chapter(1);
    const bindings = bindTerritoryStages(map.sites, campaign(1).stages);
    const byCell = expandBindingsToAreaSites(map.sites, bindings);

    // 复现山猫的截图：328 的 configId=10001、levelInfo 里确有 10001，
    // 但去重让它拿不到 stage ⇒ 误弹「站点配置待补齐 / 表中没有可绑定关卡」。
    const site328 = map.sites.find((site) => site.cellId === 328);
    assert.ok(site328, 'chapter_01 应有 cellId 328 的站点');
    assert.equal(site328.configId, '10001', '328 配的就是 10001');
    assert.ok(campaign(1).stages.some((stage) => stage.levelId === 10001),
        'levelInfo.json 里有 10001 这一行');
    assert.equal(byCell.get(328)?.levelId, 10001,
        '328 必须绑到 10001 —— 这是本次修复的正解');
});

test('★★扩散只补 stage，不动链：bindings 仍是 10 条，章节分母仍是 10', () => {
    const map = chapter(1);
    const bindings = bindTerritoryStages(map.sites, campaign(1).stages);
    const byCell = expandBindingsToAreaSites(map.sites, bindings);

    // 🔴 若有人把 `bindTerritoryStages` 的去重一并去掉，这里会变成 54 ⇒ 用例变红。
    assert.equal(bindings.length, 10, '绑定数必须仍是 10（一片区域只占关卡链一步）');
    assert.equal(territoryChapterCompletion(bindings, []).total, 10,
        '章节进度分母必须仍是 10（扩散只影响「能不能打」，不影响「要打几次」）');
    // 扩散后能打的格子变多，但链仍由 bindings 决定。
    assert.ok(byCell.size > bindings.length,
        `扩散后 stageByCell 应多于绑定数（实际 ${byCell.size} vs ${bindings.length}）`);

    // 链的前置关系不变：155 仍要求先打 213（10005 的区域代表格）。
    const unlocked = applyTerritoryStageUnlocks(map, bindings);
    assert.deepEqual(unlocked.sites.find((site) => site.cellId === 155)?.unlock.requiredCells, [213],
        '关卡链没被扩散污染');
});

test('★★扩散只给 stage/boss 且配了数字 configId 的格子补，装饰格不动', () => {
    const map = chapter(1);
    const bindings = bindTerritoryStages(map.sites, campaign(1).stages);
    const byCell = expandBindingsToAreaSites(map.sites, bindings);
    const stages = campaign(1).stages;
    const stageById = new Map(stages.map((stage) => [stage.levelId, stage]));

    for (const site of map.sites) {
        const got = byCell.get(site.cellId);
        if (!got) continue;
        if (site.type !== 'stage' && site.type !== 'boss') {
            assert.fail(`格子 ${site.cellId} 是 ${site.type}，不该被扩散到 stage`);
        }
        assert.equal(got.levelId, Number(site.configId),
            `格子 ${site.cellId} 绑到了别的关卡（应跟自己的 configId 一致）`);
    }
    // 反向：fixedResource / asyncPvp 一格都不该出现在扩散表里。
    for (const site of map.sites) {
        if (site.type === 'stage' || site.type === 'boss') continue;
        assert.equal(byCell.has(site.cellId), false,
            `${site.type} 格 ${site.cellId} 不该有 stage`);
    }
    // 配了表里没有的 id ⇒ 不补（保持「真的没配关卡」的原行为）。
    assert.equal(stageById.has(99999), false, '前提：99999 不在表里');
    const fake = [{ ...map.sites[0], cellId: 9999, configId: '99999' }];
    assert.equal(expandBindingsToAreaSites(fake, bindings).has(9999), false,
        'configId 在 levelInfo 里查不到 ⇒ 不补 stage');
});

test('★★★接线层：Presenter 用战斗绑定扩散 stageByCell，主线 stages 仍用去重表', () => {
    // 🔴 纯函数用例**盖不住接线**：上一轮实测把 Presenter 里那一行换回
    //   `new Map(bindings.map(...))`，9 条用例**依然全绿** —— 而真机上的
    //   cellId 328 会重新弹「站点配置待补齐」。所以这两行必须单独钉。
    const src = readFileSync(
        new URL('../assets/script/app/territory/application/TerritoryModel.ts', import.meta.url),
        'utf8');
    assert.match(src, /const battleBindings = bindTerritoryBattleStages\(sourceMap\.sites, campaign\.stages\);/,
        'stageByCell 的输入绑定必须包含 asyncPvp 战斗站点');
    // 2026-11-18：巡逻宝箱按自己的 `battleId` 也绑进 `stageByCell`
    // （开局点开它要发 `CmdStartBattleReqMsg`），但它**不进**主线去重表 / 解锁链。
    assert.match(src, /const patrolBindings = bindTerritoryPatrolStages\(sourceMap\.sites, campaign\.stages\);/,
        '巡逻宝箱也要绑关卡行，否则点开那一格只能提示「站点配置待补齐」');
    assert.match(src, /const stageByCell = expandBindingsToAreaSites\(sourceMap\.sites, \[\.\.\.battleBindings, \.\.\.patrolBindings\]\);/,
        'stageByCell 必须由战斗绑定 + 巡逻绑定扩散生成（同区域格子共用关卡）');
    // 反向：stages 是章节进度分母，绝不能拿扩散后的 54 格去算。
    // （2026-10-31：赋值点从 `this.stages = …` 搬进了 chapter 对象字面量，断言跟着改成当前位置。）
    assert.match(src, /stages: bindings\.map\(\(\{ site, stage \}\) => \(\{ site, stage \}\)\),/,
        'stages 必须用去重后的 bindings（一片区域只算一步，分母保持 10）');
    assert.ok(!/stages: .*flatMap/.test(src),
        '旧的 flatMap 写法会让分母随扩散膨胀，必须换掉');
});
