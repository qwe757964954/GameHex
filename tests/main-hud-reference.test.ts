import { isMainTabLocked, mainTabTarget, MainTab } from '../assets/script/app/main/MainTabModel';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assetPath } from './helpers/asset-paths';
import { prefabUuidOf } from './helpers/prefab-expand';

const mainTabHost = readFileSync('assets/script/app/main/MainTabHost.ts', 'utf8');
const mainPage = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');
const chestBar = readFileSync('assets/script/app/main/ChestBar.ts', 'utf8');
const arenaPrefab = JSON.parse(readFileSync(assetPath('ui/main/ArenaRoot.prefab'), 'utf8')) as unknown;

function findNodes(value: unknown, name: string): Record<string, unknown>[] {
    if (Array.isArray(value)) return value.flatMap((item) => findNodes(item, name));
    if (!value || typeof value !== 'object') return [];
    const object = value as Record<string, unknown>;
    const matches = object._name === name ? [object] : [];
    return [...matches, ...Object.values(object).flatMap((item) => findNodes(item, name))];
}

test('主城顶栏玩家信息在 ArenaRoot 中默认显示', () => {
    const hudPrefab = JSON.parse(readFileSync(assetPath('ui/common/HudTopBar.prefab'), 'utf8')) as unknown;
    const nodes = findNodes(hudPrefab, 'PlayerCard');
    assert.equal(nodes.length, 1, 'HudTopBar 需要且只需要一个 PlayerCard 节点');
    assert.equal(nodes[0]._active, true, '顶部玩家头像、名称与经验条不能被 prefab 默认隐藏');
    const hudUuid = prefabUuidOf(assetPath('ui/common/HudTopBar.prefab'));
    assert.ok(findNodes(arenaPrefab, 'PlayerCard').length === 0, 'ArenaRoot 不再内联玩家卡（已收归 HudTopBar 公共件）');
    assert.equal(findNodes(arenaPrefab, 'TopHud').length, 1, 'ArenaRoot 仍只有一个 TopHud');
    const embedded = JSON.stringify(arenaPrefab).includes(hudUuid);
    assert.equal(embedded, true, 'ArenaRoot 必须嵌套 HudTopBar 公共件');
});

test('挑战页签开放为冒险入口，联盟默认锁定，世界为大地图入口', () => {
    for (const tab of [MainTab.Shop, MainTab.Hero, MainTab.Role, MainTab.Territory, MainTab.Challenge, MainTab.World]) {
        assert.equal(isMainTabLocked(tab), false);
    }
    assert.equal(isMainTabLocked(MainTab.Alliance), true);
    assert.equal(mainTabTarget(MainTab.Challenge)?.kind, 'page');
    assert.deepEqual(mainTabTarget(MainTab.Alliance), { kind: 'locked' });
    assert.deepEqual(mainTabTarget(MainTab.World), { kind: 'overlay' });
    // 锁态由 `this.isTabLocked(tab)` 单一入口给出：静态名单兜底 + `open` 表「解锁条件」覆盖。
    // 宿主里不许自己判某一格（挑战 / 联盟）—— 表放开联盟（第 30 关）时，代码不用改。
    assert.match(mainTabHost, /button\.setEnabled\(!this\.isTabLocked\(button\.tabType\) && !this\.isUnlockHeld\(button\.tabType\)\)/);
    assert.match(mainTabHost, /EventMgr\.instance\.emit\(MainTabEvent\.Select/);
    const controller = readFileSync('assets/script/app/main/MainTabController.ts', 'utf8');
    assert.match(controller, /mainTabTarget\(event\.tab, this\.model\.unlockedTabs\)/,
        '控制器必须把表判出的已解锁格子带给路由，否则静态名单锁住的联盟点不进去');
    assert.match(controller, /openWorld/);
    assert.equal(existsSync('assets/script/app/bigmap/view/BigMapEntryButton.ts'), false);
});

test('宝箱展开时左箭头收起侧栏（意图走事件，主城只订阅一次）', () => {
    // 视图不再持有页面回调：收起 / 翻页都是 `EventMgr` 事件
    assert.match(chestBar, /CHEST_EVENTS\.COLLAPSE/);
    assert.match(chestBar, /private onPrev\(\): void\s*\{\s*if \(this\.isOpen\)\s*\{\s*EventMgr\.instance\.emit\(CHEST_EVENTS\.COLLAPSE\)/);
    assert.equal(/onCollapse\?\.\(\)/.test(chestBar), false, '不该再有 onCollapse 回调字段');
    assert.match(mainPage, /EventMgr\.instance\.on\(CHEST_EVENTS\.COLLAPSE/);
});

test('宝箱左箭头使用独立 96×180 点击区域，箭头图案保持原尺寸', () => {
    assert.match(chestBar, /CHEST_COLLAPSE_HIT_AREA_SIZE = \{ width: 96, height: 180 \}/);
    assert.match(chestBar, /new Node\('ChestCollapseHitArea'\)/);
    assert.match(chestBar, /hitArea\.addComponent\(UITransform\)/);
    assert.match(chestBar, /hitArea\.addComponent\(Button\)/);
    assert.match(chestBar, /hitArea\.setPosition\(this\.prevButton\.position\)/);
    assert.match(chestBar, /hitArea\.on\(Button\.EventType\.CLICK, this\.onPrev, this\)/);
});
