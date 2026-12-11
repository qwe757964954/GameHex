/**
 * 「功能解锁锁态重算」节拍的单测 + 两个宿主的用法守卫。
 *
 * 钉住的是**节流必须是尾部**：从战斗回城时，本地渲染 → 服务端合并 → 结算落账会在 1 秒内
 * 连发 2~3 次 `Render`，落账那一拍正好落在窗口里。窗口内直接 `return` 会把它丢掉，
 * 之后要等到收地探索结算才有下一次 `Render` —— 表现是「打赢 1-3 回到领地，商店还锁着，
 * 直到点开任务领完奖励关掉弹窗才解锁」。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    FEATURE_LOCK_REFRESH_INTERVAL_MS,
    planFeatureLockRefresh,
} from '../assets/script/app/main/FeatureLockRefresh';

const source = path => readFileSync(new URL(`../assets/script/app/bootstrap/main/${path}`, import.meta.url), 'utf8');

test('从没算过 ⇒ 立刻重算', () => {
    const plan = planFeatureLockRefresh(1_000, 0);
    assert.deepEqual(plan, { runNow: true, trailingSeconds: 0 });
});

test('节流窗口内 ⇒ 不立刻算，给出一拍尾部补拍', () => {
    const lastAt = 10_000;
    const plan = planFeatureLockRefresh(lastAt + 400, lastAt);
    assert.equal(plan.runNow, false, '窗口内不能直接丢弃');
    assert.equal(plan.trailingSeconds, 0.6, '补拍落在窗口末尾（剩余 600ms）');
});

test('窗口已过 ⇒ 立刻重算', () => {
    const lastAt = 10_000;
    assert.equal(planFeatureLockRefresh(lastAt + FEATURE_LOCK_REFRESH_INTERVAL_MS, lastAt).runNow, true);
    assert.equal(planFeatureLockRefresh(lastAt + 5_000, lastAt).runNow, true);
});

test('节流间隔按 1 秒（晚一拍解开玩家察觉不到，不能更长）', () => {
    assert.equal(FEATURE_LOCK_REFRESH_INTERVAL_MS, 1000);
});

test('★底栏：窗口内不许 return 丢掉这一拍，必须排补拍', () => {
    const tabs = source('MainTabsComposition.ts');
    assert.doesNotMatch(tabs, /if \(now - this\.lockRefreshAt < [A-Z_]+\) return;/,
        '丢弃式节流会把「落账那一拍」吞掉 —— 通关后锁态就再也不重算');
    assert.match(tabs, /planFeatureLockRefresh\(now, this\.lockRefreshAt\)/);
    assert.match(tabs, /this\.scheduleTrailingLockRefresh\(plan\.trailingSeconds\)/);
    assert.match(tabs, /this\.host\.scheduleOnce\(/, '补拍挂在宿主组件上，页面销毁即作废');
});

test('★角色导航：同一套尾部补拍（页面侧不能各写一份丢弃式节流）', () => {
    const page = source('MainPageComposition.ts');
    assert.doesNotMatch(page, /if \(now - this\.lockRefreshAt < [A-Z_]+\) return;/);
    assert.match(page, /planFeatureLockRefresh\(now, this\.lockRefreshAt\)/);
    assert.match(page, /this\.scheduleTrailingLockRefresh\(plan\.trailingSeconds\)/);
    assert.match(page, /territory\.scheduleOnce\(/);
});
