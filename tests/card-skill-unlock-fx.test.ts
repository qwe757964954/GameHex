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
    lockShardProgressAt: (p: number) => number;
    lockShardAt: (p: number, index: number) => { x: number; y: number; angle: number; scale: number; alpha: number };
    lockShardOutline: (index: number) => readonly (readonly [number, number])[];
    lockShockRingAt: (p: number) => { radius: number; alpha: number; lineWidth: number };
    LOCK_SHARD_COUNT: number;
    LOCK_SHATTER_AT: number;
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
        clone(): Color {
            return new Color(this.r, this.g, this.b, this.a);
        }
    }
    const cc = {
        _decorator: { ccclass: () => (target: unknown) => target, property: () => () => undefined },
        Button, Color, UIOpacity: class { }, Node: class { }, Sprite: class { },
        Label: class { }, SpriteFrame: class { }, UITransform: class { }, Widget: class { },
        Graphics: class { },
    };
    const exports: Record<string, unknown> = {};
    runInNewContext(ts.transpileModule(SLOT_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText, {
        exports,
        require: (id: string) => (id === './CardTheme'
            ? {
                CARD_THEME_COLORS: {
                    normal: new Color(255, 255, 255, 255),
                    hexSlotDimTint: new Color(86, 78, 68, 255),
                    lockShardFill: new Color(176, 226, 255, 210),
                    lockShardStroke: new Color(255, 255, 255, 235),
                },
            }
            : cc),
    });
    return exports as ReturnType<typeof loadSlotModule>;
}

const slot = loadSlotModule();

test('A1 锁：起点原样、蓄力一路放大、碎开那一拍整颗消失', () => {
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
    assert.ok(lastScale > 1.1, '要真的「蓄力放大」，不是原地消失');
    // 碎开点是硬切：这一拍之后锁不许再露出来（碎片接管），否则会看到「锁和碎片同时在」
    assert.equal(slot.lockUnlockAt(slot.LOCK_SHATTER_AT - 1e-6).alpha, 1);
    assert.equal(slot.lockUnlockAt(slot.LOCK_SHATTER_AT).alpha, 0);
    assert.equal(slot.lockUnlockAt(1).alpha, 0);
});

test('A2 锁：先摇后碎 —— 碎开前全不透明，摆幅衰减到 0', () => {
    // 蓄力阶段整颗锁是实的（「变透」已经交给碎片了，锁本体不许自己淡）
    for (const p of [0, 0.1, 0.2, 0.3, slot.LOCK_SHATTER_AT - 1e-6]) {
        assert.equal(slot.lockUnlockAt(p).alpha, 1, `蓄力期 p=${p} 不该变透`);
    }

    const early = Math.max(...[0.05, 0.1, 0.15, 0.2].map(p => Math.abs(slot.lockUnlockAt(p).degrees)));
    const late = Math.max(...[0.28, 0.3, 0.33].map(p => Math.abs(slot.lockUnlockAt(p).degrees)));
    assert.ok(early > 1, '前段要有明显摆幅');
    assert.ok(late < early, `尾段摆幅要收（前段 ${early.toFixed(2)}°，尾段 ${late.toFixed(2)}°）`);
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

test('A5 碎片：7 片铺满一圈、互不重叠、都在环内（不是一坨）', () => {
    const count = slot.LOCK_SHARD_COUNT;
    assert.ok(count >= 6 && count <= 8, `片数 ${count} 太少像没碎、太多像渣`);

    const middles: number[] = [];
    for (let index = 0; index < count; index += 1) {
        const outline = slot.lockShardOutline(index);
        assert.ok(outline.length >= 8, '外弧 + 内弧都要有折线点，否则不是环切片');
        const radii = outline.map(([x, y]) => Math.hypot(x, y));
        assert.ok(Math.min(...radii) >= 6, `有顶点跑到环心（半径 ${Math.min(...radii).toFixed(1)}）`);
        assert.ok(Math.max(...radii) <= 26, `有顶点飞出环外（半径 ${Math.max(...radii).toFixed(1)}）`);
        const angles = outline.map(([x, y]) => Math.atan2(y, x) * 180 / Math.PI);
        // 用「相对本片中心角」的偏移量算跨度：直接取 min/max 会在 ±180° 那条线上炸（跨界片）
        // 中心角用**向量均值**：直接对 atan2 的角度取算术平均，跨 ±180° 的那片会算到 0° 附近
        const meanX = outline.reduce((sum, [x]) => sum + x, 0) / outline.length;
        const meanY = outline.reduce((sum, [, y]) => sum + y, 0) / outline.length;
        const middle = Math.atan2(meanY, meanX) * 180 / Math.PI;
        const offsets = angles.map(value => ((value - middle + 540) % 360) - 180);
        const span = Math.max(...offsets) - Math.min(...offsets);
        assert.ok(span > 20 && span < 360 / count, `第 ${index} 片的角度跨度 ${span.toFixed(0)}°`);
        middles.push(((middle + 360) % 360));
    }
    // 片与片等角度铺满一圈：排序后相邻间隔都约等于 360 / 片数（既不叠、也不漏一整块）
    middles.sort((a, b) => a - b);
    for (let index = 1; index < middles.length; index += 1) {
        const gap = middles[index] - middles[index - 1];
        assert.ok(Math.abs(gap - 360 / count) < 1e-6, `第 ${index - 1}→${index} 片的间隔 ${gap.toFixed(1)}°`);
    }
    const wrapGap = 360 - middles[middles.length - 1] + middles[0];
    assert.ok(Math.abs(wrapGap - 360 / count) < 1e-6, `收尾那一段漏了 ${wrapGap.toFixed(1)}°`);
});

test('A6 碎片：碎开前不出现、之后甩出去 + 重力下坠 + 自转 + 变透到 0', () => {
    const count = slot.LOCK_SHARD_COUNT;
    // 碎开之前碎片时钟是 0（视图据此整组隐藏），碎开之后才 0→1
    assert.equal(slot.lockShardProgressAt(slot.LOCK_SHATTER_AT), 0);
    assert.equal(slot.lockShardProgressAt(0), 0);
    assert.equal(slot.lockShardProgressAt(1), 1);

    for (let index = 0; index < count; index += 1) {
        const first = slot.lockShardAt(slot.LOCK_SHATTER_AT + 1e-6, index);
        assert.ok(Math.hypot(first.x, first.y) < 1, '碎开那一帧碎片还在原位（不能凭空跳出去）');
        assert.ok(first.alpha > 0.99, `碎开瞬间碎片要实的，实际 ${first.alpha}`);
        assert.ok(first.scale > 0.99);

        const end = slot.lockShardAt(1, index);
        // 掉落：先「甩出去」、后「越掉越快」，所以只从甩开那半段起要求单调下落
        let lastY = Number.POSITIVE_INFINITY;
        for (let step = 0; step <= 10; step += 1) {
            const at = slot.LOCK_SHATTER_AT + (1 - slot.LOCK_SHATTER_AT) * (0.55 + 0.45 * step / 10);
            const y = slot.lockShardAt(at, index).y;
            assert.ok(y <= lastY + 1e-9, `第 ${index} 片后段 y 回涨了：${lastY.toFixed(2)} → ${y.toFixed(2)}`);
            lastY = y;
        }
        assert.ok(end.y < 0, `第 ${index} 片末帧还没掉到锁心之下（y=${end.y.toFixed(1)}）`);
        assert.ok(Math.hypot(end.x, end.y) > 30, `第 ${index} 片几乎没动（离原点 ${Math.hypot(end.x, end.y).toFixed(1)}px）`);

        // 旋转：末帧角度明显不等于 0
        assert.ok(Math.abs(end.angle) > 60, `第 ${index} 片几乎没转（${end.angle.toFixed(0)}°）`);
        // 变透：末帧必须全透，否则碎片会留在格子上
        assert.equal(end.alpha, 0, '末帧必须全透，否则碎片会留在格子上');
        assert.ok(end.scale < 1, '边掉边缩，别越掉越大');
    }
});

test('A7 碎片：脏进度不吐 NaN（NaN 会直接写进节点坐标，整格内容消失）', () => {
    for (const dirty of [Number.NaN, -1, 2, Infinity]) {
        const visual = slot.lockShardAt(dirty, 3);
        for (const value of [visual.x, visual.y, visual.angle, visual.scale, visual.alpha]) {
            assert.ok(Number.isFinite(value), `脏入参 ${dirty} 算出了 ${value}`);
        }
        const outline = slot.lockShardOutline(3);
        for (const [x, y] of outline) assert.ok(Number.isFinite(x) && Number.isFinite(y));
    }
    // 越界片号回落到有效片，不许 undefined 崩在视图里
    assert.ok(slot.lockShardOutline(slot.LOCK_SHARD_COUNT + 3).length > 0);
    assert.ok(Number.isFinite(slot.lockShardAt(0.7, -1).x));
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
    // 格桩由 `tests/helpers/card-detail-hex-slot-stub.ts` 实现同一份渲染面，方法一定在，
    // 所以直接调用；再套 typeof 只会把「方法改名」藏成静默失效（动画消失但不报错）。
    assert.equal(guardMatch![1], 'slot.isPlayingUnlock(nextSkillId)',
        '直接调用：桩与 `CardDetailHexSlot` 同签名，不再做运行时方法探测');
    assert.equal(/typeof\s+slot\.isPlayingUnlock/.test(body), false,
        '不许再用 typeof 兜底');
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
    assert.match(PAGE_SRC, /const justUnlocked = this\.pendingSkillUnlock\.delete\(nextSkillId\);/,
        '认领一次就删，别每次重渲染都重播');
    assert.match(PAGE_SRC, /const heldUnlock = this\.heldSkillUnlock\.delete\(nextSkillId\);/,
        '被成功弹窗挡住的那批也要在放行时认领掉');
    assert.match(PAGE_SRC, /if \(configured && unlocked && \(justUnlocked \|\| heldUnlock\)\) \{/);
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

test('B7 碎片：挂在锁的**同级**、原点对齐锁图标、碎开前整组隐藏、收尾收起', () => {
    const create = SLOT_SRC.slice(SLOT_SRC.indexOf('private ensureShardRoot'), SLOT_SRC.indexOf('private clearTint'));
    // 同级而不是子节点：挂在锁下面会跟着蓄力阶段的摇晃/放大一起抖，碎片看起来像「黏在锁上」
    assert.match(create, /const parent = lockRoot\?\.parent;/);
    assert.match(create, /parent\.addChild\(root\);/);
    assert.equal(/lockRoot\.addChild\(root\)/.test(create), false, '碎片不能挂进 lockRoot');
    // 原点对齐锁图标（lockRoot 的第一个子节点），不是底盘中心
    assert.match(create, /const icon = lockRoot\.children\.length > 0 \? lockRoot\.children\[0\] : null;/);
    assert.match(create, /root\.setPosition\(\s*lockRoot\.position\.x \+ \(icon\?\.position\.x \?\? 0\),\s*lockRoot\.position\.y \+ \(icon\?\.position\.y \?\? 0\),/);
    // 每片一个 Graphics，只画一次（逐帧只动节点，不重画）
    assert.match(create, /const graphics = node\.addComponent\(Graphics\);/);
    assert.match(create, /const outline = lockShardOutline\(index\);/);

    const apply = SLOT_SRC.slice(SLOT_SRC.indexOf('private applyShards'), SLOT_SRC.indexOf('private ensureShardRoot'));
    assert.match(apply, /if \(elapsed <= 0\) \{\s*root\.active = false;\s*return;/, '碎开之前碎片必须整组隐藏');
    assert.match(apply, /const visual = lockShardAt\(progress, index\);/);
    assert.match(apply, /shard\.opacity\.opacity = Math\.round\(255 \* visual\.alpha\);/);

    const stop = SLOT_SRC.slice(SLOT_SRC.indexOf('stopUnlock(): void {'), SLOT_SRC.indexOf('private applyUnlock'));
    assert.match(stop, /if \(this\.shardRoot\?\.isValid\) this\.shardRoot\.active = false;/, '演完要收起碎片');
    assert.match(SLOT_SRC, /if \(this\.shardRoot\?\.isValid\) this\.shardRoot\.active = false;\s*this\.applyUnlock\(0\);/,
        '开演时先把上一轮的碎片收掉');
});

test('A8 冲击环：碎开那一拍才出现、由内向外炸开、同时变细变透', () => {
    const ring = slot.lockShockRingAt;
    // 碎开之前一帧都不画（否则格子会在蓄力阶段就闪一下白圈）
    assert.equal(ring(0).alpha, 0);
    assert.equal(ring(slot.LOCK_SHATTER_AT).alpha, 0);
    assert.equal(ring(slot.LOCK_SHATTER_AT - 0.01).alpha, 0);

    const first = ring(slot.LOCK_SHATTER_AT + 1e-4);
    assert.ok(first.alpha > 0.8, `碎开瞬间要够亮（${first.alpha.toFixed(2)}）`);
    assert.ok(first.radius < 16, `起手半径要小（${first.radius.toFixed(1)}），否则没有「炸开」的过程`);

    let lastRadius = 0;
    let lastAlpha = 1;
    let lastWidth = Number.POSITIVE_INFINITY;
    for (let step = 0; step <= 20; step += 1) {
        const at = slot.LOCK_SHATTER_AT + 0.001 + 0.33 * step / 20;
        const now = ring(at);
        assert.ok(now.radius >= lastRadius - 1e-9, `半径必须单调外扩：${lastRadius.toFixed(1)} → ${now.radius.toFixed(1)}`);
        assert.ok(now.alpha <= lastAlpha + 1e-9, '透明度必须单调收');
        assert.ok(now.lineWidth <= lastWidth + 1e-9, '环要越炸越细');
        lastRadius = now.radius;
        lastAlpha = now.alpha;
        lastWidth = now.lineWidth;
    }
    assert.ok(lastRadius > first.radius * 3, `炸开幅度太小（${first.radius.toFixed(1)} → ${lastRadius.toFixed(1)}）`);
    // 收完就不再画：窗口末尾 alpha 归 0，且不能撑到演出结束还在
    assert.equal(ring(1).alpha, 0);
    assert.ok(ring(slot.LOCK_SHATTER_AT + 0.4).alpha === 0, '白环不许比碎片活得久');
});

test('B8 冲击环：挂在碎片容器下（天然对齐锁心）、改用共享环图 Sprite 缩放淡出、收尾藏干净', () => {
    const create = SLOT_SRC.slice(SLOT_SRC.indexOf('private ensureShardRoot'), SLOT_SRC.indexOf('private clearTint'));
    assert.match(create, /const ring = new Node\('LockShock'\);/);
    assert.match(create, /root\.addChild\(ring\);/, '环要挂在 shardRoot 下：原点就是锁心，不用再算偏移');
    assert.match(create, /const shockSprite = ring\.addComponent\(Sprite\);/);
    assert.match(create, /shockSprite\.spriteFrame = getSharedRingFrame\(\);/);
    assert.match(create, /ring\.active = false;/, '建出来先藏着，等碎开那一拍');

    const apply = SLOT_SRC.slice(SLOT_SRC.indexOf('private applyShockRing'), SLOT_SRC.indexOf('private ensureShardRoot'));
    assert.match(apply, /const visual = lockShockRingAt\(progress\);/);
    assert.match(apply, /if \(visual\.alpha <= 0\.004\) \{[\s\S]{0,80}?ring\.active = false;/,
        '窗口外要隐藏白环');
    assert.match(apply, /ring\.setScale\(scale, scale, 1\);[\s\S]{0,80}?sprite\.color = this\.shockColor;/,
        '按半径缩放 + 透明度更新 Sprite');

    const stop = SLOT_SRC.slice(SLOT_SRC.indexOf('stopUnlock(): void {'), SLOT_SRC.indexOf('private applyUnlock'));
    assert.match(stop, /this\.shockRing\.active = false;/, '演完把白环藏起');
});

// ==================== C. 播放时机：等成功弹窗关掉再播（2026-12-03） ====================

/**
 * 需求原文：「升级解锁技能的动画再关闭升级界面后回到卡牌详情再播放」。
 *
 * 现状的病根是**顺序**：升级成功后控制器先 `refresh()`（详情↔技能链重画 ⇒ 判出
 * 「刚解锁」⇒ 演出立刻起播），再 `openUpgraded` 把成功弹窗盖上来。演出整个在
 * 弹窗底下演完，玩家关掉弹窗只看到一把已经消失的锁 —— 不报错、不报警，纯观感。
 *
 * 所以链路必须变成：**控制器在 refresh 之前关闸 → 页面只登记不播 → 成功弹窗关掉、
 * 本页 onReveal 回来时放行**。下面这四条钉的就是这条链的每一环，缺一环就静默退回旧行为。
 */
const CONTROLLER_SRC = readFileSync('assets/script/app/card/CardUpgradeController.ts', 'utf8');
const SESSION_SRC = readFileSync('assets/script/app/bootstrap/card/CardPopupComposition.ts', 'utf8');

test('C1 关闸必须早于刷新：hold 排在 refresh 之前，且只在真有成功弹窗时关', () => {
    const success = CONTROLLER_SRC.slice(
        CONTROLLER_SRC.indexOf('if (result.kind === UpgradeHeroResult.Success)'),
        CONTROLLER_SRC.indexOf('model.setPhase(result.kind === UpgradeHeroResult.Offline'),
    );
    const hold = success.indexOf('this.emitOutput({ kind: CardUpgradeOutput.HoldSkillUnlock })');
    assert.ok(hold >= 0, '成功分支里必须发 holdSkillUnlock');
    assert.ok(hold < success.indexOf('model.confirm(result.level);'),
        '闸门要关在「确认新等级」之前 —— 那之后的 publish 就会重画技能链');
    assert.ok(hold < success.indexOf('this.refresh()'),
        '闸门要关在 refresh 之前：刷新那一拍就会判出「刚解锁」并认领');
    // 没有成功弹窗（美术未就绪）时不押后，否则演出要多等一个兜底超时。
    assert.match(success, /if \(upgradedArt\) this\.emitOutput\(\{ kind: CardUpgradeOutput\.HoldSkillUnlock \}\);/,
        '只在确实要弹成功窗时关闸');
});

test('C2 会话层原样转发给详情页（不吞、不延迟）', () => {
    const handle = SESSION_SRC.slice(
        SESSION_SRC.indexOf('protected handleOutput(output: CardUpgradeOutputEvent)'),
        SESSION_SRC.indexOf('private hideUpgradeLoading'),
    );
    assert.match(handle, /case CardUpgradeOutput\.HoldSkillUnlock:[\s\S]{0,200}?this\.view\.holdSkillUnlock\(\);/,
        'output 只在该类的 handleOutput 里消费，漏一个 case 就是静默丢事件');
});

test('C3 页面：关闸期间只登记，闸门开着才起演出', () => {
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private renderHexSlot'), PAGE_SRC.indexOf('private queueSkillUnlockTip'));
    const gate = body.indexOf('if (this.unlockHeld) {');
    assert.ok(gate > 0, '认领时先看闸门');
    const heldBranch = body.slice(gate, body.indexOf('} else {', gate));
    assert.match(heldBranch, /this\.heldSkillUnlock\.add\(nextSkillId\);/);
    assert.ok(heldBranch.indexOf('playUnlock') < 0, '关闸期间绝不能起演出');
    const playBranch = body.slice(body.indexOf('} else {', gate));
    assert.match(playBranch, /slot\.playUnlock\(nextSkillId\);/, '闸门开了才播');

    // 关闸本体：把已经判定出来的那批一起搬进去，别让它们留在 pending 里被下一次刷新播掉。
    const hold = PAGE_SRC.slice(PAGE_SRC.indexOf('holdSkillUnlock(): void {'), PAGE_SRC.indexOf('protected onReveal'));
    assert.match(hold, /for \(const skillId of this\.pendingSkillUnlock\) this\.heldSkillUnlock\.add\(skillId\);/);
    assert.match(hold, /this\.pendingSkillUnlock\.clear\(\);/);
    assert.match(hold, /this\.unlockHeld = true;/);
});

test('C4 放行靠 onReveal + 兜底：重刷技能链认领，不能永久压住', () => {
    const reveal = PAGE_SRC.slice(PAGE_SRC.indexOf('protected onReveal'), PAGE_SRC.indexOf('private readonly releaseSkillUnlocks'));
    assert.match(reveal, /if \(!this\.unlockHeld\) return;/, '没关闸就别白排一次定时');
    assert.match(reveal, /this\.scheduleOnce\(this\.releaseSkillUnlocks, SKILL_UNLOCK_REVEAL_DELAY\);/,
        '成功弹窗还在淡出，演出要错开这一拍才起');
    const revealDelay = Number(/const SKILL_UNLOCK_REVEAL_DELAY = ([\d.]+);/.exec(PAGE_SRC)?.[1]);
    assert.ok(revealDelay > 0.1 && revealDelay < 0.4,
        `错开一拍的时长要盖住 0.16s 离场淡出、又不至于让人觉得没反应（${revealDelay}s）`);

    const release = PAGE_SRC.slice(PAGE_SRC.indexOf('private readonly releaseSkillUnlocks'), PAGE_SRC.indexOf('protected onClose'));
    assert.match(release, /this\.unlockHeld = false;/, '先开闸，重刷时才会真播');
    assert.match(release, /this\.chainScroll\.refreshList\(this\.chain\.length\);/,
        '靠重刷技能链让 renderHexSlot 认领，不要直接拿格子引用（节点会被复用）');
    assert.match(release, /if \(this\.heldSkillUnlock\.size === 0\) return;/, '没有待播的就别白刷一遍');

    // 成功弹窗因美术缺失没弹出来时等不到 onReveal ⇒ 必须有一条兜底。
    const hold = PAGE_SRC.slice(PAGE_SRC.indexOf('holdSkillUnlock(): void {'), PAGE_SRC.indexOf('protected onReveal'));
    assert.match(hold, /this\.scheduleOnce\(this\.releaseSkillUnlocks, SKILL_UNLOCK_HOLD_FALLBACK\);/,
        'hold 必须自带兜底放行，否则演出永久不播');
    const fallback = Number(/const SKILL_UNLOCK_HOLD_FALLBACK = ([\d.]+);/.exec(PAGE_SRC)?.[1]);
    assert.ok(fallback > slot.SKILL_UNLOCK_SECONDS && fallback <= 5,
        `兜底要比一场演出长（${fallback}s），又不能长到玩家以为没反应`);
});
