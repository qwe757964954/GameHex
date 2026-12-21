import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MainJumpKind, resolveMainJump } from '../assets/script/app/main/MainJump';
import { MainTab } from '../assets/script/app/main/MainTabModel';
import { TerritoryIntent, TerritoryViewCommand } from '../assets/script/app/territory/application/TerritoryEvents';

/**
 * 需求（2026-12-08）：
 *
 * > 「翻开地块」类任务点前往后自动滚到 / 高亮待解锁的那一格
 *
 * 链路：任务详情 `requestMainJump` → `resolveMainJump`（47 ⇒ 领地 + `focusUnlock`）
 * → 组合层切页后在 `Presented` 补发 `TerritoryIntent.FocusNextUnlock`
 * → 控制器翻成 `TerritoryViewCommand.FocusNextUnlock` → 页面 `focusNextUnlockCell()`
 * 用 `territoryHomeFocusCell` 选点 → `scrollToCell` + `playCellNotice`。
 *
 * 选点口径**必须**与「进页面 / 换章的第一拍」同源：两处都走七档纯函数、喂同一份渲染态，
 * 否则会出现「任务让我去翻的那一格」和「重新进领地停的那一格」是两个答案。
 */

const PAGE = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const CONTROLLER = readFileSync('assets/script/app/territory/application/TerritoryController.ts', 'utf8');

/** 页面里 `focusNextUnlockCell` 的方法体（到下一个 `private` 成员为止，避免误伤邻近方法）。 */
function focusNextUnlockBody(): string {
    const at = PAGE.indexOf('private focusNextUnlockCell');
    assert.ok(at >= 0, '页面必须有 focusNextUnlockCell');
    const rest = PAGE.slice(at + 1);
    const end = rest.indexOf('\n    private ');
    return end < 0 ? rest : rest.slice(0, end);
}

test('★★★翻开地块任务：落点恒为领地，且带「待解锁聚焦」标记', () => {
    assert.deepEqual(resolveMainJump({ mainTaskType: 47, goto: 1 }), {
        kind: MainJumpKind.Tab, tab: MainTab.Territory, focusUnlock: true,
    });
    // 表里 47 的 goto 混填了 1/2/4/7（英雄 / 关卡 / 民兵天赋 / 快速战斗）⇒ 一个都不许生效。
    for (const goto of [1, 2, 4, 7]) {
        const route = resolveMainJump({ mainTaskType: 47, goto });
        assert.equal(route?.kind, MainJumpKind.Tab);
        assert.equal(route?.kind === MainJumpKind.Tab && route.focusUnlock, true, `goto=${goto}`);
        assert.equal(route?.kind === MainJumpKind.Tab && !!route.focusLevel, false, `goto=${goto} 不该带快速寻敌`);
    }
});

test('★★意图与视图命令各有一条，名字不与快速寻敌混用', () => {
    assert.equal(TerritoryIntent.FocusNextUnlock, 'focusNextUnlock');
    assert.equal(TerritoryViewCommand.FocusNextUnlock, 'focusNextUnlock');
    assert.notEqual(TerritoryIntent.FocusNextUnlock, TerritoryIntent.FocusLevel);
});

test('★★控制器：意图只翻成一条聚焦命令（选点不归控制器）', () => {
    assert.match(CONTROLLER, /case TerritoryIntent\.FocusNextUnlock: this\.command\(\{ kind: TerritoryViewCommand\.FocusNextUnlock \}\);/);
});

test('★★★页面：选点走七档纯函数，喂的渲染态与「进页面第一拍」同源', () => {
    const body = focusNextUnlockBody();
    assert.match(body, /territoryHomeFocusCell\(\{/, '选点只能走七档纯函数（与进页面 / 换章同一个）');
    for (const key of ['map: state.map', 'progress: state.progress', 'stageByCell: state.stageByCell',
        'randomResourceOpenableCells: state.randomResourceOpenableCells']) {
        assert.ok(body.includes(key), `选点入参缺 ${key}：少传就等于按「没有随机格 / 没有关卡」算，指错格`);
    }
    // 先挪镜头、再抖那一格：`scrollToCell` 收口会按档位挂引导抖，`playCellNotice` 只兜挂不上的档。
    const scrollAt = body.indexOf('this.scrollToCell(cellId');
    const noticeAt = body.indexOf('this.mapView?.playCellNotice(cellId)');
    assert.ok(scrollAt >= 0 && noticeAt > scrollAt, '`playCellNotice` 必须在 `scrollToCell` 之后');
});

test('★★页面：命令有消费分支，缺了就等于意图石沉大海', () => {
    assert.match(PAGE, /case TerritoryViewCommand\.FocusNextUnlock: if \(!this\.suspended\) this\.focusNextUnlockCell\(\); break;/);
    // 只指路：不许顺手选点 / 开详情（翻开哪一格由玩家决定）。
    assert.ok(!/selectSite|closeDetail|openLevelTip/.test(focusNextUnlockBody()), '聚焦不该替玩家点开任何面板');
});
