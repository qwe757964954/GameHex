/**
 * 2026-12-03 需求：「领地的镜头移动到下一个地块要平滑的速度，现在有点像跳过去的」。
 *
 * 根因不是缓动曲线，而是 `ScrollView.scrollToOffset(vec, 0)` 的**第二个参数就是时长** ——
 * 恒传 0 = 一帧之内换画面，四条"挪镜头"的路径全都在跳。
 *
 * 这一份只钉三件事（实现细节的样本都在 `MainTerritoryMap.scrollToCell` 里）：
 *   ① 常量本身：必须 > 0，且不许拖到"点了没反应"的量级；
 *   ② 平滑的三条路径真的把时长传下去了（默认值，不许再写死 0）；
 *   ③ 仍要瞬时的那两条路径**保留** 0 —— 它们是"画面刚出现就该在这一格"，不是"移动"。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TERRITORY_MAP_SCROLL_SECONDS } from '../assets/script/app/territory/model/TerritoryMapLayout';

const PAGE = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');

/** 取某个私有方法的方法体（到下一个 `private ` 为止），守卫只在这个范围里找。 */
function methodBody(source: string, signature: string): string {
    const at = source.indexOf(signature);
    assert.ok(at > 0, `要有 ${signature}`);
    return source.slice(at, source.indexOf('\n    private ', at + 10));
}

test('★★时长：0.45s，既不是 0（跳）也没拖成"点了没反应"', () => {
    assert.equal(TERRITORY_MAP_SCROLL_SECONDS, 0.45);
    assert.ok(TERRITORY_MAP_SCROLL_SECONDS > 0,
        '0 = 瞬移，就是本次要修的那个"跳过去"');
    assert.ok(TERRITORY_MAP_SCROLL_SECONDS <= 1,
        '超过 1s 会读成"点了没反应"；跨两屏也是这 0.45s，宁可略快');
});

test('★★★scrollToCell：时长作为参数传进 scrollToOffset，且开引擎缓动', () => {
    const body = methodBody(PAGE, 'private scrollToCell(');
    assert.match(body, /seconds = TERRITORY_MAP_SCROLL_SECONDS/,
        '默认走常量：调用点不传就是平滑');
    assert.match(body, /this\.mapScrollView\.scrollToOffset\(new Vec2\(offset\.x, offset\.y\), seconds, true\)/,
        '第二参是时长（不是速度档），第三参 attenuated 打开缓入缓出');
    assert.doesNotMatch(body, /scrollToOffset\([^;]*, 0\)/,
        '不许再写死 0 —— 那正是"跳过去"的根因');
});

test('★★★重试补滚沿用同一档时长（瞬时路径别补出一段滑行）', () => {
    const body = methodBody(PAGE, 'private scrollToCell(');
    assert.match(body, /this\.scrollToCell\(cellId, layout, retry \+ 1, seconds\)/,
        '首屏尺寸为 0 的那几条路径多是"瞬时落位"，重试必须沿用调用方的时长');
});

test('★★仍要瞬时的两条路径：进页面 / 换章、战斗回城', () => {
    const body = methodBody(PAGE, 'private renderAll(');
    assert.match(body, /this\.scrollToCell\(cellId, state\.layout, 0, 0\)/,
        'resetScroll 那一拍（六档落点 / 回城指定格）必须瞬时：'
        + '页面刚出现时从原点滑几屏会读成镜头乱跑；回城紧接着要量格心世界坐标当宝箱起飞点');
});

test('★★平滑的两条路径：快速寻敌 / 引导前进都用默认时长', () => {
    // 快速寻敌（`focusCell` 命令）：`this.scrollToCell(command.cellId, this.state.layout)`
    const command = methodBody(PAGE, 'private onCommand(');
    assert.match(command, /this\.scrollToCell\(command\.cellId, this\.state\.layout\)/,
        '不传第三、四参 ⇒ 走默认 0.45s，这正是"移动到下一个地块"要的平滑');

    // 引导抖动做完后自动前进（§107）
    const advance = methodBody(PAGE, 'private stepGuideAdvance(');
    assert.match(advance, /this\.scrollToCell\(cellId, state\.layout\)/);
    assert.doesNotMatch(advance, /scrollToCell\([^)]*,\s*0\s*\)/,
        '前进不许瞬时 —— 用户就是看着这一跳才提的需求');
});
