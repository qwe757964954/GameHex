/**
 * 角色页背包 96 格里的资源道具（18501~18505）图标尺寸适配守卫。
 *
 * 现场：行动力走 `image/concept/top_stamina`（64×80，透明边为 0、画面被紧裁在画布上），
 * `RoleBagItem/Icon` 是 84×84 + `sizeMode=CUSTOM` ⇒ 整张画布被硬拉到 84×84：
 * 既比同格其它图标大一圈，也把 64:80 拉成 1:1。
 *
 * 这里钉住：
 * 1. 只有 5 个资源道具走等比适配：最长边 = 76，落在 96 品质框内可用区；
 * 2. 其它道具 / 非资源 resId / 缺帧 / 非法尺寸仍回 84×84 满盒；
 * 3. 运行时 item 表里走 `image/concept/` 的道具正好是这 5 个；
 * 4. `RoleBagItem.render` 按传入盒写 UITransform 尺寸与居中偏移，格子复用能恢复 84×84；
 * 5. prefab 的 ItemFrame / Icon 仍是 84×84 + anchor(0,1) + lpos(0,0)，代码居中算式依赖它。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { readSmallRefRows } from './helpers/ref-kvc';
import {
    ROLE_BAG_ICON_BOX,
    ROLE_BAG_ICON_FULL_BOX,
    ROLE_BAG_ICON_SAFE_BOX,
    ROLE_BAG_RESOURCE_ITEM_IDS,
    roleBagIconBox,
} from '../assets/script/app/role/RoleTypes';

type Obj = Record<string, any>;

function approx(actual: number, expected: number, message: string): void {
    assert.ok(Math.abs(actual - expected) <= 0.001, `${message}：期望 ${expected}，实际 ${actual}`);
}

test('默认盒仍是 84×84；非资源 resId / 非道具帧尺寸一律落回满盒', () => {
    assert.equal(ROLE_BAG_ICON_BOX, 84);
    assert.deepEqual(ROLE_BAG_ICON_FULL_BOX, { width: 84, height: 84 });
    assert.deepEqual(roleBagIconBox(10992, { width: 64, height: 80 }), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(18506, { width: 64, height: 80 }), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(0, { width: 100, height: 100 }), ROLE_BAG_ICON_FULL_BOX);
});

test('★ 5 个资源道具等比适配到最长边 76，窄图不再被拉成正方形', () => {
    assert.equal(ROLE_BAG_ICON_SAFE_BOX, 76);
    assert.deepEqual([...ROLE_BAG_RESOURCE_ITEM_IDS].sort((a, b) => a - b), [18501, 18502, 18503, 18504, 18505]);

    const action = roleBagIconBox(18505, { width: 64, height: 80 });
    approx(action.width, 60.8, '行动力宽度');
    approx(action.height, 76, '行动力高度');
    approx(action.width / action.height, 64 / 80, '行动力宽高比');

    const grain = roleBagIconBox(18501, { width: 78, height: 96 });
    approx(grain.width, 61.75, '粮食宽度');
    approx(grain.height, 76, '粮食高度');
    approx(grain.width / grain.height, 78 / 96, '粮食宽高比');

    const coin = roleBagIconBox(18504, { width: 64, height: 48 });
    approx(coin.width, 76, '钻石宽度');
    approx(coin.height, 57, '钻石高度');
    approx(coin.width / coin.height, 64 / 48, '钻石宽高比');

    for (const id of ROLE_BAG_RESOURCE_ITEM_IDS) {
        const box = roleBagIconBox(id, { width: 100, height: 95 });
        approx(Math.max(box.width, box.height), ROLE_BAG_ICON_SAFE_BOX, `resId=${id} 最长边`);
    }
});

test('缺帧 / 0 / 非法尺寸回 84×84 满盒', () => {
    assert.deepEqual(roleBagIconBox(18505, null), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(18505, undefined), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(18505, { width: 0, height: 80 }), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(18505, { width: 64, height: -1 }), ROLE_BAG_ICON_FULL_BOX);
    assert.deepEqual(roleBagIconBox(18505, { width: Number.NaN, height: 80 }), ROLE_BAG_ICON_FULL_BOX);
});

test('运行时 item 表里走 image/concept 的道具正好是 ROLE_BAG_RESOURCE_ITEM_IDS', () => {
    const rows = readSmallRefRows('item');
    const ids = rows
        .filter(row => String(row.icon ?? '').startsWith('image/concept/'))
        .map(row => Number(row.resId))
        .sort((a, b) => a - b);
    assert.deepEqual(ids, [...ROLE_BAG_RESOURCE_ITEM_IDS]);
});

test('RoleBagItem.render 写入盒尺寸 + 居中偏移；格子复用回普通图标时恢复 84×84', () => {
    const { exports, unresolved } = loadTsModule<{ RoleBagItem: new () => any }>(
        'assets/script/app/role/RoleBagItem.ts',
        {
            modules: {
                cc: ccStub(),
                '/RedDot': { RedDot: class {} },
                '/RoleTypes': { ROLE_BAG_ICON_BOX, ROLE_BAG_ICON_FULL_BOX },
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleBagItem 的全部依赖');

    const makeNode = () => {
        const pos = { x: 0, y: 0, z: 0 };
        return {
            active: true,
            pos,
            setPosition(x: number, y: number, z = 0) { pos.x = x; pos.y = y; pos.z = z; },
        };
    };
    const iconTf = {
        width: 0,
        height: 0,
        setContentSize(width: number, height: number) { this.width = width; this.height = height; },
    };
    const icon = makeNode();
    const iconSprite = { spriteFrame: null as unknown, node: makeNode() };
    const frameSprite = { spriteFrame: null as unknown };
    const markNode = () => makeNode();
    const item = new exports.RoleBagItem();
    item.inited = true;
    item.frameSprite = frameSprite;
    item.iconSprite = iconSprite;
    item.iconTransform = iconTf;
    item.icon = icon;
    item.mask = markNode();
    item.countLabel = { string: '', node: markNode() };
    item.rankLabel = { string: '', node: markNode() };
    item.selected = markNode();
    item.equipped = markNode();
    item.equippedTag = markNode();
    item.upMark = markNode();
    item.redDot = { setRedDot() {} };
    item.check = markNode();
    item.checkMark = markNode();

    const marks = { selected: false, equipped: false, upMark: false, redDot: false, masked: false, checked: false };
    item.render(null, {}, marks, '', '', roleBagIconBox(18505, { width: 64, height: 80 }));
    approx(iconTf.width, 60.8, '行动力节点宽');
    approx(iconTf.height, 76, '行动力节点高');
    approx(icon.pos.x, (84 - 60.8) / 2, '居中 X');
    approx(icon.pos.y, (76 - 84) / 2, '居中 Y');

    iconSprite.spriteFrame = null;
    item.render(null, null, marks, '', '');
    approx(iconTf.width, 84, '复用回普通图标宽');
    approx(iconTf.height, 84, '复用回普通图标高');
    assert.deepEqual([icon.pos.x, icon.pos.y], [0, 0]);

    // 已装备：头像徽标与「装备中」横条分开控制（宝石只亮头像，装备两者都亮）
    item.render(null, null, { ...marks, equipped: true, equippedTag: true }, '', '1阶');
    assert.equal(item.equipped.active, true, '已装备应亮头像徽标');
    assert.equal(item.equippedTag.active, true, '装备格已穿戴应亮「装备中」横条');
    item.render(null, null, { ...marks, equipped: true }, '', '');
    assert.equal(item.equipped.active, true, '宝石已装备应亮头像徽标');
    assert.equal(item.equippedTag.active, false, '未传 equippedTag 时不显示「装备中」横条');
    item.render(null, null, { ...marks, equipped: false, equippedTag: true }, '', '1阶');
    assert.equal(item.equipped.active, false);
    assert.equal(item.equippedTag.active, false, '未穿戴不得显示「装备中」横条');
});

test('RoleBagItem.prefab 的 ItemFrame / Icon 仍是 84×84 + anchor(0,1)（居中偏移算式依赖）', () => {
    const arr = JSON.parse(readFileSync(assetPath('ui/Role/RoleBagItem.prefab'), 'utf8')) as Obj[];
    const res = (v: Obj | null | undefined) => (v && typeof v.__id__ === 'number' ? arr[v.__id__] : v);
    const findNode = (node: Obj, name: string): Obj | null => {
        if (node._name === name) return node;
        for (const child of node._children ?? []) {
            const hit = findNode(res(child)!, name);
            if (hit) return hit;
        }
        return null;
    };
    const uiOf = (node: Obj): Obj => (node._components ?? [])
        .map((c: Obj) => res(c))
        .find((c: Obj) => c.__type__ === 'cc.UITransform');

    const root = res(arr[0].data)!;
    const frame = findNode(root, 'ItemFrame')!;
    const icon = findNode(root, 'Icon')!;
    const frameUi = uiOf(frame);
    const iconUi = uiOf(icon);
    assert.deepEqual([frameUi._contentSize.width, frameUi._contentSize.height], [ROLE_BAG_ICON_BOX, ROLE_BAG_ICON_BOX]);
    assert.deepEqual([frameUi._anchorPoint.x, frameUi._anchorPoint.y], [0, 1]);
    assert.deepEqual([iconUi._contentSize.width, iconUi._contentSize.height], [ROLE_BAG_ICON_BOX, ROLE_BAG_ICON_BOX]);
    assert.deepEqual([iconUi._anchorPoint.x, iconUi._anchorPoint.y], [0, 1]);
    assert.deepEqual([icon._lpos.x, icon._lpos.y], [0, 0]);
});