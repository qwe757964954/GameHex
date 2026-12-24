/**
 * 选服弹窗（`ui/login/ServerSelectPanel` + `ui/login/ServerSelectItem`）的回归网。
 *
 * ## 为什么要有这条
 *
 * 这两份 prefab 是**从零重建**的（老版是「固定槽位 + `listContainer` 手摆 + 自己
 * `instantiate`」），重建过程里有四处**静默失效**风险，单跑界面看不出来：
 *
 *   ① **`content` 被 `cc.Widget` 抢宽度**：纵向 `VirtualScrollView._recomputeContentSize()`
 *      **只写 `_contentTf.height`，宽度永远不管**；而挂上 `cc.Widget` 后它按左右对齐回写
 *      `_contentSize.width` —— 实测把 540 写成 1020、`_left/_right` 写成 `-230`。
 *      ⇒ 视口 540 / 条目 540 的场景，Widget 必须不挂（`ItemDetail` 之所以没出事，只是
 *      因为它的 content 与视口等宽）。
 *   ② **列表槽位缺 `ServerSelectItem` 组件** ⇒ `renderItem` 第一句
 *      `node.getComponent(ServerSelectItem)!.initialize(...)` 直接抛；
 *      而「槽位没挂组件」在别处是**列表永远空白、零报错**（`MEMORY.md` 规则 110）。
 *   ③ **对象池复用的 item 每复用一次多挂一个 TOUCH_END** ⇒ 点一下触发 N 次；
 *      因为 `initialize` 忘了先 `off`。这条纯粹靠源码形状守。
 *   ④ **`renderItemFn` 绑成闭包捕获「本趟」数据快照** ⇒ 第二次打开还停在上一次的服务器列表。
 *
 * 另有一条换皮硬伤：老 `PanelBg`/`TitleBg` 是 `cc.Sprite._sizeMode` 默认 `TRIMMED(1)`，
 * 本项目口径一律 `CUSTOM(0)`（否则图会被裁掉透明边，框对不上）。
 */

// ⚠️ 这里刻意用【命名导入】而不是 `import assert from 'node:assert/strict'`：
//    本工程 `tsconfig.json` 继承 `temp/tsconfig.cocos.json`，**没开**
//    `allowSyntheticDefaultImports` / esnext module ⇒ 默认导入 node 内置模块会报
//    `TS1259`、`import.meta` 会报 `TS1343`（既有 274 条同类噪声就是这么来的）。
//    写成命名导入 + cwd 相对路径 ⇒ 本文件对全量 `tsc` **零新增**。
import * as assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as path from 'node:path';
import { assetPath } from './helpers/asset-paths';

const ROOT = process.cwd();
const PREFAB_DIR = path.join(ROOT, assetPath('ui/login'));
const SCRIPT_DIR = path.join(ROOT, 'assets/script/app/login');

/**
 * 弹窗皮的取件表（uuid 前 8 位足以唯一化，全 32 位在 meta 里）。
 *
 * 底板、标题与账号登录页共用木质皮肤，关闭按钮和条目底复用 common。
 */
const ART = {
    /** common/ui/panel/bg（极简九宫公共铆钉底板） */
    panelBg: 'ec3652f0',
    /** common/ui/panel/title（公共标题木牌） */
    titleBg: '39dc5aa1',
    /** common/ui/close/btn_close_red —— 公共红色圆形关闭钮 92×91 */
    close: '25830478',
    /** login/login_server_row —— 选服未选中条目底九宫 59×96，九宫 29/29/30/30 */
    rowBg: '643a528e',
    /** login/login_server_row_selected —— 选服选中金框条目底九宫 59×96，九宫 29/29/30/30 */
    rowSelected: '5b8d148f',
    /** login/login_server_row_disabled —— 选服维护置灰条目底九宫 59×96，九宫 29/29/30/30 */
    rowDisabled: 'ac069b0e',
    /** login/login_server_dot —— 选服状态圆点 64×64 */
    dot: 'b68c2d6b',
    /** login/login_server_check —— 选服选中金色对勾 88×72 */
    check: '2277d106',
    /** 内置白图（用于画纯色遮罩） */
    white: '7d8f9b89',
} as const;

const ITEM_PREFAB_UUID = '320e6548-ef0b-4b7d-ba0f-8d1590886ff7';

type Prefab = Array<Record<string, any>>;

function loadPrefab(name: string): Prefab {
    return JSON.parse(readFileSync(path.join(PREFAB_DIR, name), 'utf8')) as Prefab;
}

/** 剥掉块注释与行注释（规则 104：反向断言先剥注释）。 */
function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function compsOf(objects: Prefab, node: Record<string, any>): Array<Record<string, any>> {
    return (node._components ?? []).map((c: { __id__: number }) => objects[c.__id__]);
}

function findComp(objects: Prefab, node: Record<string, any>, type: string): Record<string, any> | undefined {
    return compsOf(objects, node).find((c) => c.__type__ === type);
}

function nodeByName(objects: Prefab, name: string): Record<string, any> {
    const node = objects.find((o) => o.__type__ === 'cc.Node' && o._name === name);
    assert.ok(node, `prefab 里找不到节点 ${name}`);
    return node!;
}

function childNames(objects: Prefab, node: Record<string, any>): string[] {
    return (node._children ?? []).map((c: { __id__: number }) => objects[c.__id__]._name as string);
}

function sizeOf(objects: Prefab, node: Record<string, any>): { width: number; height: number } {
    const tf = findComp(objects, node, 'cc.UITransform');
    assert.ok(tf, `节点 ${node._name} 没有 cc.UITransform`);
    return { width: tf!._contentSize.width as number, height: tf!._contentSize.height as number };
}

function anchorOf(objects: Prefab, node: Record<string, any>): { x: number; y: number } {
    const tf = findComp(objects, node, 'cc.UITransform')!;
    return { x: tf._anchorPoint.x as number, y: tf._anchorPoint.y as number };
}

/** 世界矩形。只处理本项目 UI 的实际情况（无旋转 / 无缩放），够用且判据直白。 */
interface IRect {
    readonly left: number;
    readonly right: number;
    readonly bottom: number;
    readonly top: number;
}

function worldRect(objects: Prefab, node: Record<string, any>, parentRect: IRect | null): IRect {
    const size = sizeOf(objects, node);
    const anchor = anchorOf(objects, node);
    const lpos = (node._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
    let originX: number;
    let originY: number;
    if (parentRect === null) {
        originX = 0;
        originY = 0;
    } else {
        const parentNode = objects.find(
            (o) => o.__type__ === 'cc.Node' && (o._children ?? []).some((c: { __id__: number }) => objects[c.__id__] === node),
        );
        assert.ok(parentNode, `${node._name} 找不到父节点`);
        const parentSize = sizeOf(objects, parentNode!);
        const parentAnchor = anchorOf(objects, parentNode!);
        originX = parentRect.left + parentAnchor.x * parentSize.width;
        originY = parentRect.bottom + parentAnchor.y * parentSize.height;
    }
    const anchorWorldX = originX + lpos.x;
    const anchorWorldY = originY + lpos.y;
    return {
        left: anchorWorldX - anchor.x * size.width,
        right: anchorWorldX + (1 - anchor.x) * size.width,
        bottom: anchorWorldY - anchor.y * size.height,
        top: anchorWorldY + (1 - anchor.y) * size.height,
    };
}

function sfPrefix(objects: Prefab, node: Record<string, any>): string {
    const sprite = findComp(objects, node, 'cc.Sprite');
    assert.ok(sprite, `${node._name} 没有 cc.Sprite`);
    return String(sprite!._spriteFrame?.__uuid__ ?? '').slice(0, 8);
}

// ---------------------------------------------------------------- 弹窗壳

test('ServerSelectPanel 根：满屏尺寸 + 子节点顺序 Bg > PanelBg > TitleBg > CloseBtn > ListHeader > ServerList > Hint', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const root = objects[1];
    assert.equal(root._name, 'ServerSelectPanel');
    assert.deepEqual(sizeOf(objects, root), { width: 720, height: 1280 }, '根节点应是设计分辨率满屏');
    assert.deepEqual(anchorOf(objects, root), { x: 0.5, y: 0.5 });
    // 子序：Bg 必须在最底（黑遮罩），CloseBtn 必须在 ServerList 之前（别被列表盖住点不到）
    assert.deepEqual(childNames(objects, root), ['Bg', 'PanelBg', 'TitleBg', 'CloseBtn', 'ListHeader', 'ServerList', 'Hint']);
});

test('黑遮罩 Bg：满屏 + 内置白图染 rgba(0,0,0,160)（与 GMPanel.Bg 同口径）', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const bg = nodeByName(objects, 'Bg');
    assert.deepEqual(sizeOf(objects, bg), { width: 720, height: 1280 }, '遮罩必须满屏，否则边上漏点击');
    assert.equal(sfPrefix(objects, bg), ART.white);
    const sprite = findComp(objects, bg, 'cc.Sprite')!;
    assert.deepEqual(
        [sprite._color.r, sprite._color.g, sprite._color.b, sprite._color.a],
        [0, 0, 0, 160],
        '遮罩色应是 160 alpha 的纯黑',
    );
    // 遮罩必须在 PanelBg 之前（子序上面已断言），且不能被当成可点内容
    assert.equal(findComp(objects, bg, 'cc.Button'), undefined, '遮罩不该有 Button');
});

test('选服弹窗复用公共底板与公共标题木牌，保留列表尺寸', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');

    const panelBg = nodeByName(objects, 'PanelBg');
    assert.equal(sfPrefix(objects, panelBg), ART.panelBg, 'PanelBg 应复用 common/ui/panel/bg');
    assert.deepEqual(sizeOf(objects, panelBg), { width: 618, height: 360 }, '与登录卡同宽；单服时 360 高');
    assert.equal(findComp(objects, panelBg, 'cc.Sprite')!._type, 1, '九宫图必须 SLICED(1)');
    assert.equal(findComp(objects, panelBg, 'cc.Sprite')!._sizeMode, 0, '口径：_sizeMode 一律 CUSTOM(0)');

    const titleBg = nodeByName(objects, 'TitleBg');
    assert.equal(sfPrefix(objects, titleBg), ART.titleBg, 'TitleBg 应复用 common/ui/panel/title');
    assert.equal(findComp(objects, titleBg, 'cc.Sprite')!._type, 0, '标题木牌必须是 SIMPLE(0)');
    assert.equal(findComp(objects, titleBg, 'cc.Sprite')!._sizeMode, 0);

    const closeBtn = nodeByName(objects, 'CloseBtn');
    assert.equal(sfPrefix(objects, closeBtn), ART.close, 'CloseBtn 应复用 common/ui/close/btn_close_red');
    assert.deepEqual(sizeOf(objects, closeBtn), { width: 64, height: 64 }, '2026-12-14 统一成 64×64（规范 §187）');
    assert.equal(findComp(objects, closeBtn, 'cc.Sprite')!._sizeMode, 0);
    assert.equal(findComp(objects, closeBtn, 'cc.Sprite')!._isTrimmedMode, false);

    // 旧选服资源与过期 login-slices.json 已清理
    for (const obsolete of [
        'login_close.png',
        'login_title.png',
        'login-slices.json',
        'server_row.png',
        'server_row_selected.png',
        'server_row_disabled.png',
        'server_dot.png',
        'server_check.png',
    ]) {
        assert.equal(
            existsSync(path.join(ROOT, 'assets/resources/image/login', obsolete)),
            false,
            `旧资源 ${obsolete} 应已清理`,
        );
    }
});

test('Title：文案「选择服务器」+ 暖白字色 + 雅黑加粗描边', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const title = nodeByName(objects, 'Title');
    const label = findComp(objects, title, 'cc.Label');
    assert.ok(label, 'Title 上没有 cc.Label');
    assert.equal(label!._string, '选择服务器');
    assert.equal(label!._fontFamily, 'Microsoft YaHei');
    assert.equal(label!._fontSize, 37);
    assert.equal(label!._isBold, true);
    assert.equal(label!._enableOutline, true);
    assert.equal(label!._outlineWidth, 2);
    const [r, g, b] = [label!._color.r, label!._color.g, label!._color.b];
    assert.ok(r > 200 && g > 200 && b > 150, `标题应压暖白（实测 255,248,214），实际 ${r},${g},${b}`);
    assert.equal(label!._overflow, 2, 'overflow 应是 SHRINK(2)，防长文案溢出标题条');
});

test('CloseBtn 预挂 Button 且无过渡与 target', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const button = findComp(objects, nodeByName(objects, 'CloseBtn'), 'cc.Button');
    assert.ok(button, 'CloseBtn 上没有 cc.Button');
    assert.equal(button!._transition, 0, '_transition 应是 NONE(0)');
    assert.equal(button!._target, null, '_target 留 null（作用于自身节点），别指向别的节点');
});

test('ServerSelectPanel 脚本：走 PopupBase 标准壳（prefabPath / 层 / 点空白 / 引用形态）', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const root = objects[1];
    const script = compsOf(objects, root).find((c) => c.header !== undefined);
    assert.ok(script, '根节点上没找到 ServerSelectPanel 组件（属性名全丢）');

    // 层与点空白：默认值显式落盘，别依赖基类默认（免得生成器覆盖时静默变化）
    assert.equal(script!.popupLayer, 0, 'popupLayer 应是 NORMAL(0)');
    assert.equal(script!.closeOnBlank, true);
    assert.deepEqual(script!.contentNodes, [], 'contentNodes 留空 ⇒ 基类走「全部激活一级子节点」口径');

    // 引用形态（规则 105）：header 声明 PanelHeader ⇒ 指向组件，内部再拿标题与关闭钮
    const header = objects[script!.header.__id__];
    assert.equal(header.__type__, '7290dXhoxFHRrPhQS8wKqlq', 'header 应指向 PanelHeader');
    assert.equal(objects[header.node.__id__]._name, 'TitleBg', 'PanelHeader 必须挂在 TitleBg');
    assert.equal(objects[header.titlePlate.__id__].__type__, 'cc.Sprite');
    assert.equal(objects[header.titleLabel.__id__].__type__, 'cc.Label');
    const closeComp = objects[header.closeButton.__id__];
    assert.equal(closeComp.__type__, 'cc.Button');
    assert.equal(objects[closeComp.node.__id__]._name, 'CloseBtn');
    assert.equal(script!.closeButton, undefined, '旧的 closeButton 字段应已退场');
    assert.equal(script!.titleBg, undefined, '旧的 titleBg 字段应已退场');

    // serverList 声明 VirtualScrollView ⇒ 指向那个自制组件（不是 Node，也不是 cc.ScrollView）
    const listTarget = objects[script!.serverList.__id__];
    assert.notEqual(listTarget.__type__, 'cc.Node', 'serverList 应是组件，不是节点');
    assert.equal(listTarget.__type__, '544earF5qRLB4JTuTnSr11+', `serverList 应指向 VirtualScrollView，实际 ${listTarget.__type__}`);
});

// ---------------------------------------------------------------- 虚拟列表

test('ServerList：视口 anchor(0.5,1) + 组件序 [Mask, Graphics, VirtualScrollView]（对齐 ItemDetail）', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const list = nodeByName(objects, 'ServerList');
    assert.deepEqual(sizeOf(objects, list), { width: 540, height: 92 });
    assert.deepEqual(anchorOf(objects, list), { x: 0.5, y: 1 }, '纵向虚拟列表视口锚点必须是 (0.5,1)（规则 120）');
    assert.deepEqual(
        compsOf(objects, list).map((c) => c.__type__),
        ['cc.UITransform', 'cc.Mask', 'cc.Graphics', '544earF5qRLB4JTuTnSr11+'],
        'Mask/Graphics 必须在 VirtualScrollView 之前（裁剪层先建）',
    );
});

test('VirtualScrollView 取值：纵向 / 对象池 / itemPrefab 指向 ServerSelectItem / totalCount 出厂 0', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const list = nodeByName(objects, 'ServerList');
    const view = findComp(objects, list, '544earF5qRLB4JTuTnSr11+')!;

    assert.equal(view.direction, 0, 'direction 0 = 纵向');
    assert.equal(view.itemCreationMode, 1, 'itemCreationMode 1 = PREFAB 对象池');
    assert.equal(
        view.itemPrefab.__uuid__,
        ITEM_PREFAB_UUID,
        'itemPrefab 必须指向 ServerSelectItem.prefab（写错 ⇒ 列表空白且零报错）',
    );
    assert.equal(view.totalCount, 0, '出厂 totalCount 应为 0，条数由 refreshList 喂');
    assert.equal(view.gridCount, 1, '纵向列表 gridCount 是列数，应为 1');
    assert.equal(view.pixelAlign, true);
    assert.equal(view.useVirtualList, true);
    assert.equal(view.spacing, 12, '行间距 12（行高 92 ⇒ 节距 104）');
    // content 引用必须是 ServerList 的子节点 content（不是自己，也不是别的节点）
    assert.equal(objects[view.content.__id__]._name, 'content');
});

test('content：540×92 anchor(0.5,1) 且【不挂 cc.Widget】（Widget 会回写宽度跟虚拟列表抢）', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const content = nodeByName(objects, 'content');
    // 视口 540 / 条目 540 等宽，但仍不挂 Widget：高度只由 VirtualScrollView 写
    assert.deepEqual(sizeOf(objects, content), { width: 540, height: 92 });
    assert.deepEqual(anchorOf(objects, content), { x: 0.5, y: 1 });
    assert.equal(
        findComp(objects, content, 'cc.Widget'),
        undefined,
        'content 不可挂 cc.Widget：非等宽场景会被回写成 540±左右边距 的错值',
    );
    assert.deepEqual(
        compsOf(objects, content).map((c) => c.__type__),
        ['cc.UITransform'],
        'content 只该有 UITransform（尺寸交给 VirtualScrollView 只管高度）',
    );
});

test('几何：表头/列表/提示落在底板内，标题条骑上沿', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');
    const root = objects[1];
    const rootRect = worldRect(objects, root, null);

    const panelNode = nodeByName(objects, 'PanelBg');
    const panelRect = worldRect(objects, panelNode, rootRect);

    const bad: string[] = [];
    for (const name of ['ListHeader', 'ServerList', 'Hint']) {
        const rect = worldRect(objects, nodeByName(objects, name), rootRect);
        const inside =
            rect.left >= panelRect.left - 0.01 &&
            rect.right <= panelRect.right + 0.01 &&
            rect.bottom >= panelRect.bottom - 0.01 &&
            rect.top <= panelRect.top + 0.01;
        if (!inside) {
            bad.push(
                `${name} 越出底板：${JSON.stringify(rect)} ⊄ ${JSON.stringify(panelRect)}`,
            );
        }
    }
    assert.deepEqual(bad, []);
    // 反向断言：底板自己必须比根小（否则上面那条恒真、等于没测）
    assert.ok(
        panelRect.right - panelRect.left < rootRect.right - rootRect.left,
        'PanelBg 与根等宽 ⇒ 越界判据失效',
    );

    // 标题条上下各露 58
    const titleRect = worldRect(objects, nodeByName(objects, 'TitleBg'), rootRect);
    assert.equal(titleRect.top - panelRect.top, 58, '标题条上露 58');
    assert.equal(panelRect.top - titleRect.bottom, 58, '标题条下压面板 58');
    // 关闭按钮 2026-12-14 起统一成红色圆 X 64x64、贴面板底边下方居中（规范 §187），
    // 不再压右上角外挑 19 —— 全局守卫见 tests/close-button-placement.test.ts
});

test('表头与底部提示：全部服务器 / 共 N 组 / 选择后自动返回登录', () => {
    const objects = loadPrefab('ServerSelectPanel.prefab');

    const header = nodeByName(objects, 'ListHeader');
    assert.deepEqual(sizeOf(objects, header), { width: 540, height: 34 });
    assert.deepEqual(childNames(objects, header), ['ListTitle', 'ListCount']);

    const title = findComp(objects, nodeByName(objects, 'ListTitle'), 'cc.Label')!;
    assert.equal(title._string, '全部服务器');
    assert.equal(title._fontFamily, 'Microsoft YaHei');
    assert.equal(title._isBold, true);
    assert.equal(title._horizontalAlign, 0, '表头左侧贴列表左边');
    assert.equal(title._fontSize, 24);

    const count = findComp(objects, nodeByName(objects, 'ListCount'), 'cc.Label')!;
    assert.equal(count._string, '共 0 组', '出厂 0 组，onOpen 按真实条数重写');
    assert.equal(count._fontFamily, 'Microsoft YaHei');
    assert.equal(count._horizontalAlign, 2, '数量右对齐');
    assert.equal(count._fontSize, 20);

    const hint = findComp(objects, nodeByName(objects, 'Hint'), 'cc.Label')!;
    assert.equal(hint._string, '选择后自动返回登录');
    assert.equal(hint._fontFamily, 'Microsoft YaHei');
    assert.equal(hint._horizontalAlign, 1, '底部提示居中');
    assert.equal(hint._fontSize, 20);
});

test('ServerSelectPanel 布局公式：单服 360，每多一组 +104，封顶 720 后滚动', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    assert.match(src, /const PANEL_MIN_HEIGHT = 360/);
    assert.match(src, /const PANEL_MAX_HEIGHT = 720/);
    assert.match(src, /const ROW_HEIGHT = 92/);
    assert.match(src, /const ROW_GAP = 12/);
    assert.ok(
        src.includes('PANEL_MIN_HEIGHT + Math.max(0, count - 1) * (ROW_HEIGHT + ROW_GAP)'),
        '高度应按组数递增，不能写死',
    );
    assert.ok(src.includes('Math.min(rowsHeight, available - LIST_CHROME_HEIGHT)'), '列表超高时交给滚动');
});

// ---------------------------------------------------------------- 条目

test('ServerSelectItem 结构：540×92 底图 + 左名右状态 + 上次登录第二行', () => {
    const objects = loadPrefab('ServerSelectItem.prefab');
    const root = objects[1];
    assert.equal(root._name, 'ServerSelectItem');
    assert.deepEqual(sizeOf(objects, root), { width: 540, height: 92 });
    assert.deepEqual(childNames(objects, root), ['Background', 'NameLabel', 'RecentLabel', 'StatusLabel', 'StatusDot', 'SelectedMark']);

    const bg = nodeByName(objects, 'Background');
    assert.equal(sfPrefix(objects, bg), ART.rowSelected, '条目编辑器默认底图应为新版选中金框 login_server_row_selected');
    assert.equal(findComp(objects, bg, 'cc.Sprite')!._type, 1, '九宫图必须 SLICED(1)');
    assert.equal(findComp(objects, bg, 'cc.Sprite')!._sizeMode, 0);
    assert.equal(findComp(objects, bg, 'cc.Sprite')!._isTrimmedMode, false);

    const dot = nodeByName(objects, 'StatusDot');
    assert.equal(sfPrefix(objects, dot), ART.dot, '状态点应是新版 login_server_dot');
    assert.deepEqual(sizeOf(objects, dot), { width: 34, height: 34 });
    assert.equal(dot._lpos.x, -234);

    const mark = nodeByName(objects, 'SelectedMark');
    assert.equal(sfPrefix(objects, mark), ART.check, '选中对勾应使用新版金色 login_server_check');
    assert.deepEqual(sizeOf(objects, mark), { width: 46, height: 38 });
    assert.equal(mark._lpos.x, 228);

    // 所有节点与组件均具备完整 PrefabInfo/CompPrefabInfo，无白字野节点
    for (const obj of objects) {
        if (obj.__type__ === 'cc.Node') {
            assert.ok(obj._prefab && typeof obj._prefab.__id__ === 'number', `${obj._name} 缺少 PrefabInfo`);
            const info = objects[obj._prefab.__id__];
            assert.deepEqual(info.asset, { __id__: 0 }, `${obj._name} 的 PrefabInfo.asset 必须指向本 prefab`);
            assert.equal(info.fileId.length, 22, `${obj._name} 的 fileId 应为 22 位`);
        }
    }

    // 名字：左对齐 —— anchor(0,0.5) 且 lpos.x = -205（左端贴底图左边）
    const name = nodeByName(objects, 'NameLabel');
    assert.deepEqual(anchorOf(objects, name), { x: 0, y: 0.5 });
    assert.equal(name._lpos.x, -205);
    assert.deepEqual(sizeOf(objects, name), { width: 270, height: 34 });
    const nameLabel = findComp(objects, name, 'cc.Label')!;
    assert.equal(nameLabel._horizontalAlign, 0, '名字应左对齐');
    assert.equal(nameLabel._fontFamily, 'Microsoft YaHei');
    assert.equal(nameLabel._isBold, true);
    assert.equal(nameLabel._enableOutline, true);

    // 状态：右对齐 —— anchor(1,0.5) 且 lpos.x = 190
    const status = nodeByName(objects, 'StatusLabel');
    assert.deepEqual(anchorOf(objects, status), { x: 1, y: 0.5 });
    assert.equal(status._lpos.x, 190);
    assert.deepEqual(sizeOf(objects, status), { width: 120, height: 34 });
    const statusLabel = findComp(objects, status, 'cc.Label')!;
    assert.equal(statusLabel._horizontalAlign, 2, '状态应右对齐');
    assert.equal(statusLabel._fontFamily, 'Microsoft YaHei');
    assert.equal(statusLabel._isBold, true);
    assert.equal(statusLabel._enableOutline, true);

    // 上次登录：名字下方第二行，默认隐藏
    const recent = nodeByName(objects, 'RecentLabel');
    assert.deepEqual(anchorOf(objects, recent), { x: 0, y: 0.5 });
    assert.deepEqual([recent._lpos.x, recent._lpos.y], [-205, -18]);
    assert.deepEqual(sizeOf(objects, recent), { width: 200, height: 20 });
    assert.equal(recent._active, false, '默认不显示，等 initialize 按 recentServerId 打开');
    assert.equal(findComp(objects, recent, 'cc.Label')!._string, '上次登录');
});

test('ServerSelectItem 脚本：Sprite / Label / Button 引用形态正确', () => {
    const objects = loadPrefab('ServerSelectItem.prefab');
    const root = objects[1];
    const script = compsOf(objects, root).find((c) => c.background !== undefined);
    assert.ok(script, '根节点上没找到 ServerSelectItem 组件');

    for (const [field, type, nodeName] of [
        ['background', 'cc.Sprite', 'Background'],
        ['nameLabel', 'cc.Label', 'NameLabel'],
        ['statusLabel', 'cc.Label', 'StatusLabel'],
        ['recentLabel', 'cc.Label', 'RecentLabel'],
    ] as const) {
        assert.ok(script![field], `${field} 是空引用（规则 109：已绑的 @property 一律不判空）`);
        const target = objects[script![field].__id__];
        assert.equal(target.__type__, type, `${field} 应指向 ${type}，实际 ${target.__type__}`);
        assert.equal(objects[target.node.__id__]._name, nodeName, `${field} 绑错节点`);
    }

    // 三态底图引用均指向新版 login_server_row*
    assert.equal(String(script!.normalFrame?.__uuid__ ?? '').slice(0, 8), ART.rowBg, 'normalFrame 应绑定 login_server_row');
    assert.equal(String(script!.selectedFrame?.__uuid__ ?? '').slice(0, 8), ART.rowSelected, 'selectedFrame 应绑定 login_server_row_selected');
    assert.equal(String(script!.disabledFrame?.__uuid__ ?? '').slice(0, 8), ART.rowDisabled, 'disabledFrame 应绑定 login_server_row_disabled');

    // Button 是组件引用（不是 Node），维护态靠它 interactable=false
    const button = objects[script!.button.__id__];
    assert.equal(button.__type__, 'cc.Button');
    assert.equal(objects[button.node.__id__]._name, 'ServerSelectItem');
});

test('两份 prefab 都没有老结构的孤儿引用（listContainer / serverLabel 必须清零）', () => {
    const bad: string[] = [];
    for (const name of ['ServerSelectPanel.prefab', 'ServerSelectItem.prefab']) {
        const raw = readFileSync(path.join(PREFAB_DIR, name), 'utf8');
        for (const orphan of ['listContainer', 'serverLabel']) {
            if (raw.includes(orphan)) bad.push(`${name} 残留孤儿字段 ${orphan}`);
        }
    }
    assert.deepEqual(bad, []);
});

// ---------------------------------------------------------------- 源码形状

test('ServerSelectPanel.ts：不许自定义 static open（会 TS2417），一律继承 PopupBase.open', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    assert.ok(src.includes('extends PopupBase'), '应继承 PopupBase');
    assert.ok(
        !/static\s+open\s*\(/.test(src),
        '子类不得自定义 static open —— 静态侧与基类不兼容，编译期报 TS2417',
    );
    assert.ok(src.includes("static prefabPath = 'ui/login/ServerSelectPanel'"), 'prefabPath 必须是 ui/login/ServerSelectPanel');
});

test('ServerSelectPanel.ts：renderItemFn 只绑一次（在 onInit 里），回调不捕获本趟快照', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    const binds = [...src.matchAll(/renderItemFn\s*=/g)];
    assert.equal(binds.length, 1, `renderItemFn 应只赋一次（实测 ${binds.length} 次）——多绑会翻倍渲染`);

    const onInitIdx = src.indexOf('protected onInit(');
    assert.ok(onInitIdx >= 0, '没找到 onInit');
    assert.ok(
        onInitIdx < binds[0].index!,
        'renderItemFn 必须在 onInit 里绑（onOpen 每次打开都会跑，绑那儿会逐次叠加）',
    );
    // 监听必须先 off 再 on 的同款风险：onInit 之外不得再出现 renderItemFn
    const onOpenIdx = src.indexOf('protected async onOpen(');
    assert.ok(onOpenIdx > binds[0].index!, 'onOpen 应在 onInit 之后声明');
});

test('ServerSelectPanel.ts：走 onViewReady 或 nextPopupFrame 确保首帧后 refreshList（规则 108）', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    const hasViewReady = src.includes('onViewReady');
    const hasNextFrame = src.includes('await this.nextPopupFrame()');
    assert.ok(hasViewReady || hasNextFrame, '必须走 onViewReady 生命周期或 nextPopupFrame 避免列表空白');
    const refreshIdx = src.indexOf('this.serverList.refreshList(');
    assert.ok(refreshIdx >= 0, '没找到 refreshList');
    // 视口高度是 onOpen 按组数改的；VScrollView 只在 start 量一次，必须补 refreshViewportSize
    assert.match(src, /onViewReady\(\)[\s\S]*?refreshViewportSize\(\)[\s\S]*?refreshList\(/);
});

test('ServerSelectPanel.ts：不许按宿主槽位数截断服务器列表（虚拟列表按真实条数铺）', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    assert.ok(
        !/slice\(\s*0\s*,/.test(src),
        '不许 slice(0, N) 截断 —— 虚拟列表本身就能滚动，截断会让玩家看不到后面的服',
    );
    assert.ok(src.includes('.slice().sort('), '应先 slice() 复制再 sort()，别就地排序调用方数组');
    assert.ok(
        /sort\(\(a,\s*b\)\s*=>\s*b\.serverOpenTime\s*-\s*a\.serverOpenTime\)/.test(src),
        '排序键应是 serverOpenTime 降序（新服优先）',
    );
});

test('ServerSelectItem binds CLICK once in onLoad; pooled initialization only replaces scoped data', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectItem.ts'), 'utf8'));
    assert.equal([...src.matchAll(/this\.node\.on\(/g)].length, 1);
    assert.match(src, /onLoad\(\)[\s\S]*?this\.node\.on\(Button\.EventType\.CLICK/);
    assert.doesNotMatch(src.slice(src.indexOf('initialize(')), /this\.node\.on\(/);
    for (const write of ['this.nameLabel.string', 'this.statusLabel.string', 'this.background.spriteFrame', 'this.selectedMark.active', 'this.statusDot.color',
        'this.recentLabel.node.active', 'this.button.interactable']) assert.ok(src.includes(write));
    const data = JSON.parse(readFileSync(assetPath('ui/login/ServerSelectItem.prefab'), 'utf8'));
    const button = data.find((item: any) => item.__type__ === 'cc.Button');
    assert.ok(button); assert.equal(button._transition, 3); assert.equal(button._zoomScale, 0.98); assert.equal(button._target, null);
});

test('ServerSelectItem.ts：状态文案四档且「维护」优先（维护中的服不能显示成流畅）', () => {
    const src = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectItem.ts'), 'utf8'));
    const fnIdx = src.indexOf('export function serverStatusText(');
    assert.ok(fnIdx >= 0, '没找到 serverStatusText');
    const body = src.slice(fnIdx, fnIdx + 500);
    const order = ['Maintenance', 'Full', 'New'].map((s) => body.indexOf(`ServerStatus.${s}`));
    assert.ok(order.every((i) => i >= 0), '四档判据应显式列出 Maintenance / Full / New（余下为流畅）');
    assert.ok(order[0] < order[1] && order[1] < order[2], '判断顺序应为 维护 → 爆满 → 新服（维护必须最先判）');
    assert.ok(/'维护'/.test(body) && /'爆满'/.test(body) && /'新服'/.test(body) && /'流畅'/.test(body));
});

test('源码形状：面板与条目都不在 initialize/render 里裸 new 节点（用对象池，不自己 instantiate）', () => {
    for (const file of ['ServerSelectPanel.ts', 'ServerSelectItem.ts']) {
        const src = stripComments(readFileSync(path.join(SCRIPT_DIR, file), 'utf8'));
        assert.ok(!/instantiate\(/.test(src), `${file} 不应自己 instantiate —— 交给 VirtualScrollView 对象池`);
        assert.ok(!/new\s+Node\(/.test(src), `${file} 不应裸 new Node`);
    }
    // 面板不得再直接把节点 addChild 到场景（老做法：自己 open 后 addChild 到 root）
    const panel = stripComments(readFileSync(path.join(SCRIPT_DIR, 'ServerSelectPanel.ts'), 'utf8'));
    assert.ok(!/addChild\(/.test(panel), '弹窗挂载交给 PopupManager，面板自己不该 addChild');
});
