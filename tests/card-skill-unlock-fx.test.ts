/**
 * 技能解锁演出（2026-11-27 用户口径）。
 *
 * 需求原文：「卡牌升级成功，返回详情界面后，满足技能解锁条件时播放技能解锁动画
 *   1. 锁摇晃放大，变透消失
 *   2. 技能图标点亮
 *   3. 最后弹出通用提示 【技能名】已解锁」
 *
 * 这条链每一段断了都**不报错**，只是「看着没反应」：
 *  ① 「刚解锁」认错 —— 换卡也播、或每次都播 ⇒ 打开任何卡都在抖锁；
 *  ② 演出被重渲染冲掉 —— `renderHexSlot` 每帧幂等写 `lockRoot.active = !unlocked`，
 *     不挡一下，锁在第一帧就被藏掉，玩家只看到「图标亮了一下」；
 *  ③ 提示和演出同帧弹 —— 三件事一起炸，读不出因果。
 * 所以这里分三层钉：纯函数（形状）、源码顺序（谁先谁后）、以及两处「只播一次」的守卫。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const SLOT_SRC = readFileSync('assets/script/app/card/CardDetailHexSlot.ts', 'utf8');
const PAGE_SRC = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');

// ==================== A. 纯函数：跑真源码，别复制算法 ====================

function loadSlotModule(): {
    lockUnlockAt: (p: number) => { scale: number; degrees: number; alpha: number };
    iconUnlockAt: (p: number) => { lit: number; scale: number };
    SKILL_UNLOCK_SECONDS: number;
    SKILL_UNLOCK_TIP_DELAY: number;
} {
    class Button { }
    class Color {
        r = 255; g = 255; b = 255; a = 255;
        constructor(r = 255, g = 255, b = 255, a = 255) { this.r = r; this.g = g; this.b = b; this.a = a; }
        set(r: number, g: number, b: number, a: number): this {
            this.r = r; this.g = g; this.b = b; this.a = a; return this;
        }
    }
    const cc = {
        _decorator: { ccclass: () => (target: unknown) => target, property: () => () => undefined },
        Button, Color, UIOpacity: class { }, Node: class { }, Sprite: class { },
        Label: class { }, SpriteFrame: class { }, UITransform: class { }, Widget: class { },
    };
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(SLOT_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText, {
        exports,
        require: (id: string) => (id === './CardTheme'
            ? { CARD_THEME_COLORS: { hexSlotDimTint: new Color(86, 78, 68, 255) } }
            : cc),
    });
    return exports as ReturnType<typeof loadSlotModule>;
}

const slot = loadSlotModule();

test('A1 锁：起点原样、终点透明，缩放一路放大、透明度只降不升', () => {
    const start = slot.lockUnlockAt(0);
    assert.equal(start.scale, 1, '起手不能已经放大（否则第一帧就是「跳」）');
    assert.equal(start.alpha, 1);
    assert.equal(start.degrees, 0, '起手角度为 0，否则锁会从歪着的姿态开始摇');

    assert.equal(slot.lockUnlockAt(1).alpha, 0, '收尾必须完全透明，否则锁留下一个半透影子');

    let lastScale = 0;
    let lastAlpha = 1;
    for (let i = 0; i <= 40; i++) {
        const p = i / 40;
        const now = slot.lockUnlockAt(p);
        assert.ok(now.scale >= lastScale - 1e-9, `缩放必须单调不减：p=${p}`);
        assert.ok(now.alpha <= lastAlpha + 1e-9, `透明度必须单调不增：p=${p}`);
        assert.ok(now.alpha >= 0 && now.alpha <= 1);
        lastScale = now.scale;
        lastAlpha = now.alpha;
    }
    assert.ok(lastScale > 1.2, '要真的「放大」，不是原地消失');
});

test('A2 锁：先摇后淡 —— 前半程不透明，摆幅衰减到 0', () => {
    // 淡出起点之前必须还是全不透明，否则「摇」和「变透」两件事糊在一起
    assert.equal(slot.lockUnlockAt(0.3).alpha, 1);
    assert.equal(slot.lockUnlockAt(0.42).alpha, 1);
    assert.ok(slot.lockUnlockAt(0.6).alpha < 1, '0.42 之后要开始变透');

    const early = Math.max(...[0.05, 0.1, 0.15, 0.2].map(p => Math.abs(slot.lockUnlockAt(p).degrees)));
    const late = Math.max(...[0.85, 0.9, 0.95].map(p => Math.abs(slot.lockUnlockAt(p).degrees)));
    assert.ok(early > 1, '前段要有明显摆幅');
    assert.ok(late <= early / 2, `尾段摆幅要收（前段 ${early.toFixed(2)}°，尾段 ${late.toFixed(2)}°）`);
});

test('A3 图标：从暗到亮单调，中间弹一下再回正', () => {
    assert.equal(slot.iconUnlockAt(0).lit, 0, '起手必须是暗的，否则「点亮」没有对比');
    assert.equal(slot.iconUnlockAt(1).lit, 1, '收尾回到原色');
    let lastLit = -1;
    for (let i = 0; i <= 40; i++) {
        const now = slot.iconUnlockAt(i / 40);
        assert.ok(now.lit >= lastLit - 1e-9, `点亮必须单调：p=${i / 40}`);
        lastLit = now.lit;
    }
    const peak = Math.max(...[0.3, 0.4, 0.5, 0.6, 0.7].map(p => slot.iconUnlockAt(p).scale));
    assert.ok(peak > 1.05, `点亮要弹一下（峰值 ${peak.toFixed(3)}）`);
    assert.ok(Math.abs(slot.iconUnlockAt(1).scale - 1) < 1e-9, '收尾缩放回 1，别留个偏大的图标');
});

test('A4 点亮晚于锁起手：锁先动，图标后亮', () => {
    // 同一进度下，锁已经在摇/放大时图标还应该接近全暗 —— 三步的顺序感靠这个错峰
    const p = 0.1;
    assert.ok(Math.abs(slot.lockUnlockAt(p).degrees) > 0, '锁已经开始摇');
    assert.equal(slot.iconUnlockAt(p).lit, 0, '此时图标还没开始亮');
});

// ==================== B. 源码顺序与「只播一次」 ====================

test('B1 演出期间必须挡住重渲染，否则锁在第一帧就被藏掉', () => {
    const body = PAGE_SRC.slice(
        PAGE_SRC.indexOf('private renderHexSlot'),
        PAGE_SRC.indexOf('private queueSkillUnlockTip'),
    );
    assert.match(body, /const nextSkillId = configured \? data\.skillId : 0;/);
    // 守卫本体：认 id 的那一次调用必须在 `return;` 里当场退出。
    const guardMatch = /if \(([^\n]*isPlayingUnlock\(nextSkillId\))\) return;/.exec(body);
    const guard = guardMatch ? guardMatch.index : -1;
    assert.ok(guard >= 0, 'renderHexSlot 必须先问「是不是在演解锁」');
    // 格桩（用例里手写的假格子）不一定实现这个方法，所以必须带 typeof 兜底，
    // 否则「跑用例」和「跑游戏」会走出两条不同的路径。
    assert.match(guardMatch![1], /typeof slot\.isPlayingUnlock === 'function'/,
        '先判方法存在，格桩没有这个方法时按「没在演出」处理');
    assert.ok(guard < body.indexOf('slot.skillId = nextSkillId;'),
        '挡在写 skillId 之前：写完再挡，格子的身份已经被换掉了');
    assert.ok(guard < body.indexOf('slot.lockRoot.active = !unlocked;'),
        '挡在写锁节点之前 —— 这一行就是「演出看不到」的元凶');
});

test('B2 「刚解锁」只在同一张卡内部比较：换卡 / 首次打开只记录不播', () => {
    const tracker = PAGE_SRC.slice(
        PAGE_SRC.indexOf('private trackSkillUnlocks'),
        PAGE_SRC.indexOf('private renderHexSlot'),
    );
    assert.match(tracker, /const fresh = this\.renderedCardId !== this\.lockedCardId;/);
    assert.match(tracker, /if \(fresh\) \{[\s\S]{0,200}?this\.lockedSkillIds\.clear\(\);[\s\S]{0,120}?this\.pendingSkillUnlock\.clear\(\);/);
    assert.match(tracker, /if \(!slot\.unlocked\) \{[\s\S]{0,120}?this\.lockedSkillIds\.add\(slot\.skillId\);[\s\S]{0,40}?continue;/,
        '锁着的技能要记下来，下一帧才认得出「刚解锁」');
    assert.match(tracker, /if \(!fresh && this\.lockedSkillIds\.delete\(slot\.skillId\)\) this\.pendingSkillUnlock\.add\(slot\.skillId\);/,
        '只有「上一帧锁着 + 这一帧解锁 + 同一张卡」才算刚解锁');
});

test('B3 一个技能只播一次：靠从待播集合里 delete', () => {
    assert.match(PAGE_SRC,
        /if \(configured && unlocked && this\.pendingSkillUnlock\.delete\(nextSkillId\)\) \{/,
        '认领一次就删，别每次重渲染都重播');
    assert.match(PAGE_SRC, /slot\.playUnlock\(nextSkillId\);/);
    assert.match(PAGE_SRC, /this\.queueSkillUnlockTip\(data\.name\);/);
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private renderHexSlot'), PAGE_SRC.indexOf('private queueSkillUnlockTip'));
    assert.ok(body.indexOf('slot.playUnlock(nextSkillId)') < body.indexOf('this.queueSkillUnlockTip(data.name)'),
        '先起演出再排提示：提示要落在锁淡完那一拍，不能反过来');
});

test('B4 提示落在演出中途、文案是「<技能名>已解锁」、多个技能错开', () => {
    assert.ok(slot.SKILL_UNLOCK_TIP_DELAY > 0.3 && slot.SKILL_UNLOCK_TIP_DELAY < slot.SKILL_UNLOCK_SECONDS,
        `提示要在演出内、锁淡完之后（${slot.SKILL_UNLOCK_TIP_DELAY}s / 共 ${slot.SKILL_UNLOCK_SECONDS}s）`);
    assert.match(PAGE_SRC, /const text = `\$\{name \|\| CARD_LINEUP_TEXTS\.detailChainLocked\}\$\{CARD_LINEUP_TEXTS\.skillUnlocked\}`;/,
        '文案 = 技能名 + 「已解锁」');
    assert.match(PAGE_SRC, /this\.scheduleOnce\(\(\) => \{ FW\.showTip\(text\); \}, delay\);/,
        '走 scheduleOnce 排到那一拍；同帧弹就是三件事一起炸');
    assert.match(PAGE_SRC, /const delay = SKILL_UNLOCK_TIP_DELAY \+ this\.skillUnlockTipCount \* SKILL_UNLOCK_TIP_GAP;/,
        '同一拍解开两个技能时要错开');
    assert.match(PAGE_SRC, /private skillUnlockTipCount = 0;/);
    assert.match(PAGE_SRC, /this\.skillUnlockTipCount = 0;/, '每次 render 重置计数');
});

test('B5 换格自动收演出：`isPlayingUnlock` 认技能 id', () => {
    assert.match(SLOT_SRC, /isPlayingUnlock\(nextSkillId: number\): boolean \{/);
    assert.match(SLOT_SRC, /if \(nextSkillId !== this\.unlockSkillId\) \{[\s\S]{0,120}?this\.stopUnlock\(\);[\s\S]{0,40}?return false;/,
        '虚拟列表把这一格复用给别的技能时要立刻收，否则新技能顶着旧演出');
});

test('B6 收尾把三样都复位：锁藏起来、缩放角度归零、图标颜色还原', () => {
    const stop = SLOT_SRC.slice(SLOT_SRC.indexOf('stopUnlock(): void {'), SLOT_SRC.indexOf('private applyUnlock'));
    assert.match(stop, /this\.lockRoot\.active = false;/, '演完锁要收起（此时已经是「已解锁」态）');
    assert.match(stop, /this\.lockRoot\.setScale\(1, 1, 1\);/);
    assert.match(stop, /this\.lockRoot\.angle = 0;/);
    assert.match(stop, /this\.clearTint\(\);/, '图标颜色必须还原，否则未点亮的暗色调会留在格子上');
    const clear = SLOT_SRC.slice(SLOT_SRC.indexOf('private clearTint'), SLOT_SRC.indexOf('private ensureLockOpacity'));
    assert.match(clear, /this\.skillArt\.node\.setScale\(1, 1, 1\);/, '弹一下的缩放要回正');
});
