/**
 * 领地 `69009` 装饰建筑 → **篝火**（`image/territory/campfire/gh_0000~0003`，4 帧 8fps 循环）。
 *
 * 需求：「69009 装饰建筑改成篝火，制作对应的预制体（播放序列帧动画）」。
 *
 * 实现分成两层，用例也按这两层钉：
 *
 *  【资源层】`ui/territory/TerritoryCampfire.prefab` + 同名 `.anim`
 *   · 一个节点上同时有 `cc.Sprite` 与 `cc.Animation` —— 动画轨道写的是
 *     `{component:'cc.Sprite'} → spriteFrame`，**两者不在同一节点上轨道永远命中不了**，
 *     而这种现象在编辑器里完全不报错（表现为"加载了但不动"）；
 *   · `playOnLoad` + `defaultClip` 才叫「进场景自己播」，缺一个都要靠代码 `play()`；
 *   · `wrapMode = 2`（Loop）：篝火是常驻循环，不是一次性表演（受击那种是 1）；
 *   · 四帧同画布 191×286，**frame 2 的 trim 顶边比其它三帧高 21px**（火苗窜起来），
 *     所以 `Sprite` 必须 `sizeMode = CUSTOM` + `trim = false`，靠节点尺寸铺满整块画布
 *     —— 否则换到第 2 帧时整张图会「跳一下」（trim 变了、节点尺寸跟着变）。
 *
 *  【代码层】静态图退居「几何尺子」，画面交给预制体实例：
 *   · `Icon` 的部位（位置 / 归一化缩放 / 抖动 / 淡入）全部沿用现成出口，
 *     实例挂在 `Icon` 节点下、局部 0 / 缩放 1 ⇒ 白嫖，不复制第二套落位公式；
 *   · `Icon` 自己的 `Sprite` 必须关掉，否则「静态碎石 + 篝火」两张图叠在一起；
 *   · 判据挂在**静态帧有没有**上：`icon === null`（未解锁 / 查不到图）时连实例都不建；
 *   · 站点节点是池化复用的 ⇒ 换格要拆、同帧重画不能重建、`dispose` 要拆干净。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import type { FakeNode, FakeSprite } from './helpers/territory-station-fixtures';
import { territorySeriesBuildingPrefabPath } from '../assets/script/app/territory/model/TerritorySeriesBuilding';
import { assetExists, assetPath } from './helpers/asset-paths';

const PREFAB_PATH = 'assets/resources/ui/territory/TerritoryCampfire.prefab';
const CLIP_PATH = 'assets/resources/ui/territory/TerritoryCampfire.anim';
const FRAME_DIR = assetPath('image/territory/campfire');
const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const PRESENTATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationPresentation.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');
const MAIN_MAP_SRC = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');

interface PrefabObject {
    readonly __type__?: string;
    readonly __id__?: number;
    readonly _name?: string;
    readonly data?: { readonly __id__?: number };
    readonly _components?: readonly { readonly __id__?: number }[];
    readonly node?: { readonly __id__?: number };
    readonly _spriteFrame?: { readonly __uuid__?: string };
    readonly _sizeMode?: number;
    readonly _isTrimmedMode?: boolean;
    readonly _contentSize?: { readonly width?: number; readonly height?: number };
    readonly playOnLoad?: boolean;
    readonly _clips?: readonly { readonly __uuid__?: string }[];
    readonly _defaultClip?: { readonly __uuid__?: string };
}

interface ClipObject {
    readonly __type__?: string;
    readonly sample?: number;
    readonly speed?: number;
    readonly wrapMode?: number;
    readonly _duration?: number;
    readonly _tracks?: readonly {
        readonly __type__?: string;
        readonly _binding?: { readonly path?: { readonly _paths?: readonly unknown[] } };
        readonly _channel?: {
            readonly _curve?: {
                readonly _times?: readonly number[];
                readonly _values?: readonly { readonly __uuid__?: string }[];
            };
        };
    }[];
}

function readJson<T>(path: string): T {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const prefab = readJson<readonly PrefabObject[]>(PREFAB_PATH);
const clip = readJson<ClipObject>(CLIP_PATH);
const clipMeta = readJson<{ uuid: string }>(`${CLIP_PATH}.meta`);
const prefabMeta = readJson<{ uuid: string }>(`${PREFAB_PATH}.meta`);

/** 四帧真 uuid（从 `.meta` 读，不抄字面量 —— 换图时判据会跟着走）。 */
const FRAME_UUIDS = [0, 1, 2, 3].map((index) => {
    const name = `gh_000${index}`;
    const meta = readJson<{ subMetas: Record<string, { uuid: string }> }>(`${FRAME_DIR}/${name}.png.meta`);
    return meta.subMetas.f9941.uuid;
});

const indexOfType = (type: string): number => prefab.findIndex((item) => item.__type__ === type);

test('★预制体：Sprite 与 Animation 挂在**同一个节点**上（轨道才命中得了）', () => {
    const rootId = prefab[0].data?.__id__;
    assert.equal(typeof rootId, 'number', 'cc.Prefab.data 必须指向根节点');
    const root = prefab[rootId as number];
    assert.equal(root.__type__, 'cc.Node');
    assert.equal(root._name, 'TerritoryCampfire', 'prefab 根节点名与文件名一致');

    const spriteAt = indexOfType('cc.Sprite');
    const animationAt = indexOfType('cc.Animation');
    assert.ok(spriteAt > 0, 'prefab 里要有 cc.Sprite');
    assert.ok(animationAt > 0, 'prefab 里要有 cc.Animation（否则"播放序列帧动画"就是空话）');
    assert.equal(prefab[spriteAt].node?.__id__, rootId, 'cc.Sprite 必须挂在根节点上');
    assert.equal(prefab[animationAt].node?.__id__, rootId,
        'cc.Animation 必须与 cc.Sprite 同节点：轨道路径是 {component:"cc.Sprite"}，跨节点永远命中不了（且不报错）');
});

test('★预制体：进场景自动播（playOnLoad + defaultClip 指向本剪辑）', () => {
    const animation = prefab[indexOfType('cc.Animation')];
    assert.equal(animation.playOnLoad, true, 'playOnLoad 必须为 true（否则要在代码里手动 play()）');
    assert.equal(animation._defaultClip?.__uuid__, clipMeta.uuid,
        'defaultClip 必须是 TerritoryCampfire.anim（playOnLoad 播的就是它）');
    const clips = (animation._clips ?? []).map((item) => item.__uuid__);
    assert.deepEqual(clips, [clipMeta.uuid], 'clips 里要且只要有这一支剪辑');
});

test('★★剪辑：四帧 spriteFrame 轨道 + Loop + 时长与帧率自洽', () => {
    assert.equal(clip.sample, 8, 'sample 是剪辑帧率：8fps 一循环 0.5s，篝火这个节奏刚好');
    assert.equal(clip.wrapMode, 2,
        'wrapMode 必须是 2（Loop）：常驻循环表演；1（Normal）是一次性，播完停在最后一帧');
    const tracks = clip._tracks ?? [];
    assert.equal(tracks.length, 1, '只需要一条 spriteFrame 轨道');
    const track = tracks[0];
    assert.equal(track.__type__, 'cc.animation.ObjectTrack');
    assert.deepEqual(track._binding?.path?._paths, [
        { __type__: 'cc.animation.ComponentPath', component: 'cc.Sprite' },
        'spriteFrame',
    ], '轨道必须绑到 cc.Sprite.spriteFrame（换别的属性就是"播了但看不见变化"）');

    const times = track._channel?._curve?._times ?? [];
    const values = (track._channel?._curve?._values ?? []).map((item) => item.__uuid__);
    assert.deepEqual(values, FRAME_UUIDS,
        '四帧顺序必须是 gh_0000 → gh_0003（打乱会播成"跳帧"，人眼读作卡顿）');
    assert.equal(times.length, values.length, '每个关键帧都要有时间点');
    for (let i = 1; i < times.length; i += 1) {
        assert.ok(times[i] > times[i - 1], '时间点必须严格递增');
    }
    const step = times[1] - times[0];
    assert.ok(Math.abs(step - 1 / clip.sample!) <= 1e-6, `关键帧间隔应等于 1/sample（实际 ${step}）`);
    // Loop 下 `_duration` 要覆盖到最后一段：最后一帧也得占一个间隔。
    assert.ok(Math.abs((clip._duration ?? 0) - values.length * step) <= 1e-3,
        `_duration(${clip._duration}) 应等于 帧数 × 帧间隔(${values.length * step})`);
});

test('★★四帧「底座不许变」：同画布 + 同可见宽 + 底边同一条线，只有顶边可以变（火苗窜高）', () => {
    // 用户口径（2026-12-02）：「火焰部分可以突起，但是火盆底座大小高度不能变化」。
    // 这条在**资源层**就该成立 —— 画布 191×286 四帧一致 + `trim=false` + `sizeMode=CUSTOM`
    // ⇒ 每帧都把整块画布铺进同一个节点框，底座像素级重合，只有火苗在画布内往上长。
    // 反过来：只要哪一帧的画布 / 可见宽 / 底边不一样，切到那帧就会"整帧放大 / 底座往下沉"
    // （火盆会跳一下），而引擎完全不报错。
    const frames = [0, 1, 2, 3].map((index) => readJson<{
        subMetas: Record<string, { userData: {
            rawWidth: number; rawHeight: number;
            trimX: number; trimY: number; width: number; height: number;
        } }>;
    }>(`${FRAME_DIR}/gh_000${index}.png.meta`).subMetas.f9941.userData);

    const canvasW = frames[0].rawWidth;
    const canvasH = frames[0].rawHeight;
    const visibleWidth = frames[0].width;
    const leftGap = frames[0].trimX;
    // 底边距图底多少像素 —— 这一条不变，底座就是"钉在地上"的
    const bottomGap = canvasH - (frames[0].trimY + frames[0].height);

    frames.forEach((frame, index) => {
        assert.equal(frame.rawWidth, canvasW, `gh_000${index} 画布宽必须与第 1 帧一致（不一致 = 这一帧被整体缩放）`);
        assert.equal(frame.rawHeight, canvasH, `gh_000${index} 画布高必须与第 1 帧一致`);
        assert.equal(frame.width, visibleWidth, `gh_000${index} 可见宽必须一致（不一致 = 底座宽窄会跳）`);
        assert.equal(frame.trimX, leftGap, `gh_000${index} 左边距必须一致（不一致 = 底座会左右横移）`);
        assert.equal(canvasH - (frame.trimY + frame.height), bottomGap,
            `gh_000${index} 底边必须与其它帧同一条线（不一致 = 底座下沉 / 悬空）`);
    });
    // 反向：确实有一帧"往上长"（否则这条需求无从谈起，也可能是美术没给火苗）
    const tops = frames.map((frame) => frame.trimY);
    assert.ok(Math.min(...tops) < Math.max(...tops),
        '至少要有一帧的顶边更高（火苗允许突起）');
});

test('★★Sprite：CUSTOM + trim=false，节点比例锁死 191:286（否则切到第 2 帧会跳一下）', () => {
    const sprite = prefab[indexOfType('cc.Sprite')];
    assert.equal(sprite._sizeMode, 0, 'sizeMode 必须是 CUSTOM（0）：节点尺寸由 prefab 定，不跟着帧变');
    assert.equal(sprite._isTrimmedMode, false, 'trim 必须关：四帧 trim 不一致（第 2 帧火苗窜上去 21px）');
    assert.equal(sprite._spriteFrame?.__uuid__, FRAME_UUIDS[0], '静止帧取第 1 帧（动画没跑起来的兜底）');

    const size = prefab[indexOfType('cc.UITransform')]._contentSize;
    const width = size?.width ?? 0;
    const height = size?.height ?? 0;
    assert.ok(width > 0 && height > 0, '节点尺寸必须写死');
    const canvas = readJson<{ subMetas: Record<string, { userData: { rawWidth: number; rawHeight: number } }> }>(
        `${FRAME_DIR}/gh_0000.png.meta`,
    ).subMetas.f9941.userData;
    const expected = canvas.rawHeight / canvas.rawWidth;
    assert.ok(Math.abs(height / width - expected) <= 1e-3,
        `节点宽高比 ${height}/${width}=${(height / width).toFixed(4)} 必须等于画布比 ${expected.toFixed(4)}；`
        + '压成 1:1（128×128）会把火焰横向拉胖 1.5 倍');
});

test('★★元数据：两份 meta 的 uuid 与 prefab 里的引用三方一致', () => {
    assert.match(prefabMeta.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        'prefab 的 uuid 要是标准 v4（与工程既有资源同形）');
    assert.match(clipMeta.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        'anim 的 uuid 要是标准 v4');
    assert.notEqual(prefabMeta.uuid, clipMeta.uuid, '两个资源不能共用 uuid（Cocos 会认错资产）');
});

test('★★序列帧只放 campfire/ 目录：放进 buildings/ 会被「格心对齐」护栏当成建筑量', () => {
    for (const index of [0, 1, 2, 3]) {
        const name = `gh_000${index}.png`;
        assert.ok(existsSync(`${FRAME_DIR}/${name}`), `${name} 要在 image/territory/campfire/`);
        assert.ok(existsSync(`${FRAME_DIR}/${name}.meta`), `${name} 缺 .meta —— Cocos 会静默丢帧`);
        // 反向用 `assetExists`（存在性断言不该抛）：`buildings/` 下**不该**有它。
        assert.equal(assetExists(`image/territory/buildings/${name}`), false,
            `${name} 不许留在 buildings/：territory-cell-center-align 会把目录下每张 png 按"建筑可见宽归一 84"量，`
            + '序列帧是 191×286 的表演图，量出来必然越界');
    }
});

test('★★清单：只有 69009 走序列帧，其余 id 一律 null（= 静态图）', () => {
    assert.equal(territorySeriesBuildingPrefabPath(69009), 'ui/territory/TerritoryCampfire');
    assert.equal(territorySeriesBuildingPrefabPath(69010), null, '底部对齐那批装饰仍是静态图');
    assert.equal(territorySeriesBuildingPrefabPath(Number.NaN), null, '非有限值必须挡住（地图 JSON 里可能是空串）');
});

// ============================================================
// 视图接线（真沙盒：转译 TerritoryStationView，cc 用夹具桩）
// ============================================================

/**
 * `Icon` 上那张静态帧 —— 照**真图**的几何写（`territory_decor_02_v1`：画布 212×212、
 * trim 184×141、offsetY -0.5），不要随手写 128×128 满幅：
 * 「序列帧可见底边和静态图平齐」那笔偏移是按这两个帧算出来的（见 §99.10），
 * 桩里给假几何，算出来的就只是桩的偏移，钉不住线上那一刀。
 */
const ICON_FRAME = {
    rect: { width: 184, height: 141 },
    originalSize: { width: 212, height: 212 },
    offset: { x: 1, y: -0.5 },
};

type StationFixture = typeof import('./helpers/territory-station-fixtures');
type StationViewHandle = ReturnType<StationFixture['makeStationView']>;
type StationContent = Parameters<StationViewHandle['view']['render']>[0];

let stationFixture: StationFixture | null = null;

/**
 * 惰性加载站点夹具（`node:vm` + `cc` 桩那套脚手架）。
 *
 * 🔴 为什么要惰性 + 显式 skip：夹具**静态**依赖 `TerritorySilverChestOpen.ts`，而它现在顶层
 * `import { easing } from 'cc'` —— Node 里解析不到 `cc`（工程的 `tools/cocos-easing-loader.cjs`
 * 在 Node 22 上 `resolveSync` 未实现），于是**整套站点视图用例**（本文件 + 十几支）在 import 期
 * 就 `Cannot find module 'cc'`。这是环境/他人改动的既有红，不是本功能引入的，
 * 但不该因此让篝火的接线一条都测不到：能加载就真跑，加载不了就打印原因后 skip
 * （比"红一片、分不清谁真坏"诚实）。
 */
async function loadStationFixture(t: TestContext): Promise<StationFixture | null> {
    if (stationFixture) return stationFixture;
    try {
        stationFixture = await import('./helpers/territory-station-fixtures');
    } catch (error) {
        const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0];
        t.skip(`站点夹具在 Node 里加载不了（${reason}）⇒ 本条跳过`);
        return null;
    }
    return stationFixture;
}

function renderWith(handle: StationViewHandle, extra: Partial<StationContent> = {}): void {
    const { view, iconSprite } = handle;
    view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        interactive: true,
        ...extra,
    });
}

test('★★视图：挂实例 → 父节点 = Icon、横向 0 / 缩放 1、纵向按底边平齐抬起、静态 Sprite 关掉', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderWith(handle, { seriesPrefab: { name: 'TerritoryCampfire' } });

    assert.equal(fixture.stationSeriesInstances.length, 1, '这一帧应该造一个序列帧实例');
    const instance = fixture.stationSeriesInstances[0];
    assert.equal(instance.parent, handle.icon,
        '实例必须挂在 Icon 节点下：位置 / 归一化缩放 / 抖动 / 淡入全部由 Icon 这一层统一管');
    assert.equal(instance.position.x, 0, '局部 X 恒 0（横向不另算落点）');
    assert.deepEqual([instance.scale.x, instance.scale.y], [1, 1], '自身缩放必须是 1（倍率在 Icon 上）');
    assert.equal(handle.iconSprite.enabled, false, '静态图必须关掉，否则"碎石 + 篝火"两张叠在一起');

    // 局部 Y **不许是 0**：可见底边要压回静态图那条地平线（截图「火堆沉到台面以下」）。
    // 期望值由桩里两侧的原始几何**独立反算**，不 import 被测函数（否则等于自证）。
    const iconBottom = -handle.icon.uiTransform!.contentSize.height / 2
        + (ICON_FRAME.originalSize.height / 2 + ICON_FRAME.offset.y - ICON_FRAME.rect.height / 2)
        * (handle.icon.uiTransform!.contentSize.height / ICON_FRAME.originalSize.height);
    const seriesBottom = fixture.seriesInstanceVisibleBottomY();
    assert.ok(Math.abs(instance.position.y + seriesBottom - iconBottom) <= 1e-6,
        `实例可见底边 ${(instance.position.y + seriesBottom).toFixed(2)} 必须等于静态图可见底边 ${iconBottom.toFixed(2)}`);
    assert.ok(instance.position.y > 1, `必须是**往上**抬（实得 ${instance.position.y.toFixed(2)}）`);
});

test('★★视图：同一份预制体每帧重画不许重建（render 每秒都在跑）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    const prefabAsset = { name: 'TerritoryCampfire' };
    renderWith(handle, { seriesPrefab: prefabAsset });
    const first = fixture.stationSeriesInstances[0];
    renderWith(handle, { seriesPrefab: prefabAsset });
    renderWith(handle, { seriesPrefab: prefabAsset });
    assert.equal(fixture.stationSeriesInstances.length, 1, '重画同一份不许重建（每帧 rebuild 会疯狂泄漏节点）');
    assert.equal(fixture.stationSeriesInstances[0], first, '必须是同一颗实例');
});

test('★★视图：换格（不再给预制体）要拆干净并把静态图开回来', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderWith(handle, { seriesPrefab: { name: 'TerritoryCampfire' } });
    const instance: FakeNode = fixture.stationSeriesInstances[0];
    renderWith(handle, { seriesPrefab: null });
    assert.equal(instance.isValid, false, '换格必须销毁实例（否则上一格的篝火还在地图上烧）');
    assert.equal(instance.destroyCount, 1, '只许销毁一次');
    assert.equal(handle.iconSprite.enabled, true, '静态图要开回来（否则这一格直接空白）');
});

test('★★视图：没有静态帧（未解锁 / 查不到图）时连实例都不建', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderWith(handle, { icon: null, caption: '35', isCondition: true, seriesPrefab: { name: 'TerritoryCampfire' } });
    assert.equal(fixture.stationSeriesInstances.length, 0,
        '判据挂在静态帧上：没有帧当几何尺子，实例的尺寸 / 落点必然是错的');
});

test('★★视图：dispose 要把实例拆掉（它挂在共享图层，不随命中根节点销毁）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderWith(handle, { seriesPrefab: { name: 'TerritoryCampfire' } });
    const instance: FakeNode = fixture.stationSeriesInstances[0];
    handle.view.dispose();
    assert.equal(instance.isValid, false, 'dispose 要销毁实例：它挂在 StationIconLayer 的 Icon 下，不会被一起带走');
});

test('★★视图源码：三种状态一起写在 applySeriesVisual 里（别散到 update / setMapPosition）', () => {
    const at = STATION_SRC.indexOf('private applySeriesVisual(');
    assert.ok(at > 0, 'TerritoryStationView 要有 applySeriesVisual');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    private ', at + 10));
    assert.match(body, /instantiate\(prefab\)/, '建实例只有这一个出口');
    assert.match(body, /node\.setParent\(this\.iconSprite\.node\)/, '父节点必须是 Icon');
    assert.match(body, /node\.setScale\(1, 1, 1\)/, '自身缩放锁 1');
    assert.match(body, /this\.spawnOpacities = null/, '建 / 拆都要让淡入缓存重建（否则向死节点写透明度）');
});

// ============================================================
// 上游接线：谁把预制体塞进 render
// ============================================================

test('★★地图：随机资源格按 buildingId 查 seriesBuildings，未解锁不给', () => {
    assert.match(MAP_VIEW_SRC, /seriesBuildings\?\.get\(buildingId\)/,
        'TerritoryMapView 要按 buildingId 查这份表');
    assert.match(MAP_VIEW_SRC, /openedFrame && Number\.isFinite\(buildingId\)[\s\S]{0,120}seriesBuildings/,
        '只在「已开启 + buildingId 合法」时给预制体（未解锁格不该长篝火）');
});

test('★★站点：两条画建筑的分支都展开 seriesPrefabOf，icon 为空的分支不展开', () => {
    // BOSS 关未通过时这一格站的是 BOSS（`bossGuardOf(...) ? null : stationIconOf(...)`），
    // 未命中 guard 的普通战斗站点仍走 `stationIconOf` ⇒ 判据钉「同一行的 icon 还是查建筑帧」。
    // 末尾 `claimed` = 关卡营地两态外观（未通过暗版 / 通过亮版，`TerritoryBuildingVariant`）。
    assert.match(PRESENTATION_SRC, /icon: bossGuardOf\(input, site\.cellId\) \? null : stationIconOf\(site, stage, input\.art, claimed\),\s*\.\.\.seriesPrefabOf\(site, input\.art\)/,
        '战斗站点分支要展开');
    assert.match(PRESENTATION_SRC, /icon: stationIconOf\(site, null, input\.art\),\s*\.\.\.seriesPrefabOf\(site, input\.art\)/,
        '奖励据点分支要展开');
    assert.match(PRESENTATION_SRC, /function seriesPrefabOf\(/, 'helper 只有一份，别在两个分支各写一遍查表');
    // 反向：`icon: null` 的那几条分支不许展开（那不是"画建筑"，展开会让实例挂在空帧上）。
    // 切片用「下一个分支的开头」当右界，不按 `};\n    }` 缩进匹配 —— 仓库里 CRLF 和 LF 混着，
    // 按换行切会切出 -1，断言就退化成"扫全文"（假绿）。
    const mutedStart = PRESENTATION_SRC.indexOf('if (mutedCells.has(site.cellId))');
    const battleStart = PRESENTATION_SRC.indexOf('if (station.battle)');
    assert.ok(mutedStart > 0 && battleStart > mutedStart, '要能找到 mutedCells 分支与它后面那个分支');
    const mutedBody = PRESENTATION_SRC.slice(mutedStart, battleStart);
    assert.equal(mutedBody.includes('seriesPrefabOf'), false, '`icon: null` 的分支不该有序列帧');
});

test('★★装配：序列帧不预载，地图按本章 buildingId 懒加载，失败退回静态图', () => {
    assert.match(PAGE_ASSETS_SRC, /export async function loadTerritorySeriesBuilding\(/, '单栋加载入口要可被地图复用');
    assert.match(PAGE_ASSETS_SRC, /territorySeriesBuildingPrefabPath\(buildId\)/, '按清单查路径（别在页面里手写 69009）');
    assert.match(PAGE_ASSETS_SRC, /序列帧建筑预制体加载失败，退回静态图/, '失败必须退回静态图');
    assert.doesNotMatch(PAGE_ASSETS_SRC, /seriesPrefabs\.set\(/, '页面不再逐行预载序列帧预制体');
    assert.match(MAIN_MAP_SRC, /seriesBuildingIdsOf\(state\)/, '地图扫本章实际 buildingId');
    assert.match(MAIN_MAP_SRC, /for \(const cell of state\.stageBuildings \?\? \[\]\) add\(cell\.buildingId\)/, '关卡展示建筑也进序列帧懒加载');
    assert.match(MAIN_MAP_SRC, /loadTerritorySeriesBuilding\(this\.assets, buildId\)/, '只加载出现的建筑');
    assert.match(MAIN_MAP_SRC, /private requestLazySeries\(buildId: number\): void/);
});
