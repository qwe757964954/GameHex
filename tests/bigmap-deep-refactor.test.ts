import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BIGMAP_TABLE, decompressBigMapRows, parseBigMapConfig } from '../assets/script/app/bigmap/model/BigMapConfig';
import { withBigMapCampCities } from '../assets/script/app/bigmap/model/BigMapCampWorld';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import type { BigMapCampRepository } from '../assets/script/app/bigmap/application/BigMapCampRepository';
import { buildBigMapViewState, BigMapMode, type IBigMapUiState, type IBigMapViewState } from '../assets/script/app/bigmap/application/BigMapViewState';
import { BigMapCampRoleStatus } from '../assets/script/app/bigmap/model/BigMapCampRoleInfo';
import { createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { BigMapUiEvent, BigMapViewEvent, type BigMapIntent } from '../assets/script/app/bigmap/application/BigMapEvents';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { loadBigMapController } from './helpers/bigmap-controller';
import { createControllerContext } from './helpers/controller-context';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';

function tables(): Record<string, unknown> {
    return Object.fromEntries(Object.values(BIGMAP_TABLE).map((name) => [name,
        decompressBigMapRows(JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'))).map((row) => ({ ...row })),
    ]));
}

test('配置单源：camp 模式与旧覆盖结果一致，且不再校验旧城池表无关列', () => {
    const raw = tables();
    const expected = withBigMapCampCities(parseBigMapConfig(raw));
    const camp = parseBigMapConfig(raw, { citySource: 'camp' });
    assert.deepEqual([...camp.cities.keys()], [...expected.cities.keys()]);
    for (const cityId of expected.cities.keys()) {
        assert.deepEqual(camp.cities.get(cityId), expected.cities.get(cityId), `城池 ${cityId}`);
    }

    const broken = tables();
    const legacyRows = broken[BIGMAP_TABLE.City] as Array<Record<string, unknown>>;
    legacyRows[0].layer = 2;
    legacyRows[0].available = 1;
    assert.throws(() => parseBigMapConfig(broken), /层级不是个人层/);
    assert.doesNotThrow(() => parseBigMapConfig(broken, { citySource: 'camp' }), '正式单源链路不应被旧表无关列拦住');
});

test('事件作用域：旧会话的作用域事件被忽略，匹配事件正常生效', () => {
    const { BigMapController } = loadBigMapController();
    const model = new BigMapModel({
        config: loadBigMapConfig(),
        storage: createMemoryBigMapStorage(),
        saveKey: 'scope-test',
        now: () => 957600,
        adventureChapter: () => 3,
    });
    let tick = () => {};
    const controller = new BigMapController(model, {
        context: createControllerContext(),
        schedule: (callback) => { tick = callback; return () => { tick = () => {}; }; },
        strictEvents: true,
    });
    const renders: IBigMapViewState[] = [];
    const owner = {};
    EventMgr.instance.on(BigMapViewEvent.Render, ({ state }: { state: IBigMapViewState }) => renders.push(state), owner);
    try {
        controller.start();
        const scope = controller.eventScope;
        assert.ok(scope);
        const modeOf = (): string => renders[renders.length - 1]?.ui.mode ?? '';
        tick();
        assert.equal(modeOf(), 'base');

        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'world' } as BigMapIntent });
        tick();
        assert.equal(modeOf(), 'base', '严格模式：页面就绪前未带 scope 的意图同样被拒绝');

        EventMgr.instance.emit(BigMapUiEvent.Ready, { scope });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'world' } as BigMapIntent });
        tick();
        assert.equal(modeOf(), 'base', '严格模式：页面就绪后未带 scope 的全局意图被拒绝');

        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'world' } as BigMapIntent, scope: 'stale-scope' });
        tick();
        assert.equal(modeOf(), 'base', '旧作用域的意图不得切换当前控制器');

        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'world' } as BigMapIntent, scope });
        tick();
        assert.equal(modeOf(), 'world', '匹配作用域的意图正常生效');

        EventMgr.instance.emit(BigMapUiEvent.Disposed);
        assert.equal(controller.isDisposed, false, '严格模式：未带 scope 的销毁事件不得关闭当前控制器');
        EventMgr.instance.emit(BigMapUiEvent.Disposed, { scope: 'stale-scope' });
        assert.equal(controller.isDisposed, false, '旧作用域的销毁事件不得关闭当前控制器');
        EventMgr.instance.emit(BigMapUiEvent.Disposed, { scope });
        assert.equal(controller.isDisposed, true, '匹配作用域的销毁事件正常关闭控制器');
    } finally {
        EventMgr.instance.offTarget(owner);
        if (!controller.isDisposed) controller.dispose();
        model.scope.dispose();
    }
});

function uiState(): IBigMapUiState {
    return {
        mode: BigMapMode.Base, selectedCityId: 0, selectedMonsterId: 0, selectedPlotHexId: -1,
        aimPlotHexId: -1, selectedBaseHexId: -1, pendingBuildingId: 0, pendingMoveInstanceId: 0,
        baseActionPending: false, enteringBattle: false, buildMenuVisible: false,
        campRolesVisible: false, campRoleIndex: 0, campRoleId: '', confirmingPlayerAttack: false, pendingCampMoveId: 0,
    };
}

test('视图状态只暴露建筑锚点详情，多格建筑不会在升级列表重复', () => {
    const config = loadBigMapConfig();
    const model = new BigMapModel({
        config,
        storage: createMemoryBigMapStorage(),
        saveKey: 'view-anchor-test',
        adventureChapter: () => 12,
        now: () => 1_000_000,
    });
    try {
        const cells = model.plotCells();
        const mainCells = cells.filter((cell) => cell.buildingId === model.mainBuildingId);
        assert.equal(mainCells.length, 3, '主城占地三格');
        const state = buildBigMapViewState(model, uiState());
        const mainAnchors = mainCells.filter((cell) => cell.hexId === cell.anchorHexId);
        assert.equal(mainAnchors.length, 1);
        assert.equal(state.plotDetails.has(mainAnchors[0].hexId), true);
        const covered = mainCells.find((cell) => cell.hexId !== cell.anchorHexId)!;
        assert.equal(state.plotDetails.has(covered.hexId), false, '覆盖格不应再塞一份相同的详情');
        assert.equal(state.plotDetails.size, 1);
        assert.equal(state.territoryColorSlots.size, state.territories.length);
    } finally {
        model.scope.dispose();
    }
});

test('据点详情并发刷新：旧请求晚返回不能覆盖新请求状态', async () => {
    const config = loadBigMapConfig();
    const detailResolvers: Array<(value: boolean) => void> = [];
    const roleResolvers: Array<(value: boolean) => void> = [];
    const repository = {
        get: () => null,
        rolesOf: () => null,
        occupiedCampIds: () => [],
        refreshDetail: () => new Promise<boolean>((resolve) => { detailResolvers.push(resolve); }),
        refreshRoles: () => new Promise<boolean>((resolve) => { roleResolvers.push(resolve); }),
        dispose: () => {},
    } as unknown as BigMapCampRepository;
    const model = new BigMapModel({
        config,
        storage: createMemoryBigMapStorage(),
        saveKey: 'detail-race-test',
        adventureChapter: () => 12,
        now: () => 1_000_000,
        campRepository: repository,
    });
    try {
        const campId = Array.from(config.cities.keys()).find((id) => model.world.cities.has(id))!;
        assert.ok(campId > 0);
        const first = model.refreshCampDetail(campId);
        const second = model.refreshCampDetail(campId, true);
        assert.equal(detailResolvers.length, 2, '两次请求均已发出');
        detailResolvers[1](true);
        roleResolvers[1](true);
        await second;
        assert.equal(model.cityView(campId)?.campDetailStatus, 'ready');
        detailResolvers[0](false);
        roleResolvers[0](false);
        await first;
        assert.equal(model.cityView(campId)?.campDetailStatus, 'ready', '旧请求失败不得覆盖新状态');
        assert.equal(model.cityView(campId)?.campRolesStatus, BigMapCampRoleStatus.Ready);
    } finally {
        model.scope.dispose();
    }
});