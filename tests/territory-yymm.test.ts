/**
 * 领地 `69006` 随机资源格的**木马玩具**（`image/territory/yymm/yymm_0000~0007`，8 帧一循环）。
 *
 * 需求：「根据表格的命名给木马玩具制作格式一致的预制，使得玩家点击木马玩具就会播放 2 次 8 帧的循环动画」。
 *
 * 与 `69009` 篝火（`tests/territory-campfire.test.ts`）**共用同一套格式**，差别只有两处：
 *
 * | | 篝火 69009 | 木马 69006 |
 * | :--- | :--- | :--- |
 * | 何时播 | 进格自播（`playOnLoad: true`） | **点击才播**（`playOnLoad: false`） |
 * | 播多久 | 无限循环（`wrapMode` Loop ⇒ `repeatCount = Infinity`） | `repeatCount = 2` ⇒ 整条 8 帧走 2 遍 |
 *
 * 用例分三层：
 *  · 【资源层】prefab / anim 的形状（帧顺序、`sample`、时长、CUSTOM + trim=false、节点比例）；
 *  · 【视图层】真沙盒（`tests/helpers/territory-station-fixtures`）：点播的开关、点击不放事件、
 *    `stop → play → repeatCount` 的顺序与最终值；
 *  · 【上游层】地图把「播几轮」塞进 `render`，清单只有一份。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import type { FakeNode } from './helpers/territory-station-fixtures';
import {
    TERRITORY_SERIES_BUILDINGS,
    TERRITORY_SERIES_BUILDING_PREFABS,
    territorySeriesBottomLift,
    territorySeriesBuildingPrefabPath,
    territorySeriesBuildingTapLoops,
} from '../assets/script/app/territory/model/TerritorySeriesBuilding';
import { assetExists, assetPath } from './helpers/asset-paths';

const PREFAB_PATH = 'assets/resources/ui/territory/TerritoryYymm.prefab';
const CLIP_PATH = 'assets/resources/ui/territory/TerritoryYymm.anim';
const CAMPFIRE_PREFAB_PATH = 'assets/resources/ui/territory/TerritoryCampfire.prefab';
const STATION_PREFAB_PATH = 'assets/resources/ui/territory/TerritoryStation.prefab';
const FRAME_DIR = assetPath('image/territory/yymm');
const BUILDINGS_DIR = assetPath('image/territory/buildings');
const CAMPFIRE_DIR = assetPath('image/territory/campfire');
const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

/** 帧数：`yymm_0000~0007`。需求点名的「8 帧」。 */
const FRAME_COUNT = 8;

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

/** 八帧真 uuid（从 `.meta` 读，不抄字面量 —— 换图时判据会跟着走）。 */
const FRAME_UUIDS = Array.from({ length: FRAME_COUNT }, (_, index) => {
    const meta = readJson<{ subMetas: Record<string, { uuid: string }> }>(
        `${FRAME_DIR}/yymm_000${index}.png.meta`,
    );
    return meta.subMetas.f9941.uuid;
});

const indexOfType = (type: string): number => prefab.findIndex((item) => item.__type__ === type);

test('★预制体：Sprite 与 Animation 同节点、根名 TerritoryYymm（与篝火同一套骨架）', () => {
    const rootId = prefab[0].data?.__id__;
    assert.equal(typeof rootId, 'number', 'cc.Prefab.data 必须指向根节点');
    const root = prefab[rootId as number];
    assert.equal(root.__type__, 'cc.Node');
    assert.equal(root._name, 'TerritoryYymm', 'prefab 根节点名与文件名一致（照 gh_/yymm_ 表里的命名）');

    const spriteAt = indexOfType('cc.Sprite');
    const animationAt = indexOfType('cc.Animation');
    assert.ok(spriteAt > 0, 'prefab 里要有 cc.Sprite');
    assert.ok(animationAt > 0, 'prefab 里要有 cc.Animation');
    assert.equal(prefab[spriteAt].node?.__id__, rootId, 'cc.Sprite 必须挂在根节点上');
    assert.equal(prefab[animationAt].node?.__id__, rootId,
        'cc.Animation 必须与 cc.Sprite 同节点：轨道路径是 {component:"cc.Sprite"}，跨节点永远命中不了（且不报错）');
});

test('★★预制体：playOnLoad = false —— 木马是「点击才播」，进格自播就跑完了', () => {
    const animation = prefab[indexOfType('cc.Animation')];
    assert.equal(animation.playOnLoad, false,
        '必须 false：这一格进地图就自播的话，玩家还没看到就播完停在末帧，点击也没得播');
    assert.equal(animation._defaultClip?.__uuid__, clipMeta.uuid,
        'defaultClip 仍要指向本剪辑 —— 点播时视图按 `animation.defaultClip` 取它');
    const clips = (animation._clips ?? []).map((item) => item.__uuid__);
    assert.deepEqual(clips, [clipMeta.uuid], 'clips 里要且只要有这一支剪辑');
});

test('★★剪辑：8 帧 spriteFrame 轨道（yymm_0000→0007）+ Loop + 时长与帧率自洽', () => {
    assert.equal(clip.sample, 8, 'sample 是剪辑帧率：8fps 一循环 1.0s');
    assert.equal(clip.wrapMode, 2,
        'wrapMode 必须是 2（Loop）：点播要能重复 2 轮；1（Normal）第 2 轮就播不动了');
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
    assert.equal(values.length, FRAME_COUNT, `必须正好 ${FRAME_COUNT} 帧`);
    assert.deepEqual(values, FRAME_UUIDS,
        '帧序必须与美术交付表一致（yymm_0000 → yymm_0007）：木马是「压下去 → 弹起来」一气呵成，'
        + '打乱会读成抽搐；帧 0 与 4 是同一个中位姿，跳到哪都不该断');
    assert.equal(times.length, values.length, '每个关键帧都要有时间点');
    for (let i = 1; i < times.length; i += 1) {
        assert.ok(times[i] > times[i - 1], '时间点必须严格递增');
    }
    const step = times[1] - times[0];
    assert.ok(Math.abs(step - 1 / clip.sample!) <= 1e-6, `关键帧间隔应等于 1/sample（实际 ${step}）`);
    assert.ok(Math.abs((clip._duration ?? 0) - values.length * step) <= 1e-3,
        `_duration(${clip._duration}) 应等于 帧数 × 帧间隔(${values.length * step}) —— 2 轮就是 2.0s 演完`);
});

test('★★八帧「底座不许变」：同画布 + 同可见宽 + 底边同一条线，只有顶边可以变（马身弹跳）', () => {
    // 同 §98 篝火那条口径（用户 2026-12-02）：「火焰部分可以突起，但是底座大小高度不能变化」——
    // 木马的"底座"是那块草地 + 弹簧座：八帧里它必须像素级重合，动的只有马身。
    const frames = Array.from({ length: FRAME_COUNT }, (_, index) => readJson<{
        subMetas: Record<string, { userData: {
            rawWidth: number; rawHeight: number;
            trimX: number; trimY: number; width: number; height: number;
        } }>;
    }>(`${FRAME_DIR}/yymm_000${index}.png.meta`).subMetas.f9941.userData);

    const canvasW = frames[0].rawWidth;
    const canvasH = frames[0].rawHeight;
    const visibleWidth = frames[0].width;
    const leftGap = frames[0].trimX;
    const bottomGap = canvasH - (frames[0].trimY + frames[0].height);

    frames.forEach((frame, index) => {
        assert.equal(frame.rawWidth, canvasW, `yymm_000${index} 画布宽必须一致（不一致 = 这一帧被整体缩放）`);
        assert.equal(frame.rawHeight, canvasH, `yymm_000${index} 画布高必须一致`);
        assert.equal(frame.width, visibleWidth, `yymm_000${index} 可见宽必须一致（不一致 = 底座宽窄会跳）`);
        assert.equal(frame.trimX, leftGap, `yymm_000${index} 左边距必须一致（不一致 = 底座会左右横移）`);
        assert.equal(canvasH - (frame.trimY + frame.height), bottomGap,
            `yymm_000${index} 底边必须与其它帧同一条线（不一致 = 底座下沉 / 悬空）`);
    });
    const tops = frames.map((frame) => frame.trimY);
    assert.ok(Math.min(...tops) < Math.max(...tops), '至少要有一帧的顶边更高（马身允许弹起）');
});

test('★★Sprite：CUSTOM + trim=false，节点比例锁死 191:240（八帧 trim 顶边差约 6px）', () => {
    const sprite = prefab[indexOfType('cc.Sprite')];
    assert.equal(sprite._sizeMode, 0, 'sizeMode 必须是 CUSTOM（0）：节点尺寸由 prefab 定，不跟着帧变');
    assert.equal(sprite._isTrimmedMode, false,
        'trim 必须关：八帧的 trimY 在 6~13 之间来回（木马压到最低 / 弹到最高），跟着裁就差约 7px');
    assert.equal(sprite._spriteFrame?.__uuid__, FRAME_UUIDS[0],
        '静止帧取第 1 帧（playOnLoad=false ⇒ 进格停在这一帧，必须是中位姿）');

    const size = prefab[indexOfType('cc.UITransform')]._contentSize;
    const width = size?.width ?? 0;
    const height = size?.height ?? 0;
    assert.ok(width > 0 && height > 0, '节点尺寸必须写死');
    const canvas = readJson<{ subMetas: Record<string, { userData: { rawWidth: number; rawHeight: number } }> }>(
        `${FRAME_DIR}/yymm_0000.png.meta`,
    ).subMetas.f9941.userData;
    assert.equal(canvas.rawWidth, 191, '画布宽（八帧必须同画布，否则换帧会整体位移）');
    assert.equal(canvas.rawHeight, 240, '画布高');
    const expected = canvas.rawHeight / canvas.rawWidth;
    assert.ok(Math.abs(height / width - expected) <= 1e-3,
        `节点宽高比 ${height}/${width}=${(height / width).toFixed(4)} 必须等于画布比 ${expected.toFixed(4)}；`
        + '压成 1:1 会把木马纵向压扁 1.26 倍');
});

test('★★元数据：两份 meta 的 uuid 都是标准 v4 且互不相同', () => {
    assert.match(prefabMeta.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        'prefab 的 uuid 要是标准 v4（与工程既有资源同形）');
    assert.match(clipMeta.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        'anim 的 uuid 要是标准 v4');
    assert.notEqual(prefabMeta.uuid, clipMeta.uuid, '两个资源不能共用 uuid（Cocos 会认错资产）');
});

test('★★序列帧只放 yymm/ 目录：留在 buildings/ 会被「格心对齐」护栏当成建筑量', () => {
    assert.ok(existsSync(`${FRAME_DIR}.meta`), 'yymm/ 要有目录 meta（缺了 Cocos 不认这个目录）');
    for (let index = 0; index < FRAME_COUNT; index += 1) {
        const name = `yymm_000${index}.png`;
        assert.ok(existsSync(`${FRAME_DIR}/${name}`), `${name} 要在 image/territory/yymm/`);
        assert.ok(existsSync(`${FRAME_DIR}/${name}.meta`), `${name} 缺 .meta —— Cocos 会静默丢帧`);
        assert.equal(assetExists(`image/territory/buildings/${name}`), false,
            `${name} 不许留在 buildings/：territory-cell-center-align 会把目录下每张 png 按`
            + '"建筑可见宽归一 84" 量高度，191×240 的表演图量出来必然越界');
    }
});

test('★★清单：69006 走点播 2 轮，69009 仍是常驻自播，其余 id 一律不点播', () => {
    assert.equal(territorySeriesBuildingPrefabPath(69006), 'ui/territory/TerritoryYymm');
    assert.equal(territorySeriesBuildingTapLoops(69006), 2, '点一次 = 8 帧播 2 遍（`repeatCount` 是总迭代次数）');
    assert.equal(territorySeriesBuildingTapLoops(69009), 0,
        '篝火是常驻循环（`playOnLoad: true`）：给它点播会变成"点一下才动、不点就是死图"');
    assert.equal(territorySeriesBuildingTapLoops(69010), 0, '没登记的建筑一律 0（= 不响应点击）');
    assert.equal(territorySeriesBuildingTapLoops(Number.NaN), 0, '非有限值必须挡住（地图 JSON 里可能是空串）');
    // 派生表与规格表必须同源：抄两份的话总有一天一份改了另一份没改。
    assert.deepEqual(
        Object.keys(TERRITORY_SERIES_BUILDING_PREFABS).sort(),
        Object.keys(TERRITORY_SERIES_BUILDINGS).sort(),
        'TERRITORY_SERIES_BUILDING_PREFABS 必须由 TERRITORY_SERIES_BUILDINGS 派生（键集合一致）',
    );
});

// ============================================================
// 视图接线（真沙盒：转译 TerritoryStationView，cc 用夹具桩）
// ============================================================

/**
 * `Icon` 上那张静态帧 —— 照**真图**写（`territory_random_resource_v1`：画布 212×212、
 * trim 147×129、offsetY -0.5）。底边平齐那笔偏移按两个帧算，桩里给假几何就钉不住线上那一刀。
 */
const ICON_FRAME = {
    rect: { width: 147, height: 129 },
    originalSize: { width: 212, height: 212 },
    offset: { x: 0.5, y: -0.5 },
};

type StationFixture = typeof import('./helpers/territory-station-fixtures');
type StationViewHandle = ReturnType<StationFixture['makeStationView']>;
type StationContent = Parameters<StationViewHandle['view']['render']>[0];
type FakeAnimationHandle = InstanceType<StationFixture['FakeAnimation']>;

let stationFixture: StationFixture | null = null;

/**
 * 惰性加载站点夹具 —— 理由同 `tests/territory-campfire.test.ts`：
 * 夹具**静态**依赖 `TerritorySilverChestOpen.ts`，而它现在顶层 `import { easing } from 'cc'`，
 * Node 22 下 `tools/cocos-easing-loader.cjs` 的 `resolveSync` 未实现 ⇒ 整套站点视图用例
 * import 期就崩（他人改动的既有红）。能加载就真跑，加载不了就打印原因后 skip。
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

/** 装饰格（随机资源格开出来后 `site` 恒为 `null`、`interactive` 恒 `false`）。 */
function renderDecoration(handle: StationViewHandle, extra: Partial<StationContent> = {}): void {
    const { view, iconSprite } = handle;
    view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        interactive: false,
        seriesPrefab: { name: 'TerritoryYymm' },
        seriesTapLoops: 2,
        ...extra,
    });
}

function animationOf(fixture: StationFixture, node: FakeNode): FakeAnimationHandle {
    const animation = node.getComponent(fixture.FakeAnimation);
    assert.ok(animation, '序列帧实例上必须有一颗 cc.Animation（点播要靠它 defaultClip → getState）');
    return animation as FakeAnimationHandle;
}

test('★★视图：装饰格的命中区被点播单独放开（interactive=false 也要能点）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle);
    assert.equal(handle.view.button.interactable, true,
        '`content.interactive` 是 false（开出来的资源格没有业务可派发），但按钮不放开连 CLICK 都不发');
});

test('★★视图：站点格就算带了 seriesTapLoops 也不点播（点击仍走业务事件）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    fixture.stationEmitLog.length = 0;
    const handle = fixture.makeStationView();
    const site = { kind: 'randomResource' as const, cellId: 42 };
    renderDecoration(handle, { site, interactive: true, seriesTapLoops: 2 });
    const animation = animationOf(fixture, fixture.stationSeriesInstances[0]);
    handle.root.emit('click');
    assert.equal(animation.playCount, 0,
        '站点格的点击要派发战斗 / 领取，被一次点播吞掉就是"点了没反应"');
    assert.equal(fixture.stationEmitLog.length, 1, '站点格点击必须照旧发 STATION_TAP');
});

test('★★视图：点一下装饰格 → stop → play → repeatCount = 2，且**不放任何事件**', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    fixture.stationEmitLog.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle);
    const animation = animationOf(fixture, fixture.stationSeriesInstances[0]);

    handle.root.emit('click');

    assert.equal(fixture.stationEmitLog.length, 0,
        '装饰格没有业务可派发：`site === null` 在 TerritoryMapView.onStationClick 里等于"开章节选择"，绝不能发');
    assert.equal(animation.stopCount, 1, '先 stop 才从头再来（不清残留状态会"越点越快"）');
    assert.equal(animation.playCount, 1, '点一下播一次');
    assert.equal(animation.lastPlayedName, 'TerritoryYymm', '按 defaultClip 的名字播');
    assert.equal(animation.lastState?.repeatCount, 2,
        'repeatCount 是**总迭代次数**：2 = 整条 8 帧走两遍（写成 1 就只播一遍）');
});

test('★★视图：连点两次 = 两次 stop+play（每次都从第 0 帧重来）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle);
    const animation = animationOf(fixture, fixture.stationSeriesInstances[0]);
    handle.root.emit('click');
    handle.root.emit('click');
    assert.equal(animation.stopCount, 2);
    assert.equal(animation.playCount, 2);
});

test('★★视图：没有实例时不可点、也不吞事件（退回纯静态图）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    fixture.stationEmitLog.length = 0;
    const handle = fixture.makeStationView();
    // 预制体没加载到（加载失败 / 未解锁）：`seriesPrefab` 为 null，`seriesTapLoops` 还是 2。
    renderDecoration(handle, { seriesPrefab: null });
    assert.equal(handle.view.button.interactable, false, '没有动画可播就不该可点');
    assert.equal(handle.view.playSeriesAnimation(), false, '没有实例 ⇒ 返回 false（不是异常）');
    assert.equal(fixture.stationEmitLog.length, 0);
});

test('★★视图：dispose 之后点播开关归零（命中区与视觉节点不在一棵树上）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle);
    const instance: FakeNode = fixture.stationSeriesInstances[0];
    handle.view.dispose();
    assert.equal(instance.isValid, false, '实例要销毁（它挂在共享图层的 Icon 下）');
    assert.equal(handle.view.playSeriesAnimation(), false, '拆干净后点播必须是空操作');
});

test('★★视图源码：点播分支排在 STATION_TAP 之前（`site === null` 会被当成章节入口）', () => {
    const at = STATION_SRC.indexOf('private readonly handleClick');
    assert.ok(at > 0, 'TerritoryStationView 要有 handleClick');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    };', at));
    const tapAt = body.indexOf('this.playSeriesAnimation()');
    const emitAt = body.indexOf('TERRITORY_EVENTS.STATION_TAP');
    assert.ok(tapAt > 0, 'handleClick 里要有点播分支');
    assert.ok(emitAt > tapAt, '点播分支必须 early-return 在 STATION_TAP 之前');
    assert.match(body, /this\.seriesTapLoops > 0 && !this\.site/,
        '判据必须是「有点播轮数 + 没有 site」两条一起 —— 只判轮数会把站点格的点击吞掉');
});

test('★★视图源码：playSeriesAnimation 的 stop / play / repeatCount 顺序', () => {
    // 按**方法签名**切，不能按名字切：`handleClick` 里那次调用排在方法声明之前，
    // 按 `indexOf('playSeriesAnimation(')` 找到的是调用点，切片就退化成扫源码尾部（假红/假绿）。
    const at = STATION_SRC.indexOf('playSeriesAnimation(loops: number');
    assert.ok(at > 0, 'TerritoryStationView 要有 playSeriesAnimation(loops)');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    }', at));
    const stopAt = body.indexOf('animation.stop()');
    const playAt = body.indexOf('animation.play(');
    const repeatAt = body.indexOf('state.repeatCount');
    assert.ok(stopAt > 0, '必须先 stop（连点要回到第 0 帧）');
    assert.ok(playAt > stopAt, 'stop 在 play 之前');
    assert.ok(repeatAt > playAt,
        'repeatCount 必须写在 play 之后：`play()` 会把剪辑的 wrapMode 刷进 state，'
        + 'Loop ⇒ repeatCount 变 Infinity（先写后播 = 永远停不下来）');
});

// ============================================================
// 上游接线：谁把「播几轮」塞进 render
// ============================================================

test('★★地图：随机资源格按 buildingId 查点播轮数（不在视图里抄 id）', () => {
    assert.match(MAP_VIEW_SRC, /territorySeriesBuildingTapLoops\(buildingId\)/,
        'TerritoryMapView 要按 buildingId 查清单');
    assert.match(MAP_VIEW_SRC, /seriesTapLoops: openedFrame && Number\.isFinite\(buildingId\)/,
        '只在「已开启 + buildingId 合法」时给点播（未解锁格还没有玩具）');
});

test('★★地图源码：站点格那条路不许给 seriesTapLoops', () => {
    // 站点格 content 由 `stationRenderOf` 组装，这里用「该函数体的切片里没有这个字段」反向钉住。
    const at = MAP_VIEW_SRC.indexOf('private syncStations(');
    assert.ok(at > 0, '要能找到 syncStations');
    const body = MAP_VIEW_SRC.slice(at, MAP_VIEW_SRC.indexOf('for (const cellId of input.map.randomSites', at));
    assert.equal(body.includes('seriesTapLoops'), false,
        '站点格点击要派发战斗 / 领取，给了点播就会吞掉（木马只属于随机资源格）');
});

// ============================================================
// 底边平齐（§99.10）：可见底边 → 和它替换掉的那张静态图同一条地平线
// ============================================================

interface FrameUserData {
    readonly rawHeight: number;
    readonly height: number;
    readonly offsetY: number;
}

function frameBox(metaPath: string): { canvasHeight: number; trimHeight: number; offsetY: number } {
    const userData = readJson<{ subMetas: Record<string, { userData: FrameUserData }> }>(metaPath)
        .subMetas.f9941.userData;
    return { canvasHeight: userData.rawHeight, trimHeight: userData.height, offsetY: userData.offsetY };
}

/** 从真 prefab 里取某个节点的 `UITransform` 高（不抄字面量：改了 prefab 判据要跟着走）。 */
function prefabNodeHeight(prefabPath: string, nodeName: string): number {
    const objects = readJson<readonly {
        readonly __type__?: string;
        readonly _name?: string;
        readonly _components?: readonly { readonly __id__?: number }[];
        readonly _contentSize?: { readonly height?: number };
    }[]>(prefabPath);
    const at = objects.findIndex((item) => item.__type__ === 'cc.Node' && item._name === nodeName);
    assert.ok(at >= 0, `${prefabPath} 里要有一个叫 ${nodeName} 的节点`);
    const ids = new Set((objects[at]._components ?? []).map((entry) => entry.__id__));
    const transform = objects.find((item, index) => ids.has(index) && item.__type__ === 'cc.UITransform');
    assert.ok(transform, `${nodeName} 上要有 cc.UITransform`);
    const height = transform!._contentSize?.height ?? 0;
    assert.ok(height > 0, `${nodeName} 的高度必须算得出来`);
    return height;
}

test('★★底边平齐（木马）：实例可见底边压回「旧随机资源图」那条地平线，抬 +20.60', () => {
    const lift = territorySeriesBottomLift(
        { nodeHeight: prefabNodeHeight(STATION_PREFAB_PATH, 'Icon'), ...frameBox(`${BUILDINGS_DIR}/territory_random_resource_v1.png.meta`) },
        { nodeHeight: prefabNodeHeight(PREFAB_PATH, 'TerritoryYymm'), ...frameBox(`${FRAME_DIR}/yymm_0000.png.meta`) },
    );
    assert.ok(Math.abs(lift - 20.60) <= 0.05,
        `应约 +20.60（往上抬），实得 ${lift.toFixed(3)}；`
        + '不抬就是「木马底边比旧资源图低约 23px」—— 读成悬在格子外面');
});

test('★★底边平齐（篝火）：同一把尺子，69009 抬 +24.48', () => {
    const lift = territorySeriesBottomLift(
        { nodeHeight: prefabNodeHeight(STATION_PREFAB_PATH, 'Icon'), ...frameBox(`${BUILDINGS_DIR}/territory_decor_02_v1.png.meta`) },
        { nodeHeight: prefabNodeHeight(CAMPFIRE_PREFAB_PATH, 'TerritoryCampfire'), ...frameBox(`${CAMPFIRE_DIR}/gh_0000.png.meta`) },
    );
    assert.ok(Math.abs(lift - 24.48) <= 0.05,
        `应约 +24.48，实得 ${lift.toFixed(3)}；两座建筑各有各的画布 / trim，不能共用一个常数`);
});

test('★★底边平齐：帧或尺寸取不到时返回 0（退回"中心对齐"，不产出 NaN）', () => {
    const good = { nodeHeight: 128, canvasHeight: 212, offsetY: -0.5, trimHeight: 129 };
    assert.equal(territorySeriesBottomLift(good, { nodeHeight: 0, canvasHeight: 958, offsetY: -5.5, trimHeight: 923 }), 0,
        '节点高 0 ⇒ 0');
    assert.equal(territorySeriesBottomLift(good, { nodeHeight: 120.69, canvasHeight: 0, offsetY: -5.5, trimHeight: 923 }), 0,
        '画布高 0 ⇒ 0');
    assert.equal(territorySeriesBottomLift(good, { nodeHeight: 120.69, canvasHeight: 958, offsetY: Number.NaN, trimHeight: 923 }), 0,
        'offset 非有限值 ⇒ 0（不许把 NaN 传进 setPosition）');
});

test('★★视图：实例可见底边 = 静态图可见底边（同一格子实测抬 20.60）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle);
    const instance = fixture.stationSeriesInstances[0];

    const iconHeight = handle.icon.uiTransform!.contentSize.height;
    const iconBottom = -iconHeight / 2
        + (ICON_FRAME.originalSize.height / 2 + ICON_FRAME.offset.y - ICON_FRAME.rect.height / 2)
        * (iconHeight / ICON_FRAME.originalSize.height);
    const seriesBottom = fixture.seriesInstanceVisibleBottomY();
    assert.ok(Math.abs(instance.position.y + seriesBottom - iconBottom) <= 1e-6,
        `实例可见底边 ${(instance.position.y + seriesBottom).toFixed(3)} 必须等于静态图可见底边 ${iconBottom.toFixed(3)}`);
    assert.ok(Math.abs(instance.position.y - 20.60) <= 0.05,
        `桩里给的是真几何（decor→随机资源图 + yymm_0000），抬升量应与线上一致，实得 ${instance.position.y.toFixed(3)}`);
});

test('★★视图源码：Y 由 seriesBottomLift 算，不许写死 0', () => {
    assert.match(STATION_SRC, /node\.setPosition\(0, this\.seriesBottomLift\(node\), 0\)/,
        '实例落位唯一出口：X 恒 0、Y 走底边平齐');
    // 🔴 只看**序列帧实例**那段（2026-12-03）：宝箱 3/4 级光环是叠层，落点走
    // `territoryMonsterBoxAuraMapPose`（缩 0.49 + 压宽 + 底边贴箱底，见 §110），
    // 与「序列帧实例按可见底边对齐」是两套口径，不该被这条一起判红。
    const seriesBody = STATION_SRC.slice(
        STATION_SRC.indexOf('private applySeriesVisual('),
        STATION_SRC.indexOf('private applyChestAura(') > 0
            ? STATION_SRC.indexOf('private applyChestAura(')
            : STATION_SRC.length,
    );
    assert.match(seriesBody, /private applySeriesVisual\(/,
        '要能切出序列帧那一段（挪了函数位置就更新锚点）');
    assert.equal(/node\.setPosition\(0, 0, 0\)/.test(seriesBody), false,
        '序列帧实例不许再出现 `setPosition(0, 0, 0)` —— 那就是"按可见中心对齐"，底边必然不齐');
    assert.match(STATION_SRC, /private seriesBottomLift\(seriesNode: Node\)/,
        '读的是**实例自己**的帧与 UITransform（换 prefab 时尺寸不同，写常量会静默错位）');
});

test('★★视图：静态帧被换掉（宝箱 pop 帧 / 换格）⇒ 同一份实例也要重算纵偏移', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    // 同一个**引用**才叫"同一份预制体"（视图按引用判重）⇒ 两次都传这个对象。
    const prefabAsset = { name: 'TerritoryYymm' };
    renderDecoration(handle, { seriesPrefab: prefabAsset });
    const instance = fixture.stationSeriesInstances[0];
    const before = instance.position.y;
    assert.ok(Math.abs(before - 20.60) <= 0.05, `第一次应按随机资源图算，实得 ${before.toFixed(3)}`);

    // 换成一张满幅帧（画布 212 / trim 212 / offset 0）⇒ 静态图可见底边就在节点底边，地平线抬高
    renderDecoration(handle, {
        seriesPrefab: prefabAsset,
        icon: { rect: { width: 212, height: 212 }, originalSize: { width: 212, height: 212 }, offset: { x: 0, y: 0 } },
    });
    assert.equal(fixture.stationSeriesInstances.length, 1, '换帧不许重建实例（同一份 prefab）');
    assert.notEqual(instance.position.y, before, '换了静态帧就必须重算 —— 还停在旧值就是"两只脚不在一条线上"');
    const iconBottom = -handle.icon.uiTransform!.contentSize.height / 2;
    assert.ok(Math.abs(instance.position.y + fixture.seriesInstanceVisibleBottomY() - iconBottom) <= 1e-6,
        '重算之后仍然要"可见底边相等"');
});
