/**
 * 包体收缩守卫（2026-12-25）：选中框九宫格化 + 已确认未使用旧图清理。
 *
 * - 九宫格：`tower/xuanzhong`（168×231 → 72×71，border 36/36/35/34）
 *   与 `resources/image/main/panel/leveltip/xunazhong`（192×265 → 59×59，border 29/29/29/29）
 *   在原始显示尺寸 1:1 九宫重建逐像素 diff = 0；TowerPage 4 处 / EnemyCard 1 处 Sprite 改 SLICED。
 * - 第二批九宫格：tower/store/wall/chest/bigmap 共 14 张面板与底板缩为 1px 中心母图，原生显示尺寸重建逐像素 diff = 0；
 *   对应 prefab 的 Sprite 全部改 SLICED，节点显示尺寸不变。
 * - 超大图标：TowerPage 4 张 `tower_19001..19004` 从 1391~1517px 缩至最长边 196px（仅用于 28px/73px 显示），
 *   meta 尺寸/vertices 与 frame 名称同步，仍供 `pieceFrames` 与直接 Sprite 引用。
 * - 未使用清理：39 张全库零引用旧图已 `svn delete`（保留 13 张测试/文档契约与成对状态图，不动）。
 *   契约保留：战斗特效整目录帧、zdbg1.jpg 地图编辑器底图、territory_monsterBoxOpen_L1..4、
 *   sevenDay/sd_row_title_bg、militia/talent-tab-off（talent-* 成对页签状态图）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetExists, assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const SPECS = [
    {
        name: 'xuanzhong',
        image: 'image/tower/xuanzhong.png',
        prefab: 'ui/Tower/TowerPage.prefab',
        node: 'Selected',
        count: 4,
        orig: [168, 231],
        mother: [72, 71],
        border: [36, 36, 35, 34],
    },
    {
        name: 'xunazhong',
        image: 'image/main/panel/leveltip/xunazhong.png',
        prefab: 'ui/common/EnemyCard.prefab',
        node: 'SelectedFrame',
        count: 1,
        orig: [192, 265],
        mother: [59, 59],
        border: [29, 29, 29, 29],
    },
] as const;

function spriteMeta(rel: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(assetPath(rel + '.meta'), 'utf8')) as {
        subMetas: Record<string, { uuid: string; userData: Obj }>;
    };
    return { frameUuid: meta.subMetas.f9941.uuid, data: meta.subMetas.f9941.userData };
}

function pngSize(rel: string): [number, number] {
    const buf = readFileSync(assetPath(rel));
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${rel} 不是合法 PNG`);
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function readPrefab(rel: string): Obj[] {
    return JSON.parse(readFileSync(assetPath(rel), 'utf8')) as Obj[];
}

function spriteOwner(prefab: Obj[], sprite: Obj): { name: string; size: [number, number] } {
    const index = prefab.indexOf(sprite);
    const node = prefab.find((entry) => entry?.__type__ === 'cc.Node'
        && (entry._components ?? []).some((ref: Obj) => ref.__id__ === index));
    assert.ok(node, 'Sprite 找不到归属节点');
    const transform = (node._components ?? [])
        .map((ref: Obj) => prefab[ref.__id__])
        .find((entry: Obj) => entry?.__type__ === 'cc.UITransform');
    assert.ok(transform, `节点 ${node._name} 缺少 UITransform`);
    return { name: node._name, size: [transform._contentSize.width, transform._contentSize.height] };
}

test('PK1 两张选中框母图 PNG/meta 与九宫 border 对账一致', () => {
    for (const spec of SPECS) {
        const { data } = spriteMeta(spec.image);
        const [W, H] = spec.mother;
        const [L, T, R, B] = spec.border;
        assert.deepEqual(pngSize(spec.image), [W, H], `${spec.name} 实际 PNG 尺寸`);
        assert.equal(data.width, W, `${spec.name} width`);
        assert.equal(data.height, H, `${spec.name} height`);
        assert.equal(data.rawWidth, W, `${spec.name} rawWidth`);
        assert.equal(data.rawHeight, H, `${spec.name} rawHeight`);
        assert.equal(data.offsetX, 0, `${spec.name} offsetX`);
        assert.equal(data.offsetY, 0, `${spec.name} offsetY`);
        assert.equal(data.trimX, 0, `${spec.name} trimX`);
        assert.equal(data.trimY, 0, `${spec.name} trimY`);
        assert.equal(data.trimType, 'none', `${spec.name} trimType 必须 none`);
        assert.deepEqual([data.borderLeft, data.borderTop, data.borderRight, data.borderBottom], spec.border,
            `${spec.name} border`);
        assert.equal(data.packable, true, `${spec.name} packable`);
        assert.equal(W, L + 1 + R, `${spec.name} 横向保留 1px 中心列`);
        assert.equal(H, T + 1 + B, `${spec.name} 纵向保留 1px 中心行`);
        assert.deepEqual(data.vertices.uv, [0, H, W, H, 0, 0, W, 0], `${spec.name} vertices.uv`);
        assert.deepEqual(data.vertices.nuv, [0, 0, 1, 0, 0, 1, 1, 1], `${spec.name} vertices.nuv`);
        assert.deepEqual(data.vertices.rawPosition, [-W / 2, -H / 2, 0, W / 2, -H / 2, 0, -W / 2, H / 2, 0, W / 2, H / 2, 0],
            `${spec.name} vertices.rawPosition`);
        assert.deepEqual(data.vertices.indexes, [0, 1, 2, 2, 1, 3], `${spec.name} vertices.indexes`);
    }
});

test('PK2 TowerPage / EnemyCard 选中框 Sprite 全部 SLICED(1) + CUSTOM(0)，节点尺寸保持原始大小', () => {
    for (const spec of SPECS) {
        const prefab = readPrefab(spec.prefab);
        const sprites = prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
            && entry._spriteFrame?.__uuid__ === spriteMeta(spec.image).frameUuid);
        assert.equal(sprites.length, spec.count, `${spec.name} Sprite 引用数量`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${spec.name} 应设为 SLICED(1)`);
            assert.equal(sprite._sizeMode, 0, `${spec.name} 应保持 CUSTOM(0)`);
            assert.equal(sprite._isTrimmedMode, false, `${spec.name} 必须关闭 _isTrimmedMode`);
            assert.deepEqual(spriteOwner(prefab, sprite), { name: spec.node, size: [...spec.orig] },
                `${spec.name} 的归属节点与显示尺寸不应被改动`);
        }
    }
});

test('PK3 已确认零引用的 39 张旧图（png + meta）不回流入库', () => {
    const retired = [
        'icons/item/主角碎片.png', 'icons/item/小酒馆碎片.png',
        'image/activity/act_btn_red.png',
        'image/rankMatch/rm_active_star.png', 'image/rankMatch/rm_badge_win_reward.png',
        'image/rankMatch/rm_grade_emblem.png', 'image/rankMatch/rm_header_card.png',
        'image/rankMatch/rm_icon_refresh_green.png', 'image/rankMatch/rm_info_pill.png',
        'image/rankMatch/rm_list_bg.png', 'image/rankMatch/rm_panel_bg.png',
        'image/rankMatch/rm_prog_bg.png', 'image/rankMatch/rm_rank_1.png',
        'image/rankMatch/rm_rank_2.png', 'image/rankMatch/rm_rank_3.png',
        'image/rankMatch/rm_rank_wood.png', 'image/rankMatch/rm_season_ribbon.png',
        'image/rankMatch/rm_section_plaque.png', 'image/rankMatch/rm_title_plank.png',
        'image/rankMatch/rm_wood_bar.png', 'image/rankMatch/rm_wreath_lose.png',
        'image/rankMatch/rm_wreath_win.png',
        'image/role/icon_cp.png', 'image/role/icon_cq.png', 'image/role/icon_jk.png',
        'image/role/icon_pf.png', 'image/role/icon_tf.png', 'image/role/icon_tower.png',
        'image/role/kp_bg.png', 'image/role/role_hero_shadow.png',
        'image/role/role_power_bar.png', 'image/role/yx_img_heidi.png',
        'image/tabbar/tab_collection_off.png', 'image/tabbar/tab_talent_on.png',
        'image/tower/footer.png',
        'image/wall/status-ribbon-gold.png', 'image/wall/status-ribbon-grey.png',
        'icons/common/图标_请神酒.png', 'icons/main/zjm_icon01_ZhuCheng.png',
    ];
    assert.equal(retired.length, 39, '清理清单应保持 39 张');
    for (const rel of retired) {
        assert.equal(assetExists(rel), false, `${rel} 已确认零引用，不应回流`);
        assert.equal(assetExists(rel + '.meta'), false, `${rel}.meta 不应残留`);
    }
    // 契约保留的 13 张不随清理删除
    for (const rel of [
        'image/zdbg1.jpg', 'image/sevenDay/sd_row_title_bg.png', 'image/militia/talent-tab-off.png',
        'image/territory/buildings/territory_monsterBoxOpen_L1.png',
        'image/territory/buildings/territory_monsterBoxOpen_L4.png',
    ]) {
        assert.equal(assetExists(rel), true, `${rel} 属测试/文档契约保留项，必须存在`);
    }
});

/** 第二批 1px 中心母图：border 顺序为 [L, T, R, B]，names 按 prefab 内 SLICED 引用逐一列出（可重名）。 */
const BATCH2_SPECS: Array<{
    name: string;
    image: string;
    prefab: string;
    names: string[];
    orig: [number, number];
    mother: [number, number];
    border: [number, number, number, number];
}> = [
    {
        name: 'tower/dik_01', image: 'image/tower/dik_01.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['Panel'], orig: [536, 298], mother: [58, 55], border: [28, 27, 29, 27],
    },
    {
        name: 'tower/growth_cost_bg', image: 'image/tower/growth_cost_bg.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['GradeCostBg', 'LevelCostBg'], orig: [559, 132], mother: [31, 31], border: [15, 15, 15, 15],
    },
    {
        name: 'tower/growth_row_bg', image: 'image/tower/growth_row_bg.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['GradeInheritRowBg', 'GradeBonusRowBg', 'LevelInheritRowBg', 'LevelBonusRowBg'],
        orig: [559, 48], mother: [17, 17], border: [8, 8, 8, 8],
    },
    {
        name: 'tower/text_bg', image: 'image/tower/text_bg.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['TextBg'], orig: [491, 110], mother: [27, 25], border: [12, 12, 14, 12],
    },
    {
        name: 'tower/growth_tab_on', image: 'image/tower/growth_tab_on.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['TabGrade'], orig: [166, 65], mother: [31, 25], border: [15, 5, 15, 19],
    },
    {
        name: 'tower/growth_tab_off', image: 'image/tower/growth_tab_off.png', prefab: 'ui/Tower/TowerPage.prefab',
        names: ['TabLevel'], orig: [166, 65], mother: [31, 24], border: [15, 5, 15, 18],
    },
    {
        name: 'tower/recruit_rate_box', image: 'image/tower/recruit_rate_box.png',
        prefab: 'ui/Tower/TowerRecruitPopup.prefab',
        names: ['RatesBox'], orig: [572, 424], mother: [30, 28], border: [15, 14, 14, 13],
    },
    {
        name: 'chest/chest_bar_bg', image: 'image/main/chest/chest_bar_bg.png', prefab: 'ui/main/ArenaRoot.prefab',
        names: ['Bg'], orig: [720, 317], mother: [3, 11], border: [1, 5, 1, 5],
    },
    {
        name: 'store/store_tabbar_bg', image: 'image/store/store_tabbar_bg.png', prefab: 'ui/Store/Store.prefab',
        names: ['Bg'], orig: [650, 56], mother: [13, 13], border: [6, 6, 6, 6],
    },
    {
        name: 'store/store_tab_active', image: 'image/store/store_tab_active.png', prefab: 'ui/Store/Store.prefab',
        names: ['Selected', 'Selected', 'Selected'], orig: [216, 63], mother: [215, 30], border: [107, 18, 107, 11],
    },
    {
        name: 'bigmap/design/dik', image: 'image/design/dik.png', prefab: 'ui/BigMapPage.prefab',
        names: ['QueueCard'], orig: [151, 135], mother: [31, 31], border: [15, 15, 15, 15],
    },
];

test('PK4 第二批 14 张面板九宫格母图 PNG/meta 对账一致', () => {
    for (const spec of BATCH2_SPECS) {
        const { data } = spriteMeta(spec.image);
        const [W, H] = spec.mother;
        const [L, T, R, B] = spec.border;
        assert.deepEqual(pngSize(spec.image), [W, H], `${spec.name} 实际 PNG 尺寸`);
        assert.equal(data.width, W, `${spec.name} width`);
        assert.equal(data.height, H, `${spec.name} height`);
        assert.equal(data.rawWidth, W, `${spec.name} rawWidth`);
        assert.equal(data.rawHeight, H, `${spec.name} rawHeight`);
        assert.equal(data.offsetX, 0, `${spec.name} offsetX`);
        assert.equal(data.offsetY, 0, `${spec.name} offsetY`);
        assert.equal(data.trimX, 0, `${spec.name} trimX`);
        assert.equal(data.trimY, 0, `${spec.name} trimY`);
        assert.equal(data.trimType, 'none', `${spec.name} trimType 必须 none`);
        assert.deepEqual([data.borderLeft, data.borderTop, data.borderRight, data.borderBottom], spec.border,
            `${spec.name} border`);
        assert.equal(W, L + 1 + R, `${spec.name} 横向保留 1px 中心列`);
        assert.equal(H, T + 1 + B, `${spec.name} 纵向保留 1px 中心行`);
        assert.deepEqual(data.vertices.uv, [0, H, W, H, 0, 0, W, 0], `${spec.name} vertices.uv`);
        assert.deepEqual(data.vertices.nuv, [0, 0, 1, 0, 0, 1, 1, 1], `${spec.name} vertices.nuv`);
        assert.deepEqual(data.vertices.rawPosition, [-W / 2, -H / 2, 0, W / 2, -H / 2, 0, -W / 2, H / 2, 0, W / 2, H / 2, 0],
            `${spec.name} vertices.rawPosition`);
        assert.deepEqual(data.vertices.minPos, [-W / 2, -H / 2, 0], `${spec.name} vertices.minPos`);
        assert.deepEqual(data.vertices.maxPos, [W / 2, H / 2, 0], `${spec.name} vertices.maxPos`);
    }
});

test('PK5 第二批 14 张面板 Sprite 全部 SLICED(1) + CUSTOM(0)，节点尺寸保持原始大小', () => {
    for (const spec of BATCH2_SPECS) {
        const prefab = readPrefab(spec.prefab);
        const frameUuid = spriteMeta(spec.image).frameUuid;
        const sprites = prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
            && entry._spriteFrame?.__uuid__ === frameUuid);
        assert.equal(sprites.length, spec.names.length, `${spec.name} Sprite 引用数量`);
        const seen = new Map<string, number>();
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${spec.name} 应设为 SLICED(1)`);
            assert.equal(sprite._sizeMode, 0, `${spec.name} 应保持 CUSTOM(0)`);
            assert.equal(sprite._isTrimmedMode, false, `${spec.name} 必须关闭 _isTrimmedMode`);
            const owner = spriteOwner(prefab, sprite);
            assert.deepEqual(owner.size, spec.orig, `${spec.name}/${owner.name} 显示尺寸不应被改动`);
            seen.set(owner.name, (seen.get(owner.name) ?? 0) + 1);
        }
        for (const name of spec.names) {
            assert.ok(seen.has(name), `${spec.name} 缺少节点 ${name} 的 SLICED 引用`);
        }
    }
});

const TOWER_ICON_SPECS = [
    { name: 'tower_19001', uuid: '5eb6e7b6-6f7f-40c4-8d37-6c3a18d0db58', oldSize: [1391, 1325], size: [196, 187] },
    { name: 'tower_19002', uuid: '8124bf7c-9b3c-43a9-8c43-2f5a92241188', oldSize: [1464, 1423], size: [196, 191] },
    { name: 'tower_19003', uuid: 'aea98692-bdb0-47d8-b36a-8bfffedcf99b', oldSize: [1457, 1447], size: [196, 195] },
    { name: 'tower_19004', uuid: 'fe4f6309-cdf9-4d2a-b444-7313f7cc789c', oldSize: [1517, 1501], size: [196, 194] },
] as const;

test('PK6 TowerPage 4 张超大图标缩至最长边 196px，meta/frame 名称/引用同步', () => {
    const prefab = readPrefab('ui/Tower/TowerPage.prefab');
    const pieceFrames = prefab.find((entry) => Array.isArray(entry?.pieceFrames))?.pieceFrames as Obj[];
    assert.equal(pieceFrames.length, TOWER_ICON_SPECS.length, 'pieceFrames 数量');
    const frameUuids = new Set(pieceFrames.map((frame) => frame.__uuid__));
    for (const spec of TOWER_ICON_SPECS) {
        const rel = `icons/item/${spec.name}.png`;
        const [W, H] = spec.size;
        assert.deepEqual(pngSize(rel), [W, H], `${spec.name} 实际 PNG 尺寸`);
        assert.ok(Math.max(W, H) === 196, `${spec.name} 最长边应为 196`);
        assert.ok(Math.abs(W / H - spec.oldSize[0] / spec.oldSize[1]) < 0.01, `${spec.name} 应保持原长宽比`);
        const meta = JSON.parse(readFileSync(assetPath(rel + '.meta'), 'utf8')) as {
            uuid: string;
            subMetas: Record<string, { uuid: string; displayName: string; userData: Obj }>;
        };
        assert.equal(meta.uuid, spec.uuid, `${spec.name} 顶层 uuid 不变`);
        assert.equal(meta.subMetas.f9941.uuid, `${spec.uuid}@f9941`, `${spec.name} SpriteFrame uuid 不变`);
        assert.equal(meta.subMetas.f9941.displayName, spec.name, `${spec.name} frame 名称不变`);
        const data = meta.subMetas.f9941.userData;
        assert.equal(data.width, W, `${spec.name} width`);
        assert.equal(data.height, H, `${spec.name} height`);
        assert.equal(data.rawWidth, W, `${spec.name} rawWidth`);
        assert.equal(data.rawHeight, H, `${spec.name} rawHeight`);
        assert.equal(data.trimType, 'none', `${spec.name} trimType`);
        assert.deepEqual([data.borderLeft, data.borderTop, data.borderRight, data.borderBottom], [0, 0, 0, 0],
            `${spec.name} 保持普通贴图非九宫`);
        assert.deepEqual(data.vertices.uv, [0, H, W, H, 0, 0, W, 0], `${spec.name} vertices.uv`);
        assert.deepEqual(data.vertices.rawPosition, [-W / 2, -H / 2, 0, W / 2, -H / 2, 0, -W / 2, H / 2, 0, W / 2, H / 2, 0],
            `${spec.name} vertices.rawPosition`);
        assert.deepEqual(data.vertices.minPos, [-W / 2, -H / 2, 0], `${spec.name} vertices.minPos`);
        assert.deepEqual(data.vertices.maxPos, [W / 2, H / 2, 0], `${spec.name} vertices.maxPos`);
        assert.ok(readFileSync(assetPath(rel)).length < 100_000, `${spec.name} 不应回流为大图`);
        assert.ok(frameUuids.has(meta.subMetas.f9941.uuid), `${spec.name} 仍在 TowerPage pieceFrames 中`);
    }
});