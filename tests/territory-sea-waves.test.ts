/**
 * 领地海面两层波光（`model/TerritorySeaWaves` + `view/TerritorySeaWavesView` + `shaders/sea-wave-tile`）。
 *
 * 守四件事：
 * ① 平铺倍数是「节点尺寸 ÷ 单个 tile 设计尺寸」，尺寸脏值不许把 UV 写成 0 / NaN（那层会静默消失）；
 * ② 漂移**按周期取模**：±1 个 tile 在 Repeat 贴图下逐像素等价，长时间挂机不能累积成"一格一跳"；
 * ③ 两层速度必须是**反向 + 不同周期**（错速才有视差；同向同速等于一层）；
 * ④ 波光挂成 `MapBackground` 的子节点、与底图**同尺寸**，并且 effect 走加法混合 ——
 *    挂在 `MapLayer` 会跟内容层留白偏移打架，尺寸小一圈会在滚动到边缘时露出没有波光的海。
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import {
    TERRITORY_SEA_WAVE_LAYERS,
    TERRITORY_SEA_WAVE_SPEED_SCALE,
    TERRITORY_SEA_WAVE_TILE_SCALE,
    TERRITORY_SEA_WAVE_TILE_ZOOM,
    territorySeaWaveOffset,
    territorySeaWaveOpacityRange,
    territorySeaWavePixelSpeed,
    territorySeaWaveTiling,
} from '../assets/script/app/territory/model/TerritorySeaWaves';

const VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const WAVE_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritorySeaWavesView.ts', 'utf8');
const EFFECT_PATH = 'assets/resources/shaders/sea-wave-tile.effect';
const EFFECT_SRC = existsSync(EFFECT_PATH) ? readFileSync(EFFECT_PATH, 'utf8') : '';
const ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

const LAYER_A = TERRITORY_SEA_WAVE_LAYERS[0];
const LAYER_B = TERRITORY_SEA_WAVE_LAYERS[1];

/** 一章地图 cover 后的底图尺寸（`MainTerritoryMap.prefab` 的内容层 ≈ 1724×3028）。 */
const COVER_SIZE = 3028;

test('S1 平铺倍数 = 节点边长 ÷ 单个 tile 设计尺寸', () => {
    for (const layer of TERRITORY_SEA_WAVE_LAYERS) {
        const tiling = territorySeaWaveTiling(COVER_SIZE, layer);
        assert.ok(Number.isFinite(tiling) && tiling > 0, `${layer.nodeName} 平铺倍数必须为正有限值`);
        assert.ok(Math.abs(tiling - COVER_SIZE / layer.tileSize) < 1e-9, `${layer.nodeName} 平铺倍数口径漂了`);
    }
});

test('S2 tile 边长按 720/474 换算：A ≈525（含 1.35 放大）/ B ≈146，两层不同（视差前提）', () => {
    assert.ok(Math.abs(TERRITORY_SEA_WAVE_TILE_SCALE - 720 / 474) < 1e-9);
    // 文档 §3.2 在 474 稿给的是 256 / 96；A 再乘美术放大系数（2026-12-11：先 1.5 治「太密太花」，再收到 1.35）。
    assert.ok(Math.abs(TERRITORY_SEA_WAVE_TILE_ZOOM - 1.35) < 1e-9);
    assert.ok(Math.abs(LAYER_A.tileSize - 256 * (720 / 474) * TERRITORY_SEA_WAVE_TILE_ZOOM) < 1e-9);
    assert.ok(Math.abs(LAYER_B.tileSize - 96 * (720 / 474)) < 1e-9);
    assert.ok(LAYER_A.tileSize > LAYER_B.tileSize, 'A 大波浪必须比 B 细碎波光铺得更大');
});

test('S3 尺寸脏值（0 / NaN / 负）退 1，不许把 UV 写成 0', () => {
    for (const size of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
        const tiling = territorySeaWaveTiling(size, LAYER_A);
        assert.ok(tiling > 0, `size=${size} 时平铺倍数不能是 ${tiling}`);
        assert.equal(tiling, 1);
    }
});

test('S4 漂移按周期取模：整周期回到原点，永远落在 [0,1)', () => {
    // 文档周期 A 8s（0.125 tile/s）/ B 12s（0.0833 tile/s，表里四位小数），屏幕速度 ×0.8 拉长；
    // A 的 tile 又放大 1.5 倍 ⇒ tile/s 同除，**tile 周期**再乘回 1.5。
    const aPeriod = 1 / Math.abs(LAYER_A.speedX);
    const bPeriod = 1 / Math.abs(LAYER_B.speedX);
    const expectA = 8 / TERRITORY_SEA_WAVE_SPEED_SCALE * TERRITORY_SEA_WAVE_TILE_ZOOM;
    const expectB = 12 / TERRITORY_SEA_WAVE_SPEED_SCALE;
    assert.ok(Math.abs(aPeriod - expectA) < 1e-6, `A 周期应约 ${expectA}s，实际 ${aPeriod}`);
    assert.ok(Math.abs(bPeriod - expectB) < 1e-2, `B 周期应约 ${expectB}s，实际 ${bPeriod}`);

    for (const layer of TERRITORY_SEA_WAVE_LAYERS) {
        const period = 1 / Math.abs(layer.speedX);
        const start = territorySeaWaveOffset(0, layer);
        assert.equal(start.x, 0, `${layer.nodeName} t=0 必须从 0 开始（否则首帧跳一下）`);
        assert.equal(start.y, 0);
        // 一个整周期后回到原点。浮点可能落在 0 的左侧 ⇒ wrap 到 0.9999…，两种都算"回到原点"。
        const looped = territorySeaWaveOffset(period, layer);
        const distance = Math.min(Math.abs(looped.x - start.x), Math.abs(looped.x - 1 - start.x));
        assert.ok(distance < 1e-6, `${layer.nodeName} 一个周期后 x 没有回到原点（${looped.x}）`);
        // 长时间挂机（4 小时）也必须还在 [0,1)，否则浮点累积会出现可见跳变。
        for (const t of [1, 37.5, 600, 4 * 3600]) {
            const offset = territorySeaWaveOffset(t, layer);
            assert.ok(offset.x >= 0 && offset.x < 1, `${layer.nodeName} t=${t} x=${offset.x} 越界`);
            assert.ok(offset.y >= 0 && offset.y < 1, `${layer.nodeName} t=${t} y=${offset.y} 越界`);
        }
    }
});

test('S5 两层反向错速：A 横向为主、B 反向慢速（等价于文档 §3.2 的视差）', () => {
    assert.ok(LAYER_A.speedX > 0, 'A 层横向朝正方向流动');
    assert.ok(LAYER_B.speedX < 0, 'B 层必须反向（同向就等于同一层）');
    // 🔴 必须比**屏幕 px/秒**：两层 tile 边长差 4 倍，直接比 speedX 会得出「A、B 一样快」的错结论。
    assert.ok(
        territorySeaWavePixelSpeed(LAYER_A) > territorySeaWavePixelSpeed(LAYER_B) * 1.2,
        'A 在屏幕上必须明显快于 B',
    );
    assert.ok(Math.abs(LAYER_A.speedY) < Math.abs(LAYER_A.speedX) / 5, 'A 层以横向为主，纵向只轻微漂移');
    // 反向：跑到半个周期应约 0.5 tile（wrap 后是正的，不是一路朝 0 收敛）。
    const later = territorySeaWaveOffset(0.5 / Math.abs(LAYER_B.speedX), LAYER_B);
    assert.ok(Math.abs(later.x - 0.5) < 0.02, `B 层半个周期应滚到约 0.5 个 tile，实际 ${later.x}`);
});

test('S11 屏幕速度 = 文档速度 ×0.8：tile 放大不许把速度一起放大', () => {
    // 文档值：A 0.125 tile/s × 256px(474 稿)，B 0.0833 × 96px；换算到 720 稿后就是屏幕 px/秒。
    const docA = 0.125 * 256 * (720 / 474);
    const docB = 0.0833 * 96 * (720 / 474);
    const expectA = docA * TERRITORY_SEA_WAVE_SPEED_SCALE;
    const expectB = docB * TERRITORY_SEA_WAVE_SPEED_SCALE;
    assert.ok(Math.abs(territorySeaWavePixelSpeed(LAYER_A) - expectA) < 1e-6,
        `A 屏幕速度应 ≈${expectA.toFixed(2)}px/s，实际 ${territorySeaWavePixelSpeed(LAYER_A).toFixed(2)}`);
    assert.ok(Math.abs(territorySeaWavePixelSpeed(LAYER_B) - expectB) < 1e-6,
        `B 屏幕速度应 ≈${expectB.toFixed(2)}px/s，实际 ${territorySeaWavePixelSpeed(LAYER_B).toFixed(2)}`);
});

test('S6 不透明度按美术定值：A 0.15 恒定 / B 0.02~0.06 浮动，两层都低到不抢前景', () => {
    // A 0.15（2026-12-14 由 0.20 下调）：新 tile 是抠黑柔光，亮部覆盖 94.8%，按文档 0.28 会糊成雾。
    // B 0.02~0.06：贴图本身极淡（平均 alpha 8.4）⇒ 离线合成实测整屏平均提亮 0.11%、峰值点 4.1%
    // （0.05/0.08 是 0.19% / 5.7%）；下限 0.02 让它在同一帧里还有更弱的一块，避免整层一起亮、一起暗。
    const rangeA = territorySeaWaveOpacityRange(LAYER_A);
    assert.ok(Math.abs(rangeA.min - 0.15) < 1e-9);
    assert.equal(rangeA.min, rangeA.max, 'A 层必须恒定（上下限相等才不跑浮动那套）');
    const rangeB = territorySeaWaveOpacityRange(LAYER_B);
    assert.ok(Math.abs(rangeB.min - 0.02) < 1e-9);
    assert.ok(Math.abs(rangeB.max - 0.06) < 1e-9);
    for (const layer of TERRITORY_SEA_WAVE_LAYERS) {
        const range = territorySeaWaveOpacityRange(layer);
        assert.ok(range.min > 0 && range.max <= 0.35, `${layer.nodeName} 不透明度超出可调区间`);
    }
});

test('S12 不透明度区间：脏值夹到 0~1、上下限写反自动纠正', () => {
    const dirty = { ...LAYER_B, opacityMin: -3, opacityMax: 9 };
    assert.deepEqual(territorySeaWaveOpacityRange(dirty), { min: 0, max: 1 });
    const reversed = { ...LAYER_B, opacityMin: 0.06, opacityMax: 0.02 };
    assert.deepEqual(territorySeaWaveOpacityRange(reversed), { min: 0.02, max: 0.06 },
        '上下限写反要自动换回来 —— shader 的 mix 不会报错，只会把范围静默反过来');
    const nan = { ...LAYER_B, opacityMin: Number.NaN, opacityMax: 0.08 };
    assert.deepEqual(territorySeaWaveOpacityRange(nan), { min: 0, max: 0.08 }, 'NaN 按 0 处理');
});

test('S7 层序固定：A（大波浪）在下、B（细碎波光）在上，节点名不撞', () => {
    assert.deepEqual(TERRITORY_SEA_WAVE_LAYERS.map(layer => layer.artKey), ['waveA', 'waveB']);
    const names = TERRITORY_SEA_WAVE_LAYERS.map(layer => layer.nodeName);
    assert.equal(new Set(names).size, names.length, '节点名不能重复（否则按名字找节点会串）');
});

test('S8 视图把波光挂成 MapBackground 的子节点、与底图同尺寸', () => {
    assert.ok(
        VIEW_SRC.includes('this.seaWaves.attach(this.mapBackground.node)'),
        '波光必须挂在 MapBackground 上（挂 MapLayer 会被内容层留白偏移带着跑）',
    );
    assert.ok(
        VIEW_SRC.includes('this.seaWaves.sync(artWidth * scale, artHeight * scale)'),
        '波光尺寸必须与底图 cover 后的尺寸一致（小一圈就会在边缘露出没有波光的海）',
    );
    // 子节点：视图里不许再 `new Node(...)` 手搓一层挂在 MapLayer 上的波光。
    assert.ok(
        !/this\.gridLayer\.addChild\([^)]*SeaWave/.test(VIEW_SRC),
        '波光不能挂到 GridLayer（会盖住地块）',
    );
    assert.ok(WAVE_VIEW_SRC.includes('host.addChild(node)'), '两层都必须是宿主的子节点');
});

test('S9 effect 走加法混合 + repeat 平铺，两个 uniform 都在', () => {
    assert.ok(EFFECT_SRC.length > 0, `${EFFECT_PATH} 不存在`);
    assert.ok(EFFECT_SRC.includes('blendDst: one'), '波光层必须是加法混合（src_alpha / one）');
    assert.ok(EFFECT_SRC.includes('waveTiling'), '缺少平铺倍数 uniform');
    assert.ok(EFFECT_SRC.includes('waveScroll'), '缺少偏移 / 不透明度 uniform');
    assert.ok(EFFECT_SRC.includes('frameUV * waveTiling.xy + waveScroll.xy'), 'UV 必须是「平铺 + 偏移」');
});

test('S13 浮动不透明度：视图写 z=下限 / w=上限，effect 用平滑场 mix 而不是按格随机', () => {
    assert.ok(
        /layer\.scroll\.set\([^)]*opacity\.min,\s*opacity\.max\)/.test(WAVE_VIEW_SRC),
        '视图必须把「下限 / 上限」写进 waveScroll.z / .w（写回单一 opacity 浮动就不生效）',
    );
    assert.ok(WAVE_VIEW_SRC.includes('territorySeaWaveOpacityRange'),
        '区间口径必须走 model 的纯函数（夹取 + 排序在那儿做）');
    assert.ok(EFFECT_SRC.includes('mix(lo, hi'),
        'effect 必须按场的取值在两值之间插值');
    // 顶点着色器里那句 `floor(pos.xyz)` 是像素对齐的样板代码，不是这里要防的东西 ⇒ 只看 uv。
    assert.ok(!/floor\s*\(\s*uv/.test(EFFECT_SRC),
        '不许按 tile 单元取整后随机（会切出矩形明暗块，平铺后是一片方格）');
    assert.ok(EFFECT_SRC.includes('clamp(field, 0.0, 1.0)'),
        '场必须夹到 0~1，否则 sin 叠加冲出范围会把不透明度带到区间外');
});

test('S10 默认底图指向海面目录，不再回退老沙漠图 zdbg1', () => {
    assert.ok(
        ASSETS_SRC.includes('spriteFramePath(TERRITORY_SEA_ART_ROOT, DEFAULT_TERRITORY_BG_NAME)'),
        '默认底图必须从 TERRITORY_SEA_ART_ROOT 取（image/territory/sea）',
    );
    assert.ok(!ASSETS_SRC.includes("'zdbg1'"), '默认底图不许再是老的 zdbg1');
    assert.ok(ASSETS_SRC.includes('tile_wave_lines_512') && ASSETS_SRC.includes('tile_sea_shimmer_512'),
        '两张波光 tile 必须按交付文档原名加载');
});

test('S11 加载 / 切换界面首屏：prefab 默认底图就是海面底图（不再是灰色 zdbg1）', () => {
    // 代码异步加载 `TerritoryPageAssets` 之前，页面先按 prefab 渲染第一帧 ——
    // prefab 上若还挂着旧灰色 zdbg1，切到领地 tab 的一瞬就是整屏灰色荒地（用户截图）。
    const prefab = JSON.parse(readFileSync('assets/resources/ui/main/MainTerritoryMap.prefab', 'utf8')) as Array<Record<string, any>>;
    const seaMeta = JSON.parse(readFileSync('assets/resources/image/territory/sea/bg_sea_dark_flat_2500.png.meta', 'utf8')) as { uuid: string };
    const oldMeta = JSON.parse(readFileSync('assets/resources/image/zdbg1.jpg.meta', 'utf8')) as { uuid: string };
    const seaFrameUuid = `${seaMeta.uuid}@f9941`;
    const spriteInfo = (nodeName: string): { uuid: string | undefined; width: number; height: number } => {
        const node = prefab.find((item) => item.__type__ === 'cc.Node' && item._name === nodeName)!;
        const comps = (node._components as Array<{ __id__: number }>).map((ref) => prefab[ref.__id__]);
        const sprite = comps.find((item) => item.__type__ === 'cc.Sprite')!;
        const transform = comps.find((item) => item.__type__ === 'cc.UITransform')!;
        const size = transform._contentSize as { width: number; height: number };
        return {
            uuid: (sprite._spriteFrame as { __uuid__?: string } | null)?.__uuid__,
            width: size.width,
            height: size.height,
        };
    };
    for (const name of ['MapBackground', 'MainTerritoryMap']) {
        assert.equal(spriteInfo(name).uuid, seaFrameUuid,
            `${name} 的默认贴图必须是海面底图（首屏 / 切换界面那一帧）`);
    }
    const background = spriteInfo('MapBackground');
    assert.ok(background.width === background.height && background.width >= 1280,
        'MapBackground 默认尺寸须为正方形且盖满视口（方形海面图按旧 1724×3028 会被拉长）');
    assert.ok(!JSON.stringify(prefab).includes(oldMeta.uuid),
        'prefab 不许再引用旧的灰色 zdbg1 底图');
});
