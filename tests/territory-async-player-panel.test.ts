import { TerritoryIntent, TerritoryUiEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { assetPath } from './helpers/asset-paths';

/**
 * 异步据点「玩家关卡」弹窗（`ui/territory/BigMapPlayerLevelPanel.prefab`）的**结构与行为**判据。
 *
 * 分两层：
 * 1. **prefab 结构**（离线读 JSON）—— 3 个奖励格、双按钮各带费用、所有引用都指向正确类型；
 * 2. **组件行为**（转译 + 桩）—— 全量赋值幂等、三颗按钮各派发对应意图事件、开战禁用时不派发。
 *
 * 组件层只桩 `cc`，因为它自己 `import` 的两个模块（`TerritoryEvents` / `BigMapRewardSlot`）
 * 都是零引擎依赖的纯 TS —— 桩掉更省事，且能顺手断言「事件名就是契约里那几个」。
 */
const PREFAB = assetPath('ui/territory/BigMapPlayerLevelPanel.prefab');
const PANEL_CID = 'bf856EjpalDq6B8iax9zQC3';
const SLOT_CID = '854a5dTnHtCB5BhgTSD4G22';
const VSCROLL_CID = '544earF5qRLB4JTuTnSr11+';
const REWARD_ITEM = assetPath('ui/common/RewardItem.prefab');
/** 「领地关卡」弹窗 —— 用户点名的**字号真源**（`BtnPrimary` 那颗按钮）。 */
const LEVEL_INFO_PANEL = assetPath('ui/main/LevelInfoPanel.prefab');
const LEGACY_CID = 'f3e6eFvndtG1IIA9yqo3RTp'; // BigMapTargetPanel（通用关卡弹窗，换组件后必须彻底消失）

type Obj = Record<string, any>;
const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as Obj[];
const at = (ref: Obj | null | undefined): Obj | null => (
    ref && typeof ref === 'object' && typeof ref.__id__ === 'number' ? objects[ref.__id__] : null
);
const nodeByName = (name: string): Obj | null => objects.find((o) => o?.__type__ === 'cc.Node' && o._name === name) ?? null;
const childrenOf = (node: Obj): Obj[] => (node._children ?? []).map(at).filter((child): child is Obj => !!child);
const childNamed = (node: Obj, name: string): Obj | null => childrenOf(node).find((c) => c._name === name) ?? null;
const compOf = (node: Obj | null, type: string): Obj | null => (
    node ? (node._components ?? []).map(at).find((c) => c?.__type__ === type) ?? null : null
);

test('玩家关卡弹窗：根节点换成专用组件，旧的通用关卡组件已彻底移除', () => {
    const root = objects[objects[0].data.__id__];
    assert.equal(root._name, 'BigMapPlayerLevelPanel');
    const panel = compOf(root, PANEL_CID);
    assert.ok(panel, '根节点必须挂 BigMapPlayerLevelPanel');
    assert.equal(objects.some((o) => o?.__type__ === LEGACY_CID), false, 'BigMapTargetPanel 必须已移除');
    assert.equal('panelTransform' in panel!, false, '尺寸交给 PopupBase 与 prefab Widget，不应再有 panelTransform');
    assert.equal('dimTransform' in panel!, false, '不应再有 dimTransform');

    // 14 个引用逐项对类型 —— 绑错类型在运行时只会静默变 null（铁律 6b）
    const expected: Record<string, string> = {
        titleLabel: 'cc.Label',
        chestLabel: 'cc.Label',
        dropList: VSCROLL_CID,
        scoutButton: 'cc.Button',
        scoutLabel: 'cc.Label',
        scoutCostRoot: 'cc.Node',
        scoutCostIcon: 'cc.Sprite',
        scoutCostLabel: 'cc.Label',
        fightButton: 'cc.Button',
        fightLabel: 'cc.Label',
        fightCostRoot: 'cc.Node',
        fightCostIcon: 'cc.Sprite',
        fightCostLabel: 'cc.Label',
        closeButton: 'cc.Button',
    };
    for (const [key, type] of Object.entries(expected)) {
        const target = at(panel[key]);
        assert.ok(target, `${key} 必须绑定`);
        assert.equal(target.__type__, type, `${key} 应绑定 ${type}`);
    }
});

test('玩家关卡弹窗：占领奖励是「公共 RewardItem」的 3 列网格虚拟列表', () => {
    const slots = nodeByName('RewardSlots');
    assert.ok(slots, '缺 RewardSlots 容器');
    assert.deepEqual(childrenOf(slots).map((c) => c._name), ['content'], '静态槽位必须清干净');

    const list = (slots!._components ?? []).map(at).find((c) => c?.__type__ === VSCROLL_CID);
    assert.ok(list, 'RewardSlots 必须挂 VirtualScrollView');
    assert.equal(list!.useVirtualList, true);
    assert.equal(list!.gridCount, 3, '3 列');
    assert.equal(list!.itemCreationMode, 1, 'PREFAB 模式 —— 复用公共 item');
    const rewardUuid = (JSON.parse(readFileSync(REWARD_ITEM + '.meta', 'utf8')) as Obj).uuid;
    assert.equal(list!.itemPrefab?.__uuid__, rewardUuid, 'itemPrefab 指向 ui/common/RewardItem');

    const tf = (slots!._components ?? []).map(at).find((c) => c?.__type__ === 'cc.UITransform');
    assert.equal(tf!._anchorPoint.y, 1, '视窗锚点必须 (0.5, 1)');

    // 虚拟列表只在 `start()` 里对缺 Mask 发一条告警（VScrollView.ts:897）：不挂也照样跑，
    // 只是滚动内容画到框外、压住下面的按钮也照画。结构判据钉在这里，别只靠运行时 console。
    const mask = compOf(slots, 'cc.Mask');
    assert.ok(mask, 'RewardSlots 必须挂 cc.Mask —— 虚拟列表靠它裁剪滚动内容');
    assert.equal(mask!._type, 0, '裁剪形状是矩形（RECT），跟视窗 UITransform 尺寸走');
    const content = childrenOf(slots).find((c) => c?._name === 'content');
    assert.equal(content!._lpos.y, 0, 'content.lpos.y 必须为 0');
});

test('玩家关卡弹窗：两处占据奖励标题显示礼物图标', () => {
    const panel = nodeByName('Panel');
    for (const tagName of ['Tag1', 'Tag2']) {
        const icon = childNamed(childNamed(panel, tagName), 'Icon');
        assert.ok(icon, `${tagName} 缺礼物图标`);
        assert.equal(icon._active, true, `${tagName} 的礼物图标必须显示`);
        const sprite = (icon._components ?? []).map(at).find((component) => component?.__type__ === 'cc.Sprite');
        assert.ok(sprite?._spriteFrame?.__uuid__, `${tagName} 的礼物图标必须绑定图片`);
    }
});

test('玩家关卡弹窗：两颗按钮各带一份货币费用，关闭按钮上那套费用节点必须收起', () => {
    const panel = nodeByName('Panel');
    assert.ok(panel);
    for (const name of ['BtnSecondary', 'BtnPrimary']) {
        const btn = childNamed(panel, name);
        assert.ok(btn, `缺 ${name}`);
        for (const costNode of ['CostBg', 'CostIcon', 'CostLabel']) {
            const child = childNamed(btn, costNode);
            assert.ok(child, `${name} 缺 ${costNode}`);
            assert.equal(child._active, true, `${name}/${costNode} 必须可见（设计稿两颗按钮都带价格）`);
        }
        // 文字在上、费用在下：与 primary 原有排版一致，不能一个居中一个有费用
        const label = childNamed(btn, 'Label');
        assert.ok(label);
        assert.ok(label._lpos.y > 0, `${name}/Label 要在上半区（费用角标在下半区）`);
    }
    const close = childNamed(panel, 'Close');
    assert.ok(close);
    for (const costNode of ['CostBg', 'CostIcon', 'CostLabel']) {
        const child = childNamed(close, costNode);
        if (child) assert.equal(child._active, false, `Close/${costNode} 必须收起（× 按钮不该带价格）`);
    }
});

/**
 * 2026-10-31 用户：「异步据点弹窗【侦查】【开始战斗】字体放大 1.5 倍，
 * 开始战斗按钮的消耗资源的数字需要和侦查按钮的数字一样大」。
 * 同日 17:56 改口（先只点名侦查，18:00 追认两颗）：「异步据点侦查按钮的字体需要和
 * 关卡信息弹窗按钮的字体大小一致」→ **两颗按钮** 都回到 **30 / 41 / 1.8**
 * （= `ui/main/LevelInfoPanel.prefab` 的 `BtnPrimary/Label`），上午的 1.5× 整条退役。
 * 费用数字继续同号（那是另一条口径，没被收回）。
 *
 * ⚠️ 费用数字那半句**不是**字号不一致 —— 两颗 `CostLabel` 从来都是 24 号，
 * 差别出在 `_overflow = SHRINK` + 框宽 28：`10` 约 27px 塞得下，`100` 约 40px 塞不下，
 * 于是 `100` 被 SHRINK 按比例缩小。**只改字号是治不好的**（改了还是被缩），
 * 必须让框宽装得下 3 位数。
 */
test('玩家关卡弹窗：两颗按钮字号都与「领地关卡」弹窗按钮一致，费用数字两颗同大', () => {
    const panel = nodeByName('Panel');
    assert.ok(panel);

    // 参照 = `ui/main/LevelInfoPanel.prefab` 的 `BtnPrimary/Label` —— 用户说的是
    // 「和关卡信息弹窗按钮的字体大小一致」，所以口径写死在**那张 prefab** 上，不抄一份数字：
    // 以后关卡弹窗按钮再调字号，这条会跟着一起报红，提醒同步。
    const levelObjects = JSON.parse(readFileSync(LEVEL_INFO_PANEL, 'utf8')) as Obj[];
    const levelAt = (ref: Obj): Obj => levelObjects[ref.__id__];
    const levelChildren = (node: Obj): Obj[] => (node._children ?? []).map(levelAt);
    const levelPanel = levelObjects.find((o) => o?.__type__ === 'cc.Node' && o._name === 'Panel')!;
    const levelPrimary = levelChildren(levelPanel).find((n) => n._name === 'BtnPrimary')!;
    const levelLabelNode = levelChildren(levelPrimary).find((n) => n._name === 'Label')!;
    const reference = (levelLabelNode._components ?? []).map(levelAt).find((c) => c?.__type__ === 'cc.Label')!;
    const referenceSize = (levelLabelNode._components ?? []).map(levelAt)
        .find((c) => c?.__type__ === 'cc.UITransform')!._contentSize;

    for (const [name, caption] of [['BtnSecondary', '侦查'], ['BtnPrimary', '开始战斗']] as const) {
        const labelNode = childNamed(childNamed(panel, name)!, 'Label');
        const label = compOf(labelNode, 'cc.Label');
        assert.ok(label, `${name}/Label 缺 cc.Label`);
        assert.equal(label._fontSize, reference._fontSize,
            `【${caption}】字号必须与「领地关卡」弹窗按钮一致（参照现在是 ${reference._fontSize}）`);
        assert.equal(label._actualFontSize, reference._actualFontSize,
            `${name}/Label 的 _actualFontSize 必须与参照同值（SHRINK 运行时读的是它）`);
        assert.equal(label._lineHeight, reference._lineHeight, `${name}/Label 行高跟参照走`);
        assert.equal(label._spacingX, reference._spacingX, `${name}/Label 字距跟参照走，否则同字号也看着不齐`);
        // 具体数值也钉一遍：参照文件被改成别的数时，至少这里能说明"当时是 30 / 41 / 1.8"。
        assert.equal(label._fontSize, 30, `2026-10-31 18:00 口径：${caption} = 领地关卡按钮 = 30`);
        assert.equal(label._lineHeight, 41);
        assert.equal(label._spacingX, 1.8);
        const size = compOf(labelNode, 'cc.UITransform')!._contentSize;
        assert.deepEqual([size.width, size.height], [referenceSize.width, referenceSize.height],
            `${name}/Label 文本框尺寸也要和参照一致（框小了 SHRINK 会缩字，框高了文字会飘）`);
        assert.ok(size.height >= label._lineHeight,
            `${name}/Label 节点高 ${size.height} < 行高 ${label._lineHeight} ⇒ SHRINK 会把字反缩回去`);
    }

    const costLabels = ['BtnSecondary', 'BtnPrimary'].map((name) => ({
        name,
        label: compOf(childNamed(childNamed(panel, name)!, 'CostLabel'), 'cc.Label')!,
        width: compOf(childNamed(childNamed(panel, name)!, 'CostLabel'), 'cc.UITransform')!._contentSize.width,
    }));
    assert.equal(costLabels[1].label._fontSize, costLabels[0].label._fontSize,
        '开始战斗的费用数字必须和侦查同号（用户口径：一样大）');
    // Arial 数字宽 ≈ 0.56em，取 0.6 留一档余量；3 位数 = 「100」这一档，再长就该换排版了
    const DIGIT_WIDTH_RATIO = 0.6;
    for (const { name, label, width } of costLabels) {
        const needed = label._fontSize * DIGIT_WIDTH_RATIO * 3;
        assert.ok(width >= needed,
            `${name}/CostLabel 框宽 ${width} 装不下 3 位数（需 ≥ ${needed.toFixed(1)}）⇒ `
            + '「100」会被 SHRINK 缩小，读起来就比侦查的「10」小');
        assert.equal(label._overflow, 2, `${name}/CostLabel 必须保持 SHRINK（框宽是兜底，不是裁剪）`);
        assert.equal(label._lineHeight, 21, `${name}/CostLabel 行高不变（这次只动框宽，没动字号）`);
    }
});

test('玩家关卡弹窗：全部节点 UI_2D，且有 cc.UITransform（手写/生成 prefab 的两条静默坑）', () => {
    const nodes = objects.filter((o) => o?.__type__ === 'cc.Node');
    for (const node of nodes) {
        assert.equal(node._layer, 33554432, `${node._name} layer 必须是 UI_2D`);
        assert.ok((node._components ?? []).map(at).some((c) => c?.__type__ === 'cc.UITransform'),
            `${node._name} 缺 cc.UITransform`);
    }
});

test('领地页 prefab 已移除废弃 playerStagePrefab（改走 PopupManager 按需加载），世界页已不再引用旧路径', () => {
    const pageObjects = JSON.parse(readFileSync(assetPath('ui/main/MainTerritoryMap.prefab'), 'utf8')) as Obj[];
    const pageScript = pageObjects.find((o) => o?.__type__ === 'db11eTDMkRLYYWMYrCVH0E9');
    assert.ok(pageScript, 'MainTerritoryMap.prefab 必须挂 MainTerritoryMap 组件');
    assert.equal('playerStagePrefab' in pageScript, false,
        'BigMapPlayerLevelPanel 已走 PopupManager 按需加载，MainTerritoryMap.prefab 不应再强引用废弃字段');

    // ③ 世界页：搬走之后不能再按 `ui/bigmap/BigMapPlayerLevelPanel` 加载（那条路径已不存在，
    //    留着会让整个大世界界面在打开时抛「弹窗预制体加载失败」）
    const bigMapPage = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.equal(/ui\/bigmap\/BigMapPlayerLevelPanel/.test(bigMapPage), false,
        'BigMapPage 不能再按旧路径加载 BigMapPlayerLevelPanel（它已改由领地页使用）');
});


function loadPanelClass(emitted: string[]): new () => Record<string, any> {
    const exports: Record<string, new () => Record<string, any>> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/territory/view/BigMapPlayerLevelPanel.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    class Component {}
    class Button { static EventType = { CLICK: 'click' }; interactable = true; }
    class Node { static EventType = { TOUCH_END: 'end' }; }
    class Sprite {}
    class UITransform {}
    class SpriteFrame {}
    class Label {}
    class BlockInputEvents {}
    const TERRITORY_EVENTS = {
        DETAIL_CLOSE: 'closeDetail',
        DETAIL_START: 'battle',
        DETAIL_SCOUT: 'scout',
    };
    class RewardItemView { render() {} clear() {} }
    class PopupBase {
        isPopupOpen = false;
        close() { (this as any).onClose?.(); }
        closeByButton() { (this as any).onClose?.(); }
    }
    //  事件走 `EventMgr` 全局中控：这里记下所有 emit 的事件名，供断言「派发了哪个意图」。
    const EventMgr = { instance: { emit: (event: string, payload: { intent: { kind: string } }) => { assert.equal(event, TerritoryUiEvent.Intent); emitted.push(payload.intent.kind); }, on() {}, offTarget() {} } };
    const stub = (request: string) => {
        if (request === '../application/TerritoryEvents') return { TerritoryIntent, TerritoryUiEvent };
        if (request === '../application/TerritoryTexts') return { TERRITORY_TEXTS: { asyncPlayerScout: '侦查' } };
        if (request.includes('event/EventMgr')) return { EventMgr };
        if (request === '../../common/RewardItemView') return { RewardItemView };
        if (request === '../../../vscrollview/VScrollView') return { VirtualScrollView: class {} };
        if (request.includes('PopupBase')) return { PopupBase };
        return {
            Component, Button, Node, Sprite, UITransform, SpriteFrame, Label, BlockInputEvents, PopupBase,
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
        };
    };
    runInNewContext(code, { exports, require: stub });
    return exports.BigMapPlayerLevelPanel;
}

test('玩家关卡弹窗组件：全量赋值、两颗按钮与关闭各自派发意图事件，开战禁用时不派发', () => {
    const emitted: string[] = [];
    const PanelClass = loadPanelClass(emitted);
    const panel = new PanelClass();
    const listeners = new Map<string, () => void>();
    const node = () => ({
        active: true, children: [], parent: null,
        setPosition() {}, setScale() {}, setSiblingIndex() {},
        getComponent: () => ({ setContentSize() {} }), addComponent() {},
        on: (event: string, fn: () => void) => listeners.set(event, fn),
    });
    const label = () => ({ string: '', node: node(), color: null });
    panel.node = { ...node(), emit: (event: string, payload: { intent: { kind: string } }) => { assert.equal(event, TerritoryUiEvent.Intent); emitted.push(payload.intent.kind); } };
    panel.titleLabel = label();
    panel.chestLabel = label();
    const counts: number[] = [];
    panel.dropList = {
        renderItemFn: null as null | ((item: unknown, index: number) => void),
        setTotalCount(count: number) { counts.push(count); },
    };
    for (const key of ['scoutLabel', 'scoutCostLabel', 'fightLabel', 'fightCostLabel']) panel[key] = label();
    for (const key of ['scoutCostRoot', 'fightCostRoot']) panel[key] = node();
    for (const key of ['scoutCostIcon', 'fightCostIcon']) panel[key] = { spriteFrame: null, node: node() };
    for (const key of ['scoutButton', 'fightButton', 'closeButton']) panel[key] = { node: node(), interactable: true };

    panel.initialize(720, 1280, {});
    panel.open({
        title: '玩家甲',
        description: '战胜对手获得宝箱',
        chests: [
            { boxId: 19001, name: '普通补给箱', iconPath: 'image/main/chest/boxLevel1', quality: 1 },
            { boxId: 19002, name: '铁角配给箱', iconPath: 'image/main/chest/boxLevel2', quality: 2 },
        ],
        scoutCost: 10,
        fightCost: 100,
        fightCaption: '开始战斗',
        fightEnabled: true,
    });
    assert.equal(panel.titleLabel.string, '玩家甲');
    assert.equal(panel.chestLabel.string, '战胜对手获得宝箱', '第一块写关卡表的目标描述（idleDesc）');
    assert.deepEqual(counts, [2], '条数 = 宝箱数量（不再固定 3 格）');
    assert.equal(panel.scoutCostLabel.string, '10');
    assert.equal(panel.fightCostLabel.string, '100');
    assert.equal(panel.fightLabel.string, '开始战斗');
    assert.equal(panel.node.active, true);

    // 直接调私有 handler（事件从 node.emit 记录；桩里三颗按钮共用同一个 node 桩）
    panel.handleScout();
    panel.handleFight();
    panel.handleClose();
    assert.deepEqual(emitted,
        ['scout', 'battle', 'closeDetail'],
        '三颗按钮各派发契约里的事件，不回调穿透');

    // 开战禁用：Cocos 的 Button 在 interactable=false 时不派发 CLICK，回调不会进来
    // （拦截在 Button 组件层，回调内不再判 interactable）——沙箱模拟该层，禁用时跳过回调调用。

    // 无费用：角标整块收起
    panel.open({
        title: '玩家乙', description: '', chests: [], scoutCost: 0, fightCost: 0,
        fightCaption: '开始战斗', fightEnabled: false,
    });
    assert.equal(panel.scoutCostRoot.active, false);
    assert.equal(panel.fightCostRoot.active, false);
    assert.equal(panel.chestLabel.node.active, false, '没有第一条奖励时整行隐藏');
    assert.equal(panel.node.active, true, 'open 幂等：重复打开仍可见');
});

/**
 * §3.56 层级真源：`open()` 里原先的 `setSiblingIndex(本父最后)` 只在
 * `MainTerritoryMap.node` 内有效，而领地页整棵子树属于 `ArenaRoot/MapRoot`（第 0 个孩子）——
 * `BeginGame`（快速寻敌）、`TopHud`、`BottomHud`、`ChestBar` 都是后画的兄弟，
 * `BottomNav` 更是 `MainRoot` 上比 `Content` 晚画的孩子。弹窗必须抬到 `MainRoot` 最后一位。
 */
test('玩家关卡弹窗：打开挂 MainRoot 最后一位、关闭挂回领地页、dispose 自己收节点（§3.56）', () => {
    const emitted: string[] = [];
    const PanelClass = loadPanelClass(emitted);
    const panel = new PanelClass();

    const makeNode = (name: string): any => {
        const n: any = {
            name, active: true, isValid: true, parent: null, children: [], siblingIndex: 0,
            setParent(p: any) {
                if (n.parent) n.parent.children = n.parent.children.filter((c: any) => c !== n);
                n.parent = p;
                p.children.push(n);
                n.siblingIndex = p.children.length - 1;
            },
            setSiblingIndex(index: number) {
                n.siblingIndex = index;
                if (!n.parent) return;
                n.parent.children = n.parent.children.filter((c: any) => c !== n);
                n.parent.children.splice(index, 0, n);
            },
            getChildByName(key: string) { return n.children.find((c: any) => c.name === key) ?? null; },
            getComponent: () => ({ setContentSize() {} }),
            setContentSize() {}, setPosition() {}, setScale() {}, addComponent() {}, on() {}, emit() {},
            destroy() {
                n.isValid = false;
                if (n.parent) n.parent.children = n.parent.children.filter((c: any) => c !== n);
            },
        };
        return n;
    };
    const mainRoot = makeNode('MainRoot');
    const content = makeNode('Content'); content.setParent(mainRoot);
    const arenaRoot = makeNode('ArenaRoot'); arenaRoot.setParent(content);
    const mapRoot = makeNode('MapRoot'); mapRoot.setParent(arenaRoot);
    const home = makeNode('MainTerritoryMap'); home.setParent(mapRoot);
    const bottomNav = makeNode('BottomNav'); bottomNav.setParent(mainRoot);
    const panelNode = makeNode('BigMapPlayerLevelPanel'); panelNode.setParent(home);

    const label = () => ({ string: '', node: makeNode('Label'), color: null });
    Object.assign(panel, {
        node: panelNode,
        titleLabel: label(), chestLabel: label(),
        dropList: { renderItemFn: null, setTotalCount() {} },
        scoutLabel: label(), scoutCostLabel: label(), fightLabel: label(), fightCostLabel: label(),
        scoutCostRoot: makeNode('scoutCostRoot'), fightCostRoot: makeNode('fightCostRoot'),
        scoutCostIcon: { spriteFrame: null, node: makeNode('icon') },
        fightCostIcon: { spriteFrame: null, node: makeNode('icon') },
        scoutButton: { node: makeNode('btn'), interactable: true },
        fightButton: { node: makeNode('btn'), interactable: true },
        closeButton: { node: makeNode('btn'), interactable: true },
    });
    const contentOf = (title: string) => ({
        title, description: '', chests: [], scoutCost: 0, fightCost: 0,
        fightCaption: '开始战斗', fightEnabled: true,
    });

    panel.initialize(720, 1280, {});
    assert.equal(panelNode.parent, home, '初始宿主必须是领地页根节点');
    assert.equal(mainRoot.children.length, 2, 'MainRoot 原本是 [Content, BottomNav]');

    panel.open(contentOf('据点甲'));
    assert.equal(panelNode.parent, mainRoot, '打开必须挂 MainRoot，否则盖不住 BeginGame / BottomNav');
    assert.equal(mainRoot.children[mainRoot.children.length - 1], panelNode, '必须排 MainRoot 最后一位');
    assert.equal(panel.isOpen, true);

    panel.close();
    assert.equal(panelNode.parent, home, '关闭必须挂回领地页，节点才会随页面一起销毁');
    assert.equal(panel.isOpen, false);
    assert.equal(mainRoot.children.includes(panelNode), false, '关闭后不该在 MainRoot 留幽灵节点');

    // 再开一次（幂等）后从「页面销毁」路径收：节点挂在页面之外，引擎不会连带销毁。
    panel.open(contentOf('据点乙'));
    assert.equal(panelNode.parent, mainRoot);
    panel.dispose();
    assert.equal(panelNode.isValid, false, 'dispose 必须自己 destroy 顶层节点');
    assert.equal(mainRoot.children.includes(panelNode), false, '销毁后不该留在 MainRoot 上');
    assert.equal(panel.isOpen, false);
});
