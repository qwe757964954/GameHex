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
        { field: 'powerTipBtn', type: 'cc.Node', path: 'Role/PowerTip' },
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
 * 七格的锁：2026-12-23 角色界面按蓝湖效果稿改版，锁改用角色专属切图 `icon_lock_02`（`image/role/role_nav_lock.png`），
 * 尺寸 31×41、居中覆盖在 64×64 圆底导航图标上（不再是底栏 `chest_lock` 贴右上角）。
 * 漏绑 = 未解锁只剩压暗，玩家看不出为什么点不动。
 */
const LOCK_FRAME = '9a0e55ee-66a7-4ef3-8e74-9cb207171e08@f9941';
const NAV_LOCK_SIZE = { width: 31, height: 41 };
/** 导航圆底盘（`btn_di`，64×64）的切图。 */
const NAV_CIRCLE_FRAME = 'fdc44c95-ad23-4b27-8ead-fb3737e06746@f9941';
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

test('navItems 七格的 LockIcon 各挂在自己格下、且用蓝湖锁图 icon_lock_02（role_nav_lock）', () => {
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
            `navId ${navId} 的锁图应为 role_nav_lock（icon_lock_02）`,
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
 * 锁必须**居中覆盖在 64×64 圆底导航图标上**（蓝湖效果稿：金矿示例为锁态，`icon_lock_02` 居中压在图标上）。
 *
 * 判据：导航格 `anchor=(0,1)` 宽 64 高 88，首子节点 `Base`（`role_nav_circle` 64×64，anchor(0,1)@(0,0)）
 * 圆心在格子局部坐标 `(32,-32)`；锁定节点 anchor(0.5,0.5) 且 lpos 必须等于圆心。
 */
test('navItems 七格都有 64×64 圆底盘，LockIcon 居中覆盖在圆底上', () => {
    const items = objects.filter((object) => object.__type__ === NAV_ITEM_CID);
    for (const item of items) {
        const navId = Number(item.navId);
        const nav = objects[refId(item.node)];
        const navSize = componentsOf(nav).find((comp) => comp.__type__ === 'cc.UITransform')
            ?._contentSize as { width: number; height: number };
        assert.deepEqual([navSize.width, navSize.height], [64, 88], `navId ${navId} 的导航格应为 64×88`);

        const base = objects.find(
            (node) => node.__type__ === 'cc.Node' && node._name === 'Base' && refId(node._parent) === refId(item.node),
        );
        assert.ok(base, `navId ${navId} 缺少圆底盘 Base`);
        const baseTf = componentsOf(base!).find((comp) => comp.__type__ === 'cc.UITransform');
        assert.deepEqual([baseTf?._contentSize.width, baseTf?._contentSize.height], [64, 64], `navId ${navId} 的圆底盘应为 64×64`);
        const baseSprite = componentsOf(base!).find((comp) => comp.__type__ === 'cc.Sprite');
        assert.equal(
            (baseSprite?._spriteFrame as { __uuid__: string } | undefined)?.__uuid__,
            NAV_CIRCLE_FRAME,
            `navId ${navId} 的圆底盘应使用 btn_di（role_nav_circle）`,
        );
        assert.equal((nav._children as Array<{ __id__: number }>)[0].__id__, objects.indexOf(base!), `navId ${navId} 的 Base 必须是首子节点（画在最底层）`);

        const lock = objects[refId(item.lockIcon)];
        const lockTf = componentsOf(lock).find((comp) => comp.__type__ === 'cc.UITransform');
        const lockSize = lockTf?._contentSize as { width: number; height: number };
        const anchor = lockTf?._anchorPoint as { x: number; y: number };
        assert.equal(lockSize.width, NAV_LOCK_SIZE.width, `navId ${navId} 的锁宽被改过`);
        assert.equal(lockSize.height, NAV_LOCK_SIZE.height, `navId ${navId} 的锁高被改过`);
        assert.deepEqual([anchor.x, anchor.y], [0.5, 0.5], `navId ${navId} 的锁锚点应为居中 (0.5,0.5)`);
        const pos = lock._lpos as { x: number; y: number };
        assert.deepEqual([pos.x, pos.y], [32, -32], `navId ${navId} 的锁应居中覆盖在圆底上（圆心 32,-32）`);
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

test('背包头部：“装备分解”与“全部”同矩形右对齐（x=540..706）；BagPanel 顶部 822 不低于标题底 803（道具页不压标题）', () => {
    const roleChild = (name: string): IPrefabObject => {
        const node = objects.find((object) => object.__type__ === 'cc.Node' && object._name === name
            && object._parent && objects[refId(object._parent)]._name === 'Role');
        assert.ok(node, `Role.prefab 根下缺少 ${name}`);
        return node!;
    };
    for (const name of ['BagBtnGem', 'BagBtnAll']) {
        const node = roleChild(name);
        const tf = componentsOf(node).find((comp) => comp.__type__ === 'cc.UITransform');
        assert.ok(tf, `${name} 缺 UITransform`);
        const size = tf!._contentSize as { width: number; height: number };
        const anchor = tf!._anchorPoint as { x: number; y: number };
        assert.deepEqual([size.width, size.height], [166, 68], `${name} 尺寸应与 btn_03 一致`);
        assert.deepEqual([anchor.x, anchor.y], [0, 1], `${name} 锚点应为左上`);
        assert.deepEqual([(node._lpos as { x: number }).x, (node._lpos as { y: number }).y], [180, -106], `${name} 应落在右侧按钮位 x=540..706`);
        const widget = componentsOf(node).find((comp) => comp.__type__ === 'cc.Widget');
        assert.equal(widget?._top, 746, `${name} 顶部应钉在 746`);
    }

    const titleNode = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'TitleText');
    assert.ok(titleNode, 'Role.prefab 缺少 TitleText（我的背包）');
    const titleTf = componentsOf(titleNode!).find((comp) => comp.__type__ === 'cc.UITransform');
    const panel = roleChild('BagPanel');
    const panelWidget = componentsOf(panel).find((comp) => comp.__type__ === 'cc.Widget');
    // TitleText 挂在 BottomBg 下（本地 y=-30 ⇒ 767），底边 = 767 + 36 = 803。
    const titleTop = 737 + -(titleNode!._lpos as { y: number }).y;
    const titleBottom = titleTop + Number((titleTf!._contentSize as { height: number }).height);
    assert.equal(titleBottom, 803, '标题底边应固定 803');
    assert.equal(panelWidget?._top, 822, 'BagPanel 顶部必须保持 822（道具页隐藏按钮时不能再上移，否则列表压住标题）');
    assert.equal(panelWidget?._bottom, 246, 'BagPanel 底部应钉在 246');
});

test('★ 背包页签（含右上角红点）必须绘制在 BagPanel 之上：根子节点 BagPanel 排在 BagTab* 之前', () => {
    const root = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'Role');
    assert.ok(root, 'Role.prefab 缺少根节点 Role');
    const names = ((root!._children ?? []) as unknown[])
        .map((child) => objects[refId(child)]?._name ?? '');
    const panelIndex = names.indexOf('BagPanel');
    assert.ok(panelIndex >= 0, 'Role 根下缺少 BagPanel');
    for (const tab of ['BagTabGem', 'BagTabEquip', 'BagTabItem']) {
        const index = names.indexOf(tab);
        assert.ok(index >= 0, `Role 根下缺少 ${tab}`);
        assert.ok(
            index > panelIndex,
            `${tab} 必须在 BagPanel 之后（当前 ${index} vs ${panelIndex}）：页签红点探出到列表底部区域时会被背包格压住`,
        );
    }
});

/**
 * 2026-12-24：新皮落地后 Role.prefab 里最后 3 张直接绑定的旧 role 图已收口——
 *  - `rl_slot_empty_96`（Equip1-6/SlotBg，空槽时可见的老亮黄方框）→ 复用 frame/common_img_pzk_05（通用品质框灰白档，与道具品质框同图）；
 *  - `rl_sq`（隐藏的 NavLeaderSkill/icon）→ role_nav_circle 占位；
 *  - `rl_frame_qipao1`（Qipao/n0，垂直翻转 9 宫格）→ 新皮派生 role_qipao（米色底 + 深棕字，与筛选面板同配色）。
 * 旧图名/旧 uuid 任一回到 prefab 都说明有人把旧绑定粘回来了。
 */
const LEGACY_ROLE_FRAMES = [
    '946d33f6-04eb-46b5-b9a3-3294a7aa1a77@f9941', // rl_slot_empty_96
    '57351edd-fa1c-4475-97bc-21faa890049c@f9941', // rl_frame_qipao1
    '3f68c022-cba4-41a1-9f1b-02059088ae25@f9941', // rl_sq
];
const EMPTY_SLOT_FRAME = '7c125611-8892-42f9-a2cf-6919ab459238@f9941'; // frame/common_img_pzk_05

test('新皮后 Role.prefab 不再直连旧 role 图：空槽底复用 frame/common_img_pzk_05、NavLeaderSkill 图标 role_nav_circle、Qipao 用 role_qipao', () => {
    const raw = readFileSync(assetPath('ui/Role/Role.prefab'), 'utf8');
    for (const legacy of LEGACY_ROLE_FRAMES) {
        assert.ok(!raw.includes(legacy), `Role.prefab 仍直接绑定旧 role 图（${legacy}）`);
    }

    const childOf = (parent: IPrefabObject, name: string): IPrefabObject => {
        const parentId = objects.indexOf(parent);
        const found = objects.find(
            (object) => object.__type__ === 'cc.Node' && object._name === name
                && object._parent != null && refId(object._parent) === parentId,
        );
        assert.ok(found, `${String(parent._name)} 缺少子节点 ${name}`);
        return found!;
    };
    const spriteUuid = (node: IPrefabObject): string => {
        const sprite = componentsOf(node).find((comp) => comp.__type__ === 'cc.Sprite');
        assert.ok(sprite, `${String(node._name)} 缺 cc.Sprite`);
        return (sprite!._spriteFrame as { __uuid__: string }).__uuid__;
    };

    const root = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'Role');
    assert.ok(root, 'Role.prefab 缺少根节点 Role');
    const equips = objects.filter(
        (object) => object.__type__ === 'cc.Node' && /^Equip[1-6]$/.test(object._name ?? '')
            && object._parent != null && refId(object._parent) === objects.indexOf(root!),
    );
    assert.equal(equips.length, 6, 'Role 根下应恰好有 Equip1-6 六格');
    for (const equip of equips) {
        assert.equal(
            spriteUuid(childOf(equip, 'SlotBg')),
            EMPTY_SLOT_FRAME,
            `${String(equip._name)}/SlotBg 空槽底应复用 frame/common_img_pzk_05（通用品质框灰白档）`,
        );
    }

    const navLeader = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'NavLeaderSkill');
    assert.ok(navLeader, 'Role.prefab 缺少 NavLeaderSkill（navId 7）');
    assert.equal(
        spriteUuid(childOf(navLeader!, 'icon')),
        NAV_CIRCLE_FRAME,
        'NavLeaderSkill/icon 应换新皮 role_nav_circle 占位，不能再挂 rl_sq',
    );

    const qipao = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'Qipao');
    assert.ok(qipao, 'Role.prefab 缺少 Qipao');
    const qipaoFrame = `${metaUuid('assets/bundles/main-pages/image/role/role_qipao.png.meta')}@f9941`;
    assert.equal(
        spriteUuid(childOf(qipao!, 'n0')),
        qipaoFrame,
        'Qipao/n0 应使用新皮派生的 role_qipao（9 宫格 164×66）',
    );
    const label = objects.find((object) => object.__type__ === 'cc.Label' && object._string === '前期建议优先提升攻击力');
    assert.ok(label, 'Qipao/n1 文案被改过');
    const color = label!._color as { r: number; g: number; b: number };
    assert.deepEqual(
        [color.r, color.g, color.b],
        [54, 31, 20],
        '气泡文字应为与筛选面板一致的深棕 (54,31,20)：米色气泡上用白字读不清',
    );
});
