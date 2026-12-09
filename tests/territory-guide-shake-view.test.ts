import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';
import {
    TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS,
    TERRITORY_GUIDE_SHAKE_MODE,
    TERRITORY_GUIDE_SHAKE_SECONDS,
    territoryGuideBubbleScale,
    territoryGuideOffsetY,
    territoryGuideTileOffsetX,
} from '../assets/script/app/territory/model/TerritoryGuideShake';

/**
 * 引导抖动的**驱动侧**（`TerritoryMapView.setGuideShakeTarget` / `stepGuideShake`）。
 *
 * 曲线与选形态在 `territory-guide-shake.test.ts` 里已经验过；这里只钉三件事，都是
 * "错了也不报错、只是看起来不对"的那一类：
 * ① 同一时刻**只有一个**目标在写（需求「只有居中的那个才有，其他的不播」）；
 * ② 间歇期必须**归零**（不是停在最后一个采样值上）；
 * ③ 换目标 / 收目标时旧目标要被**搬回基准**（地块节点尤其：留一个偏移就是永久错位）。
 */

interface IFakeStation {
    shift: readonly [number, number];
    bubble: number;
    chest: number;
    writes: string[];
}

function fakeStation(): IFakeStation & {
    setGuideShift(x: number, y: number): void;
    setGuideBubbleScale(scale: number): void;
    setGuideChestOffsetY(offsetY: number): void;
} {
    const station = {
        shift: [0, 0] as readonly [number, number],
        bubble: 1,
        chest: 0,
        writes: [] as string[],
        setGuideShift(x: number, y: number) {
            station.shift = [x, y];
            station.writes.push('shift');
        },
        setGuideBubbleScale(scale: number) {
            station.bubble = scale;
            station.writes.push('bubble');
        },
        setGuideChestOffsetY(offsetY: number) {
            station.chest = offsetY;
            station.writes.push('chest');
        },
    };
    return station;
}

interface IHarness {
    view: any;
    /** 目标格（7）的站点桩。 */
    target: ReturnType<typeof fakeStation>;
    /** 另一格的站点桩：**一次都不该被写**。 */
    other: ReturnType<typeof fakeStation>;
    hex: { position: { x: number; y: number }; setPosition(x: number, y: number, z: number): void };
    hexWrites: number;
    /** 步进 `seconds` 秒（按 1/60 帧推，与运行时同一节奏）。 */
    advance(seconds: number): void;
}

function harness(): IHarness {
    const MapView = loadTerritoryMapViewClass() as new () => any;
    const view = new MapView();
    const target = fakeStation();
    const other = fakeStation();
    const hexWrites = { count: 0 };
    const hex = {
        isValid: true,
        position: { x: 100, y: 200 },
        setPosition(x: number, y: number, z: number) {
            hexWrites.count += 1;
            hex.position = { x, y };
        },
    };
    // 直接铺内部表：`syncStations` 的整条链路与本需求无关（它每秒会把动画状态留着，
    // 这正是要被验的"重画不能抹掉抖动"，所以这里给的就是重画后的稳定态）。
    view.stationViews = new Map<number, unknown>([[7, target], [8, other]]);
    view.hexNodes = new Map<number, unknown>([[7, hex]]);
    view.gridLayout = { points: new Map([[7, { x: 100, y: 200 }]]) };
    let hexPlaying = false;
    view.hexFlip = { isPlaying: () => hexPlaying };
    const advance = (seconds: number): void => {
        const frames = Math.round(seconds * 60);
        for (let i = 0; i < frames; i += 1) view.stepGuideShake(1 / 60);
    };
    return {
        view,
        target,
        other,
        hex,
        get hexWrites() { return hexWrites.count; },
        advance,
    } as IHarness;
}

test('驱动①：随机格 ⇒ 地块与站点同步位移，读数就是模型那条曲线', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.advance(0.25);
    const elapsed = 0.25;
    assert.ok(Math.abs(h.target.shift[0] - territoryGuideTileOffsetX(elapsed)) < 1e-6);
    assert.ok(Math.abs(h.target.shift[1] - territoryGuideOffsetY(elapsed)) < 1e-6);
    assert.ok(h.hex.position.x !== 100 || h.hex.position.y !== 200, '地块节点也要跟着走（需求「整个地块抖动」）');
    assert.ok(Math.abs(h.hex.position.x - (100 + territoryGuideTileOffsetX(elapsed))) < 1e-6);
    assert.ok(Math.abs(h.hex.position.y - (200 + territoryGuideOffsetY(elapsed))) < 1e-6);
    assert.equal(h.other.writes.length, 0, '其他的不播');
});

test('驱动②：间歇期归零（不是停在最后一个采样值上），而且第二轮会自己再抖', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    // 抖到 0.5s（这时候确实有偏移）
    h.advance(0.5);
    assert.ok(Math.abs(h.target.shift[0]) > 0 || Math.abs(h.target.shift[1]) > 0);
    // 推进到 2.0s：已经在 4s 间歇里 ⇒ 三个通道必须归零、地块回基准。
    h.advance(1.5);
    assert.equal(h.target.shift[0], 0);
    assert.equal(h.target.shift[1], 0);
    assert.equal(h.hex.position.x, 100);
    assert.equal(h.hex.position.y, 200);
    // 一直歇到第二轮的 0.25s（5.5 + 0.25）⇒ 又抖起来。
    h.advance(TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS - 2.0 + 0.25);
    assert.ok(Math.abs(h.target.shift[0]) > 0 || Math.abs(h.target.shift[1]) > 0, '4s 之后要自己再播一次');
});

test('驱动③：固定宝箱 ⇒ 只写 Icon 的 Y（X 通道与地块都不动）', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.Chest);
    h.advance(0.25);
    assert.ok(h.target.chest > 0, `宝箱要离地：${h.target.chest}`);
    assert.deepEqual(h.target.shift, [0, 0], '原地跳：整块不位移');
    assert.equal(h.hex.position.x, 100, '地块不动');
    assert.equal(h.hex.position.y, 200, '地块不动');
    assert.equal(h.other.writes.length, 0);
});

test('驱动④：关卡 ⇒ 只抖编号气泡的缩放（建筑与地块都不动）', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.LevelBubble);
    h.advance(0.1);
    assert.ok(h.target.bubble !== 1, `气泡要在抖：${h.target.bubble}`);
    assert.ok(Math.abs(h.target.bubble - territoryGuideBubbleScale(0.1)) < 1e-6);
    assert.deepEqual(h.target.shift, [0, 0]);
    assert.equal(h.target.chest, 0);
    assert.equal(h.hex.position.x, 100);
});

test('驱动⑤：换目标 ⇒ 旧目标搬回基准，之后只有新目标在写', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.advance(0.3);
    assert.ok(Math.abs(h.target.shift[0]) > 0);
    h.view.setGuideShakeTarget(8, TERRITORY_GUIDE_SHAKE_MODE.Chest);
    // 旧目标的三个通道归零 + 地块回基准（留下偏移就是永久错位）。
    assert.deepEqual(h.target.shift, [0, 0]);
    assert.equal(h.target.bubble, 1);
    assert.equal(h.target.chest, 0);
    assert.equal(h.hex.position.x, 100);
    assert.equal(h.hex.position.y, 200);
    const oldWrites = h.target.writes.length;
    const otherWritesBefore = h.other.writes.length;
    h.advance(0.3);
    assert.equal(h.target.writes.length, oldWrites, '旧目标：换目标那一下写完就再也不动了');
    assert.ok(h.other.writes.length > otherWritesBefore, '新目标开始写');
});

test('驱动⑥：同目标重复设置不重起表（页面每秒重设也照样在抖）', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.advance(1.0);
    const clock = h.view.guideShakeClock;
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    assert.equal(h.view.guideShakeClock, clock, '时钟不能被重置，否则永远停在第一帧');
});

test('驱动⑦：收目标（null）⇒ 三个通道归零且不再写', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.advance(0.3);
    const writes = h.target.writes.length;
    h.view.setGuideShakeTarget(null, null);
    assert.deepEqual(h.target.shift, [0, 0]);
    assert.equal(h.hex.position.x, 100);
    h.advance(1.0);
    assert.equal(h.target.writes.length, writes + 3, '收掉之后一帧都不许再写');
});

test('驱动⑧：翻格正在播的格子不写地块位置（两条曲线抢同一个 y）', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.view.hexFlip = { isPlaying: () => true };
    const before = h.hexWrites;
    h.advance(0.3);
    assert.equal(h.hexWrites, before, '地块交给翻格那条曲线');
    assert.ok(Math.abs(h.target.shift[0]) > 0, '站点那部分照抖');
});

test('驱动⑨：只有一条时间轴 —— 抖的时长就是 1.5s，5.5s 一轮', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    h.advance(TERRITORY_GUIDE_SHAKE_SECONDS + 0.1);
    assert.deepEqual(h.target.shift, [0, 0], '1.6s 已经在间歇里');
    assert.equal(TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS - TERRITORY_GUIDE_SHAKE_SECONDS, 4);
});

test('驱动⑩：待激活宝箱 ⇒ 只写站点节点的 Y（条件标注跟着走），地块节点不动', () => {
    const h = harness();
    h.view.setGuideShakeTarget(7, TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest);
    h.advance(0.25);
    // 这一族格**没有 `Icon`**（未解锁不画实心建筑）⇒ 跳的是「宝箱图 + 银币价」那块条件标注，
    // 它挂在站点节点下（`applyCaptionPlacement` 读格根坐标）⇒ 只走 `setGuideShift` 的 Y。
    assert.deepEqual(h.target.chest, 0, '不许写 Icon 那条通道（写空气）');
    assert.deepEqual(h.target.bubble, 1, '也不许抖编号气泡（这一族没有气泡）');
    assert.ok(h.target.shift[0] === 0, '只跳不抖：X 恒 0');
    assert.ok(Math.abs(h.target.shift[1] - territoryGuideOffsetY(0.25)) < 1e-6, '纵向复用宝箱那支 3 跳曲线');
    assert.equal(h.hex.position.x, 100, '地块不动（跳的是 UI，不是地皮）');
    assert.equal(h.hex.position.y, 200, '地块不动');
    assert.equal(h.other.writes.length, 0);
});
