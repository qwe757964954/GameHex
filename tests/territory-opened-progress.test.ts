/**
 * 顶栏按本章通关格数填充，开地统计单独保留。
 * 加载期间与角色更新都不能盖掉通关进度，大地图仍显示等级经验。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as MainResBarTypes from '../assets/script/app/main/MainResBarTypes';
import * as TerritoryEvents from '../assets/script/app/territory/application/TerritoryEvents';
import { buildTerritoryViewState } from '../assets/script/app/territory/application/TerritoryViewState';
import type { ITerritoryViewState } from '../assets/script/app/territory/application/TerritoryModel';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { buildTerritoryOpenedProgress } from '../assets/script/app/territory/model/TerritoryOpenedProgress';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { prefabUuidOf, readExpandedPrefab } from './helpers/prefab-expand';

type PrefabObject = Record<string, unknown>;

/** 站点占 4 格（关卡两格 + 宝箱 + 首领）、随机候选 3 格 ⇒ 本章可开 7 格；起始格 0 不在其中。 */
function openedMap() {
    return configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'opened', name: 'test', chapterId: 1,
        rows: 6, columns: 6, startCellId: 0,
        sites: [
            { id: 'stage', cellId: 1, type: 'stage', footprint: [1, 2] },
            { id: 'chest', cellId: 3, type: 'fixedResource' },
            { id: 'boss', cellId: 5, type: 'boss' },
        ],
        randomSites: { rewardPoolId: '2001', candidateCells: [7, 8, 9] },
    });
}

test('开地进度：分母是站点格 + 随机候选格，分子是其中已占领 / 已解锁的格', () => {
    const map = openedMap();
    const progress = new TerritoryProgress(map);
    progress.applyServerState({ unlockCells: [3, 7], passCells: [1] });
    assert.deepEqual({ ...buildTerritoryOpenedProgress(map, progress) }, { total: 7, opened: 3, ratio: 3 / 7 });
    // 空地（4、6）上的旧档残留不是可开格：不进分子，也不会让进度超过 1。
    progress.applyServerState({ unlockCells: [4], passCells: [6] });
    assert.deepEqual({ ...buildTerritoryOpenedProgress(map, progress) }, { total: 7, opened: 3, ratio: 3 / 7 });
});

test('开地进度：全部翻开为满格；地图或进度还没到、本章没有可开格都给 0 而不是 NaN', () => {
    const map = openedMap();
    const progress = new TerritoryProgress(map);
    progress.applyServerState({ unlockCells: [2, 3, 5, 7, 8, 9], passCells: [1] });
    assert.equal(buildTerritoryOpenedProgress(map, progress).ratio, 1);
    const empty = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'empty', name: 'test', chapterId: 1,
        rows: 4, columns: 4, startCellId: 0, sites: [],
    });
    assert.deepEqual({ ...buildTerritoryOpenedProgress(empty, new TerritoryProgress(empty)) }, { total: 0, opened: 0, ratio: 0 });
    assert.deepEqual({ ...buildTerritoryOpenedProgress(null, null) }, { total: 0, opened: 0, ratio: 0 });
    assert.ok(Number.isFinite(buildTerritoryOpenedProgress(empty, null).ratio));
});

test('⚠️ 第 1 章的开地进度分母 = 全部站点格 + 随机候选格，新档进度为 0', () => {
    const raw = JSON.parse(readFileSync(assetPath('config/territory-maps/chapter_01.json'), 'utf8')) as {
        sites: Array<{ footprint: number[] }>;
        randomSites: { candidateCells: number[] };
    };
    const map = configureTerritoryMap(raw);
    const cells = new Set<number>();
    for (const site of raw.sites) {
        for (const cell of site.footprint) cells.add(cell);
    }
    for (const cell of raw.randomSites.candidateCells) cells.add(cell);
    const progress = buildTerritoryOpenedProgress(map, new TerritoryProgress(map));
    assert.equal(progress.total, cells.size);
    assert.ok(progress.total > raw.sites.length, '随机候选格也是可开地块，不能只数站点');
    assert.equal(progress.opened, 0, '起始格开局即已占领，但它不是可开格');
});

test('渲染态里的开地进度与站点状态取同一份快照，已发布的帧不随后续翻开改写', () => {
    const map = openedMap();
    const progress = new TerritoryProgress(map);
    const source = { map, progress, wallet: { silver: 0, stamina: 0 } } as ITerritoryViewState;
    const before = buildTerritoryViewState(source);
    assert.equal(before.openedProgress.opened, 0);
    assert.equal(Object.isFrozen(before.openedProgress), true);
    progress.markCellsUnlocked([3]);
    assert.equal(buildTerritoryViewState(source).openedProgress.opened, 1, '刚解锁、还没占领的格也算已翻开');
    assert.equal(before.openedProgress.opened, 0);
});

interface IResBarProbe {
    isChapterProgress: boolean;
    isValid: boolean;
    expFill: { fillRange: number };
    onLoad(): void;
    onDestroy(): void;
    reload(): Promise<void>;
}

const LEVEL_ROWS = [{ level: 2, exp: 5 }];
const ROLE_ROW = { id: 1, name: '测试', img: '0', lv: 1, exp: 3 };
/** 顶栏 prefab 里 `ExpFill` 的占位是满条；真数据到达前必须保持它，不能先画别的。 */
const PREFAB_FILL_RANGE = 1;

/** `onLoad` 自己发起的那次 reload 不被 await；等它整条落定后再断言或触发下一次。 */
const settle = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

/** 把真实的 `MainResBar` 放进沙箱，桩掉 `cc` 与数据源；返回可手动触发的总线记录。 */
function loadResBar(isChapterProgress: boolean, power: () => number = () => 0) {
    const listeners: Array<{ event: string; handler: (event: unknown) => void; target: unknown }> = [];
    const offs: Array<{ event: string; handler: unknown }> = [];
    const cacheKeys: string[] = [];
    const { exports, unresolved } = loadTsModule<{ MainResBar: new () => IResBarProbe }>(
        'assets/script/app/main/MainResBar.ts',
        {
            modules: {
                cc: ccStub(),
                '/EventMgr': { EventMgr: { instance: {
                    on(event: string, handler: (event: unknown) => void, target: unknown): void {
                        listeners.push({ event, handler, target });
                    },
                    off(event: string, handler: unknown): void {
                        offs.push({ event, handler });
                    },
                } } },
                '/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => LEVEL_ROWS } } },
                '/CacheMgr': { CacheMgr: { instance: {
                    setEventUpdate(key: string): void {
                        cacheKeys.push(key);
                    },
                    removeEventUpdate(key: string): void {
                        cacheKeys.splice(cacheKeys.indexOf(key), 1);
                    },
                } } },
                '/HeadArt': { HeadArt: { loadHeadFrame: async () => null } },
                '/PlayerInfoPage': { PlayerInfoPage: { open: async () => null } },
                '/CardRepository': { cardRepository: { getCachedLineupPower: () => null, loadLineupPower: async () => power() } },
                '/CardLineupEvents': { CardLineupEvent: { HeroUpgraded: 'heroUpgraded', DeckSaved: 'deckSaved', LineupPowerChanged: 'lineupPowerChanged' } },
                '/CardLineupPower': { formatPowerText: (value: number) => String(value) },
                '/MainRoleRow': { readRoleRow: () => ROLE_ROW },
                '/MainResBarTypes': MainResBarTypes,
                '/TableNames': { LEVEL_TABLE: 'level' },
                '/TerritoryEvents': TerritoryEvents,
            },
        },
    );
    assert.deepEqual(unresolved, []);
    const bar = new exports.MainResBar();
    Object.assign(bar, {
        isChapterProgress,
        isValid: true,
        avatarIcon: { node: { on() {} }, spriteFrame: null },
        nameLabel: { string: '' },
        levelLabel: { string: '' },
        powerLabel: { string: '' },
        expFill: { fillRange: PREFAB_FILL_RANGE },
    });
    const emitRender = (state: unknown): void => {
        for (const listener of listeners) {
            if (listener.event === TerritoryEvents.TerritoryViewEvent.Render) {
                listener.handler.call(listener.target, { state });
            }
        }
    };
    return { bar, listeners, offs, cacheKeys, emitRender };
}

test('⚠️ 顶栏经验条被通关进度接管后：CmdRole 推送不盖回等级经验，加载中的帧不写', async () => {
    const { bar, listeners, offs, cacheKeys, emitRender } = loadResBar(true);
    // 角色缓存先于章节落地：等级经验比例是 3/5，但这一拍经验条必须保持 prefab 占位。
    bar.onLoad();
    const renderListener = listeners.find((listener) => listener.event === TerritoryEvents.TerritoryViewEvent.Render);
    assert.equal(renderListener?.target, bar, '必须带宿主订阅领地渲染态，销毁时才能精确摘除');
    await settle();
    assert.equal(bar.expFill.fillRange, PREFAB_FILL_RANGE);
    await bar.reload();
    assert.equal(bar.expFill.fillRange, PREFAB_FILL_RANGE);
    emitRender({ ready: false, openedProgress: { total: 7, opened: 0, ratio: 0 } });
    assert.equal(bar.expFill.fillRange, PREFAB_FILL_RANGE, '切章途中的加载帧不写，保留上一拍的填充');
    const map = openedMap();
    const progress = new TerritoryProgress(map);
    progress.markServerStateKnown(true);
    progress.applyServerState({ unlockCells: [1, 2, 3, 5], passCells: [1, 2, 3] });
    const state = buildTerritoryViewState({
        ready: true, map, progress, wallet: { silver: 0, stamina: 0 },
    } as ITerritoryViewState);
    assert.equal(state.openedProgress.ratio, 4 / 7);
    emitRender(state);
    assert.equal(bar.expFill.fillRange, 3 / 7);
    // GM 加经验 / 升级会整条重画玩家卡：昵称、等级照换，经验条不能跳回等级经验。
    await bar.reload();
    assert.equal(bar.expFill.fillRange, 3 / 7);
    bar.onDestroy();
    assert.ok(offs.some((entry) => entry.event === TerritoryEvents.TerritoryViewEvent.Render && entry.handler === renderListener?.handler),
        '销毁时必须摘掉领地渲染态的订阅');
    assert.deepEqual(cacheKeys, []);
});

test('⚠️ 没接管的玩家卡（大地图）不订阅领地渲染态，经验条照旧画等级经验', async () => {
    const { bar, listeners, emitRender } = loadResBar(false);
    bar.onLoad();
    await settle();
    assert.equal(listeners.some((listener) => listener.event === TerritoryEvents.TerritoryViewEvent.Render), false);
    assert.equal(bar.expFill.fillRange, 0.6, '等级经验 = 当前经验 / 升到下一级所需经验');
    emitRender({ ready: true, openedProgress: { total: 7, opened: 7, ratio: 1 } });
    assert.equal(bar.expFill.fillRange, 0.6);
    bar.onDestroy();
});

test('顶栏战力订阅 LineupPowerChanged：装备等养成改变战力后顶栏刷新', async () => {
    const state = { power: 0 };
    const { bar, listeners } = loadResBar(false, () => state.power);
    bar.onLoad();
    await settle();
    state.power = 12345;
    for (const listener of listeners) {
        if (listener.event === 'lineupPowerChanged') listener.handler.call(listener.target, { from: 0, to: 12345 });
    }
    await settle();
    assert.equal(bar.powerLabel.string, '12345');
    bar.onDestroy();
});

test('⚠️ 只有竞技页顶栏的玩家卡接管经验条，大地图玩家卡保持关闭', () => {
    const hudPath = assetPath('ui/common/HudTopBar.prefab');
    const hudUuid = prefabUuidOf(hudPath);
    const findCard = (objects: PrefabObject[]): PrefabObject => {
        const card = objects.find((object) => object && 'expFill' in object && 'avatarIcon' in object);
        assert.ok(card, '找不到玩家卡组件（MainResBar）');
        return card!;
    };
    const base = JSON.parse(readFileSync(hudPath, 'utf8')) as PrefabObject[];
    assert.equal(findCard(base).isChapterProgress, false,
        'HudTopBar 公共件默认关闭章节进度接管（大地图按等级经验显示）');
    const arena = readExpandedPrefab(assetPath('ui/main/ArenaRoot.prefab'), { only: [hudUuid] });
    assert.equal(findCard(arena).isChapterProgress, true,
        '顶栏不开这个开关，经验条会静默退回等级经验');
    const bigmap = readExpandedPrefab('assets/bundles/bigmap/ui/BigMapPage.prefab');
    assert.equal(findCard(bigmap).isChapterProgress, false, '大地图玩家卡必须保持等级经验');
});
