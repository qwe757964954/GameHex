import { createControllerResources } from './helpers/controller-context';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import * as HeadArtModel from '../assets/script/app/HeadArtModel';

test('敌军头像按 icon 表解析资源名与分包路径，加载后刷新已打开的提示', async () => {
    const exports: Record<string, any> = {};
    const opened = { applied: null as any, applyContent(value: unknown) { this.applied = value; } };
    const cc = { Component: class {}, SpriteFrame: class {}, _decorator: { ccclass: () => (x: unknown) => x, property: () => () => {} } };
    const imports: Record<string, unknown> = {
        cc, '../../core/asset/ResourceScope': { ResourceScope }, '../ArtPaths': ArtPaths,
        '../HeadArtModel': HeadArtModel,
        '../../framework/ui/PopupManager': { PopupManager: { inst: { get: () => opened } } },
    };
    const source = ts.transpileModule(readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(source, { exports, console, require: (name: string) => imports[name] ?? {} });
    const page = new exports.MainTerritoryMap();
    const paths: string[] = [];
    const frame = { isValid: true };
    page.isValid = true;
    page.controllerResources = { ...createControllerResources(), assets: { load: async (path: string) => { paths.push(path); return frame; } } };
    page.refRows = async () => [{ key: '兵种_头像_豌豆游侠', path: 'ui://图标_兵种_头像/wandouyouxia' }];
    const content = { title: '关卡', description: '', enemies: [{ headIcon: '兵种_头像_豌豆游侠', name: '豌豆', description: '' }] };
    await page.prefillLevelTipIcons(content);
    assert.deepEqual(paths, ['icons/cardHead/wandouyouxia/spriteFrame']);
    assert.equal(opened.applied.enemies[0].icon, frame);
    page.levelTipIcons.clear();
    opened.applied = null;
    page.levelTipRevision++;
    let finish!: (frame: unknown) => void;
    page.assets.load = () => new Promise((resolve) => { finish = resolve; });
    const pending = page.prefillLevelTipIcons(content);
    await new Promise<void>((resolve) => setImmediate(resolve));
    page.levelTipRevision++;
    finish(frame);
    await pending;
    assert.equal(opened.applied, null, '关闭或切换关卡后，迟到的头像不能覆盖新内容');
});

test('弹窗预加载尚未结束就关闭时，迟到的弹窗不会重新留在屏幕上', async () => {
    const exports: Record<string, any> = {};
    let finish!: (panel: unknown) => void;
    const Tip = { open: () => new Promise((resolve) => { finish = resolve; }) };
    const imports: Record<string, unknown> = {
        cc: { Component: class {}, _decorator: { ccclass: () => (x: unknown) => x, property: () => () => {} } },
        '../../core/asset/ResourceScope': { ResourceScope }, '../ArtPaths': ArtPaths,
        '../HeadArtModel': HeadArtModel, './LevelTipPanel': { LevelTipPanel: Tip },
        '../../framework/ui/PopupManager': { PopupManager: { inst: { get: () => null } } },
    };
    const source = ts.transpileModule(readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(source, { exports, console, require: (name: string) => imports[name] ?? {} });
    const page = new exports.MainTerritoryMap();
    page.isValid = true;
    page.renderLevelTip({ title: '关卡', description: '', enemies: [] });
    page.renderLevelTip(null);
    let closed = 0;
    finish({ close: () => { closed++; } });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(closed, 1);
});

test('巡逻宝箱预制体尚未加载时收到等级，打开后显示最新升级入口', async () => {
    const exports: Record<string, any> = {};
    let finish: (panel: unknown) => void = () => {};
    const opening = new Promise(resolve => { finish = resolve; });
    const imports: Record<string, unknown> = {
        cc: { Component: class {}, _decorator: { ccclass: () => (x: unknown) => x, property: () => () => {} } },
        '../../framework/ui/PopupManager': { PopupManager: { inst: { get: () => null } } },
        '../territory/view/TerritoryMonsterBoxPanel': { TerritoryMonsterBoxPanel: { open: () => opening } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require: (id: string) => imports[id] ?? {} });
    const page = new exports.MainTerritoryMap();
    page.isValid = true;
    const pending = { lv: 0, rewards: [], guards: [], upgradeCost: 0 };
    const ready = { ...pending, lv: 2, upgradeCost: 20 };
    page.state = { detail: { monsterBox: pending } };
    page.renderMonsterBox(pending);
    page.state = { detail: { monsterBox: ready } };
    page.renderMonsterBox(ready);
    const renders: number[] = [];
    finish({ isPopupOpen: true, applyContent: (content: typeof ready) => renders.push(content.upgradeCost) });
    await opening;
    assert.ok(renders.length > 0);
    assert.ok(renders.every(cost => cost === 20));
});


test('关闭详情时取消尚未加载完成的巡逻宝箱弹窗', async () => {
    const exports: Record<string, any> = {};
    let finishLoading!: () => void;
    const loading = new Promise<void>(resolve => { finishLoading = resolve; });
    let cancelled = false;
    let opened = false;
    const MonsterBoxPanel = {
        async open() {
            await loading;
            if (cancelled) return null;
            opened = true;
            return { isPopupOpen: true };
        },
    };
    const imports: Record<string, unknown> = {
        '../../../framework/ui/PopupManager': {
            PopupManager: {
                inst: {
                    get: () => null,
                    closeByClass(cls: unknown) {
                        if (cls === MonsterBoxPanel) cancelled = true;
                    },
                },
            },
        },
        '../view/TerritoryMonsterBoxPanel': { TerritoryMonsterBoxPanel: MonsterBoxPanel },
        '../model/TerritoryMonsterBoxDetail': {
            monsterBoxRewardText: () => '',
            monsterBoxRewardAmounts: () => ({ base: '', add: '' }),
            monsterBoxHeroRewardIndexOf: () => -1,
            TERRITORY_MONSTER_BOX_DIAMOND_RES_ID: 10,
        },
        '../model/TerritoryConditionBubble': {
            territoryBubbleAlternationOf: () => ({ rescueSeconds: 3, conditionSeconds: 12 }),
        },
        '../view/BigMapPlayerLevelPanel': { BigMapPlayerLevelPanel: class {} },
        '../../main/LevelInfoPanel': { LevelInfoPanel: class {} },
    };
    const source = ts.transpileModule(readFileSync(
        'assets/script/app/territory/presentation/TerritoryDetailCoordinator.ts', 'utf8',
    ), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(source, { exports, require: (id: string) => imports[id] ?? {} });

    const detail = { guards: [], rewards: [] };
    const host = { isValid: true, state: { detail: { monsterBox: detail } } };
    const coordinator = new exports.TerritoryDetailCoordinator(host);
    coordinator.renderMonsterBox(detail, new Map(), null, null);
    coordinator.closeDetailPopups();
    finishLoading();
    await loading;
    assert.equal(opened, false, '关闭详情后，未完成的预制体加载不能再打开弹窗');
});

test('destroyed chapter page ignores late resource icons', async () => {
    const exports: Record<string, any> = {};
    let updates = 0;
    const imports: Record<string, unknown> = {
        cc: { Component: class {}, _decorator: { ccclass: () => (x: unknown) => x, property: () => () => {} } },
        '../../core/asset/ResourceScope': { ResourceScope },
        '../../framework/ui/PopupManager': { PopupManager: { inst: { get: () => ({ applyContent() { updates++; } }) } } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require: (id: string) => imports[id] ?? {} });
    const page = new exports.MainTerritoryMap();
    page.isValid = false;
    page.mapView = { setGainIcons() { updates++; } };
    page.controllerResources = createControllerResources();
    await page.loadResourceGainIcons();
    assert.equal(updates, 0);
});
