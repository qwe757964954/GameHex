/**
 * Role 页 / 宝石详情 / 宝石筛选 切图九宫格化与按显示尺寸归档守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | R1 | 7 张面板母图尺寸、border、packable ↔ `.meta` 对账 | 九宫拉伸恢复原图尺寸后变形，或母图又变大撑包体 |
 * | R2 | 5 张品质底板带对角渐变，不做九宫格，按节点显示尺寸 312×116 归档 | 九宫拉平渐变，或动态切图仍带 464×171 冗余像素 |
 * | R3 | 对应 prefab Sprite 全部 SLICED(1)，品质底板保持 SIMPLE(0) | 母图缩了但 Sprite 还是 SIMPLE，实际按母图尺寸显示成一小块 |
 *
 * 证法：R1 的每个 border 都经过「按目标尺寸九宫拉伸 vs 原渲染」逐像素模拟，diff = 0；
 * 其中 `gem_card_body`（470×659 → 316×475）与 `gem_slot_bg`（326×92 裁掉 2px 透明边 → 322×88）
 * 先按实际显示尺寸收敛再取最小 border，避免九宫后圆角/描边按母图像素 1:1 放大而改变观感。
 * `role_filter_panel` 顶部三角在 580 宽中 x=479..506，已纳入右边框（R=103）固定不拉伸。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const ROLE_DIR = 'image/role';
const PREFABS = {
    role: assetPath('ui/Role/Role.prefab'),
    filter: assetPath('ui/Role/RoleGemFilterPopup.prefab'),
    info: assetPath('ui/Role/RoleGemInfoPopup.prefab'),
};

function spriteMeta(name: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(assetPath(`${ROLE_DIR}/${name}.png.meta`), 'utf8')) as {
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

test('R1 七张面板切图全部走九宫格，母图已缩到最小（不改视觉效果）', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        border: readonly [number, number, number, number];
        size: readonly [number, number];
        packable: boolean;
    }> = [
        // 顶部 85px 亮条 + 左侧 4px 倒角/右侧 1px alpha 边固定，中间竖拉
        { name: 'role_panel_bg', border: [4, 85, 1, 0], size: [9, 89], packable: false },
        // 右侧 103px 固定顶部三角凸起（x=479..506），中段横拉
        { name: 'role_filter_panel', border: [9, 23, 103, 8], size: [116, 35], packable: false },
        // 原图 470×659 在 PanelBg 上按 316×475 显示：按显示尺寸收敛后再九宫
        { name: 'gem_card_body', border: [13, 14, 13, 14], size: [30, 32], packable: true },
        // 原图 326×92 带 2px 透明边（trim 后 322×88 与节点 1:1），裁掉透明边后九宫
        { name: 'gem_slot_bg', border: [8, 8, 8, 8], size: [20, 20], packable: true },
        // 半透明圆角条，四角 12px
        { name: 'role_tab_bar', border: [12, 12, 12, 12], size: [28, 28], packable: true },
        // 右侧 62px 固定右下小尾巴（x≈190..206），中段横拉
        { name: 'role_tab_selected', border: [17, 19, 62, 19], size: [83, 42], packable: true },
        // 半透明圆角托板，上边较薄
        { name: 'role_equip_gem_plate', border: [12, 7, 12, 12], size: [28, 23], packable: true },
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

test('R2 品质底板带对角渐变不做九宫格，按显示尺寸 312×116 归档，QualityHeader 保持 SIMPLE', () => {
    const headerNames = ['gem_header_01', 'gem_header_02', 'gem_header_03', 'gem_header_04', 'gem_header_05'];
    for (const name of headerNames) {
        const { data } = spriteMeta(name);
        assert.equal(data.width, 312, `${name} width 应与 QualityHeader 设计尺寸一致`);
        assert.equal(data.height, 116, `${name} height 应与 QualityHeader 设计尺寸一致`);
        assert.equal(data.rawWidth, 312, `${name} rawWidth`);
        assert.equal(data.rawHeight, 116, `${name} rawHeight`);
        assert.equal(data.trimType, 'none', `${name} trimType`);
        for (const key of ['borderLeft', 'borderTop', 'borderRight', 'borderBottom']) {
            assert.equal(data[key], 0, `${name} ${key} 应为 0（非九宫格）`);
        }
    }

    const info = readPrefab(PREFABS.info);
    const headerUuids = new Set(headerNames.map((name) => spriteMeta(name).frameUuid));
    const headerSprites = info.filter((entry) => entry?.__type__ === 'cc.Sprite'
        && headerUuids.has(entry._spriteFrame?.__uuid__));
    assert.equal(headerSprites.length, 1, '设计态只应绑定 1 张品质底板（默认紫 header_02）');
    assert.equal(headerSprites[0]._spriteFrame.__uuid__, spriteMeta('gem_header_02').frameUuid);
    assert.equal(headerSprites[0]._type, 0, '品质底板保持 SIMPLE，切图由运行时按 quality 动态替换');
});

test('R3 七张九宫切图在对应 prefab 中的 Sprite 全部为 SLICED(1)，引用数量与原来一致', () => {
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        count: number;
    }> = [
        { name: 'role_panel_bg', prefab: readPrefab(PREFABS.role), count: 1 },
        { name: 'role_tab_bar', prefab: readPrefab(PREFABS.role), count: 1 },
        { name: 'role_tab_selected', prefab: readPrefab(PREFABS.role), count: 3 },
        { name: 'role_equip_gem_plate', prefab: readPrefab(PREFABS.role), count: 6 },
        { name: 'role_filter_panel', prefab: readPrefab(PREFABS.filter), count: 1 },
        { name: 'gem_card_body', prefab: readPrefab(PREFABS.info), count: 1 },
        { name: 'gem_slot_bg', prefab: readPrefab(PREFABS.info), count: 5 },
    ];
    for (const { name, prefab, count } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${name} 的 Sprite 应设为 SLICED(1)`);
        }
    }
});