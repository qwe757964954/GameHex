/**
 * 「商城页屏幕适配」结构守卫（`assets/bundles/main-pages/ui/Store/Store.prefab`）。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const objects: any[] = JSON.parse(
    readFileSync('assets/bundles/main-pages/ui/Store/Store.prefab', 'utf8'),
);
const node = (name: string) => objects.find((item: any) => item.__type__ === 'cc.Node' && item._name === name);
const componentOf = (name: string, type: string) => {
    const target = node(name);
    assert.ok(target, `${name} 节点缺失`);
    return target._components
        .map((ref: any) => objects[ref.__id__])
        .find((item: any) => item.__type__ === type);
};
const widget = (name: string) => {
    const target = componentOf(name, 'cc.Widget');
    assert.ok(target, `${name} 缺少 cc.Widget：页面会退回写死尺寸，长屏上露底`);
    return target;
};

/** cc.Widget.AlignFlags：TOP 1 / MID 2 / BOT 4 / LEFT 8 / CENTER 16 / RIGHT 32。 */
const FLAGS = { TOP: 1, BOT: 4, LEFT: 8, CENTER: 16, RIGHT: 32 };
const RESBAR_PREFAB_UUID = (
    JSON.parse(readFileSync('assets/resources/ui/common/ResBar.prefab.meta', 'utf8')) as { uuid: string }
).uuid;
const RESBAR_WIDGET_FILE_ID = '3f0PLZaXZDkraRcjCVZH2U';

test('商城页根节点撑满 Content：四边对齐且 inset 全 0', () => {
    const root = widget('Store');
    assert.equal(root._alignFlags, FLAGS.TOP | FLAGS.BOT | FLAGS.LEFT | FLAGS.RIGHT);
    for (const key of ['_top', '_bottom', '_left', '_right']) assert.equal(root[key], 0, key);
    assert.equal(root._alignMode, 2, 'ON_WINDOW_RESIZE：旋转/分辨率变化后要重算');
});

test('背景贴顶，暗色面板四边撑满至底部', () => {
    const bg = widget('Bg');
    assert.equal(bg._alignFlags, FLAGS.TOP | FLAGS.LEFT | FLAGS.RIGHT);
    assert.equal(bg._top, 0, '背景从屏幕顶部开始');
    assert.equal(bg._bottom, 0);
    for (const key of ['_left', '_right']) assert.equal(bg[key], 0, key);

    const panel = widget('ShopPanel');
    assert.equal(panel._alignFlags, FLAGS.TOP | FLAGS.BOT | FLAGS.LEFT | FLAGS.RIGHT);
    assert.equal(panel._top, 416);
    assert.equal(panel._bottom, 0);
    assert.equal(panel._left, 0);
    assert.equal(panel._right, 0);
});

test('列表区上下双对齐：避让顶部标题与底部三页签栏', () => {
    const scroll = widget('ScrollView');
    assert.equal(scroll._alignFlags, FLAGS.TOP | FLAGS.BOT | FLAGS.CENTER);
    assert.equal(scroll._top, 463);
    assert.equal(scroll._bottom, 237);
    assert.equal(scroll._horizontalCenter, 0);

    const view = widget('view');
    assert.equal(view._alignFlags, FLAGS.TOP | FLAGS.BOT | FLAGS.LEFT | FLAGS.RIGHT);
    for (const key of ['_top', '_bottom', '_left', '_right']) assert.equal(view[key], 0, key);
});

test('底部三页签栏贴底居中，位于 BottomNav（174px）上方', () => {
    const tabBar = widget('TabBar');
    assert.equal(tabBar._alignFlags, FLAGS.BOT | FLAGS.CENTER);
    assert.equal(tabBar._bottom, 174);
    assert.equal(tabBar._horizontalCenter, 0);
});

test('资源条通过覆盖自带 barWidget 对齐顶部左侧（不重复挂载第二个 cc.Widget）', () => {
    const info = objects.find((item: any) => item.__type__ === 'cc.PrefabInfo'
        && item.asset?.__uuid__ === RESBAR_PREFAB_UUID);
    assert.ok(info, 'Store.prefab 中缺少 ResBar 嵌套实例');
    const instance = objects[info.instance.__id__];
    assert.equal((instance.mountedComponents ?? []).length, 0, '禁止在已有 cc.Widget 的 ResBar 实例上重复挂载第二个 Widget');

    const overrides = new Map<string, unknown>();
    for (const ref of instance.propertyOverrides ?? []) {
        const ov = objects[ref.__id__];
        const ti = objects[ov.targetInfo.__id__];
        if (ti?.localID?.[0] === RESBAR_WIDGET_FILE_ID) {
            overrides.set(ov.propertyPath.join('.'), ov.value);
        }
    }
    assert.equal(overrides.get('_enabled'), true, '必须启用 ResBar 自带 barWidget');
    assert.equal(overrides.get('_alignFlags'), FLAGS.TOP | FLAGS.CENTER);
    assert.equal(overrides.get('_top'), 52);
    assert.equal(overrides.get('_horizontalCenter'), -156, '左移对齐顶部资源条');
    assert.equal(overrides.get('_alignMode'), 2);
});

test('页面不再有「零 Widget 的顶层子节点」——除嵌套实例外全部登记对齐位', () => {
    const root = node('Store');
    for (const ref of root._children) {
        const child = objects[ref.__id__];
        const isNestedInstance = !child._name && !!child._prefab;
        if (isNestedInstance) continue;
        const hasWidget = child._components
            .map((item: any) => objects[item.__id__])
            .some((item: any) => item.__type__ === 'cc.Widget');
        assert.ok(hasWidget, `${child._name} 没有 cc.Widget：长屏上会脱离屏幕边缘`);
    }
});
