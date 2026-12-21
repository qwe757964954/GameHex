/**
 * 开箱表演的**层级口径**（2026-10-29 用户：「打开宝箱的特效应该在宝箱的上层，
 * 奖励资源的 icon 的下层显示，现在被宝箱遮挡了」；2026-12-15 修正彩虹光柱层级）。
 *
 * 这几条不是"手感"，是需求本身 —— 而层级只活在 prefab 的 `_children` 数组里
 * （运行时没人 `setSiblingIndex`），所以在 **prefab 数据**上钉，而不是去 grep 源码：
 *
 *  1. `Chest` 必须排在 `Stars` / `Rays` / `Glow` **之前**（箱体在下、箱口特效在上）；
 *  2. `Fountain`（喷出来的奖励图标）必须是 `Stage` 的**最后一个**孩子（压在所有光效之上）；
 *  3. `Beam`（中档白色光柱）留在 `Chest` **之后**（贯通到屏幕顶的背景光，翻上去会把箱体糊白）；
 *  4. `Rainbow`（强档彩虹光束）必须排在 `Chest` **之前**（在箱体图层上方） ——
 *     用户 2026-12-15：「彩虹光柱应该在箱子的图层上方，现在被箱子遮挡了」；
 *  5. 巡逻读条内联在 `Stage` 的 `Glow` 与 `Fountain` 之间。
 *
 * ⚠️ 为什么必须读 prefab 而不是读视图源码：视图只拿引用，**一句顺序也不写**。
 *   顺序被改时源码一个字都不变、运行时也不报错，只有"光效又被箱子挡住"这一个症状。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

interface IPrefabRef { __id__: number }
interface IPrefabObject {
    readonly __type__: string;
    readonly _name?: string | null;
    readonly _children?: IPrefabRef[];
    readonly _components?: IPrefabRef[];
    readonly _prefab?: { readonly asset?: { readonly __uuid__?: string } };
    readonly data?: IPrefabRef;
    readonly [field: string]: unknown;
}

const PREFAB_PATH = 'assets/resources/ui/main/MainTerritoryMap.prefab';

const OBJECTS = JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as IPrefabObject[];
const BAR_OBJECTS = OBJECTS;

/** 节点名标签（TerritoryChestSettleBar 已内联进 MainTerritoryMap.prefab）。 */
function nodeLabel(objects: readonly IPrefabObject[], ref: IPrefabRef): string {
    const node = objects[ref.__id__];
    return String(node?._name);
}

/** 子节点名（按数组顺序 = 渲染顺序，越靠后越在上）。 */
function childNames(objects: readonly IPrefabObject[], node: IPrefabObject): string[] {
    return (node._children ?? []).map((ref) => nodeLabel(objects, ref));
}

/** 按名字取节点（找不到直接炸：这个测试的存在前提就是结构契约成立）。 */
function nodeByName(objects: readonly IPrefabObject[], name: string): IPrefabObject {
    const node = objects.find((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.ok(node, `prefab 里找不到节点 ${name}（结构被改过？）`);
    return node;
}

/** 节点上挂的组件类型名列表。 */
function componentTypes(objects: readonly IPrefabObject[], node: IPrefabObject): string[] {
    return (node._components ?? []).map((ref) => String(objects[ref.__id__]?.__type__));
}

/** 按类型取组件（找不到直接炸：结构契约成立是用例前提）。 */
function componentOf(objects: readonly IPrefabObject[], node: IPrefabObject, type: string): Record<string, any> {
    const comp = (node._components ?? [])
        .map((ref) => objects[ref.__id__] as Record<string, any>)
        .find((candidate) => candidate.__type__ === type);
    assert.ok(comp, `${node._name} 上缺 ${type}`);
    return comp!;
}

/** 编辑器压缩 uuid：前 5 个 hex 原样 + 其余 27 个 hex 每 3 个编 2 个 base64 字符 = 23 位。 */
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

const CHEST_VIEW_CID = compressUuid(JSON.parse(
    readFileSync('assets/script/app/territory/view/TerritoryChestView.ts.meta', 'utf8'),
).uuid);

const ROOT = nodeByName(OBJECTS, 'TerritoryChest');
const STAGE = (ROOT._children ?? [])
    .map((ref) => OBJECTS[ref.__id__])
    .find((node) => node._name === 'Stage');
assert.ok(STAGE, 'prefab 里找不到 TerritoryChest/Stage');

test('Stage 的渲染顺序：光柱 → 箱体 → 彩虹 → 箱口特效 → 读条 → 奖励图标', () => {
    // 整条链写成一条断言（而不是只测"相对序"）：多插一层光效、或谁把顺序挪错位，都必须在这里露头。
    // 读条内联在 Stage 中，压住所有光效；奖励图标仍是最上层；彩虹在箱体之上（用户 2026-12-15 修正）。
    assert.deepEqual(childNames(OBJECTS, STAGE!),
        ['Beam', 'Chest', 'Rainbow', 'Stars', 'Rays', 'Glow', 'TerritoryChestSettleBar', 'Fountain']);
});

test('箱口特效在箱体之上（不是"被宝箱遮挡"）', () => {
    const order = childNames(OBJECTS, STAGE!);
    const chest = order.indexOf('Chest');
    assert.ok(chest >= 0, 'Stage 下缺 Chest');
    for (const name of ['Stars', 'Rays', 'Glow']) {
        const index = order.indexOf(name);
        assert.ok(index >= 0, `Stage 下缺 ${name}`);
        assert.ok(index > chest,
            `${name} 排在第 ${index} 位、Chest 在第 ${chest} 位 ⇒ ${name} 被箱体挡住了；`
            + '用户口径是「打开宝箱的特效应该在宝箱的上层」');
    }
});

test('奖励图标压在所有光效之上（Stage 最后一个孩子）', () => {
    const order = childNames(OBJECTS, STAGE!);
    assert.equal(order[order.length - 1], 'Fountain',
        `Fountain 必须最后一个渲染（当前顺序 ${order.join(' → ')}）；`
        + '光效盖住奖励图标就是本末倒置 —— 玩家最先要读到的是"拿到了什么"');
});

test('光柱留箱体之下、彩虹在箱体之上（2026-12-15 用户修正：彩虹不许被箱子遮挡）', () => {
    // `Beam` 是从箱口一直铺到屏幕顶的实心填充（箱口那段宽 36px、alpha 到 235），
    // 画在箱子前面就是一条白带横穿箱体 —— 中档保留「光从箱子后面射出来」。
    // `Rainbow`（强档彩虹光束）反过来：用户截图里彩虹被箱盖挡掉了下半截，
    // 明确要求「彩虹光柱应该在箱子的图层上方」。
    const order = childNames(OBJECTS, STAGE!);
    const chest = order.indexOf('Chest');
    const beam = order.indexOf('Beam');
    const rainbow = order.indexOf('Rainbow');
    assert.ok(beam >= 0 && beam < chest,
        `Beam 不该跑到 Chest 前面（当前 ${beam} vs ${chest}）：它是背景光，"光从箱子后面射出来"才是对的`);
    assert.ok(rainbow >= 0 && rainbow > chest,
        `Rainbow 必须排在 Chest 之后（当前 ${rainbow} vs ${chest}）：用户要求彩虹光柱在箱子图层上方`);
});

test('Root 顺序：暗角 → 镜头层 → 飞出图标（飞向资源栏的图标不被宝箱 / 光效盖住）', () => {
    assert.deepEqual(childNames(OBJECTS, ROOT), ['Backdrop', 'Stage', 'Fly']);
    const order = childNames(OBJECTS, ROOT);
    assert.equal(order[order.length - 1], 'Fly', 'Fly 必须最后渲染');
});

test('结构契约：视图要的节点与组件都在', () => {
    // 视图里这些引用全是"找不到就抛出"，少一个就是启动即崩 —— 在数据侧镜像一遍，让 CI 先炸。
    assert.deepEqual(componentTypes(OBJECTS, nodeByName(OBJECTS, 'Backdrop')), ['cc.UITransform', 'cc.Sprite']);
    assert.ok(componentTypes(OBJECTS, nodeByName(OBJECTS, 'Glow')).includes('cc.Sprite'),
        'Glow 上缺 cc.Sprite（使用通用软光晕贴图）');
    for (const name of ['Stars', 'Rays']) {
        assert.ok(componentTypes(OBJECTS, nodeByName(OBJECTS, name)).includes('cc.Graphics'),
            `${name} 上缺 cc.Graphics（视图每帧 clear + 重画）`);
    }
    assert.ok(componentTypes(OBJECTS, nodeByName(OBJECTS, 'Beam')).includes('cc.Graphics'), 'Beam 上缺 cc.Graphics');
    assert.ok(componentTypes(OBJECTS, nodeByName(OBJECTS, 'Rainbow')).includes('cc.Graphics'), 'Rainbow 上缺 cc.Graphics');

    const chest = nodeByName(OBJECTS, 'Chest');
    assert.ok(componentTypes(OBJECTS, chest).includes('cc.UIOpacity'),
        'Chest 上缺 cc.UIOpacity（收尾淡出写在这个节点上）');
    assert.deepEqual(childNames(OBJECTS, chest), ['ChestArt']);
    const chestArt = nodeByName(OBJECTS, 'ChestArt');
    assert.ok(componentTypes(OBJECTS, chestArt).includes('cc.Sprite'), 'ChestArt 上缺 cc.Sprite（一张图换帧）');
    assert.ok(componentTypes(OBJECTS, chestArt).includes('cc.UITransform'), 'ChestArt 上缺 cc.UITransform');
});

test('喷泉模板：Fountain 下只有一个 inactive 的 46×46 FountainSlot（代码只实例化）', () => {
    // 2026-11-30 迁移：喷泉槽位不再由代码 `new Node` + `addComponent` 拼；
    // 静态表现（46×46、Sprite CUSTOM / trim=false、UIOpacity）全在模板里。
    const fountain = nodeByName(OBJECTS, 'Fountain');
    assert.deepEqual(childNames(OBJECTS, fountain), ['FountainSlot'], 'Fountain 下只该有模板，运行时实例由代码追加');
    const slot = nodeByName(OBJECTS, 'FountainSlot');
    assert.equal(slot._active, false, '模板必须 inactive（否则预览/开局会多一颗空图标）');
    const slotTypes = componentTypes(OBJECTS, slot);
    assert.ok(slotTypes.includes('cc.UITransform') && slotTypes.includes('cc.Sprite') && slotTypes.includes('cc.UIOpacity'));

    const transform = componentOf(OBJECTS, slot, 'cc.UITransform');
    assert.deepEqual(
        { width: transform._contentSize.width, height: transform._contentSize.height },
        { width: 46, height: 46 },
        '喷泉粒子基准尺寸 46×46',
    );
    const sprite = componentOf(OBJECTS, slot, 'cc.Sprite');
    assert.equal(sprite._sizeMode, 0, 'CUSTOM：尺寸由 46×46 决定，不跟原图');
    assert.equal(sprite._isTrimmedMode, false, '不裁透明边');
    assert.equal(sprite._spriteFrame, null, '图标由奖励帧注入');
    assert.equal(componentOf(OBJECTS, slot, 'cc.UIOpacity')._opacity, 255);
});

test('巡逻读条：结构 / 尺寸 / 位置 / 字号全在独立 prefab（代码只写进度）', () => {
    // 2026-12-07 迁移：读条不再运行时搭树、也不再塞进 `TerritoryChest.prefab`，
    // 而是独立的 `TerritoryChestSettleBar.prefab`（`TerritoryChestSettleBarView` 是它的根组件）。
    // 底槽 133×16、填充 129×12、整组 1.22 倍、箱口下 58px、18px 加粗描边 —— 都在这份数据里。
    const bar = nodeByName(BAR_OBJECTS, 'TerritoryChestSettleBar');
    assert.equal(bar._active, false, '读条初始收起（没有 readout 时不许先露一条空槽）');
    assert.deepEqual(childNames(BAR_OBJECTS, bar), ['Track', 'Fill', 'Percent', 'Tier'],
        '渲染序：底槽 → 填充 → 百分比 → 档位文案');

    const layout = bar as Record<string, any>;
    assert.deepEqual(
        { width: componentOf(BAR_OBJECTS, bar, 'cc.UITransform')._contentSize.width,
            height: componentOf(BAR_OBJECTS, bar, 'cc.UITransform')._contentSize.height },
        { width: 133, height: 16 },
        '整组尺寸 = 底槽原生 133×16',
    );
    assert.equal(layout._lpos.y, -58, '条心在箱口下方 58px（箱子可见高 67 ⇒ 底沿 -34，留 24px 缝）');
    assert.ok(Math.abs(layout._lscale.x - 1.22) < 1e-9,
        '整组 1.22 倍：原生 133 挂在小箱子（可见 84）底下会窄一圈');
    assert.equal(componentOf(BAR_OBJECTS, bar, 'cc.UIOpacity')._opacity, 255);

    const track = nodeByName(BAR_OBJECTS, 'Track');
    const trackTransform = componentOf(BAR_OBJECTS, track, 'cc.UITransform');
    assert.deepEqual({ width: trackTransform._contentSize.width, height: trackTransform._contentSize.height },
        { width: 133, height: 16 }, '底槽与底图同尺寸');
    const trackSprite = componentOf(BAR_OBJECTS, track, 'cc.Sprite');
    assert.equal(trackSprite._sizeMode, 0, 'CUSTOM：尺寸由 133×16 决定，不跟原图');
    assert.equal(trackSprite._isTrimmedMode, false, '不裁透明边');
    assert.equal(trackSprite._spriteFrame, null, '底图由页面 setSettleBarArt 注入');

    const fill = nodeByName(BAR_OBJECTS, 'Fill');
    const fillTransform = componentOf(BAR_OBJECTS, fill, 'cc.UITransform');
    assert.deepEqual({ width: fillTransform._contentSize.width, height: fillTransform._contentSize.height },
        { width: 129, height: 12 }, '填充比底槽左右各内缩 2（那圈描边是给填充留的）');
    assert.ok(componentTypes(BAR_OBJECTS, fill).includes('cc.Sprite'), '填充是九宫格 Sprite（prim_round_rect 染色）');

    const percent = nodeByName(BAR_OBJECTS, 'Percent');
    const percentTransform = componentOf(BAR_OBJECTS, percent, 'cc.UITransform');
    assert.deepEqual({ x: percentTransform._anchorPoint.x, y: percentTransform._anchorPoint.y }, { x: 0, y: 0.5 },
        '百分比必须左中锚：居中锚 + 左对齐会让「50%」从条心开始写、一半压在填充上');
    assert.equal((percent as Record<string, any>)._lpos.x, 75.5, '贴在条右端外侧（66.5 + 9）');
    assert.equal(percentTransform._contentSize.width, 96, '文本框只用于排版，不裁剪');
    const percentLabel = componentOf(BAR_OBJECTS, percent, 'cc.Label');
    assert.equal(percentLabel._horizontalAlign, 0, '左对齐');
    assert.equal(percentLabel._fontSize, 18);
    assert.equal(percentLabel._isBold, true, '草地是亮绿，白字必须加粗 + 描边');
    assert.equal(percentLabel._enableOutline, true);
    assert.equal(percentLabel._outlineWidth, 2);

    const tier = nodeByName(BAR_OBJECTS, 'Tier');
    assert.equal((tier as Record<string, any>)._lpos.y, -21, '档位艺术字挂在条下方（8 + 13）');
    // 2026-12-15 第 228 批：档位文字 Label 换成艺术字 Sprite（四档按比例切图）
    const tierTypes = componentTypes(BAR_OBJECTS, tier);
    assert.ok(tierTypes.includes('cc.Sprite'), 'Tier 缺 cc.Sprite（四档艺术字）');
    assert.ok(tierTypes.includes('cc.UIOpacity'), 'Tier 缺 cc.UIOpacity（切档淡入淡出）');
    assert.equal(tierTypes.includes('cc.Label'), false, 'Tier 旧 Label 必须撤掉，不许两套并存');
    const tierSprite = componentOf(BAR_OBJECTS, tier, 'cc.Sprite');
    assert.equal(tierSprite._sizeMode, 0, 'CUSTOM：尺寸按图片宽高比由视图写');
    assert.equal(tierSprite._isTrimmedMode, false, '不裁透明边');
    assert.equal(tierSprite._spriteFrame, null, '艺术字由页面 setSettleTierArt 注入');
    assert.equal(componentOf(BAR_OBJECTS, tier, 'cc.UIOpacity')._opacity, 255);
});

test('读条组件引用：根组件六个引用都指向本 prefab 内的节点/组件', () => {
    const bar = nodeByName(BAR_OBJECTS, 'TerritoryChestSettleBar');
    const comps = (bar._components ?? []).map((ref) => BAR_OBJECTS[ref.__id__] as Record<string, any>);
    const view = comps.find((comp) => comp.track !== undefined);
    assert.ok(view, '读条根节点缺 TerritoryChestSettleBarView（六个引用一个都没有）');

    const expectComp = (ref: { __id__: number }, type: string, nodeName: string): void => {
        const comp = BAR_OBJECTS[ref.__id__] as Record<string, any>;
        assert.equal(comp.__type__, type, `${nodeName} 引用类型不对`);
        assert.equal((BAR_OBJECTS[comp.node.__id__] as Record<string, any>)._name, nodeName);
    };

    expectComp(view!.track, 'cc.Sprite', 'Track');
    expectComp(view!.fill, 'cc.Sprite', 'Fill');
    expectComp(view!.fillTransform, 'cc.UITransform', 'Fill');
    expectComp(view!.percentLabel, 'cc.Label', 'Percent');
    expectComp(view!.tierSprite, 'cc.Sprite', 'Tier');
    expectComp(view!.tierTransform, 'cc.UITransform', 'Tier');
    expectComp(view!.tierOpacity, 'cc.UIOpacity', 'Tier');
    expectComp(view!.barOpacity, 'cc.UIOpacity', 'TerritoryChestSettleBar');
});

test('固定引用：Root 上挂 TerritoryChestView，且每个引用都指向预期节点/组件', () => {
    // 引用一旦指错（比如 backdrop 拖到 beam），代码不报错、只是"光效画在错误的节点上"。
    // 在 prefab 数据侧逐个对账。
    const views = (ROOT._components ?? [])
        .map((ref) => OBJECTS[ref.__id__] as Record<string, any>)
        .filter((comp) => comp.__type__ === CHEST_VIEW_CID);
    assert.equal(views.length, 1, 'Root 必须且只挂一个 TerritoryChestView');
    const view = views[0];

    const expectNode = (ref: { __id__: number }, name: string): void => {
        const node = OBJECTS[ref.__id__] as Record<string, any>;
        assert.equal(node.__type__, 'cc.Node', `${name} 引用不是节点`);
        assert.equal(node._name, name);
    };
    const expectComp = (ref: { __id__: number }, type: string, nodeName: string): void => {
        const comp = OBJECTS[ref.__id__] as Record<string, any>;
        assert.equal(comp.__type__, type, `${nodeName} 引用类型不对`);
        assert.equal((OBJECTS[comp.node.__id__] as Record<string, any>)._name, nodeName);
    };

    expectComp(view.rootTransform, 'cc.UITransform', 'TerritoryChest');
    for (const name of ['Backdrop', 'Glow']) {
        const key = name.toLowerCase();
        expectComp(view[key], 'cc.Sprite', name);
    }
    for (const name of ['Beam', 'Rainbow', 'Stars', 'Rays']) {
        const key = name.toLowerCase();
        expectComp(view[key], 'cc.Graphics', name);
    }
    expectNode(view.stage, 'Stage');
    expectNode(view.chest, 'Chest');
    expectNode(view.chestArt, 'ChestArt');
    expectComp(view.chestSprite, 'cc.Sprite', 'ChestArt');
    expectComp(view.chestTransform, 'cc.UITransform', 'ChestArt');
    expectComp(view.chestOpacity, 'cc.UIOpacity', 'Chest');
    expectNode(view.fountain, 'Fountain');
    expectNode(view.flyLayer, 'Fly');
    expectNode(view.flyTemplate, 'FlySlot');
    expectNode(view.fountainTemplate, 'FountainSlot');
    assert.equal(view.catchTopInset, 46, '默认落点距屏幕上沿 46px');

    // 读条已直接内联为 Stage 下的 TerritoryChestSettleBar 子节点。
    const barNode = OBJECTS[view.settleBarNode.__id__] as Record<string, any>;
    assert.equal(barNode.__type__, 'cc.Node', 'settleBarNode 引用不是节点');
    assert.equal(barNode._name, 'TerritoryChestSettleBar',
        'settleBarNode 必须指向合入后的 TerritoryChestSettleBar 节点');
});
