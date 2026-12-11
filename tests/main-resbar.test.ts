import { applyInstanceOverrides } from './helpers/prefab-overrides';
/**
 * 主界面顶部「资源栏」的单测。
 *
 * 覆盖三个**会静默失效**的点（都是本项目踩过的同一类坑）：
 *
 *   ① **图标白名单与磁盘不同步** —— `RES_BAR_ICON_ART` 里写了个目录里没有的名字，
 *      `resources.load` 只打一条 warn、界面留白，不报错。所以这里把白名单逐个对到
 *      assetPath(`<ArtPaths.RESBAR_ART_ROOT>/<名>.png`)。
 *   ② **满级时经验条变 `Infinity`** —— 老端口径是 `exp / level[lv+1].exp`，满级取不到
 *      下一级 → 0，而 `Sprite.fillRange = Infinity` 的表现不定（可能整条铺满）。
 *   ③ **prefab 掉绑定** —— 脚本引用存的是脚本资产 uuid 派生的 cid，prefab 被回滚 /
 *      重新序列化时引用会变 `null`，运行时只表现为「资源栏一直占位」。
 *      这里直接读 prefab JSON 复核结构、`_layer` 与每个 `@property` 的指向。
 *
 * 只 import 零引擎依赖的模块：`MainResBarTypes` 的依赖链（`net/RequestGuard`）
 * 自身没有任何 import，所以能在 Node 里直接跑。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
    RESBAR_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    artKey,
    spriteFramePath,
} from '../assets/script/app/ArtPaths';
import { formatResourceAmount } from '../assets/script/core/math/CompactNumber';
import {
    buildResBarView,
    computeExpRatio,
    formatResBarAmountText,
    formatResValue,
    RES_BAR_ICON_ART,
    RES_BAR_KEYS,
    type ResBarRoleRow,
} from '../assets/script/app/main/MainResBarTypes';
import { assetPath } from './helpers/asset-paths';

const RESOURCES = 'assets/resources';
// ⚠️ 2026-09-24：资源栏已从 `ArenaRoot.prefab`（主界面外壳）**搬到 `ArenaRoot.prefab`（竞技页）**。
//    口径变化：它是「竞技页自己的常驻 HUD」，随 ArenaRoot 一起 instantiate / destroy
//    （切到角色页就收起来），不再挂在外壳上。读 prefab 的路径随之改到 ArenaRoot。
const HUD_PREFAB = assetPath('ui/main/ArenaRoot.prefab');
// ⚠️ 2026-09-29：货币三格**不再内联在 ArenaRoot 里**，而是 `common/ResBar.prefab` 的
//    嵌套 prefab 实例（宿主只存 `PrefabInfo.asset.__uuid__` + `cc.PrefabInstance`）。
//    好处：改公共件穿透所有宿主（HUD / 商城 / 天赋页）。代价：宿主文件里**看不到** `Res0/1/2`
//    ⇒ 想断言几何只能「实例位置（本文件守） ⊕ 公共件内部相对坐标（militia-talent-ui.test.ts 守）」。
const COMMON_RESBAR = assetPath('ui/common/ResBar.prefab');
const COMMON_RESBAR_UUID = (JSON.parse(readFileSync(`${COMMON_RESBAR}.meta`, 'utf8')) as { uuid: string }).uuid;

/** `level.json` 的形状（`{level, exp}`，`exp` = 从该级升到下一级所需）。 */
const LEVEL_ROWS = [{ level: 1, exp: 0 }, { level: 2, exp: 5 }, { level: 3, exp: 10 }];

// ── 数据层 ────────────────────────────────────────────────────────────

test('formatResValue：体力走「当前/上限」，负数归零但上限保持原值', () => {
    assert.equal(formatResValue({ end: 30, endMax: 120 }, 'end'), '30/120');
    // 老端 `Math.max(vo.GetEnd(), 0)` —— 体力可以被消耗到负，显示归零、上限不动
    assert.equal(formatResValue({ end: -5, endMax: 120 }, 'end'), '0/120');
    // 缓存 JSON 往返后 sint32 也会变字符串，两条路都得走通
    assert.equal(formatResValue({ end: '7', endMax: '9' }, 'end'), '7/9');
    // 缺字段 → 0，不要变成 "undefined/undefined"
    assert.equal(formatResValue({}, 'end'), '0/0');
});

test('formatResValue：gold/gem 是 string 字段，显示前走工程大数换算（万以下原样）', () => {
    // 2026-11-25：顶栏银币出现 122328065 占满读数区 —— 资源数值统一走
    // `core/math/CompactNumber`（与老端资源栏 `BigNum.shortNum` 的 K/M/B/T 阶梯同源）。
    assert.equal(formatResValue({ gold: '122328065' }, 'gold'), '122.3M');
    assert.equal(formatResValue({ gem: '20' }, 'gem'), '20');
    assert.equal(formatResValue({ gold: '9999' }, 'gold'), '9999', '一万以下不缩写（避免 1 万以下也变成 9K）');
    assert.equal(formatResValue({ gold: '10000' }, 'gold'), '10K');
    assert.equal(formatResValue({ gold: '12345' }, 'gold'), '12.3K', '一位小数，1900000 这类值不许被截成 1M');
    // 超过 2^53 的十进制串也要有确定输出：先归一成数量级，再缩写（精度按显示需要取舍）
    assert.equal(formatResValue({ gold: '1234567890123456' }, 'gold'), '1234.5T');
    // 服务端给空串时显示 0，而不是留一片空白；脏串原样显示，不硬算成 0
    assert.equal(formatResValue({ gold: '' }, 'gold'), '0');
    assert.equal(formatResValue({ gold: 'oops' }, 'gold'), 'oops');
    // 没登记的资源键 / 没拿到角色行 → 空串（视图层据此保留空图标）
    assert.equal(formatResValue({ gold: '1' }, 'nope'), '');
    assert.equal(formatResValue(null, 'gold'), '');
    assert.equal(formatResValue(undefined, 'end'), '');
});

test('formatResourceAmount：1 万起 K/M/B/T 一位小数向下取整，档位阈值不串', () => {
    assert.equal(formatResourceAmount(0), '0');
    assert.equal(formatResourceAmount(9999), '9999', '一万以下原样（不提前缩成 9.9K）');
    assert.equal(formatResourceAmount(10000), '10K');
    assert.equal(formatResourceAmount(12345), '12.3K');
    assert.equal(formatResourceAmount(999999), '999.9K');
    assert.equal(formatResourceAmount(1000000), '1M');
    assert.equal(formatResourceAmount(1900000), '1.9M', '整数截断会把 1.9M 写成 1M，货币读数不接受');
    assert.equal(formatResourceAmount(9999999), '9.9M');
    assert.equal(formatResourceAmount(1e9), '1B');
    assert.equal(formatResourceAmount(1.5e12), '1.5T');
    assert.equal(formatResourceAmount(Number.NaN), '0');
    assert.equal(formatResourceAmount(-12), '0', '货币读数不显示负数');
});

test('formatResBarAmountText：体力只拼「当前/上限」，银币等走 K/M/B/T', () => {
    assert.equal(formatResBarAmountText('gold', 122328065), '122.3M');
    assert.equal(formatResBarAmountText('coin', 1175), '1175');
    assert.equal(formatResBarAmountText('gold', 1900000), '1.9M', '货币读数不能被整数档吃掉一位有效数字');
    assert.equal(formatResBarAmountText('end', 1175, 30), '1175/30', '体力不缩写，超出上限也照实显示');
    assert.equal(formatResBarAmountText('end', Number.NaN, 30), '0/30');
});

test('computeExpRatio：取「下一级」那一行；满级 / 上限<=0 / 缺表一律 0', () => {
    assert.equal(computeExpRatio(1, 0, LEVEL_ROWS), 0);
    assert.equal(computeExpRatio(1, 3, LEVEL_ROWS), 0.6);
    assert.equal(computeExpRatio(1, 5, LEVEL_ROWS), 1);
    // 越界的经验值要收紧到 1：`fillRange > 1` 在 Sprite 上不等于「刚好满」
    assert.equal(computeExpRatio(1, 99, LEVEL_ROWS), 1);
    // 表里没有 lv+1 那一行 = 满级（老端 `GetExpMax()` 返回 0）
    assert.equal(computeExpRatio(3, 5, LEVEL_ROWS), 0);
    // 有一行但 exp 为 0：绝不能算出 Infinity（`level.json` 首行 `{level:1, exp:0}` 就是这个形状）
    assert.equal(computeExpRatio(1, 3, [{ level: 2, exp: 0 }]), 0);
    assert.equal(computeExpRatio(1, 3, null), 0);
    assert.equal(computeExpRatio(0, 3, LEVEL_ROWS), 0);
    assert.equal(computeExpRatio(1, -2, LEVEL_ROWS), 0);
});

test('buildResBarView：三格顺序取自 RES_BAR_KEYS，只有体力格带「+」', () => {
    const role: ResBarRoleRow = {
        // uint64 的 Long 形状：`id` 走 toString()、`img` 走 low/high 兜底
        id: { low: 10129, high: 0, toString: () => '10129' },
        img: { low: 70001, high: 0 },
        name: '雨晴冰轮',
        lv: 1,
        exp: 4,
        gold: '1000',
        gem: '20',
        end: 30,
        endMax: 120,
    };
    const view = buildResBarView(role, LEVEL_ROWS);
    assert.ok(view, '有角色行时必须产出视图数据');
    assert.equal(view!.name, '雨晴冰轮');
    assert.equal(view!.levelText, '1', '等级只显示数字，不带 LV 前缀（2026-10-20 需求）');
    assert.equal(view!.uidText, 'uid:10129');
    assert.equal(view!.avatarId, '70001');
    assert.equal(view!.expRatio, 0.8);   // 4 / level[2].exp = 5

    // 槽位顺序、数值、加号显隐一次比完（顺序错了界面就会串格）
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.key), ['gold', 'gem', 'end']);
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.valueText), ['1000', '20', '30/120']);
    // 原始值成对产出：读数滚动 / 扣减比对只认 amount，不反解析可能已缩写的 valueText
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.amount), [1000, 20, 30]);
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.cap), [0, 0, 120]);
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.showPlus), [false, false, true]);
    assert.deepEqual(
        Array.from(view!.slots, (slot) => slot.iconArt),
        RES_BAR_KEYS.map((key) => RES_BAR_ICON_ART[key]),
    );

    // 昵称缺失时给空串（Label 显示空白，不是 "undefined"）
    assert.equal(buildResBarView({ lv: 2 }, null)!.name, '');
    // 没有角色行 → `null`，调用方保留 prefab 占位
    assert.equal(buildResBarView(null, LEVEL_ROWS), null);
    assert.equal(buildResBarView(undefined, LEVEL_ROWS), null);
});

test('buildResBarView：槽位顺序可注入，未知资源键给空图标名', () => {
    const view = buildResBarView({ lv: 1 }, null, ['end', 'gold']);
    assert.deepEqual(Array.from(view!.slots, (slot) => slot.key), ['end', 'gold']);
    assert.equal(view!.slots[0].showPlus, true);
    // 没登记的资源键 → `iconArt` 空串（视图层据此把图清空，而不是留上一格的图）
    assert.equal(buildResBarView({ lv: 1 }, null, ['mystery'])!.slots[0].iconArt, '');
});

// ── 图标白名单 ↔ 磁盘 ────────────────────────────────────────────────

test('资源栏图标：白名单覆盖三格，且每张图真实存在于 ArtPaths.RESOURCE_ICON_ART_ROOT 下', () => {
    // ⚠️ 2026-09-29：货币图标目录统一到 `icons/resource`（真源 `roleProperty.icon`）。
    //    原先取 `image/main/resbar`，那份里有 4 张与 `icons/resource` **同 md5** 的副本。
    assert.equal(RESOURCE_ICON_ART_ROOT, 'icons/resource');
    assert.equal(spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_铜币'), 'icons/resource/图标_铜币/spriteFrame');
    assert.equal(artKey(RESOURCE_ICON_ART_ROOT, '图标_铜币'), 'icons/resource/图标_铜币');

    // `RESBAR_ART_ROOT` 现在只服务 HUD 专用件（头像框 / 货币格底 / 血条 / 加号），不再是货币图目录
    assert.equal(RESBAR_ART_ROOT, 'image/main/resbar');

    for (const key of RES_BAR_KEYS) {
        const name = RES_BAR_ICON_ART[key];
        assert.ok(name, `RES_BAR_KEYS 里的「${key}」没登记图标 → 那一格会静默留白`);
        const file = `${RESOURCES}/${RESOURCE_ICON_ART_ROOT}/${name}.png`;
        assert.ok(existsSync(file), `资源键「${key}」缺美术 ${file}`);
    }

    // 五个资源键各自一张图，别有两格共用同一个名字
    const names = Object.values(RES_BAR_ICON_ART);
    assert.equal(new Set(names).size, names.length, '白名单里有两个资源键指到同一张图');
});

// ── prefab 结构 / 绑定 ───────────────────────────────────────────────

type PrefabObject = Record<string, unknown>;
type ObjRef = { __id__: number };

function readPrefab(path: string): PrefabObject[] {
    return JSON.parse(readFileSync(path, 'utf8')) as PrefabObject[];
}

const childrenOf = (node: PrefabObject): ObjRef[] => (node._children ?? []) as ObjRef[];
const compsOf = (node: PrefabObject): ObjRef[] => (node._components ?? []) as ObjRef[];
const sizeOf = (component: PrefabObject): { width: number; height: number } =>
    ({ width: component._contentSize.width, height: component._contentSize.height });
const anchorOf = (component: PrefabObject): { x: number; y: number } =>
    component._anchorPoint as { x: number; y: number };
const posOf = (node: PrefabObject): { x: number; y: number } => node._lpos as { x: number; y: number };

/** 按名字取**直接子节点**（`Icon` / `Value` / `Bg` 在三个资源格里重名，必须按父节点定位）。 */
function child(prefab: PrefabObject[], parent: PrefabObject, name: string): PrefabObject {
    const found = childrenOf(parent).map((ref) => prefab[ref.__id__]).find((node) => node._name === name);
    assert.ok(found, `节点「${String(parent._name)}」下找不到子节点 ${name}`);
    return found!;
}

/** 取节点上「含 marker 字段」的组件（避免把用例绑死在脚本 cid 上）。 */
function component(prefab: PrefabObject[], node: PrefabObject, marker: string): PrefabObject {
    const found = compsOf(node).map((ref) => prefab[ref.__id__]).find((comp) => marker in comp);
    assert.ok(found, `节点「${String(node._name)}」上找不到含 ${marker} 的组件`);
    return found!;
}

function transform(prefab: PrefabObject[], node: PrefabObject): PrefabObject {
    const found = compsOf(node).map((ref) => prefab[ref.__id__]).find((comp) => comp.__type__ === 'cc.UITransform');
    assert.ok(found, `节点「${String(node._name)}」上没有 UITransform`);
    return found!;
}

/** 一个 `@property` 引用：解出它指向的对象（空引用直接红）。 */
function binding(prefab: PrefabObject[], comp: PrefabObject, prop: string): PrefabObject {
    const ref = comp[prop] as ObjRef | null | undefined;
    assert.ok(ref && typeof ref.__id__ === 'number', `${String(comp.__type__)} 的 ${prop} 是空引用`);
    const target = prefab[ref!.__id__];
    assert.ok(target, `${prop} 指向的对象不存在`);
    return target!;
}

/** 组件所在节点（`cc.Component.node` 是自引用，可直接查）。 */
function hostNode(prefab: PrefabObject[], comp: PrefabObject): PrefabObject {
    return prefab[(comp.node as ObjRef).__id__];
}

const KEYS_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `.ts.meta` 的 uuid → prefab 里的**压缩 cid**（脚本组件在 prefab 里的 `__type__`）。 */
function cidOf(tsPath: string): string {
    const uuid = (JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string }).uuid;
    const hex = uuid.replace(/-/g, '');
    let cid = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        cid += KEYS_B64[v >> 6]! + KEYS_B64[v & 63]!;
    }
    return cid;
}

test("ArenaRoot.prefab：TopHud 玩家信息绑定完整，经验使用水平填充", () => {
    const prefab=readPrefab(HUD_PREFAB);
    const top=prefab.find(o=>o.__type__==='cc.Node' && o._name==='TopHud')!;assert.ok(top);
    assert.deepEqual(sizeOf(transform(prefab,top)),{width:720,height:130});
    const renderer=component(prefab,top,'avatarIcon');
    for(const key of ['avatarIcon','nameLabel','levelLabel','expFill','powerLabel']) assert.ok(binding(prefab,renderer,key),key);
    assert.equal(renderer.uidLabel,null,'当前HUD不显示UID');
    assert.equal(hostNode(prefab,binding(prefab,renderer,'avatarIcon'))._name,'AvatarHead');
    assert.equal(binding(prefab,renderer,'expFill')._type,3);
    assert.equal(binding(prefab,renderer,'expFill')._fillType,0);
    for(const node of prefab.filter(o=>o.__type__==='cc.Node' && Array.isArray(o._components))) assert.equal(node._layer,33554432,String(node._name));
});

test('竞技页和大地图的玩家卡在 prefab 固定头像和经验尺寸，并绑定战力与头像交互', () => {
    const mainResBarId = cidOf('assets/script/app/main/MainResBar.ts');
    for (const path of [HUD_PREFAB, 'assets/bundles/bigmap/ui/BigMapPage.prefab']) {
        const prefab = readPrefab(path);
        const cards = prefab.filter((object) => object.__type__ === mainResBarId);
        assert.equal(cards.length, 1, path);
        const [card] = cards;
        const labels = { nameLabel: 'NameLabel', levelLabel: 'LevelLabel', powerLabel: 'PowerLabel' };
        for (const [prop, nodeName] of Object.entries(labels)) {
            const label = binding(prefab, card, prop);
            assert.equal(label.__type__, 'cc.Label', `${path} ${prop}`);
            assert.equal(hostNode(prefab, label)._name, nodeName, path);
        }
        const avatar = binding(prefab, card, 'avatarIcon');
        const exp = binding(prefab, card, 'expFill');
        for (const sprite of [avatar, exp]) {
            assert.equal(sprite.__type__, 'cc.Sprite', path);
            assert.equal(sprite._sizeMode, 0, path);
            assert.equal(sprite._isTrimmedMode, false, path);
            assert.deepEqual(anchorOf(transform(prefab, hostNode(prefab, sprite))),
                { __type__: 'cc.Vec2', x: 0.5, y: 0.5 }, path);
        }
        assert.equal(hostNode(prefab, avatar)._name, 'AvatarHead', path);
        assert.equal(hostNode(prefab, exp)._name, 'ExpFill', path);
        assert.deepEqual(sizeOf(transform(prefab, hostNode(prefab, avatar))), { width: 84, height: 85 }, path);
        assert.deepEqual(sizeOf(transform(prefab, hostNode(prefab, exp))), { width: 189, height: 15 }, path);
        assert.equal(exp._type, 3, path);
        assert.equal(exp._fillType, 0, path);
        const button = compsOf(hostNode(prefab, avatar))
            .map((ref) => prefab[ref.__id__])
            .find((item) => item.__type__ === 'cc.Button');
        assert.ok(button, path);
        assert.equal(button._transition, 0, path);
        assert.equal(button._target, null, path);
    }
});

test("ArenaRoot.prefab：战力占位不许是假数字（切回主界面不闪 15.98K）", () => {
    // 2026-11-23 用户：「从别的页面切回来，攻击力会闪一下，从 15.98K 闪成玩家真实的攻击力」。
    // 根因不在计算，在 **prefab 占位**：这一格写死过 `15.98K`，而战力是异步算的
    // （卡表 + 成长表 + 等级表），页面重建的第一帧只能显示这个占位 ⇒ 真值一到就跳。
    // 修法两条：① 占位改成中性 `—`；② `MainResBar` 首帧铺 repository 缓存的上次真值。
    const prefab = readPrefab(HUD_PREFAB);
    const top = prefab.find(o => o.__type__ === 'cc.Node' && o._name === 'TopHud')!;
    const renderer = component(prefab, top, 'powerLabel');
    const labelNode = hostNode(prefab, binding(prefab, renderer, 'powerLabel'));
    const label = labelNode._components
        .map((ref: { __id__: number }) => prefab[ref.__id__])
        .find((o: PrefabObject) => o.__type__ === 'cc.Label');
    assert.ok(label, 'PowerLabel 必须挂 cc.Label');
    const text = String((label as PrefabObject)._string ?? '');
    assert.doesNotMatch(text, /^[\d.]+[KMBT]?$/,
        `战力占位不许写成看起来像真值的数字（实际 "${text}"）—— 玩家会当真值读，然后看它跳掉`);
    // 左对齐 + 锚点 x=0：占位换成真值时左沿不动，数字不会横着滑一下。
    const transformOf = transform(prefab, labelNode);
    assert.equal(transformOf._anchorPoint.x, 0, 'PowerLabel 锚点必须 x=0（左沿固定）');
    assert.equal(label._horizontalAlign, 0, 'PowerLabel 必须左对齐');
    // 没有缓存时**什么都不写**（让 prefab 的 `—` 留着）；写 `--` 会被读成负号。
    const source = readFileSync('assets/script/app/main/MainResBar.ts', 'utf8');
    assert.doesNotMatch(source, /powerLabel\.string\s*=\s*'--'/,
        '没有缓存时不许把战力写成 `--`（看着像负号），要留 prefab 的中性占位');
});

test("ArenaRoot.prefab：货币条复用公共实例，按目标fileId还原两格覆写", () => {
    const {host,objects}=currentHudBar();
    const root=objects[(objects[0].data as ObjRef).__id__];
    assert.equal(root._name,'ResBar');
    assert.deepEqual(root._lpos,{__type__:'cc.Vec3',x:188,y:45,z:0});
    assert.deepEqual(sizeOf(transform(objects,root)),{width:300,height:52});
    const bar=objects.find(o=>o.resKeys!==undefined)!;
    assert.equal(bar.resKeys,'gold,end');
    assert.equal(objects.filter(o=>o.__type__==='cc.Node' && /^Res\d$/.test(String(o._name)) && o._active).length,2);
    assert.equal(host.some(o=>o.__type__===cidOf('assets/script/app/common/ResBar.ts')),false);
    assert.equal(host.some(o=>o.__type__===cidOf('assets/script/app/main/MainResBarSlot.ts')),false);
});

test('公共货币条及五个宿主的图标均按预制体尺寸显示', () => {
    const common = readPrefab(COMMON_RESBAR);
    const resBarId = cidOf('assets/script/app/common/ResBar.ts');
    const slotId = cidOf('assets/script/app/main/MainResBarSlot.ts');
    const verifyIcons = (objects: PrefabObject[], expected: readonly number[], path: string): void => {
        const bars = objects.filter((object) => object.__type__ === resBarId);
        assert.equal(bars.length, 1, path);
        for (const [index, size] of expected.entries()) {
            const slot = binding(objects, bars[0], `slot${index}`);
            assert.equal(slot.__type__, slotId, path);
            assert.equal(hostNode(objects, slot)._name, `Res${index}`, path);
            const sprite = binding(objects, slot, 'icon');
            const icon = hostNode(objects, sprite);
            assert.equal(icon._name, 'Icon', path);
            assert.equal(sprite.__type__, 'cc.Sprite', path);
            assert.equal(sprite._sizeMode, 0, path);
            assert.equal(sprite._isTrimmedMode, false, path);
            assert.deepEqual(sizeOf(transform(objects, icon)), { width: size, height: size }, path);
        }
    };

    const standard = [40, 40, 40] as const;
    verifyIcons(common, standard, COMMON_RESBAR);
    const variants = [
        [HUD_PREFAB, [44, 44, 40]],
        ['assets/bundles/main-pages/ui/Store/Store.prefab', [42, 42, 42]],
        ['assets/bundles/main-pages/ui/adventure/AdventurePage.prefab', standard],
        ['assets/bundles/main-pages/ui/card/CardSkill.prefab', standard],
        ['assets/bundles/main-pages/ui/card/MineUpgrade.prefab', standard],
    ] as const;
    for (const [path, sizes] of variants) {
        const host = readPrefab(path);
        const infos = host.filter((object) => object.__type__ === 'cc.PrefabInfo'
            && object.asset?.__uuid__ === COMMON_RESBAR_UUID);
        assert.equal(infos.length, 1, path);
        const instance = binding(host, infos[0], 'instance');
        assert.equal(instance.__type__, 'cc.PrefabInstance', path);
        verifyIcons(applyInstanceOverrides(common, host, instance), sizes, path);
    }
});

// ── 几何守卫：反解回画布像素，逐条对 FGUI 原值 ────────────────────────

/** 一个节点在画布（720×1280、y 向下、原点左上）里的框。 */
interface Box {
    name: string;
    path: string;
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * 把 prefab 的节点树反解成画布像素框。
 *
 *  Cocos 的规则：子节点 `position` 相对**父节点的锚点**（不是父的左上角），y 向上；
 *  锚点分数从**下往上**算 ⇒ 上边距用 `(1 - anchorY) * height`。
 *  根 `ResBarLayer` 铺满画布 720×1280，其锚点（中心）落在画布中心 (360, 640)。
 *
 *  ⚠️ 2026-09-29：遇到**嵌套实例壳**（只有 `_parent`+`_prefab`、没有 `_components`/`_layer`）
 *  就整棵跳过 —— 它的内部节点不落宿主文件，几何由公共件自己的用例（`militia-talent-ui.test.ts`）
 *  守，实例位置则由下面 `实例位置` 那条用例守。两者复合 = 整块世界坐标。
 */
function layoutBoxes(prefab: PrefabObject[], root: PrefabObject, rootAnchorWorld = { x: 360, y: 640 }): Box[] {
    const out: Box[] = [];
    const walk = (node: PrefabObject, parentAnchor: { x: number; y: number }, prefix: string): void => {
        if (!Array.isArray(node._components)) return; // 实例壳：内部不落盘，跳过
        const tf = transform(prefab, node);
        const { width, height } = sizeOf(tf);
        const anchor = anchorOf(tf);
        const pos = posOf(node);
        const anchorWorld = { x: parentAnchor.x + pos.x, y: parentAnchor.y - pos.y };
        const path = prefix ? `${prefix}/${String(node._name)}` : String(node._name);
        out.push({
            name: String(node._name),
            path,
            left: anchorWorld.x - anchor.x * width,
            top: anchorWorld.y - (1 - anchor.y) * height,
            width,
            height,
        });
        for (const child of childrenOf(node).map((ref) => prefab[ref.__id__])) {
            walk(child, anchorWorld, path);
        }
    };
    walk(root, rootAnchorWorld, '');
    return out;
}

/**
 * 期望框**直接抄自**老端 FairyGUI 源码
 * （`zarts/.../UIProject/assets/首页/组件/资源栏/*.xml`，画布 720×1280、y 向下）：
 *   FGUI 的框 `left = xy.x − pivot.x*width`、`top = xy.y − pivot.y*height`
 *   （`xy` 是 **pivot 点**的位置；没写 `pivot` 就是 `(0,0)`，此时 `xy` 就是左上角）
 *
 *  2026-09-23 在这条换算上连踩两处「拿错参照系」：Mid 锚点写成 `(0.5,1)`（垂直偏 53px）、
 *  PlayerInfo 的六个子节点拿 `mid` 的半宽 276 当父中心（水平偏 44.5px）—— 都是肉眼看不出的。
 *  这条用例把整块复原成 FGUI 的坐标，任何一处参照系错了都会红。
 *
 *  ⚠️ 2026-09-29：货币条改成嵌套实例后，`Mid` 这层**没了**（实例根直接挂 `ResBarLayer`），
 *  PlayerInfo 上提一位、`_lpos` 由 (-84,587)+(-44.5,0) 合成 (-128.5,587) —— 世界坐标不变。
 */
const FGUI_HOST_BOXES: ReadonlyArray<{ path: string; left: number; top: number; width: number; height: number }> = [
    { path: 'ResBarLayer', left: 0, top: 0, width: 720, height: 1280 },      // 铺满画布
    // 原 `ResBarLayer/Mid/PlayerInfo`：现在 Mid 没了，世界框不变（left=0, top=0）
    { path: 'ResBarLayer/PlayerInfo', left: 0, top: 0, width: 463, height: 106 },
    // <image name="组件_玩家信息背景" xy="14,15"/> 542×98
    { path: 'ResBarLayer/PlayerInfo/HeadBg', left: 14, top: 15, width: 542, height: 98 },
    // <loader name="icon" xy="22,22" size="80,80"/>
    { path: 'ResBarLayer/PlayerInfo/HeadIcon', left: 22, top: 22, width: 80, height: 80 },
    // <text name="文本_玩家等级" xy="121,93" pivot="0,0.5" size="50,29"/> → 顶 = 93 − 14.5
    { path: 'ResBarLayer/PlayerInfo/LevelLabel', left: 121, top: 78.5, width: 50, height: 29 },
    // <text name="文本_玩家名称" xy="122,63" pivot="0,0.5" size="165,32"/> → 顶 = 63 − 16
    { path: 'ResBarLayer/PlayerInfo/NameLabel', left: 122, top: 47, width: 165, height: 32 },
    // <text name="文本_uid" xy="310,63" pivot="0,0.5" size="75,29"/> → 顶 = 63 − 14.5
    { path: 'ResBarLayer/PlayerInfo/UidLabel', left: 310, top: 48.5, width: 75, height: 29 },
    // <component name="compExp" xy="177,82" size="374,19"/>
    { path: 'ResBarLayer/PlayerInfo/ExpFill', left: 177, top: 82, width: 374, height: 19 },
];

/** 货币条整条的期望框：路径以**实例根名** `ResBar` 起（实例世界锚点 = 容器中心 + 覆盖的 `_lpos`）。 */
const FGUI_SLOT_BOXES: ReadonlyArray<{ path: string; left: number; top: number; width: number; height: number }> = [
    // 组件_资源信息0|1|2 在资源栏里的 xy = 127,8 / 273,8 / 420,8
    { path: 'ResBar/Res0', left: 127, top: 8, width: 132, height: 40 },
    { path: 'ResBar/Res1', left: 273, top: 8, width: 132, height: 40 },
    { path: 'ResBar/Res2', left: 420, top: 8, width: 132, height: 40 },
];

/** `组件_资源信息.xml` 各元素在 132×40 组件内的局部框（三格共用）。 */
const FGUI_SLOT_LOCAL: ReadonlyArray<{ name: string; left: number; top: number; width: number; height: number }> = [
    { name: 'Bg', left: 0, top: 0, width: 132, height: 40 },      // <image xy="0,0"/>
    { name: 'Icon', left: 0, top: 0, width: 40, height: 40 },     // <loader icon xy="0,0" size="40,40"/>
    { name: 'Value', left: 54, top: 5, width: 75, height: 32 },   // <text 文本_数值 xy="129,21" pivot="1,0.5"/>
    { name: 'Plus', left: 23, top: 18, width: 24, height: 24 },   // <image 图片_增加 xy="23,18"/>
];

/**
 * `ResBarLayer` 下那个嵌套实例的**世界锚点**：容器中心 (360,640) + 实例覆盖的 `_lpos`（y 向上翻转）。
 * 有了它就能把公共件的子树按同一套换算摆到画布上 —— 实例位置错了会立刻显形。
 */
function resBarInstanceAnchor(prefab: PrefabObject[], layer: PrefabObject): { x: number; y: number } {
    const shellRef = childrenOf(layer).find((ref) => prefab[ref.__id__]._name === undefined);
    assert.ok(shellRef, 'ResBarLayer 下找不到嵌套实例壳');
    const info = prefab[(prefab[shellRef!.__id__]._prefab as ObjRef).__id__];
    const instance = prefab[(info.instance as ObjRef).__id__] as { propertyOverrides?: ObjRef[] };
    const lpos = (instance.propertyOverrides ?? [])
        .map((ref) => prefab[ref.__id__] as { propertyPath?: string[]; value?: { x: number; y: number } })
        .find((ov) => ov.propertyPath?.[0] === '_lpos');
    assert.ok(lpos?.value, '实例没有覆盖 _lpos —— 货币条会落回 (0,0)');
    return { x: 360 + lpos!.value!.x, y: 640 - lpos!.value!.y };
}

test("资源栏几何：实际实例覆写同步到两个槽位的背景、图标和读数", () => {
    const {objects}=currentHudBar();
    const slots=objects.filter(o=>o.__type__==='cc.Node' && /^Res\d$/.test(String(o._name)) && o._active);
    assert.equal(slots.length,2);
    for(const slot of slots) {
        const bg=child(objects,slot,'Bg');
        const icon=child(objects,slot,'Icon');
        const label=child(objects,slot,'Value');
        assert.deepEqual(sizeOf(transform(objects,bg)),{width:119,height:32});
        assert.deepEqual(sizeOf(transform(objects,icon)),{width:44,height:44});
        assert.deepEqual(sizeOf(transform(objects,label)),{width:82,height:36});
        assert.equal(component(objects,label,'_string').__type__,'cc.Label');
    }
});

test("资源栏几何：两格资源位于屏幕右上范围内", () => {
    const {host,objects}=currentHudBar();
    const top=host.find(o=>o._name==='TopHud')!;
    const root=objects[(objects[0].data as ObjRef).__id__];
    const size=sizeOf(transform(objects,root));
    const pos=root._lpos as {x:number;y:number};
    const parentPos=top._lpos as {x:number;y:number};
    assert.ok(pos.x-size.width/2>=-360 && pos.x+size.width/2<=360);
    assert.ok(parentPos.y+pos.y+size.height/2<=640);
    assert.ok(parentPos.y+pos.y-size.height/2>0);
});

test('点头像弹个人信息：prefab 的 AvatarHead 挂 cc.Button + 脚本监听节点 CLICK 打开 PlayerInfoPage', () => {
    // 老端：`LayerMainResources.InitClick()` 给「组件_玩家信息.icon」绑 CLICK →
    // `CtrlPlayer.LayerPlayerInfo.load()`。Demo3.8 的对位是 MainResBar.bindHeadClick →
    // PlayerInfoPage.open()。这条守护防「绑点被顺手删掉」——它是静默失效，
    // 删了不报任何错，只是点头像没反应。
    //
    // 2026-10-30：`AvatarHead` 在 `ArenaRoot.prefab` 上补了 `cc.Button`（transition=NONE），
    // 脚本统一监听节点 `CLICK`。旧形态「没有 Button 就退回 TOUCH_END」已删 ——
    // 那种分流会让「prefab 掉了组件」降级成静默无反应，且 TOUCH_END 还会绕过 interactable。
    const src = readFileSync('assets/script/app/main/MainResBar.ts', 'utf8');
    assert.match(src, /import \{ PlayerInfoPage \} from '\.\.\/playerinfo\/PlayerInfoPage';/);
    assert.match(src, /this\.bindHeadClick\(\)/, 'onLoad 里必须调 bindHeadClick —— 删了点头像就毫无反应且零报错');
    assert.match(src, /this\.avatarIcon\.node\.on\(Button\.EventType\.CLICK, this\.onClickHead, this\)/,
        '必须监听头像节点的 CLICK');
    const destroy = /onDestroy\(\): void \{([^}]*)\}/.exec(stripSourceComments(src));
    assert.ok(destroy, '资源栏销毁时必须解除外部监听');
    assert.doesNotMatch(destroy[1], /this\.avatarIcon\.node\.off\(/, '头像节点会先于组件销毁');
    assert.match(destroy[1], /CacheMgr\.instance\.removeEventUpdate\('CmdRole', this, this\.onRoleCacheUpdate\)/);
    assert.match(destroy[1], /EventMgr\.instance\.off\(CardLineupEvent\.HeroUpgraded, this\.onLineupChanged, this\)/);
    assert.match(destroy[1], /EventMgr\.instance\.off\(CardLineupEvent\.DeckSaved, this\.onLineupChanged, this\)/);
    // 反向断言前先剥注释（规则 104）：本文件的说明里就会写 `TOUCH_END`
    assert.doesNotMatch(stripSourceComments(src), /TOUCH_END/,
        '不许退回 TOUCH_END 兜底（绕过 interactable，且会掩盖「prefab 掉了组件」）');
    assert.match(src, /PlayerInfoPage\.open\(\)/, '点击回调必须打开 PlayerInfoPage');

    // prefab 侧：AvatarHead 必须挂 cc.Button —— 缺了这条，`Button.EventType.CLICK` 永远不派发（静默死按钮）
    const data = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8')) as any[];
    const head = data.find((o) => o?.__type__ === 'cc.Node' && o._name === 'AvatarHead');
    assert.ok(head, 'ArenaRoot.prefab 里必须有 AvatarHead 节点');
    const button = (head._components ?? [])
        .map((c: any) => data[c.__id__])
        .find((c: any) => c.__type__ === 'cc.Button');
    assert.ok(button, 'AvatarHead 必须挂 cc.Button（否则 CLICK 永远不派发）');
    assert.equal(button._transition, 0, '头像点击保持 transition = NONE，不加缩放/变色过渡');
    assert.equal(button._target?.__id__ ?? null, null, '不给 Button 指定 target（默认作用于自己那颗 Sprite）');
});

// ── 2026-10-26：两格图标 = 游戏内「银币 / 体力」图，且由 `resKeys` 驱动 ─────────
//
// 用户原话：「资源栏这两个图标保持大小不变，分别更换成 图标_银币和 图标_体力」。
//
// ## 为什么不是「把 prefab 上的图换一下」就完事
//
// 现场是：宿主给两格都覆盖了 `iconOverride = hud_coin_icon`（HUD 专用金色硬币），
// 于是**不管 `resKeys` 配成什么，两格都画同一枚金币** —— 上一轮把 `resKeys` 改成
// `gold,end` 后数值已经是体力口径（59/30），图标却纹丝不动，就是这个原因。
// 所以这里守两件事：
//   ① 宿主**不许**再覆盖 `iconOverride`（否则改表/改 keys 图标永远不跟随，静默）；
//   ② 预制体里当占位用的 `_spriteFrame` 必须就是表里那两张图（首帧加载前不会闪错图）。
//
// ## 「保持大小不变」怎么落成数字
//
// 旧图 `hud_coin_icon.png` 是 38×37 且四周无透明留白（可见区 = 画布 100%），节点 38×37
// ⇒ 可见硬币 ≈ 38px。游戏内图标是 100×100 且带留白（`图标_铜币` 可见 86%、
// `图标_体力` 可见 90%×81%），同样铺 38×38 会缩到 ≈33~34px（肉眼小一圈）。
// 所以节点放到 **44×44**：44×0.86 = 37.8 ≈ 38，可见大小与换图前一致。

/** `roleProperty.icon` + `resIconRoot` → 那张图在磁盘上的 spriteFrame uuid（`<uuid>@f9941`）。 */
function iconSpriteFrameUuid(iconName: string): string {
    const root = resIconRootForTest(iconName);
    const metaPath = `${RESOURCES}/${root}/${iconName}.png.meta`;
    assert.ok(existsSync(metaPath), `表里配的图标在盘上找不到：${metaPath}`);
    const uuid = (JSON.parse(readFileSync(metaPath, 'utf8')) as { uuid: string }).uuid;
    return `${uuid}@f9941`;
}

/** 与 `ResTypes.resIconRoot` 同口径（只认那三条覆盖，其余落 `icons/resource`）。 */
function resIconRootForTest(iconName: string): string {
    if (iconName === '图标_联盟贡献' || iconName === '图标_补天神石') return 'icons/common';
    if (iconName === '图标_经验值') return 'image/main/resbar';
    return RESOURCE_ICON_ART_ROOT;
}

test('ArenaRoot 的货币条：两格图标跟 resKeys 走（不覆盖 iconOverride），占位图 = 表里的 银币/体力', () => {
    const prefab = readPrefab(HUD_PREFAB);
    const common = readPrefab(COMMON_RESBAR);

    // ── 源 prefab 的 fileId → 节点名（覆盖项的 TargetInfo.localID 落在这一套上）──
    const prefabInfoOwner = new Map<number, number>();
    for (let i = 0; i < common.length; i += 1) {
        const entry = common[i];
        for (const key of ['_prefab', '__prefab'] as const) {
            const ref = entry?.[key] as ObjRef | undefined;
            if (ref && typeof ref.__id__ === 'number') prefabInfoOwner.set(ref.__id__, i);
        }
    }
    const fileIdIndex = new Map<string, number>();
    for (let i = 0; i < common.length; i += 1) {
        const fileId = common[i]?.fileId as string | undefined;
        if (fileId) fileIdIndex.set(fileId, i);
    }
    /** localID → 「节点名 · 组件类型」（解析不出返回空串）。 */
    const ownerOf = (localID: string): string => {
        const infoIndex = fileIdIndex.get(localID);
        if (infoIndex === undefined) return '';
        const ownerIndex = prefabInfoOwner.get(infoIndex);
        if (ownerIndex === undefined) return '';
        const owner = common[ownerIndex];
        if (owner.__type__ === 'cc.Node') return String(owner._name ?? '');
        const node = owner.node ? common[(owner.node as ObjRef).__id__] : null;
        return `${String(node?._name ?? '?')} · ${String(owner.__type__)}`;
    };

    // ── ResBar 实例：覆盖项 = (属性路径, 归属节点名, 值) ──
    const shell = childrenOf(
        prefab.find((entry) => entry.__type__ === 'cc.Node' && entry._name === 'ResBarLayer')!,
    ).map((ref) => prefab[ref.__id__]).find((node) => node._name === undefined)!;
    const info = prefab[(shell._prefab as ObjRef).__id__];
    const instance = prefab[(info.instance as ObjRef).__id__];
    const overrides = ((instance.propertyOverrides ?? []) as ObjRef[]).map((ref) => {
        const ov = prefab[ref.__id__] as { propertyPath?: string[]; value?: unknown; targetInfo?: ObjRef };
        const target = prefab[(ov.targetInfo as ObjRef).__id__] as { localID?: string[] };
        return {
            path: (ov.propertyPath ?? []).join('.'),
            owner: ownerOf((target.localID ?? [])[0] ?? ''),
            value: ov.value,
        };
    });

    // ① 不许再覆盖 iconOverride —— 否则「改 resKeys 图标不跟随」会静默复发
    assert.deepEqual(
        overrides.filter((one) => one.path === 'iconOverride').map((one) => one.owner),
        [],
        '宿主不许覆盖 iconOverride：两格图标必须由 resKeys → roleProperty.icon 决定',
    );

    // ② 占位图 = 表里那两张（首帧异步加载完成前不会闪成别的资源）
    const rows = JSON.parse(readFileSync('assets/remoteRef/roleProperty.json', 'utf8')) as {
        resId?: number;
        key?: string;
        icon?: string;
    }[];
    const iconOfKey = (key: string): string => {
        const row = rows.find((one) => one.key === key);
        assert.ok(row?.icon, `roleProperty 表里 key=${key} 没配 icon`);
        return row!.icon!;
    };
    // `resKeys` 的两格顺序 = Res0 / Res1 的覆盖项顺序（_spriteFrame 按 slot 依次出现）
    const keys = String(overrides.find((one) => one.path === 'resKeys')!.value).split(',');
    assert.deepEqual(keys, ['gold', 'end'], 'HUD 两格 = 银币 + 体力');
    const iconFrames = overrides
        .filter((one) => one.path === '_spriteFrame' && one.owner.startsWith('Icon · '))
        .map((one) => (one.value as { __uuid__?: string })?.__uuid__ ?? '');
    assert.equal(iconFrames.length, 2, `两格各有一张占位图，实际 ${iconFrames.length} 张`);
    assert.deepEqual(
        iconFrames,
        keys.map((key) => iconSpriteFrameUuid(iconOfKey(key))),
        '占位图必须与 roleProperty 里 gold/end 配的图标是同一张（否则加载完成前会闪错图）',
    );

    // ③ 44×44：补偿游戏内图标的透明留白，让「可见」大小与换图前的 38px 金币一致
    const iconSizes = overrides
        .filter((one) => one.path === '_contentSize' && one.owner.startsWith('Icon · '))
        .map((one) => one.value as { width?: number; height?: number });
    assert.equal(iconSizes.length, 2);
    for (const size of iconSizes) {
        assert.deepEqual({ width: size.width, height: size.height }, { width: 44, height: 44 },
            'Icon 尺寸必须是 44×44（可见区 86%/90% × 44 ≈ 换图前的 38px）');
    }
});

// ============================================================
// 闪光的作用域：只有命中的那一格闪
// ============================================================
//
// 用户 2026-10-26 原话：
// > 「宝箱打开获取体力资源，只有对应的资源条闪烁，银币资源栏不闪烁」
//
// 上一轮的实现是**整条闪**（`flash()` 无参、`computeGlowRect()` 取全部格子的包围盒），
// 于是体力涨的时候银币格跟着一起亮 —— 玩家反而看不出到底涨的是哪个资源。
//
// `ResBar` 是 `cc.Component`，node 测试沙箱里跑不起来 ⇒ 这里退一步守**源码契约**
// （与本文件另外几条 `readFileSync(...MainResBar.ts)` 同一种守法的先例）：
//  ① `playGainFeedback` 必须把命中的槽位传下去（`this.flash(slot)`）；
//  ② 全文件**不许**再出现无参 `this.flash()`（那就是整条闪）；
//  ③ `computeGlowRect` 必须接一个槽位参数，且目标不可见时返回 `null` 而不是回退整条包围盒。
test('ResBar 闪光只落在命中的那一格（不许整条一起亮）', () => {
    const src = readFileSync('assets/script/app/common/ResBar.ts', 'utf8');

    const body = /playGainFeedback\(key: string, amount: number\): void \{([\s\S]*?)\n {4}\}/.exec(src);
    assert.ok(body, '找不到 playGainFeedback 的实现体（方法签名变了就同步改这条用例）');
    assert.match(body![1], /this\.flash\(slot\)\s*;/,
        'playGainFeedback 必须 this.flash(slot)：不传槽位就是整条闪，银币格会跟着体力格一起亮');

    assert.doesNotMatch(src, /this\.flash\(\s*\)/,
        '不许出现无参 this.flash()：那会回退成「所有显示中格子的包围盒」= 整条闪');

    // 闪光框必须能收槽位；`target` 缺席的那条分支只留作兼容，不该被本工程调用。
    assert.match(src, /flash\(target\?: MainResBarSlot \| null\): void \{/,
        'flash 必须接受可选的目标槽位');
    assert.match(src, /private computeGlowRect\(\s*target: MainResBarSlot \| null,?\s*\)/,
        'computeGlowRect 必须按槽位算框（传 null 才回退整条）');

    // 目标格不可见 / 没变换 ⇒ 不闪（`null`），绝不回退成整条 —— 那正是本轮要修的病。
    const rectBody = /private computeGlowRect\([\s\S]*?\n {4}\}/.exec(src);
    assert.ok(rectBody, '找不到 computeGlowRect 的实现体');
    assert.match(rectBody![0], /if \(!Number\.isFinite\(minX\) \|\| !Number\.isFinite\(maxX\)\) return null;/,
        '算不出框时必须返回 null（不闪），而不是拿本节点的三格容器去画一大片亮块');
});

/** 反向断言前先剥注释（规则 104：注释里会写反例，不剥会被自己的文档绊倒）。 */
function stripSourceComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function currentHudBar() {
    const host=readPrefab(HUD_PREFAB); const common=readPrefab(COMMON_RESBAR);
    const uuid=JSON.parse(readFileSync(COMMON_RESBAR+'.meta','utf8')).uuid;
    const info=host.find(o=>o.__type__==='cc.PrefabInfo' && (o.asset as any)?.__uuid__===uuid)!;
    assert.ok(info);
    return {host,objects:applyInstanceOverrides(common,host,host[(info.instance as ObjRef).__id__])};
}
