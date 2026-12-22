import { deployableLineupCards, lineupCritDamageBonus, resolveCardDisplayLevel } from '../assets/script/app/card/CardLineupTypes';
import { ZCCardType } from '../assets/script/app/card/CardLineupTypes';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as detailPresenter from '../assets/script/app/card/CardDetailPresenter';
import * as critDamage from '../assets/script/app/card/CardDetailCritDamage';
import * as levelAttr from '../assets/script/app/card/CardLevelAttr';
import * as upgradeCost from '../assets/script/app/card/CardUpgradeCost';
import * as lineupPower from '../assets/script/app/card/CardLineupPower';
import * as skillList from '../assets/script/app/card/CardSkillList';
import * as mineUpgrade from '../assets/script/app/card/CardMineUpgrade';
import { resolveSelectedDeck } from '../assets/script/app/card/LineupPresets';
import { readRefTable } from './helpers/ref-kvc';

test('真实详情仓库返回完整卡库与最新缓存等级，不借用卡库为空的首帧快照', async () => {
    const catalog = [{ id: '1' }, { id: '2' }, { id: '3' }];
    const owner = { serverId: '1', roleId: '10' };
    let infos: Array<{ heroId: number; level: number }> | null = [{ heroId: 2, level: 7 }];
    let plans: Array<Record<string, unknown>> | undefined;
    let networkCalls = 0;
    const heroes = {
        dispose() {},
        getCachedPvpHeroInfos: () => infos,
        fetchPvpHeroInfos: () => { networkCalls++; throw new Error('切卡不应发起英雄列表请求'); },
    };
    const exports: Record<string, any> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/card/CardRepository.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === './CardLineupDecks') return { loadPvpCatalogCards: async () => catalog, loadMineLevelUpRows: async () => [], currentDeckBonuses: () => ({}) };
        if (name === './CardDetailCritDamage') return critDamage;
        if (name === './LineupSnapshot') return {
            readLineupSnapshot: (reader?: typeof owner) => reader?.serverId === owner.serverId && reader?.roleId === owner.roleId
                ? { cards: [{ ...catalog[0], unitId: 'u1' }], levels: { '1': 4 }, power: 100 } : null,
        };

        if (name === './CardLineupTypes') return { deployableLineupCards, resolveCardDisplayLevel, lineupCritDamageBonus, ZCCardType };
        if (name === './CardMineUpgrade') return mineUpgrade;
        if (name === './FormationService') return { resetFormationSession: () => {} };
        if (name === '../../framework/ref/RefUtil') return {
            // 首帧快照允许 pvpSkillPlan 未就绪：只许走 tryGetRefAll，不能走会打「配置还没有加载」的 getRefAll。
            RefUtil: { instance: {
                getRefAll: () => { throw new Error('loadLineupSnapshot 不能用 getRefAll'); },
                tryGetRefAll: () => plans,
                getRefAllAsync: async () => [],
            } },
        };
        return {};
    } });
    const repository = new exports.RuntimeCardRepository();
    repository.bindHeroSession(heroes, owner);
    assert.equal(repository.loadLineupSnapshot(), null, '配置未就绪前不发布不完整快照');
    repository.artConfig = {};
    const cached = repository.loadLineupSnapshot();
    assert.ok(cached);
    assert.equal(cached.catalog.length, 0);
    assert.equal(cached.critDamageBonus, undefined, 'pvpSkillPlan 未就绪时快照可用、暴击伤害留空');
    plans = [{ skillChainId: 109001, statId: 'critDamage', enabled: 1, unitId: 'u1', skillLevel: 1, operation: 1, value: 2 }];
    assert.equal(repository.loadLineupSnapshot()?.critDamageBonus, 2, 'pvpSkillPlan 就绪后快照直接给出暴击伤害合计');
    const data = await repository.loadDetailNavigation();
    assert.deepEqual(Array.from(data.catalog), catalog);
    assert.equal(data.heroLevels.get('2'), 7);
    assert.equal(data.heroListKnown, true);
    infos = [{ heroId: 2, level: 8 }];
    assert.equal((await repository.loadDetailNavigation()).heroLevels.get('2'), 8);
    infos = null;
    const offline = await repository.loadDetailNavigation();
    assert.deepEqual(Array.from(offline.catalog), catalog);
    assert.equal(offline.heroListKnown, false);
    assert.equal(offline.heroLevels.size, 0);
    assert.equal(networkCalls, 0);
    assert.equal(repository.getCachedLineupPower(), 100);
    repository.bindHeroSession({ ...heroes }, { ...owner, roleId: '20' });
    assert.equal(repository.loadLineupSnapshot(), null);
    assert.equal(repository.getCachedLineupPower(), null);
    repository.bindHeroSession({ ...heroes }, owner);
    assert.equal(repository.getCachedLineupPower(), 100);
    repository.bindHeroSession(null);
    assert.equal(repository.getCachedLineupPower(), null);
});

test('真实详情仓库按当前卡牌和等级返回战力，升级表绝对值与攻击展示一致', async () => {
    const readRows = (name: string): Array<Record<string, any>> => {
        const table = readRefTable(name);
        return table.v.map((values) => Object.fromEntries(table.k.map((key, i) => [key, values[i]])));
    };
    const cards = readRows('pvpCard');
    const levels = readRows('cardLevelUp');
    const growth = readRows('pvpUnitGrowth');
    const skillPlans = readRows('pvpSkillPlan');
    let heroInfos = [{ heroId: 68001, level: 2 }, { heroId: 68005, level: 10 }, { heroId: 68033, level: 50 }];
    let formations = [{ formationId: 1, selected: true, heroIds: [68001, 68005] }];
    let formationRequests = 0, snapshotWrites = 0, disposedSessions = 0;
    let equipAttack = 0;
    let finishGrowthRead: (rows: typeof growth) => void;
    let growthRead: Promise<typeof growth> | null = null;
    const exports: Record<string, any> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/card/CardRepository.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === './CardDetailPresenter') return detailPresenter;
        if (name === './CardDetailCritDamage') return critDamage;
        if (name === './CardLevelAttr') return levelAttr;
        if (name === './CardUpgradeCost') return upgradeCost;
        if (name === './CardLineupPower') return lineupPower;
        if (name === '../role/RoleEquipPower') return { loadEquipAttack: async () => equipAttack };
        if (name === './CardSkillList') return skillList;
        if (name === '../zcds/model/ZCCombatCatalog') return { getPlayerDeck: () => [] };
        //  详情页的「升级增加全队暴击伤害」读 pvpSkillPlan 的 109001 链。
        if (name === '../../framework/ref/RefUtil') return {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => table === 'pvpSkillPlan' ? skillPlans : [] } },
        };
        if (name === './LineupPresets') return { resolveSelectedDeck };
        if (name === './LineupSnapshot') return {
            writeLineupSnapshot() {
                snapshotWrites++;
            },
            saveLineupSnapshotPower() {},
            readLineupSnapshot: () => null,
        };
        if (name === './FormationService') return {
            fetchFormations: async () => { formationRequests++; return formations; },
            getCachedFormations: () => formations,
            // `resetFormationSession()` 在 `loadDetailNavigation` 里清会话缓存；沙箱不给就会
            // 变成「is not a function」——报错点在仓库内部，看起来像被测代码坏了。
            resetFormationSession: () => {},
        };
        if (name === './CardLineupDecks') return {
            currentDeckBonuses: () => ({}),
            loadMineLevelUpRows: async () => [],
            loadPvpHeroLevelCaps: async () => new Map(),
            loadPvpCardRawRow: async (id: string) => cards.find(card => String(card.id) === id),
            loadPvpCardRawRows: async () => cards,
            loadPvpCatalogCards: async () => cards.map(card => ({ ...card, id: String(card.id) })),
            loadCardLevelUpRows: async () => levels,
            loadPvpUnitGrowthRows: () => growthRead ?? Promise.resolve(growth),
            loadArmySkillLevelUpRows: async () => [],
        };
        if (name === './CardLineupTypes') return { deployableLineupCards, resolveCardDisplayLevel, lineupCritDamageBonus, ZCCardType };
        if (name === './CardMineUpgrade') return mineUpgrade;
        return {};
    } });
    const repository = new exports.RuntimeCardRepository();
    repository.bindHeroSession({
        getCachedPvpHeroInfo: () => null, getCachedPvpHeroInfos: () => heroInfos,
        dispose: () => { disposedSessions++; },
    }, { serverId: '1', roleId: '10' });
    repository.loadArtConfig = async () => ({});
    for (const row of levels) {
        const detail = await repository.loadCardDetail(String(row.id), row.level);
        const attack = row.attrList.find((attr: { statId: string }) => attr.statId === 'attack').value;
        assert.equal(detail.stats.find((stat: { key: string }) => stat.key === 'attack').value, String(attack), `${row.id} Lv.${row.level}`);
        assert.equal(detail.powerText, lineupPower.formatPowerText(attack), `${row.id} Lv.${row.level}`);
    }
    assert.equal((await repository.loadCardDetail('68007', 47)).powerText, '10.27K');
    for (const id of ['2001', '2002']) {
        assert.equal((await repository.loadCardDetail(id, 0)).powerText, '0');
    }
    //  暴击伤害按卡牌稀有度每级给固定百分点：绿 0.5 / 蓝 1 / 紫 2 / 金 3，取「目标等级」那一行。
    assert.equal((await repository.loadCardDetail('68001', 2)).critDamageGain, 0.5, '绿卡 68001 升到 3 级 +0.5%');
    assert.equal((await repository.loadCardDetail('68003', 12)).critDamageGain, 1, '蓝卡 68003 升到 13 级 +1%');
    assert.equal((await repository.loadCardDetail('68033', 50)).critDamageGain, 0, '满级没有下一档');
    assert.equal((await repository.loadCardDetail('2001', 1)).critDamageGain, 0, '建筑卡不在暴击链上');
    const lineup = await repository.loadLineup(false);
    assert.equal(lineup.power, 17 + 322, '只统计上阵卡，未上阵的 Lv.50 卡不计入');
    assert.equal(lineup.critDamageBonus, 21, '68001 Lv.2 累计 1 + 68005 Lv.10 累计 20');
    heroInfos = [{ heroId: 68001, level: 10 }, ...heroInfos.slice(1)];
    assert.equal((await repository.loadLineup(false, false)).power, 75 + 322, '升级后使用最新等级');
    assert.equal((await repository.loadLineup(false, false)).critDamageBonus, 25, '升级后按新等级重算暴击伤害');
    assert.equal(formationRequests, 1, '升级重算战力不请求阵型');
    const cachedFormations = formations;
    formations = null;
    assert.equal((await repository.loadLineup(false, false)).formationsKnown, false);
    assert.equal(formationRequests, 1, '没有缓存也不因升级补发阵型请求');
    formations = cachedFormations;
    formations = [{ formationId: 1, selected: true, heroIds: [68033] }];
    // 68033 金战士，Lv.50 按 cardLevelUp 绝对攻击计入阵容。
    assert.equal((await repository.loadLineup(false)).power, 11578, '切换出战阵容后重算');
    assert.equal((await repository.loadLineup(false)).critDamageBonus, 150, '68033 Lv.50 金卡累计 150');
    assert.equal(await repository.loadLineupPower(), 11578, '主界面共用同一战力结果');
    equipAttack = 123;
    assert.equal(await repository.refreshLineupPower(), 11578 + 123, '装备攻击力并入阵容战力');
    assert.equal(await repository.loadLineupPower(), 11578 + 123, '战力缓存同步为含装备攻击的新值');
    equipAttack = 0;
    formations = [{ formationId: 1, selected: true, heroIds: [] }];
    const emptyLineup = await repository.loadLineup(false);
    assert.equal(emptyLineup.power, 0, '明确下阵后清零');
    assert.equal(emptyLineup.critDamageBonus, 0, '空阵容的暴击伤害加成为 0');
    const previousWrites = snapshotWrites;
    assert.ok(previousWrites > 0, '当前会话的权威阵容已写入快照');
    const oldLineup = repository.loadLineup(false);
    const oldBoard = repository.loadBoard(false);
    const nextSession = { dispose: () => { disposedSessions++; }, getCachedPvpHeroInfos: () => null };
    repository.bindHeroSession(nextSession);
    repository.bindHeroSession(nextSession);
    assert.equal(disposedSessions, 1, '更换会话只释放旧实例，同一实例重复绑定不释放');
    await Promise.all([
        assert.rejects(oldLineup, /卡牌会话已结束/),
        assert.rejects(oldBoard, /卡牌会话已结束/),
    ]);
    assert.equal(snapshotWrites, previousWrites, '旧会话的阵容异步结果不得写回快照');
    repository.bindHeroSession(null);
    assert.equal(disposedSessions, 2, '登出释放当前实例');

    repository.bindHeroSession({ getCachedPvpHeroInfos: () => heroInfos, dispose() {} }, { serverId: '1', roleId: '10' });
    growthRead = new Promise(resolve => {
        finishGrowthRead = resolve;
    });
    formations = cachedFormations;
    const oldPower = repository.loadLineup(false, false);
    await new Promise<void>(resolve => setImmediate(resolve));
    repository.bindHeroSession(nextSession, { serverId: '1', roleId: '20' });
    finishGrowthRead(growth);
    await assert.rejects(oldPower, /卡牌会话已结束/);
    assert.equal(repository.getCachedLineupPower(), null, '角色切换后，旧战力计算不能写入内存缓存');
    assert.equal(snapshotWrites, previousWrites, '角色切换后，旧战力计算不能写入快照');
});
