/**
 * 2026-12-17 用户：「领地相机的默认位置由初始位置改成一个进入关卡所在的章节
 * 最新一个未通过的关卡居中显示（没有解锁的未通过关卡，就用最近1个已通过的做居中），
 * 从其他界面切换到领地也是这个相机位置」。
 *
 * 这里验纯选点函数：已解锁未通过里取最新；没有已解锁未通过时退最近已通过；都没有退初始建筑。
 * 页面 / 预告回位两处的接线由源码守卫盯住（不在夹具里重抄一遍选点算法）。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { territoryDefaultCameraCell } from '../assets/script/app/territory/model/TerritoryHomeFocus';

type Site = {
    cellId: number;
    type: string;
    buildingId?: string;
    configId?: string;
    unlock: { silverCost: number; staminaCost: number };
};

function siteOf(cellId: number, type = 'stage', buildingId = '69001'): Site {
    return { cellId, type, buildingId, configId: String(10000 + cellId), unlock: { silverCost: 10, staminaCost: 1 } };
}

function stageOf(levelId: number, stage: number): { levelId: number; stage: number; chapterId: number; isBoss: boolean } {
    return { levelId, stage, chapterId: 1, isBoss: false };
}

function mapOf(rows: ReadonlyArray<readonly [number, number, number, string?]>) {
    const sites: Site[] = [];
    const stageByCell = new Map<number, ReturnType<typeof stageOf>>();
    for (const [cellId, levelId, stage, type] of rows) {
        sites.push(siteOf(cellId, type ?? 'stage'));
        stageByCell.set(cellId, stageOf(levelId, stage));
    }
    return { sites, stageByCell };
}

function progressOf(opts: {
    unlocked?: readonly number[];
    passed?: readonly number[];
    disabled?: readonly number[];
}) {
    const unlocked = new Set(opts.unlocked ?? []);
    const passed = new Set(opts.passed ?? []);
    const disabled = new Set(opts.disabled ?? []);
    return {
        isCellUnlocked: (cellId: number) => unlocked.has(cellId),
        isAreaPassed: (cellId: number) => passed.has(cellId),
        isDisabled: (cellId: number) => disabled.has(cellId),
    };
}

test('已解锁未通过：取最新一关（关卡序号最大）的承载格', () => {
    const { sites, stageByCell } = mapOf([
        [328, 10001, 1], [213, 10002, 2], [214, 10003, 3], [215, 10004, 4],
    ]);
    const progress = progressOf({
        passed: [328, 213],
        unlocked: [328, 213, 214],
    });
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progress, 367), 214,
        '1-1 / 1-2 已通过，1-3 已解锁未通过，1-4 还没解锁 ⇒ 居中 1-3');
});

test('已解锁未通过有多关时取最新一关，不去最早那关', () => {
    const { sites, stageByCell } = mapOf([
        [328, 10001, 1], [213, 10002, 2], [214, 10003, 3],
    ]);
    const progress = progressOf({ passed: [328], unlocked: [328, 213, 214] });
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progress, 367), 214,
        '1-2 / 1-3 都已解锁未通过 ⇒ 取最新一关 1-3');
});

test('没有已解锁未通过：退最近 1 个已通过的关卡，不是第一关', () => {
    const { sites, stageByCell } = mapOf([
        [328, 10001, 1], [213, 10002, 2], [214, 10003, 3],
    ]);
    const progress = progressOf({ passed: [328, 213], unlocked: [328, 213] });
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progress, 367), 213,
        '1-3 还没花银币解锁 ⇒ 居中最近已通过的 1-2');
});

test('一关都还没解锁 / 还没通过：退原初始位置（第一关承载格）；关闭的格跳过', () => {
    const { sites, stageByCell } = mapOf([[328, 10001, 1], [213, 10002, 2]]);
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progressOf({}), 367), 328,
        '新章一格都没买也没通过 ⇒ 沿用旧初始视角（第一关承载格）');
    const progress = progressOf({ passed: [328, 213], unlocked: [328, 213] });
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, {
        ...progress, isDisabled: (cellId: number) => cellId === 213,
    }, 367), 328, '被关闭的 1-2 跳过 ⇒ 退到 1-1');
});

test('同关多格优先带建筑的主格；异步据点 / 巡逻宝箱不参与', () => {
    const { sites, stageByCell } = mapOf([
        [214, 10003, 3],
    ]);
    sites.push({ cellId: 215, type: 'stage', buildingId: '', configId: '10003', unlock: { silverCost: 10, staminaCost: 1 } });
    stageByCell.set(215, stageOf(10003, 3));
    sites.push({ cellId: 900, type: 'asyncPvp', buildingId: '69002', configId: '90001', unlock: { silverCost: 10, staminaCost: 1 } });
    stageByCell.set(900, stageOf(90001, 20));
    const progress = progressOf({ unlocked: [214, 215, 900] });
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progress, 367), 214,
        '同关兄弟格不抢主格，异步据点不算主线关卡');
});

test('缺绑定 / 缺进度 / 第一关多格：返回初始位，不抛错；首关同样优先带建筑的主格', () => {
    assert.equal(territoryDefaultCameraCell(undefined, undefined, undefined, 367), 367);
    assert.equal(territoryDefaultCameraCell([], new Map(), progressOf({}), 367), 367);
    const { sites, stageByCell } = mapOf([[327, 10001, 1], [328, 10001, 1]]);
    (sites[0] as { buildingId?: string }).buildingId = '';
    (sites[1] as { buildingId?: string }).buildingId = '69004';
    assert.equal(territoryDefaultCameraCell(sites, stageByCell, progressOf({}), 367), 328,
        '未解锁未通过时回第一关，仍优先带建筑的承载格');
});

test('接线：进页面 / 换章与预告回位都改走 territoryDefaultCameraCell', () => {
    const source = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    const renderAt = source.indexOf('private renderAll(');
    const render = source.slice(renderAt, source.indexOf('\n    private ', renderAt + 10));
    assert.match(render, /territoryDefaultCameraCell\(\s*state\.map\.sites, state\.stageByCell, state\.progress, state\.map\.startCellId\)/,
        '进页面 / 换章 / 从其他界面切回默认落点必须是新默认相机格');
    assert.ok(render.indexOf('this.mapView.resetMapZoom()') < render.indexOf('this.scrollToCell(cellId, state.layout, 0, 0)'),
        '默认落点仍按默认倍率瞬时居中');
    const returnBranch = render.indexOf('if (returnCamera && returnCamera.chapterId === state.chapterId)');
    assert.ok(returnBranch > 0 && returnBranch < render.indexOf('this.mapView.resetMapZoom()'),
        '战斗返回快照分支仍排在默认相机落位之前（保留进战斗前相机）');
    assert.ok(returnBranch < render.indexOf('this.scrollToCell(cellId, state.layout, 0, 0)'),
        '默认相机 scrollToCell 必须落在 else 分支，不能覆盖战斗返回相机');
    const restoreAt = source.indexOf('restorePreviewGuideCamera(): void {');
    assert.ok(restoreAt > 0);
    const restore = source.slice(restoreAt, source.indexOf('\n    private ', restoreAt + 10));
    assert.match(restore, /territoryDefaultCameraCell\(\s*state\.map\.sites, state\.stageByCell, state\.progress, state\.map\.startCellId\)/,
        '预告演完回位也回到同一个默认相机格');
});
