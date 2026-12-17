import test from 'node:test';
import assert from 'node:assert/strict';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import { BIGMAP_STATE_SLOT, createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { buildBigMapViewState, BigMapMode, type IBigMapUiState } from '../assets/script/app/bigmap/application/BigMapViewState';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';

function uiState(): IBigMapUiState {
    return {
        mode: BigMapMode.Base, selectedCityId: 0, selectedMonsterId: 0, selectedPlotHexId: -1,
        aimPlotHexId: -1, selectedBaseHexId: -1, pendingBuildingId: 0, pendingMoveInstanceId: 0,
        baseActionPending: false, enteringBattle: false, buildMenuVisible: false,
        campRolesVisible: false, campRoleIndex: 0, campRoleId: '', confirmingPlayerAttack: false, pendingCampMoveId: 0,
    };
}

test('建造目录缓存：同一状态复用结果，解锁上下文变化后失效重建', () => {
    const config = loadBigMapConfig();
    const clock = { chapter: 3 };
    const model = new BigMapModel({
        config,
        storage: createMemoryBigMapStorage(),
        saveKey: BIGMAP_STATE_SLOT,
        adventureChapter: () => clock.chapter,
        now: () => 1_000_000,
    });
    try {
        const first = model.buildMenu();
        assert.equal(model.buildMenu(), first, '同一 base 与解锁上下文的秒级重发布应复用缓存');
        const before = first.map((entry) => `${entry.kind}:${entry.unlocked}:${entry.reason}`);

        clock.chapter = 12;
        model.refreshUnlockContext();
        const second = model.buildMenu();
        assert.notEqual(second, first, '解锁章节变化后必须重建');
        const after = second.map((entry) => `${entry.kind}:${entry.unlocked}:${entry.reason}`);
        assert.notDeepEqual(after, before, '章节提高后至少有一项建造目录条目解锁');
    } finally {
        model.scope.dispose();
    }
});

test('势力色槽由模型缓存，ViewState 不复算；空地块不查详情；plotCells 只取一次时钟', () => {
    const config = loadBigMapConfig();
    let nowCalls = 0;
    const model = new BigMapModel({
        config,
        storage: createMemoryBigMapStorage(),
        saveKey: BIGMAP_STATE_SLOT,
        adventureChapter: () => 3,
        now: () => { nowCalls += 1; return 1_000_000; },
    });
    try {
        const slots = model.territoryColorSlots();
        assert.equal(model.territoryColorSlots(), slots, '同一模型实例复用色槽结果');
        nowCalls = 0;
        const cells = model.plotCells();
        assert.equal(nowCalls, 1, '整张建造区只读一次时钟');
        const emptyHexIds = new Set(cells.filter((cell) => cell.slot === 'empty').map((cell) => cell.hexId));
        const called: number[] = [];
        const original = model.plotDetail.bind(model);
        model.plotDetail = (hexId: number) => {
            called.push(hexId);
            return original(hexId);
        };
        const state = buildBigMapViewState(model, uiState());
        assert.equal(state.territoryColorSlots, slots, 'ViewState 直接复用模型缓存的色槽');
        assert.ok(called.length > 0);
        assert.ok(called.every((hexId) => !emptyHexIds.has(hexId)), '空地块不再触发 plotDetail');
    } finally {
        model.scope.dispose();
    }
});