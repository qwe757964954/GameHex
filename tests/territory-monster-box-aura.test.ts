/**
 * 巡逻宝箱 3 级紫 / 4 级金序列帧光环（2026-12-03）。
 *
 * ## 为什么要有这条
 *
 * 这条路**每一环错了都不报错**，表现只是「光环不出现」或「光环跳帧」：
 *
 *   · `.anim` 的 `_values` 抄漏/抄错一帧 ⇒ 播到那一帧闪一下空白，控制台安静；
 *   · 每一帧的 `trimX/trimY` 都不同（`trimThreshold:1` 但 `trimType:none`），
 *     预制若开 `_isTrimmedMode: true` 或 `sizeMode 非 CUSTOM` ⇒ 节点尺寸逐帧变，
 *     光环会跟着一胀一缩；
 *   · 两套素材复制粘贴只改名字 ⇒ 金档放出紫光，肉眼要对比才能发现；
 *   · 光环节点挂到 `Panel` / 挂到 `ChestWhite` 之前 ⇒ 被宝箱图或白层盖掉；
 *   · `wrapMode` 不是 Loop ⇒ 播一圈就停（「持续循环」直接没了）。
 *
 * 所以这里既钉**素材与预制本身**（帧数 / 帧序 / 时长 / 结构 / 两套确实不同），
 * 也钉**面板怎么挂**（宿主 / 层序 / 何时换档 / 关闭时拆）。
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import {
    TERRITORY_MONSTER_BOX_AURA,
    territoryMonsterBoxAuraKey,
    territoryMonsterBoxAuraMapPose,
    territoryMonsterBoxAuraMapScale,
} from '../assets/script/app/territory/model/TerritoryMonsterBoxAura';
import { readPngAlphaBox, type IPngAlphaBox } from './helpers/png-alpha';
import { territoryMonsterBoxArtPath } from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';
import { loadTerritoryMapViewClass, stationRenderWithProjection } from './helpers/territory-map-view-sandbox';
import type { FakeNode } from './helpers/territory-station-fixtures';

const PIC_ROOT = 'assets/resources/image/territory/effect_pic';
const MAP_PIC_ROOT = 'assets/resources/image/territory-aura';
const UI_ROOT = 'assets/resources/ui/territory';
const PANEL_SRC = readFileSync('assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts', 'utf8');
const MAIN_MAP_SRC = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const PANEL_PREFAB = 'assets/resources/ui/territory/TerritoryMonsterBoxPanel.prefab';

/** 档位 → 素材目录（顺序与文件名前缀都与美术交付一致）。 */
const ART_DIR: Record<string, string> = {
    lv3: 'aura_purple',
    lv4: 'aura_gold',
};

/** 档位 → 地图低配素材文件名前缀（128×128，平铺在 `territory-aura/` 下与 `auto-atlas.pac` 同级）。 */
const MAP_ART_PREFIX: Record<string, string> = {
    lv3: 'aura_purple_map_',
    lv4: 'aura_gold_map_',
};

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    _parent?: unknown;
    _children?: { __id__: number }[];
    _components?: { __id__: number }[];
    _layer?: number;
    layer?: unknown;
    node?: { __id__: number };
    _contentSize?: { width: number; height: number };
    _anchorPoint?: { x: number; y: number };
    _sizeMode?: number;
    _isTrimmedMode?: boolean;
    _spriteFrame?: { __uuid__?: string };
    playOnLoad?: boolean;
    _clips?: { __uuid__?: string }[];
    _defaultClip?: { __uuid__?: string };
    [key: string]: unknown;
}

interface IAnimClip {
    sample?: number;
    wrapMode?: number;
    _duration?: number;
    _tracks?: {
        __type__?: string;
        _binding?: { path?: { _paths?: unknown[] } };
        _channel?: { _curve?: { _times?: number[]; _values?: { __uuid__?: string }[] } };
    }[];
}

/** 素材目录里按文件名排好序的帧 uuid（就是 `.anim` 里该出现的顺序）。 */
function frameUuidsOf(folder: string): string[] {
    const files = readdirSync(`${PIC_ROOT}/${folder}`)
        .filter((name) => name.endsWith('.png.meta'))
        .sort();
    return files.map((name) => {
        const meta = JSON.parse(readFileSync(`${PIC_ROOT}/${folder}/${name}`, 'utf8')) as { uuid: string };
        return meta.uuid;
    });
}

/** 地图低配目录（平铺与 `auto-atlas.pac` 同级）里按前缀排好序的帧 uuid。 */
function mapFrameMetaFilesOf(key: string): string[] {
    const prefix = MAP_ART_PREFIX[key];
    return readdirSync(MAP_PIC_ROOT)
        .filter((name) => name.startsWith(prefix) && name.endsWith('.png.meta'))
        .sort();
}

function mapFrameUuidsOf(key: string): string[] {
    return mapFrameMetaFilesOf(key).map((name) => {
        const meta = JSON.parse(readFileSync(`${MAP_PIC_ROOT}/${name}`, 'utf8')) as { uuid: string };
        return meta.uuid;
    });
}

function readPrefab(key: string, forMap = false): IPrefabObject[] {
    const path = forMap
        ? TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key]
        : TERRITORY_MONSTER_BOX_AURA.prefabPath[key];
    return JSON.parse(readFileSync(`${UI_ROOT}/${path.split('/').pop()}.prefab`, 'utf8')) as IPrefabObject[];
}

function readAnim(key: string, forMap = false): IAnimClip {
    const path = forMap
        ? TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key]
        : TERRITORY_MONSTER_BOX_AURA.prefabPath[key];
    return JSON.parse(readFileSync(`${UI_ROOT}/${path.split('/').pop()}.anim`, 'utf8')) as IAnimClip;
}

const KEYS = ['lv3', 'lv4'] as const;

test('素材：两套各 30 帧，`.anim` 的帧数常量与目录一致', () => {
    for (const key of KEYS) {
        const uuids = frameUuidsOf(ART_DIR[key]);
        assert.equal(uuids.length, TERRITORY_MONSTER_BOX_AURA.frames, `${ART_DIR[key]} 帧数与常量不符`);
        assert.equal(new Set(uuids).size, uuids.length, `${ART_DIR[key]} 有重复 uuid（复制 meta 时没换 uuid）`);
    }
});

test('时长：30 帧 ÷ 20fps = 1.5s，`.anim` 的 sample / _duration 与常量三者一致', () => {
    assert.equal(TERRITORY_MONSTER_BOX_AURA.seconds, 1.5);
    for (const key of KEYS) {
        const anim = readAnim(key);
        assert.equal(anim.sample, TERRITORY_MONSTER_BOX_AURA.sample, `${key} 的 sample 与常量不符`);
        assert.equal(anim._duration, TERRITORY_MONSTER_BOX_AURA.seconds, `${key} 的 _duration 与常量不符`);
        assert.equal(anim.wrapMode, 2, `${key} 必须 Loop（1.5s 一圈，播完停在末帧就等于没有循环）`);
    }
});

test('动画轨道：帧序 = 文件名顺序，每帧都指向真实存在的 sprite-frame', () => {
    for (const key of KEYS) {
        const anim = readAnim(key);
        const track = anim._tracks?.[0];
        assert.equal(track?.__type__, 'cc.animation.ObjectTrack');
        assert.deepEqual(track?._binding?.path?._paths, [
            { __type__: 'cc.animation.ComponentPath', component: 'cc.Sprite' },
            'spriteFrame',
        ], `${key} 的轨道必须驱动 cc.Sprite.spriteFrame`);
        const times = track?._channel?._curve?._times ?? [];
        const values = track?._channel?._curve?._values ?? [];
        const uuids = frameUuidsOf(ART_DIR[key]);
        assert.equal(times.length, uuids.length, `${key} 的关键帧数不等于帧数`);
        assert.equal(values.length, uuids.length);
        // 时间轴均匀：第 i 帧在 i / sample 秒
        for (let index = 0; index < times.length; index += 1) {
            assert.ok(Math.abs(times[index] - index / TERRITORY_MONSTER_BOX_AURA.sample) < 1e-6,
                `${key} 第 ${index} 帧的时间不对：${times[index]}`);
            assert.equal(values[index].__uuid__, `${uuids[index]}@f9941`,
                `${key} 第 ${index} 帧贴错了（帧序必须与文件名 _00.._29 一致）`);
        }
        // 末帧 + 一帧 = 一圈：时间轴最后一点必须比总时长短一帧
        assert.ok(Math.abs(times[times.length - 1] - (TERRITORY_MONSTER_BOX_AURA.seconds - 1 / TERRITORY_MONSTER_BOX_AURA.sample)) < 1e-6);
    }
});

test('两套素材不重叠：金档不能放出紫光', () => {
    const purple = new Set(frameUuidsOf(ART_DIR.lv3));
    const gold = frameUuidsOf(ART_DIR.lv4);
    const shared = gold.filter((uuid) => purple.has(uuid));
    assert.equal(shared.length, 0, `金档有 ${shared.length} 帧复用了紫档素材`);
});

test('地图低配素材：两套各 30 帧、128×128、与 territory-aura/auto-atlas.pac 同级平铺且与高清素材 uuid 不重叠', () => {
    const entries = readdirSync(MAP_PIC_ROOT, { withFileTypes: true });
    assert.deepEqual(
        entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
        [],
        'territory-aura 下所有光环帧应与 auto-atlas.pac 同级平铺，不再嵌套子目录',
    );
    const pacMeta = JSON.parse(readFileSync(`${MAP_PIC_ROOT}/auto-atlas.pac.meta`, 'utf8')) as {
        importer?: string;
        userData?: { maxWidth?: number; maxHeight?: number };
    };
    assert.equal(pacMeta.importer, 'auto-atlas', 'territory-aura 必须有独立 auto-atlas.pac');
    assert.equal(pacMeta.userData?.maxWidth, 1024);
    assert.equal(pacMeta.userData?.maxHeight, 1024);

    for (const key of KEYS) {
        const files = mapFrameMetaFilesOf(key);
        const uuids = mapFrameUuidsOf(key);
        assert.equal(uuids.length, TERRITORY_MONSTER_BOX_AURA.frames, `${MAP_ART_PREFIX[key]} 帧数不对`);
        assert.equal(new Set(uuids).size, uuids.length, `${MAP_ART_PREFIX[key]} 有重复 uuid`);
        const high = new Set(frameUuidsOf(ART_DIR[key]));
        assert.equal(uuids.some((uuid) => high.has(uuid)), false, `${MAP_ART_PREFIX[key]} 复用了高清帧 uuid`);
        for (const file of files) {
            const meta = JSON.parse(readFileSync(`${MAP_PIC_ROOT}/${file}`, 'utf8')) as {
                subMetas: Record<string, { importer?: string; userData?: { rawWidth?: number; rawHeight?: number; packable?: boolean } }>;
            };
            const sprite = Object.values(meta.subMetas).find((sub) => sub.importer === 'sprite-frame');
            assert.equal(sprite?.userData?.rawWidth, TERRITORY_MONSTER_BOX_AURA.mapArtCanvas);
            assert.equal(sprite?.userData?.rawHeight, TERRITORY_MONSTER_BOX_AURA.mapArtCanvas);
            assert.equal(sprite?.userData?.packable, true, '地图低配帧必须进独立 territory-aura 图集');
        }
    }
});

test('地图低配动画：帧序 / sample / 1.5s Loop 与高清同一条时间轴', () => {
    for (const key of KEYS) {
        const anim = readAnim(key, true);
        assert.equal(anim.sample, TERRITORY_MONSTER_BOX_AURA.sample);
        assert.equal(anim._duration, TERRITORY_MONSTER_BOX_AURA.seconds);
        assert.equal(anim.wrapMode, 2);
        const track = anim._tracks?.[0];
        const values = track?._channel?._curve?._values ?? [];
        const uuids = mapFrameUuidsOf(key);
        assert.deepEqual(values.map((value) => value.__uuid__), uuids.map((uuid) => `${uuid}@f9941`));
    }
});

test('地图低配预制：结构 / 340 节点 / CUSTOM+trim=false 与高清一致', () => {
    const shape = (forMap: boolean): string => readPrefab('lv3', forMap).map((object) => object.__type__).join('|');
    assert.equal(shape(true), shape(false), '低配只换贴图，结构必须与高清完全一致');
    for (const key of KEYS) {
        const objects = readPrefab(key, true);
        const root = objects[1];
        assert.equal(root._name, TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key].split('/').pop());
        const transform = objects[2];
        assert.equal(transform._contentSize?.width, TERRITORY_MONSTER_BOX_AURA.size);
        assert.equal(transform._contentSize?.height, TERRITORY_MONSTER_BOX_AURA.size);
        const sprite = objects[4];
        assert.equal(sprite._sizeMode, 0);
        assert.equal(sprite._isTrimmedMode, false);
        assert.equal(sprite._spriteFrame?.__uuid__, `${mapFrameUuidsOf(key)[0]}@f9941`);
        const animMeta = JSON.parse(readFileSync(`${UI_ROOT}/${TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key].split('/').pop()}.anim.meta`, 'utf8')) as { uuid: string };
        assert.equal(objects[6]._defaultClip?.__uuid__, animMeta.uuid);
    }
});

test('地图加载走低配、面板仍走高清：两条路径不能串', () => {
    assert.match(MAIN_MAP_SRC, /loadTerritoryPatrolChestAura\(this\.assets, key, true\)/,
        '地图必须显式传 forMap=true');
    assert.match(PANEL_SRC, /TERRITORY_MONSTER_BOX_AURA\.prefabPath\[key\]/,
        '面板必须继续用 320 高清路径');
    assert.doesNotMatch(PANEL_SRC, /mapPrefabPath/, '面板不许误用地图低配');
});

test('预制结构：两套逐字段一致（只有名字 / uuid / 首帧不同）', () => {
    const shape = (key: string): string => {
        const objects = readPrefab(key);
        return objects.map((object) => object.__type__).join('|');
    };
    assert.equal(shape('lv3'), shape('lv4'), '两套预制结构必须一致（用户要求「格式一致的预制」）');
    assert.equal(shape('lv3'), 'cc.Prefab|cc.Node|cc.UITransform|cc.CompPrefabInfo|cc.Sprite|cc.CompPrefabInfo|cc.Animation|cc.CompPrefabInfo|cc.PrefabInfo');
    for (const key of KEYS) {
        const objects = readPrefab(key);
        const root = objects[1];
        assert.equal(root._name, TERRITORY_MONSTER_BOX_AURA.prefabPath[key].split('/').pop());
        assert.equal(root._parent, null);
        assert.equal(root._layer, 33554432, '层必须是 UI_2D');
        assert.equal(root._children?.length ?? 0, 0, '光环节点是单节点');
        const transform = objects[2];
        assert.equal(transform._contentSize?.width, TERRITORY_MONSTER_BOX_AURA.size);
        assert.equal(transform._contentSize?.height, TERRITORY_MONSTER_BOX_AURA.size);
        assert.equal(transform._anchorPoint?.x, 0.5);
        assert.equal(transform._anchorPoint?.y, 0.5, '锚点居中，光环才与宝箱同心');
        const sprite = objects[4];
        assert.equal(sprite.node?.__id__, 1);
        assert.equal(sprite._sizeMode, 0, 'CUSTOM：逐帧 trim 不同，交给节点尺寸，不然光环会一胀一缩');
        assert.equal(sprite._isTrimmedMode, false, 'trim 必须关，按 320 见方原画布画');
        const animation = objects[6];
        assert.equal(animation.playOnLoad, true, '挂上去就自己转，视图不必再调 play');
        assert.equal(animation._clips?.length, 1);
        assert.equal(animation._defaultClip?.__uuid__, animation._clips?.[0].__uuid__, 'defaultClip 必须就是 _clips 里那条');
    }
});

test('预制与动画互相指认：_defaultClip 的 uuid 就是同名 .anim 的 meta uuid', () => {
    for (const key of KEYS) {
        const name = TERRITORY_MONSTER_BOX_AURA.prefabPath[key].split('/').pop();
        const animMeta = JSON.parse(readFileSync(`${UI_ROOT}/${name}.anim.meta`, 'utf8')) as { uuid: string };
        const prefabMeta = JSON.parse(readFileSync(`${UI_ROOT}/${name}.prefab.meta`, 'utf8')) as { uuid: string; userData?: { syncNodeName?: string } };
        assert.equal(prefabMeta.userData?.syncNodeName, name);
        const objects = readPrefab(key);
        assert.equal(objects[6]._defaultClip?.__uuid__, animMeta.uuid);
        // 首帧 = 动画第 0 帧，循环接缝处不会跳一下
        assert.equal(objects[4]._spriteFrame?.__uuid__, `${frameUuidsOf(ART_DIR[key])[0]}@f9941`);
    }
});

test('等级映射：1/2 不挂，3 紫，4 及以上金，非法等级不挂', () => {
    assert.equal(territoryMonsterBoxAuraKey(0), null);
    assert.equal(territoryMonsterBoxAuraKey(1), null);
    assert.equal(territoryMonsterBoxAuraKey(2), null);
    assert.equal(territoryMonsterBoxAuraKey(TERRITORY_MONSTER_BOX_AURA.firstLv), 'lv3');
    assert.equal(territoryMonsterBoxAuraKey(3.9), 'lv3', '等级取整，不会因为小数跳到金档');
    assert.equal(territoryMonsterBoxAuraKey(TERRITORY_MONSTER_BOX_AURA.goldLv), 'lv4');
    assert.equal(territoryMonsterBoxAuraKey(5), 'lv4');
    // NaN / Infinity：`NaN < 3` 是 false，不夹掉就会被判成最高档 ⇒ 没等级也发光
    assert.equal(territoryMonsterBoxAuraKey(Number.NaN), null);
    assert.equal(territoryMonsterBoxAuraKey(Number.POSITIVE_INFINITY), null);
    assert.equal(territoryMonsterBoxAuraKey(Number.NEGATIVE_INFINITY), null);
});

test('光环比宝箱大一圈：340 对 192，且不会溢出面板', () => {
    const chest = JSON.parse(readFileSync(PANEL_PREFAB, 'utf8')) as IPrefabObject[];
    const node = chest.find((object) => object.__type__ === 'cc.Node' && object._name === 'ChestModel');
    assert.ok(node, '面板预制里没有 ChestModel');
    const size = node._components
        .map((entry) => chest[entry.__id__])
        .find((component) => component.__type__ === 'cc.UITransform')?._contentSize;
    assert.equal(size?.width, 192, '宝箱本体尺寸变了就要重新核光环大小');
    const ratio = TERRITORY_MONSTER_BOX_AURA.size / 192;
    assert.ok(ratio > 1.2 && ratio < 2.4, `光环 / 宝箱 = ${ratio.toFixed(2)}，超出「露出一圈」的范围`);
});

test('面板：不预取两档，只按当前等级懒加载（1/2 级不为光环付显存）', () => {
    assert.match(PANEL_SRC, /TERRITORY_MONSTER_BOX_AURA\.prefabPath/,
        '面板必须从 model 的常量表取路径，不许自己写字符串');
    assert.doesNotMatch(PANEL_SRC, /prefetchChestAuras/, '旧的双档预取必须删掉');
    assert.match(PANEL_SRC, /private syncChestAura\(lv: number\): void \{[\s\S]{0,900}?this\.loadChestAura\(key\);/,
        '缺档时由当前等级触发单档加载');
    assert.match(PANEL_SRC, /private loadChestAura\(key: TerritoryMonsterBoxAuraKey\): void/,
        '加载入口按档位收敛为单个');
});

test('面板：光环挂在宝箱本体之下、压在兄弟末尾（白层盖不住）', () => {
    assert.match(PANEL_SRC, /private syncChestAura\(lv: number\): void \{[\s\S]{0,600}?const host: Node \| null = this\.chestSprite\?\.node \?\? null;/,
        '宿主必须是宝箱本体（ChestModel），挂到 Panel 就跑到面板中间去了');
    assert.match(PANEL_SRC, /host\.addChild\(node\);[\s\S]{0,120}?node\.setPosition\(0, 0, 0\);/,
        '光环要与宝箱同心');
    assert.match(PANEL_SRC, /private raiseChestAura\(\): void \{[\s\S]{0,400}?node\.setSiblingIndex\(host\.children\.length - 1\)/,
        '排到兄弟最后才是「特效在宝箱的上层」');
    assert.match(PANEL_SRC, /node\.name = TERRITORY_MONSTER_BOX_AURA.name;/);
    // 换档时必须拆掉旧档，否则紫圈会套在 4 级金箱上
    assert.match(PANEL_SRC, /if \(this\.auraNode && this\.auraNode\.isValid && this\.auraKey === key\) \{[\s\S]{0,200}?return;/);
    assert.match(PANEL_SRC, /private dropChestAura\(\): void \{[\s\S]{0,200}?this\.auraNode\.destroy\(\)/);
});

test('面板：渲染、开盖揭晓、关闭三处都要同步等级', () => {
    // ① 每次重绘都按当前等级挂（打开 / 换格 / 摇奖收尾都会走 renderContent）
    assert.match(PANEL_SRC, /this\.chestSprite\.node\.active = content\.chestIcon !== null;[\s\S]{0,160}?this\.syncChestAura\(content\.lv\);/);
    // ② 摇奖揭晓那一刻跟着本体一起换档
    assert.match(PANEL_SRC, /this\.syncChestWhite\(\);[\s\S]{0,200}?this\.syncChestAura\(this\.pendingContent\?\.lv \?\? 0\);/,
        '揭晓时只换宝箱图不换光环 ⇒ 紫圈套金箱');
    // ③ 关闭时拆掉，并把预制缓存清空（作用域跟着 dispose）
    assert.match(PANEL_SRC, /protected onClose\(\): void \{[\s\S]{0,400}?this\.dropChestAura\(\);[\s\S]{0,200}?this\.auraPrefabs = \{\};/);
});

test('面板：拿不到预制只少一层光，不许抛错', () => {
    assert.match(PANEL_SRC, /宝箱光环预制加载失败，跳过光环/);
    assert.match(PANEL_SRC, /宝箱光环实例化失败，跳过光环/);
    // 加载晚到时按当前等级补挂一次
    assert.match(PANEL_SRC, /this\.auraPrefabs\[key\] = prefab;[\s\S]{0,200}?this\.syncChestAura\(this\.content\.lv\);/);
});

test('面板：运行时节点名与常量一致，避免与白层 / 星虚影撞名', () => {
    assert.equal(TERRITORY_MONSTER_BOX_AURA.name, 'ChestAura');
    assert.notEqual(TERRITORY_MONSTER_BOX_AURA.name, 'ChestWhite');
    assert.notEqual(TERRITORY_MONSTER_BOX_AURA.name, 'StarGhost');
    assert.notEqual(TERRITORY_MONSTER_BOX_AURA.name, 'NumShine');
});

// =============================================================================
// 地图侧：格子上的巡逻宝箱也挂同一套光环（2026-12-03 第 99 批）
// =============================================================================

interface IPatrolRenderOptions {
    readonly lv?: number;
    readonly passed?: boolean;
    readonly patrolId?: number | null;
    readonly art?: Record<string, unknown>;
}

/** 跑一次真实的 `stationRenderOf`（站点状态由发布帧投影算出，不手写）。 */
function renderPatrol(options: IPatrolRenderOptions = {}): Record<string, unknown> {
    const MapView = loadTerritoryMapViewClass() as new () => {
        stationRenderOf: (site: unknown, input: unknown) => Record<string, unknown>;
    };
    const view = new MapView();
    const cellId = 401;
    const site = {
        id: 'patrolChest_1',
        type: 'patrolChest',
        cellId,
        battleId: 60001,
        patrolId: options.patrolId === undefined ? 50021 : options.patrolId ?? undefined,
        buildingId: '69021',
        unlock: { silverCost: 10, staminaCost: 5 },
    };
    const art = options.art ?? {
        patrolChestFrames: new Map([1, 2, 3, 4].map(lv => [lv, `closed-L${lv}`])),
        patrolChestIconScale: 0.82,
        patrolChestAuras: new Map([['lv3', 'aura-purple'], ['lv4', 'aura-gold']]),
    };
    const input = {
        map: { id: 'monster_box_aura', sites: [site] },
        stageByCell: new Map(),
        art,
        wallet: { silver: 999, stamina: 999 },
        siteOpenableCells: [],
        pendingFixedResourceCells: [],
        monsterBoxes: options.lv === undefined ? [] : [{ cellId, lv: options.lv }],
        patrolPassedCells: options.passed ? new Set([cellId]) : new Set<number>(),
        progress: {
            isCellUnlocked: () => true,
            isOwned: () => options.passed === true,
            isAreaPassed: () => false,
            isDisabled: () => false,
            explorationAt: () => null,
            checkUnlock: () => ({ ok: true }),
        },
    };
    return stationRenderWithProjection(view)(site, input);
}

test('地图·表现：3 级给紫、4 级给金，2 级与快照没到一律不给', () => {
    assert.equal(renderPatrol({ lv: 3 }).auraPrefab, 'aura-purple');
    assert.equal(renderPatrol({ lv: 4 }).auraPrefab, 'aura-gold');
    // 186g：通过后模型整张撤掉 ⇒ 光环跟着收（不然就剩一圈紫光套在空地上）。
    // 「不挂」在渲染结果里是 `undefined`（可选字段），不是 `null` —— 与光圈为 null 同义。
    assert.equal(renderPatrol({ lv: 3, passed: true }).auraPrefab ?? null, null);
    assert.equal(renderPatrol({ lv: 2 }).auraPrefab, null, '2 级不该有光环');
    assert.equal(renderPatrol({ lv: 1 }).auraPrefab, null);
    assert.equal(renderPatrol({}).auraPrefab, null,
        '快照没到（lv=0）：模型图可以按 1 档画，光环**不能**跟着瞎给');
});

test('地图·表现：光环只给锚点格，兄弟格与「表里没这一档」都不给', () => {
    // 可选字段：数据层「不给」写的是 `undefined`（不是 `null`）—— 与「光圈为 null」同义，
    // 这里统一归一成 `null` 再断言，免得把一个语义问题写成两种期望值。
    const auraOf = (options: IPatrolRenderOptions = {}): unknown => renderPatrol(options).auraPrefab ?? null;
    assert.equal(auraOf({ lv: 3, patrolId: null }), null,
        '没有 patrolId 的兄弟格连箱子都不画，更不许带光圈');
    // 预制体加载失败 / 老夹具不传表 ⇒ 只少一层光，图标与交互照旧。
    const noAura = {
        patrolChestFrames: new Map([1, 2, 3, 4].map(lv => [lv, `closed-L${lv}`])),
        patrolChestIconScale: 0.82,
    };
    assert.equal(auraOf({ lv: 4, art: noAura }), null);
    assert.equal(renderPatrol({ lv: 4, art: noAura }).icon, 'closed-L4', '光环缺席不影响宝箱图');
    const onlyGold = { ...noAura, patrolChestAuras: new Map([['lv4', 'aura-gold']]) };
    assert.equal(auraOf({ lv: 3, art: onlyGold }), null, '紫档没加载到 ⇒ 3 级只少光');
    assert.equal(auraOf({ lv: 4, art: onlyGold }), 'aura-gold');
});

test('地图·资源：页面只留空表，地图按本章实际等级懒加载单档', () => {
    const pageAssets = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');
    assert.match(pageAssets, /TERRITORY_MONSTER_BOX_AURA.prefabPath\[key\]/,
        '路径必须从模型表取（与弹窗同源），不许在这里再写一份字符串');
    assert.doesNotMatch(pageAssets, /loadPatrolChestAuras\(assets\)/, '页面不许再预载两档');
    assert.match(pageAssets, /patrolChestAuras: new Map(?:<[^>]+>)?\(\)/, '装配结果先给空表');
    assert.match(pageAssets, /export async function loadTerritoryPatrolChestAura\(/, '单档加载入口要可被地图复用');
    assert.match(MAIN_MAP_SRC, /territoryMonsterBoxAuraKey\(box\.lv\)/, '按服务端权威等级判档');
    assert.match(MAIN_MAP_SRC, /loadTerritoryPatrolChestAura\(this\.assets, key, true\)/, '地图只加载本章出现的那一档（低配）');
    assert.match(MAIN_MAP_SRC, /private requestLazyAura\(key: TerritoryMonsterBoxAuraKey\): void/);
    // 与弹窗用的是同两个文件：两边各抄一份路径，改名后就是一边亮一边不亮。
    for (const key of ['lv3', 'lv4'] as const) {
        assert.equal(TERRITORY_MONSTER_BOX_AURA.prefabPath[key].includes('TerritoryMonsterBoxAura'), true);
    }
});

/** 惰性加载站点夹具（同 `territory-campfire.test.ts` 的理由）。 */
type StationFixture = typeof import('./helpers/territory-station-fixtures');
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

/** 宝箱图的假帧：`applyIconPlacement` 要读 `originalSize` / `rect` / `offset`。 */
const CHEST_FRAME = {
    rect: { width: 196, height: 196 },
    originalSize: { width: 212, height: 212 },
    offset: { x: 0, y: 0 },
};

type StationHandle = ReturnType<StationFixture['makeStationView']>;

function renderChest(handle: StationHandle, auraPrefab: unknown): void {
    handle.view.render({
        site: null,
        icon: CHEST_FRAME as never,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        auraPrefab: auraPrefab as never,
    });
}

test('地图·视图：光环挂在 Icon 之下、落点 / 缩放取自 pose，且**不关**宝箱图', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    renderChest(handle, { name: 'TerritoryMonsterBoxAuraLv3' });

    assert.equal(fixture.stationSeriesInstances.length, 1, '这一帧应该造一个光环实例');
    const instance: FakeNode = fixture.stationSeriesInstances[0];
    assert.equal(instance.parent, handle.icon, '光环必须挂在 Icon 之下（位置 / 归一化缩放 / 抖动 / 淡入全部白嫖）');
    const iconSize = handle.icon.uiTransform!.contentSize.width;
    const pose = territoryMonsterBoxAuraMapPose(iconSize);
    assert.ok(Math.abs(instance.position.x - pose.x) <= 1e-6,
        `横向要按 pose 落位（对齐箱心），实得 ${instance.position.x.toFixed(3)} / 期望 ${pose.x.toFixed(3)}`);
    assert.ok(Math.abs(instance.position.y - pose.y) <= 1e-6,
        `纵向要按 pose 抬到「可见底边贴箱底」，实得 ${instance.position.y.toFixed(3)} / 期望 ${pose.y.toFixed(3)}`);
    assert.ok(instance.position.y > 0, '箱底在 Icon 中心之下 ⇒ 光环节点必须往上抬（2026-12-03 之前是 (0,0)）');
    assert.ok(Math.abs(instance.scale.y - pose.scaleY) <= 1e-6);
    assert.ok(Math.abs(instance.scale.x - pose.scaleX) <= 1e-6);
    assert.ok(instance.scale.x < instance.scale.y, 'X 必须比 Y 窄一点（「轻微压缩宽度」）');
    assert.ok(Math.abs(instance.scale.y / territoryMonsterBoxAuraMapScale(iconSize) - TERRITORY_MONSTER_BOX_AURA.mapShrink) < 1e-9,
        'Y 缩放 = 弹窗比例 × SHRINK');
    assert.equal(handle.iconSprite.enabled, true,
        '与序列帧建筑相反：光环是叠层，宝箱图必须照样画（关掉就只剩一圈光）');
});

test('地图·视图：同一档重画不重建，换档拆旧的，换格 / dispose 拆干净', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    const purple = { name: 'TerritoryMonsterBoxAuraLv3' };
    renderChest(handle, purple);
    const first: FakeNode = fixture.stationSeriesInstances[0];
    renderChest(handle, purple);
    renderChest(handle, purple);
    assert.equal(fixture.stationSeriesInstances.length, 1, '同一档每帧重画不许重建（地图每秒重画一次）');
    assert.equal(fixture.stationSeriesInstances[0], first);

    // 升级到 4 级：紫必须拆掉，否则紫圈套金箱。
    const gold = { name: 'TerritoryMonsterBoxAuraLv4' };
    renderChest(handle, gold);
    assert.equal(first.isValid, false, '换档必须销毁旧档');
    assert.equal(first.destroyCount, 1, '只许销毁一次');
    assert.equal(fixture.stationSeriesInstances.length, 2);
    const second: FakeNode = fixture.stationSeriesInstances[1];
    assert.equal(second.parent, handle.icon);

    // 掉回 1/2 级（`auraPrefab = null`）：一个不剩，宝箱图还在。
    renderChest(handle, null);
    assert.equal(second.isValid, false, '不再给预制体时也要拆');
    assert.equal(handle.iconSprite.enabled, true, '拆掉光环不许把宝箱图一起关掉');

    // 池化复用：再挂一次然后 dispose ⇒ 实例不许留在地图上。
    renderChest(handle, gold);
    const third: FakeNode = fixture.stationSeriesInstances[2];
    handle.view.dispose();
    assert.equal(third.isValid, false, 'dispose 要拆掉挂在共享层 Icon 下的实例');
});

test('地图·视图：没有静态帧（未解锁 / 查不到图）时连实例都不建', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationSeriesInstances.length = 0;
    const handle = fixture.makeStationView();
    handle.view.render({
        site: null,
        icon: null,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        auraPrefab: { name: 'TerritoryMonsterBoxAuraLv3' } as never,
    });
    assert.equal(fixture.stationSeriesInstances.length, 0,
        '没有宝箱图就没有「套在箱子上的光」——一块空地上转光圈比少一层光更糟');
});

test('地图·缩放换算：128 ⇒ 2/3，非法边长退回 1', () => {
    assert.ok(Math.abs(territoryMonsterBoxAuraMapScale(128) - 2 / 3) <= 1e-9);
    assert.equal(territoryMonsterBoxAuraMapScale(TERRITORY_MONSTER_BOX_AURA.chestPx), 1,
        '边长正好等于弹窗宝箱时为 1（原点对原点）');
    assert.equal(territoryMonsterBoxAuraMapScale(0), 1, '量不到尺寸时不缩，不产 NaN');
    assert.equal(territoryMonsterBoxAuraMapScale(Number.NaN), 1);
    // 地图那只宝箱确实是 128 见方（`TerritoryStation.prefab` 的 `Icon`），改了这个数要重核。
    const station = JSON.parse(readFileSync('assets/resources/ui/territory/TerritoryStation.prefab', 'utf8')) as IPrefabObject[];
    const icon = station.find((object) => object.__type__ === 'cc.Node' && object._name === 'Icon');
    const size = icon?._components
        ?.map((entry) => station[entry.__id__])
        .find((component) => component.__type__ === 'cc.UITransform')?._contentSize;
    assert.equal(size?.width, 128, 'Icon 边长变了就要重核地图侧光环的缩放');
    // 宝箱图同规格（212 画布）：换成别的画布，`Icon` 局部空间里的「箱子宽」就不再是 128。
    assert.equal(territoryMonsterBoxArtPath(3).endsWith('territory_monsterBox_L3/spriteFrame'), true);
});

void CHEST_FRAME;

// ============================================================
// 六、地图侧落位（2026-12-03：对齐 / 缩小 / 压宽 / 底边贴箱底）
// ============================================================
//
// 用户原话：「巡逻宝箱的特效对齐，缩小，并且轻微压缩宽度，初始位置上移和宝箱底部对齐」。
//
// 这一组**回到 PNG 本身量**（不抄模型里的数字）：光环「看起来多大、落在哪」只取决于
// 素材的可见范围和节点的缩放，而这两样都能被换图 / 改 prefab 静默换掉（不报错、只是错位）。
// 所以：
//   ① 30 帧并集 = 模型里的 `ART_BOX`（按单帧算会小一半，按单帧 trim 算会逐帧胀缩）；
//   ② 八张宝箱图共用同一条可见底边（箱底 = 那个稳锚点）；
//   ③ pose 换算出来的可见盒：底边贴箱底、高 ≈ 1.4 倍、宽 ≈ 1.1 倍、X 比 Y 窄。

const CHEST_ART_DIR = 'assets/resources/image/territory/buildings';

/**
 * 「可见」的 alpha 门槛（≈16%）。
 *
 * 🔴 不能用默认的 0：星屑与宝箱都带一层软过渡，`alpha > 0` 会把整张画布都算进来
 * （实测光环在 `alpha > 8` 时并集就顶到画布上沿 320）⇒ 按它缩放等于「按透明边缩」，
 * 光环会缩过头、底边也对不上箱子。40 是肉眼能读出来的那一圈。
 */
const VISIBLE_ALPHA = 40;

/** 一套素材 30 帧可见范围的**并集**（画布坐标，y 向上、右边 / 上边开区间）。 */
function auraArtUnion(folder: string): IPngAlphaBox {
    const files = readdirSync(`${PIC_ROOT}/${folder}`).filter((name) => name.endsWith('.png')).sort();
    assert.ok(files.length > 0, `${folder} 里没有帧`);
    const boxes = files.map((name) => readPngAlphaBox(`${PIC_ROOT}/${folder}/${name}`, VISIBLE_ALPHA));
    return {
        width: boxes[0].width,
        height: boxes[0].height,
        left: Math.min(...boxes.map((box) => box.left)),
        right: Math.max(...boxes.map((box) => box.right)),
        bottom: Math.min(...boxes.map((box) => box.bottom)),
        top: Math.max(...boxes.map((box) => box.top)),
    };
}

test('★★素材：光环可见范围并集 = 模型里的 274×308（紫 / 金两档都要装得下）', () => {
    for (const key of KEYS) {
        const box = auraArtUnion(ART_DIR[key]);
        assert.equal(box.width, TERRITORY_MONSTER_BOX_AURA.artCanvas, `${key} 画布边长变了`);
        assert.equal(box.height, TERRITORY_MONSTER_BOX_AURA.artCanvas);
        assert.ok(Math.abs(box.left - TERRITORY_MONSTER_BOX_AURA.artBox.left) <= 1,
            `${key} 左沿 ${box.left} 与常量 ${TERRITORY_MONSTER_BOX_AURA.artBox.left} 不符`);
        assert.ok(Math.abs(box.right - TERRITORY_MONSTER_BOX_AURA.artBox.right) <= 1,
            `${key} 右沿 ${box.right} 与常量 ${TERRITORY_MONSTER_BOX_AURA.artBox.right} 不符`);
        assert.ok(Math.abs(box.bottom - TERRITORY_MONSTER_BOX_AURA.artBox.bottom) <= 1,
            `${key} 下沿 ${box.bottom} 与常量 ${TERRITORY_MONSTER_BOX_AURA.artBox.bottom} 不符`);
        // 常量取两档较大的那一份（金档比紫档低 3px）⇒ 只许「盖得住」，不许写大太多。
        assert.ok(TERRITORY_MONSTER_BOX_AURA.artBox.top >= box.top, `常量上沿要盖住 ${key}`);
        assert.ok(TERRITORY_MONSTER_BOX_AURA.artBox.top - box.top <= 4,
            `${key} 上沿 ${box.top} 比常量低太多：常量要按素材重测，别写个大数糊过去`);
    }
});

test('★★素材：四档闭合共用同一条可见底边 / 左右沿（换等级时箱底不动）', () => {
    // 🔴 2026-12-11 第 186g 批起地图只用闭合版：开盖图 `...Open_L*` 不再加载，
    // 通过后整张撤掉，所以「闭合 ↔ 开盖共用底边」那条规格随之作废；
    // 仍然要守的是 **四档之间** 对齐 —— 服务端快照换档（1→4）时箱子不许跳。
    const left = 45;
    const right = 169;
    const bottoms = new Set<number>();
    for (const lv of [1, 2, 3, 4]) {
        const name = `territory_monsterBox_L${lv}.png`;
        const box = readPngAlphaBox(`${CHEST_ART_DIR}/${name}`, VISIBLE_ALPHA);
        assert.equal(box.width, 212, `${name} 画布不是 212（Icon 里铺满 128 的前提）`);
        assert.equal(box.left, left, `${name} 左沿变了：光环的横向对齐会跟着偏`);
        assert.equal(box.right, right, `${name} 右沿变了`);
        bottoms.add(box.bottom);
    }
    assert.equal(bottoms.size, 1, `四档的可见底边不一致：${[...bottoms].join(' / ')}`);

    // 底边 / 中心换算成「÷ Icon 边长」的比例，与模型常量对表（容差 0.1px @128）。
    const [bottom] = [...bottoms];
    const half = 212 / 2;
    const localBottom = (bottom - half) * (128 / 212);
    const localCenterX = ((left + right) / 2 - half) * (128 / 212);
    assert.ok(Math.abs(localBottom / 128 - TERRITORY_MONSTER_BOX_AURA.chestBottomRatio) * 128 <= 0.1,
        `箱底比例不符：实测 ${(localBottom / 128).toFixed(5)}，常量 ${TERRITORY_MONSTER_BOX_AURA.chestBottomRatio.toFixed(5)}`);
    assert.ok(Math.abs(localCenterX / 128 - TERRITORY_MONSTER_BOX_AURA.chestCenterXRatio) * 128 <= 0.1,
        `箱心横向比例不符：实测 ${(localCenterX / 128).toFixed(5)}`);
});

test('★★落位：可见底边贴箱底、高 ≈ 1.4 倍、宽 ≈ 1.1 倍、X 比 Y 窄 8%', () => {
    const aura = auraArtUnion(ART_DIR.lv3);
    const chest = readPngAlphaBox(`${CHEST_ART_DIR}/territory_monsterBox_L3.png`, VISIBLE_ALPHA);
    const iconSize = 128;
    const chestScale = iconSize / chest.width;
    const chestHalf = chest.height / 2;
    const chestBottom = (chest.bottom - chestHalf) * chestScale;
    const chestHeight = (chest.top - chest.bottom) * chestScale;
    const chestWidth = (chest.right - chest.left) * chestScale;

    // 把 pose 换算成「可见盒在 Icon 局部空间里的四条边」。
    const pose = territoryMonsterBoxAuraMapPose(iconSize);
    const artToNode = TERRITORY_MONSTER_BOX_AURA.size / TERRITORY_MONSTER_BOX_AURA.artCanvas;
    const pxX = artToNode * pose.scaleX;
    const pxY = artToNode * pose.scaleY;
    const half = TERRITORY_MONSTER_BOX_AURA.artCanvas / 2;
    const bottom = pose.y + (aura.bottom - half) * pxY;
    const top = pose.y + (aura.top - half) * pxY;
    const left = pose.x + (aura.left - half) * pxX;
    const right = pose.x + (aura.right - half) * pxX;

    assert.ok(Math.abs(bottom - chestBottom) <= 1.0,
        `光环可见底边 ${bottom.toFixed(2)} 要贴在箱底 ${chestBottom.toFixed(2)} 上（±1px）`);
    const heightRatio = (top - bottom) / chestHeight;
    const widthRatio = (right - left) / chestWidth;
    assert.ok(heightRatio > 1.3 && heightRatio < 1.55,
        `光环高 ${heightRatio.toFixed(2)} × 宝箱：需求是「缩小」到一圈星屑，别缩成贴纸也别铺满格`);
    assert.ok(widthRatio > 1.05 && widthRatio < 1.25,
        `光环宽 ${widthRatio.toFixed(2)} × 宝箱：比箱子宽一点就够，再宽就盖到邻格`);
    assert.ok(widthRatio < heightRatio, '横向必须比纵向收得更紧 —— 这就是「轻微压缩宽度」');
    assert.ok(Math.abs(pose.scaleX / pose.scaleY - TERRITORY_MONSTER_BOX_AURA.mapSquashX) < 1e-9,
        '`SQUASH_X` 必须原样作用在 X 上（不是先缩 Y 再等比）');
    // 顶边不许顶到上一格：半格可见高 ≈ 90/2。
    assert.ok(top - chestBottom < 128, `光环总高 ${(top - chestBottom).toFixed(1)} 超过一格（128），会盖到上一格`);
});

test('★落位：换 Icon 边长时，底边对齐与「倍数」都成比例（不是写死 10px）', () => {
    const aura = auraArtUnion(ART_DIR.lv3);
    const artToNode = TERRITORY_MONSTER_BOX_AURA.size / TERRITORY_MONSTER_BOX_AURA.artCanvas;
    const half = TERRITORY_MONSTER_BOX_AURA.artCanvas / 2;
    const sample = [96, 128, 192, 256].map((iconSize) => {
        const pose = territoryMonsterBoxAuraMapPose(iconSize);
        const bottom = pose.y + (aura.bottom - half) * artToNode * pose.scaleY;
        return { iconSize, pose, gap: bottom - TERRITORY_MONSTER_BOX_AURA.chestBottomRatio * iconSize };
    });
    for (const { iconSize, pose, gap } of sample) {
        assert.ok(Math.abs(gap) <= 1.0, `Icon ${iconSize} 时底边差 ${gap.toFixed(2)}px`);
        // 缩放始终 = 弹窗比例 × SHRINK，X 再乘 SQUASH。
        assert.ok(Math.abs(pose.scaleY - iconSize / TERRITORY_MONSTER_BOX_AURA.chestPx * TERRITORY_MONSTER_BOX_AURA.mapShrink) < 1e-9);
        assert.ok(Math.abs(pose.x - sample[1].pose.x * iconSize / 128) < 1e-6, '横向偏移要成比例');
    }
    // 非法入参：不产 NaN（`setPosition(NaN)` 会让节点整块消失，控制台零报错）。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const pose = territoryMonsterBoxAuraMapPose(bad);
        assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.y), `入参 ${bad} 产出了 NaN`);
        assert.ok(Number.isFinite(pose.scaleX) && Number.isFinite(pose.scaleY));
    }
});
