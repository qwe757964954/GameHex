/**
 * 云海（2026-12-15 重构版）的单测。
 *
 * 这一套测的是**纯逻辑**：迷雾场（`model/TerritoryCloudFogField`）+ 保留下来的演出时间轴
 * （`view/TerritoryCloud`）。旧的几何拼接（平铺 / 贴边 / 面积积分 / 挡云多边形）整条下线，
 * 对应的用例一并删除；末尾「下线契约」几条专门防它被抄回来。
 *
 * 视图层（`TerritoryCloudView`）只做静态契约断言：它要 `cc`，不能在这里 new。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildHexGridLayout, HEX_GRID_CONTENT_LIFT, hexGridViewPoint } from '../assets/script/core/hex/HexGridLayout';
import { FakeColor, makeStationView } from './helpers/territory-station-fixtures';
import { territoryBuildingHeightFit } from '../assets/script/app/territory/model/TerritoryBuildingVariant';
import { territoryBuildingLift } from '../assets/script/app/territory/model/TerritoryBuildingLift';
import {
    TERRITORY_CLOUD_MASK_SIZE,
    TerritoryCloudFogField,
    territoryCloudNoisePixels,
} from '../assets/script/app/territory/model/TerritoryCloudFogField';
import {
    TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y,
    TERRITORY_CLOUD_DOLLY_FADE_SECONDS,
    TERRITORY_CLOUD_DOLLY_FIT_MARGIN,
    TERRITORY_CLOUD_DOLLY_IN_SECONDS,
    TERRITORY_CLOUD_DOLLY_OUT_SECONDS,
    TerritoryCloudClearAction,
    territoryCloudCells,
    territoryCloudClearAction,
    territoryCloudDissolveFrame,
    territoryCloudDollyFadeDue,
    territoryCloudDollyFitScale,
    territoryCloudDollyTotalSeconds,
    territoryCloudDollyZoom,
    type ITerritoryCloudCell,
} from '../assets/script/app/territory/view/TerritoryCloud';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

/** 造一张 rows×columns 的格（坐标与地图视图同口径）。 */
function makeCells(rows: number, columns: number): ITerritoryCloudCell[] {
    const cells: ITerritoryCloudCell[] = [];
    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const point = hexGridViewPoint(row, column, rows, columns);
            cells.push({ cellId: row * columns + column, x: point.x, y: point.y });
        }
    }
    return cells;
}

/** 烘一帧（`sync` 之后必须 `step` 才会写真值）。 */
function bake(
    field: TerritoryCloudFogField,
    cells: readonly ITerritoryCloudCell[],
    revealed: ReadonlySet<number>,
    preview: ReadonlySet<number> | null = null,
    allPoints: ReadonlyMap<number, { x: number; y: number }> | null = null,
    instant = true,
): ITerritoryCloudCell[] {
    const unlocked = field.sync(cells, revealed, preview, allPoints, instant);
    field.step(0);
    return unlocked;
}

// ── 迷雾场 ──

test('迷雾场：未解锁格沉积、已解锁格挖空、纯海面与预告格为 0', () => {
    const cells = makeCells(9, 9);
    const centerId = Math.floor(cells.length / 2);
    const previewId = centerId + 1;
    const revealed = new Set<number>([centerId]);
    const preview = new Set<number>([previewId]);
    const field = new TerritoryCloudFogField(256);
    bake(field, cells, revealed, preview);

    const center = cells.find((cell) => cell.cellId === centerId)!;
    const previewCell = cells.find((cell) => cell.cellId === previewId)!;
    const locked = cells.find((cell) => !revealed.has(cell.cellId)
        && !preview.has(cell.cellId) && cell.cellId !== previewId)!;

    assert.ok(field.densityAt(center.x, center.y) < 0.12, '已解锁格必须挖空');
    assert.ok(field.densityAt(previewCell.x, previewCell.y) < 0.12, '预告格必须和已解锁格一样干净');
    assert.ok(field.densityAt(locked.x, locked.y) > 0.7, '未解锁格要被雾盖住');

    // 纯海面：远离所有格、但仍在包围盒内（外扩留白里）—— 必须为 0，否则就是"孤立海面云"。
    const bounds = field.bounds;
    assert.equal(field.densityAt(bounds.minX + 4, bounds.centerY), 0, '包围盒外圈的海面不许长云');
});

test('警示牌高出格面时云岸与投影绕开牌面，建筑撤下后恢复原轮廓', () => {
    const { view } = makeStationView();
    const content = {
        site: {}, caption: '', badge: '', interactive: false, tint: new FakeColor(255, 255, 255, 255),
        icon: { originalSize: { width: 128, height: 128 }, rect: { width: 63, height: 95 }, offset: { x: 0.5, y: -0.5 } },
        iconScale: 1.1, iconHeightFit: territoryBuildingHeightFit(69004), iconLift: territoryBuildingLift(69004),
    };
    view.render(content);
    const icon = view.cloudIconBounds;
    assert.ok(icon);
    assert.ok(Math.abs(icon.y + icon.halfHeight - 61.2) < 0.01);
    const cells = makeCells(7, 7);
    const center = cells[24];
    const revealed = new Set([center.cellId]);
    const field = new TerritoryCloudFogField();
    bake(field, cells, revealed);
    const baseline = field.rgba.slice();
    const y = center.y + HEX_GRID_CONTENT_LIFT + icon.y + icon.halfHeight;
    assert.ok(field.densityAt(center.x, y) > 0.5, '原来的地块留空不足以覆盖牌面');
    const icons = new Map([[center.cellId, icon]]);
    assert.deepEqual(field.sync(cells, revealed, null, null, false, icons), []);
    assert.ok(field.step(0));
    for (const dx of [-icon.halfWidth, 0, icon.halfWidth]) {
        assert.ok(field.densityAt(center.x + dx, y) < 0.2);
    }
    assert.ok(field.densityAt(center.x, y + 30) > 0.7, '上方未解锁格仍须遮住');
    assert.ok(field.rgba.some((v, i) => i % 4 === 3 && v === 0), '投影避让区必须写入 A');
    view.render(content);
    assert.equal(view.cloudIconBounds, icon);
    field.sync(cells, revealed, null, null, false, icons);
    assert.equal(field.step(0), false);
    view.render({ ...content, icon: null });
    assert.equal(view.cloudIconBounds, null);
    field.sync(cells, revealed, null, null, false);
    assert.ok(field.step(0));
    assert.deepEqual(field.rgba, baseline);
});

test('迷雾场：单格解锁是 quartOut 平滑退散（0.36s），静止后不再重烘', () => {
    const cells = makeCells(7, 7);
    const centerId = Math.floor(cells.length / 2);
    const center = cells.find((cell) => cell.cellId === centerId)!;
    const field = new TerritoryCloudFogField(256);
    bake(field, cells, new Set<number>(), null, null, true);
    const before = field.densityAt(center.x, center.y);
    assert.ok(before > 0.7);

    // 解锁：不是瞬间归零，而是按 0.36s + quartOut（快开缓收）退散。
    field.sync(cells, new Set<number>([centerId]), null, null, false);
    field.step(0.05);
    const early = field.densityAt(center.x, center.y);
    assert.ok(early < before * 0.72, 'quartOut 起手要快：0.05s 就该裂开近一半（线性只有 14%）');
    field.step(0.05);
    const mid = field.densityAt(center.x, center.y);
    assert.ok(mid < early, '继续退散');
    assert.ok(mid > 0.05, '0.1s 时不该已经散尽');

    let last = mid;
    for (let index = 0; index < 20; index += 1) {
        field.step(0.05);
        const next = field.densityAt(center.x, center.y);
        assert.ok(next <= last + 1e-6, '密度必须单调不增');
        last = next;
    }
    assert.ok(last < 0.05, '0.36s 之后挖空完成');
    assert.equal(field.step(0.016), false, '不再有过渡时不许重烘（每帧都烘会白烧 CPU）');
    assert.equal(TERRITORY_CLOUD_MASK_SIZE, 256);
});

test('迷雾场：包围盒按格位外扩 180px，换章只报一次变化', () => {
    const cells = makeCells(5, 5);
    const field = new TerritoryCloudFogField(128);
    bake(field, cells, new Set<number>());
    const bounds = field.bounds;
    const minX = Math.min(...cells.map((cell) => cell.x));
    const maxX = Math.max(...cells.map((cell) => cell.x));
    assert.ok(bounds.minX <= minX - 179 && bounds.minX >= minX - 181);
    assert.ok(bounds.maxX >= maxX + 179 && bounds.maxX <= maxX + 181);
    assert.equal(bounds.width, bounds.maxX - bounds.minX);
    assert.equal(bounds.centerX, (bounds.minX + bounds.maxX) / 2);

    field.consumeBoundsDirty();
    assert.equal(field.consumeBoundsDirty(), false, '同一套格位不该反复要求重排 Sprite');
});

test('迷雾场：G 通道 = 到中心的归一化距离（通关波浪散雾的相位）', () => {
    const cells = makeCells(9, 9);
    const field = new TerritoryCloudFogField(128);
    bake(field, cells, new Set<number>());
    const size = field.size;
    const centerIndex = ((size >> 1) * size + (size >> 1)) * 4 + 1;
    const cornerIndex = 0 * size * 4 + 1;
    assert.ok(field.rgba[centerIndex] < 40, '中心附近几乎为 0');
    assert.ok(field.rgba[cornerIndex] > 200, '四角接近 255');
    // 对角对称（距离场只跟半径有关）。
    const left = field.rgba[0 * size * 4 + 1];
    const right = field.rgba[((size - 1) * size + (size - 1)) * 4 + 1];
    assert.equal(left, right, '对角读数一致');
});

test('噪点：确定性、值域合理、三个通道均四边无缝', () => {
    const size = 128;
    const first = territoryCloudNoisePixels(size);
    const again = territoryCloudNoisePixels(size);
    assert.deepEqual(first, again, '同一份输入必须完全一致（用例才能钉住它）');
    assert.equal(first.length, size * size * 4);

    let min = 255;
    let max = 0;
    for (let index = 0; index < first.length; index += 4) {
        assert.equal(first[index + 3], 255, 'alpha 恒 255');
        const value = first[index];
        if (value < min) min = value;
        if (value > max) max = value;
    }
    assert.ok(max - min > 120, '噪点不能是一片死白');

    // 云岸高度和内部受光都要有足够的动态范围，才能分出明暗。
    for (const [channel, label] of [[0, '底层云团 R'], [1, '顶层云团 G']] as const) {
        const values: number[] = [];
        for (let index = channel; index < first.length; index += 4) values.push(first[index]);
        values.sort((a, b) => a - b);
        const low = values[Math.floor(values.length * 0.1)];
        const high = values[Math.floor(values.length * 0.9)];
        assert.ok(high - low > 85, `${label} 的 p90-p10 只有 ${high - low}，分布太扁会让着色阈值失效`);
    }
    // B 是低频起伏（4+8 频 Value），只用来调制卷浪厚度，允许窄一些但不能是死值。
    {
        const values: number[] = [];
        for (let index = 2; index < first.length; index += 4) values.push(first[index]);
        values.sort((a, b) => a - b);
        assert.ok(values[Math.floor(values.length * 0.9)] - values[Math.floor(values.length * 0.1)] > 60,
            '低频起伏通道对比度太低，卷浪厚度会变成一条死纹');
    }

    // 两个方向都检查，尤其是 G 在纵向跨周期时，前后云朵的遮挡顺序不能反转。
    for (const channel of [0, 1, 2]) {
        for (const horizontal of [true, false]) {
            const step = horizontal ? 4 : size * 4;
            const stride = horizontal ? size * 4 : 4;
            const lineDiff = (a: number, b: number): number => {
                let sum = 0;
                for (let i = 0; i < size; i += 1) {
                    const base = channel + i * stride;
                    sum += Math.abs(first[base + a * step] - first[base + b * step]);
                }
                return sum;
            };
            let maxDiff = 0;
            for (let i = 1; i < size; i += 1) {
                maxDiff = Math.max(maxDiff, lineDiff(i - 1, i));
            }
            assert.ok(lineDiff(size - 1, 0) <= maxDiff * 1.5,
                `通道 ${channel} 的${horizontal ? '左右' : '上下'}边界出现接缝`);
        }
    }
});

test('迷雾场：单格解锁时 B 通道亮起裂口热度，退散结束必须归零', () => {
    const cells = makeCells(7, 7);
    const centerId = Math.floor(cells.length / 2);
    const center = cells.find((cell) => cell.cellId === centerId)!;
    const field = new TerritoryCloudFogField(256);
    bake(field, cells, new Set<number>(), null, null, true);
    assert.equal(field.heatAt(center.x, center.y), 0, '没在解锁时热度必须是 0');

    field.sync(cells, new Set<number>([centerId]), null, null, false);
    field.step(0.12);
    const heat = field.heatAt(center.x, center.y);
    assert.ok(heat > 0.2, `解锁中途要有裂口热度（钟形曲线，实测 ${heat.toFixed(2)}）`);

    for (let index = 0; index < 20; index += 1) field.step(0.05);
    assert.ok(field.heatAt(center.x, center.y) < 0.02, '退散结束后热度必须收干净，否则裂口会一直发白');
});

// ── 保留的演出时间轴 ──

test('炸开环：0.75s 由小扩到大再散尽，帧号按进度均分', () => {
    assert.equal(territoryCloudDissolveFrame(0, 2)?.burstIndex, 0);
    const start = territoryCloudDissolveFrame(0, 2)!;
    const middle = territoryCloudDissolveFrame(0.375, 2)!;
    const late = territoryCloudDissolveFrame(0.72, 2)!;
    assert.ok(start.burstScale < middle.burstScale && middle.burstScale < late.burstScale);
    assert.equal(middle.burstIndex, 1);
    assert.ok(late.burstOpacity < 0.2, '收尾时环几乎散尽');
    assert.equal(territoryCloudDissolveFrame(0.75, 2), null, '到点必须给 null（视图据此收演员）');
    assert.equal(territoryCloudDissolveFrame(0.1, 0), null, '没有帧就不播');
    assert.ok(TERRITORY_CLOUD_DISSOLVE_BURST_ANCHOR_Y > 0);
});

test('散场镜头：拉远 1.1s → 淡出 2s → 拉回 0.7s，总计 3.8s', () => {
    assert.equal(TERRITORY_CLOUD_DOLLY_OUT_SECONDS, 1.1);
    assert.equal(TERRITORY_CLOUD_DOLLY_FADE_SECONDS, 2);
    assert.equal(TERRITORY_CLOUD_DOLLY_IN_SECONDS, 0.7);
    assert.ok(Math.abs(territoryCloudDollyTotalSeconds() - 3.8) < 1e-9);

    assert.equal(territoryCloudDollyZoom(-1), 0);
    assert.equal(territoryCloudDollyZoom(0), 0);
    assert.equal(territoryCloudDollyZoom(1.1), 1, '拉远到位就该是 1');
    assert.equal(territoryCloudDollyZoom(2.2), 1, '淡出段保持整张图入画');
    assert.ok(territoryCloudDollyZoom(3.5) < 0.2, '拉回段要收回去');
    assert.equal(territoryCloudDollyZoom(3.8), 0, '收工必须精确回 0');
    assert.equal(territoryCloudDollyZoom(Number.NaN), 0);

    assert.equal(territoryCloudDollyFadeDue(1.09), false, '早一帧都不许起淡');
    assert.equal(territoryCloudDollyFadeDue(1.1), true);
});

test('「整张图入画」倍率：只缩不放、脏值退回 1', () => {
    const fit = territoryCloudDollyFitScale(1800, 1700, 1280, 720);
    assert.ok(fit > 0 && fit < 1);
    assert.ok(Math.abs(fit
        - Math.min(1280 / (1800 + 123), 720 / (1700 + 90)) * TERRITORY_CLOUD_DOLLY_FIT_MARGIN) < 1e-9);
    assert.equal(territoryCloudDollyFitScale(100, 100, 4000, 4000), 1, '本来就装得下 ⇒ 不放大');
    assert.equal(territoryCloudDollyFitScale(Number.NaN, 100, 100, 100), 1);
    assert.equal(territoryCloudDollyFitScale(0, 100, 100, 100), 1);
});

test('通关这一拍：该演 / 该直接收 / 不用管', () => {
    assert.equal(territoryCloudClearAction(false, true, false), TerritoryCloudClearAction.None);
    assert.equal(territoryCloudClearAction(true, true, false), TerritoryCloudClearAction.Animate);
    assert.equal(territoryCloudClearAction(true, false, false), TerritoryCloudClearAction.Instant);
    assert.equal(territoryCloudClearAction(true, true, true), TerritoryCloudClearAction.None,
        '已经在演 / 已经收掉就不许重开一条时间轴');
});

test('territoryCloudCells：只收 sites + candidateCells + 起始格，去重且按格号排序', () => {
    const layout = buildHexGridLayout(6, 6);
    const map = {
        sites: [{ cellId: 7 }, { cellId: 8 }],
        randomSites: { candidateCells: [8, 9] },
        startCellId: 8,
    };
    const cells = territoryCloudCells(map as never, layout.points);
    assert.deepEqual(cells.map((cell) => cell.cellId), [7, 8, 9]);
    assert.deepEqual(territoryCloudCells({ sites: [], startCellId: 9999 } as never, layout.points), [],
        '格心缺失 ⇒ 跳过，不崩');
});

// ── 下线契约（防止旧几何那套被抄回来） ──

test('下线：几何拼接 / 待机波动 两条旧链路已整条删除', () => {
    assert.equal(existsSync(join(ROOT, 'assets/script/app/territory/model/TerritoryCloudIdle.ts')), false,
        '`TerritoryCloudIdle` 已由 Shader 内的 `cc_time` 漂移取代');
    const cloud = read('assets/script/app/territory/view/TerritoryCloud.ts');
    for (const dead of ['territoryCloudSlots', 'territoryCloudHugSlots', 'territoryCloudPocketCells',
        'territoryCloudCover', 'territoryCloudBlockVariant', 'territoryCloudScatterSlots']) {
        assert.doesNotMatch(cloud, new RegExp(`export function ${dead}\\b`), `${dead} 不该还在`);
    }
    assert.match(cloud, /territoryCloudDissolveFrame/, '炸开环时间轴必须保留');
    assert.match(cloud, /territoryCloudDollyZoom/, '镜头散场必须保留');
});

test('effect：双 Technique（cloud-body / cloud-shadow）+ 时间漂移在 Shader 里', () => {
    const effect = read('assets/resources/shaders/territory-cloud-sea.effect');
    assert.match(effect, /- name: cloud-body/);
    assert.match(effect, /- name: cloud-shadow/);
    assert.match(effect, /cc_time/, '待机漂移靠 cc_time，不再有 CPU 波次');
    assert.match(effect, /uniform sampler2D noiseTex/);
    assert.match(effect, /cc_spriteTexture/, '形状来自迷雾场纹理');
    // 两份 Technique 的 properties 必须同名同序（材质切 technique 共用一批 uniform）
    assert.equal((effect.match(/mapParams: \{ value:/g) ?? []).length, 2, '两个 Technique 各有一份 mapParams');
});

test('方向：迷雾场行序与 Shader 的 CLOUD_V_DOWN 必须成对（v=0 在地图北侧）', () => {
    // 2026-12-16 实机录屏校准：v=0 在顶 ⇒ 缓冲第 0 行就是 maxY。
    const field = read('assets/script/app/territory/model/TerritoryCloudFogField.ts');
    assert.match(field, /const TERRITORY_CLOUD_FOG_FLIP_Y = true;/, '缓冲第 0 行必须是地图北侧');
    const effect = read('assets/resources/shaders/territory-cloud-sea.effect');
    assert.match(effect, /#define CLOUD_V_DOWN 1\b/, 'Shader 侧必须同为「v 向下增大」');
    // 方向全部以 CLOUD_DOWN_SIGN 表达。
    // 注意顶层那一条是 `+`：向南采一点，等价于把顶层轮廓往北推，云座才会露在**南沿**。
    assert.match(effect, /uv \+ breathUV \+ vec2\(0\.0, CLOUD_DOWN_SIGN \* liftUVY\)/,
        '顶层主云必须向北抬升，云座才会露在南侧');
    assert.match(effect, /frameUV \+ vec2\(0\.0, CLOUD_DOWN_SIGN \* lowerBellyDepth\)/,
        '底层云座的下沿暗部必须采在云的下方（南）');
    assert.match(effect, /frameUV \+ vec2\(0\.0, CLOUD_DOWN_SIGN \* upperLipDepth\)/,
        '顶层主云的卷浪暗唇必须采在云的下方（南）');
    assert.match(effect, /-CLOUD_DOWN_SIGN \* lightLen/,
        '顶光采样必须朝左上（北），步长按 liftPx 比例给');
    assert.match(effect, /frameUV \+ vec2\(-shadowOffsetUV\.x, -CLOUD_DOWN_SIGN \* shadowOffsetUV\.y\)/,
        '投影要回溯到云的左上方');
});

test('云海动画：motionParams 由 step 驱动，缺省回退 cc_time（不许静止）', () => {
    const view = read('assets/script/app/territory/view/TerritoryCloudView.ts');
    assert.match(view, /private animTime = 0;/, '要有独立的动画时钟');
    assert.match(view, /this\.animTime = \(this\.animTime \+ delta\) % 3600;/, '累加并取模防精度衰减');
    assert.match(view, /setProperty\('motionParams'/, '每帧要把时间下发到两份材质');
    const effect = read('assets/resources/shaders/territory-cloud-sea.effect');
    assert.match(effect, /motionParams\.x > 0\.0001 \? motionParams\.x : cc_time\.x/,
        '没传时间时必须回退引擎时间，编辑器预览里也要动');
    assert.match(effect, /evalBreeze/, '同向微风（含呼吸摆幅）是这版的动态主体');
    assert.match(effect, /windDir \* 1\.24/, '两层同向、上层 1.24 倍视差（反向漂会"沸腾"）');
    assert.match(effect, /sampleCloudDomes/, '云岸与云体受光分通道采样');
    const veil = effect.slice(effect.indexOf('float cloudVeil ('), effect.indexOf('vec4 frag ()'));
    assert.match(veil, /travel = getCloudTime\(\) \* motionParams\.y/, '云心平流必须跟随动画时钟');
    const rates = [...veil.matchAll(/p\.x - travel \* ([\d.]+)/g)].map((match) => Number(match[1]));
    assert.equal(rates.length, 2, '宽云带与细云丝都必须在移动');
    assert.ok(rates[0] > 0 && rates[1] > rates[0], '两层同向漂移，细云丝更快');
    assert.match(effect, /cloudVeil\(frameUV \* mapSize, softWave\) \* \(1\.0 - edgeRelief\)/,
        '流动云纹在云心最清晰，靠近云岸逐渐淡出');
    assert.equal((effect.match(/motionParams: \{ value:/g) ?? []).length, 2,
        '两个 Technique 各有一份 motionParams');
});

test('双层云海：云座 + 主云两层、簇式多级积云噪点、圆角六边形挖空', () => {
    const effect = read('assets/resources/shaders/territory-cloud-sea.effect');
    assert.match(effect, /float lowerAlpha/, '底层云座是有独立 alpha 的一层');
    assert.match(effect, /float upperAlpha/, '顶层主云是有独立 alpha 的一层');
    assert.match(effect, /vec3 col = mix\(lowerCol, upperCol, upperAlpha\)/, '顶层必须压在云座之上');
    // 赛璐璐清脆阶跃：窗口必须窄，放宽就会糊成"融化奶油"。
    assert.match(effect, /float ridgeShadow = smoothstep\(0\.095, 0\.140, -domeSlope\)/, '内部云脊按受光斜率分档');
    assert.match(effect, /float lightLen = max\(liftPx \* 1\.65, 15\.0\)/, '顶光步长要匹配 360px 的三瓣云丘');
    // 边缘与内部必须解耦：边缘走 R 的三级云束，内部纯走 G 的大云丘，且上层掺 15% 内部云丘对齐。
    assert.match(effect, /float edgeDome = max\(nL\.r, nU\.g \* 0\.56\)/, '边缘轮廓走 R 通道云束');
    assert.match(effect, /float billowDome = nU\.g;/, '内部层叠只走 G 通道，不被边缘小云泡切碎');
    assert.match(effect, /float upperShape = mix\(domes\.x, domes\.y, 0\.15\)/, '上下两层边缘要贴近对齐');
    assert.doesNotMatch(effect, /sparseMask/, '稀疏门控会让内部发糊，已下线');
    assert.match(effect, /float upperBottomLip/, '顶层要有卷浪暗唇');
    assert.equal((effect.match(/cloudLowerColor: \{ value:/g) ?? []).length, 2, '两个 Technique 各有一份云座暗部色');
    // 不能把迷雾采样包进 `#if USE_TEXTURE`：视图创建材质时没传这个宏，整片云会变透明。
    assert.doesNotMatch(effect, /#if USE_TEXTURE/, '迷雾采样不许依赖 USE_TEXTURE 宏');

    const field = read('assets/script/app/territory/model/TerritoryCloudFogField.ts');
    assert.match(field, /function roundedHexDist/, '挖空核必须是圆角六边形，否则单格孤立解锁会被裁成圆洞');
    assert.match(field, /function stampPuffMax/, '云泡必须走周期光栅化，硬 max 并集保留蓬松内凹折痕');
    assert.match(field, /function stampClusterBillow/, '内部云丘要整朵光栅化');
    assert.match(field, /function smoothMaxZeroSafe/, '朵内必须平滑融合，否则整朵碎裂纹');
    assert.match(field, /const EDGE_CLUSTER_COUNT = 9;/, '边缘是 9 组错位云束');
    assert.match(field, /const BILLOW_CLUSTER_COUNT = 7;/, '内部是 7 朵云丘（错落、非网格）');
    assert.match(field, /stampPuffMax\(rawR/, 'R 通道堆三级云束');
    assert.match(field, /stampClusterBillow\(rawG/, 'G 通道堆三瓣云丘');
    assert.doesNotMatch(field, /function puffDome/, '规则方格铺等大圆的旧生成器必须下线');
    assert.match(field, /\^ seed;/, 'hash01 必须把 seed 混进哈希，否则不同频段会撞同一张图');
    assert.match(read('assets/script/app/territory/view/TerritoryCloudView.ts'),
        /const CLOUD_NOISE_SIZE = 256;/, '视图要按 256 生成噪点');
});

test('销毁链路：不碰节点生命周期、只释放自建资源（防 setSharedMaterial 崩溃 / 二次销毁）', () => {
    const view = read('assets/script/app/territory/view/TerritoryCloudView.ts');
    assert.match(view, /isValid,/, '必须从 cc 引入严格判活的 isValid');
    const destroy = view.slice(view.indexOf('    destroyResources(): void {'));
    const body = destroy.slice(0, destroy.indexOf('\n    }\n'));
    assert.doesNotMatch(body, /this\.reset\(\)/, '销毁时不许走 reset（会把演员回池到已销毁节点）');
    assert.doesNotMatch(body, /recycleToPool|releaseTrack|releaseItem/, '销毁时不许走回池链路');
    assert.doesNotMatch(body, /\.node\.destroy\(\)|node\.destroy\(\)/, '节点树自己会销毁，不许再 destroy');
    assert.match(body, /detachSpriteSafely\(/, '先安全解绑，再丢引用');
    assert.match(body, /isValid\(bodyMaterial, true\)/, '材质销毁前要严格判活（幂等）');
    assert.match(body, /this\.ownsNoiseTex \? this\.noiseTex : null/, '外部传入的噪点贴图不归本类销毁');

    const item = read('assets/script/app/territory/view/TerritoryCloudItemView.ts');
    const recycle = item.slice(item.indexOf('    recycleToPool('));
    assert.match(recycle.slice(0, recycle.indexOf('\n    }\n')), /isValid\(node, true\)/,
        '回池/销毁前必须严格判活，否则 Destroying 状态的节点会被二次 destroy');
});

test('视图：投影排在建筑之前、迷雾纹理不进动态合图、不再用 Mask/Graphics', () => {
    const view = read('assets/script/app/territory/view/TerritoryCloudView.ts');
    assert.match(view, /StationIconLayer/, '投影要插在 StationIconLayer 之前');
    assert.match(view, /packable = false/, '迷雾场纹理必须关闭动态合图');
    assert.match(view, /TerritoryCloudShadow/);
    assert.doesNotMatch(view, /Mask\.Type|GRAPHICS_STENCIL|addComponent\(Mask\)/, '挡云 Mask 已删除');
    assert.doesNotMatch(view, /addComponent\(Graphics\)|new Graphics\(/, '逐格描边 Graphics 已删除');
    assert.match(view, /uploadData/, '迷雾场按帧上传');
});
