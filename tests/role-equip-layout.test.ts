/**
 * 角色页「格子里那张图必须落在格子里」的几何守卫（纯读 prefab JSON，零 `cc`，规则 78）。
 *
 * ## 为什么要有这条
 *
 * 2026-09-28 山猫截图「背包排版 放到框中」：`Equip1..6/com_goods` 下后来补的
 * `QualityFrame` / `Icon` / `LevelLabel` 三个节点，是**按「父锚点 = 中心 (0.5,0.5)」的假设**
 * 写的（照抄 `RoleBagItem`，那里的根确实是 anchor(0.5,0.5)），
 * 但 `com_goods` 的实际锚点是 **(0,1)（左上角）** ⇒ 三个节点全部向左上偏出半盒。
 *
 * 这一类故障的特征是**完全静默**：不报错、不 warn、单测一条不红，
 * 只有端到端探针按「世界矩形是否完全包含」量才看得见（当时 6 格 × 3 项 = 18 条 FAIL）。
 *
 * 另一半根因是 `cc.Sprite._sizeMode` 默认 **TRIMMED(1)**：赋值 spriteFrame 时引擎会
 * `setContentSize(帧.原始尺寸)`，把 prefab 里声明的 100×100 改写成贴图的原始尺寸
 * （品质框 `frame/common_img_pzk_01` 实测 122×125、装备图标 79×80 ~ 94×98 各不相同）
 * ⇒ 框捅出格子、图标大小参差不齐。**必须 `sizeMode = CUSTOM(0)`**。
 *
 * ## 本文件锁什么
 *
 * 1. `Equip1..6/com_goods` 的框/图标锚点口径与父节点一致（父 (0,1) ⇒ 子也 (0,1)）；
 * 2. 渲染盒（按锚点 + lpos + contentSize 算）完全落在 `com_goods` 的盒内；
 * 3. 框 / 图标的 `cc.Sprite.sizeMode === 0`（CUSTOM），否则运行时会被贴图尺寸顶开；
 * 4. 层级序：图标在等级文字之前（文字压在图标上，反了会被盖住）；
 * 5. `RoleBagItem/QualityFrame` 同样不能是 TRIMMED（背包列表共用同一套品质框）；
 * 6. 等级文字贴**右下**（`anchor(1,0)` + `lpos(87,-87)`，距 96 品质框右/底各 9px）；
 *    2026-12-23 蓝湖「角色界面」效果稿改版：装备格整体 100→96、品质框/图标同步 96，
 *    左上角新增阶数牌 `RankTag`（46×27，`label.png`），槽底新增宝石托板 `GemPlate`（96×41，`frame_02.png`）。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { assetDirPaths, assetPath } from './helpers/asset-paths';
import {
    ROLE_EQUIP_ICON_SAFE_BOX,
    ROLE_EQUIP_ICON_SCALE,
    ROLE_GEM_SOCKET_COUNT,
} from '../assets/script/app/role/RoleTypes';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, '..');

type Obj = Record<string, any>;

const load = (rel: string): Obj[] => JSON.parse(readFileSync(join(PROJECT, rel), 'utf8')) as Obj[];

/** 解 `{__id__: n}` 引用。 */
const res = (arr: Obj[], v: any): Obj | null =>
    v && typeof v === 'object' && '__id__' in v ? arr[v.__id__] ?? null : (v ?? null);

const compOf = (arr: Obj[], node: Obj, type: string): Obj | null =>
    (node._components ?? []).map((c: any) => res(arr, c)).find((c: Obj | null) => c?.__type__ === type) ?? null;

const ui = (arr: Obj[], node: Obj) => compOf(arr, node, 'cc.UITransform');
const sprite = (arr: Obj[], node: Obj) => compOf(arr, node, 'cc.Sprite');

/** 按名字找节点（在本文件作用域内唯一即可）。 */
function findNode(arr: Obj[], root: Obj, name: string): Obj | null {
    if (root._name === name) return root;
    for (const c of root._children ?? []) {
        const n = res(arr, c);
        if (!n) continue;
        const hit = findNode(arr, n, name);
        if (hit) return hit;
    }
    return null;
}

/**
 * 取「父局部坐标系」下的盒子：父锚点即原点，x 向右、y 向上。
 *
 * ⚠️ `self = true` 时不计 `_lpos`（量的是「这个节点自己的矩形」，用来当容器盒）；
 *    子节点必须计 `_lpos`，因为 `_lpos` 就是它相对父锚点的偏移。
 */
function box(arr: Obj[], node: Obj, self = false): { l: number; r: number; b: number; t: number } {
    const t = ui(arr, node)!;
    const w = t._contentSize.width as number;
    const h = t._contentSize.height as number;
    const ax = t._anchorPoint.x as number;
    const ay = t._anchorPoint.y as number;
    const x = self ? 0 : (node._lpos.x as number);
    const y = self ? 0 : (node._lpos.y as number);
    return { l: x - ax * w, r: x + (1 - ax) * w, b: y - ay * h, t: y + (1 - ay) * h };
}

const inside = (a: { l: number; r: number; b: number; t: number }, b: { l: number; r: number; b: number; t: number }) =>
    a.l >= b.l - 0.01 && a.r <= b.r + 0.01 && a.b >= b.b - 0.01 && a.t <= b.t + 0.01;

const ROLE = assetPath('ui/Role/Role.prefab');
const BAG_ITEM = assetPath('ui/Role/RoleBagItem.prefab');

const SLOTS = [1, 2, 3, 4, 5, 6];

/** 取出第 i 格的 `com_goods` 及其三个子节点。 */
function slotParts(arr: Obj[], root: Obj, i: number) {
    const slot = findNode(arr, root, `Equip${i}`)!;
    const goods = findNode(arr, slot, 'com_goods')!;
    return {
        slot,
        goods,
        frame: findNode(arr, goods, 'QualityFrame')!,
        icon: findNode(arr, goods, 'Icon')!,
        level: findNode(arr, goods, 'LevelLabel')!,
    };
}

test('★ 装备栏 6 格的框/图标/等级文字都在 com_goods 盒内（父锚点是 (0,1)，子节点必须同口径）', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { slot, goods, frame, icon, level } = slotParts(arr, root, i);
        const script = compOf(arr, slot, '0e636EzLmhPoYjbNF9sSnqJ');
        assert.ok(script, `Equip${i} 缺少 RoleEquipSlot`);
        assert.equal(script.partId, i);
        assert.equal(res(arr, script.goodsButton), compOf(arr, goods, 'cc.Button'));
        assert.equal(res(arr, script.frameSprite), sprite(arr, frame));
        assert.equal(res(arr, script.iconSprite), sprite(arr, icon));
        assert.equal(res(arr, script.levelLabel), compOf(arr, level, 'cc.Label'));

        const rankTag = findNode(arr, goods, 'RankTag');
        assert.ok(rankTag, `Equip${i} 缺少 RankTag 阶数牌`);
        assert.equal(res(arr, script.rankTag), rankTag, `Equip${i} 的 rankTag 必须绑定到 com_goods/RankTag`);
        assert.equal(res(arr, script.rankLabel), compOf(arr, findNode(arr, rankTag!, 'RankLabel')!, 'cc.Label'),
            `Equip${i} 的 rankLabel 必须绑定到 RankTag/RankLabel 的 Label`);

        const gemGroup = findNode(arr, slot, '组件_宝石')!;
        assert.equal(res(arr, script.gemGroup), gemGroup);
        assert.equal(script.gemButtons.length, ROLE_GEM_SOCKET_COUNT);
        assert.equal(script.gemSprites.length, ROLE_GEM_SOCKET_COUNT);
        assert.ok(script.emptyGemFrame.__uuid__);
        for (let order = 1; order <= ROLE_GEM_SOCKET_COUNT; order++) {
            const hole = findNode(arr, gemGroup, `com${order}`)!;
            const button = compOf(arr, hole, 'cc.Button')!;
            const gemIcon = sprite(arr, findNode(arr, hole, 'n0')!)!;
            assert.equal(res(arr, script.gemButtons[order - 1]), button);
            assert.equal(res(arr, script.gemSprites[order - 1]), gemIcon);
            assert.equal(button._transition, 0);
            assert.equal(button._target, null);
            assert.deepEqual(script.emptyGemFrame, gemIcon._spriteFrame);
        }

        const g = box(arr, goods, true);   // 容器自身的盒：不计 _lpos
        assert.deepEqual(
            [ui(arr, goods)!._anchorPoint.x, ui(arr, goods)!._anchorPoint.y],
            [0, 1],
            `Equip${i}/com_goods 锚点应为 (0,1)`,
        );
        // 旧 prefab 是 100 画布 × 0.96 = 96 视觉；缩成 96 节点后缩放必须归 1，
        // 否则视觉只剩 92.16：比 96 宽的宝石托板窄、阶数牌/等级/图标整体缩小错位（看起来重叠）。
        const goodsScale = goods._lscale as { x: number; y: number };
        assert.deepEqual([goodsScale.x, goodsScale.y], [1, 1], `Equip${i}/com_goods 缩放必须为 1（不能保留旧的 0.96）`);
        for (const [label, node] of [['品质框', frame], ['图标', icon], ['等级文字', level], ['阶数牌', findNode(arr, goods, 'RankTag')!]] as const) {
            const b = box(arr, node);
            assert.ok(inside(b, g), `Equip${i} ${label} 溢出格子：${JSON.stringify(b)} 不在 ${JSON.stringify(g)} 内`);
        }

        // 槽底宝石托板：96×41、anchor(0,1)、lpos(0,-81)，且是首子节点（画在 SlotBg 之下）。
        const gemPlate = findNode(arr, slot, 'GemPlate');
        assert.ok(gemPlate, `Equip${i} 缺少 GemPlate 宝石托板`);
        const plateTf = ui(arr, gemPlate!)!;
        assert.deepEqual([plateTf._contentSize.width, plateTf._contentSize.height], [96, 41], `Equip${i} 宝石托板尺寸`);
        assert.deepEqual([gemPlate!._lpos.x, gemPlate!._lpos.y], [0, -81], `Equip${i} 宝石托板位置`);
        assert.equal((slot._children as any[])[0].__id__, arr.indexOf(gemPlate!), `Equip${i} GemPlate 必须是首子节点`);
    }
});

test('★ 品质框锚点与父同口径 (0,1) + lpos (0,0)：写成 (0.5,0.5) 会整体偏出半盒', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { frame } = slotParts(arr, root, i);
        const t = ui(arr, frame)!;
        assert.deepEqual([t._anchorPoint.x, t._anchorPoint.y], [0, 1], `Equip${i} 品质框锚点`);
        assert.deepEqual([frame._lpos.x, frame._lpos.y], [0, 0], `Equip${i} 品质框 lpos`);
        assert.deepEqual([t._contentSize.width, t._contentSize.height], [96, 96], `Equip${i} 品质框尺寸`);
    }
});

test('★ 图标锚点必须居中 (0.5,0.5) + lpos (48,-48)：缩放在锚点上做，写 (0,1) 会往左上缩', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { goods, icon } = slotParts(arr, root, i);
        const t = ui(arr, icon)!;
        assert.deepEqual([t._anchorPoint.x, t._anchorPoint.y], [0.5, 0.5], `Equip${i} 图标锚点必须居中`);
        // 96×96 的图标以 (48,-48) 落在 96×96、anchor(0,1) 的 com_goods 中心 ⇒ 视觉与旧的 (0,0) 完全等价。
        assert.deepEqual([icon._lpos.x, icon._lpos.y], [48, -48], `Equip${i} 图标 lpos`);
        assert.deepEqual([t._contentSize.width, t._contentSize.height], [96, 96], `Equip${i} 图标尺寸`);

        // 容器仍保持 (0,1)：只有图标的锚点变了，别顺手把 com_goods 也改成居中。
        assert.deepEqual([ui(arr, goods)!._anchorPoint.x, ui(arr, goods)!._anchorPoint.y], [0, 1], `Equip${i}/com_goods 锚点`);
    }
});

test('★ 框/图标的 Sprite.sizeMode 必须是 CUSTOM(0) —— TRIMMED 会被贴图原尺寸顶开格子', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { frame, icon } = slotParts(arr, root, i);
        for (const [label, node] of [['品质框', frame], ['图标', icon]] as const) {
            const sp = sprite(arr, node);
            assert.ok(sp, `Equip${i} ${label} 应有 cc.Sprite`);
            assert.equal(sp!._sizeMode, 0, `Equip${i} ${label} 的 sizeMode 必须为 CUSTOM(0)`);
        }
    }
});

test('★ 等级文字贴右下（蓝湖 96 品质框：anchor(1,0) + lpos(87,-87)，距右/底各 9px）', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { goods, level } = slotParts(arr, root, i);
        const t = ui(arr, level)!;
        // 蓝湖效果稿：等级「Lv.1」bbox (86,296,32,15)，装备格左上 (31,224) ⇒ 相对格子贴右下角留出 9px。
        assert.deepEqual([t._anchorPoint.x, t._anchorPoint.y], [1, 0], `Equip${i} 等级文字锚点应为右下 (1,0)`);
        assert.deepEqual([level._lpos.x, level._lpos.y], [87, -87], `Equip${i} 等级文字 lpos`);

        // 用「渲染盒」再钉一遍 —— anchor 在右下 ⇒ 右/底两条边由锚点定住。
        const b = box(arr, level);
        const g = box(arr, goods, true);
        assert.ok(Math.abs(b.r - (g.r - 9)) <= 0.01, `Equip${i} 等级文字右边缘应距框右 9，实际 ${(g.r - b.r).toFixed(2)}`);
        assert.ok(Math.abs(b.b - (g.b + 9)) <= 0.01, `Equip${i} 等级文字底边应距框底 9，实际 ${(b.b - g.b).toFixed(2)}`);
    }
});

test('★ 阶数牌 RankTag：46×27 贴 com_goods 左上，文字“1阶”深棕 #732c00', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { goods } = slotParts(arr, root, i);
        const rankTag = findNode(arr, goods, 'RankTag')!;
        const tf = ui(arr, rankTag)!;
        assert.deepEqual([tf._contentSize.width, tf._contentSize.height], [46, 27], `Equip${i} 阶数牌尺寸`);
        assert.deepEqual([tf._anchorPoint.x, tf._anchorPoint.y], [0, 1], `Equip${i} 阶数牌锚点`);
        assert.deepEqual([rankTag._lpos.x, rankTag._lpos.y], [1, 0], `Equip${i} 阶数牌位置`);
        const label = findNode(arr, rankTag, 'RankLabel')!;
        const comp = compOf(arr, label, 'cc.Label')!;
        assert.equal(comp._string, '1阶');
        assert.deepEqual([comp._color.r, comp._color.g, comp._color.b], [115, 44, 0], `Equip${i} 阶数牌文字色应为 #732c00`);
    }
});

test('层级序：图标在等级文字之前（文字压在图标上，反了会被盖住）', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { goods } = slotParts(arr, root, i);
        const names = (goods._children ?? []).map((c: any) => res(arr, c)?._name);
        assert.ok(
            names.indexOf('Icon') < names.indexOf('LevelLabel'),
            `Equip${i} 的 com_goods 子节点顺序应为 …Icon…LevelLabel，实际 ${JSON.stringify(names)}`,
        );
    }
});

test('★ 装备图标缩放统一 0.9：6 格 Icon._lscale 一致（§199；单图覆盖在 RoleEquipSlot.render 按 iconKey 写，§225）', () => {
    const arr = load(ROLE);
    const root = res(arr, arr[0].data)!;
    for (const i of SLOTS) {
        const { icon } = slotParts(arr, root, i);
        assert.equal(ROLE_EQUIP_ICON_SCALE, 0.9);
        assert.deepEqual(
            [icon._lscale.x, icon._lscale.y],
            [ROLE_EQUIP_ICON_SCALE, ROLE_EQUIP_ICON_SCALE],
            `Equip${i} 图标缩放应为 ${ROLE_EQUIP_ICON_SCALE}`,
        );

        // 渲染后的可见边长（96 画布 × 缩放 = 86.4）必须落在角色框内可用区 92 以内。
        const t = ui(arr, icon)!;
        const visible = Math.max(t._contentSize.width, t._contentSize.height)
            * Math.max(icon._lscale.x, icon._lscale.y);
        assert.ok(
            visible <= ROLE_EQUIP_ICON_SAFE_BOX,
            `Equip${i} 图标可见边长 ${visible.toFixed(1)} 超过框内可用区 ${ROLE_EQUIP_ICON_SAFE_BOX}`,
        );
    }
});

test('★ 全部装备图标都在框内：任何一张的内容边长 ×0.9 都 ≤ 框内可用区（超了就得单独降）', () => {
    const dirs = assetDirPaths('icons/equip');
    assert.ok(dirs.length > 0, '找不到图标目录');
    const worst: { name: string; size: number }[] = [];
    for (const dir of dirs) {
        for (const file of readdirSync(dir)) {
            if (!file.endsWith('.png.meta')) continue;
            const meta = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Obj;
            const frames = Object.values(meta.subMetas ?? {}) as Obj[];
            const data = frames.map(f => f.userData ?? {}).find(u => typeof u.width === 'number');
            if (!data) continue;
            worst.push({ name: file, size: Math.max(data.width as number, data.height as number) });
        }
    }
    assert.ok(worst.length >= 50, `装备图标应有 50+ 张，实际读到 ${worst.length} 张`);

    worst.sort((a, b) => b.size - a.size);
    const top = worst[0];
    const visible = top.size * ROLE_EQUIP_ICON_SCALE;
    assert.ok(
        visible <= ROLE_EQUIP_ICON_SAFE_BOX,
        `最大的一张 ${top.name} 内容 ${top.size} × ${ROLE_EQUIP_ICON_SCALE} = ${visible.toFixed(1)} 超过框内可用区 `
        + `${ROLE_EQUIP_ICON_SAFE_BOX}：这张要单独降到 ${(ROLE_EQUIP_ICON_SAFE_BOX / top.size).toFixed(3)} 以下`,
    );
});

test('背包列表项 RoleBagItem/QualityFrame 也必须是 CUSTOM（全项目不得再有 TRIMMED 的框/图标）', () => {
    const arr = load(BAG_ITEM);
    const root = res(arr, arr[0].data)!;
    const frame = findNode(arr, root, 'QualityFrame')!;
    assert.equal(sprite(arr, frame)!._sizeMode, 0);
    const icon = findNode(arr, root, 'Icon')!;
    assert.equal(sprite(arr, icon)!._sizeMode, 0);
});
