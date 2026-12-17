import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';
import { makeStationView } from './helpers/territory-station-fixtures';

test('releasing the prelude keeps the active chapter switch locked', () => {
    const view = Object.create(loadTerritoryMapViewClass().prototype);
    view.clouds = { dollyActive: false };
    view.battleApproach = null;
    view.previewCinema = null;
    view.setChapterSwitchActive(true);
    view.setPreludeLock(true);
    view.setPreludeLock(false);
    assert.equal(view.isInputLocked, true);
    view.setChapterSwitchActive(false);
    assert.equal(view.isInputLocked, false);
});

test('switching between chapters with the same layout resets presentation before arming preview', () => {
    const view = Object.create(loadTerritoryMapViewClass().prototype);
    const operations: string[] = [];
    for (const method of ['syncContentSize', 'syncBackground', 'syncGrid', 'syncClouds', 'syncFlip', 'syncStations', 'syncGhosts']) {
        view[method] = () => {};
    }
    view.resetChapterPresentation = () => operations.push('reset');
    view.armPreviewCinema = () => operations.push('arm');
    view.previewCinemaHold = new Set();
    const layout = { width: 400, height: 400, points: new Map() };
    const input = { chapterId: 1, layout, map: {}, art: {} };
    view.renderMap(input);
    operations.length = 0;
    view.renderMap({ ...input, chapterId: 2 });
    view.renderMap({ ...input, chapterId: 2 });
    assert.deepEqual(operations, ['reset', 'arm', 'arm']);
});

test('chapter cancellation restores prices on stations reused by cell ID', () => {
    const View = loadTerritoryMapViewClass();
    const view = new View();
    let priceScale = 1;
    view.stationViews.set(310, {
        setConditionSpawnScale(scale: number) {
            priceScale = scale;
        },
    });
    view.lockVanishedCells.add(310);
    view.startUnlockTransitionIfNeeded(310, true);
    assert.equal(priceScale, 0);
    view.cancelPreviewCinema();
    assert.equal(priceScale, 1);
    assert.equal(view.unlockTransitions.size, 0);
});

test('the chapter entry only emits when input is unlocked', () => {
    const emitted: string[] = [];
    const View = loadTerritoryMapViewClass(event => emitted.push(event));
    const view = new View();
    view.setChapterSwitchActive(true);
    view.onStationClick({ target: null });
    assert.deepEqual(emitted, []);
    view.setChapterSwitchActive(false);
    view.onStationClick({ target: null });
    assert.deepEqual(emitted, ['territory:chapter-select']);
});

test('a hidden cell also hides its independent lock sprite and cancels the lock transition', () => {
    const View = loadTerritoryMapViewClass();
    const view = new View();
    const cell = { active: true };
    const lock = { active: true };
    view.hexNodes.set(7, cell);
    view.hexLocks.set(7, { node: lock });
    view.unlockTransitions.set(7, {});
    view.syncHexRecolor = () => {};
    view.syncHexSpawn = () => {};
    view.paintHexes({ map: { sites: [] }, revealedCells: [], lockBlockedCells: [], art: {} });
    assert.equal(cell.active, false);
    assert.equal(lock.active, false);
    assert.equal(view.unlockTransitions.has(7), false);
});

test('map destruction stops owned presentations without updating the page scroll lock', () => {
    const View = loadTerritoryMapViewClass();
    const view = new View();
    const calls: string[] = [];
    const host = (name: string) => ({ isValid: true, destroy: () => calls.push(name) });
    view.overlayHost = host('overlay');
    view.rewardFxOwned = host('reward layer');
    view.chestView = {
        setCameraHook: (hook: unknown) => assert.equal(hook, null),
        stop: () => calls.push('chest'),
    };
    view.scrollLock = () => assert.fail('destruction must not change the page scroll state');
    // 云层可以**释放自建资源**（fog 纹理 / 材质），但绝不许在销毁阶段读动画状态：
    // 那几个 getter 读的字段此刻可能已随节点树失效。
    const cloudCalls: string[] = [];
    Object.defineProperty(view, 'clouds', {
        get: () => ({
            destroyResources: () => cloudCalls.push('destroyResources'),
            get dollyActive(): never { return assert.fail('destruction must not sample the live animation state'); },
            get fillVisible(): never { return assert.fail('destruction must not sample the live animation state'); },
        }),
    });
    view.onDestroy();
    assert.deepEqual(calls.sort(), ['chest', 'overlay', 'reward layer']);
    assert.deepEqual(cloudCalls, ['destroyResources'], '销毁时必须释放云海自建 GPU 资源');
});

test('map destruction skips already-destroyed child stations and ghosts during bottom-up teardown', () => {
    const View = loadTerritoryMapViewClass();
    const view = new View();
    const disposed: string[] = [];
    view.stationViews.set(1, {
        isValid: false,
        node: null,
        dispose: () => assert.fail('must not dispose already-destroyed station'),
    });
    view.stationViews.set(2, {
        isValid: true,
        dispose: () => disposed.push('station-2'),
    });
    view.startView = {
        isValid: false,
        node: null,
        dispose: () => assert.fail('must not dispose already-destroyed startView'),
    };
    view.ghosts.views.set(3, {
        isValid: false,
        node: null,
        dispose: () => assert.fail('must not dispose already-destroyed ghost'),
    });
    // 云海在这一页的销毁链路里要释放自建 GPU 资源，桩里补上这个方法即可。
    view.clouds = { destroyResources: () => {} };

    view.onDestroy();

    assert.deepEqual(disposed, ['station-2']);
    assert.equal(view.stationViews.size, 0);
    assert.equal(view.startView, null);
    assert.equal(view.ghosts.views.size, 0);
});

test('TerritoryStationView.dispose tolerates bottom-up onDestroy and nulled component references', () => {
    const destroyed = makeStationView();
    destroyed.view.onDestroy();
    destroyed.view.button = null;
    destroyed.view.levelBubbleButton = null;
    destroyed.view.chestBubbleButton = null;
    destroyed.view.iconSprite = null;
    destroyed.view.captionSprite = null;
    destroyed.view.captionLabel = null;
    assert.doesNotThrow(() => destroyed.view.dispose());
    assert.doesNotThrow(() => destroyed.view.setSpawnOpacity(1));

    const partial = makeStationView();
    partial.view.button = null;
    partial.view.iconSprite = null;
    partial.view.conditionChest = { node: null };
    assert.doesNotThrow(() => partial.view.dispose());
    assert.equal(partial.view.levelBubbleNode.listenerCount('click'), 0);
    assert.equal(partial.view.chestBubbleNode.listenerCount('click'), 0);
});

test('updating padding after renderMap resizes content, syncs background, and preserves camera screen Y', () => {
    const View = loadTerritoryMapViewClass();
    const view = new View();
    const layout = { width: 1800, height: 1874, points: new Map([[367, { x: 0, y: -787.5 }]]) };
    const viewport = { width: 720, height: 1385 };
    const contentSize = { width: 0, height: 0 };
    const mapLayerPos = { x: 0, y: 0, z: 0 };
    const gridPos = { x: 0, y: 0, z: 0 };
    const bgNode = { isValid: true, position: { x: 0, y: 0, z: 0 }, setPosition() {} };
    const gridNode = {
        isValid: true,
        position: gridPos,
        setPosition(x: number, y: number, z: number) { gridPos.x = x; gridPos.y = y; gridPos.z = z; },
    };
    let bgSyncCount = 0;
    const scrollWrites: Array<{ x: number; y: number }> = [];

    view.node = {
        isValid: true,
        position: mapLayerPos,
        children: [bgNode, gridNode],
        setScale() {},
    };
    view.contentTransform = {
        contentSize,
        setContentSize(w: number, h: number) { contentSize.width = w; contentSize.height = h; },
    };
    view.mapBackground = { node: bgNode };
    view.clouds = { setContentShiftY() {} };
    view.syncBackground = () => { bgSyncCount += 1; };
    view.scrollOffset = (offset: { x: number; y: number }) => {
        scrollWrites.push({ x: offset.x, y: offset.y });
        // 模拟 ScrollView.scrollToOffset 写入 content.position（锚点居中，y 向上）。
        mapLayerPos.x = -viewport.width / 2 + contentSize.width / 2 - offset.x;
        mapLayerPos.y = viewport.height / 2 - contentSize.height / 2 + offset.y;
    };

    // 模拟首帧渲染使用旧留白 (262, 177)，并停在底部最大滚动处。
    view.setViewportSize(viewport.width, viewport.height);
    view.contentPaddingBottom = 262;
    view.contentPaddingTop = 177;
    view.lastRenderInput = { chapterId: 1, layout, map: { rows: 20, columns: 20 }, art: {} };
    view.syncContentSize(layout, 20, 20);
    const initialMaxY = contentSize.height - viewport.height;
    view.scrollOffset({ x: 100, y: initialMaxY });
    const screenYBefore = mapLayerPos.y + gridPos.y + (-787.5);

    // 切回领地页后注入对齐后的新留白 (351, 381)。
    scrollWrites.length = 0;
    bgSyncCount = 0;
    view.setContentPaddingBottom(351);
    view.setContentPaddingTop(381);

    assert.equal(contentSize.height, layout.height + 351 + 381, '内容层高必须立即按新留白扩张');
    assert.equal(gridPos.y, (351 - 381) / 2, '子层纵向偏移必须同步更新');
    assert.equal(bgSyncCount, 2, '底图 cover 尺寸必须随留白变化同步刷新');
    assert.equal(scrollWrites.length, 2, '每次留白变化都应补偿滚动偏移');

    const screenYAfter = mapLayerPos.y + gridPos.y + (-787.5);
    assert.ok(Math.abs(screenYAfter - screenYBefore) < 1e-6,
        `留白同步后地块屏幕 y 必须零跳动 (${screenYBefore} -> ${screenYAfter})`);
    const newMaxY = contentSize.height - viewport.height;
    const latestOffset = scrollWrites[scrollWrites.length - 1];
    assert.ok(latestOffset.y < newMaxY, '新可滚上限必须大于当前偏移，玩家可继续上滑');
});
