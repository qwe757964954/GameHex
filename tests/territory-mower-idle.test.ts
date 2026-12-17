/**
 * 领地地图上的**原地割草机**（随机格装饰 `69023`，`extension_down`）间歇动画：
 * 每 15s 前 3s 原地抖动（9Hz 一拉一压）+ 浓烟 8 帧 @10fps，后 12s 冷却回基准并收烟。
 *
 * 用户口径（2026-12-15）：第 235 批做在战斗 `ZCHexView` 的 `extension` 中立资源上；
 * 本条（第 237 批）补领地章节地图上随机格 `333` 的 `69023` 推土机（截图里的割草机）。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import type { FakeNode, FakeSprite } from './helpers/territory-station-fixtures';
import {
    TERRITORY_IDLE_MOWER_BUILDING_IDS,
    TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS,
    TERRITORY_MOWER_IDLE_PERIOD_SECONDS,
    TERRITORY_MOWER_IDLE_PLAY_SECONDS,
    TERRITORY_MOWER_RUMBLE_HZ,
    TERRITORY_MOWER_SMOKE_FPS,
    TERRITORY_MOWER_SMOKE_FRAME_COUNT,
    isTerritoryIdleMowerBuilding,
    territoryMowerIdlePlayElapsed,
    territoryMowerRumbleStretch,
    territoryMowerSmokeFrameIndex,
} from '../assets/script/app/territory/model/TerritoryMowerIdle';
import { TERRITORY_MOWER_SMOKE_ART_ROOT, MOWER_SMOKE_ART_ROOT } from '../assets/script/app/ArtPaths';

const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');
const MAP_ART_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapArt.ts', 'utf8');
const ART_PATHS_SRC = readFileSync('assets/script/app/ArtPaths.ts', 'utf8');
const SMOKE_DIR = 'assets/resources/image/territory/mower_smoke';
const BATTLE_SMOKE_DIR = 'assets/bundles/battle/image/effects/fx_smoke_wheel';

interface SmokeMeta {
    readonly uuid: string;
    readonly subMetas: Record<'6c48a' | 'f9941', {
        readonly uuid: string;
        readonly userData: {
            readonly rawWidth?: number;
            readonly rawHeight?: number;
            readonly width?: number;
            readonly height?: number;
            readonly offsetX?: number;
            readonly offsetY?: number;
            readonly trimX?: number;
            readonly trimY?: number;
            readonly trimType?: string;
        };
    }>;
}

const readMeta = (name: string): SmokeMeta =>
    JSON.parse(readFileSync(`${SMOKE_DIR}/${name}.png.meta`, 'utf8')) as SmokeMeta;

// ============================================================
// 纯函数
// ============================================================

test('时间轴：15s 周期 = 3s 播放 + 12s 冷却；在播给 [0,3) 局部秒，冷却 / 非法 -1', () => {
    assert.equal(TERRITORY_MOWER_IDLE_PLAY_SECONDS, 3);
    assert.equal(TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS, 12);
    assert.equal(TERRITORY_MOWER_IDLE_PERIOD_SECONDS, 15);
    assert.equal(territoryMowerIdlePlayElapsed(0), 0, '起播首帧 local=0（不突然弹）');
    assert.equal(territoryMowerIdlePlayElapsed(2.99), 2.99);
    assert.equal(territoryMowerIdlePlayElapsed(3), -1, '3s 整点进入冷却');
    assert.equal(territoryMowerIdlePlayElapsed(14.99), -1);
    assert.equal(territoryMowerIdlePlayElapsed(15), 0, '15s 重新进入下一轮播放');
    assert.equal(territoryMowerIdlePlayElapsed(16.5), 1.5);
    assert.equal(territoryMowerIdlePlayElapsed(18), -1);
    assert.equal(territoryMowerIdlePlayElapsed(-1), -1);
    assert.equal(territoryMowerIdlePlayElapsed(Number.NaN), -1);
    assert.equal(territoryMowerIdlePlayElapsed(Number.POSITIVE_INFINITY), -1);
});

test('抖动：9Hz 一拉一压对称（scaleX = 1+d / scaleY = 1−d），静止 / 非法归零，起步后收幅', () => {
    assert.equal(TERRITORY_MOWER_RUMBLE_HZ, 9);
    assert.equal(territoryMowerRumbleStretch(0), 0, 't=0 不带抖动');
    assert.equal(territoryMowerRumbleStretch(-0.5), 0);
    assert.equal(territoryMowerRumbleStretch(Number.NaN), 0);
    const quarter = 1 / (TERRITORY_MOWER_RUMBLE_HZ * 4);
    const peak = territoryMowerRumbleStretch(quarter);
    assert.ok(peak > 0.01 && peak <= 0.06, `峰值应在 (0, 0.06] 内（实得 ${peak}）`);
    assert.ok(territoryMowerRumbleStretch(quarter * 3) < 0, '半周期后反向（一拉一压）');
    for (const t of [0.03, 0.17, 0.41, 1.23, 2.5]) {
        const d = territoryMowerRumbleStretch(t);
        assert.ok(Math.abs(d) <= 0.06, `拉伸量必须 ≤ 6%（实得 ${d}）`);
        const stretchX = 1 + d;
        const stretchY = 1 - d;
        assert.ok(Math.abs(stretchX + stretchY - 2) <= 1e-12, '一拉一压对称，不叠加成整体缩放');
    }
    const startPeak = Math.abs(territoryMowerRumbleStretch(quarter));
    const latePeak = Math.abs(territoryMowerRumbleStretch(2 + quarter));
    assert.ok(latePeak < startPeak && latePeak > 0, '起步 0.8s 后收成怠速幅度（仍在抖）');
});

test('浓烟帧序：10fps 循环 8 帧，非法时间 / 空表停在 0', () => {
    assert.equal(TERRITORY_MOWER_SMOKE_FPS, 10);
    assert.equal(TERRITORY_MOWER_SMOKE_FRAME_COUNT, 8);
    assert.equal(territoryMowerSmokeFrameIndex(0), 0);
    assert.equal(territoryMowerSmokeFrameIndex(-1), 0);
    assert.equal(territoryMowerSmokeFrameIndex(Number.NaN), 0);
    assert.equal(territoryMowerSmokeFrameIndex(0.15), 1);
    assert.equal(territoryMowerSmokeFrameIndex(0.75), 7);
    assert.equal(territoryMowerSmokeFrameIndex(0.85), 0, '0.8s 一循环后回到首帧');
    assert.equal(territoryMowerSmokeFrameIndex(1.25, 4), 0, '按实到帧数取模，越界回 0');
    assert.equal(territoryMowerSmokeFrameIndex(0.5, 0), 0, '空帧表不产 NaN/负索引');
});

test('判据：只认 69023 推土机；门 / 篝火 / 空洞 / 非有限值一律 false', () => {
    assert.deepEqual([...TERRITORY_IDLE_MOWER_BUILDING_IDS], [69023]);
    assert.equal(isTerritoryIdleMowerBuilding(69023), true);
    for (const id of [69024, 69025, 69009, 69006, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(isTerritoryIdleMowerBuilding(id), false, `${id} 不该当割草机`);
    }
});

// ============================================================
// 资源 / 数据 / 接线
// ============================================================

test('资源：领地首包有独立 8 帧浓烟（128 画布、trimType none），uuid 新且不撞战斗包', () => {
    assert.equal(TERRITORY_MOWER_SMOKE_ART_ROOT, 'image/territory/mower_smoke');
    assert.ok(ART_PATHS_SRC.includes('image/territory/mower_smoke'));
    assert.ok(!TERRITORY_MOWER_SMOKE_ART_ROOT.startsWith(MOWER_SMOKE_ART_ROOT),
        '不能把领地路径指到 battle 分包的 image/effects/fx_smoke_wheel（会触发整包下载）');
    assert.ok(existsSync(`${SMOKE_DIR}.meta`), '目录 meta 必须有（Cocos 导入目录需要）');
    const dirMeta = JSON.parse(readFileSync(`${SMOKE_DIR}.meta`, 'utf8')) as { importer?: string; uuid?: string };
    assert.equal(dirMeta.importer, 'directory');
    const uuids = new Set<string>();
    for (let i = 0; i < TERRITORY_MOWER_SMOKE_FRAME_COUNT; i += 1) {
        const name = `fx_smokeWheel_${i}`;
        assert.ok(existsSync(`${SMOKE_DIR}/${name}.png`), `${name}.png 缺失`);
        assert.ok(existsSync(`${SMOKE_DIR}/${name}.png.meta`), `${name}.png.meta 缺失`);
        const meta = readMeta(name);
        assert.match(meta.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        assert.ok(!uuids.has(meta.uuid), `${name} uuid 重复`);
        uuids.add(meta.uuid);
        const sf = meta.subMetas.f9941.userData;
        assert.equal(sf.rawWidth, 128);
        assert.equal(sf.rawHeight, 128);
        assert.equal(sf.width, 128, '烟帧是整张 128 画布（trimType none）');
        assert.equal(sf.height, 128);
        assert.equal(sf.offsetX, 0);
        assert.equal(sf.offsetY, 0);
        assert.equal(sf.trimType, 'none');
        const battleUuid = (JSON.parse(readFileSync(`${BATTLE_SMOKE_DIR}/${name}.png.meta`, 'utf8')) as SmokeMeta).uuid;
        assert.notEqual(meta.uuid, battleUuid, '副本必须有独立 uuid（共用 uuid Cocos 会认错资产）');
    }
});

test('地图 / 表：第 1 章随机格 333 是 69023（extension_down，buildSize 0.85）', () => {
    const map = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8')) as {
        randomSites?: { buildingIds?: Record<string, string> };
    };
    assert.equal(map.randomSites?.buildingIds?.['333'], '69023');
    const table = JSON.parse(readFileSync('assets/remoteRef/build.json', 'utf8')) as {
        k: string[];
        v: unknown[][];
    };
    const idIndex = table.k.indexOf('buildId');
    const resourceIndex = table.k.indexOf('buildresource');
    const sizeIndex = table.k.indexOf('buildSize');
    const row = table.v.find((item) => item[idIndex] === 69023);
    assert.ok(row, 'build 表要有 69023');
    assert.match(String(row[resourceIndex]), /extension_down$/);
    assert.equal(Number(row[sizeIndex]), 0.85);
});

test('接线：页面加载 8 帧 · 地图按 buildingId 标 mowerIdle · 视图只在 Icon 下挂 128 烟节点', () => {
    assert.match(ART_PATHS_SRC, /export const TERRITORY_MOWER_SMOKE_ART_ROOT = `\$\{ART_ROOT\}\/territory\/mower_smoke`/);
    assert.match(MAP_ART_SRC, /readonly mowerSmokeFrames\?: readonly SpriteFrame\[\]/);
    assert.match(PAGE_ASSETS_SRC, /loadTerritoryMowerSmokeFrames\(assets\)/);
    assert.match(PAGE_ASSETS_SRC, /spriteFramePath\(TERRITORY_MOWER_SMOKE_ART_ROOT, name\)/);
    assert.match(PAGE_ASSETS_SRC, /seriesBuildings: new Map<number, Prefab>\(\), mowerSmokeFrames/);
    assert.match(MAP_VIEW_SRC, /isTerritoryIdleMowerBuilding\(buildingId\)/);
    assert.match(MAP_VIEW_SRC, /mowerIdle: true,\s*mowerSmokeFrames: input\.art\.mowerSmokeFrames \?\? null/);
    assert.match(STATION_SRC, /sprite\.sizeMode = Sprite\.SizeMode\.CUSTOM/);
    assert.match(STATION_SRC, /sprite\.trim = false/);
    assert.match(STATION_SRC, /this\.mowerIdleStretchX \* pop/);
});

// ============================================================
// 视图行为（VM 发财夹具：真 TerritoryStationView + cc 桩）
// ============================================================

type StationFixture = typeof import('./helpers/territory-station-fixtures');
type StationViewHandle = ReturnType<StationFixture['makeStationView']>;
type StationContent = Parameters<StationViewHandle['view']['render']>[0];

let stationFixture: StationFixture | null = null;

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

/** `extension_down` 真几何（128×128 画布、trim 89×94、offset (−0.5, 2)）。 */
const ICON_FRAME = {
    rect: { width: 89, height: 94 },
    originalSize: { width: 128, height: 128 },
    offset: { x: -0.5, y: 2 },
};
const SMOKE_FRAMES = Array.from({ length: 8 }, (_, index) => ({ name: `fx_smokeWheel_${index}` }));

function renderStation(handle: StationViewHandle, extra: Partial<StationContent> = {}): void {
    handle.view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        ...extra,
    });
}

test('★视图：原地割草机在播放窗口抖动（一拉一压）+ 挂 128 烟节点并逐帧换烟', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    const base = (handle.view as unknown as { iconBaseScale: number }).iconBaseScale;
    assert.ok(base > 0, '基准缩放要先由 applyIconPlacement 写出来');

    handle.view.update(0.05);
    const stretch = territoryMowerRumbleStretch(0.05);
    const icon = handle.icon as FakeNode;
    assert.ok(Math.abs(icon.scale.x - base * (1 + stretch)) <= 1e-9, 'scaleX = base × (1 + d)');
    assert.ok(Math.abs(icon.scale.y - base * (1 - stretch)) <= 1e-9, 'scaleY = base × (1 - d)');
    assert.ok(Math.abs(icon.scale.x + icon.scale.y - 2 * base) <= 1e-9, '一拉一压对称（不是整体缩放）');

    const smokeNode = (handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode;
    const smokeSprite = (handle.view as unknown as { mowerSmokeSprite: (FakeSprite & { spriteFrame: unknown }) | null }).mowerSmokeSprite;
    assert.ok(smokeNode && smokeSprite, '播放窗口内要懒建浓烟节点');
    assert.equal(smokeNode.parent, handle.icon, '浓烟挂在 Icon 下（继承位置 / 归一缩放 / 抖动）');
    assert.equal(smokeNode.active, true);
    assert.deepEqual([smokeNode.position.x, smokeNode.position.y, smokeNode.position.z], [0, 0, 0]);
    assert.equal(smokeNode.uiTransform?.contentSize.width, 128, '烟节点 128×128（= 烟帧画布）');
    assert.equal(smokeNode.uiTransform?.contentSize.height, 128);
    assert.equal(smokeSprite.sizeMode, 0, 'sizeMode = Sprite.SizeMode.CUSTOM（0）');
    assert.equal(smokeSprite.trim, false);
    assert.equal(smokeSprite.spriteFrame, SMOKE_FRAMES[0], '0.05s 停在帧 0');

    handle.view.update(0.1);
    assert.equal(smokeSprite.spriteFrame, SMOKE_FRAMES[1], '0.15s 换到帧 1（10fps）');
    assert.equal(handle.view.update(0.05) as unknown, undefined, 'update 不返回值（保持 void 契约）');
});

test('★视图：3s 后冷却回基准并收烟，15s 重新起播；缺帧只抖不冒烟', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    const base = (handle.view as unknown as { iconBaseScale: number }).iconBaseScale;
    handle.view.update(0.5);
    const smokeNode = (handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode;
    assert.equal(smokeNode?.active, true);
    // 进入冷却（elapsed = 3.5s）
    handle.view.update(3);
    assert.equal((handle.icon as FakeNode).scale.x, base, '冷却回基准 X');
    assert.equal((handle.icon as FakeNode).scale.y, base, '冷却回基准 Y');
    assert.equal(smokeNode?.active, false, '冷却收起烟');
    // 推 12s → elapsed = 15.5s（下一轮播放窗口 0.5s）
    handle.view.update(12);
    assert.equal(smokeNode?.active, true, '15s 重新起播');
    const sprite = (handle.view as unknown as { mowerSmokeSprite: (FakeSprite & { spriteFrame: unknown }) | null }).mowerSmokeSprite;
    assert.equal(sprite?.spriteFrame, SMOKE_FRAMES[territoryMowerSmokeFrameIndex(0.5)]);

    // 缺帧表：只抖不冒烟（不建烟节点）
    const bare = fixture.makeStationView();
    renderStation(bare, { mowerIdle: true, mowerSmokeFrames: [] });
    bare.view.update(0.1);
    assert.equal((bare.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode, null,
        '空帧表不建烟节点');
    const bareBase = (bare.view as unknown as { iconBaseScale: number }).iconBaseScale;
    assert.notEqual((bare.icon as FakeNode).scale.x, bareBase, '缺帧时抖动仍在');
});

test('★视图：换格 / 非割草机取消迭代状态；dispose 拆烟节点', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    const base = (handle.view as unknown as { iconBaseScale: number }).iconBaseScale;
    handle.view.update(0.2);
    const smokeNode = (handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode!;
    assert.equal(smokeNode.active, true);

    // 换到非割草机格：抖动量归零 + 收烟
    renderStation(handle, { mowerIdle: false });
    assert.equal((handle.icon as FakeNode).scale.x, base);
    assert.equal((handle.icon as FakeNode).scale.y, base);
    assert.equal(smokeNode.active, false, '换格收烟');
    handle.view.update(1);
    assert.equal((handle.icon as FakeNode).scale.x, base, '非割草机格 update 不许再抖');

    // 再回到割草机（池化复用同一节点）
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    handle.view.update(0.1);
    assert.equal((handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode, smokeNode,
        '复用同一颗烟节点（不每帧重建）');
    handle.view.dispose();
    assert.equal(smokeNode.isValid, false, 'dispose 要销毁烟节点');
    assert.equal((handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode, null);
});

test('★视图：隐藏格（hidden）不播原地动画；同一份 content 重画不重建烟节点', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES, hidden: true });
    handle.view.update(0.1);
    assert.equal((handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode, null,
        '隐藏格不建烟');
    const base = (handle.view as unknown as { iconBaseScale: number }).iconBaseScale;
    assert.equal((handle.icon as FakeNode).scale.x, base);

    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    handle.view.update(0.1);
    const first = (handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode;
    renderStation(handle, { mowerIdle: true, mowerSmokeFrames: SMOKE_FRAMES });
    handle.view.update(0.1);
    const second = (handle.view as unknown as { mowerSmokeNode: FakeNode | null }).mowerSmokeNode;
    assert.ok(first);
    assert.equal(second, first, '每秒 render 重画不许重建烟节点');
});
