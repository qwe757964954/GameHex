import * as territoryViewUtilSandbox from '../assets/script/app/territory/view/TerritoryViewUtil';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as gridLayout from '../assets/script/core/hex/HexGridLayout';
import * as cloud from '../assets/script/app/territory/view/TerritoryCloud';
// 视图新增 import ⇒ 这里必须同步登记（漏了就是 `未预期依赖`，三十几条用例一起红，
// 看起来像"云层整段坏了"，其实只是白名单少一行）。
import * as cloudIdle from '../assets/script/app/territory/model/TerritoryCloudIdle';
import {
    TERRITORY_CLOUD_IDLE_COLUMN_STEP,
    TERRITORY_CLOUD_IDLE_SECONDS,
} from '../assets/script/app/territory/model/TerritoryCloudIdle';
import * as layout from '../assets/script/app/territory/model/TerritoryMapLayout';
import { decodePngRgba } from './helpers/png-alpha';
import {
    TERRITORY_CLOUD_ART_HEIGHT,
    TERRITORY_CLOUD_ART_OFFSET_Y,
    TERRITORY_CLOUD_ART_WIDTH,
    TERRITORY_CLOUD_BODY_HEIGHT,
    TERRITORY_CLOUD_BODY_WIDTH,
    TERRITORY_CLOUD_CLAIM_SLACK_PX,
    TERRITORY_CLOUD_VARIANT_CULL_EDGE,
    TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO,
    TERRITORY_CLOUD_DISSOLVE_BODY_SCALE,
    TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y,
    TERRITORY_CLOUD_DISSOLVE_BURST_END,
    TERRITORY_CLOUD_DISSOLVE_BURST_HOLD,
    TERRITORY_CLOUD_DISSOLVE_BURST_START,
    TERRITORY_CLOUD_DISSOLVE_HOLD,
    TERRITORY_CLOUD_DISSOLVE_SECONDS,
    TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE,
    TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE,
    TERRITORY_CLOUD_DOLLY_FADE_SECONDS,
    TERRITORY_CLOUD_DOLLY_FIT_MARGIN,
    TERRITORY_CLOUD_DOLLY_IN_SECONDS,
    TERRITORY_CLOUD_DOLLY_OUT_SECONDS,
    TERRITORY_CLOUD_FILL_FADE_SECONDS,
    TERRITORY_CLOUD_FILL_WAVE_SPREAD,
    TERRITORY_CLOUD_FILL_WAVE_STAGGER,
    TERRITORY_CLOUD_FALLBACK_KISS_PX,
    TERRITORY_CLOUD_FULL_HEIGHT,
    TERRITORY_CLOUD_KEEP_OUT_PX,
    TERRITORY_CLOUD_KISS_PX,
    TERRITORY_CLOUD_DIAMOND_RING_COLUMNS,
    TERRITORY_CLOUD_COLUMN_STAGGER,
    TERRITORY_CLOUD_POCKET_MAX_CELLS,
    TERRITORY_CLOUD_POCKET_SCALE,
    TERRITORY_CLOUD_ROW_OVERLAP,
    TERRITORY_CLOUD_SCALE,
    TERRITORY_CLOUD_SLOT_OVERLAP,
    TERRITORY_CLOUD_SLOT_OVERLAP_MAX,
    TERRITORY_CLOUD_SLOT_OVERLAP_MIN,
    TERRITORY_CLOUD_ROW_OVERLAP_MAX,
    TERRITORY_CLOUD_ROW_OVERLAP_MIN,
    territoryCloudArtOffsetY,
    territoryCloudDissolveFrame,
    territoryCloudDollyFadeDue,
    territoryCloudDollyFitScale,
    territoryCloudDollyTotalSeconds,
    territoryCloudDollyZoom,
    territoryCloudFillOpacity,
    territoryCloudFillPoints,
    territoryCloudFillWaveOpacity,
    territoryCloudFillWaveOrder,
    territoryCloudFillWaveWindow,
    territoryCloudKeepOutPoints,
    territoryCloudPocketCells,
    territoryCloudSlots,
    territoryTileOutlinePoints,
} from '../assets/script/app/territory/view/TerritoryCloud';
import { assetExists, assetPath } from './helpers/asset-paths';

/**
 * 「章节地图未解锁云」判据（2026-10-23 第四版口径）
 * ------------------------------------------------------------------
 *   ① 云与地块留**固定 15px** 间隔、不遮挡地块 ⇒ 挡云遮罩 = 已解锁格面外扩 15px（反向 Mask）；
 *   ② 序列帧**只在消散时**用，未解锁是**静止图**（`cloud_body_0`，不轮播）；
 *   ③ 云体与影子是**两张同画布图**（`cloud_body_N` / `cloud_shadow_N`，美术层离线拆的），
 *      **所有影子画在所有云体之下** —— 而且是**一个全局影子层**（`CloudKeepOut` 的第 0 个孩子，
 *      里面再分"铺满"与"真实云层"两个子分组）；每层各带一个影子分组是不够的，
 *      云层影子会画到铺满层云体上（2026-10-26 灰云带）；
 *   ④ 云洞**不裁剪**：每格一朵、缩到 `TERRITORY_CLOUD_POCKET_SCALE`；
 *   ⑤ 铺满整块内容层，**全地图解锁后整层关掉**。
 * 外加视图接线守卫（层序、消散层自带的"排除自己"遮罩、换章复位、无帧降级）。
 *
 * ⚠️ 第四版**删掉**了「运行时按行切 SpriteFrame」那套（`TERRITORY_CLOUD_*_BAND` /
 * `territoryCloudBandRect` / 视图 `sliceFrame`）：`SpriteFrame.rect` 是自上而下的，按
 * "原点在左下"推 y 会把体 / 影两刀整体互换，实机表现为**影子压在云体上、整片云发灰**。
 * 文末的反向守卫就是为了不让它回来。
 */

const read = (path: string): string => readFileSync(path, 'utf8');
const stripComments = (source: string): string => source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

// ============================================================
// ① 挡云区：格面外扩 15px
// ============================================================

/** 格面六边形原始顶点（与模型同一个口径，这里独立重算一遍当对照）。 */
function faceOutline(): { x: number; y: number }[] {
    const hw = gridLayout.HEX_GRID_FACE_WIDTH / 2;
    const hh = gridLayout.HEX_GRID_FACE_HEIGHT / 2;
    const qw = gridLayout.HEX_GRID_FACE_WIDTH / 4;
    return [
        { x: hw, y: 0 },
        { x: qw, y: hh },
        { x: -qw, y: hh },
        { x: -hw, y: 0 },
        { x: -qw, y: -hh },
        { x: qw, y: -hh },
    ];
}

const EPSILON = 1e-9;

test('挡云多边形：6 个点、逆时针、每条边**精确外移 15px**（基准是「格面 + 侧壁」，不是格面）', () => {
    const inset = TERRITORY_CLOUD_KEEP_OUT_PX;
    assert.equal(inset, 15, '用户口径是固定 15px');
    const face = faceOutline();
    const outline = territoryTileOutlinePoints();
    const points = territoryCloudKeepOutPoints();
    assert.equal(points.length, outline.length, '六边形就要 6 个点');

    // 🔴 2026-10-26 七版：基准是**地块可见轮廓**（格面 + 下方侧壁）。
    //    只按格面外扩时，遮罩底边比图底还高 11px ⇒ 云压在侧壁上，读成"底部 0 间隙"
    //    （用户：「底部的云层也要和地块有 15px 的间隙」）。
    assert.equal(gridLayout.HEX_GRID_TILE_SIDE_HEIGHT, 31,
        '侧壁高度是美术实测（2026-12-02 换图后 128×126，台面 + 描边 y=0…95）');
    const hh = gridLayout.HEX_GRID_FACE_HEIGHT / 2;
    const bottomY = -hh - gridLayout.HEX_GRID_TILE_SIDE_HEIGHT;
    // 上面两个顶点不动、下面两个顶点整体下移一段侧壁 —— 网格底部才不会被"当成薄纸"。
    assert.equal(outline[1].y, hh, '上边顶点不下移');
    assert.equal(outline[2].y, hh, '上边顶点不下移');
    assert.ok(Math.abs(outline[4].y - bottomY) < 1e-9, '左下顶点要下移一段侧壁');
    assert.ok(Math.abs(outline[5].y - bottomY) < 1e-9, '右下顶点要下移一段侧壁');
    assert.ok(Math.abs(outline[4].x - face[4].x) < 1e-9 && Math.abs(outline[5].x - face[5].x) < 1e-9,
        '侧壁是**竖直**下移（x 不变），不是把多边形等比拉高');

    // 底边必须比"格面底边外扩 15px"再低一段侧壁 —— 这才是用户要的那 15px 间隙。
    const bottomEdge = Math.min(...points.map((point) => point.y));
    assert.ok(Math.abs(bottomEdge - (bottomY - inset)) < 1e-6,
        `遮罩底边应在 ${bottomY - inset}，实际 ${bottomEdge}（少了侧壁就只剩 ${-hh - inset}）`);
    assert.ok(bottomEdge < -hh - inset, '底边必须比"只按格面算"更低，否则云又会压到侧壁上');

    // 每条边外移 inset ⇒ 用它自己的单位外法线量，两个端点到原边的距离都必须是 15。
    // ⚠️ 这条正是"按顶点等比放大"会挂的地方：那种做法在斜边上只有 ~7.5px。
    for (let index = 0; index < outline.length; index += 1) {
        const a = outline[index];
        const b = outline[(index + 1) % outline.length];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        const nx = dy / length;
        const ny = -dx / length;
        for (const vertex of [points[index], points[(index + 1) % points.length]]) {
            const distance = (vertex.x - a.x) * nx + (vertex.y - a.y) * ny;
            assert.ok(Math.abs(distance - inset) < 1e-6,
                `第 ${index} 条边的端点离原边 ${distance}，不是 ${inset}`);
        }
    }
    // 方向对：外扩后的多边形一定把地块轮廓整个包住（面积更大）。
    const area = (list: readonly { x: number; y: number }[]): number => {
        let sum = 0;
        for (let index = 0; index < list.length; index += 1) {
            const p = list[index];
            const q = list[(index + 1) % list.length];
            sum += p.x * q.y - q.x * p.y;
        }
        return sum / 2;
    };
    assert.ok(area(points) > area(outline), '外扩多边形的面积必须更大（方向反了就成缩小）');
    assert.ok(area(outline) > area(face), '地块轮廓必须比格面大（下面那圈侧壁）');
});

test('挡云多边形：inset = 0 就是地块轮廓本身；脏参数不产出 NaN', () => {
    const zero = territoryCloudKeepOutPoints(0);
    // 基准是「格面 + 侧壁」，不是格面 —— 见上面那条用例。
    const outline = territoryTileOutlinePoints();
    for (let index = 0; index < outline.length; index += 1) {
        assert.ok(Math.abs(zero[index].x - outline[index].x) < EPSILON, `inset=0 第 ${index} 点 x 应与地块轮廓重合`);
        assert.ok(Math.abs(zero[index].y - outline[index].y) < EPSILON, `inset=0 第 ${index} 点 y 应与地块轮廓重合`);
    }
    // 脏参数分两条规矩，别混着断：
    //   ① 负数 ⇒ 按 0 处理（= 贴地块轮廓），不是"退回 15"；
    //   ② NaN / ±Infinity / 非数字 ⇒ 退回默认 15。
    // 共同点：绝不产出 NaN 坐标（NaN 会让整块遮罩静默消失，连报错都没有）。
    for (const dirty of [-5, -1e9]) {
        const points = territoryCloudKeepOutPoints(dirty);
        for (let index = 0; index < outline.length; index += 1) {
            assert.ok(Math.abs(points[index].x - outline[index].x) < EPSILON, `负数 inset ${dirty} 应按 0 处理`);
            assert.ok(Math.abs(points[index].y - outline[index].y) < EPSILON, `负数 inset ${dirty} 应按 0 处理`);
        }
    }
    const fallback = territoryCloudKeepOutPoints();
    for (const dirty of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'x' as unknown as number]) {
        const points = territoryCloudKeepOutPoints(dirty);
        for (let index = 0; index < points.length; index += 1) {
            const point = points[index];
            assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), `脏 inset ${String(dirty)} 产出了 NaN`);
            assert.ok(Math.abs(point.x - fallback[index].x) < EPSILON, `脏 inset ${String(dirty)} 应退回默认 15`);
            assert.ok(Math.abs(point.y - fallback[index].y) < EPSILON, `脏 inset ${String(dirty)} 应退回默认 15`);
        }
    }
});

// ============================================================
// ② 消散时间轴
// ============================================================

test('消散时间轴：云体原地快速缩小 + 变透明；炸开环从地块中心由小扩到大再散尽', () => {
    // 用户 2026-11-30 第 5 轮：
    //   ①「层消失时，以地块为圆心向外扩散炸开消散」 ⇒ 环（burst*）。
    //   ②「云层自身同时播放快速缩小变透明的过程」 ⇒ 云体 scale / opacity，且**不位移、不换帧**。
    // 第 6 轮修正：「动画节奏加强、播放时间加长、快进缓出」—— 0.42 太短读不出节奏，改成 0.9 左右，
    // 并把缓出从二次换成三次（前段更陡、收尾更慢）。所以下面钉的是**区间**，不是某一个数。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_SECONDS >= 0.7 && TERRITORY_CLOUD_DISSOLVE_SECONDS <= 1.2,
        `消散时长 ${TERRITORY_CLOUD_DISSOLVE_SECONDS}s 不合理（第 6 轮口径：要"加长"到 0.7~1.2s）`);
    const n = 2;
    // ⚠️ `HOLD` / `SHADOW_GONE` / `BURST_HOLD` 都是**进度比例**（0.14 = 前 14%），不是秒。
    const total = TERRITORY_CLOUD_DISSOLVE_SECONDS;
    const at = (seconds: number) => {
        const frame = territoryCloudDissolveFrame(seconds, n);
        assert.ok(frame, `k=${seconds} 不该是 null`);
        return frame!;
    };
    const atT = (ratio: number) => at(ratio * total);

    // ① 起手：云体原样（1 倍全不透明），环已经在地块中心、但只有 `BURST_START` 那么小。
    const start = at(0);
    assert.equal(start.scale, 1, '起手云体还是 1 倍（不许"先胀一下"——那是上一版的 PUNCH）');
    assert.equal(start.opacity, 1);
    assert.equal(start.shadowScale, 1);
    assert.equal(start.shadowOpacity, 1);
    assert.equal(start.burstIndex, 0, '环第一帧 = 裂出洞的环');
    assert.equal(start.burstOpacity, 1, '环起手就是实的（这一帧云还盖着，淡入会闪一下）');
    assert.equal(start.burstScale, TERRITORY_CLOUD_DISSOLVE_BURST_START);
    // 起手"约一格宽"：格面 123 ÷ 云图 200 ≈ 0.6 ⇒ 环从地块边缘起、向外扩，才是"以地块为圆心"。
    // 太小（0.3）会被 200px 的云整个盖住，看得见时已经淡了一半；太大（≥1）会读成"云原地放大"。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_START >= 0.45 && TERRITORY_CLOUD_DISSOLVE_BURST_START <= 0.75,
        `环起手 ${TERRITORY_CLOUD_DISSOLVE_BURST_START} 应约等于一格宽（0.6）`);

    // ② hold 段：云体一点不动（不缩不淡不位移），环在扩。
    for (const ratio of [0.02, 0.06, TERRITORY_CLOUD_DISSOLVE_HOLD * 0.99]) {
        const frame = atT(ratio);
        assert.equal(frame.scale, 1, `hold 段（t=${ratio}）云体不许开始缩`);
        assert.equal(frame.opacity, 1, `hold 段（t=${ratio}）云体不许开始淡`);
        assert.equal(frame.shadowScale, 1);
        assert.equal(frame.shadowOpacity, 1);
        assert.ok(frame.burstScale > TERRITORY_CLOUD_DISSOLVE_BURST_START, '环从第一帧就开始扩');
    }

    // ③ 云体：hold 之后**单调缩小 + 单调变透明**，收尾正好落在 BODY_SCALE / 0。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BODY_SCALE > 0 && TERRITORY_CLOUD_DISSOLVE_BODY_SCALE < 1,
        '云体必须真的缩小（0 < BODY_SCALE < 1）');
    let previousScale = 1;
    let previousOpacity = 1;
    for (let index = 0; index <= 100; index += 1) {
        const ratio = TERRITORY_CLOUD_DISSOLVE_HOLD
            + (1 - TERRITORY_CLOUD_DISSOLVE_HOLD) * (index / 101);
        const frame = atT(ratio);
        assert.ok(frame.scale <= previousScale + 1e-9,
            `云体缩放必须在缩（t=${ratio}：${previousScale} → ${frame.scale}）`);
        assert.ok(frame.opacity <= previousOpacity + 1e-9,
            `云体不透明度必须单调降（t=${ratio}：${previousOpacity} → ${frame.opacity}）`);
        previousScale = frame.scale;
        previousOpacity = frame.opacity;
    }
    assert.ok(previousScale > TERRITORY_CLOUD_DISSOLVE_BODY_SCALE - 0.05
        && previousScale < TERRITORY_CLOUD_DISSOLVE_BODY_SCALE + 0.05,
        `收尾云体应缩到 ${TERRITORY_CLOUD_DISSOLVE_BODY_SCALE}，实际 ${previousScale}`);
    assert.ok(previousOpacity < 0.05, `收尾云体要几乎全透，实际 ${previousOpacity}`);
    // 前段陡（"快速"）：过半时长时已经缩掉一半以上 —— 缓入的话最后才会突然变小。
    const half = atT(TERRITORY_CLOUD_DISSOLVE_HOLD + (1 - TERRITORY_CLOUD_DISSOLVE_HOLD) * 0.5);
    assert.ok(half.scale < 1 - (1 - TERRITORY_CLOUD_DISSOLVE_BODY_SCALE) * 0.6,
        `缩小必须前段陡（半程只缩到 ${half.scale}），否则读不出"快速缩小"`);
    // 第 6 轮「快进缓出」的量化口径：缩 / 淡的行程要**前 1/3 走完七成以上、后 1/3 只动一点点**。
    // 实测三种缓出在前 1/3 / 后 1/3 的行程：二次 55% / 11%、三次 70% / 3.7%、四次 80% / 1.2%。
    // 这一版取四次 —— 二次读成匀速，三次还差一口气（用户要"节奏加强"）。
    const shrinkStart = TERRITORY_CLOUD_DISSOLVE_HOLD;
    const span = 1 - shrinkStart;
    const early = atT(shrinkStart + span / 3);
    const late = atT(shrinkStart + (span * 2) / 3);
    const travel = 1 - TERRITORY_CLOUD_DISSOLVE_BODY_SCALE;
    assert.ok((1 - early.scale) / travel > 0.65,
        `前 1/3 要走完 ≥65% 的行程（实际 ${((1 - early.scale) / travel * 100).toFixed(1)}%），否则不是"快进"`);
    assert.ok((1 - late.scale) / travel > 0.93,
        `后 1/3 前已基本缩到位（实际 ${((1 - late.scale) / travel * 100).toFixed(1)}%），收尾要慢`);
    assert.ok(late.opacity < 0.08,
        `后 1/3 起就只剩不到 8% 的不透明度（实际 ${late.opacity.toFixed(3)}），收尾才不会读成"匀速"`);

    // ④ 云自己的影子：比云体收得更小、更早归零（云缩没了，地上不该剩一团灰）。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_SHADOW_SCALE < TERRITORY_CLOUD_DISSOLVE_BODY_SCALE,
        '影子收尾必须比云体更小');
    for (const ratio of [0.4, 0.6, 0.9]) {
        const frame = atT(ratio);
        assert.ok(frame.shadowScale < frame.scale,
            `影子要收得比云体小（t=${ratio}：体 ${frame.scale} / 影 ${frame.shadowScale}）`);
        assert.ok(frame.shadowOpacity <= frame.opacity,
            `影子不许比云体更实（t=${ratio}）`);
    }
    assert.equal(atT(TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE).shadowOpacity, 0,
        `影子必须在 ${TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE} 之前归零`);
    assert.ok(atT(TERRITORY_CLOUD_DISSOLVE_SHADOW_GONE).opacity > 0,
        '影子归零时云体还该留一点（否则两个一起没，"云先缩、影先散"读不出来）');

    // ⑤ 炸开环：一路**向外扩**（单调增），口径是"约一格半宽"。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_END > 1,
        `环收尾 ${TERRITORY_CLOUD_DISSOLVE_BURST_END} 必须大于 1（要扩出自己那一格）`);
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_END <= 1.6,
        `环扩到 ${TERRITORY_CLOUD_DISSOLVE_BURST_END} 会盖住三格以上，读成"整片云炸了"`);
    let expanding = start.burstScale;
    for (let index = 1; index <= 100; index += 1) {
        const ratio = index / 101;
        const frame = atT(ratio);
        assert.ok(frame.burstScale >= expanding - 1e-9,
            `环的缩放不许回跌（t=${ratio}：${expanding} → ${frame.burstScale}）`);
        assert.ok(frame.burstScale <= TERRITORY_CLOUD_DISSOLVE_BURST_END + 1e-9,
            `环的缩放越界（t=${ratio}：${frame.burstScale}）`);
        expanding = frame.burstScale;
    }
    assert.ok(expanding > TERRITORY_CLOUD_DISSOLVE_BURST_END - 0.05, '收尾环要扩到 BURST_END');

    // ⑥ 环的不透明度：BURST_HOLD 之前全实（云还在缩，环不该淡），之后单调降到 0。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_HOLD < 0.5,
        `环 ${TERRITORY_CLOUD_DISSOLVE_BURST_HOLD} 之后才开始淡 ⇒ 前半段要实，才看得出"炸开"`);
    assert.equal(atT(TERRITORY_CLOUD_DISSOLVE_BURST_HOLD * 0.99).burstOpacity, 1,
        'BURST_HOLD 之前环必须全实');
    let previousBurst = 1;
    for (let index = 0; index <= 100; index += 1) {
        const ratio = TERRITORY_CLOUD_DISSOLVE_BURST_HOLD
            + (1 - TERRITORY_CLOUD_DISSOLVE_BURST_HOLD) * (index / 101);
        const frame = atT(ratio);
        assert.ok(frame.burstOpacity <= previousBurst + 1e-9, `环的透明度回涨了（t=${ratio}）`);
        previousBurst = frame.burstOpacity;
    }
    assert.ok(previousBurst < 0.05, `收尾环要几乎全透，实际 ${previousBurst}`);

    // ⑦ 帧号按总进度均分：前半是环、后半是碎屑（2 帧 ⇒ 0.5 处换）。
    assert.equal(atT(0.2).burstIndex, 0);
    assert.equal(atT(0.6).burstIndex, 1);
    assert.equal(atT(0.99).burstIndex, n - 1);

    // ⑧ 环心偏移是**美术事实**：环在 200×240 画布上半（高 120）⇒ 环心在画布中心之上 60px。
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y > 0 && TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y < 120,
        `环心偏移 ${TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y} 不合理`);

    // 到点即 null（收云的唯一信号）；之后也一直 null。
    assert.equal(territoryCloudDissolveFrame(TERRITORY_CLOUD_DISSOLVE_SECONDS, n), null);
    assert.equal(territoryCloudDissolveFrame(TERRITORY_CLOUD_DISSOLVE_SECONDS * 3, n), null);
    // 没有消散帧 ⇒ 直接 null（视图那条"没帧也照样按时间收掉"靠它）。
    assert.equal(territoryCloudDissolveFrame(0.1, 0), null);
    // 脏参数不产 NaN（NaN 的坐标会让节点静默消失，连报错都没有）。
    for (const dirty of [Number.NaN, Number.NEGATIVE_INFINITY, 'x' as unknown as number]) {
        const frame = territoryCloudDissolveFrame(dirty, n);
        assert.ok(frame === null || (Number.isFinite(frame.scale) && Number.isFinite(frame.burstScale)
            && Number.isFinite(frame.burstOpacity) && Number.isFinite(frame.opacity)),
        `脏秒数 ${String(dirty)} 产出了 NaN 姿态`);
    }
});


// ============================================================
// ③ 云谱参数
// ============================================================

test('云谱参数：云洞缩小倍率按"整朵云（含影子）+ 15px"算，y 偏移随倍率走', () => {
    assert.ok(TERRITORY_CLOUD_SCALE > 0 && TERRITORY_CLOUD_SCALE <= 2,
        `倍率 ${TERRITORY_CLOUD_SCALE} 越界：0 会让云消失且零报错`);
    // 美术图 200×240、云体（含投影）占 y=0…198 ⇒ 重心比画布中心高 21.5，取负值压回来。
    assert.ok(TERRITORY_CLOUD_ART_OFFSET_Y < 0 && TERRITORY_CLOUD_ART_OFFSET_Y > -40,
        `y 偏移 ${TERRITORY_CLOUD_ART_OFFSET_Y} 不合理`);
    assert.ok(TERRITORY_CLOUD_DISSOLVE_HOLD > 0 && TERRITORY_CLOUD_DISSOLVE_HOLD < 1);

    // 🔴 y 偏移必须**按倍率**算：写死常数时，缩得越小云整体越往下漂（云洞就是这么跑到下面那格去的）。
    assert.ok(Math.abs(territoryCloudArtOffsetY(1) - TERRITORY_CLOUD_ART_OFFSET_Y) < 1e-9,
        '1.0 倍必须与 `TERRITORY_CLOUD_ART_OFFSET_Y` 同一个值');
    assert.ok(Math.abs(territoryCloudArtOffsetY(0.5) - TERRITORY_CLOUD_ART_OFFSET_Y / 2) < 1e-9,
        '半倍时偏移也要减半，否则重心与格面中心对不上');
    assert.equal(territoryCloudArtOffsetY(Number.NaN), TERRITORY_CLOUD_ART_OFFSET_Y,
        '脏倍率要退回 1.0 倍的值，不许产出 NaN 坐标');

    // 云洞可用空间 = 格面 + 四周 15px。
    const room = {
        width: gridLayout.HEX_GRID_FACE_WIDTH + TERRITORY_CLOUD_KEEP_OUT_PX * 2,
        height: gridLayout.HEX_GRID_FACE_HEIGHT + TERRITORY_CLOUD_KEEP_OUT_PX * 2,
    };
    assert.ok(TERRITORY_CLOUD_POCKET_SCALE > 0 && TERRITORY_CLOUD_POCKET_SCALE < 1, '必须是"缩小"，不是放大');
    // ⚠️ 判据是**整朵云**（云体 200×120 + 地面投影 = 198 高），不是只有云体：
    //    老口径按 120 算出来的 0.74 实机高 147，比洞的 120 高出 27 ⇒ 糊到上下相邻地块上（2026-10-26 截图）。
    assert.ok(TERRITORY_CLOUD_BODY_WIDTH === TERRITORY_CLOUD_ART_WIDTH, '云体宽就是画布宽（200）');
    assert.ok(TERRITORY_CLOUD_FULL_HEIGHT > TERRITORY_CLOUD_BODY_HEIGHT, '整朵云比云体高（下面还有影子）');
    assert.ok(TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_POCKET_SCALE < room.width,
        `云洞云宽 ${TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_POCKET_SCALE} 压到了 15px 间隔（可用 ${room.width}）`);
    assert.ok(TERRITORY_CLOUD_FULL_HEIGHT * TERRITORY_CLOUD_POCKET_SCALE < room.height,
        `云洞云高 ${TERRITORY_CLOUD_FULL_HEIGHT * TERRITORY_CLOUD_POCKET_SCALE} 压到了 15px 间隔（可用 ${room.height}）`);
    // 但也不能小到变成孤立小白点：云体至少占洞宽的一半。
    assert.ok(TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_POCKET_SCALE > room.width / 2,
        '缩过头了，读不出"这里被雾盖着"');
});

// ============================================================
// ④ 铺满背景的虚拟格点
// ============================================================

test('铺满：虚拟格点与真实格**同间距同相位**（延伸同一张格网，不是另铺一层）', () => {
    const rows = 6;
    const columns = 7;
    const width = columns * gridLayout.HEX_GRID_VIEW_COLUMN_SPACING + 600;
    const height = rows * gridLayout.HEX_GRID_VIEW_ROW_SPACING + 600;
    // `occupied` = 真实云层已经盖了的格（这里假设只有 0 号格有内容）。
    const occupied = new Set<number>([0]);
    const points = territoryCloudFillPoints(rows, columns, width, height, occupied);
    assert.ok(points.length > 0, '留白那圈必须有云，否则滚到边缘就露底图');

    const real = new Map<string, number>();
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = gridLayout.hexGridViewPoint(row, column, rows, columns);
            real.set(`${point.x}|${point.y}`, row * columns + column);
        }
    }
    for (const point of points) {
        const cellId = real.get(`${point.x}|${point.y}`);
        if (cellId === undefined) continue;
        assert.notEqual(cellId, 0, '真实云层已经盖了的格不许重复铺（同一处两朵会更亮、边界一眼可见）');
    }
    // 🔴 2026-10-26 回归守卫：格网里**没有内容**的格也必须铺到。
    //    章节图 20×20 / 400 格里只有 ~117 格配了内容，老口径只铺格网外那圈 ⇒ 地图上留下
    //    整条裸露的沙漠底图（用户截图左侧红框：「未解锁的地块没有云层遮挡，空了一块背景图」）。
    const covered = new Set(points.map((point) => `${point.x}|${point.y}`));
    let bare = 0;
    for (let cellId = 0; cellId < rows * columns; cellId += 1) {
        if (cellId === 0) continue;
        const point = gridLayout.hexGridViewPoint(Math.floor(cellId / columns), cellId % columns, rows, columns);
        if (!covered.has(`${point.x}|${point.y}`)) bare += 1;
    }
    assert.equal(bare, 0, `${bare} 个"格内空格"没被铺满层盖住 ⇒ 那里会直接露出底图`);
    // 相位对齐：每个点的 x 一定落在真实格的列距网格上（差值为 92.25 的整数倍）。
    const spacing = gridLayout.HEX_GRID_VIEW_COLUMN_SPACING;
    const baseX = gridLayout.hexGridViewPoint(0, 0, rows, columns).x;
    for (const point of points) {
        const steps = (point.x - baseX) / spacing;
        assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `x=${point.x} 不在列距网格上（${steps} 格）`);
    }
    // 铺满的边界必须**盖过内容层**：内容层四周那一圈才是"滚到边缘不露底图"的关键。
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    assert.ok(Math.min(...xs) < -width / 2 + TERRITORY_CLOUD_ART_WIDTH, '左边那圈没铺到');
    assert.ok(Math.max(...xs) > width / 2 - TERRITORY_CLOUD_ART_WIDTH, '右边那圈没铺到');
    assert.ok(Math.min(...ys) < -height / 2 + TERRITORY_CLOUD_ART_HEIGHT, '下边那圈没铺到');
    assert.ok(Math.max(...ys) > height / 2 - TERRITORY_CLOUD_ART_HEIGHT, '上边那圈没铺到');
    // 脏参数不崩。
    assert.deepEqual(territoryCloudFillPoints(0, 0, 100, 100), []);
    assert.deepEqual(territoryCloudFillPoints(rows, columns, Number.NaN, height), []);
});

// ============================================================
// ④' 云块平铺（2026-11-27 用户五条口径）
// ============================================================
//
// 原话：
//   1. 初始的云不在覆盖全屏，只覆地块未解锁的区域，可以稍微多几块出来（不用整齐的覆盖，多几个完整的云）
//   2. 中间地块云挖孔的逻辑保持不变
//   3. 白云和白云之间不重叠，间隔可以 0px~3px 不用太规律
//   4. 层级 UI -- 所有白云 -- 所有影子 -- 地块
//   5. 一块白云对应 1 个影子，他们的间隔是固定的
//
// 第三轮（同日 16:5x）又补了三条，把"覆盖全屏"这条彻底推翻：
//   ① 允许云块有轻微的遮挡，不用再做切割
//   ② 全屏的云块取消，云层只出现在未解锁的地块上方，没有地块的区域就不会有云
//   ③ 上下两排白色云层的间距也应该在 1~3px 内随机
//
// 分工：`CloudKeepOut`（反向遮罩）现在只管**逐格云**（消散替身），云块层已经搬到遮罩外面
// ⇒ 不再裁形；"不压已解锁地块"改由**挑位置**保证。

/** 一张 `rows × columns` 蜂窝格网的全量格心（与线上 `layout.points` 同口径）。 */
function gridPoints(rows: number, columns: number): Map<number, { x: number; y: number }> {
    const map = new Map<number, { x: number; y: number }>();
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = gridLayout.hexGridViewPoint(row, column, rows, columns);
            map.set(row * columns + column, { x: point.x, y: point.y });
        }
    }
    return map;
}

/**
 * 一块**菱形**地块（`|Δrow| + |Δcolumn| ≤ half` 的那些格）。
 *
 * 为什么专供一块菱形来验：满格的矩形地块上，「不漏格」和「外轮廓收成菱形」是**互斥**的
 * （四个角必须盖云）⇒ 只能拿本身就是菱形的地块来验第八轮的收口。
 */
function diamondPoints(rows: number, columns: number, half: number): Map<number, { x: number; y: number }> {
    const midRow = (rows - 1) / 2;
    const midColumn = (columns - 1) / 2;
    const map = new Map<number, { x: number; y: number }>();
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            if (Math.abs(row - midRow) + Math.abs(column - midColumn) > half) continue;
            const point = gridLayout.hexGridViewPoint(row, column, rows, columns);
            map.set(row * columns + column, { x: point.x, y: point.y });
        }
    }
    return map;
}

test('云块：只铺**未解锁**地块 —— 已解锁格不算被认领，云也只能**擦边**（不切割的前提）', () => {
    const points = gridPoints(6, 6);
    const revealed = new Set([7, 8, 13, 14, 0]);
    const slots = territoryCloudSlots(points, revealed);
    assert.ok(slots.length > 0, '还有一堆格没解锁 ⇒ 必须有云块');
    for (const slot of slots) {
        for (const cellId of slot.cells) {
            assert.ok(!revealed.has(cellId), `格 ${cellId} 已经解锁了，云块不许再认领它`);
        }
    }
    const claimed = new Set(slots.flatMap((slot) => [...slot.cells]));
    for (const cellId of revealed) {
        assert.ok(!claimed.has(cellId), `已解锁的格 ${cellId} 还能被云块认领`);
    }
    // 🔴 第三轮第 1 条：不切割 ⇒ 只能"轻微遮挡"。
    //    判据 = 云体越过已解锁格心的深度：平铺层 ≤ KISS（8px，正好是相邻一列的擦边量），
    //    兜底云没有位置自由度，放宽到 FALLBACK_KISS（16px，斜邻那 15px 躲不掉）。
    //    一旦破了这条，"不切割"就等于"云盖在地块上"，会立刻穿帮。
    const halfW = (TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE) / 2;
    const halfH = (TERRITORY_CLOUD_BODY_HEIGHT * TERRITORY_CLOUD_SCALE) / 2;
    const offsetY = territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);
    for (const slot of slots) {
        const rowY = slot.y - offsetY;
        const limit = slot.fallback ? TERRITORY_CLOUD_FALLBACK_KISS_PX : TERRITORY_CLOUD_KISS_PX;
        for (const cellId of revealed) {
            const cell = points.get(cellId)!;
            const cellY = cell.y + gridLayout.HEX_GRID_CONTENT_LIFT;
            const depth = Math.min(halfW - Math.abs(cell.x - slot.x), halfH - Math.abs(cellY - rowY));
            assert.ok(depth <= limit,
                `一朵${slot.fallback ? '兜底' : '平铺'}云压住了已解锁格 ${cellId} 的格心 ${depth.toFixed(2)}px（上限 ${limit}）`
                + `—— 没有遮罩兜底就会直接盖在地块上（落点 x=${slot.x}, y=${slot.y}）`);
        }
    }
});

test('云块：**没有地块的地方不长云**，只贴着地块留一圈装饰云（第三轮第 2 条）', () => {
    // 一块 4×3 的地块簇 + 右边一大片"格网里有位置但没有地块"的空地。
    const plot = new Map<number, { x: number; y: number }>();
    for (let row = 0; row < 4; row += 1) {
        for (let column = 0; column < 3; column += 1) {
            plot.set(row * 3 + column, { x: column * 92.25, y: row * 90 });
        }
    }
    const slots = territoryCloudSlots(plot, new Set());
    assert.ok(slots.length > 0, '未解锁地块上方必须有云');
    // 空地在 x > 92.25 × 3 = 276.75 之外（地块最多到第 2 列，格心 184.5）。
    const bareLeft = 184.5;
    const reach = TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE * 0.75;
    const far = slots.filter((slot) => slot.x - reach > bareLeft);
    assert.deepEqual(far.map((slot) => slot.x), [],
        '离地块超过"四分之三朵云"的地方不许有云（用户截图红框：那里应该是空的）');
});

test('云块：「可以稍微多几块出来」—— 未解锁区边缘会留一圈"一格都不压"的装饰云（第一轮第 1 条）', () => {
    // ⚠️ 满格的矩形地块上**长不出装饰云**（第八轮实测）：等距格的步长 118 < 半个格距 × 2，
    //    每一个格点上都有未解锁格可认领，边缘那圈就全成了"认领云"。装饰云只在
    //    "地块边界不是一条直线"的地方冒出来（斜边、凹口、顶点），所以拿菱形地块来验。
    const points = diamondPoints(11, 11, 5);
    const slots = territoryCloudSlots(points, new Set());
    const decorative = slots.filter((slot) => slot.cells.length === 0);
    assert.ok(decorative.length > 0,
        '贴着未解锁区的装饰云要保留（用户截图蓝框："可以稍微多几块出来"）');
    // 装饰云也不许飞到没地块的地方去：整片地块范围外最多外扩"四分之三朵云"。
    const reach = TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE * 0.75;
    const xs = [...points.values()].map((point) => point.x);
    const ys = [...points.values()].map((point) => point.y + gridLayout.HEX_GRID_CONTENT_LIFT);
    for (const slot of slots) {
        assert.ok(slot.x >= Math.min(...xs) - reach && slot.x <= Math.max(...xs) + reach,
            `云块跑到地块外面去了（x=${slot.x}）`);
        assert.ok(slot.y - territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE) >= Math.min(...ys) - reach
            && slot.y - territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE) <= Math.max(...ys) + reach,
        `云块跑到地块外面去了（y=${slot.y}）`);
    }
});

test('云块：**等距格** —— 每列同一相位、间距处处相等，奇数列再上移半个行距（第八轮 + 第九轮）', () => {
    // 第八轮：横向整片居中、步长恒定 ⇒ 同一列 x 完全相等；
    // 第九轮：**奇数列整体上移半个行距** → 邻列的云正好盖住"上下两朵之间那道横缝"。
    const points = gridPoints(6, 6);
    const slots = territoryCloudSlots(points, new Set());
    assert.ok(slots.length > 10, `前提：先铺出足够多的云（实际 ${slots.length}）`);

    // ① 不漏格：靠的是步长 < 云体（任何格心都必然落进某一朵），不是"试相位"。
    const claimed = new Set(slots.flatMap((slot) => [...slot.cells]));
    assert.deepEqual([...points.keys()].filter((cellId) => !claimed.has(cellId)), [],
        '整片都是未解锁格 ⇒ 一格都不许漏');

    const stepX = TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE - TERRITORY_CLOUD_SLOT_OVERLAP;
    const stepY = TERRITORY_CLOUD_BODY_HEIGHT * TERRITORY_CLOUD_SCALE - TERRITORY_CLOUD_ROW_OVERLAP;
    const stagger = stepY * TERRITORY_CLOUD_COLUMN_STAGGER;
    assert.ok(stepX > 0 && stepX < TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE,
        `横向步长 ${stepX} 必须落在 (0, 云宽) 里（= 云体 − 重叠）`);
    // 固定值必须还在老的护栏区间内（"云的大小与重叠量不变"）。
    assert.ok(TERRITORY_CLOUD_SLOT_OVERLAP >= TERRITORY_CLOUD_SLOT_OVERLAP_MIN
        && TERRITORY_CLOUD_SLOT_OVERLAP <= TERRITORY_CLOUD_SLOT_OVERLAP_MAX,
    `固定的横向重叠 ${TERRITORY_CLOUD_SLOT_OVERLAP} 跑出护栏区间了`);
    assert.ok(TERRITORY_CLOUD_ROW_OVERLAP >= TERRITORY_CLOUD_ROW_OVERLAP_MIN
        && TERRITORY_CLOUD_ROW_OVERLAP <= TERRITORY_CLOUD_ROW_OVERLAP_MAX,
    `固定的纵向重叠 ${TERRITORY_CLOUD_ROW_OVERLAP} 跑出护栏区间了`);
    // 用户口径「蓝色两列上移 35px」= **行距的一半**。行距从 73 收到 104（第九轮把叠压还给美术、
    // 改由交错补缝）之后，这个数就跟着变成 52 —— 规则不变，数字跟行距走，别在代码里写死 35。
    assert.ok(Math.abs(TERRITORY_CLOUD_COLUMN_STAGGER - 0.5) < 1e-9,
        `隔列上移必须是"半个行距"，实际比例 ${TERRITORY_CLOUD_COLUMN_STAGGER}`);
    assert.ok(Math.abs(stagger - stepY / 2) < 1e-9,
        `隔列上移量 ${stagger} 必须正好是行距 ${stepY} 的一半`);

    // ② 按列分组：x 在同一组等距列上、列内 y 等距、相邻两列相位差 = 上移量。
    const columns = new Map<number, number[]>();
    for (const slot of slots) {
        const key = Math.round(slot.x * 1000) / 1000;
        const list = columns.get(key) ?? [];
        list.push(slot.y);
        columns.set(key, list);
    }
    const xs = [...columns.keys()].sort((a, b) => a - b);
    assert.ok(xs.length > 2, `前提：横向不止两列（实际 ${xs.length}）`);
    const phases = xs.map((x) => {
        const ys = columns.get(x)!.sort((a, b) => a - b);
        const base = ys[0];
        for (const y of ys) {
            const steps = (y - base) / stepY;
            assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6,
                `x=${x} 这一列的 y=${y} 不在等距行上`
                + `（差 ${((steps - Math.round(steps)) * stepY).toFixed(3)}px）`);
        }
        return ((base % stepY) + stepY) % stepY;
    });
    for (let index = 1; index < xs.length; index += 1) {
        assert.ok(Math.abs(xs[index] - xs[index - 1] - stepX) < 1e-6,
            `第 ${index} 列与前一列相距 ${xs[index] - xs[index - 1]}px（应恒为 ${stepX}）`);
        const delta = Math.abs(phases[index] - phases[index - 1]);
        const wrapped = Math.min(delta, stepY - delta);
        assert.ok(Math.abs(wrapped - stagger) < 1e-6,
            `第 ${index} 列与前一列的相位差 ${wrapped.toFixed(2)}px`
            + `（应等于隔列上移量 ${stagger}）—— 差这点就"没交错"或"错两倍"`);
    }
});

test('云块：菱形收口 —— 装饰云按「离中心的高度」收窄，未解锁格照盖不受限（第八轮）', () => {
    // 菱形只夹装饰云（`cells` 为空）、而且只收"上下两端"：中段最宽、顶/底收到 0。
    // ⚠️ 认领未解锁格的那朵**不许**被收掉 —— 菱形不能拿漏格换（所以拿"本身是菱形"的地块来验：
    //    满格的矩形地块无论怎么铺都不可能是菱形，最多只能"不超出中段"）。
    assert.ok(TERRITORY_CLOUD_DIAMOND_RING_COLUMNS >= 1,
        '装饰云在菱形里必须留至少一格余量，否则中段那圈会被整排裁掉');

    const points = diamondPoints(11, 11, 5);
    const slots = territoryCloudSlots(points, new Set());
    assert.ok(slots.length > 10, `前提：先铺出足够多的云（实际 ${slots.length}）`);
    const claimed = new Set(slots.flatMap((slot) => [...slot.cells]));
    assert.deepEqual([...points.keys()].filter((cellId) => !claimed.has(cellId)), [],
        '菱形收口不许把"压着未解锁格"的朵也收掉');

    // 按**列**分组（第九轮起同一"排"已经不是一条直线了）：每列的落点跨度 = max(y) − min(y)。
    const byColumn = new Map<number, number[]>();
    for (const slot of slots) {
        const key = Math.round(slot.x * 1000) / 1000;
        const list = byColumn.get(key) ?? [];
        list.push(slot.y);
        byColumn.set(key, list);
    }
    const keys = [...byColumn.keys()].sort((a, b) => a - b);
    assert.ok(keys.length >= 5, `前提：至少 5 列（实际 ${keys.length}）`);
    const spans = keys.map((key) => {
        const ys = byColumn.get(key)!;
        return Math.max(...ys) - Math.min(...ys);
    });
    const widest = Math.max(...spans);
    const narrowest = Math.min(...spans);
    assert.ok(widest - narrowest > 1e-6, '每一列都一样长 ⇒ 根本没在收口');

    // ① 最宽那一列必须落在"中间"附近 —— 收口以中心为轴，不是歪的。
    const middle = (keys.length - 1) / 2;
    const widestAt = spans.indexOf(widest);
    assert.ok(Math.abs(widestAt - middle) <= 1,
        `最宽的一列是第 ${widestAt} 列（共 ${keys.length}），应该在中间第 ${middle} 列附近 —— 菱形歪了`);
    // ② 最左 / 最右那一列必须明显更短（收口）。
    assert.ok(spans[0] < widest * 0.9,
        `最左一列长 ${spans[0]}，中间 ${widest} —— 左边没收口，读不出菱形`);
    assert.ok(spans[spans.length - 1] < widest * 0.9,
        `最右一列长 ${spans[spans.length - 1]}，中间 ${widest} —— 右边没收口，读不出菱形`);
    // ③ 从两端往中间走出来必须**单调变长**（锯齿状收口读起来还是"错缝"，不是菱形）。
    for (let index = 1; index <= widestAt; index += 1) {
        assert.ok(spans[index] >= spans[index - 1] - 1e-6,
            `第 ${index} 列（${spans[index]}）比左边一列（${spans[index - 1]}）短 —— 左半部不是单调张开`);
    }
    for (let index = keys.length - 1; index > widestAt; index -= 1) {
        assert.ok(spans[index - 1] >= spans[index] - 1e-6,
            `第 ${index - 1} 列（${spans[index - 1]}）比右边一列（${spans[index]}）短 —— 右半部不是单调张开`);
    }
});

test('云块：同一列里**不许在雾中留缺口** —— 认领云的跨度之内必须连续（第八轮）', () => {
    // 收口只许"在两端收"，不许把中间那圈装饰云也裁掉：裁在中间就是雾里一个洞
    // （上下邻居都是云、中间空一格，露底图）。这条是真机上看出来的：`chapter_02` 有一处
    // 中间缺了一朵，成因是"按 |离中心的高度| ≤ 收口半径"一刀切在两朵装饰云之间。
    // ⚠️ 第九轮起"一排"已经不是一个 y 了（奇数列上移半行）⇒ 连续性按**列**验。
    const points = diamondPoints(11, 11, 5);
    const slots = territoryCloudSlots(points, new Set());
    const stepY = TERRITORY_CLOUD_BODY_HEIGHT * TERRITORY_CLOUD_SCALE - TERRITORY_CLOUD_ROW_OVERLAP;
    const byColumn = new Map<number, number[]>();
    for (const slot of slots) {
        const key = Math.round(slot.x * 1000) / 1000;
        const list = byColumn.get(key) ?? [];
        list.push(slot.y);
        byColumn.set(key, list);
    }
    assert.ok(byColumn.size >= 5, `前提：至少 5 列（实际 ${byColumn.size}）`);
    for (const [key, ys] of byColumn) {
        ys.sort((a, b) => a - b);
        for (let index = 1; index < ys.length; index += 1) {
            const steps = (ys[index] - ys[index - 1]) / stepY;
            assert.ok(Math.abs(steps - 1) < 1e-6,
                `x=${key} 这一列有个 ${steps.toFixed(2)} 步宽的空档`
                + `（y=${ys[index - 1]} → ${ys[index]}）`
                + ' —— 同一列上下都是云、中间空一格，就是雾里一个洞');
        }
    }
});

test('云块：被已解锁地块围住的单格，兜底也要压一朵（雾洞里不许露出地块）', () => {
    // 3×3 里只有中心那格没解锁 ⇒ 任何"整朵网格"都会顺带压到已解锁格，只能兜底。
    const points = new Map<number, { x: number; y: number }>();
    for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
            points.set(row * 3 + column, { x: column * 92.25, y: row * 90 });
        }
    }
    const center = 4;
    const revealed = new Set([...points.keys()].filter((cellId) => cellId !== center));
    const slots = territoryCloudSlots(points, revealed);
    assert.equal(slots.length, 1, '只剩那一个洞要盖');
    assert.deepEqual([...slots[0].cells], [center], '兜底云就压在那格上');
    // 第四轮起兜底云落**最近的排**里（不再死钉格心），但必须仍然压得住这格。
    const halfW = (TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE) / 2;
    assert.ok(Math.abs(slots[0].x - points.get(center)!.x) <= halfW + 1e-6,
        `兜底云离格心 ${Math.abs(slots[0].x - points.get(center)!.x)}px，已经压不住这格了`);
    // ⚠️ 第四轮把 KISS 放宽到 16 之后，这种"斜邻围住的单格"平铺层自己就能盖住
    //    （压进斜邻 15px ≤ 16），兜底只在更刁钻的形状上才出现 —— 这里不钉 fallback 标记。
    // 云洞格交给页面顶层那层代班 ⇒ 这里**别再补兜底云**（平铺层自己盖住的不算重复，
    // 兜底才是"在同一格上再叠一朵"）。
    const withPocket = territoryCloudSlots(points, revealed, TERRITORY_CLOUD_SCALE, [center]);
    assert.equal(withPocket.filter((slot) => slot.fallback === true && slot.cells.includes(center)).length, 0,
        '云洞格已经由顶层云洞层代班，这里不许再补兜底云');
});

test('云块：白云之间**几乎连成一片**（横 76 / 纵 47 恒定）+ 隔列上移半行 —— 第四轮 / 第六轮 / 第九轮', () => {
    const points = gridPoints(6, 6);
    const slots = territoryCloudSlots(points, new Set());
    assert.ok(slots.length > 10, `前提：先铺出足够多的云（实际 ${slots.length}）`);
    const tileW = TERRITORY_CLOUD_BODY_WIDTH * TERRITORY_CLOUD_SCALE;
    const tileH = TERRITORY_CLOUD_BODY_HEIGHT * TERRITORY_CLOUD_SCALE;
    const stepX = tileW - TERRITORY_CLOUD_SLOT_OVERLAP;
    const stepY = tileH - TERRITORY_CLOUD_ROW_OVERLAP;

    // 纵向：**同一列**里相邻两朵才是"上下排"。
    const byColumn = new Map<number, number[]>();
    // 横向：同一个 y 上的两朵之间一定**隔了一整列**（奇数列上移半行 ⇒ 同 y 只有同奇偶的列）。
    const byRow = new Map<number, number[]>();
    for (const slot of slots) {
        const columnKey = Math.round(slot.x * 1000) / 1000;
        const columnYs = byColumn.get(columnKey) ?? [];
        columnYs.push(slot.y);
        byColumn.set(columnKey, columnYs);
        const rowKey = Math.round(slot.y * 1000) / 1000;
        const rowXs = byRow.get(rowKey) ?? [];
        rowXs.push(slot.x);
        byRow.set(rowKey, rowXs);
    }
    assert.ok(byColumn.size > 1, '前提：不止一列云');
    for (const [key, ys] of byColumn) {
        ys.sort((a, b) => a - b);
        for (let index = 1; index < ys.length; index += 1) {
            const overlap = tileH - (ys[index] - ys[index - 1]);
            // 🔴 恒定值（第八轮）：叠多少不再逐排摇，一摇就又"有的地方紧、有的地方松"。
            assert.ok(Math.abs(overlap - TERRITORY_CLOUD_ROW_OVERLAP) < 1e-6,
                `x=${key} 这一列量到 ${overlap.toFixed(2)}px 的纵向重叠`
                + `（应恒为 ${TERRITORY_CLOUD_ROW_OVERLAP}）`);
            // 护栏：仍在第六轮按真美术帧量出来的那一档里（44~50 ⇒ 最宽竖缝 6px）。
            assert.ok(overlap >= TERRITORY_CLOUD_ROW_OVERLAP_MIN - 1e-6
                && overlap <= TERRITORY_CLOUD_ROW_OVERLAP_MAX + 1e-6,
            `纵向重叠 ${overlap.toFixed(2)}px 跑出护栏区间`
            + ` [${TERRITORY_CLOUD_ROW_OVERLAP_MIN}, ${TERRITORY_CLOUD_ROW_OVERLAP_MAX}]`);
        }
    }
    // 横向：列距恒定；同一 y 上相邻两朵**隔一列**（相距 2 × 步长），中间那一格由错开的邻列补。
    for (const [key, xs] of byRow) {
        xs.sort((a, b) => a - b);
        for (let index = 1; index < xs.length; index += 1) {
            const gap = xs[index] - xs[index - 1];
            const steps = gap / stepX;
            assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6 && Math.round(steps) >= 1 && Math.round(steps) % 2 === 0,
                `y=${key} 这一排上两朵相距 ${gap.toFixed(2)}px（= ${steps.toFixed(2)} 个列步长）`
                + ' —— 同一 y 上只该出现同奇偶的列，间距必是 2 × 步长的整数倍');
        }
    }
    // 交错本身：相邻两列的 y 相位差必须是半个行距（第九轮的全部内容就这一条）。
    const columnKeys = [...byColumn.keys()].sort((a, b) => a - b);
    const phases = columnKeys.map((key) => {
        const ys = byColumn.get(key)!;
        return ((ys[0] % stepY) + stepY) % stepY;
    });
    const expected = stepY * TERRITORY_CLOUD_COLUMN_STAGGER;
    for (let index = 1; index < phases.length; index += 1) {
        const delta = Math.abs(phases[index] - phases[index - 1]);
        const wrapped = Math.min(delta, stepY - delta);
        assert.ok(Math.abs(wrapped - expected) < 1e-6,
            `相邻两列只错开 ${wrapped.toFixed(2)}px（应 ${expected}）—— 错开量不对就填不上缝`);
    }
});

test('云块：落点含「格面中心抬升」；锚点跟着**整批地块**——解锁一格不会让整片云漂移', () => {
    const halfH = (TERRITORY_CLOUD_BODY_HEIGHT * TERRITORY_CLOUD_SCALE) / 2;
    const offsetY = territoryCloudArtOffsetY(TERRITORY_CLOUD_SCALE);

    // ① 抬升：单格图。铺法锚在「格心 + HEX_GRID_CONTENT_LIFT」上，第一行的行心必然是
    //    `格心 + 抬升 - 半个云高`。少了这个 12.5，整片云会低一格半、压住下一排地块。
    const one = new Map<number, { x: number; y: number }>([[0, { x: 0, y: 0 }]]);
    const single = territoryCloudSlots(one, new Set());
    assert.ok(single.length > 0, '单格未解锁也要盖云');
    const rowYs = single.map((slot) => slot.y - offsetY).sort((a, b) => a - b);
    assert.ok(Math.abs(rowYs[0] - (0 + gridLayout.HEX_GRID_CONTENT_LIFT - halfH)) < 1e-9,
        `第一行行心必须是 ${gridLayout.HEX_GRID_CONTENT_LIFT - halfH}，实际 ${rowYs[0]}`);

    // ② 认领关系自洽：一朵云只认领它纵向上真的盖住的格（±半个云高）。
    const points: Map<number, { x: number; y: number }> = gridPoints(6, 6);
    const all = territoryCloudSlots(points, new Set());
    assert.ok(all.length > 0);
    for (const slot of all) {
        for (const cellId of slot.cells) {
            // 与模型同口径：格心 = 布局点 + 格面中心抬升。
            const cellY = points.get(cellId)!.y + gridLayout.HEX_GRID_CONTENT_LIFT;
            const dy = Math.abs(cellY - (slot.y - offsetY));
            assert.ok(dy <= halfH + TERRITORY_CLOUD_CLAIM_SLACK_PX + 1e-6,
                `格 ${cellId} 被一朵离它 ${dy}px 的云认领了`);
        }
    }

    // ③ 锚点：包围盒按**整批地块的格心**算，与解锁了谁无关 ⇒ 解锁一格后，**格子铺出来的那些**
    //    横向落点一个都不许变（否则每解锁一格整片云都会整体漂一下）。
    //    兜底云（被已解锁地块围住的单格就地压一朵）不在这条判据里 —— 它就长在那格格心上。
    const after = territoryCloudSlots(points, new Set([7]));
    const isFallback = (slot: { x: number; cells: readonly number[] }): boolean =>
        slot.cells.length === 1 && Math.abs(slot.x - points.get(slot.cells[0])!.x) < 1e-9;
    const xs = (slots: readonly { x: number; cells: readonly number[] }[]): number[] => [...new Set(
        slots.filter((slot) => !isFallback(slot)).map((slot) => Math.round(slot.x * 100)),
    )].sort((a, b) => a - b);
    for (const x of xs(after)) {
        assert.ok(xs(all).includes(x), `解锁一格后冒出新的横向落点 ${x / 100} ⇒ 整片云被重排了（会看到云整体漂一下）`);
    }
});

test('云块：全解锁 / 没有格心 ⇒ 一朵都不铺（也不许抛错）', () => {
    const points = gridPoints(4, 4);
    const all = new Set(points.keys());
    assert.deepEqual(territoryCloudSlots(points, all), [], '全解锁后还挂着云 = 清完图边缘还一圈雾');
    assert.deepEqual(territoryCloudSlots(null, new Set()), []);
    assert.deepEqual(territoryCloudSlots(undefined, new Set([0])), []);
    assert.deepEqual(territoryCloudSlots(new Map(), new Set([0])), []);
    // 脏倍率退回默认，不产出 NaN。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const slots = territoryCloudSlots(points, new Set([0]), bad);
        for (const slot of slots) {
            assert.ok(Number.isFinite(slot.x) && Number.isFinite(slot.y), `倍率 ${bad} 产出了 NaN 坐标`);
        }
    }
});


// ============================================================
// ⑤ 云洞判定
// ============================================================

/** 造一个 rows×columns 的格网，返回「已解锁」集合（按 `keep` 决定谁留成未解锁）。 */
function revealedGrid(rows: number, columns: number, unrevealed: readonly number[]): Set<number> {
    const blocked = new Set(unrevealed);
    const revealed = new Set<number>();
    for (let cellId = 0; cellId < rows * columns; cellId += 1) {
        if (!blocked.has(cellId)) revealed.add(cellId);
    }
    return revealed;
}

test('云洞判定：被包围的单格 / 两格算洞；连到边缘的雾不算；全解锁就没有洞', () => {
    const rows = 5;
    const columns = 5;
    const middle = 2 * columns + 2;
    // 只剩中间一格：四周全是已解锁 ⇒ 是洞。
    assert.deepEqual(territoryCloudPocketCells(rows, columns, revealedGrid(rows, columns, [middle])), [middle]);
    // 中间相邻两格：整块被包围 ⇒ 都算洞。
    const pair = [middle, middle + 1];
    assert.deepEqual(territoryCloudPocketCells(rows, columns, revealedGrid(rows, columns, pair)).sort(), pair.sort());
    // 贴边那一格（0 号）连到地图外 ⇒ 不封闭，不算洞。
    assert.deepEqual(territoryCloudPocketCells(rows, columns, revealedGrid(rows, columns, [0])), []);
    // 全解锁 ⇒ 没有未解锁格，自然没有洞。
    assert.deepEqual(territoryCloudPocketCells(rows, columns, revealedGrid(rows, columns, [])), []);
});

test('云洞判定：超过封顶的大片未探索区不当洞（不然半张图会被搬到 UI 之上）', () => {
    const rows = 8;
    const columns = 8;
    // 中间挖一块 3×3（9 格）的雾：四周都被解锁包住，但超过封顶 ⇒ 不处理。
    const block: number[] = [];
    for (let row = 3; row <= 5; row += 1) {
        for (let column = 3; column <= 5; column += 1) block.push(row * columns + column);
    }
    assert.ok(block.length > TERRITORY_CLOUD_POCKET_MAX_CELLS);
    assert.deepEqual(territoryCloudPocketCells(rows, columns, revealedGrid(rows, columns, block)), []);
    // 封顶值本身要合理：太小会漏掉"两格大的洞"，太大会把半张图搬上去。
    assert.ok(TERRITORY_CLOUD_POCKET_MAX_CELLS >= 2 && TERRITORY_CLOUD_POCKET_MAX_CELLS <= 16);
});

// ============================================================
// ⑥ 盖云格位：只盖「配了内容的格」（山猫口径）
// ============================================================

test('territoryCloudCells：只盖 sites + candidateCells + 起始格，空白格不盖（山猫口径）', () => {
    const rows = 5;
    const columns = 5;
    const points = new Map<number, { x: number; y: number }>();
    for (let cellId = 0; cellId < rows * columns; cellId += 1) {
        const point = gridLayout.hexGridViewPoint(Math.floor(cellId / columns), cellId % columns, rows, columns);
        points.set(cellId, point);
    }
    const cells = cloud.territoryCloudCells(
        {
            sites: [{ cellId: 1 }, { cellId: 7 }],
            randomSites: { candidateCells: [11, 13] },
            startCellId: 12,
        },
        points,
    );
    assert.deepEqual(
        cells.map((cell) => cell.cellId),
        [1, 7, 11, 12, 13],
        '只盖配置格 + 起始格，且升序去重',
    );
    // 坐标 = 布局点（未加 HEX_GRID_CONTENT_LIFT，视图侧 sync 统一加）。
    const p12 = points.get(12)!;
    assert.equal(cells.find((cell) => cell.cellId === 12)!.x, p12.x);
    assert.equal(cells.find((cell) => cell.cellId === 12)!.y, p12.y);
    // 空白格（不在 sites / candidates / start）不盖 —— 盖了也永远散不掉，纯噪声。
    assert.equal(cells.some((cell) => cell.cellId === 0), false);
    assert.equal(cells.some((cell) => cell.cellId === 24), false);
});

test('territoryCloudCells：重复格只出一朵；points 缺格跳过不崩', () => {
    const points = new Map([
        [1, { x: 10, y: 20 }],
        [2, { x: 30, y: 40 }],
    ]);
    const cells = cloud.territoryCloudCells(
        {
            sites: [{ cellId: 1 }, { cellId: 2 }],
            randomSites: { candidateCells: [1] }, // 与 site 重复
            startCellId: 2, // 与 site 重复
        },
        points,
    );
    assert.deepEqual(cells.map((cell) => cell.cellId), [1, 2], '去重后仍升序');
    // points 里缺的格（防御：布局与地图不同源）⇒ 跳过，不产出 NaN 坐标；
    // 有 point 的格照常盖（points 缺的是 startCellId 5，不是 site 99）。
    const sparse = new Map([[99, { x: 1, y: 2 }]]);
    const out = cloud.territoryCloudCells({ sites: [{ cellId: 99 }], startCellId: 5 }, sparse);
    assert.deepEqual(out.map((cell) => cell.cellId), [99], '有 point 的 site 要盖，缺 point 的 start 跳过');
    assert.ok(out.every((cell) => Number.isFinite(cell.x) && Number.isFinite(cell.y)), '不许产出 NaN 坐标');
});

// ============================================================
// 视图接线（vm + cc 桩）
// ============================================================

class NodeStub {
    name: string;
    isValid = true;
    active = true;
    layer = 33554432;
    parent: NodeStub | null = null;
    children: NodeStub[] = [];
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    worldPosition = { x: 0, y: 0, z: 0 };
    worldScale = { x: 1, y: 1, z: 1 };
    private readonly components = new Map<unknown, unknown>();

    constructor(name = '') {
        this.name = name;
    }

    setParent(parent: NodeStub): void {
        if (this.parent) {
            const index = this.parent.children.indexOf(this);
            if (index >= 0) this.parent.children.splice(index, 1);
        }
        this.parent = parent;
        parent.children.push(this);
    }

    getSiblingIndex(): number {
        return this.parent ? this.parent.children.indexOf(this) : -1;
    }

    setSiblingIndex(index: number): void {
        if (!this.parent) return;
        const list = this.parent.children;
        const from = list.indexOf(this);
        if (from >= 0) list.splice(from, 1);
        list.splice(Math.max(0, Math.min(index, list.length)), 0, this);
    }

    getChildByName(name: string): NodeStub | null {
        return this.children.find((child) => child.name === name) ?? null;
    }

    setPosition(x: number, y: number, z: number): void {
        this.position = { x, y, z };
    }

    setScale(x: number, y: number, z: number): void {
        this.scale = { x, y, z };
    }

    setWorldPosition(value: { x: number; y: number; z: number } | number, y?: number, z?: number): void {
        // `cc.Node.setWorldPosition` 两种签名都收（Vec3 / 三个数）；视图两条分支都会用到。
        this.worldPosition = typeof value === 'number'
            ? { x: value, y: y ?? 0, z: z ?? 0 }
            : { x: value.x, y: value.y, z: value.z };
    }

    setWorldScale(value: { x: number; y: number; z: number } | number, y?: number, z?: number): void {
        this.worldScale = typeof value === 'number'
            ? { x: value, y: y ?? 1, z: z ?? 1 }
            : { x: value.x, y: value.y, z: value.z };
    }

    addComponent(ctor: new () => unknown): any {
        const component = new ctor() as { node?: NodeStub };
        // 视图是 `sprite.node` 拿节点的（不再单独维护 nodes 表）⇒ 桩必须补这条反向引用。
        component.node = this;
        this.components.set(ctor, component);
        return component;
    }

    getComponent(ctor: unknown): any {
        return this.components.get(ctor) ?? null;
    }

    destroy(): void {
        this.isValid = false;
        if (this.parent) {
            const index = this.parent.children.indexOf(this);
            if (index >= 0) this.parent.children.splice(index, 1);
        }
        this.parent = null;
    }

    removeFromParent(): void {
        if (!this.parent) return;
        const index = this.parent.children.indexOf(this);
        if (index >= 0) this.parent.children.splice(index, 1);
        this.parent = null;
    }
}

class SpriteStub {
    static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 };
    isValid = true;
    node: NodeStub | null = null;
    trim = true;
    sizeMode = 0;
    /** 桩里用 `any`：用例要直接读 `.name`，`unknown` 会让 tsc 报 TS2339。 */
    spriteFrame: any = null;
    private _color = { r: 255, g: 255, b: 255, a: 255 };

    /**
     * 真 `Sprite.color` 是个 setter，会把值**拷进**组件内部。
     *
     * 桩必须照抄这个语义：视图为了不在 `update` 里造垃圾，复用同一个 `Color` 容器写多个节点
     * （`this.tint.a = value; sprite.color = this.tint`）—— 桩若直接存引用，体 / 影就**共享**同一个
     * 对象，后写的那个会把前一个的 alpha 覆盖掉（用例里表现为"云体的 a 跟着影子变成 0"）。
     */
    get color(): { r: number; g: number; b: number; a: number } {
        return this._color;
    }

    set color(value: { r: number; g: number; b: number; a: number }) {
        this._color = { r: value.r, g: value.g, b: value.b, a: value.a };
    }
}

/**
 * `UIOpacity` 桩（铺满层的淡出时间轴写它）。
 *
 * ⚠️ `opacity` 是 **0~255** 的整数（`cc.UIOpacity` 的口径），不是 0~1 ——
 *    视图里那句 `× 255` 正是靠这条桩来钉的（写成 0~1 用例立刻红）。
 */
class UIOpacityStub {
    node: NodeStub | null = null;
    opacity = 255;
}

class UITransformStub {
    /** 节点反向引用（`NodeStub.addComponent` 会写进来）。 */
    node: NodeStub | null = null;

    /**
     * 局部点 → 世界点（只做**平移 + 缩放**，桩里没有旋转）。
     *
     * 视图用它把「内容层偏移 150px」换算到世界坐标 —— 少了这条，云洞层会整体低 150
     * （2026-10-26 实机红圈就是这个）。
     */
    convertToWorldSpaceAR(point: { x: number; y: number; z?: number }): { x: number; y: number; z: number } {
        const node = this.node;
        if (!node) return { x: point.x, y: point.y, z: point.z ?? 0 };
        return {
            x: node.worldPosition.x + point.x * node.worldScale.x,
            y: node.worldPosition.y + point.y * node.worldScale.y,
            z: node.worldPosition.z,
        };
    }
}

class Vec3Stub {
    constructor(
        public x = 0,
        public y = 0,
        public z = 0,
    ) {}
}

class ColorStub {
    constructor(
        public r = 255,
        public g = 255,
        public b = 255,
        public a = 255,
    ) {}

    set(r: number, g: number, b: number, a: number): this {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
        return this;
    }
}

class MaskStub {
    static Type = { GRAPHICS_RECT: 0, GRAPHICS_ELLIPSE: 1, GRAPHICS_STENCIL: 2, SPRITE_STENCIL: 3 };
    node: NodeStub | null = null;
    type = MaskStub.Type.GRAPHICS_RECT;
    inverted = false;
    enabled = true;
}

/** item prefab 桩：`instantiate` 每次都照它克隆一个 `UITransform + Sprite` 节点。 */
class PrefabStub {
    constructor(public readonly name = 'TerritoryCloudItem') {}
}

/** `Graphics` 桩：只记"被画了什么"，用来验挡云多边形真的写进去了。 */
class GraphicsStub {
    node: NodeStub | null = null;
    fillColor = new ColorStub();
    clearCalls = 0;
    fillCalls = 0;
    /** 依次记录 moveTo / lineTo / close，便于数多边形与顶点。 */
    readonly ops: { op: string; x?: number; y?: number }[] = [];

    clear(): void {
        this.clearCalls += 1;
        this.ops.length = 0;
    }

    moveTo(x: number, y: number): void {
        this.ops.push({ op: 'moveTo', x, y });
    }

    lineTo(x: number, y: number): void {
        this.ops.push({ op: 'lineTo', x, y });
    }

    close(): void {
        this.ops.push({ op: 'close' });
    }

    fill(): void {
        this.fillCalls += 1;
    }

    /** 画了几个多边形（= 几个 moveTo）。一个外扩六边形 = 1 个多边形。 */
    get polygonCount(): number {
        return this.ops.filter((item) => item.op === 'moveTo').length;
    }

    /** 一共落了多少个顶点（moveTo + lineTo）。一个外扩六边形 = 6 个顶点。 */
    get vertexCount(): number {
        return this.ops.filter((item) => item.op === 'moveTo' || item.op === 'lineTo').length;
    }
}

let cloudItemClassRef: any = null;
const ccStub = {
    _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
    Component: class {},
    Node: NodeStub,
    Sprite: SpriteStub,
    UITransform: UITransformStub,
    Color: ColorStub,
    Graphics: GraphicsStub,
    Mask: MaskStub,
    Vec3: Vec3Stub,
    UIOpacity: UIOpacityStub,
    Prefab: PrefabStub,
    instantiate: () => {
        const node = new NodeStub('TerritoryCloudItem');
        const transform = node.addComponent(UITransformStub);
        const sprite = node.addComponent(SpriteStub);
        if (cloudItemClassRef) {
            const item = node.addComponent(cloudItemClassRef);
            item.viewTransform = transform;
            item.sprite = sprite;
        }
        return node;
    },
};

/** 视图类在 vm 里跑：`cc` 换桩，模型、几何常量与 `TerritoryCloudItemView` 用真模块。 */
function viewClass(): any {
    const itemSource = read('assets/script/app/territory/view/TerritoryCloudItemView.ts');
    const itemCode = ts.transpileModule(itemSource, {
        compilerOptions: { experimentalDecorators: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const itemExports: Record<string, any> = {};
    runInNewContext(itemCode, {
        exports: itemExports,
        console,
        require: (name: string) => {
            if (name === 'cc') return ccStub;
            if (name === './TerritoryViewUtil') return territoryViewUtilSandbox;
            throw new Error(`未预期依赖 ${name}`);
        },
    });
    cloudItemClassRef = itemExports.TerritoryCloudItemView;
    const source = read('assets/script/app/territory/view/TerritoryCloudView.ts');
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const exports: Record<string, any> = {};
    runInNewContext(code, {
        exports,
        console,
        require: (name: string) => {
            if (name === 'cc') return ccStub;
            if (name === './TerritoryCloudItemView') return itemExports;
            if (name === './TerritoryTheme') return { TERRITORY_THEME_TOKENS: { maskClear: new ColorStub(255, 255, 255, 0) } };
            if (name === '../view/TerritoryCloud' || name === './TerritoryCloud') return cloud;
            // 待机波动（左边那一列云的"呼吸"）也是视图 import 的真模块。
            if (name === '../model/TerritoryCloudIdle') return cloudIdle;
            // 云洞层要用「内容层偏移」对齐 `MapLayer`（`applyContentShift` 写在孩子上的 150px）。
            if (name === '../model/TerritoryMapLayout') return layout;
            if (name === '../../../core/hex/HexGridLayout') return gridLayout;
            throw new Error(`未预期依赖 ${name}`);
        },
    });
    return exports;
}

/** 每个用例都会 `new` 一次视图：模块只转译一次（不然一个文件几十次 `transpileModule`）。 */
let viewExportsCache: Record<string, any> | null = null;
function viewModule(): Record<string, any> {
    if (!viewExportsCache) viewExportsCache = viewClass();
    return viewExportsCache;
}

/** 云图帧桩：视图只认 `name`（云体 / 影子 / 消散各一套图，不再有 rect 换算）。 */
function frames(prefix: string, count: number): { name: string }[] {
    return Array.from({ length: count }, (_, index) => ({ name: `${prefix}${index}` }));
}

/**
 * 一套标准的四组云图 —— 与 `image/territory/cloud/` 下的真实文件名逐一对应
 * （由 `tools/split_cloud_layers.py` 从 `cloud_idle_0` / `cloud_dissolve_0…1` 拆出来）。
 */
function cloudFrames() {
    return {
        body: frames('cloud_body_', 1),
        shadow: frames('cloud_shadow_', 1),
        dissolveBody: frames('cloud_dissolve_body_', 2),
        dissolveShadow: frames('cloud_dissolve_shadow_', 2),
    };
}

/**
 * 拆分后的五档云图：体 / 影**各 5 张、同下标配对**（`cloud_body_0…4` / `cloud_shadow_0…4`）。
 * 与 `tools/split_cloud_layers.py` 的产物一一对应，下标 = `ITerritoryCloudSlot.variant`。
 */
function blockFrames() {
    return {
        body: frames('cloud_body_', 5),
        shadow: frames('cloud_shadow_', 5),
        dissolveBody: frames('cloud_dissolve_body_', 2),
        dissolveShadow: frames('cloud_dissolve_shadow_', 2),
        blockBodies: frames('cloud_body_', 5),
        blockShadows: frames('cloud_shadow_', 5),
    };
}

/** 层里的云节点（跳过常驻的 `CloudShadow` 影子分组）。 */
function cloudNodes(layer: NodeStub | null): NodeStub[] {
    const shadowName = viewModule().TERRITORY_CLOUD_SHADOW_NODE;
    return (layer?.children ?? []).filter((child) => child.name !== shadowName);
}

/** 按名字取一朵云（体 / 影都行）。 */
function findNode(layer: NodeStub | null, name: string): NodeStub | null {
    return (layer?.children ?? []).find((child) => child.name === name) ?? null;
}

/** 帧名（云体 / 影子各是一张独立图：`cloud_body_0` / `cloud_shadow_0`）。 */
function frameName(sprite: SpriteStub | null): string {
    return String(sprite?.spriteFrame?.name ?? '');
}

/** 一张 3 格的布局：格 0/1/2 依次排开（坐标只要不同就行）。 */
function cells(count = 3): { cellId: number; x: number; y: number }[] {
    return Array.from({ length: count }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
}

/**
 * 全量格心（`setKeepOutPoints` 的入参）。
 *
 * 🔴 2026-11-27 起地图云层**不再**按内容层尺寸密铺（`territoryCloudFillPoints` 那套），
 * 改成 {@link territoryCloudSlots} 按「全量格心 + 已解锁集合」平铺 —— 用例不喂格心
 * 就一朵云都铺不出来（`keepOutPoints === null ⇒ []`）。真实页面每帧都喂（`renderMap`）。
 */
function cloudGrid(
    list: readonly { cellId: number; x: number; y: number }[],
): Map<number, { x: number; y: number }> {
    return new Map(list.map((cell) => [cell.cellId, { x: cell.x, y: cell.y }]));
}

/** 在父节点下造一个静态层节点（prefab 里的层级在用例里照抄一份）。 */
function layerNode(parent: NodeStub, name: string, withMask = false): NodeStub {
    const node = new NodeStub(name);
    node.setParent(parent);
    node.addComponent(UITransformStub);
    if (withMask) {
        // 与 prefab 序列化一致：GRAPHICS_STENCIL + 反向 + 默认关闭。
        // `bind` 不能写 `inverted`（Mask.onLoad 前 subComp 为 null），所以桩也必须先带好。
        const mask = node.addComponent(MaskStub) as MaskStub;
        mask.type = MaskStub.Type.GRAPHICS_STENCIL;
        mask.inverted = true;
        mask.enabled = false;
        node.addComponent(GraphicsStub);
    }
    return node;
}

/** 照 `MainTerritoryMap.prefab` 造云层静态根（P0-1 之后视图不再自己建层）。 */
function cloudRoot(mapLayer: NodeStub): NodeStub {
    const root = layerNode(mapLayer, 'TerritoryCloudRoot');
    const shadow = layerNode(root, 'CloudShadow');
    layerNode(shadow, 'CloudFillShadow');
    layerNode(shadow, 'CloudLayerShadow');
    const keepOut = layerNode(root, 'CloudKeepOut', true);
    layerNode(keepOut, 'CloudLayer');
    layerNode(root, 'CloudFillLayer');
    const burst = layerNode(root, 'CloudBurstLayer');
    layerNode(burst, 'CloudBurstShadow');
    const dissolve = layerNode(root, 'CloudDissolveLayer', true);
    layerNode(dissolve, 'CloudShadow');
    layerNode(root, 'CloudPool').active = false;
    return root;
}

/** 云洞层（prefab 页面根下、`MapViewport` 之后）。 */
function cloudPocket(page: NodeStub): NodeStub {
    const pocket = layerNode(page, 'TerritoryCloudPocket');
    layerNode(pocket, 'CloudShadow');
    return pocket;
}

const itemPrefabStub = new PrefabStub();

/** 一套标准舞台：页面根 → MapViewport → MapLayer；云层是 prefab 形状的静态根。 */
function stage() {
    const page = new NodeStub('Page');
    const viewport = new NodeStub('MapViewport');
    viewport.setParent(page);
    const mapLayer = new NodeStub('MapLayer');
    mapLayer.setParent(viewport);
    const background = new NodeStub('MapBackground');
    background.setParent(mapLayer);
    const gridLayer = new NodeStub('GridLayer');
    gridLayer.setParent(mapLayer);
    const stationIconLayer = new NodeStub('StationIconLayer');
    stationIconLayer.setParent(mapLayer);
    const root = cloudRoot(mapLayer);
    const gainLayer = new NodeStub('GainLayer');
    gainLayer.setParent(mapLayer);
    const pocket = cloudPocket(page);
    const mod = viewModule();
    const view = new mod.TerritoryCloudView();
    view.bind(root, pocket, itemPrefabStub);
    view.setFrames(cloudFrames());
    return { page, viewport, mapLayer, gridLayer, root, pocket, view, cloud: mod };
}

/** 一套带页面根的舞台（云洞层要挂在 `MapLayer.parent.parent` 上）。 */
function stageWithPage() {
    const page = new NodeStub('Page');
    const viewport = new NodeStub('MapViewport');
    viewport.setParent(page);
    // 模拟顶部 UI（玩家信息 / 资源栏）：云洞层必须排在它**之后**才压得住。
    const playerInfo = new NodeStub('PlayerInfo');
    playerInfo.setParent(page);
    const mapLayer = new NodeStub('MapLayer');
    mapLayer.setParent(viewport);
    const gridLayer = new NodeStub('GridLayer');
    gridLayer.setParent(mapLayer);
    const root = cloudRoot(mapLayer);
    const gainLayer = new NodeStub('GainLayer');
    gainLayer.setParent(mapLayer);
    const pocket = cloudPocket(page);
    const mod = viewModule();
    const view = new mod.TerritoryCloudView();
    view.bind(root, pocket, itemPrefabStub);
    view.setFrames(cloudFrames());
    return { page, viewport, playerInfo, mapLayer, gridLayer, root, pocket, view, cloud: mod };
}

test('云消散批量轨道同帧结束全部结算，推进不复制键数组', () => {
    const { view } = stage();
    const runtime = view;
    const settled: unknown[] = [];
    const tracks = [1, 2, 3].map(cellId => ({ cellId, elapsed: 0 }));
    runtime.dissolving = new Map(tracks.map(track => [track.cellId, track]));
    runtime.poseAt = (elapsed: number) => elapsed < 0.2 ? {} : null;
    runtime.applyDissolve = () => {};
    runtime.settleDissolve = (track: unknown) => settled.push(track);
    runtime.stepDissolve(0.1);
    assert.equal(runtime.dissolving.size, 3);
    runtime.stepDissolve(0.1);
    assert.equal(runtime.dissolving.size, 0);
    assert.deepEqual(settled, tracks);
    const source = readFileSync('assets/script/app/territory/view/TerritoryCloudView.ts', 'utf8');
    const method = source.slice(source.indexOf('private stepDissolve('), source.indexOf('private applyDissolve('));
    assert.doesNotMatch(method, /Array\.from|\.\.\./);
});

test('prefab 层序：影子 → 挡云遮罩(逐格云) → 云块 → 炸开环 → 消散层；云洞层压在页面 UI 之后', () => {
    const { mapLayer, root, pocket, view, cloud: mod } = stageWithPage();
    // MapLayer 下只多一个静态根，不再把五层散着插进 MapLayer。
    const names = mapLayer.children.map((child: NodeStub) => child.name);
    assert.deepEqual(names, ['GridLayer', 'TerritoryCloudRoot', 'GainLayer'], `MapLayer 只挂静态根，实际 ${names.join('/')}`);
    // 根内顺序 = 渲染顺序：影子在所有云体之下；炸开环在消散层之前（环画在云下面）。
    const rootNames = root.children.map((child: NodeStub) => child.name);
    assert.deepEqual(rootNames, [
        mod.TERRITORY_CLOUD_SHADOW_NODE,
        mod.TERRITORY_CLOUD_KEEP_OUT_NODE,
        mod.TERRITORY_CLOUD_FILL_NODE,
        'CloudBurstLayer',
        mod.TERRITORY_CLOUD_DISSOLVE_NODE,
        'CloudPool',
    ]);
    assert.equal(view.layerNode?.parent.name, mod.TERRITORY_CLOUD_KEEP_OUT_NODE, '逐格云留在挡云遮罩里');
    assert.equal(view.shadowLayerNode?.parent, root, '影子层在静态根下（遮罩外）');
    assert.equal(view.fillLayerNode?.parent, root, '云块层在静态根下（遮罩外）');
    assert.equal(view.burstLayerNode?.getComponent(MaskStub), null, '炸开层不许挂 Mask');
    assert.ok(view.burstLayerNode!.getSiblingIndex() < view.dissolveLayerNode!.getSiblingIndex(),
        '炸开层必须排在消散层之前（环在云下面）');
    // 云洞层挂在页面根、排在 PlayerInfo 之后 ⇒ 压得住 UI。
    assert.equal(pocket.parent, mapLayer.parent!.parent);
    assert.ok(pocket.getSiblingIndex() > pocket.parent!.getChildByName('PlayerInfo')!.getSiblingIndex());
    // bind 幂等：同一根再绑一次不会多出节点。
    view.bind(root, pocket, itemPrefabStub);
    assert.equal(root.children.length, 6);
    assert.equal(mapLayer.children.length, 3);
});

test('bind 只取 prefab 引用，不改兄弟序（层序由 prefab 决定）', () => {
    const { root, view } = stage();
    const before = root.children.map((child: NodeStub) => child.name);
    view.bind(root, null, itemPrefabStub);
    const after = root.children.map((child: NodeStub) => child.name);
    assert.deepEqual(after, before);
});




test('遮罩组件：GRAPHICS_STENCIL + 反向，且模具填充色必须是全透明', () => {
    const { view } = stage();
    const mask = view.keepOutNode.getComponent(MaskStub) as MaskStub;
    assert.equal(mask.type, MaskStub.Type.GRAPHICS_STENCIL, '必须用图形模板，不是矩形');
    assert.equal(mask.inverted, true, '反向：画到哪，哪里就看不见云');
    assert.equal(mask.enabled, false, '还没有已解锁格 ⇒ 空模具先关掉');
    // 默认 fillColor 是不透明白：Mask 自己建的 Graphics 才会改成 alpha 0，
    // 我们先建了就必须自己写，否则 fill() 会画出一块实心白多边形。
    const graphics = view.keepOutNode.getComponent(GraphicsStub) as GraphicsStub;
    assert.equal(graphics.fillColor.a, 0, '模具填充必须全透明');
});

test('未解锁格盖云；已解锁格首帧不建云、不补播消散', () => {
    const { view } = stage();
    const list = cells(3);
    view.setKeepOutPoints(cloudGrid(list));
    // 首帧：格 1 已经是历史已解锁（进页面就是这样），不许把它当成"刚解锁"。
    view.sync(list, new Set([1]));
    assert.equal(view.cloudCount, 2, '格 0 / 2 该盖云');
    assert.equal(view.dissolvingCount, 0, '首帧不许播消散');

    // 🔴 2026-11-27（用户第 1、3 条）：实机上真正看得见的是**云块层**（未解锁区平铺 +
    //    边缘多几朵完整的云），逐格云降级成"解锁那一刻的消散替身"—— 一律收起。
    //    云块层不叠逐格云（否则同一处两张脸、还必然重叠成一片白）。
    assert.ok(view.fillCloudCount > 0, '未解锁区必须有云块盖着');
    assert.equal(view.fillShadowCount, view.fillCloudCount, '一朵白云一个影子');

    const layer = view.layerNode!;
    // P1-1：不再为每个未解锁格预建 `Cloud_N` / `CloudShadow_N`（整章最多 524 个常驻节点）。
    assert.equal(cloudNodes(layer).length, 0, 'CloudLayer 平时不预建逐格云');
    assert.equal(cloudNodes(view.dissolveLayerNode).length, 0, '消散层平时也没有演员');
    // 看得见的是云块层（item prefab 实例）：RAW 跟帧、trim 关掉、静止云体图。
    const fill = cloudNodes(view.fillLayerNode);
    assert.ok(fill.length > 0, '未解锁区必须有云块盖着');
    const sprite = fill[0].getComponent(SpriteStub) as SpriteStub;
    assert.equal(sprite.sizeMode, SpriteStub.SizeMode.RAW);
    assert.equal(sprite.trim, false);
    assert.equal(frameName(sprite), 'cloud_body_0', '云块也是静止云体图（`cloud_body_0`）');
    assert.equal(sprite.color.a, 255);
});

test('格子露出的那一帧：云体原地缩小变透明 + 从地块中心炸开一圈环 → 播完收掉', () => {
    const { view } = stage();
    view.sync(cells(3), new Set());
    assert.equal(view.cloudCount, 3);

    // 格 1 露出 ⇒ 进消散（这一帧云还在，不能立刻消失）。
    view.sync(cells(3), new Set([1]));
    assert.equal(view.dissolvingCount, 1);
    assert.equal(view.cloudCount, 2, '消散中的那朵不算待机');
    const node = findNode(view.dissolveLayerNode, 'Cloud_1');
    assert.ok(node, '消散中的云必须挪到 CloudDissolveLayer（留在遮罩层会被自己的挡云区擦掉）');
    assert.equal(node.active, true, '消散起手这一帧必须还看得见');
    const sprite = node.getComponent(SpriteStub) as SpriteStub;
    const baseY = gridLayout.HEX_GRID_CONTENT_LIFT + TERRITORY_CLOUD_ART_OFFSET_Y;
    const centerY = gridLayout.HEX_GRID_CONTENT_LIFT;
    // 云体：待机整朵图、1 倍、**原地不动**（裂壳 / 位移都交给环）。
    assert.equal(frameName(sprite), 'cloud_body_0', '云体全程用待机整朵图（不再自己换裂开帧）');
    assert.ok(Math.abs(node.scale.x - TERRITORY_CLOUD_SCALE) < 1e-9, '起手缩放 = 基础倍率');
    assert.equal(node.position.y, baseY, '云体不许位移（"炸开"的方向感交给环）');
    // 环：建在**炸开层**（不在消散层 —— 那张反向遮罩会把已解锁邻居挖掉），圆心钉在地块中心。
    const burstLayer = view.burstLayerNode!;
    const burst = findNode(burstLayer, 'CloudBurst_1');
    assert.ok(burst, '必须建出炸开环');
    assert.equal(burst.parent, burstLayer, '环要住在炸开层（不带遮罩）');
    const burstSprite = burst.getComponent(SpriteStub) as SpriteStub;
    assert.equal(frameName(burstSprite), 'cloud_dissolve_body_0', '环第一帧 = 裂出洞的环');
    const startBurstScale = TERRITORY_CLOUD_SCALE * TERRITORY_CLOUD_DISSOLVE_BURST_START;
    assert.ok(Math.abs(burst.scale.x - startBurstScale) < 1e-9,
        `环起手应是 ${startBurstScale}，实际 ${burst.scale.x}`);
    // 环心 = 地块中心：节点 y 要按当前倍率把画布重心（环在画布上半）压回来。
    assert.ok(Math.abs(burst.position.y
        - (centerY - TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y * startBurstScale)) < 1e-9,
        `环心必须钉在地块中心（y=${burst.position.y}，期望 ${centerY - TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y * startBurstScale}）`);
    const shadowNode = findNode(view.dissolveLayerNode!.getChildByName('CloudShadow'), 'CloudShadow_1');
    assert.ok(shadowNode, '消散中的影子要跟着挪进消散分组');

    // 同一帧里两件事同时发生：云体开始缩 + 变透明，环开始向外扩。
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS * 0.28);
    assert.equal(frameName(sprite), 'cloud_body_0', '云体不换帧');
    assert.ok(node.scale.x < TERRITORY_CLOUD_SCALE, `云体要缩小，实际 ${node.scale.x}`);
    assert.ok(node.scale.x > TERRITORY_CLOUD_DISSOLVE_BODY_SCALE, '还没缩到底');
    assert.ok(sprite.color.a < 255 && sprite.color.a > 0, `云体要变透明，实际 a=${sprite.color.a}`);
    assert.ok(burst.scale.x > startBurstScale, `环要在扩，实际 ${burst.scale.x}`);
    assert.ok(burstSprite.color.a > 200, '这一刻环还该是实的（云还在缩）');
    assert.ok(shadowNode!.scale.x < node.scale.x, '影子要收得比云体更小');
    assert.equal(shadowNode!.getComponent(SpriteStub)!.spriteFrame?.name, 'cloud_shadow_0',
        '云自己的影子也不换帧（换帧的是环）');

    // 后半段：环换成碎屑、更大更淡；云体几乎看不见了。
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS * 0.52);
    assert.equal(view.dissolvingCount, 1);
    assert.equal(frameName(burstSprite), 'cloud_dissolve_body_1', '后半段环换碎屑帧');
    assert.ok(burstSprite.color.a < 255 && burstSprite.color.a > 0, `环在淡，a=${burstSprite.color.a}`);
    assert.ok(burst.scale.x > TERRITORY_CLOUD_DISSOLVE_BURST_END * 0.85,
        `环应该扩到接近收尾倍率，实际 ${burst.scale.x}`);
    assert.ok(sprite.color.a < 40, `云体该几乎看不见了，a=${sprite.color.a}`);

    // 到点：环归还池、云体演员收起（下次解锁直接复用，不再要求复位到原格）。
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS * 0.3);
    assert.equal(view.dissolvingCount, 0);
    assert.equal(node.active, false);
    assert.equal(sprite.color.a, 255);
    assert.ok(Math.abs(node.scale.x - TERRITORY_CLOUD_SCALE) < 1e-9,
        '回池前必须把倍率复位，下次取出不会带着上一朵的缩放');
    assert.equal(findNode(burstLayer, 'CloudBurst_1'), null,
        '炸开环必须归还池（不再现建现毁，也不留在炸开层）');
    assert.ok(Math.abs(shadowNode!.scale.x - TERRITORY_CLOUD_SCALE) < 1e-9, '影子同样复位');

    // 之后再 sync 也不会把它重新拉起来（它已经露出来了）。
    view.sync(cells(3), new Set([1]));
    assert.equal(node.active, false);
    assert.equal(view.dissolvingCount, 0);
});


test('迟到的首份快照直接收起旧地块的云，已在消散的云继续播放', () => {
    const { view } = stage();
    const content = cells(4);
    view.sync(content, new Set());
    view.sync(content, new Set([0]));
    view.sync(content, new Set([0, 1]), [], undefined, true);
    assert.equal(view.dissolvingCount, 1);
    // P1-1：消散中的那朵是**消散层的演员**（不是 CloudLayer 里的常驻节点）。
    assert.ok(findNode(view.dissolveLayerNode, 'Cloud_0'), '格 0 的演员要在消散层');
    assert.equal(findNode(view.dissolveLayerNode, 'Cloud_1'), null, '迟到的首份快照不许给格 1 补播消散');
    assert.equal(cloudNodes(view.layerNode).length, 0, 'CloudLayer 不许再预建逐格云');
    view.sync(content, new Set([0, 1, 2]));
    assert.equal(view.dissolvingCount, 2);
});

test('回退：那一格又变回未解锁 ⇒ 取消消散、演员回池、云块层重新盖住', () => {
    const { view } = stage();
    const list = cells(3);
    view.setKeepOutPoints(cloudGrid(list));
    view.sync(list, new Set());
    view.sync(list, new Set([1]));
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS * 0.8);
    assert.equal(view.dissolvingCount, 1);
    assert.ok(findNode(view.dissolveLayerNode, 'Cloud_1'), '消散中的演员在消散层');

    // 服务端快照改口径 / 撤销解锁：这一格又盖回云。
    view.sync(list, new Set());
    assert.equal(view.cloudCount, 3);
    assert.equal(view.dissolvingCount, 0, '回退必须取消消散');
    assert.equal(findNode(view.dissolveLayerNode, 'Cloud_1'), null, '取消后演员必须离开消散层（回池）');
    assert.ok(view.fillCloudCount > 0, '云块层继续盖着未解锁区');
    // 回退不带动画：云块层立刻恢复全不透明。
    assert.equal(view.fillOpacityValue, 1);
});

test('挡云区：已解锁集合变了才重画；没有已解锁格时遮罩关闭', () => {
    const { view } = stage();
    const mask = view.keepOutNode.getComponent(MaskStub) as MaskStub;
    const graphics = view.keepOutNode.getComponent(GraphicsStub) as GraphicsStub;

    view.sync(cells(3), new Set());
    assert.equal(mask.enabled, false, '全未解锁 ⇒ 挡云区是空的');
    const clears = graphics.clearCalls;

    view.sync(cells(3), new Set([0]));
    assert.equal(mask.enabled, true);
    assert.equal(graphics.polygonCount, 1, '一格 = 一个闭合六边形');
    assert.equal(graphics.vertexCount, 6, '一个格面外扩六边形 = 6 个顶点');
    // 同一集合再 sync 一次 ⇒ 不许重画（站点每秒刷新，重画几百个多边形会掉帧）。
    const fills = graphics.fillCalls;
    view.sync(cells(3), new Set([0]));
    assert.equal(graphics.clearCalls, clears + 1, '集合没变就不该再 clear');
    assert.equal(graphics.fillCalls, fills, '集合没变就不该再 fill');

    // 再解锁一格 ⇒ 两个格子的并集在**一次** fill 里画完（相邻格不留缝）。
    view.sync(cells(3), new Set([0, 1]));
    assert.equal(graphics.polygonCount, 2);
    assert.equal(graphics.vertexCount, 12);
    assert.equal(graphics.fillCalls, fills + 1, '一次 fill 合成并集');
});

test('换章 / 无帧：复位清空，一张帧都没取到时不建任何云节点（降级不报错）', () => {
    const { view } = stage();
    view.sync(cells(4), new Set());
    assert.equal(view.cloudCount, 4);

    view.reset();
    assert.equal(view.cloudCount, 0);
    assert.equal(cloudNodes(view.layerNode).length, 0, 'reset 必须销毁云节点（换章后 cellId 变了含义）');
    assert.equal(cloudNodes(view.dissolveLayerNode).length, 0, '消散层的残留也要清掉');
    assert.equal(view.shadowGroupNode!.children.length, 0, '影子也要清掉（留着就是一圈灰斑）');

    // 帧全空（美术没导入 / 目录读失败）⇒ 整条表现静默关闭。
    view.setFrames({ body: [], shadow: [], dissolveBody: [], dissolveShadow: [] });
    view.sync(cells(4), new Set());
    assert.equal(view.cloudCount, 0);
    assert.equal(cloudNodes(view.layerNode).length, 0);
    // 而且 step 不能抛（每帧都在跑）。
    view.step(0.016);
});

// ============================================================
// 四版：影子在所有云体之下 / 云洞不裁剪 / 铺满层
// ============================================================

test('视图：影子统一住进「影子层」（= 画在所有云体之下，跨层也不许漏）', () => {
    const { view } = stage();
    const shadowLayer = view.shadowLayerNode!;
    // 🔴 2026-10-26：判据从"层里第 0 个孩子"升级成"住在独立的影子层里"——
    //    老口径只管层内顺序，`CloudLayer` 的影子照样会画到 `CloudFillLayer` 的云体上（灰云带）。
    // 🔴 2026-11-27 第四轮：影子层自己也得搬出挡云遮罩（影子压到已解锁地块上不许被擦）。
    assert.ok(shadowLayer, '影子层必须由 prefab 提供');
    assert.equal(shadowLayer.parent, view.fillLayerNode!.parent, '影子层与遮罩同父（静态根），不在遮罩里');
    assert.ok(shadowLayer.getSiblingIndex() < view.keepOutNode!.getSiblingIndex(),
        '影子层要排在遮罩（逐格云）之前 ⇒ 影子恒在云体之下');
    // P0-2：云块的影子在 `CloudFillShadow` 分组，逐格云那一组（`CloudLayerShadow`）现在是空的。
    const group = shadowLayer.getChildByName('CloudFillShadow')!;
    assert.ok(group, '云块影子分组必须存在');
    assert.ok(view.fillLayerNode!.getSiblingIndex() > shadowLayer.getSiblingIndex(),
        '所有云体层都排在影子层之后');

    view.sync(cells(3), new Set([1]));
    const bodies = cloudNodes(view.fillLayerNode);
    assert.ok(bodies.length > 0, '未解锁区必须有云块');
    assert.equal(group.children.length, bodies.length, '一朵白云一个影子');
    for (let index = 0; index < bodies.length; index += 1) {
        const node = bodies[index];
        const shadow = group.children[index];
        // 两张图同画布 200×240、同锚点 ⇒ 体 / 影共用同一个坐标与缩放（这是"不歪"的唯一保证）。
        assert.deepEqual(shadow.position, node.position, '影子必须与云体同坐标');
        assert.equal(shadow.scale.x, node.scale.x);
        const sprite = shadow.getComponent(SpriteStub) as SpriteStub;
        assert.ok(frameName(sprite).startsWith('cloud_shadow_'), '影子那一层只能画影子图，不能画云体图');
        assert.equal(sprite.color.a, 255);
    }
});

test('视图：消散层自带"排除自己"的挡云遮罩（自己那格留白、邻居照旧 15px）', () => {
    const { view } = stage();
    const layer = view.dissolveLayerNode!;
    const mask = layer.getComponent(MaskStub) as MaskStub;
    const graphics = layer.getComponent(GraphicsStub) as GraphicsStub;

    view.sync(cells(3), new Set());
    assert.equal(mask.enabled, false, '没有正在消散的云就别开遮罩');
    assert.equal(mask.inverted, true, '反向擦除（画到哪、哪里就不显示）');

    // 格 0/1 解锁并散完 ⇒ 它们变成"已解锁但不散"，格 2 随后解锁才开始散。
    view.sync(cells(3), new Set([0, 1]));
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS);
    assert.equal(view.dissolvingCount, 0);
    const fills = graphics.fillCalls;
    view.sync(cells(3), new Set([0, 1, 2]));
    assert.equal(view.dissolvingCount, 1);

    assert.equal(mask.enabled, true);
    assert.equal(graphics.polygonCount, 2, '只画已解锁且**不在消散**的 0 / 1 —— 正在散的 2 要留白');
    assert.equal(graphics.fillCalls, fills + 1, '一次 fill 合成并集');
    assert.equal(graphics.fillColor.a, 0, '模具填充必须全透明');
    // 影子和云体一起挪进消散层，且影子仍在解散分组的第 0 位（= 在云体之下）。
    const dissolveShadow = findNode(layer.getChildByName('CloudShadow'), 'CloudShadow_2');
    assert.ok(dissolveShadow, '消散中的影子要跟着挪');
    assert.equal(findNode(layer, 'Cloud_2')!.getSiblingIndex() > dissolveShadow!.getSiblingIndex(), true);

    // 散完 ⇒ 遮罩关掉。
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS);
    assert.equal(mask.enabled, false);
});

test('视图：云洞层挂在页面根、压在 UI 之上，且**不裁剪**（没有遮罩）', () => {
    const { view, page, playerInfo } = stageWithPage();
    const pocket = view.pocketLayerNode!;
    assert.ok(pocket, '有页面根就该建云洞层');
    assert.equal(pocket.parent, page, '云洞层必须挂在页面根（不是地图层）');
    assert.equal(pocket.getSiblingIndex() > playerInfo.getSiblingIndex(), true, '必须排在顶部 UI 之后才压得住');
    // 四版口径：云洞不裁剪 —— 原来那块"洞外扩 15px"的正像遮罩会把云裁成白色六边形。
    assert.equal(pocket.getComponent(MaskStub), null, '云洞层不许挂遮罩（用户：云洞部分的不裁剪）');
    assert.equal(pocket.getComponent(GraphicsStub), null, '遮罩模具也不该留');
    // 不注册触摸监听、不挂拦截组件 ⇒ 不影响点击（属性里也没有 `BlockInputEvents`）。
    assert.ok(!('on' in pocket), '云洞层不许挂事件监听');
    // 影子分组仍然是第 0 个孩子。
    const shadow = pocket.getChildByName(viewModule().TERRITORY_CLOUD_SHADOW_NODE);
    assert.ok(shadow, '云洞层要有影子分组');
    assert.equal(shadow!.getSiblingIndex(), 0, '影子同样在云体之下');
});

test('视图：云洞每格**只放一朵**、缩到 POCKET_SCALE，且跟着地图的世界变换走', () => {
    const { view, mapLayer } = stageWithPage();
    const rows = 5;
    const columns = 5;
    view.setFillArea(900, 1200, rows, columns);
    // `cells` 是**全部**布局格（`syncClouds` 就是这么传的）；`revealed` 才是"露出哪些"。
    const list = Array.from({ length: rows * columns }, (_, cellId) => {
        const point = gridLayout.hexGridViewPoint(Math.floor(cellId / columns), cellId % columns, rows, columns);
        return { cellId, x: point.x, y: point.y };
    });
    const revealed = list.map((cell) => cell.cellId).filter((cellId) => cellId !== 12);
    view.sync(list, new Set(revealed), [12]);

    assert.equal(view.pocketCount, 1, '12 号格被包围 ⇒ 应当认成一个洞');
    const pocket = view.pocketLayerNode!;
    // 四版口径：不再"洞格 + 六邻"铺 7 朵，而是**一洞一格一朵**（少放几朵）。
    const clouds = cloudNodes(pocket);
    assert.equal(clouds.length, 1, `一个洞格只该放一朵云，实际 ${clouds.length}`);
    const node = clouds[0];
    const point = gridLayout.hexGridViewPoint(Math.floor(12 / columns), 12 % columns, rows, columns);
    assert.equal(node.position.x, point.x);
    // 云洞的 y 偏移必须**按它自己的倍率**算（写死 1.0 倍的值会让缩小后的云整体往下漂）。
    const scale = TERRITORY_CLOUD_SCALE * cloud.TERRITORY_CLOUD_POCKET_SCALE;
    assert.equal(
        node.position.y,
        point.y + gridLayout.HEX_GRID_CONTENT_LIFT + territoryCloudArtOffsetY(scale),
    );
    assert.ok(Math.abs(node.scale.x - scale) < 1e-9, `云洞云应缩到 ${scale}，实际 ${node.scale.x}`);
    assert.equal(frameName(node.getComponent(SpriteStub) as SpriteStub), 'cloud_body_0',
        '云洞里的云也必须是静止云体图（不轮播）');
    const pocketShadow = findNode(pocket.getChildByName('CloudShadow'), 'CloudPocketShadow_12');
    assert.ok(pocketShadow, '云洞云同样要有影子');
    assert.deepEqual(pocketShadow!.position, node.position, '影子与云体同坐标（两张同画布图贴同一处）');

    // P1-1：正常云层不再为洞格预建常驻节点（解锁时由池里取演员播消散）。
    assert.equal(findNode(view.layerNode, 'Cloud_12'), null, '洞格不再预建常驻云');

    // 每帧对齐 MapLayer 的世界变换：地图滑动 / 推镜时云洞得跟着走。
    // 🔴 还要**加上内容层偏移** —— 那是 `applyContentShift` 写在 `MapLayer` 的**孩子**上的，
    //    `MapLayer.worldPosition` 里没有它；少了这一项，云洞整层就差一整截。
    // 🔴 2026-10-28：这一截**必须由地图视图注入**，不能现算缺省值。
    //    自 2026-10-27 起两份留白都是页面按「视口高 + HUD 底边」反算的运行时值；
    //    顶部留白一加上，真实偏移就变成**负数**，而缺省值（300 / 0）恒为 +150 ——
    //    两者相差 200 多像素，实机表现就是云洞的云整排漂到上面那几排已解锁地块上。
    const injected = -73;
    assert.notEqual(injected, layout.territoryMapContentShiftY(),
        '注入值必须和缺省值不同，否则下面这条断言测不出「没注入」');
    view.setContentShiftY(injected);
    mapLayer.setWorldPosition({ x: -120, y: 340, z: 0 });
    mapLayer.setWorldScale({ x: 1.35, y: 1.35, z: 1 });
    view.step(1 / 60);
    assert.deepEqual(pocket.worldPosition, { x: -120, y: 340 + injected * 1.35, z: 0 },
        '云洞层的世界坐标 = MapLayer 的世界坐标 + **注入的**内容层偏移（按世界缩放换算）');
    assert.deepEqual(pocket.worldScale, { x: 1.35, y: 1.35, z: 1 });

    // 洞补上（那一格解锁了）⇒ 云洞清空，那朵云**原地转成消散**（不是瞬间消失）。
    // 🔴 2026-10-26 六版：老口径是 rebuildPocket 把云连节点一起销毁、同时正常层那朵以 1.0 倍点亮
    //    ⇒ 实机看到"一朵小云凭空没 + 一朵大云凭空来"。现在消散由云洞那朵自己播（倍率仍是 0.6）。
    view.sync(list, new Set(list.map((cell) => cell.cellId)), []);
    assert.equal(view.pocketCount, 0);
    assert.equal(cloudNodes(pocket).length, 0, '没有洞就不该在云洞层留着云');
    assert.equal(findNode(pocket.getChildByName('CloudShadow'), 'CloudPocketShadow_12'), null);
    assert.equal(view.dissolvingCount, 1, '洞格解锁也必须播一段消散');
    const escapee = findNode(view.dissolveLayerNode, 'Cloud_12');
    assert.ok(escapee, '洞格解锁时从池里取演员，在消散层原地散');
    assert.ok(Math.abs(escapee!.scale.x - scale) < 1e-9,
        `消散起手仍是云洞那档倍率（${scale}），不许"啪"地变成 1.0 倍，实际 ${escapee!.scale.x}`);
    assert.equal(frameName(escapee!.getComponent(SpriteStub) as SpriteStub), 'cloud_body_0',
        '起手是整朵云（先炸一下再裂）');

    // 散完 ⇒ 演员归还池；云洞层由 `syncPocket` 重建（这里洞已补上，所以是空的）。
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS);
    assert.equal(view.dissolvingCount, 0);
    assert.equal(findNode(view.dissolveLayerNode, 'Cloud_12'), null,
        '消散演员散完必须离开消散层（归还池）');
});

test('视图：云块层**不在**挡云遮罩里（不切割）+ 影子仍在影子层里，全解锁后整层关闭', () => {
    const { view } = stage();
    const mod = viewModule();
    const keepOut = view.keepOutNode!;

    // 🔴 2026-11-27 第三轮（用户第 1 条）：「允许云块有轻微的遮挡，不用再做切割」。
    //    挂在反向遮罩下的云会被"已解锁格 + 15px"擦出一口直边缺口（截图两个红圈），
    //    所以云块层必须搬到遮罩**外面**；挡云遮罩只剩逐格云（即消散替身）在吃。
    assert.equal(keepOut.getChildByName(mod.TERRITORY_CLOUD_FILL_NODE), null,
        '云块层不许再挂进 CloudKeepOut（会被裁形）');
    const fill = view.fillLayerNode;
    assert.ok(fill, '云块层必须建出来');
    assert.equal(fill!.parent, keepOut.parent, '云块层与遮罩同父（地图层）');

    // 跨层顺序：**影子层是独立一层、排在遮罩之前**，云体层（含搬出去的云块层）都排在它之后。
    // 用户 2026-11-27 第 4 条「UI -- 所有白云 -- 所有影子 -- 地块」要的正是这个顺序：
    // 影子在最底、所有白云在它之上、UI（价格 / 编号 / 锁标 / 飘字）再往上。
    // 第四轮再补一条：影子和白云都**不在**遮罩里（压到已解锁地块上不许被擦）。
    const order = keepOut.children.map((child: NodeStub) => child.name);
    assert.deepEqual(order, [mod.TERRITORY_CLOUD_LAYER_NODE],
        `遮罩下只剩「逐格云体」（影子层已搬出去），实际 ${order.join('/')}`);
    assert.notEqual(view.shadowLayerNode!.parent, keepOut, '影子层不许再挂在反向遮罩下');
    assert.ok(view.shadowLayerNode, '影子层必须建出来');
    // 两层影子都住在影子层里（各自可清空，互不干扰）。
    const shadowLayer = view.shadowLayerNode!;
    assert.equal(view.shadowGroupNode!.parent, shadowLayer, '逐格云的影子要住在影子层里');
    assert.equal(view.fillShadowGroupNode!.parent, shadowLayer, '云块层的影子也要住进影子层');
    assert.notEqual(view.shadowGroupNode, view.fillShadowGroupNode, '两个影子子分组必须分开');

    const list = Array.from({ length: 20 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    const all = new Set(list.map((cell) => cell.cellId));
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    // 一格都没解锁 ⇒ 整片未解锁地块上方都要有云块（含贴着地块的那圈装饰云）。
    view.sync(list, new Set());
    assert.ok(view.fillCloudCount > 0, '未解锁地块上方必须有云块');
    assert.equal(view.fillShadowCount, view.fillCloudCount, '每朵云块一个影子（缺了说明美术没给 shadow 图）');
    // 同尺寸再调一次不重建（`renderMap` 每秒都在调）。
    const count = view.fillCloudCount;
    view.setFillArea(900, 1200, 4, 5);
    assert.equal(view.fillCloudCount, count);
    const shadow = view.fillShadowGroupNode;
    assert.equal(shadow!.children.length, view.fillShadowCount, '影子都挂在影子层的云块子分组里');

    // 还差一格没解锁 ⇒ 云块层继续展示。
    const partial = new Set(all);
    partial.delete(list[list.length - 1].cellId);
    view.sync(list, partial);
    assert.equal(view.fillVisible, true, '没全解锁就得留着那片雾');
    // 全解锁 ⇒ 走一条 0.5s 淡出，淡完才整层关掉（连影子一起），否则地图边缘还挂着一圈灰。
    view.sync(list, all);
    assert.equal(view.fillVisible, true, '刚起跑那一帧还在（正在淡，不是"啪"一下没）');
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false, '淡完之后云块层必须关掉');
    assert.equal(shadow!.active, false, '影子分组要跟着一起关');
});

/**
 * 🔴 2026-10-27 用户：「该账号 chapter_01 的地块全部解锁后，云团没有消失」。
 *
 * 根因不是没关，而是**关不掉**：老判据是 `revealed.size >= rows × columns`，
 * 可 `revealed`（`territoryRevealedCells`）只可能包含**有内容的格** + 已占领格 ——
 * 20×20 的章节图里 117~262 格配了内容、剩下 138~283 格什么都没有，
 * 那些格永远不会出现在 `revealed` 里 ⇒ 400 这个分母**一辈子达不到**。
 *
 * 下面两条用「400 格 / 262 个内容格」复现真实配比。
 * ⚠️ 2026-11-27 第三轮起空格本来就不该有云（用户第 2 条），所以这里不再靠"空格上还有云"
 *    来佐证 —— 直接钉**判据本身**（`dismissing` 起没起）。
 */
test('🔴 全解锁判据按「有内容的格」算，不是 rows × columns（否则云团永远不消失）', () => {
    const { view } = stage();
    const rows = 20;
    const columns = 20;
    const point = (cellId: number) => ({
        cellId,
        x: (cellId % columns) * 92.25,
        y: Math.floor(cellId / columns) * 90,
    });
    // 真实配比：chapter_01 = 152 站点 + 109 随机候选 + 起始格 = 262 格有内容。
    const content = Array.from({ length: 262 }, (_, cellId) => point(cellId));
    view.setFillArea(1800, 1800, rows, columns);
    // 差一格：有内容但没露出来 ⇒ 不许开场。
    const almost = new Set(content.map((cell) => cell.cellId));
    almost.delete(content[content.length - 1].cellId);
    view.sync(content, almost);
    assert.ok(almost.size < rows * columns, '前提：真实配比凑不满 400');
    assert.equal(view.dismissing, false, '还差一格没露 ⇒ 不许起散场');
    assert.ok(view.fillCloudCount > 0, '那一格头上还得盖着云');

    // 全露 ⇒ 必须散（分母按"有内容的格"，不是 400）。
    const all = new Set(content.map((cell) => cell.cellId));
    view.sync(content, all);
    assert.equal(view.dismissing, true,
        '有内容的格全露出来了 ⇒ 必须起散场（拿 rows×columns 当分母就永远等不到）');
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false, '淡完必须收掉');
});

test('真·没解锁完时铺满层不许提前关（差一格也不关）', () => {
    const { view } = stage();
    const rows = 20;
    const columns = 20;
    const point = (cellId: number) => ({
        cellId,
        x: (cellId % columns) * 92.25,
        y: Math.floor(cellId / columns) * 90,
    });
    const content = Array.from({ length: 262 }, (_, cellId) => point(cellId));
    view.setKeepOutPoints(cloudGrid(content));
    view.setFillArea(1800, 1800, rows, columns);
    const revealed = new Set(content.map((cell) => cell.cellId));
    // 少露最后一格 ⇒ 还有东西没探索，云得留着。
    revealed.delete(content[content.length - 1].cellId);
    view.sync(content, revealed);
    assert.equal(view.fillVisible, true, '还差一格没露出来，云块层必须还在');
});

/**
 * 一格内容都没有的退化图（布局还没就绪 / 空章）：
 * 云块一朵都铺不出来 —— 但**不许**把它当成"全图打通"而提前起散场。
 */
test('一格内容都没有的退化图：不铺云，也不许误判成"已打通"去起散场', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    view.sync([], new Set([0, 1, 2]));
    assert.equal(view.fillCloudCount, 0, '没有格心 ⇒ 一朵云都铺不出来（不报错，也不造孤儿节点）');
    assert.equal(view.fillVisible, false, '没有节点就不许读成"在展示"（否则是一层"开着但空着"的雾）');
    assert.equal(view.dismissing, false, '🔴 空图 ≠ 全图打通：不许起"雾散"演出');
    assert.equal(view.dollyActive, false, '镜头也不许动');
});

// ============================================================
// 铺满层的淡出时间轴（2026-10-27 用户：「给铺满层挂 UIOpacity 走一条淡出时间轴」）
// ============================================================

test('铺满层退场曲线：起手全不透明 → 单调变透 → 到点全透（纯函数、脏参数不产 NaN）', () => {
    assert.equal(territoryCloudFillOpacity(0), 1, '起手必须全不透明');
    assert.equal(territoryCloudFillOpacity(-1), 1, '负数（还没起跑）按全不透明');
    assert.equal(territoryCloudFillOpacity(Number.NaN), 1, 'NaN 按全不透明，不许产出 NaN');
    assert.equal(territoryCloudFillOpacity(TERRITORY_CLOUD_FILL_FADE_SECONDS), 0, '到点必须全透');
    assert.equal(territoryCloudFillOpacity(TERRITORY_CLOUD_FILL_FADE_SECONDS * 10), 0, '超时也是全透');
    let previous = 1;
    for (let step = 1; step < 20; step += 1) {
        const value = territoryCloudFillOpacity((TERRITORY_CLOUD_FILL_FADE_SECONDS * step) / 20);
        assert.ok(Number.isFinite(value), '退场曲线不许产出 NaN');
        assert.ok(value < previous, `第 ${step} 步必须比上一步更透（${value} >= ${previous}）`);
        assert.ok(value > 0, `第 ${step} 步还没到点，不该已经全透`);
        previous = value;
    }
    // 快起慢收：前半段掉的比后半段多（与消散同一条缓动，读起来才像"雾一下就散了"）。
    const half = territoryCloudFillOpacity(TERRITORY_CLOUD_FILL_FADE_SECONDS / 2);
    assert.ok(1 - half > half, `半程应该已经掉了大半（剩 ${half}）`);
    // 刻意与最后一朵云的消散同长 ⇒ 边界那圈雾与那朵云一起散尽。
    assert.equal(TERRITORY_CLOUD_FILL_FADE_SECONDS, TERRITORY_CLOUD_DISSOLVE_SECONDS,
        '铺满层退场时长必须与消散同长（比消散长会"云散完了还挂着一层灰"）');
});

test('雾散扩散波：波次 = 到最近地块的距离归一化（脏参数当"贴着地块"）', () => {
    assert.equal(territoryCloudFillWaveOrder(0, 100), 0, '贴着地块 = 波次 0');
    assert.equal(territoryCloudFillWaveOrder(100, 100), 1, '最远 = 1');
    assert.equal(territoryCloudFillWaveOrder(50, 100), 0.5, '线性归一化');
    assert.equal(territoryCloudFillWaveOrder(200, 100), 1, '越界夹到 1');
    // 脏距离一律当"贴着地块"：宁可早散一点，也不要 NaN 让某朵雾永远停在半透明上。
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -5]) {
        assert.equal(territoryCloudFillWaveOrder(bad, 100), 0, `distance=${bad} 应退回 0`);
    }
    // 分母非法 ⇒ 不归一化（否则 = 除 0 / NaN）。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(territoryCloudFillWaveOrder(50, bad), 0, `maxDistance=${bad} 不许当分母`);
    }
});

test('雾散扩散波：近端先起、还更快；远端后起、更慢，但都收在整条时长以内', () => {
    const total = TERRITORY_CLOUD_DOLLY_FADE_SECONDS;
    const near = territoryCloudFillWaveWindow(0, total);
    const far = territoryCloudFillWaveWindow(1, total);
    assert.equal(near.delay, 0, '贴着地块的那朵立刻起淡');
    assert.ok(far.delay > 0, '最远那朵要等一会儿才轮到它');
    assert.ok(far.duration > near.duration, '远的淡得慢（窗口更长）');
    // 🔴 远端刚好在整条时长收尾 —— 收工那一帧才 `active = false`，只要有一朵没淡完，
    //    它就会跟着节点一起"啪"掉。
    assert.ok(Math.abs(far.delay + far.duration - total) < 1e-9, `远端应收到 ${total}`);
    assert.ok(near.delay + near.duration < total, '近端更早就淡完了（这才是"先后"）');
    // 两个手感参数的方向：推迟必须小于近端缩短，否则窗长随距离**变短**、远的反而更快。
    assert.ok(TERRITORY_CLOUD_FILL_WAVE_SPREAD > 0 && TERRITORY_CLOUD_FILL_WAVE_SPREAD < 1,
        '近端缩短必须是 (0,1)');
    assert.ok(TERRITORY_CLOUD_FILL_WAVE_STAGGER > 0 && TERRITORY_CLOUD_FILL_WAVE_STAGGER < 1,
        '远端推迟必须是 (0,1)');
    assert.ok(TERRITORY_CLOUD_FILL_WAVE_STAGGER < TERRITORY_CLOUD_FILL_WAVE_SPREAD,
        '推迟 >= 近端缩短 ⇒ 远的比近的淡得更快，方向就反了');
    // 单调：（起淡越来越晚、窗长越来越长、右端不越界）。
    let previousDelay = -1;
    let previousDuration = -1;
    for (let index = 0; index <= 10; index += 1) {
        const window = territoryCloudFillWaveWindow(index / 10, total);
        assert.ok(window.delay >= previousDelay, `第 ${index} 步起淡不该提前`);
        assert.ok(window.duration >= previousDuration, `第 ${index} 步窗长不该变短`);
        assert.ok(window.delay + window.duration <= total + 1e-9,
            `第 ${index} 步右端超出整条时长（${window.delay + window.duration} > ${total}）`);
        assert.ok(window.duration > 0, `第 ${index} 步窗长必须为正`);
        previousDelay = window.delay;
        previousDuration = window.duration;
    }
    // 脏总时长 ⇒ 退化成一帧淡完，绝不产出 NaN。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const window = territoryCloudFillWaveWindow(0.5, bad);
        assert.ok(Number.isFinite(window.delay) && Number.isFinite(window.duration),
            `totalSeconds=${bad} 不许产出 NaN`);
        assert.equal(window.delay, 0, '没有时长就谈不上推迟');
    }
});

test('雾散扩散波：同一时刻**近的比远的更透**，整条走完一律为 0', () => {
    const total = TERRITORY_CLOUD_DOLLY_FADE_SECONDS;
    assert.equal(territoryCloudFillWaveOpacity(-1, 0, total), 1, '还没起跑必须全不透明');
    assert.equal(territoryCloudFillWaveOpacity(Number.NaN, 1, total), 1, '脏秒数不许产出 NaN');
    const quarter = total / 4;
    const near = territoryCloudFillWaveOpacity(quarter, 0, total);
    const middle = territoryCloudFillWaveOpacity(quarter, 0.5, total);
    const far = territoryCloudFillWaveOpacity(quarter, 1, total);
    assert.ok(near < middle && middle < far,
        `近→远必须越来越不透明（近 ${near} / 中 ${middle} / 远 ${far}）`);
    assert.equal(far, 1, '最远那朵这一刻还没起淡 ⇒ 仍是全不透明（这就是"扩散"边界外的雾）');
    // 整条走完：每一朵都是 0（收工那一帧才 `active = false`，不许留半透明残影）。
    for (const order of [0, 0.3, 0.7, 1]) {
        assert.equal(territoryCloudFillWaveOpacity(total, order, total), 0, `order=${order} 到点必须全透`);
        assert.equal(territoryCloudFillWaveOpacity(total * 3, order, total), 0, `order=${order} 超时也是全透`);
    }
});

test('视图：全解锁后云块层淡出 0.5s 再收，不透明度与 active 都在时间轴上', () => {
    const { view } = stage();
    const mod = viewModule();
    const list = Array.from({ length: 20 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    const all = new Set(list.map((cell) => cell.cellId));
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    const fill = view.fillLayerNode!;
    const shadow = view.fillShadowGroupNode!;
    /** 云块层所有云体的 alpha（0~255）。 */
    const alphas = (): number[] => cloudNodes(fill)
        .map((node) => (node.getComponent(SpriteStub) as SpriteStub).color.a);

    // 没起跑之前：不透明度是默认的 255，而且**不许挂 UIOpacity**（逐朵写 `Sprite.color.a`，
    // 几百个组件会让节点退出静态合批）。
    view.sync(list, new Set());
    assert.equal(fill.getComponent(UIOpacityStub), null, '云块层不许再用 UIOpacity（逐朵走 color.a）');
    assert.ok(alphas().length > 0, '前提：未解锁区铺出了云块');
    assert.ok(alphas().every((alpha) => alpha === 255), '没淡过时全是默认全不透明');

    // ① 起跑那一帧：还在画、而且还是全不透明。
    //    🔴 这一帧新铺法已经是 0 朵（全解锁了），必须先**冻结**旧铺法再淡 —— 否则雾「啪」地全没。
    view.sync(list, all);
    assert.equal(view.fillVisible, true, '刚起跑还在画（正在淡）');
    assert.equal(view.fillOpacityValue, 1, '起手是全不透明');
    assert.equal(view.fillCloudCount, alphas().length, '冻结的是"上一帧那批云"，不是空数组');

    // ② 中途：**逐朵**各自变透（不是整层一个 alpha），云体与影子同一个读数。
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS / 2);
    const mid = alphas();
    assert.ok(mid.every((alpha) => alpha >= 0 && alpha < 255), `中途该是半透明，实际 ${mid.slice(0, 6)}`);
    assert.ok(new Set(mid).size > 1, '🔴 逐朵错峰：中途不该是"整层一个 alpha"');
    const shadowAlphas = shadow.children.map((node) => (node.getComponent(SpriteStub) as SpriteStub).color.a);
    assert.deepEqual(shadowAlphas, mid, '影子与云体必须同步淡（只淡云体会浮一层灰）');

    // ③ 淡完：整层收掉（active=false），不透明度归 0。
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false, '淡完必须收掉');
    assert.equal(shadow.active, false, '影子分组跟着一起收');
    assert.ok(alphas().every((alpha) => alpha === 0), '收掉时每一朵都必须归 0');
    // ④ 收掉之后再 sync 不许又亮起来（renderMap 会反复调）。
    view.sync(list, all);
    assert.equal(view.fillVisible, false, '已经收工了就不许再亮');
});

test('视图：云块层**逐朵**错峰 —— 靠近地块的先散、边缘那圈最后才散（扩散感）', () => {
    const { view } = stage();
    const mod = viewModule();
    // 地块只占左边一小块 ⇒ 云块里"近"和"远"差得很明显。
    const list: { cellId: number; x: number; y: number }[] = [];
    for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 3; col += 1) {
            list.push({ cellId: row * 3 + col, x: -600 + col * 180, y: -100 + row * 120 });
        }
    }
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    // 先让云块铺出来，再一次性全解锁 ⇒ 这一帧会冻结旧铺法去淡。
    view.sync(list, new Set([0]));
    view.sync(list, new Set(list.map((cell) => cell.cellId)));
    const fill = view.fillLayerNode!;
    const nodes = cloudNodes(fill);
    // 云块不再按格距密铺（200×120 一朵，间隙 0~3px）⇒ 数量天然比"一格一朵"少，
    // 这里只要求"有多朵且远近摊得开"，够读出扩散感即可。
    assert.ok(nodes.length >= 4, `前提：云块层要铺出足够多的雾（实际 ${nodes.length}）`);
    assert.equal(view.fillWaveCount, nodes.length, '每一朵都要编出波次（否则退回整层一条曲线）');

    const distance = (node: NodeStub): number => Math.min(
        ...list.map((cell) => Math.hypot(node.position.x - cell.x, node.position.y - cell.y)),
    );
    const sorted = [...nodes].sort((a, b) => distance(a) - distance(b));
    const nearest = sorted[0];
    const farthest = sorted[sorted.length - 1];
    const alphaOf = (node: NodeStub): number => (node.getComponent(SpriteStub) as SpriteStub).color.a;

    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS / 4);
    assert.ok(alphaOf(nearest) < alphaOf(farthest),
        `🔴 近的必须先散（近 ${alphaOf(nearest)} / 远 ${alphaOf(farthest)}）`);
    assert.equal(alphaOf(farthest), 255, '最远那朵这一刻还没轮到它起淡');
    assert.ok(alphaOf(nearest) > 0, '四分之一处近端还没散尽（否则读不出"逐渐"）');

    // 收工：每一朵都归 0，然后整层才收 —— 不许留半透明残影。
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false);
    assert.ok(nodes.every((node) => alphaOf(node) === 0), '收工时每一朵都得淡到 0');
});

test('视图：淡出中途回退（撤销解锁）⇒ 立刻复原成全不透明，不走动画', () => {
    const { view } = stage();
    const list = Array.from({ length: 20 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    const all = new Set(list.map((cell) => cell.cellId));
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    // 先铺出云块，再全解锁（全解锁那一帧冻结旧铺法去淡）。
    view.sync(list, new Set([0]));
    view.sync(list, all);
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS / 2);
    assert.ok(view.fillOpacityValue < 1, '前提：已经淡掉一半');

    // 服务端快照改口径 / 撤销解锁 ⇒ 这一格又没露出来。
    const partial = new Set(all);
    partial.delete(list[0].cellId);
    view.sync(list, partial);
    assert.equal(view.fillOpacityValue, 1, '回退不该有动画，立刻复原成全不透明');
    assert.equal(view.fillVisible, true, '回退后云块层要重新展示');
});

test('视图：淡完后再重建铺满层（换章 / 尺寸变了）不许把雾又点亮', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    const list = Array.from({ length: 20 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    view.sync(list, new Set(list.map((cell) => cell.cellId)));
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false, '前提：已经淡完收工');
    // 换章后内容层尺寸变了 ⇒ 铺满层重建（`rebuildFill` 会重新写 active）。
    view.setFillArea(1200, 1600, 6, 7);
    view.sync(list, new Set(list.map((cell) => cell.cellId)));
    assert.equal(view.fillVisible, false, '重建后仍是收工状态（active 不许被 rebuildFill 顶回来）');
});

test('视图：云块只认「全量格心 + 已解锁集合」—— `setFillOccupied` 不再参与铺法', () => {
    const { view } = stage();
    const rows = 5;
    const columns = 5;
    const point = (cellId: number) => ({
        cellId,
        x: (cellId % columns) * 92.25,
        y: Math.floor(cellId / columns) * 90,
    });
    const list = Array.from({ length: rows * columns }, (_, cellId) => point(cellId));
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, rows, columns);
    view.sync(list, new Set());
    const all = view.fillCloudCount;
    assert.ok(all > 0, '一格没解锁 ⇒ 整片未解锁区都要铺出云块');
    // 第四轮起云与云要**轻微重叠**，朵数本来就可能多过格数 ⇒ 不能用"朵数 < 格数"来证明
    // "不是一格一朵"。直接钉语义：一朵云要能同时认领多格。
    assert.ok((view.slots as readonly { cells: readonly number[] }[]).some((slot) => slot.cells.length > 1),
        `云块是 200×120 一朵，必然一次压住好几格（实际 ${all} 朵）`);

    // 🔴 2026-11-27：铺法只看「格心 + 已解锁集合」⇒ "这格有没有配内容"这套记账已经出局。
    //    留着 `setFillOccupied` 只为不打断调用点，它**必须动不了铺法一根手指**。
    view.setFillOccupied([6, 7]);
    assert.equal(view.fillCloudCount, all, '`setFillOccupied` 不许再改变铺法');

    // 而解锁两格 ⇒ 那两个格必须从云块里"让开"（洞由挡云区擦出来，见 §挡云区）。
    const claims = (cellId: number): number => (view.slots as readonly { cells: readonly number[] }[])
        .filter((slot) => slot.cells.includes(cellId)).length;
    assert.ok(claims(6) >= 1, '前提：6 号格本来由某朵云块认领着');
    view.sync(list, new Set([6, 7]));
    assert.equal(claims(6), 0, '解锁后不许再有云块认领 6 号格');
    assert.equal(claims(7), 0, '7 号格同理');
});

/**
 * 🔴 2026-11-06 用户：「章节 chapter02 地图未通关，用来遮挡背景的云层丢失了」。
 *
 * 换章那一帧的调用顺序是 `TerritoryMapView.renderMap` 定的，`reset()` 被夹在中间：
 *
 *  · ① `syncGrid` → `setFillArea(新章尺寸)`；
 *  · ② `syncGrid` → `clouds.reset()` —— 云块节点全销毁、`slots = []`；
 *  · ③ `syncClouds` → `setKeepOutPoints(新格心)` + `sync` —— **这一帧唯一**能重铺的机会。
 *
 * 老症状：③ 被"指纹没变"之类的早退挡掉 ⇒ `fillLayer.active` 还是上一帧的 `true`，
 * 可一朵都不在 ⇒ 整层"开着但空着"，画面是**整片裸沙**，零报错、`fillVisible` 还读 `true`。
 *
 * 只有再来一次 `renderAll` 才会补回来 —— 玩家停在原地就是永久裸底图。
 * 所以判据必须钉「`reset()` 之后同一帧就重建」，不是"等下一次渲染"。
 */
test('🔴 换章那一帧：`reset()` 之后同一帧必须把云块层重建回来（否则整片背景裸奔）', () => {
    const { view } = stage();
    // 换章前：chapter_01 的云块层是好的。
    const oldList = Array.from({ length: 20 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    view.setKeepOutPoints(cloudGrid(oldList));
    view.setFillArea(1882.8, 1874, 20, 20);
    view.sync(oldList, new Set());
    assert.ok(view.fillCloudCount > 0, '前提：换章前云块层是建了的');

    // ① 新章的内容层尺寸（`syncContentSize`，此时还没 reset）。
    view.setFillArea(1800, 1900, 20, 20);
    // ② 换章：`syncGrid` 第一件事就是 `clouds.reset()`。
    view.reset();
    assert.equal(view.fillCloudCount, 0, 'reset 就是清空（这一帧还没重铺）');
    // ③ `syncClouds`：新格心 + 已解锁集合 ⇒ 同一帧必须重铺回来。
    const newList = Array.from({ length: 30 }, (_, cellId) => ({
        cellId, x: (cellId % 6) * 92.25, y: Math.floor(cellId / 6) * 90,
    }));
    view.setKeepOutPoints(cloudGrid(newList));
    view.setFillOccupied([10, 11, 12]);
    view.sync(newList, new Set([0, 1, 2]));
    assert.ok(view.fillCloudCount > 0,
        '换章同一帧里云块层必须重建 —— `reset()` 清了节点不许把重铺一起挡掉');
    assert.equal(view.fillVisible, true, '未通关的章节进去必须盖着雾');
    assert.ok(view.fillShadowCount > 0, '影子要跟着一起回来（不然整片雾没有厚度）');

    // 守卫的另一半：新章碰巧**同一份 revealed**（`syncKeepOut` 会早退）也必须重铺。
    // 断言的是**行为**（reset 之后同一帧要能重新铺出来），不钉某一个脏标记 —— 换章这条路
    // `clearFill` 与 `setKeepOutPoints` 都会置脏，随便哪条断了都得有人顶上。
    const same = stage();
    const list = Array.from({ length: 12 }, (_, cellId) => ({ cellId, x: cellId * 92.25, y: 0 }));
    const revealed = new Set([0, 1]);
    same.view.setKeepOutPoints(cloudGrid(list));
    same.view.setFillArea(900, 1200, 4, 5);
    same.view.sync(list, revealed);
    assert.ok(same.view.fillCloudCount > 0, '前提：第一帧是好的');
    same.view.reset();
    // 页面每章都是新的 `layout.points` ⇒ 引用一定变（这里也换一份新 Map）。
    same.view.setKeepOutPoints(cloudGrid(list));
    same.view.sync(list, revealed);
    assert.ok(same.view.fillCloudCount > 0,
        '同一份 revealed 也要重铺：不能指望 `syncKeepOut` 的"集合变了吗"');

    // 顺带钉住"开着但空着"这个骗人的状态：节点没了 ⇒ `fillVisible` 必须老实读 `false`
    // （老口径只看 `fillDismissed`，裸底图上它照样读 `true`，谁去查都以为雾在）。
    const hollow = stage();
    hollow.view.setFillArea(900, 1200, 4, 5);
    hollow.view.reset();
    hollow.view.sync([], new Set());
    assert.equal(hollow.view.fillVisible, false, '云块一朵都没有时不许再读成"在展示"');
});

// ============================================================
// 资源：拆图产物
// ============================================================

/** PNG 头里 IHDR 的第 1、2 个字段就是宽高（大端 32 位），不用解像素。 */
function pngSize(path: string): { width: number; height: number } {
    const head = readFileSync(path);
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

test('美术拆图：云体 / 影子是**两张同画布** 200×240 的图，且都按 trimType=none 导入', () => {
    const dir = assetPath('image/territory/cloud');
    // 原图留着当母版（拆图脚本的输入；别再手改它们）。
    for (let index = 0; index < 5; index += 1) {
        assert.ok(readFileSync(`${dir}/cloud_idle_${index}.png`).length > 0, `缺 cloud_idle_${index}.png`);
    }
    for (let index = 0; index < 2; index += 1) {
        assert.ok(readFileSync(`${dir}/cloud_dissolve_${index}.png`).length > 0,
            `缺 cloud_dissolve_${index}.png`);
    }
    // 母版只给拆图脚本用，运行期不消费 ⇒ 不许再占共享图集。
    for (const name of [
        ...Array.from({ length: 5 }, (_, index) => `cloud_idle_${index}`),
        ...Array.from({ length: 2 }, (_, index) => `cloud_dissolve_${index}`),
    ]) {
        const meta = JSON.parse(read(`${dir}/${name}.png.meta`)) as any;
        const sprite = (Object.values(meta.subMetas) as any[])
            .find((sub) => sub.importer === 'sprite-frame');
        assert.equal(sprite.userData.packable, false, `${name} 是拆图母版，必须 packable:false`);
    }

    const pairs = [
        ['cloud_body_0', 'cloud_shadow_0'],
        ['cloud_dissolve_body_0', 'cloud_dissolve_shadow_0'],
        ['cloud_dissolve_body_1', 'cloud_dissolve_shadow_1'],
    ];
    for (const [body, shadow] of pairs) {
        const bodySize = pngSize(`${dir}/${body}.png`);
        const shadowSize = pngSize(`${dir}/${shadow}.png`);
        assert.deepEqual(bodySize, { width: TERRITORY_CLOUD_ART_WIDTH, height: TERRITORY_CLOUD_ART_HEIGHT },
            `${body} 的画布必须是 ${TERRITORY_CLOUD_ART_WIDTH}×${TERRITORY_CLOUD_ART_HEIGHT}`);
        assert.deepEqual(shadowSize, bodySize,
            `${shadow} 必须与 ${body} 同画布 —— 不同画布就摆不齐，又得回去算 offset`);
        for (const name of [body, shadow]) {
            const meta = JSON.parse(read(`${dir}/${name}.png.meta`)) as any;
            const sprite = (Object.values(meta.subMetas) as any[])
                .find((sub) => sub.importer === 'sprite-frame');
            assert.ok(sprite, `${name}.meta 缺 sprite-frame 子资源（编辑器没导入）`);
            // 自动裁剪会把全透明的边切掉 ⇒ rect/offset 变了 ⇒ 体 / 影又错位。
            assert.equal(sprite.userData.trimType, 'none', `${name} 必须 trimType=none`);
            assert.equal(sprite.userData.rawWidth, TERRITORY_CLOUD_ART_WIDTH);
            assert.equal(sprite.userData.rawHeight, TERRITORY_CLOUD_ART_HEIGHT);
        }
    }

    // 图集口径：`image/territory/` 树最外层那一份 pac 递归覆盖子目录，父子同放会打架。
    assert.equal(existsSync(`${dir}/auto-atlas.pac`), false, 'cloud/ 目录不许再放自己的 auto-atlas.pac');
    assert.equal(assetExists('image/territory/auto-atlas.pac'), true,
        'image/territory 树最外层那份 auto-atlas 必须在（同帧的云才能合批）');
    assert.ok(existsSync('tools/split_cloud_layers.py'), '拆图脚本不见了（美术换图后要重拆）');
});

// ============================================================
// 反向守卫：被推翻的做法不许回来
// ============================================================

test('四版口径：运行时刻 rect 那套 / 云洞正像遮罩 / 补片 都已整条删除（不留回头路）', () => {
    const modelSource = stripComments(read('assets/script/app/territory/view/TerritoryCloud.ts'));
    assert.doesNotMatch(modelSource, /territoryCloudBandRect/,
        '切片换算必须删掉（`SpriteFrame.rect` 是自上而下的，按"原点在左下"推 y 会把体/影互换）');
    assert.doesNotMatch(modelSource, /TERRITORY_CLOUD_(BODY|SHADOW)_BAND/, '切片行号常量也要删掉');
    assert.doesNotMatch(modelSource, /territoryCloudPocketPatchPoints/, '云洞补片函数应已删除（改成每格一朵 + 缩小）');
    assert.doesNotMatch(modelSource, /territoryCloudIdleFrame|TERRITORY_CLOUD_IDLE_FRAME_SECONDS/,
        '待机轮播已退役（未解锁状态是一张静止图）');

    const viewSource = stripComments(read('assets/script/app/territory/view/TerritoryCloudView.ts'));
    assert.doesNotMatch(viewSource, /new SpriteFrame|originalSize|\.packable/,
        '视图不许再造切片帧（一个 rect 都不该算）');
    assert.doesNotMatch(viewSource, /PocketPatch|pocketMask|pocketGraphics/,
        '云洞层的正像遮罩 / 补片也要删掉（会把云裁成白色六边形）');
    assert.ok(/TERRITORY_CLOUD_POCKET_SCALE/.test(viewSource), '云洞的缩小倍率必须走模型常量');
    assert.ok(/TERRITORY_CLOUD_SHADOW_NODE/.test(viewSource), '影子分组名要是导出常量');
});

// ============================================================
// 接线守卫
// ============================================================

test('接线：renderMap 按「格子 → 云 → 翻格」的顺序，update 每帧推进云', () => {
    const source = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    const renderAt = source.indexOf('renderMap(input: ITerritoryMapRenderInput): void {');
    assert.ok(renderAt > 0, 'renderMap 不见了');
    const body = source.slice(renderAt, renderAt + 1200);
    const order = ['this.syncGrid(input);', 'this.syncClouds(input);', 'this.syncFlip(input);']
        .map((call) => body.indexOf(call));
    for (const [index, at] of order.entries()) assert.ok(at >= 0, `renderMap 里缺第 ${index} 步`);
    assert.ok(order[0] < order[1] && order[1] < order[2], 'renderMap 顺序必须是 格子 → 云 → 翻格');
    assert.ok(/update\(dt: number\)[\s\S]{0,400}this\.clouds\.step\(dt\);/.test(source),
        'update 里必须推进云（否则消散永远播不完）');
    // 换章重建：云必须跟着复位，否则旧图的云会飘在新图的格位上、挡云区也留着旧格。
    assert.ok(/this\.clouds\.reset\(\);/.test(source), 'syncGrid 的换图分支必须 clouds.reset()');
    // 云层静态结构通过 `bind` 绑定，云块由 `TerritoryCloudItemView.create` 代码工厂创建。
    assert.ok(/this\.clouds\.bind\(root,\s*pocket\)/.test(source),
        'initialize 里必须 bind 云层（root / pocket）');
    assert.ok(/this\.cloudRoot/.test(source) && !/cloudItemPrefab/.test(source),
        '云根必须是 Inspector 属性，且不再绑定空壳 cloudItemPrefab');
    assert.doesNotMatch(source, /this\.clouds\.attach\(/,
        '不许退回运行时 attach 建层');
    // 🔴 2026-10-26：铺满层只知道尺寸、不知道「哪些格已经有真实云」⇒ 必须由页面在换图时喂进去。
    //    少了这条，格网里的空格要么叠两朵云（更亮）、要么一格都没有（露出底图）。
    assert.ok(/this\.clouds\.setFillOccupied\(/.test(source),
        'syncClouds 必须把云格集合喂给铺满层（`setFillOccupied`），否则格内的空格没有云');
});

test('接线：页面按**四个**前缀分组加载（混在一起排序会让消散帧跑到待机帧前面）', () => {
    const source = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    assert.ok(/TERRITORY_CLOUD_ART_ROOT/.test(source), '页面没引用云图目录常量');
    assert.ok(/startsWith\(prefix\)/.test(source), '必须按前缀分组，不能一把 sort');
    assert.ok(/setCloudFrames\(\{/.test(source), '没把四组帧（体 / 影 / 消散体 / 消散影）注入视图');
    for (const prefix of ['cloud_body_', 'cloud_shadow_', 'cloud_dissolve_body_', 'cloud_dissolve_shadow_']) {
        assert.ok(source.includes(prefix), `页面没有按 \`${prefix}\` 分组（云体 / 影子必须分开注入）`);
    }
    // 大前缀会连影子一起捞：`cloud_dissolve_` 同时命中 `cloud_dissolve_shadow_0`。
    assert.doesNotMatch(source, /'cloud_dissolve_'/, '不许用大前缀分组（会把影子一起捞进来）');
    // 🔴 2026-11-02 晚上（第五版）：盖层改用**云体** `cloud_body_*`，不再用 `cloud_idle_*`。
    //    原因：`cloud_idle_*` 是「云体 + 影子」烤在一起的合并图，密铺时每朵自带的黑影会盖到
    //    邻居的白色云体上 ⇒ 整屏发灰（实机整屏均值 147，领地正常页 231）。
    //    换成纯云体后按同一点阵合成为 225 —— 与领地那层云同一个白。
    assert.ok(source.includes('setBattleCloudFrames('), '盖层帧必须注入给过场（不是给地图云）');
    // 🔴 2026-12-01（第 87 批）：`cloud_body_` 这一组现在有 5 张（0 = 完整，1..4 = 让位变体）。
    //    战斗云盖那层把帧当**轮换池**（`frames[(phase + step) % count]`）——
    //    整组喂进去，战斗开场会飘出"被切掉一角"的云 ⇒ 必须只给第 0 张。
    assert.ok(source.includes('setBattleCloudFrames(body.slice(0, 1))'),
        '盖层只能用**第 0 张云体**（整组喂进去会被当轮换池，播出缺瓣的云）');
    assert.doesNotMatch(source, /idle:\s*'cloud_idle_'/, '盖层不许再走「云体+影子」合并图（会发灰）');
    // P1：目录里有 7 张拆图母版，运行期只消费 14 张 ⇒ 不许再 loadDir 整目录。
    assert.doesNotMatch(source, /loadDir\(TERRITORY_CLOUD_ART_ROOT/,
        '云图不许整目录加载（会把 cloud_idle / cloud_dissolve 母版一起读进内存）');
    assert.match(source, /runtimeNames/, '运行期帧必须显式点名');
    assert.match(source, /groups\.dissolveBody/, '消散体必须在显式清单里');
    assert.match(source, /groups\.dissolveShadow/, '消散影必须在显式清单里');
});

// ============================================================
// 全解锁「镜头散场」（2026-10-27 用户）
// ============================================================
//
// 原话：「优化云层消失效果，拉高摄像机，观看云层逐渐消失的过程，屏幕内囊括了所有地块，
//        云雾消失后重新拉进镜头，回到初始高度」
//
// 三段：拉远 1.1s（抬到整张图入画）→ 淡出 2s（在拉远视角里慢慢淡）→ 拉回 0.7s。
// 2026-10-27 第二轮（用户）：「拉远 0.7s 改成 1.1s，雾淡阶段 1.4s 改成 2s」。

test('散场三段时长：1.1 / 2 / 0.7，总计 3.8s（淡出**不能**复用 0.5s 那条）', () => {
    assert.equal(TERRITORY_CLOUD_DOLLY_OUT_SECONDS, 1.1, '拉远 1.1s');
    assert.equal(TERRITORY_CLOUD_DOLLY_FADE_SECONDS, 2, '淡出 2s（要看得出"逐渐"）');
    assert.equal(TERRITORY_CLOUD_DOLLY_IN_SECONDS, 0.7, '拉回 0.7s');
    assert.equal(territoryCloudDollyTotalSeconds(), 3.8, '总时长 = 三段之和');
    // 🔴 两条时长各有各的约束，不许合并：0.5 是"没人看"时的默认值，且刻意与最后一朵云的
    //    消散同长；演出里必须放慢，否则"拉远看雾散"这个过程根本读不出来。
    assert.notEqual(TERRITORY_CLOUD_DOLLY_FADE_SECONDS, TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(TERRITORY_CLOUD_DOLLY_FIT_MARGIN, 0.94, '四周留 6% 呼吸感');
});

test('拉远曲线：0 → 1（easeOut）→ 恒 1 → 1 → 0（对称）；越界 / 脏值一律 0', () => {
    const total = territoryCloudDollyTotalSeconds();
    assert.equal(territoryCloudDollyZoom(0), 0, '起手必须还是初始高度');
    assert.equal(territoryCloudDollyZoom(TERRITORY_CLOUD_DOLLY_OUT_SECONDS), 1, '拉远到位 = 整张图入画');
    assert.equal(territoryCloudDollyZoom(TERRITORY_CLOUD_DOLLY_OUT_SECONDS + 0.7), 1, '淡出全程都停在最远处');
    assert.equal(territoryCloudDollyZoom(total), 0, '收工 = 回到初始高度');
    assert.equal(territoryCloudDollyZoom(total * 10), 0, '超时也不许留在远处');
    assert.equal(territoryCloudDollyZoom(-1), 0, '负数（还没起跑）按初始高度');
    assert.equal(territoryCloudDollyZoom(Number.NaN), 0, 'NaN 不许污染镜头倍率');

    // 回程对称：`1 - easeOut` ⇒ 末段慢、不会"啪"一下砸回原位。
    const halfIn = TERRITORY_CLOUD_DOLLY_OUT_SECONDS + TERRITORY_CLOUD_DOLLY_FADE_SECONDS
        + TERRITORY_CLOUD_DOLLY_IN_SECONDS / 2;
    const atHalf = territoryCloudDollyZoom(halfIn);
    assert.ok(atHalf > 0 && atHalf < 1, `回程半程应在 (0,1)，实际 ${atHalf}`);
    assert.ok(Math.abs(atHalf - (1 - territoryCloudDollyZoom(TERRITORY_CLOUD_DOLLY_OUT_SECONDS / 2))) < 1e-9,
        '拉远与拉回必须是同一条缓动的镜像');

    // 单调：拉远段只增、拉回段只减（中间不许抖）。
    let previous = -1;
    for (let index = 0; index <= 14; index += 1) {
        const value = territoryCloudDollyZoom((TERRITORY_CLOUD_DOLLY_OUT_SECONDS * index) / 14);
        assert.ok(value >= previous, `拉远段第 ${index} 步不该回落（${value} < ${previous}）`);
        previous = value;
    }
    previous = 2;
    for (let index = 0; index <= 14; index += 1) {
        const seconds = TERRITORY_CLOUD_DOLLY_OUT_SECONDS + TERRITORY_CLOUD_DOLLY_FADE_SECONDS
            + (TERRITORY_CLOUD_DOLLY_IN_SECONDS * index) / 14;
        const value = territoryCloudDollyZoom(seconds);
        assert.ok(value <= previous, `拉回段第 ${index} 步不该回升（${value} > ${previous}）`);
        previous = value;
    }
});

test('起淡时机：拉远**到位**那一下才起，早一帧都不行', () => {
    assert.equal(territoryCloudDollyFadeDue(0), false, '起手就淡 = 玩家还没看到全图');
    assert.equal(territoryCloudDollyFadeDue(TERRITORY_CLOUD_DOLLY_OUT_SECONDS - 0.01), false);
    assert.equal(territoryCloudDollyFadeDue(TERRITORY_CLOUD_DOLLY_OUT_SECONDS), true);
    assert.equal(territoryCloudDollyFadeDue(TERRITORY_CLOUD_DOLLY_OUT_SECONDS + 0.1), true,
        '之后一直算"该淡了"');
});

test('「整张图入画」倍率：只缩不放、尺寸含最外圈半格、非法入参退回 1', () => {
    const faceW = gridLayout.HEX_GRID_FACE_WIDTH;
    const faceH = gridLayout.HEX_GRID_FACE_HEIGHT;
    const mapWidth = 1800;
    const mapHeight = 1800;
    const viewport = { width: 720, height: 1112 };
    const expected = Math.min(
        viewport.width / (mapWidth + faceW),
        viewport.height / (mapHeight + faceH),
    ) * TERRITORY_CLOUD_DOLLY_FIT_MARGIN;
    const fit = territoryCloudDollyFitScale(mapWidth, mapHeight, viewport.width, viewport.height);
    assert.ok(Math.abs(fit - expected) < 1e-9, `倍率应是 ${expected}，实际 ${fit}`);
    assert.ok(fit < 1, '2000px 级的图放进 720×1112 视口，必然是缩小');
    // 包围盒量的是格心，最外圈地块的图还往外探半格 ⇒ 分母必须加一整格。
    const withoutFace = Math.min(viewport.width / mapWidth, viewport.height / mapHeight)
        * TERRITORY_CLOUD_DOLLY_FIT_MARGIN;
    assert.ok(fit < withoutFace, '把最外圈那半格算进去 ⇒ 倍率必须比"只按包围盒"更小');

    // 大视口 / 小图：只缩不放（否则会把图放大糊掉）。
    assert.equal(territoryCloudDollyFitScale(400, 400, 4000, 4000), 1, '图比视口小 ⇒ 不缩不放');
    // 脏参数绝不能让地图塌成 0（返回 1 = 不缩放）。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(territoryCloudDollyFitScale(bad, 1800, 720, 1112), 1, `mapWidth=${bad} 应退回 1`);
        assert.equal(territoryCloudDollyFitScale(1800, 1800, bad, 1112), 1, `viewport=${bad} 应退回 1`);
    }
});

test('视图：全图激活那一帧先演镜头 —— 雾要等拉远到位才起淡，且淡 2s', () => {
    const { view } = stage();
    const list = cells(3);
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    view.setDollyFitScale(0.6);
    // 先差一格没激活 ⇒ 云块已经铺出来了（全图激活那一帧才有"雾"可淡）。
    view.sync(list, new Set([0, 1]), [], (cellId) => cellId !== 2);
    assert.equal(view.fillVisible, true, '前提：还有一格盖着雾');
    assert.equal(view.dollyActive, false, '没打通就别动镜头');

    view.sync(list, new Set([0, 1, 2]), [], () => true);

    assert.equal(view.dollyActive, true, '有拉远余量 ⇒ 必须先演镜头');
    assert.equal(view.dollyZoom, 0, '第一帧还在初始高度');
    assert.equal(view.fillVisible, true, '拉远还没到位，雾不许开始淡');
    assert.equal(view.fillFadeDuration, TERRITORY_CLOUD_FILL_FADE_SECONDS, '还没进演出档');

    view.step(TERRITORY_CLOUD_DOLLY_OUT_SECONDS - 0.02);
    assert.equal(view.fillVisible, true, '差 0.02s 也不许起淡');

    view.step(0.02);
    assert.equal(view.fillFadeDuration, TERRITORY_CLOUD_DOLLY_FADE_SECONDS, '起淡就要切到 2s');
    assert.equal(view.dollyZoom, 1, '此刻整张图已经入画');

    view.step(TERRITORY_CLOUD_DOLLY_FADE_SECONDS / 2);
    const half = view.fillOpacityValue;
    assert.ok(view.fillVisible, '半程还没淡完');
    assert.ok(half > 0 && half < 1, `半程应在 (0,1)，实际 ${half}`);

    view.step(TERRITORY_CLOUD_DOLLY_FADE_SECONDS / 2);
    assert.equal(view.fillVisible, false, '2s 到点必须淡完');
    assert.equal(view.dollyActive, true, '雾散完还要拉回镜头');

    view.step(TERRITORY_CLOUD_DOLLY_IN_SECONDS);
    assert.equal(view.dollyActive, false, '总时长到了就收工');
    assert.equal(view.dollyZoom, 0, '收工 = 回到初始高度（地图视图据此还原 MapLayer）');
});

test('视图：没有拉远余量（图本来就比视口小）⇒ 不演镜头，退回 0.5s 淡出', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    view.setDollyFitScale(1);
    view.sync(cells(3), new Set([0, 1, 2]), [], () => true);
    assert.equal(view.dollyActive, false, '没法拉远就别动镜头（否则是"原地不动 2.8 秒"）');
    assert.equal(view.fillFadeDuration, TERRITORY_CLOUD_FILL_FADE_SECONDS);
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false);
});

test('🔴 判据用「已激活」而不是 `revealed`：前沿看得见、还没开的格不许让云提前散', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    view.setDollyFitScale(0.6);
    // 四格：0/1/2 全都"看得见"（`revealed` 全含）—— 前沿的随机候选格就是这样：能看见、还没买；
    // 格 3 还没揭示 ⇒ 它头上那块雾就是"不许提前散"的证据。
    const list = cells(4);
    view.setKeepOutPoints(cloudGrid(list));
    const revealed = new Set([0, 1, 2]);
    view.sync(list, revealed, [], (cellId) => cellId !== 2);
    assert.equal(view.dollyActive, false, '还有一格没激活 ⇒ 不许开场');
    assert.equal(view.fillVisible, true, '🔴 用户报的就是这一条：还没激活完，雾已经散了');
    view.step(5);
    assert.equal(view.fillVisible, true, '再等也不会自己散（判据只看激活，不看时间）');

    // 最后一格激活 ⇒ 才开始。
    view.sync(list, new Set([0, 1, 2, 3]), [], () => true);
    assert.equal(view.dollyActive, true);
});

test('接线：`sync` 的第四个参数就是激活探针；不给探针才退回 `revealed` 口径', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    const list = cells(3);
    const revealed = new Set([0, 1, 2]);
    // 不传探针（老调用点）⇒ 退回 `revealed`：这是**兼容**路径，不是推荐路径。
    view.sync(list, revealed);
    view.step(TERRITORY_CLOUD_FILL_FADE_SECONDS);
    assert.equal(view.fillVisible, false, '老口径仍然认 `revealed`（兼容），但不是线上调用方式');

    const mapSource = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    assert.ok(/this\.clouds\.sync\(this\.cloudCells, revealed, pockets,/.test(mapSource),
        '线上必须把激活探针传进去（第三个参数之后就是它）');
    assert.ok(/private isCellActivated\(cellId: number/.test(mapSource), '激活口径要有单独的方法');
    assert.ok(/progress\.isCellUnlocked\(cellId\) \|\| progress\.isOwned\(cellId\)/.test(mapSource),
        '激活 = 服务端允许点 / 已占领（都是服务端确认过的状态，判据不会死锁）');
});

test('回退 / 换章：演出立刻收，云块层马上恢复全不透明（回退不带动画）', () => {
    const { view } = stage();
    const list = cells(3);
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, 4, 5);
    view.setDollyFitScale(0.6);
    // 先差一格没激活（雾在），再全激活 ⇒ 起演。
    view.sync(list, new Set([0, 1]), [], (cellId) => cellId !== 2);
    view.sync(list, new Set([0, 1, 2]), [], () => true);
    // 跨过"拉远 1.1s"那一刻 ⇒ 雾已经在淡了（起淡前时长仍是默认 0.5s 档）。
    view.step(TERRITORY_CLOUD_DOLLY_OUT_SECONDS + 0.1);
    assert.equal(view.fillFadeDuration, TERRITORY_CLOUD_DOLLY_FADE_SECONDS, '前提：已经在淡了');

    view.sync(list, new Set([0, 1, 2]), [], (cellId) => cellId !== 1);
    assert.equal(view.dollyActive, false, '回退要把镜头演出一起收掉（否则地图卡在远处）');
    assert.equal(view.fillVisible, true, '雾要立刻回来');
    assert.equal(view.fillFadeDuration, TERRITORY_CLOUD_FILL_FADE_SECONDS, '时长也要退回默认档');
    assert.equal(view.fillOpacityValue, 1, '回退不带动画：立刻全不透明');

    // 换章（`reset`）同样清掉演出。
    view.sync(list, new Set([0, 1, 2]), [], () => true);
    view.step(0.8);
    view.reset();
    assert.equal(view.dollyActive, false, 'reset 必须把演出时钟清掉');
});

test('视图：演出进行中不接受新的倍率（半路改倍率会让镜头跳一下）', () => {
    const { view } = stage();
    view.setFillArea(900, 1200, 4, 5);
    view.setDollyFitScale(0.6);
    view.sync(cells(3), new Set([0, 1, 2]), [], () => true);
    view.setDollyFitScale(0.3);
    assert.equal(view.dollyScale, 0.6, '演出中写倍率必须被忽略');
    view.setDollyFitScale(Number.NaN);
    assert.equal(view.dollyScale, 0.6, '脏值也不许把倍率打成 1');
});

test('接线：MapLayer 用 (1+(fit-1)·zoom, zoom) 推镜头，输入锁与还原各只有一条路径', () => {
    const source = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    assert.ok(/private stepCloudDolly\(\): void \{/.test(source), '缺散场镜头推进');
    assert.ok(/this\.clouds\.dollyZoom/.test(source) && /this\.clouds\.dollyScale/.test(source),
        '镜头要读云层那只表（同一只时钟才不会漂）');
    assert.ok(/this\.applyChestCamera\(1 \+ \(fit - 1\) \* zoom, zoom, this\.cloudDollyOrigin\)/.test(source),
        '倍率与对焦必须是同一条曲线插值：k: 1→fit、f: 0→1；对焦点覆盖成地图中心');
    assert.ok(/if \(!this\.chestCameraActive\) this\.captureChestCamera\(center\);/.test(source),
        '基准只量一次：开箱还在播时复用它的基准（动画中途量基准会把地图永久停偏）');
    assert.ok(/private mapCenterInOverlay\(\): Vec3 \| null/.test(source), '对焦点 = 地图包围盒中心');
    assert.ok(/this\.cloudDollyOrigin = center;/.test(source),
        '对焦点只取一次（镜头一动它每帧都在变，每帧重量就是反馈环）');
    assert.ok(/this\.syncInputLock\(\)/.test(source), '推镜头时必须锁拖动（MapLayer 是 content）');
    // 收尾只留一条：`cameraBusyLocked` 同时管开箱、散场与战斗过场，谁在播都不还原。
    // 2026-11-02 起多了一路「首次解锁直开的镜头过场」（§3.15）：漏掉它，起播那一帧
    // 就会被 `restoreChestCamera` 按回原位 ⇒ 提示条弹了、画面却纹丝不动。
    // 表达式活在 getter 里（`update` 只剩 `const cameraBusy = this.cameraBusyLocked;`）。
    const getterAt = source.indexOf('private get cameraBusyLocked(): boolean {');
    assert.ok(getterAt > 0, '缺 `cameraBusyLocked` 这条唯一的收尾判据');
    const getterBody = source.slice(getterAt, source.indexOf('\n    }', getterAt));
    const busy = getterBody.replace(/\s+/g, ' ');
    assert.ok(/this\.chestView\?\.isPlaying === true/.test(busy) && /this\.clouds\.dollyActive/.test(busy),
        '开箱与散场共用同一套镜头基准，还原判据必须同时看两边');
    assert.ok(/this\.battleApproach !== null/.test(busy),
        '战斗过场也写同一套 scale/position，必须一起纳入 `cameraBusy`');
    assert.ok(/this\.battleIntroActive/.test(busy), '整页过场（云合拢/散开）同样在推镜');
    assert.ok(source.includes('const cameraBusy = this.cameraBusyLocked;'),
        '`update` 必须取这条 getter，不许自己再拼一份');
    // 散场要排在 `clouds.step` 之后：拿到的才是这一帧的拉远程度。
    const updateAt = source.indexOf('update(dt: number): void {');
    assert.ok(updateAt > 0);
    const updateBody = source.slice(updateAt, updateAt + 3000);
    assert.ok(updateBody.indexOf('this.clouds.step(dt);') < updateBody.indexOf('this.stepCloudDolly();'),
        'stepCloudDolly 必须排在 clouds.step 之后（否则镜头比雾晚一帧）');
});

test('接线：页面把**视口尺寸**注入视图（算不出倍率 ⇒ 退化成不演镜头）', () => {
    const source = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    assert.ok(/mapView\.setViewportSize\(viewport\.width, viewport\.height\)/.test(source),
        '页面要在量留白的同一处注入视口尺寸（同源刷新，换屏不会一个新一个旧）');
    const viewSource = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    assert.ok(/setViewportSize\(width: number, height: number\): void \{/.test(viewSource),
        '视图要有单独入口（不猜、不从 prefab 反查）');
    assert.ok(/territoryCloudDollyFitScale\(/.test(viewSource), '倍率必须走模型纯函数');
});

test('镜头对焦点可覆盖：k=1/f=0 与 O 无关，k=fit/f=1 时把 O 摆到屏幕正中', () => {
    // 独立复算 `applyChestCamera` 的两句（不依赖 `cc`）：
    //   target   = O × (1 - f) - k × (O - layerOrigin)
    //   position = basePos + (target - layerOrigin)
    //   屏幕位置 = target + k × (O - layerOrigin)      // 点 O 落在哪
    const layerOrigin = { x: -120, y: 340 };
    const basePos = { x: 5, y: -7 };
    const target = (O: { x: number; y: number }, k: number, f: number) => ({
        x: O.x * (1 - f) - k * (O.x - layerOrigin.x),
        y: O.y * (1 - f) - k * (O.y - layerOrigin.y),
    });
    const onScreen = (O: { x: number; y: number }, k: number, f: number) => {
        const t = target(O, k, f);
        return { x: t.x + k * (O.x - layerOrigin.x), y: t.y + k * (O.y - layerOrigin.y) };
    };
    // 对焦点换成地图中心（宝箱那套量的是格心）不影响"首末两帧回原位"这条。
    for (const O of [{ x: 0, y: 0 }, { x: 233, y: -451 }]) {
        const t = target(O, 1, 0);
        assert.deepEqual(
            { x: basePos.x + (t.x - layerOrigin.x), y: basePos.y + (t.y - layerOrigin.y) },
            basePos,
            'k=1 / f=0 必须是恒等变换（起手与收工都精确回原位）',
        );
        const spot = onScreen(O, 0.6, 1);
        assert.ok(Math.abs(spot.x) < 1e-9 && Math.abs(spot.y) < 1e-9,
            `k=fit / f=1 时对焦点必须落在覆盖层原点（屏幕正中），实际 ${spot.x},${spot.y}`);
    }
});

// ============================================================
// 2026-11-11：第 2 章「云层和地块没有固定间隔」
// ============================================================
//
// 真因不是间隔常量变了，而是**挡云区漏描格**：`CloudKeepOut` 只按 `cloudCells`
//（sites / randomSites / 起始格）画外扩多边形，`chapter_02` 起预告披露的却是整关
// `footprint`（一关 5~10 格）。那些格会被 `paintHexes` 画成地块，却不在 `cloudCells` 里
// ⇒ 云一直贴到地块边缘。修法：地图视图注入全量 `layout.points`，遮罩按「所有已揭示格」描。

/** 造一份「整张格网」的格心；`scale` 用来模拟换章后坐标系变了。 */
function allGridPoints(count: number, scale = 1): Map<number, { x: number; y: number }> {
    return new Map(Array.from({ length: count }, (_, cellId) => [
        cellId,
        { x: cellId * 92.25 * scale, y: cellId * 90 * scale },
    ]));
}

/** 从 Graphics 的 `moveTo` 反推出被描过的格心 x（第一个顶点 = 格心 + 外扩右尖角）。 */
function keepOutCenters(graphics: GraphicsStub): number[] {
    const edge = cloud.territoryCloudKeepOutPoints()[0].x;
    return graphics.ops
        .filter((item) => item.op === 'moveTo')
        .map((item) => Number(((item.x ?? 0) - edge).toFixed(4)))
        .sort((a, b) => a - b);
}

test('★★★挡云区按「所有已揭示格」描：footprint 格不在 cloudCells 里也有 15px 间隔', () => {
    const { view } = stage();
    const cloudCells = cells(3);            // 只有 0 / 1 / 2 配了内容云
    const revealed = new Set([0, 3, 7]);    // 3、7 是预告披露出来的 footprint 格
    const graphics = view.keepOutNode!.getComponent(GraphicsStub) as GraphicsStub;

    // 旧口径（没人注入格心）正是用户截图里的 bug：只描得出 1 个多边形。
    view.sync(cloudCells, revealed);
    assert.equal(graphics.polygonCount, 1, '旧口径：3 / 7 两格没有挡云区，云贴着地块');

    // 注入全量格心 ⇒ 三格全部描上，且位置取的是**注入的格心**。
    view.setKeepOutPoints(allGridPoints(9));
    assert.equal(graphics.polygonCount, 3, '每一个已揭示格都要有 15px 外扩轮廓');
    assert.equal(graphics.vertexCount, 18, '一个轮廓 6 个顶点');
    assert.deepEqual(keepOutCenters(graphics), [0, 3 * 92.25, 7 * 92.25]);
    assert.equal((view.keepOutNode!.getComponent(MaskStub) as MaskStub).enabled, true);
});

test('★★★换章换了坐标系：revealed 集合没变也要按新格心重描一次', () => {
    const { view } = stage();
    const revealed = new Set([0, 3, 7]);
    view.setKeepOutPoints(allGridPoints(9));
    view.sync(cells(3), revealed);
    const graphics = view.keepOutNode!.getComponent(GraphicsStub) as GraphicsStub;
    const clears = graphics.clearCalls;

    // 同一份 revealed、换一张格网（新章 layout.points 是新对象）⇒ `syncKeepOut` 会早退，
    // 必须由 `setKeepOutPoints` 自己逼一次重画，否则 15px 间隔整体贴在旧格心上。
    view.setKeepOutPoints(allGridPoints(9, 2));
    assert.equal(graphics.clearCalls, clears + 1, '格心换了必须重描');
    assert.equal(graphics.polygonCount, 3);
    assert.deepEqual(keepOutCenters(graphics), [0, 3 * 184.5, 7 * 184.5]);

    // 同一份格心重复注入 ⇒ 不重画（renderMap 每帧都调，重画几百个多边形会掉帧）。
    const same = allGridPoints(9, 2);
    view.setKeepOutPoints(same);             // 新引用 ⇒ 重描一次
    const after = graphics.clearCalls;
    view.setKeepOutPoints(same);
    view.setKeepOutPoints(same);
    assert.equal(graphics.clearCalls, after, '引用没变就别重画');
});

test('★★★真表佐证：chapter_02 起预告 footprint 有多数格不在 cloudCells（第一章没有）', () => {
    const chapter = (id: string): any => JSON.parse(
        read(`assets/resources/config/territory-maps/${id}.json`));
    const cloudCellsOf = (map: any): Set<number> => new Set<number>([
        ...map.sites.map((site: any) => site.cellId),
        ...(map.randomSites?.candidateCells ?? []),
        map.startCellId,
    ]);
    const firstLevelFootprint = (map: any): Set<number> => {
        const stages = map.sites.filter((site: any) => site.type === 'stage' || site.type === 'boss');
        const first = stages.reduce((a: any, b: any) =>
            Number(b.configId) < Number(a.configId) ? b : a);
        const out = new Set<number>();
        for (const site of map.sites) {
            if (site.configId !== first.configId) continue;
            for (const cellId of site.footprint ?? []) out.add(cellId);
        }
        return out;
    };
    const missing = (id: string): number => {
        const map = chapter(id);
        const cells = cloudCellsOf(map);
        return Array.from(firstLevelFootprint(map)).filter((cellId) => !cells.has(cellId)).length;
    };
    // 第一章的站点 footprint 就是自己那格 ⇒ 旧口径碰巧不露馅。
    assert.equal(missing('chapter_01'), 0, '第一章没有「画了地块却没描挡云区」的格');
    // 第二章起一关是一个带多格 footprint 的站点 ⇒ 用户截图里那圈贴着地块的云就是这么来的。
    assert.ok(missing('chapter_02') > 0, '第二章必须至少有 1 格 footprint 不在 cloudCells');
    assert.ok(missing('chapter_03') > 0, '后续章节同理');
});

test('★★★消散层那张「擦邻居」遮罩也用同一份全量格心', () => {
    const { view } = stage();
    const revealed = new Set([0, 3, 7]);
    view.setKeepOutPoints(allGridPoints(9));
    view.sync(cells(3), revealed);
    const runtime = view as any;
    // 0 号格正在消散 ⇒ 它自己那一格不擦，3 / 7 两个邻居照旧擦 15px。
    runtime.dissolving = new Map([[0, {}]]);
    runtime.syncDissolveKeepOut();
    const graphics = view.dissolveLayerNode!.getComponent(GraphicsStub) as GraphicsStub;
    assert.equal(graphics.polygonCount, 2, '正在消散的那一格要留着，其余已揭示格都要擦');
    assert.deepEqual(keepOutCenters(graphics), [3 * 92.25, 7 * 92.25]);
});

test('视图：待机波真的摆起来了 —— 位移 <5px、缩放 <1，且整波走完逐朵回正', () => {
    const { view } = stage();
    const rows = 5;
    const columns = 5;
    const list = Array.from({ length: rows * columns }, (_, cellId) => ({
        cellId,
        x: (cellId % columns) * 92.25,
        y: Math.floor(cellId / columns) * 90,
    }));
    view.setKeepOutPoints(cloudGrid(list));
    view.setFillArea(900, 1200, rows, columns);
    view.sync(list, new Set());

    const layer = view.fillLayerNode as any as NodeStub;
    const bodies = layer.children.filter((node: NodeStub) => node.name === 'CloudFill');
    assert.ok(bodies.length >= 10, `前提：铺满层要铺出几十朵（实际 ${bodies.length}）`);
    const base = bodies.map((node: NodeStub) => ({ x: node.position.x, y: node.position.y, s: node.scale.x }));

    // 1s（60 帧）：第一列起手只要 0~0.3s，这时候必须有云在动。
    for (let frame = 0; frame < 60; frame += 1) view.step(1 / 60);
    let swayed = 0;
    bodies.forEach((node: NodeStub, index: number) => {
        const dx = node.position.x - base[index].x;
        assert.equal(node.position.y, base[index].y, '待机只许左右摆，纵向一动不动');
        assert.ok(Math.abs(dx) <= 5 + 1e-6, `位移 ${dx} 超出 5px`);
        assert.ok(node.scale.x <= base[index].s + 1e-9, '待机只缩不放');
        if (Math.abs(dx) > 0.2) swayed += 1;
    });
    assert.ok(swayed > 0, '30 帧过去一朵云都没动 ⇒ 待机波没接上');

    // 2026-12-03（第 96 批）：改成两波交叠之后**不再有"整片静止"那一拍** ——
    // 等「所有云同时回正」永远等不到（那正是这次去掉的冷却）。
    // 判据换成：每朵云都**至少回过一次**基准位 ⇒ 没有一朵被永久卡在半摆。
    // （收工时 `endIdleWave` 会把那一波的云批量批回基准，所以参与过的云一定出现过基准位。）
    // 预算按**常量**算，不写死秒数：这套参数 2026-12-01 被整体放慢过 5 倍（§90 / 第 82 批）。
    const budget = Math.ceil((TERRITORY_CLOUD_IDLE_SECONDS + 24 * TERRITORY_CLOUD_IDLE_COLUMN_STEP) * 60) + 120;
    const settled = new Array(bodies.length).fill(false);
    for (let frame = 0; frame < budget; frame += 1) {
        view.step(1 / 60);
        bodies.forEach((node: NodeStub, index: number) => {
            if (Math.abs(node.position.x - base[index].x) < 1e-6
                && Math.abs(node.scale.x - base[index].s) < 1e-6) settled[index] = true;
        });
    }
    const stuck = settled.findIndex((ok) => !ok);
    assert.equal(stuck, -1, `第 ${stuck} 朵云 ${budget} 帧里一次都没回过基准位（卡在半摆）`);

    // 退场期间停摆：淡出在写不透明度，此时再摆一套就是两个时间轴抢同一只节点。
    (view as any).fillFadeElapsed = 0.001;
    const frozen = bodies.map((node: NodeStub) => node.position.x);
    for (let frame = 0; frame < 30; frame += 1) view.step(1 / 60);
    bodies.forEach((node: NodeStub, index: number) => {
        assert.ok(Math.abs(node.position.x - frozen[index]) < 1e-6, '退场期间还在摆待机');
    });
});

// ============================================================
// 云块「让位」：压在已解锁地块上 ⇒ 换成缺一侧的变体图
// ============================================================
//
// 用户口径（2026-12-01 第 87 批）：云和已解锁（或待银币激活）地块重叠、盖住地块面积
// **过门槛**时按重叠侧换 `cloud_idle_*`：上→2 / 右→3 / 下→1 / 左→4；多侧并列按
// 上 → 右 → 下 → 左。表里是**反侧**（缺的那瓣正是压着地块的那一瓣），别按直觉"修"成正侧。
//
// 门槛本身动过一次：50%（第 87 批）→ **25%**（2026-12-04 第 115 批，用户截图里那朵整云
// 骑在地块下半却没换图）。见 §93.9。

const BLOCK_TILE = { x: 0, y: 0 };

function blockVariantAt(dx: number, dy: number): number {
    return cloud.territoryCloudBlockVariant(
        { x: BLOCK_TILE.x + dx, y: BLOCK_TILE.y + dy, width: TERRITORY_CLOUD_BODY_WIDTH, height: TERRITORY_CLOUD_BODY_HEIGHT },
        [BLOCK_TILE]);
}

test('云块让位：四向映射 上→2 / 右→3 / 下→1 / 左→4（缺的那瓣 = 压着地块的那瓣）', () => {
    // 云压在地块**上半** ⇒ 云的下瓣盖着地块 ⇒ 换缺下的 `cloud_idle_2`。
    assert.equal(blockVariantAt(0, 55), 2, '地块上侧被盖 ⇒ cloud_idle_2（缺下）');
    // 云压在地块**下半** ⇒ 云的上瓣盖着 ⇒ 换缺上的 `cloud_idle_1`。
    assert.equal(blockVariantAt(0, -55), 1, '地块下侧被盖 ⇒ cloud_idle_1（缺上）');
    assert.equal(blockVariantAt(90, 0), 3, '地块右侧被盖 ⇒ cloud_idle_3（缺左）');
    assert.equal(blockVariantAt(-90, 0), 4, '地块左侧被盖 ⇒ cloud_idle_4（缺右）');
    // 表本身就是"反侧"，钉住它：别有人照着"上→1"改回去。
    assert.deepEqual({ ...cloud.TERRITORY_CLOUD_BLOCK_VARIANT_BY_SIDE },
        { top: 2, right: 3, bottom: 1, left: 4 });
    // 够不着 ⇒ 一朵都不动（云在 300px 外，重叠面积为 0）。
    assert.equal(blockVariantAt(300, 0), 0);
    assert.equal(blockVariantAt(0, -300), 0);
});

test('云块让位：四张变体的缺口按 PNG 实测（上下约 1/8 高、左右约 1/4 宽）', () => {
    // 常量不是拍脑袋的：把四张图的 alpha 包围盒量一遍，和 `TERRITORY_CLOUD_VARIANT_CULL_EDGE`
    // 对齐。美术重导（削得更深 / 更浅）时这条会红 —— 那正是要重新算"换哪张更划算"的时候。
    const dir = 'assets/resources/image/territory/cloud/';
    const box = (name: string) => {
        const { width, height, pixels } = decodePngRgba(dir + name);
        let left = width;
        let right = -1;
        let top = height;
        let bottom = -1;
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
                if (pixels[(y * width + x) * 4 + 3] <= 40) continue;
                if (x < left) left = x;
                if (x > right) right = x;
                if (y < top) top = y;
                if (y > bottom) bottom = y;
            }
        }
        return { left, right, top, bottom };
    };
    // 云体画布恒 200×120、满幅参考边是 0 / 199（`cloud_body_0` 自己的左边有一像素抗锯齿，
    // 不能拿它的 bbox 当基准，否则会量出 50 而不是 51）。
    const edge = TERRITORY_CLOUD_VARIANT_CULL_EDGE;
    assert.equal(edge[1].side, 'top');
    assert.equal(edge[1].thickness, box('cloud_body_1.png').top - 0, '缺上 = 顶部空掉的行数');
    assert.equal(edge[2].side, 'bottom');
    assert.equal(edge[2].thickness, 119 - box('cloud_body_2.png').bottom, '缺下 = 底部空掉的行数');
    assert.equal(edge[3].side, 'left');
    assert.equal(edge[3].thickness, box('cloud_body_3.png').left - 0, '缺左 = 左侧空掉的列数');
    assert.equal(edge[4].side, 'right');
    assert.equal(edge[4].thickness, 199 - box('cloud_body_4.png').right, '缺右 = 右侧空掉的列数');
    // 四个方向削得**不一样多**，这才需要"按能露出多少挑"，而不是"按方位挑"。
    assert.ok(edge[3].thickness > edge[1].thickness * 2, '左右削的是上下的 3 倍多');
    assert.ok(edge[4].thickness > edge[2].thickness * 2);
});

test('云块让位：压在右下角 ⇒ 换削得多的那张，不是方位兜底的 1', () => {
    // 2026-12-04 第 116 批用户截图：整朵云骑在地块**右下**。方位口径算出来是「下」⇒
    // `cloud_idle_1`（只削 16 行），地块照旧被压着一大片；同一条边距下缺左 / 缺右各削
    // 51 / 53 列，露出来的地块是前者的三倍 ⇒ 改按"换完以后压住的地块最少"挑。
    for (const [dx, dy] of [[55, -45], [45, -50], [60, -40], [70, -35]]) {
        assert.equal(blockVariantAt(dx, dy), 3,
            `云在右下 (${dx}, ${dy}) 应变 cloud_idle_3（缺左，横向让开一整条）`);
    }
    // 松一点也成立：只偏右下一点点时，仍按"下"削（兜底不变，形状更自然）。
    assert.equal(blockVariantAt(0, -55), 1, '正下方仍是缺上');
    // 换向要过 `TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO`：云把地块整块包住时，
    // 削哪条边都只露十几像素 ⇒ 保留方位兜底（判上 = 2），别把云横着切一半。
    assert.ok(TERRITORY_CLOUD_VARIANT_SWITCH_MIN_RATIO === 0.15);
    assert.equal(blockVariantAt(0, 0), 2, '几乎整块包住 ⇒ 不改方向');
});

test('云块让位：多侧并列按 上 → 右 → 下 → 左', () => {
    // 选边就是按这张表扫的（严格大于才换边）⇒ 表本身也得钉住。
    assert.deepEqual([...cloud.TERRITORY_CLOUD_COVER_SIDE_PRIORITY], ['top', 'right', 'bottom', 'left']);
    // 云正对地块中心 ⇒ 上下左右四块面积相等 ⇒ 判**上**（= 2）。
    assert.equal(blockVariantAt(0, 0), 2, '四向并列要判上');
    // 只往上偏一点 ⇒ 仍是上。
    assert.equal(blockVariantAt(0, 6), 2);
    // 往右偏（左下两块基本不沾）⇒ 右。
    assert.equal(blockVariantAt(96, 0), 3);
});

test('云块让位：门槛是地块面积的 25%（含等于，2026-12-04 从 50% 降下来）', () => {
    // 云 200×120，地块 123×90（`HEX_GRID_FACE_*`）⇒ 纵向重叠高 = 105 − |dy|，
    // 25% = 22.5px ⇒ 分界在 |dy| = 82.5（旧门槛 50% 的分界是 dy = 60 = 云下沿压到地块中心线）。
    assert.ok(cloud.TERRITORY_CLOUD_BLOCK_COVER_RATIO === 0.25, '门槛常量就是 0.25');
    assert.equal(blockVariantAt(0, 83), 0, '盖住 24.4% 不换（再压深一点才让位）');
    assert.equal(blockVariantAt(0, 82), 2, '盖住 25.6% 要换');
    // 横向同一条算式：重叠宽 = 161.5 − |dx| ⇒ 分界在 130.75。
    assert.equal(blockVariantAt(131, 0), 0, '横向盖住 24.8% 不换');
    assert.equal(blockVariantAt(130, 0), 3, '横向盖住 25.6% 要换');
    // 旧门槛那一档（云的下沿正好压到地块中心线 = 50%）现在当然还是"要换"：
    // 降低门槛只放行更多朵，不许把原来的判定弄丢。
    assert.equal(blockVariantAt(0, 60), 2, '正好 50% 仍然要换');
    assert.equal(blockVariantAt(0, 61), 2, '略少于 50% 现在也换（这就是本次要修的那一档）');
    // 真的够不着 ⇒ 一朵都不动（别把"擦一下角"也算成让位）。
    assert.equal(blockVariantAt(0, 300), 0);
    assert.equal(blockVariantAt(300, 0), 0);
});

test('云块让位：没有已解锁格 ⇒ 一朵都不换；铺法每朵的 variant 都在 0..4', () => {
    const points = gridPoints(6, 6);
    const none = cloud.territoryCloudSlots(points, new Set());
    assert.ok(none.length > 0);
    assert.ok(none.every((slot) => slot.variant === 0), '一格都没解锁 ⇒ 没有让位可言');

    const half = new Set(Array.from({ length: 18 }, (_, index) => index));
    const slots = cloud.territoryCloudSlots(points, half);
    for (const slot of slots) {
        assert.ok(Number.isInteger(slot.variant) && slot.variant >= 0
            && slot.variant < cloud.TERRITORY_CLOUD_BLOCK_VARIANTS, `variant=${slot.variant} 越界`);
    }
    assert.ok(slots.some((slot) => slot.variant > 0), '解锁了半边却一朵都不让位 ⇒ 判据没接上');
});

test('云块让位：预告 footprint 的已解锁格（画成地块却不在云格里）也要参与判定', () => {
    // `chapter_02` 起「预告关卡」披露的是整关 footprint：这些格 `paintHexes` 会画成地块，
    // 但**不在** `cloudCells` 里。只按云格算，那半张图的云会一片都不让位。
    const all = gridPoints(6, 6);
    const footprintId = 14;
    const points = new Map(all);
    points.delete(footprintId);
    const revealed = new Set([footprintId]);
    const blind = cloud.territoryCloudSlots(points, revealed, 1, [], null);
    assert.ok(blind.every((slot) => slot.variant === 0), '不知道那块地 ⇒ 无从判断（退回云格口径）');
    const aware = cloud.territoryCloudSlots(points, revealed, 1, [], all);
    assert.ok(aware.some((slot) => slot.variant > 0), '注入全量格网后必须判得出来');
    // 云朵数量不该因为多传一份格网而变（那份只参与"换不换图"）。
    assert.equal(aware.length, blind.length, '全量格网只影响 variant，不许改动铺法');
});

// ============================================================
// 2026-12-11：预告格上的云「整朵让开」（外观 = 已解锁区）
// ============================================================
//
// 用户口径：「展示关卡预告时，就不要遮挡的云层（云层展示和已解锁相同）」。
// 已解锁格只用 KISS 卡"云体边缘别压进格心太深"——云块 200×120 比格面 123×90 大一圈，
// 所以地形露出来之后外圈那层云仍然贴着边缘，镜头里读成"这一片还在雾里"。
// 预告格改成 `TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX`（= 地块轮廓外扩 15px）硬判据：
// 云块矩形一碰这个框，这一朵**整朵不铺**（不是换变体图）。

/** 一片云块矩形与某格「格面矩形」的最小间隙（负数 = 压进去了）。 */
function previewGap(
    slot: { x: number; y: number },
    cell: { x: number; y: number },
    scale = 1,
): number {
    const halfW = (TERRITORY_CLOUD_BODY_WIDTH * scale) / 2;
    const halfH = (TERRITORY_CLOUD_BODY_HEIGHT * scale) / 2;
    // 落点 `y` 是**节点位置**（已减掉美术重心偏移），比较要用视觉中心。
    const artY = slot.y - cloud.territoryCloudArtOffsetY(scale);
    const dx = Math.abs(slot.x - cell.x) - (halfW + gridLayout.HEX_GRID_FACE_WIDTH / 2);
    const dy = Math.abs(artY - cell.y) - (halfH + gridLayout.HEX_GRID_FACE_HEIGHT / 2);
    return Math.max(dx, dy);
}

test('预告格：云整朵让开，格面外扩 15px 内一朵都不铺（比已解锁格更干净）', () => {
    const points = gridPoints(6, 6);
    const revealed = new Set([14]);
    const cell = points.get(14)!;
    const center = { x: cell.x, y: cell.y + gridLayout.HEX_GRID_CONTENT_LIFT };

    const plain = cloud.territoryCloudSlots(points, revealed, 1);
    const preview = cloud.territoryCloudSlots(points, revealed, 1, [], null, new Set([14]));

    assert.ok(preview.length < plain.length, '预告格必须比「已解锁格」少铺几朵（否则这条判据没接上）');
    // 已解锁口径：允许贴着（间隙可以小于 15，甚至负数 = 压进格面）。
    assert.ok(plain.some((slot) => previewGap(slot, center) < cloud.TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX),
        '已解锁格本来就是「云可以压边」的口径，这条是下面那条的对照');
    // 预告口径：一朵都不许碰「格面 + 15px」。
    for (const slot of preview) {
        assert.ok(previewGap(slot, center) >= cloud.TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX - 1e-6,
            `预告格 14 上还有一朵云贴着（gap=${previewGap(slot, center).toFixed(1)}）`);
    }
});

test('预告格：不传 / 空集合 ⇒ 与旧铺法**逐朵相同**（老章节零影响）', () => {
    const points = gridPoints(6, 6);
    const revealed = new Set([5, 6, 14]);
    const base = cloud.territoryCloudSlots(points, revealed, 1, [], null);
    assert.deepEqual(cloud.territoryCloudSlots(points, revealed, 1, [], null, new Set()), base);
    assert.deepEqual(cloud.territoryCloudSlots(points, revealed, 1, [], null, null), base);
});

test('预告格：不在云格里的格也要让（`chapter_02` 起 footprint 格只有全量格网才有坐标）', () => {
    const all = gridPoints(6, 6);
    const anchors = new Map(all);
    anchors.delete(14);
    const revealed = new Set([14]);
    const center = { x: all.get(14)!.x, y: all.get(14)!.y + gridLayout.HEX_GRID_CONTENT_LIFT };
    // 只给云格 ⇒ 不知道 14 在哪，让不开（等于退回旧口径）。
    const blind = cloud.territoryCloudSlots(anchors, revealed, 1, [], null, new Set([14]));
    // 给全量格网 ⇒ 判得出来。
    const aware = cloud.territoryCloudSlots(anchors, revealed, 1, [], all, new Set([14]));
    assert.ok(blind.length > aware.length, '注入全量格网后必须能让开（否则"预告 footprint 格"照旧被糊住）');
    for (const slot of aware) {
        assert.ok(previewGap(slot, center) >= cloud.TERRITORY_CLOUD_PREVIEW_KEEP_OUT_PX - 1e-6,
            '预告格 14 上还有一朵云贴着');
    }
});

test('预告格：集合只在**成员变了**才重铺（`renderMap` 每秒都调，不许每次重算）', () => {
    const source = read('assets/script/app/territory/view/TerritoryCloudView.ts');
    assert.match(source, /private syncPreviewCells\(/,
        '预告集合要有自己的同步入口（否则每帧都要重铺 170 朵云）');
    assert.match(source, /if \(sameSet\(next, this\.previewIds\)\) return;/,
        '同一份预告集合必须早退');
    assert.match(source, /this\.keepOutPoints,\s*\n\s*\/\/ 预告格[\s\S]{0,120}this\.previewIds\);/,
        '铺法要把预告集合交给 `territoryCloudSlots`');
    const mapView = read('assets/script/app/territory/view/TerritoryMapView.ts');
    assert.match(mapView, /this\.resolvePreviewCellSet\(input\)\);/,
        '地图视图要把 `input.previewCells` 送给云层');
});

test('云块让位：体与影**同下标**换图（云体+影子拆成两层，不靠收影子）', () => {
    const mod = viewModule();
    const mapLayer = new NodeStub('MapLayer');
    const gridLayer = new NodeStub('GridLayer');
    gridLayer.setParent(mapLayer);
    const root = cloudRoot(mapLayer);
    const view = new mod.TerritoryCloudView();
    view.bind(root, null, itemPrefabStub);
    view.setFrames(blockFrames());

    const rows = 4;
    const columns = 4;
    const list: { cellId: number; x: number; y: number }[] = [];
    const points = new Map<number, { x: number; y: number }>();
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const cellId = row * columns + column;
            const point = gridLayout.hexGridViewPoint(row, column, rows, columns);
            list.push({ cellId, x: point.x, y: point.y });
            points.set(cellId, { x: point.x, y: point.y });
        }
    }
    view.setKeepOutPoints(points);
    view.sync(list, new Set([5]));

    const slots = view.slots as { variant: number }[];
    const swapped = slots.findIndex((slot) => slot.variant > 0);
    assert.ok(swapped >= 0, '这一版铺法下前沿该有云压住已解锁格（否则下面几条都在验空气）');
    assert.equal(frameName(view.fillSprites[swapped]), `cloud_body_${slots[swapped].variant}`,
        '云体必须换成**对应下标**那张（不是随手一张）');
    assert.equal(frameName(view.fillShadowSprites[swapped]), `cloud_shadow_${slots[swapped].variant}`,
        '影子必须与云体**同下标配对**（五张影子的缺口各不相同）');
    assert.equal(view.fillShadowSprites[swapped].node.active, true,
        '拆成两层之后影子必须照常画（不再靠"收起来"躲双层影）');

    const plain = slots.findIndex((slot) => slot.variant === 0);
    assert.ok(plain >= 0);
    assert.equal(frameName(view.fillSprites[plain]), 'cloud_body_0', '没压住地块的仍是完整云体');
    assert.equal(frameName(view.fillShadowSprites[plain]), 'cloud_shadow_0', '完整云体配完整影子');

    // 缺图降级：美术没给变体那几张 ⇒ 静默退回完整云体 + 完整影子（不许留空帧）。
    view.setFrames(cloudFrames());
    assert.equal(frameName(view.fillSprites[swapped]), 'cloud_body_0', '缺变体图要退回 cloud_body_0');
    assert.equal(frameName(view.fillShadowSprites[swapped]), 'cloud_shadow_0', '影子也退回完整的');
});

test('P0-2 云块差量同步：解锁一格只增删相关朵，未变的复用同一节点', () => {
    const { view } = stage();
    const list = cells(6);
    view.setKeepOutPoints(cloudGrid(list));
    view.sync(list, new Set());
    const before = new Map(view.fillItems);
    assert.ok(before.size > 0, '全未解锁时必须有云块');

    view.sync(list, new Set([2]));
    let reused = 0;
    for (const [key, item] of before) {
        const now = view.fillItems.get(key);
        if (now?.body === item.body) reused += 1;
    }
    assert.ok(reused > 0, '未变的 key 必须复用原节点（差量同步，不是全量重建）');
    // 整层复位 ⇒ 所有云块回池，且池节点离开绘制层。
    view.reset();
    assert.ok(view.itemPool.length > 0, '复位后云块要回池');
    assert.equal((view.poolRoot as NodeStub).children.length, view.itemPool.length,
        '池节点必须离开绘制层（否则各层 children 数量失真）');
});

test('P1-2 炸开环池化：连续两次消散复用演员，炸开层散完不残留', () => {
    const { view } = stage();
    const list = cells(4);
    view.setKeepOutPoints(cloudGrid(list));
    view.sync(list, new Set());
    view.sync(list, new Set([0]));
    const burstLayer = view.burstLayerNode!;
    const first = [
        findNode(view.dissolveLayerNode, 'Cloud_0'),
        findNode(view.dissolveLayerNode!.getChildByName('CloudShadow'), 'CloudShadow_0'),
        findNode(burstLayer, 'CloudBurst_0'),
        findNode(burstLayer!.getChildByName('CloudBurstShadow'), 'CloudBurstShadow_0'),
    ].filter((node): node is NodeStub => !!node);
    assert.equal(first.length, 4, '消散起手 = 云体 + 影子 + 环 + 环影');
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS);
    assert.equal(view.dissolvingCount, 0);
    assert.equal(findNode(burstLayer, 'CloudBurst_0'), null, '炸开环散完必须离开炸开层（回池）');
    assert.equal(findNode(burstLayer.getChildByName('CloudBurstShadow'), 'CloudBurstShadow_0'), null,
        '环影也要离开炸开层');

    const poolBefore = view.itemPool.length;
    assert.equal(poolBefore, 4, '一次消散的四个演员都回池');
    // 直接起第二条轨道（不经过 sync，避免云块差量同步先消费池里的节点）。
    view.startDissolve(1, list[1]);
    const secondBurst = findNode(burstLayer, 'CloudBurst_1');
    assert.ok(secondBurst, '第二次消散也要有环');
    assert.ok(first.includes(secondBurst!), '第二个环必须复用池里的演员，不许现建新节点');
    assert.equal(view.itemPool.length, poolBefore - 4, '四个演员全部从池里取');
    view.step(TERRITORY_CLOUD_DISSOLVE_SECONDS);
    assert.equal(findNode(burstLayer, 'CloudBurst_1'), null);
});

test('兜底：prefab 丢云根 / item prefab 时，按静态层同结构补层且云块仍能画', () => {
    const mod = viewModule();
    const page = new NodeStub('MainTerritoryMap');
    const viewport = new NodeStub('MapViewport');
    viewport.setParent(page);
    const mapLayer = new NodeStub('MapLayer');
    mapLayer.setParent(viewport);
    const gridLayer = new NodeStub('GridLayer');
    gridLayer.setParent(mapLayer);
    const icons = new NodeStub('StationIconLayer');
    icons.setParent(mapLayer);

    const view = new mod.TerritoryCloudView();
    const fallback = view.createFallbackLayer(mapLayer, page, null);
    assert.ok(fallback.root?.isValid, '必须补出 TerritoryCloudRoot');
    assert.ok(fallback.pocket?.isValid, '必须补出 TerritoryCloudPocket');
    assert.deepEqual(
        fallback.root.children.map((node: NodeStub) => node.name),
        ['CloudShadow', 'CloudKeepOut', 'CloudFillLayer', 'CloudBurstLayer', 'CloudDissolveLayer', 'CloudPool'],
        '兜底层序必须与 prefab 一致',
    );
    assert.equal(
        mapLayer.children.indexOf(fallback.root),
        mapLayer.children.indexOf(icons) + 1,
        '云根必须压在 StationIconLayer 之上',
    );
    assert.equal(page.children.indexOf(fallback.pocket!), page.children.length - 1, '云洞层必须排页面根最后');
    const keepOutMask = fallback.root.getChildByName('CloudKeepOut')!.getComponent(MaskStub) as MaskStub;
    assert.equal((keepOutMask as unknown as { _type: number })._type, MaskStub.Type.GRAPHICS_STENCIL,
        '挡云必须是 GRAPHICS_STENCIL');
    assert.equal((keepOutMask as unknown as { _inverted: boolean })._inverted, true, '兜底 Mask 必须是反向');

    // item prefab 也丢 ⇒ `bind` 传 null，云块走运行时兜底节点，不能整层空白。
    view.bind(fallback.root, fallback.pocket, null);
    view.setFrames(cloudFrames());
    const list = cells(3);
    view.setKeepOutPoints(cloudGrid(list));
    view.sync(list, new Set());
    assert.ok(view.fillSprites.length > 0, 'item prefab 丢失也要有云块');
    assert.ok(view.fillSprites[0]?.node?.isValid, '兜底云块节点必须有效');
});
