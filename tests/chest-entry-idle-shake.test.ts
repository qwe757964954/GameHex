/**
 * 战斗掉落宝箱入口的**常驻摇晃**（需求 2026-12-03）：
 *
 * > 当战斗掉落宝箱有可打开（**不是可解锁**）的宝箱时，宝箱播放抖动动画，间歇停止 3s。
 *
 * 这条链和领地体力气泡共用同一份时间轴（`framework/ui/IdleShake`：晃 0.3s + 停 3s），
 * 但通道不同 —— 这里写 **`angle`**：
 * · `position` 被 HUD 入场（`MainHudIntroPlayer`）逐帧占用；
 * · `scale` 被「生成」（`chestEntryPopScale`）与「落地受击」（`chestDropHitScale`）占用；
 * · `angle` 三条都不碰 ⇒ 三者可以同时跑而不互相覆盖。
 *
 * 判据（`ChestTypes.chestEntryIdleShakeHinted`）只认 `Ready`：
 * `Locked`（可解锁 / 还没解锁）与 `Counting`（解锁倒计时中）都**不该晃** —— 那是「可以花资源」，
 * 不是「有东西可拿」。需求原话特意括注了「不是可解锁」。
 *
 * 2026-12-09 加第二条触发（`ChestTypes.chestEntryEmptySlotsHinted`）：
 * > 「战斗宝箱的空槽位大于等于 2 时，播放抖动动画」
 *
 * 它**只加在摇晃上**，金光特效（`applyChestEntryFx`）仍只认 `Ready` —— 箱子全空时没有可拿的东西，
 * 一起亮金光等于一直在闪。两条判据分开，`renderChests` 合成一个 `shakeHinted` 再分发。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import type { MainPage } from '../assets/script/app/main/MainPage';
import * as chestTypes from '../assets/script/app/main/ChestTypes';
import { CHEST_ENTRY_IDLE_SHAKE_DEG } from '../assets/script/app/main/ChestEntryGate';
import * as uiIdleShake from '../assets/script/framework/ui/IdleShake';
import {
    UI_IDLE_SHAKE_CYCLE_SECONDS,
    UI_IDLE_SHAKE_SECONDS,
} from '../assets/script/framework/ui/IdleShake';

const PAGE_SRC = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');

const { ChestSlotState, ChestSlotAction } = chestTypes;

// ============================================================
// 一、判据（纯函数）：只有「可开启」才催，可解锁 / 倒计时中都不催
// ============================================================

function slot(state: chestTypes.ChestSlotState): chestTypes.IChestSlotData {
    return {
        index: 1, state, name: '', remainSeconds: 0, totalSeconds: 0,
        action: ChestSlotAction.Detail, canActivate: false, cost: 0,
    };
}

test('★★判据：只有 `Ready`（可开启）才晃；`Locked`（可解锁）/ `Counting` 都不晃', () => {
    assert.equal(chestTypes.chestEntryIdleShakeHinted([slot(ChestSlotState.Ready)]), true);
    assert.equal(chestTypes.chestEntryIdleShakeHinted([slot(ChestSlotState.Locked)]), false,
        '可解锁 ≠ 可打开：那是「可以花资源解锁」，催它等于骗玩家点');
    assert.equal(chestTypes.chestEntryIdleShakeHinted([slot(ChestSlotState.Counting)]), false,
        '倒计时中还没到手，晃了也没东西拿');
    assert.equal(chestTypes.chestEntryIdleShakeHinted([slot(ChestSlotState.Empty)]), false);
    assert.equal(chestTypes.chestEntryIdleShakeHinted([]), false, '空队列不晃');
});

test('★★判据：四格里任意一格可开启就晃（不看是不是第一格）', () => {
    const slots = [ChestSlotState.Locked, ChestSlotState.Counting, ChestSlotState.Empty, ChestSlotState.Ready]
        .map((state) => slot(state));
    assert.equal(chestTypes.chestEntryIdleShakeHinted(slots), true);
});

// ============================================================
// 一·二、判据（第 169 批）：空槽位 ≥ 2 也催，且**只催摇晃、不亮金光**
// ============================================================

test('★★判据：空槽位 ≥ 2 才晃；0 / 1 个空槽不晃（阈值就是 2）', () => {
    const make = (empties: number): readonly chestTypes.IChestSlotData[] =>
        Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => slot(
            index < empties ? ChestSlotState.Empty : ChestSlotState.Counting,
        ));
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(0)), false, '四个都在计时，没位置也没可拿的');
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(1)), false, '只剩 1 个空位不催（需求是「大于等于 2」）');
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(2)), true, '2 个空位起晃');
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(3)), true);
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(4)), true, '全空更要催：一局都没在打');
    assert.equal(chestTypes.chestEntryEmptySlotsHinted([]), false, '没有槽位数据不催');
    // 阈值可传：别把 2 写死在页面里，单测也用它验边界
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(make(1), 1), true);
    assert.equal(chestTypes.CHEST_ENTRY_EMPTY_SHAKE_COUNT, 2);
});

test('★★判据：空槽位与「可开启」是两条独立判据（全空 ⇒ 该晃但没有可拿的东西）', () => {
    const allEmpty = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, () => slot(ChestSlotState.Empty));
    assert.equal(chestTypes.chestEntryEmptySlotsHinted(allEmpty), true);
    assert.equal(chestTypes.chestEntryIdleShakeHinted(allEmpty), false,
        '全空没有 `Ready` ⇒ 金光不许亮（合成一个布尔就会一直闪）');
});

// ============================================================
// 二、行为：MainPage 按队列起 / 停，逐帧写角度，静止 3s
// ============================================================

function createHarness() {
    const exports: { MainPage?: new () => MainPage } = {};
    const code = ts.transpileModule(PAGE_SRC, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(code, { exports, require: (name: string) => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} },
            // `onDisable` 会 `unschedule` 生成动画 / 队列刷新 ⇒ 调度能力给空实现（本用例不靠它计时）。
            Component: class { schedule(): void {} unschedule(): void {} },
            Vec2: class { constructor(public x = 0, public y = 0) {} static distance(): number { return 0; } },
            Vec3: class { constructor(public x = 0, public y = 0, public z = 0) {} },
        };
        if (name === '../../framework/event/EventMgr') return { EventMgr: { instance: {
            on: () => undefined, offTarget: () => undefined, emit: () => undefined,
        } } };
        if (name === './ChestTypes') return chestTypes;
        // 时间轴与幅度都给**真模块 / 真常量**：抄一份数会让「视图怎么写」与「用例钉什么」各自漂。
        if (name === '../../framework/ui/IdleShake') return uiIdleShake;
        if (name === './ChestEntryGate') return { CHEST_ENTRY_IDLE_SHAKE_DEG };
        // 队列仓库在字段初始化里就 `new`（本用例自己喂 slots，仓库只要不炸）。
        if (name === './NewTreasureRepository') return { NewTreasureRepository: class {
            get slots() { return []; }
            async load(): Promise<string> { return 'ok'; }
            dispose(): void {}
        } };
        if (name === './MainHudIntro') return { playMainHudIntro: () => false, prepareMainHudIntro: () => false };
        // 金光特效（第 147 批）在**同一个** `hinted` 上起停；本用例只关心摇晃，
        // 所以给一个只记开关的桩 —— 但必须存在，否则 `new ChestEntryFx` 会把整条渲染打断。
        if (name === './ChestEntryFx') return { ChestEntryFx: class {
            ready = false;
            constructor(readonly entry: unknown) {}
            get isPlaying(): boolean { return this.ready; }
            setReady(active: boolean): void { this.ready = active === true; }
            step(): void {}
            dispose(): void { this.ready = false; }
        } };
        if (name === '../../framework/ui/PopupManager') return { PopupManager: { inst: { get: () => null } } };
        if (name === '../net/CacheMgr') return { CacheMgr: { instance: {
            setEventUpdate: () => undefined, removeEventUpdate: () => undefined,
        } } };
        if (name === '../net/GameNet') return { GameNet: { instance: { removeCaller: () => undefined } } };
        return {};
    } });
    assert.ok(exports.MainPage);
    const Page = exports.MainPage!;

    /** 只搭「宝箱入口」这一条链要的字段：其余分支在本用例里不会走到。 */
    const createPage = () => {
        const page = new Page();
        const toggle = {
            active: true, isValid: true, angle: 0,
            // `onDisable` 会把生成 / 落地动画的缩放复位；本用例只关心角度。
            setScale(): void {},
        };
        const cells = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, () => ({
            spriteFrame: null as unknown, node: { active: true },
        }));
        Object.assign(page, {
            isValid: true,
            chestToggle: toggle,
            chestCell0: cells[0], chestCell1: cells[1], chestCell2: cells[2], chestCell3: cells[3],
            chestCellFilled: 'green', chestCellEmpty: 'gray',
            chestBar: { render() {}, setOpen() {}, opened: false },
            startButton: { active: false },
        });
        const render = (slots: readonly chestTypes.IChestSlotData[]): void => {
            (page as unknown as { renderChests(data: readonly chestTypes.IChestSlotData[]): void })
                .renderChests(slots);
        };
        return { page, toggle, render };
    };

    return { createPage };
}

const READY = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => ({
    ...slot(index === 0 ? ChestSlotState.Ready : ChestSlotState.Empty), index: index + 1,
}));
// 🔴 只留**1 个**空槽：第 169 批起「空槽 ≥ 2」本身就会催晃，夹具里塞满空槽会让
// 「可解锁不许催」这条用例变成在验另一条规则。
const LOCKED = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => ({
    ...slot(index < chestTypes.CHEST_SLOT_COUNT - 1 ? ChestSlotState.Locked : ChestSlotState.Empty),
    index: index + 1,
}));
// 四格全空：一局都没在打 ⇒ 该晃（催去打），但没有可拿的东西 ⇒ 不亮金光。
const ALL_EMPTY = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => ({
    ...slot(ChestSlotState.Empty), index: index + 1,
}));
// 只有 1 个空槽、其余都在计时（且没有 `Ready`）：两条判据都不满足 ⇒ 一点都不晃。
const COUNTING = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => ({
    ...slot(index < chestTypes.CHEST_SLOT_COUNT - 1 ? ChestSlotState.Counting : ChestSlotState.Empty),
    index: index + 1,
}));

test('★★行为：有可开启宝箱 ⇒ 逐帧晃（角度 ≠ 0、幅度 ≤ 5°），晃完归位再停 3 秒', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(READY);

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
        page.update(0.02);
        seen.push(toggle.angle);
    }
    assert.ok(seen.some((angle) => angle > 0.5), `要往一边晃（实测 ${seen.map((v) => v.toFixed(2)).join(',')}）`);
    assert.ok(seen.some((angle) => angle < -0.5), '要往另一边晃 —— 单向是「歪了」不是「抖」');
    for (const angle of seen) {
        assert.ok(Math.abs(angle) <= CHEST_ENTRY_IDLE_SHAKE_DEG + 1e-9, `角度不许超过 ${CHEST_ENTRY_IDLE_SHAKE_DEG}°`);
    }

    // 摇完（0.3s）这一帧回正，随后整段静止（0.3s → 3.0s 都在停表区间里）。
    page.update(UI_IDLE_SHAKE_SECONDS - 12 * 0.02);
    assert.equal(toggle.angle, 0, '到点要回正：曲线两端过零，不留半截姿态');
    for (let t = 0; t < 9; t += 1) {
        page.update(0.3);
        assert.equal(toggle.angle, 0, `静止段第 ${(0.3 + t * 0.3 + 0.3).toFixed(1)}s 还在晃 —— 需求是「间歇停止 3s」`);
    }

    // 3.3s 一个周期：下一个循环重新晃。
    page.update(0.4);
    assert.notEqual(toggle.angle, 0, '周期一到要接下一个循环');
});

test('★★行为：队列里只有「可解锁」的宝箱 ⇒ 一点都不晃', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(LOCKED);
    for (let i = 0; i < 10; i += 1) {
        page.update(0.02);
        assert.equal(toggle.angle, 0, '可解锁 ≠ 可打开，不许催');
    }
});

test('★★行为：空槽位 ≥ 2 ⇒ 逐帧晃（但没有可开启的宝箱 ⇒ 金光不亮）', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(ALL_EMPTY);

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
        page.update(0.02);
        seen.push(toggle.angle);
    }
    assert.ok(seen.some((angle) => angle > 0.5), `4 个空槽要往一边晃（实测 ${seen.map((v) => v.toFixed(2)).join(',')}）`);
    assert.ok(seen.some((angle) => angle < -0.5), '要往另一边晃');
    const fx = (page as unknown as { chestEntryFx: { isPlaying: boolean } | null }).chestEntryFx;
    assert.equal(fx?.isPlaying ?? false, false, '全空 = 没有可拿的东西，金光特效不许起播');
});

test('★★行为：只剩 1 个空槽且都在计时 ⇒ 不晃（阈值边界）', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(COUNTING);
    for (let i = 0; i < 10; i += 1) {
        page.update(0.02);
        assert.equal(toggle.angle, 0, `1 个空槽不该晃（需求是「大于等于 2」）`);
    }
});

test('★★行为：正在晃的时候宝箱被开掉（队列里没有可开启的了）⇒ 当场回正', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(READY);
    page.update(0.1);
    assert.ok(Math.abs(toggle.angle) > 0.5, '先晃起来');

    render(LOCKED);
    assert.equal(toggle.angle, 0, '队列一变就要复位：没有别的地方会把它改回来，歪着的宝箱比不晃更难看');
    page.update(0.1);
    assert.equal(toggle.angle, 0);
});

test('★行为：入口节点被藏起来（闸门未解锁）⇒ 停止推进并回正', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(READY);
    page.update(0.1);
    toggle.active = false;
    page.update(0.02);
    assert.equal(toggle.angle, 0, '藏起来的图标留着角度，池化复用时会歪一下');
    page.update(1);
    assert.equal(toggle.angle, 0);
});

test('★行为：切页 `onDisable` 把摇晃收干净', () => {
    const h = createHarness();
    const { page, toggle, render } = h.createPage();
    render(READY);
    page.update(0.1);
    page.onDisable();
    assert.equal(toggle.angle, 0);
});

// ============================================================
// 三、源码守卫：只走角度通道，判定只有一个分发点
// ============================================================

test('★★源码：摇晃只写 `angle`，不碰 position / scale（那两条各有主）', () => {
    const at = PAGE_SRC.indexOf('private stepChestIdleShake(dt: number): void {');
    assert.ok(at > 0, '`stepChestIdleShake` 要能定位');
    const body = PAGE_SRC.slice(at, PAGE_SRC.indexOf('\n    }', at));
    assert.match(body, /this\.chestToggle\.angle = angle;/, '唯一出口是写角度');
    assert.doesNotMatch(body, /setScale|setPosition/, '入场写位置、生成 / 落地写缩放 —— 再挤进去就是互相覆盖');
    assert.match(body, /uiIdleShakeFactor\(this\.chestIdleShakeClock\)/, '时间轴要用共用的那条曲线');
});

test('★★源码：`renderChests` 是唯一的分发点（队列每次刷新都能起 / 停）', () => {
    const at = PAGE_SRC.indexOf('private renderChests(data: readonly IChestSlotData[]): void {');
    assert.ok(at > 0);
    const body = PAGE_SRC.slice(at, PAGE_SRC.indexOf('\n    }', at));
    // 判定必须走领域层的纯函数，`renderChests` 只是分发点。第 169 批起摇晃有两条触发
    // （`Ready` / 空槽 ≥ 2），金光特效**只吃 `hinted`**：合成一个布尔会让全空队列一直闪金光。
    assert.match(body, /const hinted = chestEntryIdleShakeHinted\(data\);/,
        '判定必须走领域层的纯函数，`renderChests` 只是分发点');
    assert.match(body, /const shakeHinted = hinted \|\| chestEntryEmptySlotsHinted\(data\);/,
        '空槽 ≥ 2 只加在摇晃上，别写进 `hinted`');
    assert.match(body, /this\.applyChestIdleShake\(shakeHinted\);/);
    assert.match(body, /this\.applyChestEntryFx\(hinted\);/,
        '金光只认「有东西可拿」；跟着空槽一起亮就会一直在闪');
    assert.match(PAGE_SRC, /this\.stepChestIdleShake\(dt\);/, '`update` 里要推进摇晃');
    assert.match(PAGE_SRC, /this\.applyChestIdleShake\(false\);[\s\S]{0,240}onDestroy/,
        '`onDisable` 要收：切页回来还没收到队列时不该留一个歪着的 icon');
});
