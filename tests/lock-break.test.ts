/**
 * 功能解锁时「锁消失」的小演出（`app/common/LockBreak.ts`）。
 *
 * 用户口径（2026-12-09）：「解锁功能可以播放一个锁消失的动画（类似卡牌详情技能解锁）」。
 * 这里是**纯曲线**那一半：缩放 / 旋转 / 透明度随进度怎么变，逐条钉死。
 * 起播时机（锁原来亮着、这一拍解开才演）由三个宿主的守卫用例钉，见文件末。
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LOCK_BREAK_SECONDS, LOCK_BREAK_SHATTER_AT, LockBreakPlayer, lockBreakAt } from '../assets/script/app/common/LockBreak';

const strip = (path: string): string => readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

test('起手不动：进度 0 ⇒ 原大小、不旋转、不透明', () => {
    const start = lockBreakAt(0);
    assert.equal(start.scale, 1);
    assert.equal(start.degrees, 0);
    assert.equal(start.alpha, 1);
});

test('蓄力段只摇晃、不掉透明度（先让玩家看见锁在动，再让它没）', () => {
    for (const p of [0.05, 0.1, 0.2, 0.3]) {
        const value = lockBreakAt(p);
        assert.equal(value.alpha, 1, `进度 ${p} 不该开始淡出`);
        assert.ok(Math.abs(value.degrees) <= 9, `摇晃幅度不超过 9°（实际 ${value.degrees}）`);
    }
    // 来回摆动：同一段里必须出现正负两个方向。
    const samples = [0.02, 0.06, 0.1, 0.14, 0.18, 0.22].map((p) => lockBreakAt(p).degrees);
    assert.ok(samples.some((d) => d > 0.5) && samples.some((d) => d < -0.5), '必须左右摆，不能只往一边偏');
});

test('衔接处不跳：蓄力结束（碎开那一拍）角度回到 0', () => {
    const before = lockBreakAt(LOCK_BREAK_SHATTER_AT - 0.0001);
    const at = lockBreakAt(LOCK_BREAK_SHATTER_AT);
    assert.ok(Math.abs(before.degrees) < 0.05, '临近碎开角度应收敛到 0');
    assert.equal(at.degrees, 0);
    assert.equal(at.alpha, 1, '碎开那一拍才开始淡出');
});

test('淡出段：越大越透，结束时全透明并撑到最大', () => {
    const values = [0.4, 0.55, 0.7, 0.85, 1].map((p) => lockBreakAt(p));
    for (let i = 1; i < values.length; i++) {
        assert.ok(values[i].alpha < values[i - 1].alpha, '透明度必须单调降');
        assert.ok(values[i].scale > values[i - 1].scale, '缩放必须单调升（读作炸开，不是缩没）');
    }
    const end = lockBreakAt(1);
    assert.equal(end.alpha, 0, '★演完必须完全透明，否则锁会半透明地留着');
    assert.equal(end.scale, 1.44);
    assert.ok(Math.abs(end.degrees - 26) < 1e-9);
});

test('越界 / 脏值按两端夹住（帧卡顿递进来 1.7 也不能算出怪值）', () => {
    assert.deepEqual(lockBreakAt(-3), lockBreakAt(0));
    assert.deepEqual(lockBreakAt(1.7), lockBreakAt(1));
    assert.deepEqual(lockBreakAt(Number.NaN), lockBreakAt(0));
    assert.ok(LOCK_BREAK_SECONDS > 0.3 && LOCK_BREAK_SECONDS < 1, '时长要短于技能解锁的 1.0s（底栏锁是顺手反馈）');
});

test('★三个宿主都只在「锁原本亮着 → 这一拍解开」时起播（否则每帧重算会常驻闪光）', () => {
    const tab = strip('assets/script/app/common/TabButton.ts');
    assert.match(tab, /const lockWasVisible = this\.lockIcon\.isValid && this\.lockIcon\.active/,
        '底栏要先记「锁是不是亮的」再改 active');
    assert.match(tab, /if \(enabled && lockWasVisible\) this\.lockBreak\.play\(this\.lockIcon\)/);
    assert.match(tab, /update\(dt: number\): void \{\s*this\.lockBreak\.update\(dt\);/, 'TabButton.update 必须带着 dt 推进演出');

    const nav = strip('assets/script/app/role/RoleNavItem.ts');
    assert.match(nav, /if \(!locked && lockWasVisible\) this\.lockBreak\.play\(this\.lockIcon\)/);
    assert.match(nav, /update\(dt\?: number\): void \{\s*this\.lockBreak\.update\(dt\);/, 'RoleNavItem 必须有 update 推进');

    const page = strip('assets/script/app/adventure/view/AdventurePage.ts');
    assert.match(page, /if \(!locked && lockWasVisible\) this\.lockBreakOf\(index\)\.play\(lock\)/);
    assert.match(page, /update\(dt\?: number\): void \{\s*for \(const player of this\.lockBreaks\) player\.update\(dt\);/,
        'AdventurePage 每帧推进所有卡片');
});


test('★播放器行为：演完把锁藏起来并复位，`dt` 累加（不读墙钟）', () => {
    const node = makeFakeLock();
    const player = new LockBreakPlayer();
    player.play(node as unknown as Parameters<LockBreakPlayer['play']>[0]);
    assert.equal(player.playing, true);
    assert.equal(node.active, true, '演出期间锁必须还看得见（否则就是「凭空消失」）');

    player.update(0.1);
    assert.ok(node.scaleX > 1, '蓄力段要撑起来');
    player.update(0.2);
    player.update(0.2);
    assert.equal(player.playing, false, '0.42s 演完');
    assert.equal(node.active, false, '★演完锁必须收起来');
    assert.equal(node.scaleX, 1, '缩放要复位（下一格复用同一个节点）');
    assert.equal(node.angle, 0);
    assert.equal(node.opacity.opacity, 255, '透明度要还原，别让下一次解锁从半透明开始');
});

test('同一条锁重复 play 不重置进度（底栏锁态重算 / 释放后重复 setEnabled 不打断抖动消失）', () => {
    const node = makeFakeLock();
    const player = new LockBreakPlayer();
    player.play(node as unknown as Parameters<LockBreakPlayer['play']>[0]);
    player.update(0.2);
    player.play(node as unknown as Parameters<LockBreakPlayer['play']>[0]);
    assert.equal(player.playing, true);
    assert.ok(node.scaleX > 1, '已在播时再 play 不回退到第 0 帧');
    player.update(0.22);
    assert.equal(player.playing, false, '累计 0.42s 照常演完');
    assert.equal(node.active, false);
});

test('中断：换格 / 提前解锁时 stop 立刻收锁，不留半截缩放', () => {
    const node = makeFakeLock();
    const player = new LockBreakPlayer();
    player.play(node as unknown as Parameters<LockBreakPlayer['play']>[0]);
    player.update(0.2);
    player.stop();
    assert.equal(player.playing, false);
    assert.equal(node.active, false);
    assert.equal(node.scaleX, 1);
});

/** 假锁节点：只实现播放器会碰的那几个口（cc 的 Node 在 Node 环境里跑不起来）。 */
function makeFakeLock() {
    const node = {
        active: true,
        isValid: true,
        angle: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: { opacity: 255, isValid: true },
        getComponent: () => null,
        addComponent: () => node.opacity,
        setScale(x: number, y: number): void { node.scaleX = x; node.scaleY = y; },
    };
    return node;
}
