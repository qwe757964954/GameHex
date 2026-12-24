/**
 * GameRank 切图九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | GR1 | 5 张母图 PNG 实际像素尺寸、border、trimType、packable ↔ `.meta` 对账 | 九宫拉伸后变形，或母图又被换回大图撑包体/图集 |
 * | GR2 | ZCGameRankBoard / ZCGameRankRow 默认 Sprite 全部 SLICED(1) + CUSTOM(0) + trim=false，节点尺寸不变 | 母图缩小后仍 SIMPLE/TRIMMED，会显示成小块或被裁小 |
 * | GR3 | 标题、头像框、名次徽章、地块图标保持原样且仍 SIMPLE | 误把整图徽章/文字图标做九宫格 |
 * | GR4 | 运行时换帧的成对切图共享目标显示尺寸，di_01/di_02 border 完全一致 | 本机行/比赛中状态切换时九宫几何跳变 |
 *
 * 离线九宫渲染 vs 原图/显示尺寸参考逐像素：
 * - bg_01 666×801 恢复 diff = 0（仅纵向九宫）；
 * - phb_list_01/02 628×128 恢复 diff = 0；
 * - di_01 140×37 恢复 diff = 0；
 * - di_02 原 139×37，CountBg 节点 140×37（SIMPLE 横向拉伸），按 140×37 显示参考 diff = 0。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/GameRank';
const PREFABS = {
    board: assetPath('ui/ZCGameRankBoard.prefab'),
    row: assetPath('ui/ZCGameRankRow.prefab'),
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

test('GR1 5 张九宫母图已缩到最小且 PNG/meta 对账一致', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        size: readonly [number, number];
        border: readonly [number, number, number, number];
    }> = [
        // 仅纵向九宫：保留全宽 666，顶部横幅/底边固定，中段 515 行恒定取 1 行
        { name: 'bg_01', size: [666, 287], border: [0, 234, 0, 52] },
        // 整行底板：左侧色块 138px + 右侧 67px，中段 423 列/89 行恒定取 1 列/行
        { name: 'phb_list_01', size: [206, 40], border: [138, 26, 67, 13] },
        { name: 'phb_list_02', size: [206, 36], border: [138, 22, 67, 13] },
        // 右侧胶囊底板：四角 8/9px
        { name: 'di_01', size: [17, 19], border: [8, 9, 8, 9] },
        // 原 139×37，按节点实际显示 140×37 参考生成
        { name: 'di_02', size: [17, 19], border: [8, 9, 8, 9] },
    ];
    for (const { name, size, border } of expected) {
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
        assert.equal(data.packable, true, `${name} packable`);
        assert.deepEqual(data.vertices.uv, [0, size[1], size[0], size[1], 0, 0, size[0], 0],
            `${name} vertices.uv 未同步母图尺寸`);
    }
});

test('GR2 prefab 默认 Sprite 全部 SLICED(1) + CUSTOM(0) + 不裁剪，节点尺寸不变', () => {
    const board = readPrefab(PREFABS.board);
    const row = readPrefab(PREFABS.row);
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        node: string;
        nodeSize: readonly [number, number];
    }> = [
        { name: 'bg_01', prefab: board, node: 'Bg', nodeSize: [666, 801] },
        { name: 'phb_list_02', prefab: row, node: 'Bg', nodeSize: [628, 128] },
        { name: 'di_01', prefab: row, node: 'CountBg', nodeSize: [140, 37] },
    ];
    for (const { name, prefab, node, nodeSize } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, 1, `${name} 的 Sprite 引用数量变了`);
        const sprite = sprites[0];
        assert.equal(sprite._type, 1, `${name} 应设为 SLICED(1)`);
        assert.equal(sprite._sizeMode, 0, `${name} 应保持 CUSTOM(0)`);
        assert.equal(sprite._isTrimmedMode, false, `${name} 必须关闭 _isTrimmedMode`);
        assert.deepEqual(spriteOwner(prefab, sprite), { name: node, size: [...nodeSize] },
            `${name} 的归属节点或尺寸不应被改动`);
    }
});

test('GR3 标题、头像框、名次徽章、地块图标保持原样且仍 SIMPLE', () => {
    for (const name of ['common_txk', 'icon_01', 'icon_02', 'icon_03', 'icon_tile', 'title']) {
        const { data } = spriteMeta(name);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 是图标/徽章/文字图，不做九宫格`);
        assert.equal(data.trimType, 'auto', `${name} trimType 应保持 auto`);
    }

    const board = readPrefab(PREFABS.board);
    const row = readPrefab(PREFABS.row);
    const simple: ReadonlyArray<{ name: string; prefab: Obj[]; count: number }> = [
        { name: 'title', prefab: board, count: 1 },
        { name: 'common_txk', prefab: row, count: 1 },
        { name: 'icon_01', prefab: row, count: 1 },
        { name: 'icon_tile', prefab: row, count: 1 },
    ];
    for (const { name, prefab, count } of simple) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 0, `${name} 保持 SIMPLE(0)`);
        }
    }
});

test('GR4 运行时换帧的成对切图共享显示目标，di_01/di_02 border 完全一致', () => {
    // phb_list_01/02 都会在 Bg(628×128) 上换帧：两块母图几何各自必须能撑满该节点
    for (const name of ['phb_list_01', 'phb_list_02']) {
        const { data } = spriteMeta(name);
        assert.ok(data.width - data.borderLeft - data.borderRight >= 1,
            `${name} 横向至少保留 1px 中心列`);
        assert.ok(data.height - data.borderTop - data.borderBottom >= 1,
            `${name} 纵向至少保留 1px 中心行`);
        assert.equal(data.borderLeft, 138, `${name} 左侧色块宽度必须保持 138`);
        assert.equal(data.borderRight, 67, `${name} 右端固定区必须保持 67`);
        assert.equal(data.borderBottom, 13, `${name} 底部固定区必须保持 13`);
    }

    // di_01/di_02 都会在 CountBg(140×37) 上换帧：母图与 border 完全一致
    const di01 = spriteMeta('di_01').data;
    const di02 = spriteMeta('di_02').data;
    assert.equal(di02.width, di01.width, 'di_02 width 必须与 di_01 一致');
    assert.equal(di02.height, di01.height, 'di_02 height 必须与 di_01 一致');
    assert.deepEqual(
        [di02.borderLeft, di02.borderTop, di02.borderRight, di02.borderBottom],
        [di01.borderLeft, di01.borderTop, di01.borderRight, di01.borderBottom],
        'di_02 border 必须与 di_01 一致（CountBg 运行时换帧）',
    );
});