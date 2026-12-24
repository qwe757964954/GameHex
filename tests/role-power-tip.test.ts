/**
 * 角色界面蓝湖改版（720×1610 效果稿）新增交互的口径守卫：
 *
 * 1. 战力条右侧 `PowerTip`（common_tishi 黄色菱形 !）：RolePage 点击发 `powerTip` 意图，
 *    RoleController 回一条 Tip 文案说明战力构成（上阵英雄攻击力 + 角色装备攻击力）；
 * 2. 背包头部按页签切换：宝石页「一键合成 + 全部」（隐藏装备分解），装备页只留「装备分解」，
 *    道具页全部隐藏且列表不再上移（保持统一列表起点，避免压住“我的背包”标题）；
 * 3. 页签选中态：选中/未选同为白字 + 黑描边 3px，选中仅靠 hl 底板区分（蓝湖效果稿）。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { RoleController } from '../assets/script/app/role/RoleController';
import { RoleEvent, RoleOutput } from '../assets/script/app/role/RoleEvents';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { createControllerContext } from './helpers/controller-context';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test('RoleController 收到 powerTip 意图 → 输出 Tip 文案说明战力构成', async () => {
    const owner = {};
    const outputs: Array<{ kind: string; text?: string }> = [];
    const controller = new RoleController(createControllerContext(), {
        repository: { load: async () => ({}) },
    });
    EventMgr.instance.on(RoleEvent.Output, (output: { kind: string; text?: string }) => outputs.push(output), owner);
    try {
        controller.start();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: 'powerTip' });
        await tick();
        assert.deepEqual(outputs, [{ kind: RoleOutput.Tip, text: ROLE_TEXTS.powerTip }]);
        assert.match(ROLE_TEXTS.powerTip, /上阵英雄攻击力/, '战力说明需要写清英雄攻击力部分');
        assert.match(ROLE_TEXTS.powerTip, /装备攻击力/, '战力说明需要写清装备攻击力部分');
    } finally {
        EventMgr.instance.offTarget(owner);
        controller.dispose();
    }
});

test('RolePage：PowerTip 点击发 powerTip 意图；背包头部按页签切换可见性与文案', () => {
    const events: Array<{ name: string; payload: unknown }> = [];
    const { exports, unresolved } = loadTsModule<{ RolePage: new () => any }>('assets/script/app/role/RolePage.ts', {
        modules: {
            cc: ccStub({ sp: { Skeleton: class {} } }),
            '/RoleEvents': { RoleEvent, RoleIntent: { PowerTip: 'powerTip', Bag: 'bag', Compose: 'compose', GemFilter: 'gemFilter', Forge: 'forge', EquipPart: 'equipPart' } },
            '/RoleTypes': RoleTypes,
            '/EventMgr': { EventMgr: { instance: {
                emit: (name: string, payload: unknown) => events.push({ name, payload }),
                off: () => undefined,
            } } },
            '/RedDot': { RedDot: class {} },
            '/CmdInterface': { CmdRedDotType: { GEM_COMPOSE: 1 } },
            '/RdServerVar': { readServerRedDot: () => 0 },
            '/RoleBagPanel': { RoleBagPanel: class {} },
            '/RoleBagTabGroup': { RoleBagTabGroup: class {} },
            '/RoleNavItem': { RoleNavItem: class {} },
            '/EquipDecomposePopup': { EquipDecomposePopup: { open: async () => null } },
            '/RoleEquipSlot': { RoleEquipSlot: class {} },
            '/RoleTexts': { ROLE_TEXTS },
            '/RoleArtLoader': { loadRoleBagIcon: async () => null, loadRoleQualityFrame: async () => null },
            '/CardLineupPower': { formatPowerText: (value: number) => String(value) },
        },
        globals: { console },
    });
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RolePage 的全部依赖');

    const makeBtn = () => {
        const handlers: Record<string, () => void> = {};
        return {
            active: true,
            handlers,
            on(type: string, cb: () => void) { handlers[type] = cb; },
            getComponent() { return { height: 68 }; },
        };
    };
    const page = new exports.RolePage();
    page.heroSkeleton = { skeletonData: null };
    page.powerTipBtn = makeBtn();
    page.gemEntry = makeBtn();
    page.composeBtn = makeBtn();
    page.filterBtn = makeBtn();
    page.forgeBtn = makeBtn();
    page.gemEntryTitle = { string: '' };
    page.composeTitle = { string: '' };
    page.filterTitle = { string: '' };
    page.bagPanelComp = { show: async () => undefined, hide: () => undefined };
    page.composeBtnRedDot = { setRedDot: () => undefined };
    page.tabGroup = { select: () => undefined, item: () => ({ setRedDot: () => undefined }), clearRedDots: () => undefined };

    page.onLoad();
    page.powerTipBtn.handlers.click();
    assert.equal(events.length, 1, '点击 PowerTip 应发一条意图');
    assert.equal(events[0].name, RoleEvent.Intent);
    assert.equal((events[0].payload as { kind: string }).kind, 'powerTip');

    page.selectBag(1);
    assert.equal(page.gemEntry.active, false, '宝石页隐藏装备分解入口');
    assert.equal(page.composeBtn.active, true, '宝石页显示一键合成');
    assert.equal(page.filterBtn.active, true, '宝石页显示全部筛选');
    assert.equal(page.composeTitle.string, ROLE_TEXTS.gemCompose);
    assert.equal(page.filterTitle.string, ROLE_TEXTS.gemFilterAll);

    page.selectBag(2);
    assert.equal(page.gemEntry.active, true, '装备页显示装备分解入口');
    assert.equal(page.gemEntryTitle.string, ROLE_TEXTS.decomposeEntry);
    assert.equal(page.composeBtn.active, false, '装备页隐藏一键合成');
    assert.equal(page.filterBtn.active, false, '装备页隐藏全部筛选');

    page.selectBag(3);
    assert.equal(page.gemEntry.active, false, '道具页隐藏装备分解');
    assert.equal(page.composeBtn.active, false);
    assert.equal(page.filterBtn.active, false);
});

test('页签选中态：选中/未选同为白字 + 黑描边 3，选中仅靠 hl 底板区分', () => {
    const { exports: theme, unresolved: themeUnresolved } = loadTsModule<{ ROLE_THEME_COLORS: any }>(
        'assets/script/app/role/RoleTheme.ts',
        { modules: { cc: ccStub() } },
    );
    assert.deepEqual(themeUnresolved, [], 'RoleTheme 只依赖 cc');
    const c = theme.ROLE_THEME_COLORS;
    assert.deepEqual([c.bagTabIdle.r, c.bagTabIdle.g, c.bagTabIdle.b], [255, 255, 255], '未选页签文字应为白色');
    assert.deepEqual([c.bagTabSelected.r, c.bagTabSelected.g, c.bagTabSelected.b], [255, 255, 255], '选中页签文字应为白色');
    assert.deepEqual([c.bagTabOutline.r, c.bagTabOutline.g, c.bagTabOutline.b], [0, 0, 0], '页签描边应为黑色');

    const { exports, unresolved } = loadTsModule<{ RoleBagTabItem: new () => any }>(
        'assets/script/app/role/RoleBagTabItem.ts',
        {
            modules: {
                cc: ccStub({ CCInteger: class {} }),
                '/EventMgr': { EventMgr: { instance: { emit() {} } } },
                '/RedDot': { RedDot: class {} },
                '/RoleEvents': { RoleEvent: { Intent: 'intent' }, RoleIntent: { Bag: 'bag' } },
                '/RoleTheme': { ROLE_THEME_COLORS: c },
                '/RoleTypes': {},
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleBagTabItem 的全部依赖');

    const tab = new exports.RoleBagTabItem();
    tab.hl = { active: false };
    tab.title = { color: null, enableOutline: false, outlineColor: null, outlineWidth: 0 };
    tab.setSelected(false);
    assert.equal(tab.hl.active, false);
    assert.equal(tab.title.color, c.bagTabIdle);
    assert.equal(tab.title.enableOutline, true, '未选页签也要保留黑描边');
    assert.equal(tab.title.outlineColor, c.bagTabOutline);
    assert.equal(tab.title.outlineWidth, 3);

    tab.setSelected(true);
    assert.equal(tab.hl.active, true, '选中态由 hl 底板区分');
    assert.equal(tab.title.color, c.bagTabSelected);
    assert.equal(tab.title.enableOutline, true);
    assert.equal(tab.title.outlineColor, c.bagTabOutline);
    assert.equal(tab.title.outlineWidth, 3);
});