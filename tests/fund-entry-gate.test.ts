/**
 * 成长基金入口显示闸（`open` 表 `refId = 714`）。
 *
 * 需求（2026-12-23）：*「功能开启调整：成长基金通过格子 252 后再解锁」*。
 *
 * 口径（与章节入口 712 同型，成长基金入口没有「压暗挂锁」形态 ⇒ 走 visibleCondition 显示闸）：
 *  · 714 行在运行时真源 `refSmallAll.json` 的 open 块里，`visibleCondition` 是 `passCell(1, 252)`；
 *  · `condition` 留空（没有压暗挂锁形态，不再叠一层解锁条件）；
 *  · 未通过 252 隐藏，通过后显示；仅花钱解锁 252 不算；缺行 / 表读不到 ⇒ 不隐藏。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FUND_ENTRY_OPEN_REF_ID, findFundEntryRow, isFundEntryVisible } from '../assets/script/app/main/FundEntryGate';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    evaluateEntranceCondition,
    EntranceConditionVerdict,
} from '../assets/script/app/main/MainEntranceVisible';
import type { EntrancePlayerState, EntranceVisibleRow } from '../assets/script/app/main/MainEntranceVisible';

const CELL_1_4 = { chapter: 1, cellId: 252 } as const;
const LEVEL_1_4_ID = 10004;

function state(
    passed: readonly (readonly [number, number])[] = [],
    overrides: Partial<EntrancePlayerState> = {},
): EntrancePlayerState {
    const set = new Set(passed.map(([chapter, cellId]) => `${chapter}:${cellId}`));
    return {
        ...EMPTY_ENTRANCE_PLAYER_STATE,
        hasRole: true,
        roleLevel: 1,
        isChapterCellPassed: (chapter: number, cellId: number) => set.has(`${chapter}:${cellId}`),
        isChapterCellUnlocked: (chapter: number, cellId: number) => set.has(`${chapter}:${cellId}`),
        isLevelPassed: () => false,
        ...overrides,
    };
}

/** 运行时真正读的那份：`refSmallAll.json` 的 `open` 块（同目录 `open.json` 是死文件）。 */
function runtimeOpenRows(): EntranceVisibleRow[] {
    const small = JSON.parse(readFileSync('assets/remoteRef/refSmallAll.json', 'utf8')) as {
        open: { k: string[]; v: unknown[][]; c: number };
    };
    assert.equal(small.open.c, 1, 'open 块必须是 c:1 压缩格式，缺 c 会被当空表读');
    return small.open.v.map((row) => {
        const entry: Record<string, unknown> = {};
        small.open.k.forEach((key, index) => { entry[key] = row[index]; });
        return entry as EntranceVisibleRow;
    });
}

function rowOf(refId: number): EntranceVisibleRow | undefined {
    return runtimeOpenRows().find((row) => Number(row.refId) === refId);
}

// ============================================================
// ① 表
// ============================================================

test('功能开启表里有 714「成长基金」：belond=0 / type=2 / 显示条件 = passCell(1, 252)', () => {
    assert.equal(FUND_ENTRY_OPEN_REF_ID, 714, '表里分配的是 714（713 是招募）');

    const row = rowOf(714);
    assert.ok(row, 'assets/remoteRef/refSmallAll.json 的 open 块里没有 714（运行时只读这一份，open.json 是死文件）');
    assert.equal(row!.name, '成长基金');
    assert.equal(row!.belond, 0, 'belond 必须是 0：成长基金固定在 TopHud，不进左右入口列');
    assert.equal(row!.type, 2, '纯条件载体（同 701 / 702 / 712）');
    assert.equal(row!.tipShow, '通关第4关解锁');

    const conditions = row!.visibleCondition ?? [];
    assert.equal(conditions.length, 1, `显示条件应恰好一条，实际 ${JSON.stringify(conditions)}`);
    assert.equal(conditions[0].type, 'passCell',
        '通过格子 252 才放开（不是 unlockCell——花钱解锁但没通过不算）');
    assert.equal(conditions[0].param?.chapter, CELL_1_4.chapter, '章节 id = 1');
    assert.equal(conditions[0].param?.cellId, CELL_1_4.cellId, '门槛是第 1 章格子 252');
    assert.deepEqual(row!.condition ?? [], [], 'condition（解锁条件）留空：成长基金没有压暗挂锁形态');
});

test('工程内两份 open 数据同步（死文件 open.json 与运行时 refSmallAll 的 open 块）', () => {
    const rows = JSON.parse(readFileSync('assets/remoteRef/open.json', 'utf8')) as EntranceVisibleRow[];
    const row = rows.find((entry) => Number(entry.refId) === 714);
    assert.ok(row, 'assets/remoteRef/open.json 里没有 714');
    assert.deepEqual(row!.visibleCondition, rowOf(714)!.visibleCondition, '与运行时那份（refSmallAll）条件不一致');
    assert.deepEqual(row!.condition ?? [], [], '与运行时那件的 condition 留空口径不一致');
});

test('格子 252 就是第 1 章第 4 关的节点代表格', () => {
    const table = JSON.parse(readFileSync('assets/remoteRef/levelInfo.json', 'utf8')) as {
        k: string[]; v: unknown[][];
    };
    const idAt = table.k.indexOf('levelId');
    const chapterAt = table.k.indexOf('levelChapter');
    const stageAt = table.k.indexOf('chapterStage');
    const row = table.v.find((entry) => Number(entry[idAt]) === LEVEL_1_4_ID);
    assert.ok(row, 'levelInfo 里没有 10004');
    assert.equal(Number(row![chapterAt]), 1);
    assert.equal(Number(row![stageAt]), 4);

    const map = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8')) as {
        sites: { cellId: number; type: string; configId?: string; buildingId?: string }[];
    };
    const carriers = map.sites.filter((site) => String(site.configId).trim() === String(LEVEL_1_4_ID));
    const withBuilding = carriers.filter((site) => String(site.buildingId ?? '').trim());
    assert.deepEqual(withBuilding.map((site) => site.cellId), [CELL_1_4.cellId],
        '1-4 节点代表格必须是带 buildingId 的 252');
});

// ============================================================
// ② 判定
// ============================================================

test('通过格子 252 之前成长基金入口不出现；通过之后出现', () => {
    const rows = runtimeOpenRows();
    assert.equal(isFundEntryVisible(rows, state([])), false, '一关都没通就不该显示成长基金入口');
    assert.equal(isFundEntryVisible(rows, state([[CELL_1_4.chapter, CELL_1_4.cellId]])), true, '通过 252 之后显示');
    assert.equal(
        isFundEntryVisible(rows, state([[1, 328], [CELL_1_4.chapter, CELL_1_4.cellId]])), true,
        '跨章节常驻：账号级位图记住',
    );
    assert.equal(isFundEntryVisible(rows, state([[1, 328]])), false, '只通了其它格不算');
});

test('「解锁」不算：只花钱解锁 252 格子、没通过，成长基金入口不出现', () => {
    const rows = runtimeOpenRows();
    const unlockedOnly = state([], {
        isChapterCellUnlocked: (chapter: number, cellId: number) =>
            chapter === CELL_1_4.chapter && cellId === CELL_1_4.cellId,
        isChapterCellPassed: () => false,
    });
    assert.equal(isFundEntryVisible(rows, unlockedOnly), false,
        '条件类型是 passCell，`isChapterCellUnlocked` 说是也不放行（两条判据各管各的）');
});

test('缺行 / 表读不到 ⇒ 不隐藏（没配不等于要藏入口）', () => {
    assert.equal(isFundEntryVisible([], state([])), true, '空表');
    assert.equal(isFundEntryVisible(null, state([])), true, '表读不到');
    const others: EntranceVisibleRow[] = [{ refId: 712, visibleCondition: [] }];
    assert.equal(isFundEntryVisible(others, state([])), true, '表在、但没 714 这一行');
});

test('门槛在 `condition` 上**不**影响显示（那是「显示但上锁」的另一级闸）', () => {
    const rows: EntranceVisibleRow[] = [{
        refId: 714,
        visibleCondition: [],
        condition: [{ type: 'passCell', param: { chapter: CELL_1_4.chapter, cellId: CELL_1_4.cellId } }],
    } as EntranceVisibleRow];
    assert.equal(isFundEntryVisible(rows, state([])), true,
        '换成 condition 就只是「压暗挂锁」，入口不会消失 —— 这条钉住判据方向');
});

test('条件类型拼错按「不满足」处理（与全工程口径一致，排障看 console.warn）', () => {
    const verdict = evaluateEntranceCondition(
        { type: 'passCel', param: { chapter: CELL_1_4.chapter, cellId: CELL_1_4.cellId } },
        state([[CELL_1_4.chapter, CELL_1_4.cellId]]),
    );
    assert.equal(verdict, EntranceConditionVerdict.Fail,
        '未识别类型一律 Fail（`MainEntranceVisible` 会打 warn）；表里拼错的表现是入口永远不出现');
});

test('`findFundEntryRow` 只认 refId，不认位置', () => {
    const rows = runtimeOpenRows();
    const row = findFundEntryRow(rows);
    assert.equal(row?.refId, 714);
    assert.equal(findFundEntryRow([{ refId: 712 }]), null);
});

// ============================================================
// ③ 接线（源码守卫：少一处入口就永远不出现 / 永远出现）
// ============================================================

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

test('FundEntry 组件提供显示闸接口，点击入口仍只发 Open 意图', () => {
    const source = read('assets/script/app/fund/FundEntry.ts');
    assert.match(source, /setGateVisible\(visible: boolean\): void \{\s*this\.node\.active = visible;/, '缺少显示闸方法');
    assert.match(source, /EventMgr\.instance\.emit\(FundEvent\.Open\)/, '入口点击意图不应被改写');
});

test('MainPage：prefab 绑定 fundEntry，组合层推布尔经组件 setGateVisible 落到节点显隐', () => {
    const source = read('assets/script/app/main/MainPage.ts');
    assert.match(source, /import \{ FundEntry \} from '\.\.\/fund\/FundEntry';/, 'MainPage 没接 FundEntry 组件类型');
    assert.match(source, /@property\(\{ type: FundEntry,[^}]*\}\)\s*fundEntry: FundEntry = null!;/, 'MainPage 缺 fundEntry 绑定属性');
    assert.match(source, /setFundEntryVisible\(visible: boolean\): void \{[\s\S]*?this\.fundEntry\.setGateVisible\(visible\);/, '页面没暴露注入接口');
});

test('组合层：挂载时 + 章节/关卡变化 + 节流补拍都会重算成长基金入口显示闸', () => {
    const composition = read('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(composition, /import \{[^}]*queryFundEntryVisibleSync[^}]*\} from '\.\.\/\.\.\/main\/MainFeatureAccess';/,
        '没接 MainFeatureAccess 的同步判据');
    const prepare = composition.slice(composition.indexOf('private prepareViews('), composition.indexOf('private mountAdventure('));
    assert.match(prepare, /main\.initialize\(this\.resources\);\s*this\.refreshFundEntryVisible\(\);/, '挂载首屏没推一次');
    const chapterRefresh = composition.slice(composition.indexOf('private refreshTerritoryChapterEntry('), composition.indexOf('private refreshFundEntryVisible('));
    assert.match(chapterRefresh, /this\.refreshFundEntryVisible\(\);/, '章节入口刷新时没一并刷新成长基金入口');
    const fallback = composition.slice(composition.indexOf('private async refreshFundEntryVisibleFromConfig('));
    assert.match(fallback, /isFundEntryVisible\(rows, featurePlayerState\(\)\)/, '表冷补读后没走同一判据');
    assert.match(fallback, /if \(this\.isDisposed \|\| this\.mainPageView !== main \|\| !rows\) return;/, 'await 后没查失效');
});

test('ArenaRoot.prefab：MainPage.fundEntry 绑定到 TopHud/FundEntry 的 FundEntry 组件', () => {
    const data = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8')) as Array<Record<string, any>>;
    const mainPage = data.find((o) => o && o.fundEntry !== undefined);
    assert.ok(mainPage?.fundEntry?.__id__ !== undefined, 'MainPage 未绑定 fundEntry');
    const comp = data[mainPage.fundEntry.__id__];
    assert.ok(comp, 'fundEntry 指向的组件不存在');
    assert.ok(comp.button && comp.redDot, 'fundEntry 必须指向挂 button/redDot 的 FundEntry 组件');
    const node = data[comp.node.__id__];
    assert.equal(node._name, 'FundEntry');
    assert.equal(data[node._parent.__id__]._name, 'TopHud');
    assert.equal(node._active, true, 'prefab 默认保持可见：表冷时由组合层同步判据决定显隐，不把缺表当隐藏');
});
