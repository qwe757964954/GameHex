/**
 * 装备背包「推荐箭头」的口径与结构守卫（零 `cc`）。
 *
 * 老端 `TabRoleEquip.render`：
 *   `item.tm("com_rd_up").visible = voEquipItem.GetRatiyRd() == 1`
 *   —— 已穿戴的不显示；同部位穿戴装备的攻击力（`equipLevel.attack + equipRank.attack`）
 *   低于本装备才显示。
 *
 * 纯函数钉判定口径；prefab 守卫钉 `RoleBagItem` 的 UpMark 节点与脚本绑定，
 * 避免节点漏挂 / 贴图换错时静默不显示。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { assetPath } from './helpers/asset-paths';
import {
    equipLevelAttackOf,
    equipPartIdOf,
    equipRankAttackOf,
    equipUpMark,
} from '../assets/script/app/role/RoleTable';

const attack = (uniqueId: number, value: number) => ({ uniqueId, attack: value });

test('推荐箭头：空部位推荐；同 id 不推荐；攻击力更高才推荐', () => {
    assert.equal(equipUpMark(attack(100, 50), null), true, '空部位换上一定不亏');
    assert.equal(equipUpMark(attack(100, 1), attack(100, 999)), false, '就是身上这件，绝不推荐');
    assert.equal(equipUpMark(attack(200, 51), attack(100, 50)), true);
    assert.equal(equipUpMark(attack(200, 50), attack(100, 50)), false, '相等不推荐（老端用 <）');
    assert.equal(equipUpMark(attack(200, 10), attack(100, 50)), false);
});

test('部位号：CmdEquipItem.baseId 优先，越界 / 缺失退 equip.equipType，都无效 = 0', () => {
    assert.equal(equipPartIdOf({ baseId: 5 }, 1), 5);
    assert.equal(equipPartIdOf({ baseId: 0 }, 3), 3);
    assert.equal(equipPartIdOf({ baseId: 7 }, 2), 2);
    assert.equal(equipPartIdOf({}, 4), 4);
    assert.equal(equipPartIdOf({ baseId: 9 }, 0), 0);
    assert.equal(equipPartIdOf(null, 9), 0);
});

test('equipRank 攻击：按 [rank, qualityLevel] 取；缺行退 qualityLevel-1；查不到 = 0', () => {
    const rows = [
        { rank: 6, qualityLevel: 4, attack: 100 },
        { rank: 6, qualityLevel: 3, attack: 80 },
        { rank: 1, qualityLevel: 4, attack: 9 },
    ];
    assert.equal(equipRankAttackOf(rows, 6, 4), 100);
    assert.equal(equipRankAttackOf(rows, 6, 3), 80);
    assert.equal(equipRankAttackOf(rows, 6, 2), 0, '降档只退一级：qualityLevel 2 没有行');
    assert.equal(equipRankAttackOf([{ rank: 6, qualityLevel: 3, attack: 80 }], 6, 4), 80,
        '当前档缺失时退 qualityLevel-1');
    assert.equal(equipRankAttackOf(rows, 2, 4), 0, 'rank 不匹配不得串行');
    assert.equal(equipRankAttackOf([null, { rank: 6 }, { rank: 6, qualityLevel: 0, attack: 1 }], 6, 4), 0,
        '脏行跳过，不崩');
});

test('equipLevel 攻击：按强化等级取；缺行 / 0 级 = 0', () => {
    const rows = [
        { equipLevel: 1, attack: 10 },
        { equipLevel: 12, attack: 34 },
    ];
    assert.equal(equipLevelAttackOf(rows, 12), 34);
    assert.equal(equipLevelAttackOf(rows, 2), 0);
    assert.equal(equipLevelAttackOf(rows, 0), 0);
    assert.equal(equipLevelAttackOf([null, { equipLevel: 12 }], 12), 0, '缺 attack 按 0 处理');
});

type Obj = Record<string, any>;

const PREFAB = assetPath('ui/Role/RoleBagItem.prefab');
const ARROW_META = assetPath('image/role/role_bag_up_mark.png.meta');
const load = (): Obj[] => JSON.parse(readFileSync(PREFAB, 'utf8')) as Obj[];
const res = (arr: Obj[], value: any): Obj | null =>
    value && typeof value === 'object' && '__id__' in value ? arr[value.__id__] ?? null : (value ?? null);

function findByName(arr: Obj[], root: Obj, name: string): Obj | null {
    if (root._name === name) return root;
    for (const child of root._children ?? []) {
        const node = res(arr, child);
        const hit = node ? findByName(arr, node, name) : null;
        if (hit) return hit;
    }
    return null;
}

test('★ RoleBagItem 的 UpMark 用绿色推荐箭头、默认隐藏且脚本已绑定', () => {
    const arr = load();
    const root = res(arr, arr[0].data);
    assert.ok(root, 'RoleBagItem.prefab 根节点缺失');

    const upMark = findByName(arr, root!, 'UpMark');
    assert.ok(upMark, 'UpMark 节点缺失 —— 推荐箭头会静默不显示');
    assert.equal(upMark!._active, false, 'UpMark 必须默认隐藏，由 RoleBagItem.render 无条件写');

    const sprite = (upMark!._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component?.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'UpMark 缺 cc.Sprite');
    const arrowUuid = JSON.parse(readFileSync(ARROW_META, 'utf8')).subMetas.f9941.uuid as string;
    assert.equal(sprite!._spriteFrame.__uuid__, arrowUuid, 'UpMark 应使用蓝湖切图 jiantou_01（role_bag_up_mark）的 SpriteFrame');
    const transform = (upMark!._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component?.__type__ === 'cc.UITransform');
    assert.ok(transform, 'UpMark 缺 cc.UITransform');
    assert.deepEqual(
        [transform!._contentSize.width, transform!._contentSize.height],
        [34, 36],
        'UpMark 尺寸应为设计稿 34×36（贴格子右上角）',
    );

    const script = (root!._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component && 'upMark' in component);
    assert.ok(script, 'RoleBagItem 脚本组件缺 upMark 字段');
    assert.equal(script!.upMark.__id__, arr.indexOf(upMark!), '脚本 upMark 未指向 UpMark 节点');
});

const TAG_META = assetPath('image/common/ui/panel/chip_cream.png.meta');

/** 节点在 RoleBagItem 根（113×113 居中锚点）坐标系下的渲染盒。 */
function rectOf(arr: Obj[], node: Obj) {
    const ui = (node._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component?.__type__ === 'cc.UITransform')!;
    const w = ui._contentSize.width as number;
    const h = ui._contentSize.height as number;
    const ax = ui._anchorPoint.x as number;
    const ay = ui._anchorPoint.y as number;
    const x = node._lpos.x as number;
    const y = node._lpos.y as number;
    return { l: x - ax * w, r: x + (1 - ax) * w, b: y - ay * h, t: y + (1 - ay) * h, w, h, ax, ay, x, y };
}

const overlap = (a: ReturnType<typeof rectOf>, b: ReturnType<typeof rectOf>) =>
    a.l < b.r && a.r > b.l && a.b < b.t && a.t > b.b;

test('★ 已装备：头像徽标在格底左、RankLabel 在格底右不重叠；「装备中」横条贴顶中且脚本已绑定', () => {
    const arr = load();
    const root = res(arr, arr[0].data)!;
    const equipped = findByName(arr, root, 'Equipped')!;
    const avatar = findByName(arr, equipped, 'Avatar')!;
    const rank = findByName(arr, root, 'RankLabel')!;
    const tag = findByName(arr, root, 'EquippedTag')!;
    assert.ok(equipped && avatar && rank, 'Equipped / Avatar / RankLabel 节点缺失');
    assert.ok(tag, 'EquippedTag 节点缺失 —— 已穿戴装备会看不到「装备中」');

    // 蓝湖效果稿：frame_xtx 38×38 @ 格子左上偏移 (7,68) ⇒ 113 居中锚点下 (-49.5,-11.5) anchor(0,1)。
    const eq = rectOf(arr, equipped!);
    assert.deepEqual([eq.w, eq.h, eq.ax, eq.ay, eq.x, eq.y], [38, 38, 0, 1, -49.5, -11.5], 'Equipped 头像徽标几何');
    const av = rectOf(arr, avatar!);
    assert.deepEqual([av.w, av.h, av.ax, av.ay], [34, 34, 0.5, 0.5], 'Avatar 34×34 居中锚点');
    // Avatar 挂在 Equipped（anchor(0,1)）下，局部坐标要叠加 Equipped 的 lpos 再和徽标盒比较。
    assert.ok(
        av.l + eq.x >= eq.l && av.r + eq.x <= eq.r && av.b + eq.y >= eq.b && av.t + eq.y <= eq.t,
        'Avatar 应落在 Equipped 框内',
    );

    // RankLabel 移到格底右（anchor(1,0) 贴 (52.5,-52.5)），不得再压住底左的已装备头像。
    const rk = rectOf(arr, rank!);
    assert.deepEqual([rk.ax, rk.ay, rk.x, rk.y], [1, 0, 52.5, -52.5], 'RankLabel 应贴格底右');
    assert.equal(overlap(eq, rk), false, `「1阶」与已装备头像重叠：${JSON.stringify(rk)} vs ${JSON.stringify(eq)}`);

    // 「装备中」横条：复用公共 chip_cream（72×25 贴顶中、默认隐藏），文字由子节点 Label 承载。
    assert.equal(tag!._active, false, 'EquippedTag 必须默认隐藏');
    const tg = rectOf(arr, tag!);
    assert.deepEqual([tg.w, tg.h, tg.ax, tg.ay, tg.x, tg.y], [72, 25, 0.5, 1, 0, 52], 'EquippedTag 几何');
    assert.equal(overlap(tg, eq), false, '「装备中」横条不得与头像徽标重叠');
    assert.equal(overlap(tg, rk), false, '「装备中」横条不得与 RankLabel 重叠');
    const sprite = (tag!._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component?.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'EquippedTag 缺 cc.Sprite');
    const tagUuid = JSON.parse(readFileSync(TAG_META, 'utf8')).subMetas.f9941.uuid as string;
    assert.equal(sprite!._spriteFrame.__uuid__, tagUuid, 'EquippedTag 应复用公共 chip_cream');
    const tagLabel = (tag!._children ?? [])
        .map((entry: any) => res(arr, entry))
        .flatMap((child: Obj | null) => (child?._components ?? []).map((entry: any) => res(arr, entry)))
        .find((component: Obj | null) => component?.__type__ === 'cc.Label');
    assert.ok(tagLabel, 'EquippedTag 缺子节点 Label');
    assert.equal(tagLabel!._string, '装备中', 'EquippedTag 文字应为「装备中」');

    const script = (root!._components ?? [])
        .map((entry: any) => res(arr, entry))
        .find((component: Obj | null) => component && 'equippedTag' in component);
    assert.ok(script, 'RoleBagItem 脚本组件缺 equippedTag 字段');
    assert.equal(script!.equippedTag.__id__, arr.indexOf(tag!), '脚本 equippedTag 未指向 EquippedTag');
    assert.equal(script!.equipped.__id__, arr.indexOf(equipped!), '脚本 equipped 仍指向头像徽标 Equipped');
});
