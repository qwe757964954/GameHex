/**
 * militia 面板 / 对话框九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | MM1 | 4 张面板母图尺寸、border、trimType、packable ↔ `.meta` 对账 | 九宫拉伸恢复原尺寸后变形，或母图又变大撑包体 |
 * | MM2 | TabMilitiaTalent / MilitiaTalentItem / AttrItem / DescItem 的对应 Sprite 全部 SLICED(1) + CUSTOM(0)，节点尺寸不变 | 母图缩了但 Sprite 仍是 SIMPLE，会显示成母图小块；或改坏现有布局 |
 * | MM3 | 图标、页签、背景、轨道、插画等非面板保持原样且仍 SIMPLE | 误把图标/渐变/插画做九宫格 |
 * | MM4 | 激活按钮复用 common 公共黄钮，旧 `talent-activate` 已清理 | 按钮切图回流或退回 SIMPLE |
 *
 * 证法（离线九宫渲染 vs 原图逐像素）：
 * - talent-detail：53×53 border 26 恢复 357×402 diff = 0；动态压到 357×275 时相对旧 border 24 仅 18px 差 ≤2/255；
 * - talent-callout：41×89 仅横向九宫恢复 298×89 diff = 0；
 * - talent-effect：25×25 恢复 317×59 diff = 0；
 * - attr-row：21×22 恢复 278×53 diff = 0；DescItem 563×53 由整图拉伸改为九宫中心拉伸，仅四角圆角宽度保持原生（非拉伸）；
 * - talent-activate：原 68×61 黄钮已由公共 `common/ui/button/btn_primary_yellow` 接管，不再单独保留切图。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetExists, assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/militia';
const PREFABS = {
    page: assetPath('ui/Role/TabMilitiaTalent.prefab'),
    item: assetPath('ui/Role/MilitiaTalentItem.prefab'),
    attrItem: assetPath('ui/Role/MilitiaAttrItem.prefab'),
    descItem: assetPath('ui/Role/MilitiaTalentDescItem.prefab'),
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

function ownerNodeSize(prefab: Obj[], sprite: Obj): [number, number] {
    const index = prefab.indexOf(sprite);
    const node = prefab.find((entry) => entry?.__type__ === 'cc.Node'
        && (entry._components ?? []).some((ref: Obj) => ref.__id__ === index));
    assert.ok(node, 'Sprite 找不到归属节点');
    const transform = (node._components ?? [])
        .map((ref: Obj) => prefab[ref.__id__])
        .find((entry: Obj) => entry?.__type__ === 'cc.UITransform');
    assert.ok(transform, `节点 ${node._name} 缺少 UITransform`);
    return [transform._contentSize.width, transform._contentSize.height];
}

test('MM1 四张面板切图走九宫格且母图已缩到最小', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        border: readonly [number, number, number, number];
        size: readonly [number, number];
    }> = [
        // 深色详情面板：原 357×402，四边 26px 圆角/描边
        { name: 'talent-detail', border: [26, 26, 26, 26], size: [53, 53] },
        // 白色气泡：仅横向九宫，左侧 26px 吃下三角尾巴，右侧 14px 圆角；保留高度 89
        { name: 'talent-callout', border: [26, 0, 14, 0], size: [41, 89] },
        // 半透明灰底条：四角 12px；原 317×59
        { name: 'talent-effect', border: [12, 12, 12, 12], size: [25, 25] },
        // 米色属性行：四角 10/11px；原 278×53
        { name: 'attr-row', border: [10, 11, 10, 10], size: [21, 22] },
    ];
    for (const { name, border, size } of expected) {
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
        assert.equal(data.packable, true, `${name} packable`);
        assert.deepEqual(data.vertices.uv, [0, size[1], size[0], size[1], 0, 0, size[0], 0],
            `${name} vertices.uv 未同步母图尺寸`);
    }
});

test('MM2 对应 prefab 的 Sprite 全部 SLICED(1) + CUSTOM(0)，节点尺寸保持原样', () => {
    const page = readPrefab(PREFABS.page);
    const item = readPrefab(PREFABS.item);
    const attrItem = readPrefab(PREFABS.attrItem);
    const descItem = readPrefab(PREFABS.descItem);
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        count: number;
        nodeSize: readonly [number, number];
    }> = [
        { name: 'talent-detail', prefab: page, count: 1, nodeSize: [357, 402] },
        { name: 'talent-effect', prefab: page, count: 1, nodeSize: [317, 59] },
        { name: 'talent-callout', prefab: item, count: 1, nodeSize: [298, 89] },
        { name: 'attr-row', prefab: attrItem, count: 1, nodeSize: [278, 53] },
        { name: 'attr-row', prefab: descItem, count: 1, nodeSize: [563, 53] },
    ];
    for (const { name, prefab, count, nodeSize } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 1, `${name} 的 Sprite 应设为 SLICED(1)`);
            assert.equal(sprite._sizeMode, 0, `${name} 的 Sprite 应保持 CUSTOM(0)`);
            assert.equal(sprite._isTrimmedMode, false, `${name} 的 Sprite 应关闭 _isTrimmedMode`);
            assert.deepEqual(ownerNodeSize(prefab, sprite), nodeSize, `${name} 的节点尺寸不应被改动`);
        }
    }
});

test('MM3 图标、页签、背景、轨道、插画保持原样且仍为 SIMPLE', () => {
    for (const name of ['talent-attributes', 'talent-node', 'talent-skill', 'talent-tab-on', 'talent-tab-off']) {
        const { data } = spriteMeta(name);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 是图标/切图，不做九宫格`);
    }
    for (const name of ['talent-background', 'talent-background-blue', 'talent-rail-on', 'talent-rail-off', 'attr-portrait']) {
        const { data } = spriteMeta(name);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 是背景/插画，不做九宫格`);
    }
    assert.equal(spriteMeta('talent-background').data.packable, false, 'talent-background 不进自动图集');
    assert.equal(spriteMeta('talent-background-blue').data.packable, false, 'talent-background-blue 不进自动图集');
    assert.equal(spriteMeta('talent-rail-on').data.packable, false, 'talent-rail-on 不进自动图集');
    assert.equal(spriteMeta('talent-rail-off').data.packable, false, 'talent-rail-off 不进自动图集');

    const page = readPrefab(PREFABS.page);
    const item = readPrefab(PREFABS.item);
    const icons: ReadonlyArray<{ name: string; prefab: Obj[]; count: number }> = [
        { name: 'talent-attributes', prefab: page, count: 1 },
        { name: 'talent-tab-on', prefab: page, count: 1 },
        { name: 'talent-node', prefab: item, count: 1 },
        { name: 'talent-skill', prefab: item, count: 1 },
    ];
    for (const { name, prefab, count } of icons) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 0, `${name} 保持 SIMPLE(0)`);
        }
    }
});

test('MM4 激活按钮已复用 common 公共黄钮、旧切图已清理', () => {
    assert.equal(assetExists('image/militia/talent-activate.png'), false, '旧 talent-activate 图不应回流');
    assert.equal(assetExists('image/militia/talent-activate.png.meta'), false, '旧 talent-activate meta 不应回流');
    const meta = JSON.parse(readFileSync(assetPath('image/common/ui/button/btn_primary_yellow.png.meta'), 'utf8')) as {
        subMetas: Record<string, { uuid: string }>;
    };
    const page = readPrefab(PREFABS.page);
    const sprites = spritesOf(page, meta.subMetas.f9941.uuid);
    assert.equal(sprites.length, 1, '激活按钮应引用公共黄钮');
    for (const sprite of sprites) {
        assert.equal(sprite._type, 1, '激活按钮应为 SLICED(1)');
        assert.equal(sprite._sizeMode, 0, '激活按钮应保持 CUSTOM(0)');
        assert.equal(sprite._isTrimmedMode, false, '激活按钮应关闭 _isTrimmedMode');
        assert.deepEqual(ownerNodeSize(page, sprite), [174, 72], '激活按钮节点尺寸保持 174×72');
    }
});