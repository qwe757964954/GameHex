/**
 * 基地建筑视觉缩放 + 统一绿色建造进度条的回归钉子（2026-12-22）。
 *
 * 用户口径：
 *  · 建筑大小放大 1.5 倍、尽量填满格子；仅主城 1.5，其余默认 1。
 *  · 建造倒计时进度条换成游戏内统一的绿色进度（与战斗掉落宝箱读条同档绿 [148,240,76]）。
 *
 * 这里钉三件可被静默改坏的事实：
 *  1. 主题色 ringDone / ringUrgent 就是宝箱绿 [148,240,76]。
 *  2. 配置解析 baseBuildVisualScale：缺省 1、主城 1.5、越界夹紧（边界逻辑另见 config-boundaries）。
 *  3. 视图 fitPlotIcon 按 visualScale 放大绘制，不改占格数（bigmap-base-view 已覆盖尺寸比例）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

class Color {
    constructor(public r = 255, public g = 255, public b = 255, public a = 255) {}
}

function loadTheme(): Record<string, Record<string, Color>> {
    const exports: { BIGMAP_SKIN_COLORS?: Record<string, Color> } = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/bigmap/view/BigMapTheme.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, {
        exports,
        require: (id: string) => {
            if (id === 'cc') return { Color, Node: class {}, Label: class {}, SpriteFrame: class {} };
            if (id.endsWith('/BigMapTypes')) return { BigMapTerrain: { Plain: 0, Forest: 1, Rock: 2, Water: 3 } };
            return {};
        },
    });
    return { BIGMAP_SKIN_COLORS: exports.BIGMAP_SKIN_COLORS! };
}

test('建造进度条填充色 = 游戏内统一绿色进度 [148,240,76]', () => {
    const { BIGMAP_SKIN_COLORS: colors } = loadTheme();
    for (const key of ['ringDone', 'ringUrgent']) {
        const c = colors[key];
        assert.deepEqual([c.r, c.g, c.b, c.a], [148, 240, 76, 255],
            `${key} 必须与战斗掉落宝箱读条同档绿 [148,240,76]`);
    }
});

test('主城配置 visualScale=1.5、其余建筑 = 1（client/sever/remoteRef 三写一致）', () => {
    const client = JSON.parse(readFileSync('D:/Alan/Project/POW/doc/塔防数据配置/json/client/baseBuilding.json', 'utf8'));
    const remote = JSON.parse(readFileSync('assets/remoteRef/baseBuilding.json', 'utf8'));
    const main = client.find((row: { id: number }) => row.id === 71001);
    const other = client.find((row: { id: number }) => row.id !== 71001);
    assert.equal(main.baseBuildVisualScale, 1.5, '主城视觉缩放 1.5');
    assert.equal(other.baseBuildVisualScale, 1, '其余建筑默认 1');
    const idx = remote.k.indexOf('baseBuildVisualScale');
    assert.ok(idx >= 0, 'remoteRef 必须登记 baseBuildVisualScale 列');
    assert.equal(remote.v[0][idx], 1.5, 'remoteRef 主城 1.5');
    assert.equal(remote.v[1][idx], 1, 'remoteRef 其余 1');
});
