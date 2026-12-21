/**
 * 固定 prefab / scene 上的必备组件必须由资源预挂载，代码只 `getComponent` 取用。
 *
 * 本次把六处「`getComponent(...) ?? addComponent(...)`」改成直取，其中三处需要把组件
 * 补进资源；资源侧一旦漏挂，运行期就是 `null.opacity` / `null.renderItemFn` 这类
 * 一开页就崩的错误，而只读代码的断言看不出来。这里把「资源真的有」和「代码不再补」
 * 成对钉住，避免后来人只改一半。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';
import { readSource } from './helpers/source-text';

type Obj = Record<string, any>;

function loadObjects(rel: string): Obj[] {
    return JSON.parse(readFileSync(assetPath(rel), 'utf8')) as Obj[];
}

function nodeByName(objects: Obj[], name: string): Obj {
    const hits = objects.filter((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.equal(hits.length, 1, `prefab 里名为 ${name} 的节点应恰好一个，实际 ${hits.length}`);
    return hits[0];
}

function childrenOf(objects: Obj[], node: Obj): Obj[] {
    return ((node._children ?? []) as Array<{ __id__: number }>).map((ref) => objects[ref.__id__]);
}

function componentTypes(objects: Obj[], node: Obj): string[] {
    return ((node._components ?? []) as Array<{ __id__: number }>)
        .map((ref) => objects[ref.__id__]?.__type__ as string)
        .filter(Boolean);
}

function assertComponent(objects: Obj[], node: Obj, type: string, where: string): void {
    assert.ok(componentTypes(objects, node).includes(type), `${where} 缺 ${type}`);
}

function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[value >> 6] + KEYS[value & 63];
    }
    return out;
}

test('LineupSlot 根节点预挂 UIOpacity，站台 render 不再补挂', () => {
    const objects = loadObjects('ui/card/LineupSlot.prefab');
    const root = objects[1];
    assert.equal(root?._name, 'LineupSlot', 'prefab 第 1 个对象不是 LineupSlot 根节点');
    assertComponent(objects, root, 'cc.UIOpacity', 'LineupSlot 根节点');

    const source = readSource('assets/script/app/card/CardLineupSlot.ts');
    assert.doesNotMatch(source, /addComponent\(UIOpacity\)/, '站台还在运行时补挂 UIOpacity');
});

test('七日 7 个天数球与 5 个宝箱按钮都预挂 UIOpacity，渲染只取不补', () => {
    const objects = loadObjects('ui/SevenDay/SevenDay.prefab');

    const dayBar = nodeByName(objects, 'DayBar');
    const days = childrenOf(objects, dayBar);
    assert.equal(days.length, 7, `DayBar 下应有 7 天，实际 ${days.length}`);
    for (const day of days) {
        assertComponent(objects, day, 'cc.UIOpacity', `天数球 ${day._name}`);
    }

    const boxBar = nodeByName(objects, 'BoxBar');
    const boxes = childrenOf(objects, boxBar);
    assert.equal(boxes.length, 5, `BoxBar 下应有 5 个宝箱，实际 ${boxes.length}`);
    for (const box of boxes) {
        const button = childrenOf(objects, box).find((child) => child._name === 'BoxBtn');
        assert.ok(button, `${box._name} 下没有 BoxBtn`);
        assertComponent(objects, button, 'cc.UIOpacity', `${box._name}/BoxBtn`);
    }

    for (const file of ['assets/script/app/sevenDay/SevenDayDayTab.ts', 'assets/script/app/sevenDay/SevenDayPointBox.ts']) {
        assert.doesNotMatch(readSource(file), /addComponent\(UIOpacity\)/, `${file} 还在运行时补挂 UIOpacity`);
    }
});

test('HeroFragmentBadge prefab 已带齐根 UITransform/UIOpacity 与卡框、图标、九宫格进度条 Sprite', () => {
    const objects = loadObjects('ui/main/HeroFragmentBadge.prefab');
    const root = objects[1];
    assert.equal(root?._name, 'HeroFragmentBadge', 'prefab 第 1 个对象不是 HeroFragmentBadge 根节点');
    assertComponent(objects, root, 'cc.UITransform', 'HeroFragmentBadge 根节点');
    assertComponent(objects, root, 'cc.UIOpacity', 'HeroFragmentBadge 根节点');
    const script = ((root._components ?? []) as Array<{ __id__: number }>)
        .map((ref) => objects[ref.__id__])
        .find((item) => item && !String(item.__type__).startsWith('cc.'));
    assert.ok(script, 'HeroFragmentBadge 根节点缺 HeroFragmentBadge 组件');
    assertComponent(objects, nodeByName(objects, 'BadgeCard'), 'cc.Sprite', 'BadgeCard');
    assertComponent(objects, nodeByName(objects, 'BadgeIcon'), 'cc.Sprite', 'BadgeIcon');
    assertComponent(objects, nodeByName(objects, 'BadgeBarBg'), 'cc.Sprite', 'BadgeBarBg');
    assertComponent(objects, nodeByName(objects, 'BadgeBarFill'), 'cc.Sprite', 'BadgeBarFill');
    assertComponent(objects, nodeByName(objects, 'BadgeBarShine'), 'cc.Sprite', 'BadgeBarShine');
    assertComponent(objects, nodeByName(objects, 'LiftAnchor'), 'cc.UITransform', 'LiftAnchor');

    assert.doesNotMatch(readSource('assets/script/app/main/HeroFragmentBadge.ts'), /addComponent\(/,
        '徽标还在运行时补挂组件');
});

test('入口左右 Item 模板预挂 MainEntranceItemView，装饰器引用绑齐', () => {
    const objects = loadObjects('ui/main/ArenaRoot.prefab');
    const meta = JSON.parse(readFileSync('assets/script/app/main/MainEntranceItemView.ts.meta', 'utf8')) as { uuid: string };
    const cid = compressUuid(meta.uuid);
    const items = objects.filter((item) => item.__type__ === 'cc.Node' && item._name === 'Item'
        && objects[item._parent?.__id__ as number]?._name === 'Content');
    assert.equal(items.length, 2, 'ArenaRoot 左右 Content 下应各有一个 Item 模板');

    for (const item of items) {
        const view = ((item._components ?? []) as Array<{ __id__: number }>)
            .map((ref) => objects[ref.__id__])
            .find((comp) => comp && comp.__type__ === cid);
        assert.ok(view, 'Item 模板缺 MainEntranceItemView');
        const comp = view as Obj;
        const icon = objects[comp.icon?.__id__ as number];
        const iconTransform = objects[comp.iconTransform?.__id__ as number];
        const redDot = objects[comp.redDot?.__id__ as number];
        assert.equal(icon?.__type__, 'cc.Sprite', 'icon 必须绑 Icon 的 Sprite');
        assert.equal(objects[icon?.node?.__id__ as number]?._name, 'Icon');
        assert.equal(icon?._sizeMode, 0, 'Icon Sprite 必须保持 CUSTOM 尺寸模式（由 render 按原图等比设置 contentSize）');
        assert.equal(icon?._isTrimmedMode, false, 'Icon Sprite 必须关闭 trim（避免透明边被裁掉导致入口图标视觉大小不一致）');
        assert.equal(iconTransform?.__type__, 'cc.UITransform', 'iconTransform 必须绑 Icon 的 UITransform');
        assert.equal(iconTransform?.node?.__id__, icon?.node?.__id__, 'icon 与 iconTransform 必须属于同一节点');
        assert.equal(redDot?.__type__, '5fa5aSCCTRI/Y8zkguS79+z', 'redDot 必须直接绑 RedDot 组件');
        const redDotNode = objects[redDot?.node?.__id__ as number];
        assert.equal(redDotNode?._name, 'RedDot');
        assert.equal(redDotNode?._parent?.__id__, objects.indexOf(item), 'RedDot 必须是 Item 模板下的本地子节点');
        const prefabInfo = objects[redDotNode?._prefab?.__id__ as number];
        assert.equal(prefabInfo?.instance, null, 'RedDot 必须是本地展开节点，不再是嵌套 prefab 实例');
        assert.equal(prefabInfo?.asset?.__id__, 0, 'RedDot 的 PrefabInfo 属于当前 prefab 资产');
    }

    const source = readSource('assets/script/app/main/MainEntranceList.ts');
    assert.doesNotMatch(source, /getChildByName\('Icon'\)|getChildByName\(ENTRANCE_RED_DOT_NAME\)/,
        '入口列表不应再按节点名查 Icon / RedDot');
    assert.doesNotMatch(readSource('assets/script/app/main/MainEntranceItemView.ts'), /redDotNode|getComponent\(RedDot\)/,
        '入口条目视图应直接通过 @property(RedDot) 获取红点组件');
});

test('入口列表与引导根不再兜底补挂场景/ prefab 上已有的组件', () => {
    assert.doesNotMatch(readSource('assets/script/app/main/MainEntranceList.ts'), /addComponent\(VirtualScrollView\)/,
        '入口列表还在兜底补挂 VirtualScrollView');
    assert.doesNotMatch(readSource('assets/script/app/bootstrap/ProcedureBootstrap.ts'), /addComponent\(ProcedureManager\)/,
        '组合根还在兜底补挂 ProcedureManager');
});
