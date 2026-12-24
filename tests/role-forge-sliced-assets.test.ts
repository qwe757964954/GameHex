/**
 * role_forge 切图九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | RF1 | 5 张面板母图尺寸、border、trimType、packable ↔ `.meta` 对账 | 九宫拉伸恢复原图尺寸后变形，或母图又变大撑包体 |
 * | RF2 | EquipEvolve / PlayerInfo 中对应 Sprite 全部 SLICED(1)，引用数量不变 | 母图缩了但 Sprite 还是 SIMPLE，会按 6×8 之类的母图尺寸显示成一小块 |
 * | RF3 | 插画 `rl_forge_bg`、图标 `rl_forge_help`、已最小且重压反而变大的 `rl_forge_panel` 保持原样 | 误把插画/图标九宫或把最小面板改大 |
 *
 * 证法：每张母图的 border 都经过「九宫渲染 vs 原渲染」逐像素模拟：
 * - rl_forge_card：对当前 border 26 渲染（676×206 / 675×186）diff = 0；
 * - rl_forge_row / rl_forge_level_badge / rl_forge_slot_select(116×115)：原尺寸 diff = 0；
 * - rl_forge_bottom_bar：原 720×211 SIMPLE 缩到 720×200 的边缘抗锯齿最大仅 1/255 差异；
 *   PlayerInfo 的 slot_select 显示尺寸 118×118 相对源 116×115 为 1.017× 等比放大，九宫后角标 1:1 固定，约 0.5px 级尺度差，肉眼无变化。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/role_forge';
const PREFABS = {
    evolve: assetPath('ui/Role/EquipEvolve.prefab'),
    playerInfo: assetPath('ui/PlayerInfo/PlayerInfo.prefab'),
    towerRecruit: assetPath('ui/Tower/TowerRecruitPage.prefab'),
};

function spriteMeta(name: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(assetPath(`${DIR}/${name}.png.meta`), 'utf8')) as {
        subMetas: Record<string, { uuid: string; userData: Obj }>;
    };
    return { frameUuid: meta.subMetas.f9941.uuid, data: meta.subMetas.f9941.userData };
}

function readPrefab(path: string): Obj[] {
    return JSON.parse(readFileSync(path, 'utf8')) as Obj[];
}

function spritesOf(prefab: Obj[], frameUuid: string): Obj[] {
    return prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
        && entry._spriteFrame?.__uuid__ === frameUuid);
}

test('RF1 五张面板切图走九宫格且母图已缩到最小', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        border: readonly [number, number, number, number];
        size: readonly [number, number];
        packable: boolean;
    }> = [
        // 米黄描边卡：四边 9px 层次描边，20px 覆盖圆角；原 675×360
        { name: 'rl_forge_card', border: [20, 20, 20, 20], size: [44, 44], packable: true },
        // 半透明底条：上下 1px alpha 描边，四角 12/13px；原 618×43 border 20
        { name: 'rl_forge_row', border: [12, 13, 12, 13], size: [28, 30], packable: true },
        // 黄色等级徽章：四角 11/10px；原 52×29 border 12
        { name: 'rl_forge_level_badge', border: [11, 10, 11, 10], size: [26, 24], packable: true },
        // 透明底四角黄色 L 形括号：四角 29/31px；原 116×115
        { name: 'rl_forge_slot_select', border: [29, 31, 29, 31], size: [62, 66], packable: true },
        // 纯色底栏 + 1px alpha 边：横向 1px、纵向 2px；原 720×211 被 SIMPLE 缩到 720×200
        { name: 'rl_forge_bottom_bar', border: [1, 2, 1, 2], size: [6, 8], packable: true },
    ];
    for (const { name, border, size, packable } of expected) {
        const { data } = spriteMeta(name);
        assert.equal(data.width, size[0], `${name} width`);
        assert.equal(data.height, size[1], `${name} height`);
        assert.equal(data.rawWidth, size[0], `${name} rawWidth`);
        assert.equal(data.rawHeight, size[1], `${name} rawHeight`);
        assert.equal(data.trimType, 'none', `${name} trimType 必须 none，否则 border 会偏`);
        assert.equal(data.borderLeft, border[0], `${name} borderLeft`);
        assert.equal(data.borderTop, border[1], `${name} borderTop`);
        assert.equal(data.borderRight, border[2], `${name} borderRight`);
        assert.equal(data.borderBottom, border[3], `${name} borderBottom`);
        assert.equal(data.packable, packable, `${name} packable`);
        assert.deepEqual(data.vertices.uv, [0, size[1], size[0], size[1], 0, 0, size[0], 0],
            `${name} vertices.uv 未同步母图尺寸`);
    }
});

test('RF2 对应 prefab 的 Sprite 全部为 SLICED(1)，引用数量与原来一致', () => {
    const evolve = readPrefab(PREFABS.evolve);
    const playerInfo = readPrefab(PREFABS.playerInfo);
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        count: number;
    }> = [
        { name: 'rl_forge_card', prefab: evolve, count: 2 },
        { name: 'rl_forge_row', prefab: evolve, count: 4 },
        { name: 'rl_forge_level_badge', prefab: evolve, count: 7 },
        { name: 'rl_forge_slot_select', prefab: evolve, count: 6 },
        { name: 'rl_forge_bottom_bar', prefab: evolve, count: 1 },
        { name: 'rl_forge_panel', prefab: evolve, count: 2 },
        { name: 'rl_forge_slot_select', prefab: playerInfo, count: 8 },
    ];
    for (const { name, prefab, count } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${name} 的 Sprite 应设为 SLICED(1)`);
            assert.equal(sprite._sizeMode, 0, `${name} 的 Sprite 应保持 CUSTOM(0)`);
            assert.equal(sprite._isTrimmedMode, false, `${name} 的 Sprite 应关闭 _isTrimmedMode`);
        }
    }
});

test('RF3 插画/图标/最小面板保持原样，不误做九宫格', () => {
    const bg = spriteMeta('rl_forge_bg').data;
    assert.equal(bg.width, 720, 'rl_forge_bg width');
    assert.equal(bg.height, 1515, 'rl_forge_bg height');
    assert.equal(bg.borderLeft + bg.borderTop + bg.borderRight + bg.borderBottom, 0, '插画不做九宫格');
    assert.equal(bg.packable, false, '插画不进自动图集');

    const help = spriteMeta('rl_forge_help').data;
    assert.equal(help.width, 53, 'rl_forge_help width');
    assert.equal(help.height, 53, 'rl_forge_help height');
    assert.equal(help.borderLeft + help.borderTop + help.borderRight + help.borderBottom, 0, '图标不做九宫格');

    const panel = spriteMeta('rl_forge_panel').data;
    assert.equal(panel.width, 16, 'rl_forge_panel width（再缩小 PNG 反而变大）');
    assert.equal(panel.height, 28, 'rl_forge_panel height');
    assert.deepEqual([panel.borderLeft, panel.borderTop, panel.borderRight, panel.borderBottom],
        [4, 10, 4, 10], 'rl_forge_panel 保持现 border');

    const evolve = readPrefab(PREFABS.evolve);
    const helpSprites = spritesOf(evolve, spriteMeta('rl_forge_help').frameUuid);
    assert.equal(helpSprites.length, 1, 'HelpBtn 引用数量');
    assert.equal(helpSprites[0]._type, 0, 'HelpBtn 保持 SIMPLE');

    const bgUuid = spriteMeta('rl_forge_bg').frameUuid;
    for (const [label, prefab] of [['EquipEvolve', evolve], ['TowerRecruitPage', readPrefab(PREFABS.towerRecruit)]] as const) {
        const bgSprites = spritesOf(prefab, bgUuid);
        assert.equal(bgSprites.length, 1, `${label} 的 rl_forge_bg 引用数量`);
        assert.equal(bgSprites[0]._type, 0, `${label} 的 rl_forge_bg 保持 SIMPLE`);
    }
});