/**
 * 领地地图相机缩放（第 126 批）。
 *
 * 用户：「领地界面增加一个和战斗内机制一样的相机缩放功能，最大高度和最小值暂定一致」。
 *
 * 这一份钉三块：
 * ① 区间 / 滚轮增量与战斗内同一档（0.6 ~ 1.2、一格 ×1.12），脏值不把地图弄成 NaN；
 * ② `territoryMapOffsetForCell` 的 `zoom` 口径：格心在任意倍率下仍落在「视口中心偏上
 *    `TERRITORY_MAP_VIEW_LIFT`」，且不传 / 传脏值 = 老行为；
 * ③ 锚点钉住：缩放前后锚点底下的**同一个地图点**停在同一屏幕位置（缩到边界才允许漂），
 *    并且与 ② 的公式互相还原（把锚点设在格心该落的位置 ⇒ 解出同一个偏移）。
 *
 * 视图 / 页面的接线只用源码守卫（真正的 `cc.ScrollView` 行为在 `territory-map-scroll` 与
 * `territory-bottom-nav-viewport` 里各有夹具，这里不重造第三套）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    TERRITORY_MAP_CONTENT_PADDING_TOP,
    TERRITORY_MAP_VIEW_LIFT,
    territoryMapContentShiftY,
    territoryMapContentSize,
    territoryMapOffsetForCell,
    type ITerritoryMapLayout,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import {
    TERRITORY_MAP_ZOOM_DEFAULT,
    TERRITORY_MAP_ZOOM_MAX,
    TERRITORY_MAP_ZOOM_MIN,
    TERRITORY_MAP_ZOOM_WHEEL_STEP,
    territoryMapClampZoom,
    territoryMapScrollOffsetOf,
    territoryMapWheelZoom,
    territoryMapZoomPinnedOffset,
} from '../assets/script/app/territory/model/TerritoryMapZoom';

const VIEWPORT = { width: 720, height: 1112 };
const PAD_BOTTOM = 350;
const PAD_TOP = TERRITORY_MAP_CONTENT_PADDING_TOP;

/** 20×20 章的真实内容层量级（`buildTerritoryMapLayout` 的输出 + 运行时留白）。 */
const LAYOUT = {
    width: 1882.75,
    height: 1874,
    points: new Map<number, { x: number; y: number }>([
        [5, { x: 0, y: 600 }],
        [6, { x: 300, y: -400 }],
        // 9 号刻意放在「与内容层中心重合」的位置：三个倍率下都不撞可滚边界，用来验落点。
        [9, { x: 0, y: -territoryMapContentShiftY(PAD_BOTTOM, PAD_TOP) }],
    ]),
} as unknown as ITerritoryMapLayout;

const CONTENT = territoryMapContentSize(LAYOUT, PAD_BOTTOM, PAD_TOP);

/** 与 `TerritoryMapView.readScrollOffset` / 偏移公式同一套推导：内容层局部点 → 视口坐标。 */
function screenOf(offset: { x: number; y: number }, zoom: number, point: { x: number; y: number }): { x: number; y: number } {
    return {
        x: -VIEWPORT.width / 2 - offset.x + CONTENT.width * zoom / 2 + point.x * zoom,
        y: VIEWPORT.height / 2 + offset.y - CONTENT.height * zoom / 2 + point.y * zoom,
    };
}

/** 反解：这一份偏移下，锚点底下是哪个内容层局部点。 */
function localUnderAnchor(
    offset: { x: number; y: number },
    zoom: number,
    anchor: { x: number; y: number },
): { x: number; y: number } {
    return {
        x: (anchor.x + VIEWPORT.width / 2 + offset.x - CONTENT.width * zoom / 2) / zoom,
        y: (anchor.y - VIEWPORT.height / 2 - offset.y + CONTENT.height * zoom / 2) / zoom,
    };
}

function cellPoint(cellId: number): { x: number; y: number } {
    const point = (LAYOUT.points as Map<number, { x: number; y: number }>).get(cellId);
    assert.ok(point, `要有 ${cellId} 号格`);
    return point;
}

function offsetOf(cellId: number, zoom?: number): { x: number; y: number } {
    return territoryMapOffsetForCell(LAYOUT, cellId, VIEWPORT, {
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom,
    });
}

const PAGE = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const VIEW = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

// ============================================================
// ① 区间与滚轮
// ============================================================

test('★区间：0.6 ~ 1.2，与战斗内缺省档一致；缺省 1 = 设计尺寸', () => {
    assert.equal(TERRITORY_MAP_ZOOM_DEFAULT, 1);
    assert.equal(TERRITORY_MAP_ZOOM_MIN, 0.6, '最远档要能缩到和战斗内一样的 0.6');
    assert.equal(TERRITORY_MAP_ZOOM_MAX, 1.2, '最近档要能推到和战斗内一样的 1.2');
    assert.ok(TERRITORY_MAP_ZOOM_MIN < TERRITORY_MAP_ZOOM_DEFAULT && TERRITORY_MAP_ZOOM_DEFAULT < TERRITORY_MAP_ZOOM_MAX,
        '1 必须落在开区间里，否则「捏一下回不去了」');
});

test('★夹取：越界夹回区间，NaN / ±Infinity 退回 1（乘法链里一个 NaN 会把地图整块变没）', () => {
    assert.equal(territoryMapClampZoom(0.2), TERRITORY_MAP_ZOOM_MIN);
    assert.equal(territoryMapClampZoom(3), TERRITORY_MAP_ZOOM_MAX);
    assert.equal(territoryMapClampZoom(0.9), 0.9);
    assert.equal(territoryMapClampZoom(TERRITORY_MAP_ZOOM_MIN), TERRITORY_MAP_ZOOM_MIN);
    assert.equal(territoryMapClampZoom(TERRITORY_MAP_ZOOM_MAX), TERRITORY_MAP_ZOOM_MAX);
    for (const dirty of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        assert.equal(territoryMapClampZoom(dirty), TERRITORY_MAP_ZOOM_DEFAULT, `${dirty} 要退回 1`);
    }
});

test('★滚轮：一格 ×(1 ± 0.12)，正 = 推近；0 / 脏值不动', () => {
    assert.equal(TERRITORY_MAP_ZOOM_WHEEL_STEP, 0.12);
    assert.ok(Math.abs(territoryMapWheelZoom(1, 1) - 1.12) < 1e-9);
    assert.ok(Math.abs(territoryMapWheelZoom(1, -1) - 0.88) < 1e-9, '反方向新倍率 = 当前 × (1 − 0.12)');
    assert.equal(territoryMapWheelZoom(1, 0), 1);
    assert.equal(territoryMapWheelZoom(1, Number.NaN), 1);
    assert.equal(territoryMapClampZoom(territoryMapWheelZoom(TERRITORY_MAP_ZOOM_MAX, 1)), TERRITORY_MAP_ZOOM_MAX,
        '已经顶到最近档时再滚也只停在 1.2');
});

// ============================================================
// ② 格心落点带倍率
// ============================================================

test('★偏移：不传 / 传 1 / 传脏值 ⇒ 与老行为逐项相同', () => {
    const base = offsetOf(5);
    assert.deepEqual(offsetOf(5, 1), base);
    assert.deepEqual(offsetOf(5, Number.NaN), base, '脏倍率按 1 处理，不能把整张图算成 NaN');
    assert.deepEqual(offsetOf(5, 0), base);
    assert.deepEqual(offsetOf(5, -2), base);
});

test('★偏移：三个倍率下，格心都停在「视口中心偏上 `LIFT`」（不撞边界时）', () => {
    for (const zoom of [0.6, 1, 1.2]) {
        const offset = offsetOf(9, zoom);
        const point = cellPoint(9);
        const shift = territoryMapContentShiftY(PAD_BOTTOM, PAD_TOP);
        const screen = screenOf(offset, zoom, { x: point.x, y: point.y + shift });
        assert.ok(Math.abs(screen.x) < 1e-6, `zoom=${zoom} 横向要居中，实际 ${screen.x}`);
        assert.ok(Math.abs(screen.y - TERRITORY_MAP_VIEW_LIFT) < 1e-6,
            `zoom=${zoom} 纵向要停在中心偏上 ${TERRITORY_MAP_VIEW_LIFT}px，实际 ${screen.y}`);
    }
});

test('★偏移：倍率变化确实改变可滚上限（不是只缩了画面）', () => {
    const x06 = offsetOf(9, 0.6);
    const x12 = offsetOf(9, 1.2);
    assert.ok(x12.x > x06.x, '放大后同一格要往右滚更多（内容更宽）');
    assert.ok(x12.y > x06.y, '放大后同一格要往下滚更多（内容更高）');
    const maxX12 = CONTENT.width * 1.2 - VIEWPORT.width;
    assert.ok(x12.x <= maxX12 + 1e-6 && x12.x >= 0);
});

// ============================================================
// ③ 锚点钉住
// ============================================================

test('★★锚点：缩放前后，锚点底下的同一个地图点停在同一个屏幕位置（1 → 1.2）', () => {
    const anchor = { x: 120, y: -80 };
    const before = { x: 300, y: 420 };
    const pinned = territoryMapZoomPinnedOffset({
        content: CONTENT, viewport: VIEWPORT, offset: before, anchor, fromZoom: 1, toZoom: 1.2,
    });
    // 具体数值：钉住后必须把内容层往左上推（放大后同一个点要往锚点方向收）。
    assert.ok(Math.abs(pinned.x - 456) < 0.2, `pinned.x 实际 ${pinned.x}`);
    assert.ok(Math.abs(pinned.y - 631.2) < 0.2, `pinned.y 实际 ${pinned.y}`);

    // 自洽复核：同一个局部点，缩放前后落到同一个屏幕点。
    const local = localUnderAnchor(before, 1, anchor);
    const screenBefore = screenOf(before, 1, local);
    const screenAfter = screenOf(pinned, 1.2, local);
    assert.ok(Math.abs(screenBefore.x - screenAfter.x) < 1e-6 && Math.abs(screenBefore.y - screenAfter.y) < 1e-6,
        `锚点漂了：${JSON.stringify(screenBefore)} → ${JSON.stringify(screenAfter)}`);
    assert.ok(Math.abs(screenBefore.x - anchor.x) < 1e-6 && Math.abs(screenBefore.y - anchor.y) < 1e-6,
        '锚点底下的点本来就该在 anchor 上');
});

test('★锚点：倍率没变 ⇒ 偏移不动（同值缩放是空操作，别抖一下）', () => {
    const offset = { x: 321.5, y: 654.25 };
    const pinned = territoryMapZoomPinnedOffset({
        content: CONTENT, viewport: VIEWPORT, offset, anchor: { x: 40, y: -40 }, fromZoom: 1, toZoom: 1,
    });
    assert.ok(Math.abs(pinned.x - offset.x) < 1e-6 && Math.abs(pinned.y - offset.y) < 1e-6);
});

test('★锚点：缩到边界就夹在可滚区间里（夹住后允许漂，但不许出现负偏移 / 空白）', () => {
    const pinned = territoryMapZoomPinnedOffset({
        content: CONTENT,
        viewport: VIEWPORT,
        offset: { x: 300, y: 420 },
        anchor: { x: 120, y: -80 },
        fromZoom: 1.2,
        toZoom: 0.6,
    });
    const maxX = Math.max(0, CONTENT.width * 0.6 - VIEWPORT.width);
    const maxY = Math.max(0, CONTENT.height * 0.6 - VIEWPORT.height);
    assert.ok(pinned.x >= 0 && pinned.x <= maxX, `x=${pinned.x} 越界（0 ~ ${maxX}）`);
    assert.ok(pinned.y >= 0 && pinned.y <= maxY, `y=${pinned.y} 越界（0 ~ ${maxY}）`);
});

test('★锚点：脏入参不抛错，结果仍是有限数且在可滚区间里', () => {
    const pinned = territoryMapZoomPinnedOffset({
        content: { width: Number.NaN, height: 0 },
        viewport: { width: 0, height: Number.POSITIVE_INFINITY },
        offset: { x: Number.NaN, y: -1 },
        anchor: { x: Number.NaN, y: Number.NaN },
        fromZoom: 0,
        toZoom: Number.NaN,
    });
    assert.ok(Number.isFinite(pinned.x) && Number.isFinite(pinned.y));
    assert.equal(pinned.x, 0);
    assert.equal(pinned.y, 0);
});

test('★★锚点与格心落点同一套推导：锚点设在「格心该落的位置」⇒ 解出同一个偏移', () => {
    const shift = territoryMapContentShiftY(PAD_BOTTOM, PAD_TOP);
    const point = cellPoint(9);
    const verticalCenter = { x: 0, y: TERRITORY_MAP_VIEW_LIFT };
    for (const zoom of [0.6, 1.2]) {
        const base = offsetOf(9);
        const pinned = territoryMapZoomPinnedOffset({
            content: CONTENT, viewport: VIEWPORT, offset: base, anchor: verticalCenter, fromZoom: 1, toZoom: zoom,
        });
        const target = offsetOf(9, zoom);
        assert.ok(Math.abs(pinned.x - target.x) < 1e-6 && Math.abs(pinned.y - target.y) < 1e-6,
            `zoom=${zoom}：钉住解出 ${JSON.stringify(pinned)}，格心公式给出 ${JSON.stringify(target)}`);
        // 顺带钉住"两边用的是同一个局部点"这件事（留白是内容层里的一部分）。
        assert.ok(Math.abs(point.y + shift - localUnderAnchor(base, 1, verticalCenter).y) < 1e-6);
    }
});

// ============================================================
// ④ 接线（源码守卫：真 ScrollView 行为由既有夹具负责）
// ============================================================

test('★★页面：双指 / 滚轮都按 capture 挂在视口节点上，且滚轮只归缩放', () => {
    const body = PAGE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /node\.on\(Node\.EventType\.TOUCH_START, this\.onMapZoomTouchStart, this, true\)/);
    assert.match(body, /node\.on\(Node\.EventType\.TOUCH_MOVE, this\.onMapZoomTouchMove, this, true\)/);
    assert.match(body, /node\.on\(Node\.EventType\.MOUSE_WHEEL, this\.onMapZoomWheel, this, true\)/,
        'capture 不能省：触摸按"最深且有监听"的节点派发，挂到页面根上收不到');
    assert.match(body, /getAllTouches/, '必须用 getAllTouches：getTouches 只报这一帧有变动的触点');
    assert.match(body, /this\.mapView\.zoomByWheel\(/);
    assert.match(body, /_onMouseWheel/, '要摘掉 ScrollView 自带的滚轮滚动，否则滚一格 = 又缩又滚');
});

test('★★页面：滚动开关 = 演出锁 ∪ 捏合手势（两个布尔合成一个，别互相覆盖）', () => {
    const body = PAGE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /const enabled = !this\.mapScrollLocked && !this\.mapZoomPinching;/);
    assert.match(body, /this\.mapScrollLocked = locked === true;/);
});

test('★★★页面：`scrollToCell` 把倍率带进偏移计算，换章回设计尺寸', () => {
    const body = PAGE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /zoom: this\.mapView\?\.zoom,/, '不传倍率 ⇒ 缩放过后"挪到下一格"会停在半路');
    assert.match(body, /this\.mapView\.resetMapZoom\(\)/,
        '换章 / 进页面要回设计尺寸：新章的内容层尺寸与留白都变了，带旧倍率落位会偏');
});

test('★★视图：写尺寸在前、写 scale 在后，演出期间让位', () => {
    const body = VIEW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /base\.width \* this\.mapZoom/);
    assert.match(body, /if \(!this\.chestCameraActive\) node\.setScale\(this\.mapZoom, this\.mapZoom, 1\);/,
        '开箱 / 推镜 / 过场正在写同一颗节点的 scale ⇒ 缩放必须让位');
    assert.match(body, /this\.scrollOffset\?\.\(offset\)/, '锚点要交给页面把滚动容器摆过去');
    assert.match(body, /contentBaseSize = \{ width: content\.width, height: content\.height \}/,
        '必须存未缩放尺寸，否则改倍率还原不回去');
});

test('★★读偏移：必须与 cc.ScrollView.scrollToOffset 同一口径（横滚不能多出一个视口宽）', () => {
    // 3.8.8 引擎实测（`scroll-view.ts` `_calculateMovePercentDelta`）：view 720×1112、
    // content 1000×1500，`scrollToOffset(100, 200)` 后 content.position = (40, 6)；
    // 旧公式 `vw/2 - (pos.x - cW/2)` 会反解出 820（多 720 = 整个视口宽），钉锚/留白补偿全横向偏。
    assert.deepEqual(
        territoryMapScrollOffsetOf({ x: 40, y: 6 }, { width: 1000, height: 1500 }, VIEWPORT),
        { x: 100, y: 200 },
    );
    // 缩放态（contentSize 已含倍率、节点 scale=1.2）同理：pos=(140,-144) ⇒ offset=(100,200)。
    assert.deepEqual(
        territoryMapScrollOffsetOf({ x: 140, y: -144 }, { width: 1200, height: 1800 }, VIEWPORT),
        { x: 100, y: 200 },
    );
    // 贴左 / 贴右：offset=0 时内容左边对齐视口左边 pos.x=(cW-vw)/2；offset=max 时 pos.x=-(cW-vw)/2。
    assert.equal(territoryMapScrollOffsetOf({ x: 140, y: 0 }, { width: 1000, height: 1500 }, VIEWPORT).x, 0);
    assert.equal(territoryMapScrollOffsetOf({ x: -140, y: 0 }, { width: 1000, height: 1500 }, VIEWPORT).x, 280);
});

test('★★锚点钉住（接真实读取口径）：由 ScrollView 位置反解出的偏移再钉住，锚点零漂移', () => {
    const anchor = { x: 120, y: -80 };
    const fromZoom = 1;
    const toZoom = 1.2;
    const before = offsetOf(9, fromZoom);
    const content = { width: CONTENT.width * fromZoom, height: CONTENT.height * fromZoom };
    // 引擎摆好的 content.position（锚点居中）：pos.x=(cW-vw)/2-offset.x，pos.y=offset.y-(cH-vh)/2。
    const position = {
        x: (content.width - VIEWPORT.width) / 2 - before.x,
        y: before.y - (content.height - VIEWPORT.height) / 2,
    };
    const read = territoryMapScrollOffsetOf(position, content, VIEWPORT);
    assert.ok(Math.abs(read.x - before.x) < 1e-9 && Math.abs(read.y - before.y) < 1e-9,
        `反解偏移应还原 ${JSON.stringify(before)}，实际 ${JSON.stringify(read)}`);
    const pinned = territoryMapZoomPinnedOffset({
        content: CONTENT, viewport: VIEWPORT, offset: read, anchor, fromZoom, toZoom,
    });
    const local = localUnderAnchor(read, fromZoom, anchor);
    const after = screenOf(pinned, toZoom, local);
    assert.ok(Math.abs(after.x - anchor.x) < 1e-6 && Math.abs(after.y - anchor.y) < 1e-6,
        `锚点漂了：${JSON.stringify(anchor)} → ${JSON.stringify(after)}`);
});

test('★★视图：readScrollOffset 走 model 的引擎口径反解（不许再手写少半个视口的公式）', () => {
    const body = VIEW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /territoryMapScrollOffsetOf\(\s*node\.position,/,
        '反解必须复用 model 里的真源公式（与 ScrollView.scrollToOffset 互逆）');
    assert.doesNotMatch(body, /viewportWidth \/ 2 - \(position\.x/, '旧的横滚公式多一个视口宽，会把镜头钉偏');
});

test('★★放大态的全解锁散场：镜头基准取起演那一刻的节点 scale，收工原样还 ⇒ 倍率不动', () => {
    // 用户 2026-12-07 口径：「1.2 倍全解锁不动」= 散场演完仍在玩家当前的倍率上，
    // **不要**复原成设计尺寸（1）。成立的两个前提都在源码里，缺一条就会漂。
    const body = VIEW.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const rig = readFileSync('assets/script/app/territory/view/TerritoryCameraRig.ts', 'utf8');
    assert.match(rig, /baseScale: layer\.scale\.clone\(\)/,
        '基准必须记起演那一刻的 scale（里面已经含着玩家倍率），不能记 1');
    assert.match(rig, /layer\.setScale\(base\.baseScale\.x \* k/, '镜头倍率乘在这份基准上，k 回到 1 就回到起演值');
    assert.match(rig, /layer\.setScale\(base\.baseScale\.x, base\.baseScale\.y, base\.baseScale\.z\)/,
        '收工原样还回去 ⇒ 1.2 起演、1.2 收工');
    // 目标倍率不能被散场顺手清零：让位只停写 scale，不改 `mapZoom`，
    // 演完 `writeZoomTransform` 再对齐时仍写回玩家那份。
    assert.match(body, /if \(!this\.chestCameraActive\) node\.setScale\(this\.mapZoom, this\.mapZoom, 1\);/);
    assert.doesNotMatch(body, /this\.mapZoom\s*=\s*(1|TERRITORY_MAP_ZOOM_DEFAULT)/,
        '散场 / 过场不许改相机倍率本身（只借节点 scale 演）');
});
