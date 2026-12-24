import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    findOpenRowByUrl,
    resolveFeatureLock,
    type FeatureOpenRow,
} from '../assets/script/app/main/FeatureUnlock';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    indexOpenRowsByRefId,
    type EntrancePlayerState,
} from '../assets/script/app/main/MainEntranceVisible';

/**
 * 防御塔（守卫塔 LayerGuards，399）与招募入口（LayerTowerRecruit，713）的开启条件同步：
 * 需求（2026-12-23）：防御塔开启条件改到第 7 关后，招募开放入口也同步开放（同为第 1-7 关）。
 *
 * 钉住三件事：
 *  · 运行时真源 refSmallAll.json 的 open 块里有 399、713 两行，且 `condition` 都是
 *    `passCell {chapter:1, cellId:93}` / `通关第1-7关解锁`（cellId 93 = 第 1 章第 7 关节点代表格）；
 *  · `visibleCondition`（guardsExist 5）与 `tipShow`（5级解锁）保持原样；
 *  · 通过 1-7 格之前压暗上锁、之后解锁。
 */
interface RuntimeOpenRow extends FeatureOpenRow {
    readonly refId: number;
    readonly url?: string;
    readonly tipShow?: string;
}

const TARGET_CONDITION = [{
    type: 'passCell',
    param: { chapter: 1, cellId: 93 },
    tip: '通关第1-7关解锁',
}];

function readSmallAllOpen(): RuntimeOpenRow[] {
    const raw = JSON.parse(readFileSync('assets/remoteRef/refSmallAll.json', 'utf8')) as {
        open?: { k: string[]; v: unknown[][] };
    };
    const block = raw.open;
    assert.ok(block, 'refSmallAll.json 里没有 open 块');
    return block.v.map((values) => {
        const row: Record<string, unknown> = {};
        block.k.forEach((key, index) => { row[key] = values[index]; });
        return row as unknown as RuntimeOpenRow;
    });
}

const ROWS = readSmallAllOpen();
const BY_REF = indexOpenRowsByRefId(ROWS);

const stateWith = (patch: Partial<EntrancePlayerState>): EntrancePlayerState =>
    ({ ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, ...patch });

/** 通过第 1 章第 7 关格子（93）。 */
const PASSED_1_7 = stateWith({
    roleLevel: 10,
    isChapterCellPassed: (chapter, cellId) => chapter === 1 && cellId === 93,
});

const lockOf = (url: string, state: EntrancePlayerState) =>
    resolveFeatureLock(findOpenRowByUrl(ROWS, url), BY_REF, state);

test('★表：防御塔（399）与招募（713）的开启条件都同步为第 1-7 关', () => {
    for (const [refId, url] of [[399, 'LayerGuards'], [713, 'LayerTowerRecruit']] as const) {
        const row = ROWS.find((entry) => entry.refId === refId);
        assert.ok(row, `refSmallAll.json 的 open 块缺少 refId=${refId}（${url}）`);
        assert.equal(row!.url, url);
        assert.deepEqual(row!.condition, TARGET_CONDITION, `${url} 的 condition 应为通关第 1-7 关`);
        assert.deepEqual(row!.visibleCondition, [{ param: { value: 5 }, type: 'guardsExist' }]);
        assert.equal(row!.tipShow, '5级解锁');
    }
});

test('★判定：通过 1-7 前两处都锁着，通过后同时解锁', () => {
    const newbie = stateWith({ roleLevel: 10 });
    for (const url of ['LayerGuards', 'LayerTowerRecruit']) {
        const before = lockOf(url, newbie);
        assert.equal(before.locked, true, `${url} 未通过 1-7 时应上锁`);
        assert.equal(before.tip, '通关第1-7关解锁');
        assert.deepEqual(lockOf(url, PASSED_1_7), { locked: false, tip: '' }, `${url} 通过 1-7 后应解锁`);
    }
});

test('工程内两份 open 数据（死文件 open.json 与运行时 refSmallAll）条件一致', () => {
    const rows = JSON.parse(readFileSync('assets/remoteRef/open.json', 'utf8')) as RuntimeOpenRow[];
    for (const refId of [399, 713]) {
        const row = rows.find((entry) => Number(entry.refId) === refId);
        assert.ok(row, `assets/remoteRef/open.json 缺少 refId=${refId}`);
        assert.deepEqual(row!.condition, TARGET_CONDITION);
    }
});
