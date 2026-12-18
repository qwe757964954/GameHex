/**
 * RolePage 的 prefab 绑定守卫（整页：功能行 + 页签 + 导航 + 装备格 + 立绘 / 气泡 / 面板）。
 *
 * ## 为什么要有这条
 *
 * 2026-11-27 把「运行时 `getChildByName` 现取 + 判空」全部换成 `@property` 绑定，并把职责下沉到
 * 各 item 组件（`RoleBagTabItem` / `RoleNavItem` / `RoleEquipSlot`）。风险随之从代码挪到 prefab：
 *
 *  - **漏绑** ⇒ `onLoad` 里裸写 `this.gemEntry.on(...)` 当场抛；
 *  - **绑错对象** ⇒ 一个错都不报：三个按钮的文案互相串、页签点了不亮、
 *    装备格的 `partId` 全变成 1（六格都去开部位 1）、红点闪在别的格子上；
 *  - **数组顺序错** ⇒ `equipSlots` 下标当部位号用，第 3 格渲染成第 5 件装备。
 *
 * 所以判据必须是「类型 + 完整节点路径 + id 字段」，只断言非 null 抓不到上面任何一条。
 *
 * ## 判据
 *
 * 脚本组件在 prefab 里存的是**压缩 cid**（由 `.ts.meta` 的 uuid 压成）⇒ 用 cid 定位组件；
 * 每个引用解 `{__id__}` 后取宿主节点，再从 `Role` 往上收成路径（`Role/Equip3/com_rd` 这种）。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { assetPath } from './helpers/asset-paths';

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    _parent?: { __id__: number } | null;
    node?: { __id__: number } | null;
    [key: string]: unknown;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `.ts.meta` 的 uuid → prefab 里脚本组件的 23 位压缩 cid（编辑器同一套压缩规则）。 */
function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    assert.equal(hex.length, 32, `不是合法 uuid: ${uuid}`);
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(hex[i], 16);
        const b = parseInt(hex[i + 1], 16);
        const c = parseInt(hex[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

function scriptCid(relMeta: string): string {
    return compressUuid(metaUuid(relMeta));
}

function metaUuid(relMeta: string): string {
    return (JSON.parse(readFileSync(path.join(ROOT, relMeta), 'utf8')) as { uuid: string }).uuid;
}

const ROLE_PAGE_CID = scriptCid('assets/script/app/role/RolePage.ts.meta');
const TAB_GROUP_CID = scriptCid('assets/script/app/role/RoleBagTabGroup.ts.meta');
const TAB_ITEM_CID = scriptCid('assets/script/app/role/RoleBagTabItem.ts.meta');
const NAV_ITEM_CID = scriptCid('assets/script/app/role/RoleNavItem.ts.meta');
const EQUIP_SLOT_CID = scriptCid('assets/script/app/role/RoleEquipSlot.ts.meta');
const BAG_PANEL_CID = scriptCid('assets/script/app/role/RoleBagPanel.ts.meta');
const RED_DOT_CID = scriptCid('assets/script/app/common/RedDot.ts.meta');

const objects = JSON.parse(readFileSync(assetPath('ui/Role/Role.prefab'), 'utf8')) as IPrefabObject[];

function refId(value: unknown): number {
    assert.ok(value && typeof value === 'object' && '__id__' in value, '引用必须是 { __id__: N }');
    return (value as { __id__: number }).__id__;
}

/** 引用落到组件时取宿主节点；随后沿 `_parent` 拼到 `Role` 为止。嵌套实例根没有 `_name`（名字由实例提供）。 */
function describeTarget(id: number): { type: string; path: string } {
    const target = objects[id];
    assert.ok(target, `__id__ ${id} 在 prefab 里不存在`);
    const owner = target.__type__ === 'cc.Node' ? target : objects[refId(target.node)];
    assert.ok(owner, `组件 ${String(target.__type__)} 的 node 引用悬空`);
    const names: string[] = [];
    let cursor: IPrefabObject | null = owner;
    while (cursor && cursor.__type__ === 'cc.Node') {
        names.unshift(cursor._name || '<nested>');
        if (cursor._name === 'Role') break;
        cursor = cursor._parent ? objects[refId(cursor._parent)] : null;
    }
    return { type: String(target.__type__), path: names.join('/') };
}

/** 沿父链找最近的嵌套实例根，返回它挂的 prefab uuid（`_name` 为空的那层就是实例根）。 */
function nestedInstanceUuid(id: number): string | null {
    let cursor: IPrefabObject | null = objects[id];
    if (cursor && cursor.__type__ !== 'cc.Node') cursor = objects[refId(cursor.node)];
    while (cursor) {
        if (!cursor._name) {
            const info = cursor._prefab ? objects[refId(cursor._prefab)] : null;
            const asset = info?.asset as { __uuid__?: string } | undefined;
            return asset?.__uuid__ ?? null;
        }
        cursor = cursor._parent ? objects[refId(cursor._parent)] : null;
    }
    return null;
}

function findComponent(cid: string, where: string): IPrefabObject {
    const found = objects.find((object) => object.__type__ === cid);
    assert.ok(found, `${where}：Role.prefab 里找不到 cid ${cid}`);
    return found as IPrefabObject;
}

function assertBound(owner: IPrefabObject, field: string, expectType: string, expectPath: string): void {
    const raw = owner[field];
    assert.ok(raw, `${String(owner.__type__)}.${field} 没绑：prefab 里是 null / 缺失，运行期会当场抛`);
    const got = describeTarget(refId(raw));
    assert.equal(got.type, expectType, `${field} 绑到了 ${got.type}，期望 ${expectType}`);
    assert.equal(got.path, expectPath, `${field} 指向 '${got.path}'，期望 '${expectPath}'`);
}

interface IBinding {
    field: string;
    type: string;
    path: string;
}

test('RolePage 的功能行 / 面板 / 立绘 / 气泡都在 prefab 上绑好（漏绑或绑错都不报错）', () => {
    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    const bindings: readonly IBinding[] = [
        { field: 'gemEntry', type: 'cc.Node', path: 'Role/BagBtnGem' },
        { field: 'gemEntryTitle', type: 'cc.Label', path: 'Role/BagBtnGem/title' },
        { field: 'composeBtn', type: 'cc.Node', path: 'Role/BagBtnCompose' },
        { field: 'composeTitle', type: 'cc.Label', path: 'Role/BagBtnCompose/title' },
        { field: 'filterBtn', type: 'cc.Node', path: 'Role/BagBtnAll' },
        { field: 'filterTitle', type: 'cc.Label', path: 'Role/BagBtnAll/title' },
        { field: 'composeBtnRedDot', type: RED_DOT_CID, path: 'Role/BagBtnCompose/com_rd' },
        { field: 'forgeBtn', type: 'cc.Node', path: 'Role/ForgeBtn' },
        { field: 'forgeBtnRedDot', type: RED_DOT_CID, path: 'Role/ForgeBtn/com_rd' },
        { field: 'bagPanelComp', type: BAG_PANEL_CID, path: 'Role/BagPanel' },
        { field: 'powerLabel', type: 'cc.Label', path: 'Role/PowerValue' },
        { field: 'heroSkeleton', type: 'sp.Skeleton', path: 'Role/HeroIcon/<nested>/spine' },
        { field: 'qipao', type: 'cc.Node', path: 'Role/Qipao' },
    ];
    for (const binding of bindings) assertBound(page, binding.field, binding.type, binding.path);
});

test('heroSkeleton 绑的是「主角铁拳」实例里的 spine（换美术后别悄悄指到别的骨架）', () => {
    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    assert.equal(
        nestedInstanceUuid(refId(page.heroSkeleton)),
        metaUuid('assets/resources/skel/主角铁拳/主角铁拳.prefab.meta'),
        'heroSkeleton 所在的嵌套实例不是 主角铁拳',
    );
});

/** 数组字段：逐项断言「id 字段 + 组件类型 + 宿主路径」，顺序错（下标当部位号）也逃不掉。 */
function assertItemArray(
    owner: IPrefabObject,
    ownerLabel: string,
    field: string,
    idKey: string,
    cid: string,
    expected: ReadonlyArray<readonly [number, string]>,
): void {
    const list = owner[field] as Array<{ __id__: number }> | undefined;
    assert.ok(Array.isArray(list), `${ownerLabel}.${field} 必须是数组（prefab 里没绑或绑成了单值）`);
    assert.equal(list.length, expected.length, `${ownerLabel}.${field} 长度 ${list.length}，期望 ${expected.length}`);

    expected.forEach(([id, expectPath], index) => {
        const item = objects[refId(list[index])];
        assert.equal(item.__type__, cid, `${field}[${index}] 不是 ${cid}`);
        assert.equal(Number(item[idKey]), id, `${field}[${index}].${idKey} = ${String(item[idKey])}，期望 ${id}`);
        const got = describeTarget(refId(list[index]));
        assert.equal(got.path, expectPath, `${field}[${index}] 指向 '${got.path}'，期望 '${expectPath}'`);
    });
}

test('背包页签组挂在 Role 根上，三个 RoleBagTabItem 由组持有（page 不再持有页签数组）', () => {
    const group = findComponent(TAB_GROUP_CID, 'RoleBagTabGroup');
    const got = describeTarget(refId(group.node));
    assert.equal(got.path, 'Role', 'RoleBagTabGroup 必须挂在 Role 根节点上');

    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    assertBound(page, 'tabGroup', TAB_GROUP_CID, 'Role');
    assertItemArray(group, 'RoleBagTabGroup', 'items', 'tabId', TAB_ITEM_CID, [
        [1, 'Role/BagTabGem'],
        [2, 'Role/BagTabEquip'],
        [3, 'Role/BagTabItem'],
    ]);
});

test('navItems：navId 1-7 与七格导航一一对应（改名/换序都不会静默错位）', () => {
    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    assertItemArray(page, 'RolePage', 'navItems', 'navId', NAV_ITEM_CID, [
        [1, 'Role/NavHero'],
        [2, 'Role/NavMilitia'],
        [3, 'Role/NavGongMing'],
        [4, 'Role/NavGuards'],
        [5, 'Role/NavPreview'],
        [6, 'Role/NavArtifact'],
        [7, 'Role/NavLeaderSkill'],
    ]);
});

/**
 * 七格的锁：底栏 `TabButton.lockIcon` 用的同一张图（`image/main/chest/chest_lock.png`）。
 * 换成别的图 = 主界面两处的锁长得不一样；漏绑 = 未解锁只剩压暗，玩家看不出为什么点不动。
 */
const LOCK_FRAME = '94b007e5-77ea-433b-8ca8-8027d6d48d74@f9941';
/** 锁节点的 UITransform 尺寸（`tools/ui/add_role_nav_lock.py` 的 LOCK_W / LOCK_H）。 */
const NAV_LOCK_SIZE = { width: 16, height: 20 };
const NAV_LOCK_PATHS: Readonly<Record<number, string>> = {
    1: 'Role/NavHero/LockIcon',
    2: 'Role/NavMilitia/LockIcon',
    3: 'Role/NavGongMing/LockIcon',
    4: 'Role/NavGuards/LockIcon',
    5: 'Role/NavPreview/LockIcon',
    6: 'Role/NavArtifact/LockIcon',
    7: 'Role/NavLeaderSkill/LockIcon',
};

function componentsOf(node: IPrefabObject): IPrefabObject[] {
    return ((node._components as Array<{ __id__: number }> | undefined) ?? []).map(
        (entry) => objects[refId(entry)],
    );
}

test('navItems 七格的 LockIcon 各挂在自己格下、且用底栏同一张锁图', () => {
    const items = objects.filter((object) => object.__type__ === NAV_ITEM_CID);
    assert.equal(items.length, 7, `RoleNavItem 组件 ${items.length} 个，期望 7`);
    for (const item of items) {
        const navId = Number(item.navId);
        assertBound(item, 'lockIcon', 'cc.Node', NAV_LOCK_PATHS[navId]);
        const lock = objects[refId(item.lockIcon)];
        // 默认关：解锁态不该亮锁（判定结果由 `RoleNavItem.setFeatureLock` 灌进来）。
        assert.equal(lock._active, false, `navId ${navId} 的 LockIcon 默认必须是关的（解锁态）`);
        const sprite = componentsOf(lock).find((comp) => comp.__type__ === 'cc.Sprite');
        assert.ok(sprite, `navId ${navId} 的 LockIcon 上没有 Sprite（锁图不会显示）`);
        assert.equal(
            (sprite._spriteFrame as { __uuid__: string }).__uuid__,
            LOCK_FRAME,
            `navId ${navId} 的锁图与底栏不是同一张（视觉会不统一）`,
        );
    }
});

test('RoleNavItem 上锁 = 压暗 + 亮锁，两件事走同一个入口', () => {
    const source = readFileSync(path.join(ROOT, 'assets/script/app/role/RoleNavItem.ts'), 'utf8');
    // 压暗色必须是底栏同一份常量，不要另调一个灰。
    assert.match(source, /COMMON_THEME_COLORS\.tabDisabledTint/, '压暗色没复用底栏的 tabDisabledTint');
    assert.match(source, /this\.lockIcon\.active = locked/, 'setFeatureLock 没有开关锁图');
});

/**
 * 锁必须**贴图标右上角**、与图标轻微重叠。
 *
 * 判据用几何不变量而不是硬编码坐标：格子 `anchor=(0,1)`（原点在左上角、y 向上为正），
 * 图标贴格子左上角。老版把锁中心放在 `(17,43)`，等于悬在图标正上方 33px 的空中，
 * 截图一眼就看着「飘」—— 这条守卫专门挡这种回退。
 */
test('navItems 七格的 LockIcon 贴在图标右上角（不悬空、轻微重叠）', () => {
    const items = objects.filter((object) => object.__type__ === NAV_ITEM_CID);
    for (const item of items) {
        const navId = Number(item.navId);
        const lock = objects[refId(item.lockIcon)];
        const pos = lock._lpos as { x: number; y: number };
        const nav = objects[refId(lock._parent)];
        const navSize = componentsOf(nav).find((comp) => comp.__type__ === 'cc.UITransform')
            ?._contentSize as { width: number; height: number };
        const lockSize = componentsOf(lock).find((comp) => comp.__type__ === 'cc.UITransform')
            ?._contentSize as { width: number; height: number };
        assert.equal(lockSize.width, NAV_LOCK_SIZE.width, `navId ${navId} 的锁宽被改过`);
        assert.equal(lockSize.height, NAV_LOCK_SIZE.height, `navId ${navId} 的锁高被改过`);

        // 中心贴在格子上沿附近：允许压在图标上，但不许整只在图标上方飘着。
        assert.ok(
            pos.y <= 0 && pos.y >= -(NAV_LOCK_SIZE.height / 2),
            `navId ${navId} 的锁没落在图标上沿（y=${pos.y}，应 ≈0 且不小于 -10）`,
        );
        // 下沿必须压进图标（图标贴格子左上、高 60）⇒ 与图标轻微重叠。
        assert.ok(pos.y - NAV_LOCK_SIZE.height / 2 < 0, `navId ${navId} 的锁和图标没有重叠`);
        // 右边缘贴格子右边（留白 ≤8px）：居中或偏左都是「没在右上角」。
        const right = pos.x + NAV_LOCK_SIZE.width / 2;
        assert.ok(
            right <= navSize.width && right >= navSize.width - 8,
            `navId ${navId} 的锁没贴右上角（右边缘 ${right}，格子宽 ${navSize.width}）`,
        );
    }
});

test('equipSlots：partId 1-6 与 Equip1-6 顺序一致（下标直接当部位号用）', () => {
    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    assertItemArray(page, 'RolePage', 'equipSlots', 'partId', EQUIP_SLOT_CID, [
        [1, 'Role/Equip1'],
        [2, 'Role/Equip2'],
        [3, 'Role/Equip3'],
        [4, 'Role/Equip4'],
        [5, 'Role/Equip5'],
        [6, 'Role/Equip6'],
    ]);
});

test('RoleBagTabItem 的 hl / title / com_rd 各自绑在自己那格下（同名 title 极易串门）', () => {
    // 页签数组由 `RoleBagTabGroup` 持有，页面只持有组（见上一条）—— 这里从组里取。
    const group = findComponent(TAB_GROUP_CID, 'RoleBagTabGroup');
    const tabs = group.items as Array<{ __id__: number }>;
    const nodes = ['BagTabGem', 'BagTabEquip', 'BagTabItem'];
    tabs.forEach((entry, index) => {
        const tab = objects[refId(entry)];
        const base = `Role/${nodes[index]}`;
        assertBound(tab, 'hl', 'cc.Node', `${base}/hl`);
        assertBound(tab, 'title', 'cc.Label', `${base}/title`);
        assertBound(tab, 'redDot', RED_DOT_CID, `${base}/com_rd`);
    });
});

test('RoleEquipSlot 的 redDot / goodsButton 绑在本格下（否则红点闪到别格）', () => {
    const page = findComponent(ROLE_PAGE_CID, 'RolePage');
    const slots = page.equipSlots as Array<{ __id__: number }>;
    slots.forEach((entry, index) => {
        const slot = objects[refId(entry)];
        const base = `Role/Equip${index + 1}`;
        assertBound(slot, 'redDot', RED_DOT_CID, `${base}/com_rd`);
        assertBound(slot, 'goodsButton', 'cc.Button', `${base}/com_goods`);
    });
});
