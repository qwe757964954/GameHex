/**
 * battle/gameui 切图九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | GUI1 | 19 张母图 PNG 实际像素尺寸、border、trimType、packable ↔ `.meta` 对账 | 九宫拉伸恢复显示尺寸后变形，或母图又被换回大图撑包体 |
 * | GUI2 | 6 个 prefab 的 Sprite 全部 SLICED(1) + CUSTOM(0) + trim=false，节点尺寸不变 | 母图缩小后 Sprite 仍是 SIMPLE 或 TRIMMED，会显示成小块/被裁小 |
 * | GUI3 | FILLED(3) 进度填充、kill banner、图标/头像/插画保持原样 | 误把填充条或整图渐变做九宫格/改坏填充模式 |
 * | GUI4 | 血条三色 jindutiao_b/r/y 母图与 border 完全一致，运行时换帧不跳变 | 换色后九宫几何不同，血条会错位或变形 |
 *
 * 离线九宫渲染 vs 原图逐像素（另含动态显示尺寸）：
 * - damage_stats_panel_v2：542×542 恢复 diff = 0；list_01：588×171 恢复 diff = 0；
 * - frame_01..04：94×66 与队长 110×77 两档 diff = 0；
 * - di（trim 后 106×30）、zd_di_02（显示 72×298）、progress_b_02（显示 200×23）对显示参考 diff = 0；
 * - 其余按钮/底框/血条：恢复目标显示尺寸 diff = 0。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/gameui';
const PREFABS = {
    spawn: assetPath('ui/ZCSpawnSelection.prefab'),
    runAway: assetPath('ui/GameRunAway.prefab'),
    unitItem: assetPath('ui/RunAwayUnitItem.prefab'),
    hud: assetPath('ui/ZCGameHUD.prefab'),
    guide: assetPath('ui/ZCGuideItem.prefab'),
    boss: assetPath('ui/ZCBossPanel.prefab'),
    hex: assetPath('ui/ZCGameHex.prefab'),
    unit: assetPath('ui/ZCGameUnit.prefab'),
    killBanner: assetPath('ui/ZCGameKillBanner.prefab'),
    artifactBanner: assetPath('ui/ZCGameArtifactBanner.prefab'),
};

function spriteMeta(name: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(assetPath(`${DIR}/${name}.png.meta`), 'utf8')) as {
        subMetas: Record<string, { uuid: string; userData: Obj }>;
    };
    return { frameUuid: meta.subMetas.f9941.uuid, data: meta.subMetas.f9941.userData };
}

/** 直接读 PNG IHDR，防止只改 meta 没换实际母图。 */
function pngSize(name: string): [number, number] {
    const buf = readFileSync(assetPath(`${DIR}/${name}.png`));
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${name} 不是合法 PNG`);
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function readPrefab(path: string): Obj[] {
    return JSON.parse(readFileSync(path, 'utf8')) as Obj[];
}

function spritesOf(prefab: Obj[], frameUuid: string): Obj[] {
    return prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
        && entry._spriteFrame?.__uuid__ === frameUuid);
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
    return {
        name: node._name,
        size: [transform._contentSize.width, transform._contentSize.height],
    };
}

test('GUI1 19 张母图已缩到最小且 PNG/meta 对账一致', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        size: readonly [number, number];
        border: readonly [number, number, number, number];
        packable?: boolean;
    }> = [
        { name: 'damage_stats_tab_on', size: [17, 17], border: [8, 8, 8, 8] },
        { name: 'damage_stats_tab_off', size: [17, 17], border: [8, 8, 8, 8] },
        { name: 'damage_stats_bar_bg', size: [13, 13], border: [6, 6, 6, 6] },
        { name: 'frame_01', size: [53, 23], border: [23, 12, 29, 10] },
        { name: 'frame_02', size: [47, 22], border: [20, 12, 26, 9] },
        { name: 'frame_03', size: [47, 22], border: [18, 12, 28, 9] },
        { name: 'frame_04', size: [47, 22], border: [20, 12, 26, 9] },
        { name: 'progress_02', size: [19, 19], border: [9, 9, 9, 9] },
        { name: 'zd_di_01', size: [23, 23], border: [11, 11, 11, 11] },
        { name: 'boss_txk', size: [64, 31], border: [33, 15, 30, 15] },
        { name: 'di', size: [11, 11], border: [5, 5, 5, 5] },
        { name: 'zd_di_02', size: [15, 19], border: [7, 9, 7, 9] },
        { name: 'progress_b_02', size: [11, 16], border: [5, 7, 5, 8] },
        { name: 'jindutiao_b', size: [9, 8], border: [4, 0, 4, 0] },
        { name: 'jindutiao_r', size: [9, 8], border: [4, 0, 4, 0] },
        { name: 'jindutiao_y', size: [9, 8], border: [4, 0, 4, 0] },
        { name: 'jindutiao_bg', size: [17, 17], border: [8, 6, 8, 6] },
        // 仅纵向九宫：保留全宽 542/588，高度裁到上下恒定带
        { name: 'damage_stats_panel_v2', size: [542, 121], border: [0, 105, 0, 15], packable: false },
        { name: 'list_01', size: [588, 71], border: [0, 55, 0, 15] },
    ];
    for (const { name, size, border, packable } of expected) {
        const { data } = spriteMeta(name);
        assert.deepEqual(pngSize(name), [...size], `${name} 实际 PNG 尺寸`);
        assert.equal(data.width, size[0], `${name} width`);
        assert.equal(data.height, size[1], `${name} height`);
        assert.equal(data.rawWidth, size[0], `${name} rawWidth`);
        assert.equal(data.rawHeight, size[1], `${name} rawHeight`);
        assert.equal(data.trimType, 'none', `${name} trimType 必须 none，否则 border 会偏`);
        assert.equal(data.borderLeft, border[0], `${name} borderLeft`);
        assert.equal(data.borderTop, border[1], `${name} borderTop`);
        assert.equal(data.borderRight, border[2], `${name} borderRight`);
        assert.equal(data.borderBottom, border[3], `${name} borderBottom`);
        assert.equal(data.packable, packable ?? true, `${name} packable`);
        assert.deepEqual(data.vertices.uv, [0, size[1], size[0], size[1], 0, 0, size[0], 0],
            `${name} vertices.uv 未同步母图尺寸`);
    }
});

test('GUI2 prefab 中对应 Sprite 全部 SLICED(1) + CUSTOM(0) + 不裁剪，节点尺寸不变', () => {
    const pre = {
        spawn: readPrefab(PREFABS.spawn),
        runAway: readPrefab(PREFABS.runAway),
        unitItem: readPrefab(PREFABS.unitItem),
        hud: readPrefab(PREFABS.hud),
        guide: readPrefab(PREFABS.guide),
        boss: readPrefab(PREFABS.boss),
        hex: readPrefab(PREFABS.hex),
        unit: readPrefab(PREFABS.unit),
    };
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        node: string;
        nodeSize: readonly [number, number];
        count?: number;
    }> = [
        { name: 'damage_stats_panel_v2', prefab: pre.runAway, node: 'Panel', nodeSize: [542, 542] },
        { name: 'damage_stats_tab_on', prefab: pre.runAway, node: 'DamageTab', nodeSize: [115, 41] },
        { name: 'damage_stats_tab_off', prefab: pre.runAway, node: 'TakenTab', nodeSize: [115, 41] },
        { name: 'damage_stats_bar_bg', prefab: pre.unitItem, node: 'BarBg', nodeSize: [164, 20] },
        { name: 'progress_b_02', prefab: pre.spawn, node: 'Progress', nodeSize: [200, 23] },
        { name: 'di', prefab: pre.hud, node: 'CoinPanel', nodeSize: [106, 30] },
        { name: 'zd_di_01', prefab: pre.hud, node: 'time', nodeSize: [131, 48] },
        { name: 'zd_di_02', prefab: pre.hud, node: 'leftPanel', nodeSize: [72, 298] },
        { name: 'frame_01', prefab: pre.hud, node: 'Score1', nodeSize: [94, 66] },
        { name: 'frame_02', prefab: pre.hud, node: 'Score2', nodeSize: [94, 66] },
        { name: 'frame_03', prefab: pre.hud, node: 'Score3', nodeSize: [94, 66] },
        { name: 'frame_04', prefab: pre.hud, node: 'Score4', nodeSize: [94, 66] },
        { name: 'list_01', prefab: pre.guide, node: 'zd_list', nodeSize: [588, 171] },
        { name: 'progress_02', prefab: pre.boss, node: 'Bar', nodeSize: [373, 31] },
        { name: 'boss_txk', prefab: pre.boss, node: 'Portrait', nodeSize: [86, 86] },
        { name: 'jindutiao_bg', prefab: pre.unit, node: 'HealthBar', nodeSize: [60.8, 17] },
        { name: 'jindutiao_b', prefab: pre.unit, node: 'Bar', nodeSize: [52.8, 8] },
        { name: 'jindutiao_bg', prefab: pre.hex, node: 'HealthBar', nodeSize: [56.4, 19] },
        { name: 'jindutiao_b', prefab: pre.hex, node: 'Bar', nodeSize: [51.6, 10] },
    ];
    for (const { name, prefab, node, nodeSize, count = 1 } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${name} 应设为 SLICED(1)`);
            assert.equal(sprite._sizeMode, 0, `${name} 应保持 CUSTOM(0)`);
            assert.equal(sprite._isTrimmedMode, false, `${name} 必须关闭 _isTrimmedMode`);
            assert.deepEqual(spriteOwner(prefab, sprite), { name: node, size: [...nodeSize] },
                `${name} 的归属节点或尺寸不应被改动`);
        }
    }
});

test('GUI3 FILLED 进度条、kill banner、图标/头像/插画保持原样', () => {
    // 非九宫切图 border 必须为 0
    for (const name of [
        'damage_stats_bar_fill', 'progress_01', 'progress_b_01',
        'kill_banner_01', 'kill_banner_02', 'kill_banner_03', 'kill_banner_04',
        'artifact_ring_bg', 'jindutiao_01', 'icon_boss', 'icon_faqi', 'icon_question', 'icon_tile',
        'whh', 'img_Touxiang_01', 'img_land_01',
        'zd_txk_01', 'zd_txk_02', 'zd_txk_03', 'zd_txk_04', 'tx_01', 'tx_02', 'tx_03',
        'zd_icon_cross', 'zd_icon_shibing', 'zd_icon_shijian',
        'buff_01', 'buff_02', 'common_icon_gl', 'common_icon_tp', 'common_icon_xj', 'common_icon_zhinan',
        'common_img_guaishou', 'common_img_jinkuang', 'common_img_shibing', 'common_img_shouweita', 'common_img_wenhao',
    ]) {
        const { data } = spriteMeta(name);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 不是可九宫面板，border 应保持 0`);
        assert.equal(data.trimType, 'auto', `${name} trimType 应保持 auto`);
    }

    // FILLED(3) 进度填充保持原类型
    const filled: ReadonlyArray<{ prefab: Obj[]; name: string; count: number }> = [
        { prefab: readPrefab(PREFABS.unitItem), name: 'damage_stats_bar_fill', count: 1 },
        { prefab: readPrefab(PREFABS.boss), name: 'progress_01', count: 1 },
        { prefab: readPrefab(PREFABS.spawn), name: 'progress_b_01', count: 1 },
    ];
    for (const { prefab, name, count } of filled) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 3, `${name} 必须保持 FILLED(3)`);
            assert.equal(sprite._fillType, 0, `${name} 必须保持 HORIZONTAL`);
        }
    }

    // 默认绑定的 kill_banner_02 仍是 SIMPLE(0)
    for (const prefab of [readPrefab(PREFABS.killBanner), readPrefab(PREFABS.artifactBanner)]) {
        const sprites = spritesOf(prefab, spriteMeta('kill_banner_02').frameUuid);
        assert.equal(sprites.length, 1, 'kill_banner_02 引用数量变了');
        assert.equal(sprites[0]._type, 0, 'kill_banner_02 整图渐变不能做九宫格');
    }
});

test('GUI4 血条三色 jindutiao_b/r/y 母图与 border 完全一致，运行时换色几何不变', () => {
    const b = spriteMeta('jindutiao_b').data;
    for (const name of ['jindutiao_r', 'jindutiao_y']) {
        const data = spriteMeta(name).data;
        assert.equal(data.width, b.width, `${name} width 必须与 jindutiao_b 一致`);
        assert.equal(data.height, b.height, `${name} height 必须与 jindutiao_b 一致`);
        assert.deepEqual(
            [data.borderLeft, data.borderTop, data.borderRight, data.borderBottom],
            [b.borderLeft, b.borderTop, b.borderRight, b.borderBottom],
            `${name} border 必须与 jindutiao_b 一致（脚本会换帧）`,
        );
        assert.equal(data.trimType, 'none', `${name} trimType`);
    }
});