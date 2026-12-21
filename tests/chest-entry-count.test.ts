import { componentControllerModule, createControllerContext } from './helpers/controller-context';
import { loadTsModule } from './helpers/cc-sandbox';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { CHEST_EVENTS } from '../assets/script/app/main/ChestEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { MainPage } from '../assets/script/app/main/MainPage';
import * as chestTypes from '../assets/script/app/main/ChestTypes';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { assetPath } from './helpers/asset-paths';

function createHarness() {
    const releasedOwners: object[] = [];
    let slots: readonly chestTypes.IChestSlotData[] = [];
    let loads = 0;
    const listeners = new Set<(value: readonly chestTypes.IChestSlotData[]) => void>();
    class RepositoryStub {
        private listener: ((value: readonly chestTypes.IChestSlotData[]) => void) | null = null;
        get slots() { return slots; }
        async loadCached(_caller: object, listener: (value: readonly chestTypes.IChestSlotData[]) => void) {
            loads++;
            this.listener = listener;
            listeners.add(listener);
            listener(slots);
            return 'ok';
        }
        detach() {
            if (this.listener) listeners.delete(this.listener);
        }
    }
    const { MainChestController } = loadTsModule<{
        MainChestController: new (context: object, view: MainPage, repository: RepositoryStub) => {
            start(): void; dispose(): void;
        };
    }>('assets/script/app/main/NewTreasureSession.ts', { modules: {
        '/ControllerBase': { ControllerBase }, '/GuideEvents': { reportGuideComplete() {} },
        '/ChestTypes': chestTypes, '/ChestEvents': { CHEST_EVENTS }, '/EventMgr': { EventMgr },
        '/NewTreasureRepository': { NewTreasureRepository: RepositoryStub },
    } }).exports;
    const exports: { MainPage?: new () => MainPage } = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/main/MainPage.ts', 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(code, { exports, require: (name: string) => {
        if (name.endsWith('/ComponentController')) return componentControllerModule();
        if (name === '../net/GameNet') return { GameNet: { instance: { removeCaller: (owner: object) => releasedOwners.push(owner) } } };
        // `onDestroy` 会退订关卡缓存（战斗宝箱入口的开启动条件看 `CmdBattleLevel`）
        if (name === '../cache/CacheMgr') return { CacheMgr: { instance: { setEventUpdate: () => undefined, removeEventUpdate: () => undefined } } };
        if (name === '../../core/asset/ResourceScope') return { ResourceScope };
        if (name === 'cc') return {
            game: { totalTime: 0 },
            _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} },
            Component: class {},
            // `MainPage` 把「点空白收起宝箱栏」的起点当字段初始化（`new Vec2()`）⇒ 桩里缺它连页面都建不出来
            // （2026-11-09 补；`distance` 恒 0 = 不算空白点击，用例不碰这条分支）。
            Vec2: class { constructor(public x = 0, public y = 0) {} static distance(): number { return 0; } },
        };
        if (name === '../../framework/event/EventMgr') return { EventMgr: { instance: { on: () => undefined, offTarget: () => undefined } } };
        if (name === './ChestEvents') return { CHEST_EVENTS: { SLOT_ACTION: 'slot', COLLAPSE: 'collapse', PAGE: 'page' } };
        if (name === './ChestTypes') return chestTypes;
        // 2026-11-11：队列变化回调现在还会顺手刷详情弹窗（本夹具没开窗 ⇒ get 恒 null）。
        if (name === '../../framework/ui/PopupManager') return { PopupManager: { inst: { get: () => null } } };
        // 2026-11-18：`start()` 会给「没有地图宿主」的页面补一次模块入场；
        // 2026-12-11 起播放器是 prefab 上的组件（`MainPage.hudIntro`），本夹具只验数量格。
        if (name === './MainHudIntro') return { MainHudIntroPlayer: class {} };
        return {};
    } });
    assert.ok(exports.MainPage);
    const Page = exports.MainPage;
    const createPage = (startController = true) => {
        const page = new Page();
        // 数量格除了填色还会被整格显隐（`setChestCellsVisible`），桩要带上 node
        const cells = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, () => ({
            spriteFrame: null as unknown,
            node: { active: true },
        }));
        Object.assign(page, {
            isValid: true,
            chestCell0: cells[0], chestCell1: cells[1], chestCell2: cells[2], chestCell3: cells[3],
            chestCellFilled: 'green', chestCellEmpty: 'gray',
            startButton: { active: false },
            chestBar: { render() {}, setOpen() {} },
            hudIntro: { prepare() {}, play() {} },
        });
        const controller = new MainChestController(createControllerContext(), page, new RepositoryStub());
        if (startController) controller.start();
        return { page, controller, colors: () => cells.map((cell) => cell.spriteFrame) };
    };
    const setCount = (occupiedIndices: number[], notify = true) => {
        slots = Array.from({ length: chestTypes.CHEST_SLOT_COUNT }, (_, index) => ({
            index: index + 1,
            state: occupiedIndices.includes(index + 1) ? chestTypes.ChestSlotState.Ready : chestTypes.ChestSlotState.Empty,
            action: occupiedIndices.includes(index + 1) ? chestTypes.ChestSlotAction.Activate : chestTypes.ChestSlotAction.Battle,
            canActivate: occupiedIndices.includes(index + 1),
            name: '', remainSeconds: 10, totalSeconds: 10, cost: 0,
        }));
        if (notify) for (const listener of listeners) listener(slots);
    };
    return { createPage, setCount, get loads() { return loads; } };
}

test('数据晚于页面到达时先铺四格空槽，收到快照后立即显示实际数量', () => {
    const h = createHarness();
    h.setCount([2]);
    const { page, controller, colors } = h.createPage(false);
    page.start();
    assert.deepEqual(colors(), ['gray', 'gray', 'gray', 'gray']);
    controller.start();
    assert.deepEqual(colors(), ['green', 'gray', 'gray', 'gray']);
    controller.dispose();
});

test('宝箱数量格按实际数量连续点亮，开箱和推送后全量更新', () => {
    const h = createHarness();
    h.setCount([2, 4]);
    const { page, controller, colors } = h.createPage();
    page.start();
    assert.deepEqual(colors(), ['green', 'green', 'gray', 'gray'], '槽位不连续时仍显示总数量');
    h.setCount([4]);
    assert.deepEqual(colors(), ['green', 'gray', 'gray', 'gray']);
    h.setCount([]);
    assert.deepEqual(colors(), ['gray', 'gray', 'gray', 'gray']);
    h.setCount([1, 2, 3, 4]);
    assert.deepEqual(colors(), ['green', 'green', 'green', 'green']);
    controller.dispose();
});

test('每局返回主城重新加载宝箱列表，数量格不沿用上一局', () => {
    const h = createHarness();
    h.setCount([1]);
    const first = h.createPage();
    first.page.start();
    assert.deepEqual(first.colors(), ['green', 'gray', 'gray', 'gray']);
    first.controller.dispose();
    first.page.onDestroy();
    h.setCount([1, 2, 3], false);
    const next = h.createPage();
    next.page.start();
    assert.equal(h.loads, 2, '每次创建控制器都要读取会话仓库');
    h.setCount([1, 2, 3]);
    next.controller.dispose();
    assert.deepEqual(next.colors(), ['green', 'green', 'green', 'gray']);
    assert.deepEqual(first.colors(), ['green', 'gray', 'gray', 'gray'], '旧页面销毁后不再接收更新');
});

test('主城 prefab 的四个数量格和亮灭图片都绑定到 MainPage', () => {
    const objects = JSON.parse(readFileSync(assetPath('ui/main/ArenaRoot.prefab'), 'utf8')) as Array<Record<string, unknown>>;
    const page = objects.find((entry) => 'chestToggle' in entry && 'chestCell0' in entry);
    assert.ok(page);
    for (let index = 0; index < chestTypes.CHEST_SLOT_COUNT; index++) {
        const reference = page[`chestCell${index}`] as { __id__: number };
        assert.ok(reference);
        const sprite = objects[reference.__id__];
        assert.equal(sprite.__type__, 'cc.Sprite');
        const node = objects[(sprite.node as { __id__: number }).__id__];
        assert.equal(node._name, `Cell${index}`);
    }
    for (const [property, image] of [
        ['chestCellFilled', 'hud_chest_cell'], ['chestCellEmpty', 'hud_chest_cell_off'],
    ]) {
        const metadata = JSON.parse(readFileSync(assetPath(`image/main/hud/${image}.png.meta`), 'utf8'));
        assert.equal((page[property] as { __uuid__: string }).__uuid__, `${metadata.uuid}@f9941`);
    }
});
