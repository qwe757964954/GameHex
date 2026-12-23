/**
 * 角色页装备格「单张图标视觉缩放覆盖」的守卫（§225）。
 *
 * 用户截图「物品栏，鞋子的大小感觉比其他装备大一些」：§199 统一 0.9 后 6 格图标盒一样大
 * （内容 88×0.9），但 `图标_装备_靴子6` 的实心轮廓占包围盒 72%（同页另外 5 件 23%～55%），
 * 整只靴子看起来仍比其他装备大一号。
 *
 * 这里钉住：
 * 1. 默认仍是 `ROLE_EQUIP_ICON_SCALE`（0.9），只有登记过的 iconKey 才单独缩小；
 * 2. 覆盖表的键都能在 `icons/equip` 里找到真图，且缩小后内容仍在框内可用区（≤ 92）；
 * 3. `RoleEquipSlot.render` 按 iconKey 写节点缩放，槽位复用回普通图时恢复 0.9。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { assetDirPaths } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import {
    ROLE_EQUIP_ICON_SAFE_BOX,
    ROLE_EQUIP_ICON_SCALE,
    ROLE_EQUIP_ICON_SCALE_OVERRIDES,
    roleEquipIconScale,
} from '../assets/script/app/role/RoleTypes';

type Obj = Record<string, any>;

const BOOT_KEY = '图标_装备_靴子6';

test('默认缩放仍是统一值 0.9；未登记的 iconKey / 空串都落回默认', () => {
    assert.equal(ROLE_EQUIP_ICON_SCALE, 0.9);
    assert.equal(roleEquipIconScale('图标_装备_帽子6'), ROLE_EQUIP_ICON_SCALE);
    assert.equal(roleEquipIconScale(''), ROLE_EQUIP_ICON_SCALE);
    assert.equal(roleEquipIconScale('不存在的图'), ROLE_EQUIP_ICON_SCALE);
});

test('★ 靴子6 单独覆盖为更小的 0.79（0.9 × 0.88），不能把统一常量改小', () => {
    assert.equal(roleEquipIconScale(BOOT_KEY), 0.79);
    assert.ok(roleEquipIconScale(BOOT_KEY) < ROLE_EQUIP_ICON_SCALE);
    assert.deepEqual(Object.keys(ROLE_EQUIP_ICON_SCALE_OVERRIDES), [BOOT_KEY]);
});

test('覆盖表的键都能在 icons/equip 找到真图，且覆盖后内容边长仍 ≤ 框内可用区', () => {
    const dirs = assetDirPaths('icons/equip');
    assert.ok(dirs.length > 0, '找不到图标目录');
    const metaFiles = new Map<string, string>();
    for (const dir of dirs) {
        for (const file of readdirSync(dir)) {
            if (file.endsWith('.png.meta')) metaFiles.set(file.replace('.png.meta', ''), join(dir, file));
        }
    }

    for (const [iconKey, scale] of Object.entries(ROLE_EQUIP_ICON_SCALE_OVERRIDES)) {
        const metaFile = metaFiles.get(iconKey);
        assert.ok(metaFile, `覆盖表里的 ${iconKey} 在 icons/equip 下找不到对应 png.meta`);
        assert.ok(scale > 0 && scale <= ROLE_EQUIP_ICON_SCALE, `${iconKey} 的覆盖缩放 ${scale} 应在 (0, ${ROLE_EQUIP_ICON_SCALE}]`);

        const meta = JSON.parse(readFileSync(metaFile!, 'utf8')) as Obj;
        const frames = Object.values(meta.subMetas ?? {}) as Obj[];
        const data = frames.map(f => f.userData ?? {}).find(u => typeof u.width === 'number')!;
        const visible = Math.max(data.width as number, data.height as number) * scale;
        assert.ok(
            visible <= ROLE_EQUIP_ICON_SAFE_BOX,
            `${iconKey} 覆盖后可见边长 ${visible.toFixed(1)} 超过框内可用区 ${ROLE_EQUIP_ICON_SAFE_BOX}`,
        );
    }
});

test('RoleEquipSlot.render 按 iconKey 写缩放：靴子6 → 0.79，换回普通装备 / 空位 → 0.9', () => {
    const { exports, unresolved } = loadTsModule<{ RoleEquipSlot: new () => any }>(
        'assets/script/app/role/RoleEquipSlot.ts',
        {
            modules: {
                cc: ccStub({ CCInteger: class {} }),
                '/EventMgr': { EventMgr: { instance: { emit() {} } } },
                '/RedDot': { RedDot: class {} },
                '/RoleEvents': { RoleEvent: { Intent: 'intent' }, RoleIntent: { EquipPart: 'equip', Socket: 'socket' } },
                '/RoleTexts': { ROLE_TEXTS: { equipRank: (rank: number) => `${rank}阶` } },
                '/RoleTypes': { ROLE_EQUIP_ICON_SCALE, roleEquipIconScale },
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleEquipSlot 的全部依赖');

    const makeNode = () => {
        const scale = { x: 1, y: 1, z: 1 };
        return {
            active: true,
            scale,
            setScale(x: number, y: number, z = 1) { scale.x = x; scale.y = y; scale.z = z; },
        };
    };
    const slot = new exports.RoleEquipSlot();
    const iconNode = makeNode();
    slot.iconSprite = { spriteFrame: null, node: iconNode };
    slot.frameSprite = { spriteFrame: null, node: makeNode() };
    slot.levelLabel = { string: '', node: makeNode() };
    slot.rankTag = makeNode();
    slot.rankLabel = { string: '', node: makeNode() };

    slot.render(null, {}, 1, true, BOOT_KEY);
    assert.deepEqual([iconNode.scale.x, iconNode.scale.y, iconNode.scale.z], [0.79, 0.79, 1]);

    // 槽位复用：换成普通装备必须恢复统一缩放，不能留着上一件的 0.79。
    slot.render(null, {}, 1, true, '图标_装备_帽子6');
    assert.deepEqual([iconNode.scale.x, iconNode.scale.y, iconNode.scale.z], [0.9, 0.9, 1]);

    slot.render(null, null, 0, false, '');
    assert.deepEqual([iconNode.scale.x, iconNode.scale.y], [0.9, 0.9]);
    assert.equal(slot.rankTag.active, false, '空位必须隐藏左上角阶数牌');
});

test('RoleEquipSlot.render 按 rank 写左上角阶数牌：有装备且 rank>0 显示“N阶”，空位 / rank=0 隐藏', () => {
    const { exports, unresolved } = loadTsModule<{ RoleEquipSlot: new () => any }>(
        'assets/script/app/role/RoleEquipSlot.ts',
        {
            modules: {
                cc: ccStub({ CCInteger: class {} }),
                '/EventMgr': { EventMgr: { instance: { emit() {} } } },
                '/RedDot': { RedDot: class {} },
                '/RoleEvents': { RoleEvent: { Intent: 'intent' }, RoleIntent: { EquipPart: 'equip', Socket: 'socket' } },
                '/RoleTexts': { ROLE_TEXTS: { equipRank: (rank: number) => `${rank}阶` } },
                '/RoleTypes': { ROLE_EQUIP_ICON_SCALE, roleEquipIconScale },
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleEquipSlot 的全部依赖');

    const makeNode = () => ({ active: true, setScale() {} });
    const slot = new exports.RoleEquipSlot();
    slot.iconSprite = { spriteFrame: null, node: makeNode() };
    slot.frameSprite = { spriteFrame: null, node: makeNode() };
    slot.levelLabel = { string: '', node: makeNode() };
    const rankTag = makeNode();
    slot.rankTag = rankTag;
    slot.rankLabel = { string: '', node: makeNode() };

    slot.render(null, {}, 3, true, '', 2);
    assert.equal(slot.rankLabel.string, '2阶');
    assert.equal(rankTag.active, true);

    slot.render(null, {}, 0, true, '', 0);
    assert.equal(slot.rankLabel.string, '');
    assert.equal(rankTag.active, false, 'rank=0 不显示阶数牌');

    slot.render(null, null, 0, false, '', 5);
    assert.equal(rankTag.active, false, '空位即使带 rank 也不显示阶数牌');
});