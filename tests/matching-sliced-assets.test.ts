/**
 * matching 面板九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | MS1 | 12 张母图尺寸、border、trimType、packable ↔ `.meta` 对账 | 九宫拉伸恢复原尺寸后变形，或母图又变大撑包体 |
 * | MS2 | MatchPlayerItem.prefab 中 Bar / PowerBg / TrophyBg 改为 SLICED(1) + CUSTOM(0) | 母图缩了但 Sprite 仍 SIMPLE/RAW，底条会显示成母图小块 |
 * | MS3 | 渐变边框 card_frame_*、斜纹底板 panel_striped_dark 与 icon 类保持原样且仍 SIMPLE | 误把不可平铺的渐变/斜纹做九宫，或把图标拉坏 |
 *
 * 证法：
 * - zdpp_dik_01..04 / search_bar_01..04：仅横向九宫（顶/底 border 为 0，保留完整高度），
 *   九宫渲染恢复 638×205 / 638×147 后与原图逐像素 diff = 0；
 * - frame_01..03：border 6，在 PowerBg/TrophyBg 的 115×27 显示尺寸下渲染 diff = 0；
 * - frame_04：原 116×29，实际只显示在 115×27；母图按 115×27 显示参考重采样后取 border 7，
 *   在 115×27 下 diff = 0（若直接用 18×18 原生缩放，与当前缩放显示有约 800px 差异）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/matching';
const COMMON_PANEL_META = assetPath('image/common/ui/panel/panel_striped_dark.png.meta');
const PREFAB_ITEM = assetPath('ui/matching/MatchPlayerItem.prefab');
const PREFAB_ROOT = assetPath('ui/matching/MatchingRoot.prefab');

function readMeta(path: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(path, 'utf8')) as {
        subMetas: Record<string, { uuid: string; userData: Obj }>;
    };
    return { frameUuid: meta.subMetas.f9941.uuid, data: meta.subMetas.f9941.userData };
}

function spriteMeta(name: string): { frameUuid: string; data: Obj } {
    return readMeta(assetPath(`${DIR}/${name}.png.meta`));
}

function readPrefab(path: string): Obj[] {
    return JSON.parse(readFileSync(path, 'utf8')) as Obj[];
}

function spritesOf(prefab: Obj[], frameUuid: string): Obj[] {
    return prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
        && entry._spriteFrame?.__uuid__ === frameUuid);
}

test('MS1 十二张匹配面板切图走九宫格且母图已缩到最小', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        border: readonly [number, number, number, number];
        size: readonly [number, number];
    }> = [
        // 段位底条：仅横向九宫，保留完整高度 205，横向中心逐行恒定
        { name: 'zdpp_dik_01', border: [134, 0, 98, 0], size: [236, 205] },
        { name: 'zdpp_dik_02', border: [134, 0, 98, 0], size: [236, 205] },
        { name: 'zdpp_dik_03', border: [134, 0, 98, 0], size: [236, 205] },
        { name: 'zdpp_dik_04', border: [134, 0, 94, 0], size: [232, 205] },
        // 搜索态底条：仅横向九宫，保留完整高度 147
        { name: 'search_bar_01', border: [25, 0, 36, 0], size: [65, 147] },
        { name: 'search_bar_02', border: [25, 0, 36, 0], size: [65, 147] },
        { name: 'search_bar_03', border: [25, 0, 35, 0], size: [64, 147] },
        { name: 'search_bar_04', border: [25, 0, 35, 0], size: [64, 147] },
        // 战力/奖杯胶囊：原 115×27 显示尺寸下四角 6px
        { name: 'frame_01', border: [6, 6, 6, 6], size: [16, 16] },
        { name: 'frame_02', border: [6, 6, 6, 6], size: [16, 16] },
        { name: 'frame_03', border: [6, 6, 6, 6], size: [16, 16] },
        // 原 116×29，实际按 115×27 显示；母图按显示尺寸参考取四角 7px
        { name: 'frame_04', border: [7, 7, 7, 7], size: [18, 18] },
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

test('MS2 MatchPlayerItem 的 Bar / PowerBg / TrophyBg 使用 SLICED(1) + CUSTOM(0)', () => {
    const item = readPrefab(PREFAB_ITEM);
    const bar = spritesOf(item, spriteMeta('zdpp_dik_01').frameUuid);
    assert.equal(bar.length, 1, 'Bar 的 Sprite 引用数量变了');
    assert.equal(bar[0]._type, 1, 'Bar 应设为 SLICED(1)');
    assert.equal(bar[0]._sizeMode, 0, 'Bar 应改为 CUSTOM(0)，尺寸由 applyBarFrame 显式切换');
    assert.equal(bar[0]._isTrimmedMode, false, 'Bar 应关闭 _isTrimmedMode');

    const pills = spritesOf(item, spriteMeta('frame_01').frameUuid);
    assert.equal(pills.length, 2, 'PowerBg / TrophyBg 的 Sprite 引用数量变了');
    for (const pill of pills) {
        assert.equal(pill._type, 1, 'PowerBg / TrophyBg 应设为 SLICED(1)');
        assert.equal(pill._sizeMode, 0, 'PowerBg / TrophyBg 应保持 CUSTOM(0)');
        assert.equal(pill._isTrimmedMode, false, 'PowerBg / TrophyBg 应关闭 _isTrimmedMode');
    }
});

test('MS3 渐变卡框、斜纹底板与图标保持原样且仍为 SIMPLE', () => {
    for (const name of ['card_frame_gold', 'card_frame_purple', 'card_frame_blue', 'card_frame_green']) {
        const { data } = spriteMeta(name);
        assert.equal(data.width, 88, `${name} width 保持原样`);
        assert.equal(data.height, 88, `${name} height 保持原样`);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 带渐变，不做九宫格`);
    }
    const bg = readMeta(COMMON_PANEL_META).data;
    assert.equal(bg.width, 663, 'panel_striped_dark width 保持公共母图尺寸');
    assert.equal(bg.height, 130, 'panel_striped_dark height 保持公共母图尺寸');
    assert.equal(bg.borderLeft + bg.borderTop + bg.borderRight + bg.borderBottom, 0,
        'panel_striped_dark 满幅斜纹，不做九宫格');

    const item = readPrefab(PREFAB_ITEM);
    const cardFrame = spritesOf(item, spriteMeta('card_frame_gold').frameUuid);
    assert.equal(cardFrame.length, 1, 'Frame 的 Sprite 引用数量变了');
    assert.equal(cardFrame[0]._type, 0, 'Frame 渐变卡框保持 SIMPLE');

    const root = readPrefab(PREFAB_ROOT);
    const bgSprites = spritesOf(root, readMeta(COMMON_PANEL_META).frameUuid);
    assert.equal(bgSprites.length, 1, 'panel_striped_dark 的 Sprite 引用数量变了');
    assert.equal(bgSprites[0]._type, 0, 'panel_striped_dark 保持 SIMPLE');
});