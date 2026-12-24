/**
 * 起始格「章节」气泡的显示闸（`open` 表 `refId = 712`）。
 *
 * 需求（2026-12-23）：*「章节按钮从原第1-9解锁激活，改成第1-1（passcell id 328）通过后就展示出来，
 * 同步相关的配置表」* ⇒ 712 的 `visibleCondition` 从 `passCell(1, 47)`（1-9 代表格）改成
 * `passCell(1, 328)`（1-1 代表格），`tipShow` 同步改为「通关第1章第1关后显示」。
 *
 * 需求（2026-12-10）：*「章节气泡隐藏，在玩家激活 1-9 后再显示，才可以点击打开章节弹窗，
 * 也同步进功能开放表内」*。
 * 2026-12-11 17:5x 用户改口径：*「章节按钮的通过解锁条件 是 1-9 关通过才解锁，现在丢失了解锁功能？」*
 *   ⇒ 条件类型从 `territoryLevelActivated` 改成 **`territoryLevel`**（通关）；
 *     同时发现 712 行**从来没进过 `refSmallAll.json` 的 open 块**（只写进了死文件 open.json），
 *     运行时查不到这一行 ⇒ `isChapterEntryVisible` 走「没配 = 不隐藏」⇒ 闸等于没有。
 *
 * 钉四件事：
 *  ① 表里真有 712（在**运行时那份** refSmallAll 里），且门槛在 **visibleCondition**（显示条件）上；
 *  ② 通关 1-1 之前不可见、之后可见；旧门槛 1-9 通过也不再放行；
 *  ③ 缺行 / 表读不到 ⇒ **不隐藏**（老功能表里大量只是登记的行，不能因为没配就藏入口）；
 *  ④ 判据方向对：`condition` 上的门槛**不**参与显示判定（那个语义是「显示但上锁」）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CHAPTER_ENTRY_OPEN_REF_ID, findChapterEntryRow, isChapterEntryVisible } from '../assets/script/app/main/ChapterEntryGate';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    evaluateEntranceCondition,
    EntranceConditionVerdict,
} from '../assets/script/app/main/MainEntranceVisible';
import type { EntrancePlayerState, EntranceVisibleRow } from '../assets/script/app/main/MainEntranceVisible';

/** 1-1 的领地关卡 id（`levelInfo`：10000 + 关序号，10001 = 第 1 章第 1 关）。 */
const LEVEL_1_1_ID = 10001;
/** 第 1 章第 9 关的节点代表格（旧门槛，2026-12-23 已不再使用）。 */
const CELL_1_9 = { chapter: 1, cellId: 47 } as const;
/** 第 1 章第 1 关的节点代表格：712 的门槛是 `passCell(1, 328)`。 */
const CELL_1_1 = { chapter: 1, cellId: 328 } as const;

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

test('功能开启表里有 712「章节入口」：belond=0 / type=2 / 显示条件 = passCell(1, 328)', () => {
    assert.equal(CHAPTER_ENTRY_OPEN_REF_ID, 712, '表里分配的是 712（711 是排位赛）');

    const row = rowOf(712);
    assert.ok(row, 'assets/remoteRef/refSmallAll.json 的 open 块里没有 712（运行时只读这一份，open.json 是死文件）');
    assert.equal(row!.name, '章节入口');
    assert.equal(row!.belond, 0, 'belond 必须是 0：气泡不是入口列的一格，别让它多长一颗图标');
    assert.equal(row!.type, 2, '纯条件载体（同 701 / 702）');

    const conditions = row!.visibleCondition ?? [];
    assert.equal(conditions.length, 1, `显示条件应恰好一条，实际 ${JSON.stringify(conditions)}`);
    assert.equal(conditions[0].type, 'passCell',
        '1-1 **通关**才放开（不是 unlockCell——那一档打完之前就能花钱解锁，气泡会提前出现）');
    assert.equal(conditions[0].param?.chapter, CELL_1_1.chapter, '章节 id = 1');
    assert.equal(conditions[0].param?.cellId, CELL_1_1.cellId, '门槛是第 1 章第 1 关节点代表格（328）');
    assert.deepEqual(row!.condition ?? [], [], 'condition（解锁条件）留空：气泡没有「压暗挂锁」这种形态');
});

test('工程内两份 open 数据同步（死文件 open.json 与运行时 refSmallAll 的 open 块）', () => {
    // 策划中间产物 `doc/塔防数据配置/json/client/open.json` 在仓库外，测试不依赖它（换机器就没有）；
    // 仓库内这两份必须一致，否则「按 open.json 查表」的排障会得出相反结论。
    const rows = JSON.parse(readFileSync('assets/remoteRef/open.json', 'utf8')) as EntranceVisibleRow[];
    const row = rows.find((entry) => Number(entry.refId) === 712);
    assert.ok(row, 'assets/remoteRef/open.json 里没有 712');
    assert.deepEqual(row!.visibleCondition, rowOf(712)!.visibleCondition, '与运行时那份（refSmallAll）条件不一致');
});

test('1-1 在关卡表里就是「第 1 章第 1 关」（10000 + 1），且 328 是 1-1 的节点代表格', () => {
    const table = JSON.parse(readFileSync('assets/remoteRef/levelInfo.json', 'utf8')) as {
        k: string[]; v: unknown[][];
    };
    const idAt = table.k.indexOf('levelId');
    const chapterAt = table.k.indexOf('levelChapter');
    const stageAt = table.k.indexOf('chapterStage');
    const row = table.v.find((entry) => Number(entry[idAt]) === LEVEL_1_1_ID);
    assert.ok(row, 'levelInfo 里没有 10001');
    assert.equal(Number(row![chapterAt]), 1);
    assert.equal(Number(row![stageAt]), 1);

    const map = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8')) as {
        sites: { cellId: number; type: string; configId?: string; buildingId?: string }[];
    };
    const carriers = map.sites.filter((site) => String(site.configId).trim() === String(LEVEL_1_1_ID));
    const withBuilding = carriers.filter((site) => String(site.buildingId ?? '').trim());
    assert.deepEqual(withBuilding.map((site) => site.cellId), [CELL_1_1.cellId],
        '1-1 节点代表格必须是带 buildingId 的 328（多格同名节点时取唯一带建筑格）');
});

// ============================================================
// ② 判定
// ============================================================

test('通过 1-1 格子之前气泡不出现；通过之后出现；旧门槛 1-9 不再生效', () => {
    const rows = runtimeOpenRows();
    assert.equal(isChapterEntryVisible(rows, state([])), false, '一关都没通就不该有气泡（用户截图就是这一档）');
    assert.equal(isChapterEntryVisible(rows, state([[CELL_1_9.chapter, CELL_1_9.cellId]])), false,
        '只通过旧门槛 1-9（47）不算：门槛已改成 1-1');
    assert.equal(isChapterEntryVisible(rows, state([[CELL_1_1.chapter, CELL_1_1.cellId]])), true, '通过 1-1 格子之后显示');
    assert.equal(
        isChapterEntryVisible(rows, state([[1, 213], [CELL_1_1.chapter, CELL_1_1.cellId]])), true,
        '跨章节常驻：账号级位图记住',
    );
});

test('「解锁」不算：只花钱解锁 1-1 格子、没通过，气泡不出现', () => {
    const rows = runtimeOpenRows();
    const unlockedOnly = state([], {
        isChapterCellUnlocked: (chapter: number, cellId: number) =>
            chapter === CELL_1_1.chapter && cellId === CELL_1_1.cellId,
        isChapterCellPassed: () => false,
    });
    assert.equal(isChapterEntryVisible(rows, unlockedOnly), false,
        '条件类型是 passCell，`isChapterCellUnlocked` 说是也不放行（两条判据各管各的）');
});

test('缺行 / 表读不到 ⇒ 不隐藏（没配不等于要藏入口）', () => {
    assert.equal(isChapterEntryVisible([], state([])), true, '空表');
    assert.equal(isChapterEntryVisible(null, state([])), true, '表读不到');
    const others: EntranceVisibleRow[] = [{ refId: 702, visibleCondition: [] }];
    assert.equal(isChapterEntryVisible(others, state([])), true, '表在、但没 712 这一行');
});

test('门槛在 `condition` 上**不**影响显示（那是「显示但上锁」的另一级闸）', () => {
    const rows: EntranceVisibleRow[] = [{
        refId: 712,
        visibleCondition: [],
        condition: [{ type: 'passCell', param: { chapter: CELL_1_1.chapter, cellId: CELL_1_1.cellId } }],
    } as EntranceVisibleRow];
    assert.equal(isChapterEntryVisible(rows, state([])), true,
        '换成 condition 就只是「压暗挂锁」，气泡不会消失 —— 这条钉住判据方向');
});

test('条件类型拼错按「不满足」处理（与全工程口径一致，排障看 console.warn）', () => {
    const verdict = evaluateEntranceCondition(
        { type: 'passCel', param: { chapter: CELL_1_1.chapter, cellId: CELL_1_1.cellId } },
        state([[CELL_1_1.chapter, CELL_1_1.cellId]]),
    );
    assert.equal(verdict, EntranceConditionVerdict.Fail,
        '未识别类型一律 Fail（`MainEntranceVisible` 会打 warn）；表里拼错的表现是气泡永远不出现');
});

test('`findChapterEntryRow` 只认 refId，不认位置', () => {
    const rows = runtimeOpenRows();
    const row = findChapterEntryRow(rows);
    assert.equal(row?.refId, 712);
    assert.equal(findChapterEntryRow([{ refId: 1 }]), null);
});

// ============================================================
// ③ 接线（源码守卫：这三处少一处，气泡就永远不出现 / 永远出现）
// ============================================================

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

test('地图视图：初始格不再挂章节入口（无「章节」气泡、不响应点击），门控只作用于悬浮入口', () => {
    const map = read('assets/script/app/territory/view/TerritoryMapView.ts');
    assert.doesNotMatch(map, /TERRITORY_START_BUBBLE_TEXT/, '初始格「章节」气泡常量应已下线');
    const startBlock = map.slice(
        map.indexOf('const startPoint = input.layout.points.get(input.map.startCellId);'),
        map.indexOf('const seen = this.stationSeen;'),
    );
    assert.doesNotMatch(startBlock, /chapterEntry:/, '初始格不应再标记 chapterEntry');
    assert.doesNotMatch(startBlock, /levelBubble:/, '初始格不应再渲染「章节」气泡');
    assert.match(startBlock, /interactive: false,/, '初始格装饰视图不承担章节入口交互');
});

test('页面：`setChapterEntryVisible` 收组合层推来的布尔，并补画一帧', () => {
    const page = read('assets/script/app/main/MainTerritoryMap.ts');
    assert.match(page, /setChapterEntryVisible\(visible: boolean\): void \{/, '页面没暴露注入接口');
    assert.match(page, /chapterEntryVisible: this\.chapterEntryVisible !== false,/,
        'renderMap 没把闸门传给视图（那气泡就永远显示）');
    assert.match(page, /private chapterEntryVisible: boolean \| null = null;/,
        '未知态要能表达（null 按可见），别用 false 当默认把入口藏了');
    assert.match(page, /this\.scheduleOnce\(\(\) => this\.renderAll\(\)\);/,
        '值变了要补画一帧，且必须排到下一帧（本方法常在 Render 处理里被调，当场重入会重入渲染）');
});

test('组合层：挂载时 + 1 秒节流（含尾部补拍）+ 关卡变化都刷一次', () => {
    const composition = read('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(composition, /import \{[^}]*queryChapterEntryVisibleSync[^}]*\} from '\.\.\/\.\.\/main\/MainFeatureAccess';/,
        '没接 MainFeatureAccess 的同步判据');
    const mount = composition.slice(composition.indexOf('private mountTerritory('));
    assert.match(mount.slice(0, 600), /this\.refreshTerritoryChapterEntry\(\);/,
        '挂载时不推一次，首屏会按「未知 = 可见」闪一下气泡');
    const throttle = composition.slice(composition.indexOf('private readonly onTerritoryRenderForLocks'));
    assert.match(throttle, /this\.refreshTerritoryChapterEntry\(\);/, '领地渲染驱动的节流里没刷新');
    assert.match(throttle, /this\.refreshTerritoryChapterEntry\(\);\s*\n\s*void this\.refreshRoleFeatureLocks\(\);/,
        '尾部补拍那支也要刷（窗口内丢弃会让「刚激活那一拍」永远等不到下一次）');
    assert.match(composition, /private readonly onBattleLevelChanged = \(\): void => \{\s*this\.refreshTerritoryChapterEntry\(\);/,
        '关卡进度变化也要刷（激活落账可能不是 Render 那一拍）');
    assert.match(composition, /if \(visible === null\) return;/,
        '表没热必须保持上一份值：把 null 当 false 会把入口藏到表就绪之后');
});
