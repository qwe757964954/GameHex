/**
 * 激活一格 ⇒ 地块小图标飞进条件气泡 + 数字跳动（2026-12-11 第 186d 批；
 * 第 186e 批扩口径并加拖尾 / 恒速 / 受击抖动）。
 *
 * 用户原话：
 * > 「激活地块后，地块小图标（类似卡牌碎片图标大小，可以小一点）飞到气泡上，数字跳动变化」
 * > 「激活地块 包括银币激活 固定格，随机格 以及 各类关卡胜利通过
 * >  多个气泡同时存在，就复制多个粒子，分别飞向不同的气泡（气泡播放受击抖动），
 * >  飞向气泡的粒子增加一个白色三角形拖尾，呈贝塞尔曲线飞行，飞行速度约为100px」
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 尺寸 | 飞行那枚 24，比气泡里的 30 小一号 | 用户「可以小一点」；两处不能同大（落进气泡会跳） |
 * | ② 分配 | 第 N 颗气泡用第 (N mod 起点数) 个起点 | 「多个气泡 ⇒ 分别飞向不同的气泡」 |
 * | ③ 恒速 | 时长 = 距离 / 100px，夹上下限 | 用户「飞行速度约为 100px」 |
 * | ④ 拖尾 | 沿贝塞尔回采样、根部留空隙、逐段收窄到 0 | 「白色三角形拖尾，呈贝塞尔曲线飞行」 |
 * | ⑤ 受击 | 落地时气泡位移抖 0.24s、二次衰减 | 「气泡播放受击抖动」 |
 * | ⑥ 数字 | 从屏上旧值滚到新值，单峰弹一下 | 「数字跳动变化」；带描边的底图不跟着缩放 |
 * | ⑦ 时序 | 有激活格才飞；变大不飞；落地才改数字 | 变大 / 首帧 / 无激活格里飞 = 演假戏 |
 * | ⑧ 接线 | 解锁与胜利通过都进「刚激活」池 | 用户「各类关卡胜利通过」也要飞 |
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import {
    TERRITORY_CONDITION_BUBBLE_ICON_SIZE,
    TERRITORY_CONDITION_FLIGHT_ICON_SIZE,
    TERRITORY_CONDITION_FLIGHT_MAX_SECONDS,
    TERRITORY_CONDITION_FLIGHT_MIN_SECONDS,
    TERRITORY_CONDITION_FLIGHT_SECONDS,
    TERRITORY_CONDITION_FLIGHT_SPEED_PX,
    TERRITORY_CONDITION_HIT_AMPLITUDE_PX,
    TERRITORY_CONDITION_HIT_SECONDS,
    TERRITORY_CONDITION_TICK_POP_SCALE,
    TERRITORY_CONDITION_TICK_SECONDS,
    TERRITORY_CONDITION_TRAIL_ALPHA,
    TERRITORY_CONDITION_TRAIL_GAP_PX,
    TERRITORY_CONDITION_TRAIL_ROOT_HALF_WIDTH,
    TERRITORY_CONDITION_TRAIL_SEGMENTS,
    TERRITORY_UNLOCK_FLIGHT_WINDOW_MS,
    territoryConditionFlightFx,
    territoryConditionFlightOriginIndex,
    territoryConditionFlightSecondsOf,
    territoryConditionTickScale,
    territoryConditionTickValue,
    writeTerritoryConditionFlightFx,
    writeTerritoryConditionFlightPoint,
    writeTerritoryConditionHitOffset,
    writeTerritoryConditionTrailQuads,
    type ITerritoryConditionFlightPath,
    type ITerritoryConditionTrailQuad,
} from '../assets/script/app/territory/model/TerritoryConditionBubble';

const ROOT = path.resolve(import.meta.dirname, '..');
const BUBBLE_VIEW = path.join(ROOT, 'assets/script/app/territory/view/TerritoryConditionBubbleView.ts');
const FLIGHT_VIEW = path.join(ROOT, 'assets/script/app/territory/view/TerritoryConditionFlightView.ts');
const MAP_VIEW = path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapView.ts');

const read = (p: string) => readFileSync(p, 'utf8');

/** 拖尾测试用的进度：轨迹中段（采样窗口不退化）。 */
const PROGRESS_MID = 0.6;

/** 一条横跨 200px、向上兜的轨迹（够长，拖尾窗口不会退化成同一点）。 */
const makePath = (): ITerritoryConditionFlightPath => ({
    startX: 0,
    startY: 0,
    controlX: 70,
    controlY: 100,
    targetX: 200,
    targetY: 0,
});

const makeQuads = (): ITerritoryConditionTrailQuad[] => {
    const quads: ITerritoryConditionTrailQuad[] = [];
    for (let i = 0; i < TERRITORY_CONDITION_TRAIL_SEGMENTS; i += 1) {
        quads.push({ ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
    }
    return quads;
};

test('★★★尺寸：飞行那枚比气泡内的小一号（用户「可以小一点」）', () => {
    assert.equal(TERRITORY_CONDITION_FLIGHT_ICON_SIZE, 24);
    assert.ok(TERRITORY_CONDITION_FLIGHT_ICON_SIZE < TERRITORY_CONDITION_BUBBLE_ICON_SIZE);
});

test('★★★分配：多颗气泡各用不同的起点轮转，没有起点 = -1', () => {
    assert.equal(territoryConditionFlightOriginIndex(0, 0), -1);
    assert.equal(territoryConditionFlightOriginIndex(3, -1), -1);
    assert.equal(territoryConditionFlightOriginIndex(0, 3), 0);
    assert.equal(territoryConditionFlightOriginIndex(1, 3), 1);
    assert.equal(territoryConditionFlightOriginIndex(2, 3), 2);
    // 气泡比起点多 ⇒ 从头再来（一颗气泡总得有一枚，不能空着）。
    assert.equal(territoryConditionFlightOriginIndex(3, 3), 0);
    assert.equal(territoryConditionFlightOriginIndex(Number.NaN, 2), 0);
});

test('★★★恒速：时长按距离 / 100px 算，贴脸与跨图的都夹住', () => {
    assert.equal(TERRITORY_CONDITION_FLIGHT_SPEED_PX, 100);
    // 50px ⇒ 0.5 秒、100px ⇒ 1 秒：区间内**不夹**，速度读数才是真的 100px/s。
    assert.ok(Math.abs(territoryConditionFlightSecondsOf(50) - 0.5) < 1e-9);
    assert.ok(Math.abs(territoryConditionFlightSecondsOf(100) - 1) < 1e-9);
    // 一格（90~123px）都落在不夹的区间里，读起来就是"一格一秒左右"。
    assert.ok(territoryConditionFlightSecondsOf(123) < TERRITORY_CONDITION_FLIGHT_MAX_SECONDS);
    // 极近 / 零距离退回兜底，不出现 0 秒瞬移。
    assert.equal(territoryConditionFlightSecondsOf(0), TERRITORY_CONDITION_FLIGHT_SECONDS);
    assert.equal(territoryConditionFlightSecondsOf(Number.NaN), TERRITORY_CONDITION_FLIGHT_SECONDS);
    assert.ok(territoryConditionFlightSecondsOf(1) >= TERRITORY_CONDITION_FLIGHT_MIN_SECONDS);
    // 跨半张图才夹上限（别飞成两秒）。
    assert.equal(territoryConditionFlightSecondsOf(5000), TERRITORY_CONDITION_FLIGHT_MAX_SECONDS);
    assert.ok(TERRITORY_CONDITION_FLIGHT_MAX_SECONDS <= 1.6);
});

test('★★★观察窗：激活回包到重渲染的容差是 800ms，足够跨几帧又不能很久', () => {
    assert.ok(TERRITORY_UNLOCK_FLIGHT_WINDOW_MS >= 300);
    assert.ok(TERRITORY_UNLOCK_FLIGHT_WINDOW_MS <= 1500);
});

test('★★★飞行帧：进度从 0 到 1 单调、出场放大到 1、落地前淡出', () => {
    assert.equal(territoryConditionFlightFx(-0.01), null);
    assert.equal(territoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS), null);
    const start = territoryConditionFlightFx(0);
    const mid = territoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS * 0.5);
    const end = territoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS * 0.99);
    assert.ok(start && mid && end);
    assert.equal(start.progress, 0);
    assert.ok(mid.progress > start.progress && mid.progress < 1);
    assert.ok(end.progress > 0.99);
    assert.ok(start.scale < 1);
    assert.ok(Math.abs(mid.scale - 1) < 1e-9);
    assert.equal(start.opacity, 1);
    assert.ok(end.opacity < 0.2);
    // 拱高逐帧下降：前半段比后半段更"鼓"，落地时贴住目标。
    assert.ok(mid.arcRatio > 0 && mid.arcRatio > territoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS * 0.9)!.arcRatio);
});

test('★★★飞行帧：零分配版本可反复写同一块对象，且认逐枚时长', () => {
    const sink = { progress: -1, arcRatio: -1, scale: -1, opacity: -1 };
    assert.equal(writeTerritoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS * 0.3, sink), true);
    assert.ok(sink.progress > 0 && sink.progress < 1);
    assert.equal(writeTerritoryConditionFlightFx(TERRITORY_CONDITION_FLIGHT_SECONDS * 2, sink), false);
    // 短时长：0.2 秒那枚在第 0.3 秒时必须已经落地（否则恒速就是假的）。
    assert.equal(writeTerritoryConditionFlightFx(0.3, sink, 0.2), false);
    assert.equal(writeTerritoryConditionFlightFx(0.1, sink, 0.2), true);
});

test('★★★贝塞尔：起终点精确命中、中点被控制点抬起', () => {
    const path = makePath();
    const out = { x: 0, y: 0 };
    writeTerritoryConditionFlightPoint(0, path, out);
    assert.equal(out.x, path.startX);
    assert.equal(out.y, path.startY);
    writeTerritoryConditionFlightPoint(1, path, out);
    assert.equal(out.x, path.targetX);
    assert.equal(out.y, path.targetY);
    writeTerritoryConditionFlightPoint(0.5, path, out);
    assert.ok(out.x > 0 && out.x < 200);
    assert.ok(out.y > 0);
    // 越界 / 脏值夹到端点，不产生 NaN。
    writeTerritoryConditionFlightPoint(Number.NaN, path, out);
    assert.equal(out.x, path.startX);
    writeTerritoryConditionFlightPoint(2, path, out);
    assert.equal(out.x, path.targetX);
});

test('★★★拖尾：沿曲线回采样、根部留空隙、逐段收窄到尖', () => {
    const path = makePath();
    const quads = makeQuads();
    assert.equal(writeTerritoryConditionTrailQuads(path, PROGRESS_MID, 1, quads),
        TERRITORY_CONDITION_TRAIL_SEGMENTS);

    // ① 段越往后越窄：最后一段的**尾端**宽度收到 0（读作一个三角形尾巴）。
    const rootWidth = (q: ITerritoryConditionTrailQuad) => Math.hypot(q.ax - q.dx, q.ay - q.dy);
    const tailWidth = (q: ITerritoryConditionTrailQuad) => Math.hypot(q.bx - q.cx, q.by - q.cy);
    const last = quads[TERRITORY_CONDITION_TRAIL_SEGMENTS - 1];
    assert.ok(rootWidth(quads[0]) > tailWidth(quads[0]));
    assert.ok(tailWidth(quads[0]) > tailWidth(last));
    assert.ok(Math.abs(tailWidth(last)) < 1e-9);

    // ② 根部与粒子之间留出空隙（别糊在图标脸上）。
    const headX = (quads[0].ax + quads[0].dx) / 2;
    const headY = (quads[0].ay + quads[0].dy) / 2;
    const point = { x: 0, y: 0 };
    writeTerritoryConditionFlightPoint(PROGRESS_MID, path, point);
    const gap = Math.hypot(headX - point.x, headY - point.y);
    assert.ok(gap >= TERRITORY_CONDITION_TRAIL_GAP_PX * 0.5);

    // ③ 透明度从根部往尾端衰减。
    assert.ok(quads[0].alpha > quads[TERRITORY_CONDITION_TRAIL_SEGMENTS - 1].alpha);
    assert.ok(quads[0].alpha <= TERRITORY_CONDITION_TRAIL_ALPHA);

    // ④ 刚起步没有可采样的历史 ⇒ 不画（否则切线为 0，坐标全是 NaN）。
    assert.equal(writeTerritoryConditionTrailQuads(path, 0, 1, quads), 0);
    // ⑤ 已经淡尽也不画。
    assert.equal(writeTerritoryConditionTrailQuads(path, PROGRESS_MID, 0, quads), 0);
});

test('★★★拖尾：整条尾巴贴着贝塞尔曲线，不是一条直线段', () => {
    const path = makePath();
    const quads = makeQuads();
    const count = writeTerritoryConditionTrailQuads(path, PROGRESS_MID, 1, quads);
    assert.ok(count > 1);
    // 每段的中点到「起点→终点」直线的距离都该 > 0（直线段会全部为 0）。
    for (let i = 0; i < count; i += 1) {
        const q = quads[i];
        const cx = (q.ax + q.bx + q.cx + q.dx) / 4;
        const cy = (q.ay + q.by + q.cy + q.dy) / 4;
        // 直线 y = 0（起点与终点都在 y=0）⇒ 到直线的距离就是 |cy|。
        assert.ok(Math.abs(cy) > 0.5, `第 ${i} 段贴在直线上，拖尾没跟着曲线`);
    }
});

test('★★★受击抖动：横向为主、两端衰减到 0，窗口外返回 false', () => {
    const out = { x: 0, y: 0 };
    assert.equal(writeTerritoryConditionHitOffset(-0.01, out), false);
    assert.equal(writeTerritoryConditionHitOffset(TERRITORY_CONDITION_HIT_SECONDS, out), false);
    assert.equal(writeTerritoryConditionHitOffset(0, out), true);
    assert.equal(out.x, 0);
    let peak = 0;
    for (let t = 0; t < TERRITORY_CONDITION_HIT_SECONDS; t += 0.01) {
        assert.equal(writeTerritoryConditionHitOffset(t, out), true);
        peak = Math.max(peak, Math.abs(out.x));
        assert.ok(Math.abs(out.x) <= TERRITORY_CONDITION_HIT_AMPLITUDE_PX + 1e-9);
    }
    // 幅度真的用满（不是抖个 0.1px 看不出来），且尾段已经收得比峰值小得多。
    assert.ok(peak > TERRITORY_CONDITION_HIT_AMPLITUDE_PX * 0.7);
    writeTerritoryConditionHitOffset(TERRITORY_CONDITION_HIT_SECONDS * 0.97, out);
    assert.ok(Math.abs(out.x) < TERRITORY_CONDITION_HIT_AMPLITUDE_PX * 0.1);
});

test('★★★数字滚动：旧值起步、到点收敛到新值、中间落在两值之间', () => {
    assert.equal(territoryConditionTickValue(2, 1, 0), 2);
    assert.equal(territoryConditionTickValue(2, 1, -1), 2);
    assert.equal(territoryConditionTickValue(2, 1, TERRITORY_CONDITION_TICK_SECONDS), 1);
    assert.equal(territoryConditionTickValue(2, 1, TERRITORY_CONDITION_TICK_SECONDS * 10), 1);
    // 差得多时中途要读到"中间数"，而不是一闪到底。
    const mid = territoryConditionTickValue(40, 10, TERRITORY_CONDITION_TICK_SECONDS * 0.5);
    assert.ok(mid < 40 && mid > 10);
    // 脏值不冒 NaN。
    assert.equal(territoryConditionTickValue(Number.NaN, 3, 0), 0);
});

test('★★★数字滚动：单峰弹一下，两端回到 1（底图带描边，只弹数字）', () => {
    assert.equal(territoryConditionTickScale(0), 1);
    assert.equal(territoryConditionTickScale(-0.1), 1);
    assert.equal(territoryConditionTickScale(TERRITORY_CONDITION_TICK_SECONDS), 1);
    const peak = territoryConditionTickScale(TERRITORY_CONDITION_TICK_SECONDS * 0.5);
    assert.ok(peak > 1 && peak <= 1 + TERRITORY_CONDITION_TICK_POP_SCALE + 1e-9);
    assert.ok(territoryConditionTickScale(TERRITORY_CONDITION_TICK_SECONDS * 0.25) < peak);
});

test('★★★视图：有飞行槽位、逐帧 step、无动效时零开销、拖尾挂在根节点', () => {
    const source = read(FLIGHT_VIEW);
    assert.ok(source.includes('class TerritoryConditionFlightView'));
    assert.ok(source.includes('get hasFlights()'));
    assert.ok(source.includes('step(dt: number): void'));
    assert.ok(source.includes('cancel(target: Node): void'));
    // 红线：运行时 new Sprite 必须 CUSTOM + 不 trim，否则节点大小跟着帧变。
    assert.ok(source.includes('sprite.trim = false'));
    assert.ok(source.includes('Sprite.SizeMode.CUSTOM'));
    assert.ok(source.includes('addComponent(UITransform)'));
    // 白色三角拖尾：Graphics 画在**根节点**上（父先子后 ⇒ 拖尾压在图标下面）。
    assert.ok(source.includes('addComponent(Graphics)'));
    assert.ok(source.includes('writeTerritoryConditionTrailQuads('));
    assert.ok(source.includes('territoryConditionFlightSecondsOf('));
    // 落地回调带 cellId：气泡靠它决定"哪一颗这一拍才改数字 / 抖一下"。
    assert.ok(source.includes('arrived?.(cellId)'));
    // 起飞那一帧必须先写 `this.frame` 再落节点：`this.frame` 逐帧复用，
    // 直接 apply 会拿上一条飞行的残留帧（刚起飞就跳到半路）。
    const writeAt = source.indexOf('writeTerritoryConditionFlightFx(slot.elapsed, this.frame, slot.seconds)');
    const applyAt = source.indexOf('if (flying) this.apply(slot);');
    assert.ok(writeAt > 0 && applyAt > writeAt);
});

test('★★★视图：有激活格就飞；变大不飞；落地才改数字并抖一下；首帧不飞', () => {
    const source = read(BUBBLE_VIEW);
    assert.ok(source.includes('get hasAnimations()'));
    assert.ok(source.includes('if (!Number.isFinite(visual.shownValue)) return false;'));
    // 变大不飞（回退 / 换章重算），持平仍飞（胜利通过不改累计数，但要有反馈）。
    assert.ok(source.includes('if (bubble.value > visual.shownValue) return false;'));
    assert.ok(source.includes('territoryConditionFlightOriginIndex('));
    // pending 隔离：等落地那一拍才 applyContent(..., true)。
    assert.ok(source.includes('visual.pending = bubble;'));
    assert.ok(source.includes('private readonly arrive = (cellId: number): void => {'));
    assert.ok(source.includes('this.startHit(visual);'));
    assert.ok(source.includes('this.applyContent(visual, bubble, true);'));
    // 受击抖动叠在基准落点上（每拍 sync 会重写基准，不能写绝对坐标）。
    assert.ok(source.includes('private writePosition(visual: ITerritoryConditionBubbleVisual): void {'));
    assert.ok(source.includes('visual.baseX + dx'));
    assert.ok(source.includes('writeTerritoryConditionHitOffset('));
    // 气泡先消失（激活格自己的条件）⇒ 取消飞向它的图标，别飞向空处。
    assert.ok(source.includes('this.flights?.cancel(visual.node);'));
});

test('★★★接线：解锁与胜利通过都进「刚激活」池，激活那一拍才递过去', () => {
    const source = read(MAP_VIEW);
    assert.ok(source.includes('private noteUnlockedForFlight(cellId: number): void {'));
    assert.ok(source.includes('this.noteUnlockedForFlight(cellId);'));
    // 胜利通过收进来的格也要飞（用户「各类关卡胜利通过」）。
    assert.ok(source.includes('for (const cellId of input.victoryClaimCells) this.noteUnlockedForFlight(cellId);'));
    assert.ok(source.includes('const claimed = input.victoryClaimCells.length > 0;'));
    assert.ok(source.includes('const activating = openedGrew || claimed;'));
    assert.ok(source.includes('private unlockFlightCellsNow(): readonly number[] {'));
    assert.ok(source.includes('const openedGrew = openedNow > this.lastConditionOpened;'));
    assert.ok(source.includes('activating ? this.unlockFlightCellsNow() : null);'));
    assert.ok(source.includes('if (this.conditionBubbleView?.hasAnimations) this.conditionBubbleView.step(dt);'));
    // 首帧 / 换章不是"玩家激活"：整图从锁变亮不许补飞。
    assert.ok(source.includes('this.unlockedFlightCells.length = 0;'));
});

test('★★★元数据：新视图脚本有 .meta（uuid 手写，编辑器才会接纳）', () => {
    const meta = FLIGHT_VIEW + '.meta';
    assert.ok(existsSync(meta));
    const parsed = JSON.parse(read(meta)) as { importer?: string; uuid?: string };
    assert.equal(parsed.importer, 'typescript');
    assert.match(parsed.uuid ?? '', /^[0-9a-f-]{36}$/);
});
