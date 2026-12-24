/**
 * 角色天赋（`assets/script/app/role/Militia*`）的单测。
 *
 * 覆盖**判定层**（`MilitiaTable` / `MilitiaTypes`，零 `cc`，规则 78）+ 一张真表端到端
 * （`assets/remoteRef/leadLevel.json`）—— 只测纯函数，不碰引擎。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
    buildMilitiaSnapshot,
    canAffordOf,
    focusIndexOf,
    parseMilitiaLevelRows,
    parseMilitiaModifiers,
    rowOfLevel,
    talentAttrsOf,
    talentCellsOf,
    talentDescsOf,
    talentDetailOf,
    talentIconKeyOf,
    talentStateOf,
} from '../assets/script/app/role/MilitiaTable';
import * as MilitiaTable from '../assets/script/app/role/MilitiaTable';
import * as MilitiaTypes from '../assets/script/app/role/MilitiaTypes';
import type { IMilitiaLevelRow } from '../assets/script/app/role/MilitiaTypes';
import { LEAD_LEVEL_ID } from '../assets/script/app/role/MilitiaTypes';
import { UpgradeHeroResult, type UpgradeHeroResultEvent } from '../assets/script/app/card/CardUpgradeResults';
import { NetRequestStatus, toCount } from '../assets/script/app/net/RequestGuard';
import { loadTsModule } from './helpers/cc-sandbox';

/** 列式表（`{k, v, c:1}`）→ 行对象数组（与 `RefUtil.compressKeyRefDataFix` 同形）。 */
function rowsOf(relPath: string): Array<Record<string, unknown>> {
    const json = JSON.parse(readFileSync(relPath, 'utf8')) as { k: string[]; v: unknown[][] };
    return json.v.map((cells) => {
        const row: Record<string, unknown> = {};
        json.k.forEach((key, i) => { row[key] = cells[i]; });
        return row;
    });
}

const levelRows = parseMilitiaLevelRows(rowsOf('assets/remoteRef/leadLevel.json'));
const modifiers = parseMilitiaModifiers(rowsOf('assets/remoteRef/skillAttrModifier.json'));

/** 手搓三行（1/2/3 级），用于不依赖真表的定点断言。 */
function fixture(): IMilitiaLevelRow[] {
    return parseMilitiaLevelRows([
        { id: LEAD_LEVEL_ID, level: 1, costGoldCnt: 80, costItemID: 18001, costItemNum: 10, modifyDesc: '', attrList: null, icon: '图标_民兵天赋_21', modify: null },
        { id: LEAD_LEVEL_ID, level: 2, costGoldCnt: 85, costItemID: 18001, costItemNum: 10, modifyDesc: '僵尸种族：攻击+3%，生命+3%', attrList: [], icon: '图标_民兵天赋_1', modify: [26610107] },
        { id: LEAD_LEVEL_ID, level: 3, costGoldCnt: 90, costItemID: 18001, costItemNum: 10, modifyDesc: '', attrList: [26610101], icon: '图标_民兵天赋_2', modify: null },
        // 老民兵行 ⇒ 必须被过滤掉
        { id: 66014, level: 1, costGoldCnt: 500, costItemID: 16014, costItemNum: 75, modifyDesc: '', attrList: null, icon: 'x', modify: null },
    ]);
}

test('行解析：只留主角等级行（id=1001），按等级升序', () => {
    const rows = fixture();
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((r) => r.level), [1, 2, 3]);
    assert.ok(rows.every((r) => r.id === LEAD_LEVEL_ID));
});

test('真表：主角 201 级，1 级起、201 级止', () => {
    assert.ok(levelRows.length > 0, 'leadLevel 表里必须能解析出主角的行');
    assert.equal(levelRows[0].level, 1);
    assert.equal(levelRows[levelRows.length - 1].level, levelRows.length);
    assert.equal(levelRows.length, 201);
    assert.ok(levelRows.every((r) => r.id === LEAD_LEVEL_ID));
});

test('三态 + 图标后缀：已解锁带 _1，未解锁带 _0', () => {
    assert.equal(talentStateOf(1, 1), 'current');
    assert.equal(talentStateOf(1, 3), 'unlocked');
    assert.equal(talentStateOf(5, 3), 'locked');

    const rows = fixture();
    assert.equal(talentIconKeyOf(rows[0], 1), '图标_民兵天赋_21_1'); // 1 级已解锁
    assert.equal(talentIconKeyOf(rows[2], 1), '图标_民兵天赋_2_0');  // 3 级未解锁
});

test('列表：等级降序（最高级在最上）', () => {
    const cells = talentCellsOf(fixture(), 1, modifiers);
    assert.deepEqual(cells.map((c) => c.level), [3, 2, 1]);
    assert.equal(cells[2].state, 'current');
    assert.equal(cells[1].isNext, true, '2 级是「下一级」');
});

test('焦点：优先「下一级」，没有则退「当前级」', () => {
    const cells = talentCellsOf(fixture(), 1, modifiers);
    assert.equal(focusIndexOf(cells, 1), 1, '下一级 = 2 级，索引 1（降序）');

    const maxed = talentCellsOf(fixture(), 3, modifiers);
    assert.equal(focusIndexOf(maxed, 3), 0, '已到顶：退回当前级（3 级在索引 0）');
});

test('effect：以 modify 优先，退回 attrList', () => {
    const cells = talentCellsOf(fixture(), 1, modifiers);
    const lv2 = cells.find((c) => c.level === 2)!;
    assert.equal(lv2.hasEffect, true);
    // modify[0] = 26610107（不是 attrList 的 26610101）⇒ 名字必须来自 modify 那条。
    assert.equal(lv2.effectName, modifiers.get(26610107)?.name ?? '');
    assert.equal(lv2.effectName, '僵尸强化');
    assert.equal(lv2.effectDesc, '僵尸种族：攻击+3%，生命+3%');
    const lv3 = cells.find((c) => c.level === 3)!;
    assert.equal(lv3.effectName, '暴击强化');
    assert.equal(lv3.effectDesc, '角色暴击+0.25%');
});

test('消耗判定：金币与道具都要够', () => {
    const row = rowOfLevel(fixture(), 1)!;
    assert.equal(canAffordOf(row, 80, 10), true);
    assert.equal(canAffordOf(row, 79, 10), false);
    assert.equal(canAffordOf(row, 80, 9), false);
    assert.equal(canAffordOf(null, 9999, 9999), false);
});

test('详情：消耗取 lv-1 那一行（升到 lv 的价写在上一级）', () => {
    const rows = fixture();
    const detail = talentDetailOf(rows, 1, 2, 100, 10, modifiers)!;
    assert.equal(detail.level, 2);
    assert.equal(detail.goldNeed, 80, '升到 2 级花的是 1 级那行的 80');
    assert.equal(detail.itemNeed, 10);
    assert.equal(detail.activatable, true, 'lv === cur+1 ⇒ 可激活');
    assert.equal(detail.canAfford, true);

    const notNext = talentDetailOf(rows, 1, 3, 100, 10, modifiers)!;
    assert.equal(notNext.activatable, false, '不是下一级 ⇒ 不给激活');
});

test('详情：点位未解锁的等级时图标后缀按该等级判', () => {
    const detail = talentDetailOf(fixture(), 1, 3, 0, 0, modifiers)!;
    assert.equal(detail.iconKey, '图标_民兵天赋_2_0');
    assert.equal(detail.canAfford, false);
});

test('快照：红点按当前等级行的消耗判', () => {
    const snap = buildMilitiaSnapshot(fixture(), 1, modifiers, 100, 10);
    assert.equal(snap.redDot, 1);
    assert.equal(buildMilitiaSnapshot(fixture(), 1, modifiers, 79, 10).redDot, 0);
    assert.equal(buildMilitiaSnapshot(fixture(), 0, modifiers, 999, 999).level, 1, '等级读不到兜 1');
});

test('总览：属性聚合走 armyTalent 显示名，并按数据键区分单位', () => {
    // 真表：1、2 级没有 attrList，3 级起有 ⇒ 当前 3 级只聚合出 3 级的「角色暴击+0.25%」。
    assert.deepEqual(talentAttrsOf(levelRows, 3, modifiers), ['角色暴击+0.25%']);

    const mixed = talentAttrsOf(parseMilitiaLevelRows([
        { id: LEAD_LEVEL_ID, level: 1, attrList: [26610103], modify: [] },
        { id: LEAD_LEVEL_ID, level: 2, attrList: [26610103], modify: [] },
        { id: LEAD_LEVEL_ID, level: 3, attrList: [26610104], modify: [] },
        { id: LEAD_LEVEL_ID, level: 4, attrList: [26610105], modify: [] },
        { id: LEAD_LEVEL_ID, level: 5, attrList: [26610108], modify: [] },
    ]), 5, modifiers);
    assert.deepEqual(mixed, ['角色生命+400', '角色攻击+10', '角色攻速-0.005s', '角色攻击+5%', '角色生命+5%']);
});

test('真表：角色天赋全表文案不再出现「民兵」', () => {
    const cells = talentCellsOf(levelRows, 201, modifiers);
    for (const cell of cells) {
        if (cell.hasEffect) assert.ok(cell.effectName.length > 0, `${cell.level} 级缺效果名`);
        assert.ok(!cell.effectDesc.includes('民兵'), `${cell.level} 级描述仍含民兵：${cell.effectDesc}`);
    }
    for (const line of talentAttrsOf(levelRows, 201, modifiers)) assert.ok(!line.includes('民兵'), line);
    for (const line of talentDescsOf(levelRows, 201)) assert.ok(!line.includes('民兵'), line);
});

test('总览：描述列表取 modifyDesc（只含有 modify 的行）', () => {
    const descs = talentDescsOf(fixture(), 3);
    assert.deepEqual(descs, ['僵尸种族：攻击+3%，生命+3%'], '只有 2 级有 modify');
    assert.deepEqual(talentDescsOf(fixture(), 1), [], '1 级还没解锁任何 modify');
});

test('仓库：天赋等级与升级走 PVP 英雄 1001（leadLevel + CmdPvpHeroUpLevelReqMsg）', async () => {
    let heroLevel: number | null = null;
    const loadedHeroIds: number[] = [];
    const upgraded: Array<{ heroId: number; caller: object }> = [];
    const applied: Array<{ heroId: number; level: number }> = [];
    let upgradeResult: UpgradeHeroResultEvent = { kind: UpgradeHeroResult.Success, heroId: LEAD_LEVEL_ID, level: 2 };
    const leadRows = [
        { id: LEAD_LEVEL_ID, level: 1, costGoldCnt: 80, costItemID: 18001, costItemNum: 10, modifyDesc: '', attrList: [], icon: '图标_民兵天赋_21', modify: [] },
        { id: LEAD_LEVEL_ID, level: 2, costGoldCnt: 85, costItemID: 18002, costItemNum: 12, modifyDesc: '僵尸种族：攻击+3%，生命+3%', attrList: [], icon: '图标_民兵天赋_7', modify: [26610107] },
        { id: LEAD_LEVEL_ID, level: 3, costGoldCnt: 90, costItemID: 18003, costItemNum: 15, modifyDesc: '', attrList: [26610101], icon: '图标_民兵天赋_1', modify: [] },
    ];
    const modifierRows = rowsOf('assets/remoteRef/skillAttrModifier.json');
    const bag = new Map<string, number>([['18001', 15], ['18002', 0]]);
    const { exports, unresolved } = loadTsModule<{
        militiaRepository: {
            loadTables(): Promise<void>;
            level(): number;
            snapshot(): ReturnType<typeof buildMilitiaSnapshot>;
            overview(): { attrs: string[]; descs: string[] };
            detailOf(level: number): ReturnType<typeof talentDetailOf>;
            requestLevelUp(caller: object, heroId?: number): Promise<NetRequestStatus>;
        };
    }>('assets/script/app/role/MilitiaRepository.ts', {
        modules: {
            '/RefUtil': {
                RefUtil: {
                    instance: {
                        getRefAllAsync: async (table: string) => (table === 'leadLevel' ? leadRows : modifierRows),
                    },
                },
            },
            '/CardRepository': {
                cardRepository: {
                    loadHeroLevel: async (heroId: number) => {
                        loadedHeroIds.push(heroId);
                        return heroLevel;
                    },
                    getCachedHeroLevel: (heroId: number) => (heroId === LEAD_LEVEL_ID ? heroLevel : null),
                    upgradeHero: async (heroId: number, caller: object) => {
                        upgraded.push({ heroId, caller });
                        return upgradeResult;
                    },
                    applyHeroLevel: (heroId: number, level: number) => {
                        applied.push({ heroId, level });
                        if (heroId === LEAD_LEVEL_ID) heroLevel = level;
                    },
                },
            },
            '/CardUpgradeResults': { UpgradeHeroResult },
            '/ItemBag': { readItemCounts: () => bag },
            '/CacheMgr': {
                CacheMgr: {
                    instance: {
                        getTlCmdRole: () => [{ gold: 100 }],
                        getCmdArmyLevel: () => {
                            throw new Error('不应再读取老民兵 CmdArmyLevel');
                        },
                    },
                },
            },
            '/RequestGuard': { NetRequestStatus, toCount },
            '/MilitiaTable': MilitiaTable,
            '/MilitiaTypes': MilitiaTypes,
        },
    });
    assert.deepEqual(unresolved, []);
    const repo = exports.militiaRepository;

    await repo.loadTables();
    assert.deepEqual(loadedHeroIds, [LEAD_LEVEL_ID]);
    assert.equal(repo.level(), 1, '英雄列表未含 1001 时按 1 级起步');
    assert.equal(repo.snapshot().redDot, 1, '1 级升 2 级材料足够时应亮红点');

    const lv2Detail = repo.detailOf(2)!;
    assert.equal(lv2Detail.activatable, true, '默认 1 级时 2 级必须可激活');
    assert.equal(lv2Detail.itemId, 18001, '消耗道具取上一级（1 级行）配置');
    assert.equal(lv2Detail.itemOwned, 15, '持有数按上一级 costItemID 查背包');
    assert.equal(lv2Detail.canAfford, true);

    const caller = {};
    assert.equal(await repo.requestLevelUp(caller), NetRequestStatus.Ok);
    assert.deepEqual(upgraded, [{ heroId: LEAD_LEVEL_ID, caller }]);
    assert.deepEqual(applied, [{ heroId: LEAD_LEVEL_ID, level: 2 }]);
    assert.equal(repo.level(), 2);
    assert.deepEqual(repo.overview().descs, ['僵尸种族：攻击+3%，生命+3%']);

    upgradeResult = { kind: UpgradeHeroResult.Offline };
    assert.equal(await repo.requestLevelUp(caller), NetRequestStatus.Offline);
    upgradeResult = { kind: UpgradeHeroResult.Failed };
    assert.equal(await repo.requestLevelUp(caller), NetRequestStatus.Failed);
    assert.equal(applied.length, 1, '离线或失败时不得写回缓存等级');
});
