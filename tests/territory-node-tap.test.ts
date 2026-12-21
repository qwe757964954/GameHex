import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { territoryNodeTapCell } from '../assets/script/app/territory/model/TerritoryNodeUI';
import { territoryPrerequisiteChestCell } from '../assets/script/app/territory/model/TerritoryChestHint';
import { TerritoryIntent, TerritoryUiEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';

function chapter(number: number) {
    return configureTerritoryMap(JSON.parse(readFileSync(
        new URL(`../assets/resources/config/territory-maps/chapter_${String(number).padStart(2, '0')}.json`, import.meta.url),
        'utf8',
    )));
}

const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

test('点击关卡归属格 ⇒ 统一转给同节点的承载格（不带建筑的前置宝箱也会按真前置触发）', () => {
    const ch1 = chapter(1);
    const sites = ch1.sites;
    // 1-1：327/347 是没有建筑、只挂首通奖励图标的归属格；328 是带 69004 建筑的本体地块。
    assert.equal(territoryNodeTapCell(sites, 327), 328);
    assert.equal(territoryNodeTapCell(sites, 347), 328);
    // 1-2：288/310 → 309。
    assert.equal(territoryNodeTapCell(sites, 288), 309);
    assert.equal(territoryNodeTapCell(sites, 310), 309);
    // 本体地块、宝箱、随机格、非站点格保持原格处理。
    assert.equal(territoryNodeTapCell(sites, 328), null);
    assert.equal(territoryNodeTapCell(sites, 309), null);
    assert.equal(territoryNodeTapCell(sites, 348), null);

    const carrier = sites.find(site => site.cellId === 328);
    assert.ok(carrier, 'chapter_01 应有 328（1-1 承载格）');
    assert.equal(
        territoryPrerequisiteChestCell(carrier, sites, { isCellUnlocked: () => false, isOwned: () => false }),
        348,
        '承载格的真前置宝箱是 348：归属格转过来后 view 的 playChestHint 才能找到它',
    );
});

test('chapter_02 的归属格同样转会到带 footprint 的承载格，footprint 格 / 独立格不误转', () => {
    const sites = chapter(2).sites;
    assert.equal(territoryNodeTapCell(sites, 288), 328);
    assert.equal(territoryNodeTapCell(sites, 286), 328);
    assert.equal(territoryNodeTapCell(sites, 328), null);
    // footprint 里的非站点格没有站点视图，不参与点击转接。
    assert.equal(territoryNodeTapCell(sites, 306), null);
});

test('视图接线：onStationClick 先 resolveTapSite 再播反馈与派发意图，锁摇 / 宝箱跳拿到的都是承载格', () => {
    const resolveAt = MAP_VIEW_SRC.indexOf('private resolveTapSite(');
    assert.ok(resolveAt > 0, '缺 resolveTapSite');
    assert.match(MAP_VIEW_SRC.slice(resolveAt, resolveAt + 900), /territoryNodeTapCell\(sites, target\.cellId\)/);
    const clickAt = MAP_VIEW_SRC.indexOf('private readonly onStationClick =');
    const clickBody = MAP_VIEW_SRC.slice(clickAt, MAP_VIEW_SRC.indexOf('EventMgr.instance.emit(TerritoryUiEvent.Intent', clickAt));
    assert.ok(clickBody.includes('const site = this.resolveTapSite(target);'),
        'onStationClick 必须先解析成承载格再走后续链路');
});

test('行为：点 327 与点 328 走同一套反馈与意图（SiteTap cellId=328），随机格不受影响', () => {
    const sites = chapter(1).sites;
    const emitted: { event: string; payload?: any }[] = [];
    const View = loadTerritoryMapViewClass((event: string, payload?: any) => emitted.push({ event, payload }));
    const view = new View();
    view.lastRenderInput = { map: { sites } };
    view.inputLocked = false;
    const shaken: number[] = [];
    const hinted: number[] = [];
    const tapped: number[] = [];
    view.playCharacterEmote = () => false;
    view.playTapFeedback = (cellId: number) => { tapped.push(cellId); };
    view.playLockShake = (cellId: number) => { shaken.push(cellId); return true; };
    view.playChestHint = (cellId: number) => { hinted.push(cellId); };

    const site327 = sites.find(site => site.cellId === 327);
    assert.ok(site327);
    view.onStationClick({ target: site327 });
    assert.deepEqual(shaken, [328], '锁摇落在 328 承载格那颗锁上');
    assert.deepEqual(hinted, [328], '宝箱跳按 328 的真实前置找（playChestHint 内部定位到 348）');
    assert.deepEqual(tapped, [], '归属格不再走按压 / 变色反馈');
    const intents = emitted.filter(entry => entry.event === TerritoryUiEvent.Intent);
    assert.equal(intents.length, 1);
    assert.equal(intents[0].payload.intent.kind, TerritoryIntent.SiteTap);
    assert.equal(intents[0].payload.intent.cellId, 328);

    // 对照：直接点 328 的输出与上面完全一致。
    emitted.length = 0;
    shaken.length = 0;
    hinted.length = 0;
    view.onStationClick({ target: sites.find(site => site.cellId === 328) });
    assert.deepEqual(shaken, [328]);
    assert.deepEqual(hinted, [328]);
    const carrierIntent = emitted.filter(entry => entry.event === TerritoryUiEvent.Intent)[0].payload.intent;
    assert.equal(carrierIntent.kind, TerritoryIntent.SiteTap);
    assert.equal(carrierIntent.cellId, 328);

    // 随机格不是关卡站点，原样转发。
    emitted.length = 0;
    view.onStationClick({ target: { kind: 'randomResource' as any, cellId: 500 } });
    const randomIntent = emitted.filter(entry => entry.event === TerritoryUiEvent.Intent)[0].payload.intent;
    assert.equal(randomIntent.kind, TerritoryIntent.RandomTap);
    assert.equal(randomIntent.cellId, 500);
});
