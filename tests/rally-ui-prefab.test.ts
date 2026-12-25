import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

type Obj = Record<string, any>;

const VIRTUAL_SCROLL_CID = '544earF5qRLB4JTuTnSr11+';

interface IPrefabTable {
    readonly objects: Obj[];
    readonly root: Obj;
    readonly rootId: number;
}

function loadPrefab(path: string): IPrefabTable {
    const objects = JSON.parse(readFileSync(path, 'utf8')) as Obj[];
    const rootId = objects.findIndex((object) => object.__type__ === 'cc.Node' && object._parent === null);
    assert.ok(rootId > 0, `${path} 缺少根节点`);
    return { objects, root: objects[rootId], rootId };
}

function compOf(table: IPrefabTable, node: Obj, type: string): Obj | null {
    for (const ref of node._components ?? []) {
        const comp = table.objects[ref.__id__];
        if (comp?.__type__ === type) return comp;
    }
    return null;
}

function childOf(table: IPrefabTable, node: Obj, name: string): Obj | null {
    for (const ref of node._children ?? []) {
        const child = table.objects[ref.__id__];
        if (child?._name === name) return child;
    }
    return null;
}

function nodeAt(table: IPrefabTable, ref: unknown): Obj | null {
    const id = (ref as { __id__?: number } | null)?.__id__;
    if (id === undefined) return null;
    const object = table.objects[id];
    return object?.__type__ === 'cc.Node' ? object : null;
}

function compAt(table: IPrefabTable, ref: unknown, type: string): Obj | null {
    const id = (ref as { __id__?: number } | null)?.__id__;
    if (id === undefined) return null;
    const object = table.objects[id];
    return object?.__type__ === type ? object : null;
}

function scriptCompOf(table: IPrefabTable): Obj {
    const comp = table.root._components
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((object: Obj) => !String(object.__type__).startsWith('cc.'));
    assert.ok(comp, '根节点缺少弹窗脚本组件');
    return comp;
}

function assertFullScreenWidget(table: IPrefabTable, node: Obj, label: string): void {
    const ui = compOf(table, node, 'cc.UITransform');
    const widget = compOf(table, node, 'cc.Widget');
    assert.ok(ui && widget, `${label} 缺少 UITransform 或 Widget`);
    assert.equal(ui._contentSize.width, 720, `${label} 宽应为 720`);
    assert.equal(ui._contentSize.height, 1280, `${label} 高应为 1280`);
    assert.equal(widget._alignFlags, 45, `${label} Widget 应四边对齐`);
    assert.equal(widget._alignMode, 2, `${label} Widget 应随窗口尺寸对齐`);
    assert.equal(widget._originalWidth, 720);
    assert.equal(widget._originalHeight, 1280);
    const compPrefab = table.objects[widget.__prefab.__id__];
    assert.equal(compPrefab.fileId.length, 22, `${label} Widget fileId 应为 22 位`);
}

function assertLabelProp(table: IPrefabTable, script: Obj, prop: string): void {
    const comp = compAt(table, script[prop], 'cc.Label');
    assert.ok(comp, `${prop} 应指向 cc.Label`);
    const node = table.objects[comp.node.__id__];
    const ui = compOf(table, node, 'cc.UITransform');
    assert.ok(ui && ui._contentSize.width > 0 && ui._contentSize.height > 0, `${prop} 节点尺寸必须为正`);
    assert.ok(String(comp._string ?? '').length > 0, `${prop} 初始文案不能为空`);
}

function assertButtonProp(table: IPrefabTable, script: Obj, prop: string, needCaption = true): void {
    const comp = compAt(table, script[prop], 'cc.Button');
    assert.ok(comp, `${prop} 应指向 cc.Button`);
    const node = table.objects[comp.node.__id__];
    const ui = compOf(table, node, 'cc.UITransform');
    assert.ok(ui && ui._contentSize.width > 0 && ui._contentSize.height > 0, `${prop} 按钮尺寸必须为正`);
    if (!needCaption || node._name === 'CloseBtn') return;
    const hasCaption = (node._children ?? []).some((ref: { __id__: number }) => {
        const child = table.objects[ref.__id__];
        const label = compOf(table, child, 'cc.Label');
        return !!label && String(label._string ?? '').length > 0;
    });
    assert.ok(hasCaption, `${prop} 按钮缺少带文案的 Caption 子节点`);
}

function assertNodeProp(table: IPrefabTable, script: Obj, prop: string): void {
    assert.ok(nodeAt(table, script[prop]), `${prop} 应指向 cc.Node`);
}

function assertSpriteProp(table: IPrefabTable, script: Obj, prop: string): void {
    const comp = compAt(table, script[prop], 'cc.Sprite');
    assert.ok(comp, `${prop} 应指向 cc.Sprite`);
}

function assertArrayProp(table: IPrefabTable, script: Obj, prop: string, expected: number, check: (ref: unknown) => void): void {
    const list = script[prop];
    assert.ok(Array.isArray(list), `${prop} 应为数组`);
    assert.equal(list.length, expected, `${prop} 槽位数量应为 ${expected}`);
    for (const ref of list) check(ref);
}

function collectSpriteFrames(): Set<string> {
    const frames = new Set<string>();
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(path);
                continue;
            }
            if (!entry.name.endsWith('.meta') || entry.name.endsWith('.prefab.meta')) continue;
            try {
                const meta = JSON.parse(readFileSync(path, 'utf8')) as { uuid?: string };
                if (meta.uuid) frames.add(`${meta.uuid}@f9941`);
            } catch {
                continue;
            }
        }
    };
    walk('assets/bundles/bigmap/image');
    walk('assets/resources/image');
    return frames;
}

const SPRITE_FRAMES = collectSpriteFrames();

function assertSpritesResolvable(table: IPrefabTable, label: string, allowEmpty = false): void {
    for (const object of table.objects) {
        if (object.__type__ !== 'cc.Sprite') continue;
        const frame = object._spriteFrame?.__uuid__;
        if (!frame && allowEmpty) continue;
        assert.ok(frame && SPRITE_FRAMES.has(frame), `${label} 引用了不存在的 SpriteFrame：${frame}`);
        if (object._sizeMode === 0) {
            assert.equal(object._isTrimmedMode, false, `${label} CUSTOM Sprite 必须关闭裁剪模式`);
        }
    }
}

function assertFrameProp(table: IPrefabTable, script: Obj, prop: string): void {
    const frame = script[prop]?.__uuid__;
    assert.ok(frame && SPRITE_FRAMES.has(frame), `${prop} 应指向可用的 SpriteFrame`);
}

function assertPopupShell(path: string, name: string): { table: IPrefabTable; script: Obj } {
    const table = loadPrefab(path);
    assert.equal(table.root._name, name);
    const rootInfo = table.objects[table.root._prefab.__id__];
    assert.equal(rootInfo?.__type__, 'cc.PrefabInfo', `${name} 根节点缺少 PrefabInfo`);
    assert.equal(rootInfo.root.__id__, table.rootId, `${name} PrefabInfo.root 应指向根节点`);
    assert.equal(rootInfo.asset.__id__, 0, `${name} PrefabInfo.asset 应指向 Prefab`);
    assertFullScreenWidget(table, table.root, `${name} 根节点`);
    const dim = table.root._children
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((node: Obj) => node._name === 'Dim');
    assert.ok(dim, `${name} 缺少半透明遮罩 Dim`);
    assert.ok(compOf(table, dim, 'cc.BlockInputEvents'), `${name} Dim 必须拦截点击`);
    assertFullScreenWidget(table, dim, `${name} Dim`);
    const close = table.root._children
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((node: Obj) => node._name === 'CloseBtn');
    assert.ok(close, `${name} 缺少统一关闭按钮 CloseBtn`);
    const panel = table.root._children
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((node: Obj) => node._name === 'Panel');
    assert.ok(panel, `${name} 缺少主面板 Panel`);
    const panelSprite = compOf(table, panel, 'cc.Sprite');
    assert.ok(panelSprite, `${name} 的 Panel 缺少主面板底图 Sprite（bg_popup_frame）`);
    assert.ok(panelSprite._spriteFrame?.__uuid__ && SPRITE_FRAMES.has(panelSprite._spriteFrame.__uuid__), `${name} 的 Panel 底图不可解析`);
    assert.equal(panelSprite._type, 1, `${name} 的 Panel 底图应为九宫格`);
    const panelUi = compOf(table, panel, 'cc.UITransform');
    assert.ok(panelUi && panelUi._contentSize.width > 0 && panelUi._contentSize.height > 0, `${name} 的 Panel 尺寸必须为正`);
    assertSpritesResolvable(table, name);
    return { table, script: scriptCompOf(table) };
}

function assertScrollList(table: IPrefabTable, script: Obj, expectedRows: number, label: string): Obj[] {
    const content = nodeAt(table, script.listContent);
    assert.ok(content, `${label} listContent 应指向内容节点`);
    const scroll = compAt(table, script.listScroll, 'cc.ScrollView');
    assert.ok(scroll, `${label} listScroll 应指向 cc.ScrollView`);
    assert.equal(scroll._content.__id__, table.objects.indexOf(content), `${label} ScrollView._content 应指向 listContent`);
    assert.equal(scroll.horizontal, false);
    assert.equal(scroll.vertical, true);
    const rows = script.listRows.map((ref: { __id__: number }) => table.objects[ref.__id__]);
    assert.equal(rows.length, expectedRows);
    assert.ok(rows.every((row: Obj) => row._parent.__id__ === table.objects.indexOf(content)), `${label} ${expectedRows} 个行槽位都应挂在 listContent 下`);
    assert.equal(new Set(rows.map((row: Obj) => row._lpos.y)).size, expectedRows, `${label} 行槽位应按固定间距上下排布，可滚动`);
    return rows;
}

test('RallyTeamPopup prefab 具备完整 UI 结构、资源与脚本绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyTeamPopup.prefab', 'RallyTeamPopup');
    for (const prop of [
        'titleLabel', 'bonusLabel', 'bonusValueLabel', 'countdownLabel', 'targetNameLabel', 'targetLevelLabel',
        'targetCoordLabel', 'targetStateReadyLabel', 'targetStateWaitingLabel',
    ]) assertLabelProp(table, script, prop);
    for (const prop of ['targetCoordTag', 'targetStateReadyTag', 'targetStateWaitingTag']) assertNodeProp(table, script, prop);
    assertSpriteProp(table, script, 'targetPortrait');
    for (const prop of ['closeButton', 'startButton', 'autoJoinButton', 'inviteButton']) assertButtonProp(table, script, prop);
    assertArrayProp(table, script, 'memberRows', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberAvatarSprites', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Sprite')));
    assertArrayProp(table, script, 'kickButtons', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    assertArrayProp(table, script, 'memberLevelBadges', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberLevelLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'memberOnlineDots', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberNameLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'memberServerTags', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberServerLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'memberLeaderTags', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberAutoTags', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberPowerLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'memberReadyTags', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'memberAssistTags', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'disbandButtons', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    assertArrayProp(table, script, 'quitButtons', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    const title = compAt(table, script.titleLabel, 'cc.Label');
    assert.equal(title?._enableOutline, true, '标题需带描边');
    assert.equal(title?._string, '集结中');
    const inviteComp = compAt(table, script.inviteButton, 'cc.Button');
    assert.ok(inviteComp, 'inviteButton 应指向 cc.Button');
    const inviteNode = table.objects[inviteComp.node.__id__];
    const panelNode = table.root._children
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((node: Obj) => node._name === 'Panel');
    assert.ok(panelNode, '缺少 Panel');
    const tray = panelNode._children
        .map((ref: { __id__: number }) => table.objects[ref.__id__])
        .find((node: Obj) => node._name === 'Tray');
    assert.ok(tray, '缺少 Tray');
    assert.equal(inviteNode._parent.__id__, table.objects.indexOf(tray), '邀请空位应挂在 Tray 下随人数定位');
});

test('AutoJoinPopup prefab 具备设置/运行双态所需控件绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/AutoJoinPopup.prefab', 'AutoJoinPopup');
    for (const prop of [
        'titleLabel', 'statusLabel', 'countLabel', 'maxLimitLabel', 'prepaidLabel', 'lineupTitleLabel', 'lineupValueLabel',
        'typesTitleLabel', 'footnoteLabel', 'runStatusLabel', 'remainLabel', 'summaryCountLabel', 'summaryPrepaidLabel',
        'queueTitleLabel', 'noticeLabel',
    ]) assertLabelProp(table, script, prop);
    for (const prop of ['closeButton', 'lineupButton', 'runningLineupButton', 'startButton', 'stopButton']) assertButtonProp(table, script, prop);
    for (const prop of ['countDecreaseButton', 'countIncreaseButton']) assertButtonProp(table, script, prop, false);
    for (const prop of ['settingsRoot', 'settingsTray', 'settingsCard', 'lineupCard', 'runningRoot', 'sliderTrack', 'sliderHandle']) assertNodeProp(table, script, prop);
    assert.equal(nodeAt(table, script.settingsRoot)?._active, true, '设置态默认展示');
    assert.equal(nodeAt(table, script.runningRoot)?._active, false, '运行态默认收起');
    assertSpriteProp(table, script, 'sliderFill');
    assertArrayProp(table, script, 'typeRows', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'typeButtons', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    assertArrayProp(table, script, 'typeCheckboxes', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Sprite')));
    assertArrayProp(table, script, 'typeNameLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'typeCostLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'typeCostIcons', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'queueRows', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'queueNameLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'queueDescLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'queueCountLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertFrameProp(table, script, 'checkboxUncheckedFrame');
    assertFrameProp(table, script, 'checkboxCheckedFrame');
});

test('RallyInvitePopup prefab 具备好友列表行、滚动区域与邀请按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyInvitePopup.prefab', 'RallyInvitePopup');
    for (const prop of ['titleLabel', 'emptyLabel', 'recruitHintLabel', 'inviteAllHintLabel', 'recommendTabLabel', 'friendTabLabel']) {
        assertLabelProp(table, script, prop);
    }
    assert.equal(nodeAt(table, compAt(table, script.emptyLabel, 'cc.Label')?.node)?._active, true, '空态文案节点不能默认隐藏');
    for (const prop of ['closeButton', 'recruitButton', 'inviteAllButton']) assertButtonProp(table, script, prop);
    for (const prop of ['recommendTabButton', 'friendTabButton']) assertButtonProp(table, script, prop, false);
    assertSpriteProp(table, script, 'recommendTabSprite');
    assertSpriteProp(table, script, 'friendTabSprite');
    for (const prop of ['tabNormalFrame', 'tabSelectedFrame', 'inviteFrame', 'invitedFrame']) assertFrameProp(table, script, prop);
    assertArrayProp(table, script, 'rowAvatars', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Sprite')));
    assertArrayProp(table, script, 'rowLevelBadges', 15, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'rowLevelLabels', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'rowOnlineDots', 15, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'rowNameLabels', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'rowDetailLabels', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'rowInviteCaptions', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'listRows', 15, (ref) => assert.ok(nodeAt(table, ref)));
    const scroll = compAt(table, script.listScroll, 'cc.ScrollView');
    assert.ok(scroll && compAt(table, scroll._verticalScrollBar, 'cc.ScrollBar'), '邀请列表绑定纵向滚动条');
    assertArrayProp(table, script, 'inviteButtons', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    assertScrollList(table, script, 15, 'RallyInvitePopup');
    const firstCaption = compAt(table, script.rowInviteCaptions[0], 'cc.Label');
    assert.equal(firstCaption?._string, '邀请', '邀请按钮默认文案应为「邀请」');
});

test('RallyListPopup prefab 具备完整列表行、筛选控件、滚动区域与按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyListPopup.prefab', 'RallyListPopup');
    for (const prop of ['titleLabel', 'summaryLabel', 'emptyLabel', 'minLabel', 'maxLabel']) assertLabelProp(table, script, prop);
    assert.equal(nodeAt(table, compAt(table, script.emptyLabel, 'cc.Label')?.node)?._active, true, '空态文案节点不能默认隐藏');
    for (const prop of ['refreshButton', 'loadMoreButton', 'closeButton']) assertButtonProp(table, script, prop);
    for (const prop of ['minDecreaseButton', 'minIncreaseButton', 'maxDecreaseButton', 'maxIncreaseButton']) {
        assertButtonProp(table, script, prop, false);
    }
    const scroll = compAt(table, script.listScroll, VIRTUAL_SCROLL_CID);
    assert.ok(scroll, 'RallyListPopup listScroll 应指向 VirtualScrollView');
    const scrollNode = nodeAt(table, scroll.node);
    assert.equal(scrollNode?._name, 'ListScroll');
    assert.ok(compOf(table, scrollNode, 'cc.Mask'), 'ListScroll 需要 Mask 裁剪视窗');
    assert.ok(compOf(table, scrollNode, 'cc.Graphics'), 'ListScroll 需要 Graphics 供 Mask 绘制');
    assert.equal(scroll.useVirtualList, true);
    assert.equal(scroll.itemCreationMode, 0, '应以节点模板克隆行');
    assert.equal(scroll.direction, 0, '纵向滚动');
    assert.equal(scroll.gridCount, 1);
    assert.equal(scroll.spacing, 8, '行间距 8');
    assert.equal(scroll.headerSpacing, 8, '顶部留白 8');
    assert.equal(scroll.footerSpacing, 8, '底部留白 8');
    assert.equal(scroll.enableItemClickEffect, false, '行内加入按钮自行处理点击，不缩放整行');
    const content = nodeAt(table, scroll.content);
    assert.equal(content?._name, 'ListContent');
    assert.equal(content?._parent?.__id__, table.objects.indexOf(scrollNode), 'ListContent 应直接挂在 ListScroll 下');
    const contentUi = compOf(table, content, 'cc.UITransform');
    assert.ok(contentUi);
    assert.deepEqual([contentUi._anchorPoint.x, contentUi._anchorPoint.y], [0.5, 1], 'content 锚点应顶部对齐');
    assert.equal(content._children.length, 1, 'ListContent 只保留一个行模板节点');
    const template = nodeAt(table, scroll.itemNode);
    assert.ok(template && template._name === 'TeamRow0', 'itemNode 应指向行模板 TeamRow0');
    assert.equal(template._parent?.__id__, table.objects.indexOf(content), '行模板应挂在 ListContent 下');
    const templateUi = compOf(table, template, 'cc.UITransform');
    assert.ok(templateUi);
    assert.deepEqual([templateUi._contentSize.width, templateUi._contentSize.height], [524, 104], '模板行应为 524×104');
    assert.ok(compOf(table, childOf(table, template, 'RowLabel'), 'cc.Label'), '模板行缺少 RowLabel');
    assert.ok(compOf(table, childOf(table, template, 'JoinBtn'), 'cc.Button'), '模板行缺少 JoinBtn');
    assert.equal(table.objects.filter((object) => object.__type__ === 'cc.ScrollView').length, 0, 'ListScroll 不应再保留 cc.ScrollView');
    assert.equal(table.objects.filter((object) => object.__type__ === 'cc.Node' && String(object._name).startsWith('TeamRow')).length, 1, '不应再保留 15 个静态行节点');
    for (const prop of ['rowLabels', 'listRows', 'joinButtons', 'listContent']) {
        assert.equal(script[prop], undefined, `旧静态行字段 ${prop} 应已移除`);
    }
    const refresh = compAt(table, script.refreshButton, 'cc.Button');
    const loadMore = compAt(table, script.loadMoreButton, 'cc.Button');
    assert.ok(refresh && loadMore);
    const refreshNode = table.objects[refresh.node.__id__];
    const loadMoreNode = table.objects[loadMore.node.__id__];
    const refreshUi = compOf(table, refreshNode, 'cc.UITransform');
    const loadMoreUi = compOf(table, loadMoreNode, 'cc.UITransform');
    assert.ok(refreshUi && loadMoreUi);
    assert.deepEqual([refreshUi._contentSize.width, refreshUi._contentSize.height], [266, 82], '刷新按钮应为 266×82');
    assert.deepEqual([loadMoreUi._contentSize.width, loadMoreUi._contentSize.height], [266, 82], '加载更多按钮应为 266×82');
    assert.equal(refreshNode._lpos.x, -141, '双按钮时刷新按钮在左槽位');
    assert.equal(loadMoreNode._lpos.x, 141, '加载更多按钮在右槽位');
    assert.equal(refreshNode._lpos.y, loadMoreNode._lpos.y, '底部按钮同一水平线');
});

test('RallyListPopup 虚拟列表：列表总数全量交给 VirtualScrollView，不再按 15 行截断', () => {
    const source = readFileSync('assets/script/app/rally/view/RallyListPopup.ts', 'utf8');
    assert.match(source, /import \{ VirtualScrollView \} from '\.\.\/\.\.\/\.\.\/vscrollview\/VScrollView';/);
    assert.match(source, /this\.listScroll\.renderItemFn = \(node, index\) => this\.renderRow\(node, index\);/);
    assert.match(source, /this\.listScroll\.setTotalCount\(count\);/);
    assert.match(source, /this\.listScroll\.refreshIndex\(index\);/);
    assert.doesNotMatch(source, /Math\.min\(list\.teams\.length/);
});

test('RallyInviteAnswerPopup prefab 具备邀请信息、接受/拒绝与关闭按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyInviteAnswerPopup.prefab', 'RallyInviteAnswerPopup');
    for (const prop of ['titleLabel', 'nameLabel', 'detailLabel']) assertLabelProp(table, script, prop);
    for (const prop of ['acceptButton', 'declineButton', 'closeButton']) assertButtonProp(table, script, prop);
    const accept = compAt(table, script.acceptButton, 'cc.Button');
    const decline = compAt(table, script.declineButton, 'cc.Button');
    assert.ok(accept && decline);
    const acceptCaption = compOf(table, table.objects[table.objects[accept.node.__id__]._children[0].__id__], 'cc.Label');
    const declineCaption = compOf(table, table.objects[table.objects[decline.node.__id__]._children[0].__id__], 'cc.Label');
    assert.equal(acceptCaption?._string, '接受');
    assert.equal(declineCaption?._string, '拒绝');
});

test('BigMapMonsterPopup prefab 具备精英野怪详情结构、奖励槽位与集结按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/BigMapMonsterPopup.prefab', 'BigMapMonsterPopup');
    for (const prop of [
        'titleLabel', 'nameLabel', 'coordLabel', 'fogHintLabel', 'firstKillTitleLabel', 'normalTitleLabel',
        'staminaLabel', 'powerLabel', 'rallyLabel',
    ]) assertLabelProp(table, script, prop);
    for (const prop of ['closeButton', 'rallyButton']) assertButtonProp(table, script, prop);
    for (const prop of ['portraitCard', 'coordTag']) assertNodeProp(table, script, prop);
    assertSpriteProp(table, script, 'portraitSprite');
    assertArrayProp(table, script, 'firstKillSlots', 5, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'firstKillIcons', 5, (ref) => assert.ok(compAt(table, ref, 'cc.Sprite')));
    assertArrayProp(table, script, 'firstKillCountLabels', 5, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'normalSlots', 5, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'normalIcons', 5, (ref) => assert.ok(compAt(table, ref, 'cc.Sprite')));
    assertArrayProp(table, script, 'normalCountLabels', 5, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assert.equal(compAt(table, script.titleLabel, 'cc.Label')?._string, '精英野怪');
    assert.equal(compAt(table, script.rallyLabel, 'cc.Label')?._string, '发起集结');
});

test('BigMapPage 预制体挂载集结抽屉：收起态 146、展开态 328，入口与状态绑定到布局脚本', () => {
    const table = loadPrefab('assets/bundles/bigmap/ui/BigMapPage.prefab');
    const script = scriptCompOf(table);
    const bar = nodeAt(table, script.rallyEntryBar);
    assert.ok(bar, 'rallyEntryBar 必须指向节点');
    assert.equal(bar._name, 'RallyEntryBar');
    assert.equal(bar._parent.__id__, table.rootId, '入口栏应挂在页面根节点下');
    const ui = compOf(table, bar, 'cc.UITransform');
    const widget = compOf(table, bar, 'cc.Widget');
    assert.ok(ui && widget, '入口栏缺少 UITransform 或 Widget');
    assert.equal(ui._contentSize.width, 146);
    assert.equal(ui._contentSize.height, 124);
    assert.equal(ui._anchorPoint.x, 1);
    assert.equal(widget._alignFlags, 36, '入口栏应右对齐 + 底部对齐');
    assert.equal(widget._right, 0);
    assert.equal(widget._bottom, 228);

    const expanded = nodeAt(table, script.rallyExpandedContent);
    assert.ok(expanded, 'rallyExpandedContent 应指向节点');
    assert.equal(expanded._name, 'ExpandedContent');
    assert.equal(expanded._active, false, '入口默认收起');
    assert.ok(compOf(table, expanded, 'cc.Mask'), '展开区需要 Mask 裁切');

    const join = compAt(table, script.rallyListButton, 'cc.Button');
    assert.ok(join, 'rallyListButton 应指向 cc.Button');
    const joinNode = table.objects[join.node.__id__];
    assert.equal(joinNode._parent.__id__, table.objects.indexOf(expanded), '加入集结按钮应归属展开区');
    const joinSprite = compOf(table, joinNode, 'cc.Sprite');
    assert.ok(joinSprite?._spriteFrame?.__uuid__ && SPRITE_FRAMES.has(joinSprite._spriteFrame.__uuid__), '加入集结缺少可用底图');
    assert.equal(joinSprite._type, 1, '加入集结底图应为九宫格');
    assert.equal(joinSprite._sizeMode, 0);
    const joinCaptions = (joinNode._children ?? []).map((ref: { __id__: number }) => compOf(table, table.objects[ref.__id__], 'cc.Label'));
    assert.ok(joinCaptions.some((label: Obj | null) => label?._string === '加入集结'), '加入集结按钮文案缺失');

    const toggle = compAt(table, script.rallyAutoJoinButton, 'cc.Button');
    assert.ok(toggle, 'rallyAutoJoinButton 应指向 cc.Button');
    const toggleNode = table.objects[toggle.node.__id__];
    assert.equal(toggleNode._parent.__id__, table.objects.indexOf(expanded), '自动加入开关应归属展开区');
    const expandedLabels = (expanded._children ?? []).map((ref: { __id__: number }) => compOf(table, table.objects[ref.__id__], 'cc.Label'));
    assert.ok(expandedLabels.some((label: Obj | null) => label?._string === '自动加入'), '自动加入文案缺失');

    const anchor = compAt(table, script.rallyAnchorButton, 'cc.Button');
    assert.ok(anchor, 'rallyAnchorButton 应指向 cc.Button');
    const anchorNode = table.objects[anchor.node.__id__];
    assert.equal(anchorNode._parent.__id__, table.objects.indexOf(bar), '集结锚点应挂在 RallyEntryBar 下');
    const anchorLabels = (anchorNode._children ?? []).map((ref: { __id__: number }) => compOf(table, table.objects[ref.__id__], 'cc.Label'));
    assert.ok(anchorLabels.some((label: Obj | null) => label?._string === '集结'), '锚点文案应为 集结');
    for (const prop of ['rallyHandleBg', 'rallyPanelBg', 'rallyArrowLeft', 'rallyArrowRight', 'rallyToggleOn', 'rallyToggleOff', 'rallyToggleThumb', 'rallyStatusDot']) {
        assert.ok(nodeAt(table, script[prop]), `${prop} 应指向节点`);
    }
    for (const prop of ['rallyHandleButton', 'rallyAnchorButton']) {
        assert.ok(compAt(table, script[prop], 'cc.Button'), `${prop} 应指向 cc.Button`);
    }
    const barIndex = table.objects.indexOf(bar);
    for (const object of table.objects) {
        if (object.__type__ !== 'cc.Sprite') continue;
        const owner = table.objects[object.node.__id__];
        let cursor: Obj | undefined = owner;
        let inside = false;
        while (cursor) {
            if (table.objects.indexOf(cursor) === barIndex) { inside = true; break; }
            cursor = cursor._parent ? table.objects[cursor._parent.__id__] : undefined;
        }
        if (!inside) continue;
        const frame = object._spriteFrame?.__uuid__;
        assert.ok(frame && SPRITE_FRAMES.has(frame), `集结抽屉引用了不存在的 SpriteFrame：${frame}`);
        assert.equal(object._sizeMode, 0);
        assert.equal(object._isTrimmedMode, false);
    }
});

test('邀请/接受邀请/聊天招募加入 UI 链路源码接线齐全', () => {
    const teamPopup = readFileSync('assets/script/app/rally/view/RallyTeamPopup.ts', 'utf8');
    assert.match(teamPopup, /inviteButton\.node\.on\(Button\.EventType\.CLICK, this\.onInviteButton, this\)/);
    assert.match(teamPopup, /inviteButton\.interactable = team\.canInvite/);
    assert.match(teamPopup, /RallyIntent\.OpenInvite/);

    const invitePopup = readFileSync('assets/script/app/rally/view/RallyInvitePopup.ts', 'utf8');
    assert.match(invitePopup, /RallyIntent\.Invite/);
    assert.match(invitePopup, /RallyIntent\.CloseInvite/);
    assert.match(invitePopup, /RallyIntent\.InviteAllOnline/);
    assert.match(invitePopup, /RallyIntent\.SetInviteTab/);
    assert.match(invitePopup, /RallyInviteTab\.Recommend/);

    const autoJoinPopup = readFileSync('assets/script/app/rally/view/AutoJoinPopup.ts', 'utf8');
    assert.match(autoJoinPopup, /RallyIntent\.SetAutoJoinCount/);
    assert.match(autoJoinPopup, /RallyIntent\.CloseAutoJoin/);
    assert.match(autoJoinPopup, /EventType\.TOUCH_MOVE/);

    const answerPopup = readFileSync('assets/script/app/rally/view/RallyInviteAnswerPopup.ts', 'utf8');
    assert.match(answerPopup, /RallyIntent\.ReplyInvite/);
    assert.match(answerPopup, /RallyIntent\.DismissInvite/);

    const entry = readFileSync('assets/script/app/rally/application/RallyEntry.ts', 'utf8');
    assert.match(entry, /RallyInvitePopup\.open\(/);
    assert.match(entry, /RallyInviteAnswerPopup\.open\(/);
    assert.match(entry, /loadRallyInviteTargets\(options\.selfRoleId\)/);

    const controller = readFileSync('assets/script/app/rally/application/RallyController.ts', 'utf8');
    assert.match(controller, /normalizeTeamInviteBro/);
    assert.match(controller, /const params = \[String\(team\.targetId\)\];/);

    const chatPage = readFileSync('assets/script/app/chat/ChatPage.ts', 'utf8');
    assert.match(chatPage, /submitRallyRecruitJoin\(row\.roleId\)/);
    assert.doesNotMatch(chatPage, /FW\.showTip\(CHAT_TEXTS\.joinUnavailable\)/);
});

test('精英野怪详情接线：集结怪走独立弹窗，BigMapPage 管理开合与关闭', () => {
    const content = readFileSync('assets/script/app/bigmap/view/BigMapPageContent.ts', 'utf8');
    assert.match(content, /export function buildBigMapMonsterPopupContent\(/);
    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.match(page, /BigMapMonsterPopup\.open\(/);
    assert.match(page, /closeByClass\(BigMapMonsterPopup, PopupCloseReason\.Force\)/);
    assert.match(page, /this\.closeMonsterPopup\(\)/);
    const popup = readFileSync('assets/script/app/bigmap/view/BigMapMonsterPopup.ts', 'utf8');
    assert.match(popup, /BigMapIntent\.Primary/);
    assert.match(popup, /BigMapIntent\.Clear/);
    const catalog = readFileSync('assets/script/core/asset/BundleCatalog.ts', 'utf8');
    assert.match(catalog, /'ui\/BigMapMonsterPopup'/);
});

test('集结 UI 入口链路源码：Layout 派发意图 → Controller 发事件 → Entry 打开列表/自动加入', () => {
    const layout = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.match(layout, /rallyListButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyListClick, this\)/);
    assert.match(layout, /rallyAutoJoinButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyAutoJoinClick, this\)/);
    assert.match(layout, /rallyHandleButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyToggleClick, this\)/);
    assert.match(layout, /rallyAnchorButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyToggleClick, this\)/);
    assert.match(layout, /this\.rallyEntryBar\.active = !base/);
    assert.match(layout, /BigMapIntent\.OpenRallyList/);
    assert.match(layout, /BigMapIntent\.OpenRallyAutoJoin/);
    const controller = readFileSync('assets/script/app/bigmap/application/BigMapController.ts', 'utf8');
    assert.match(controller, /BIGMAP_OPEN_RALLY_LIST/);
    assert.match(controller, /BIGMAP_OPEN_RALLY_AUTO_JOIN/);
    const entry = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8');
    assert.match(entry, /EventMgr\.instance\.on\(BIGMAP_OPEN_RALLY_LIST, this\.onOpenRallyList, this\)/);
    assert.match(entry, /EventMgr\.instance\.on\(BIGMAP_OPEN_RALLY_AUTO_JOIN, this\.onOpenRallyAutoJoin, this\)/);
    assert.match(entry, /this\.rallyEntry\?\.openList\(\)/);
    assert.match(entry, /this\.rallyEntry\?\.openAutoJoin\(\)/);
    assert.match(entry, /onAutoJoinChange: \(open\) => page\?\.setRallyAutoJoinOpen\(open\)/);
    const rallyEntry = readFileSync('assets/script/app/rally/application/RallyEntry.ts', 'utf8');
    assert.match(rallyEntry, /this\.options\.onAutoJoinChange\(open\)/);
});

test('RallyListPopup 视图：跨页条目全量交给 VirtualScrollView，行内加入按当前 dataIndex 派发意图', () => {
    const emitted: Array<{ type: string; payload: any }> = [];
    const calls: string[] = [];
    let totalCount = -1;

    class FakeLabel {
        string = '';
    }

    function makeFakeNode(name: string): Record<string, any> {
        return {
            name,
            active: true,
            position: { x: 0, y: 0 },
            listeners: [] as Array<{ type: string; cb: Function; target: unknown }>,
            on(type: string, cb: Function, target?: unknown) {
                this.listeners.push({ type, cb, target });
            },
            off(type: string, cb: Function, target?: unknown) {
                this.listeners = this.listeners.filter((item) => item.type !== type || item.cb !== cb || item.target !== target);
            },
            setPosition(x: number, y: number) {
                this.position = { x, y };
            },
        };
    }

    class FakeButton {
        static EventType = { CLICK: 'click' };
        interactable = true;
        node: Record<string, any>;
        constructor() {
            this.node = makeFakeNode('button');
        }
    }

    class FakeVirtualScrollView {
        renderItemFn: ((node: any, index: number) => void) | null = null;
    }

    class FakeVScrollViewItem {
        dataIndex = -1;
    }

    const popupExports: Record<string, any> = {};
    const source = readFileSync('assets/script/app/rally/view/RallyListPopup.ts', 'utf8');
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const mocks: Record<string, unknown> = {
        cc: {
            _decorator: { ccclass: (_name: string) => (ctor: unknown) => ctor, property: () => () => undefined },
            Button: FakeButton,
            Label: FakeLabel,
            Node: class FakeNode {},
        },
        '../../../framework/event/EventMgr': {
            EventMgr: {
                instance: {
                    on() {},
                    offTarget() {},
                    emit(type: string, payload: any) { emitted.push({ type, payload }); },
                },
            },
        },
        '../../../framework/ui/PopupBase': { PopupBase: class PopupBase { closeByButton() {} } },
        '../../../framework/ui/PopupDef': { PopupCloseReason: { Force: 'force' } },
        '../../../vscrollview/VScrollView': { VirtualScrollView: FakeVirtualScrollView },
        '../../../vscrollview/VScrollViewItem': { VScrollViewItem: FakeVScrollViewItem },
        '../application/RallyEvents': {
            RallyIntent: { CloseList: 'close-list', RefreshList: 'refresh-list', LoadMoreList: 'load-more-list', StepListFilter: 'step-filter', Join: 'join' },
            RallyUiEvent: { Intent: 'rally-intent' },
            RallyViewEvent: { Render: 'rally-render' },
        },
        './RallyText': {
            RALLY_TEXT: {
                listTitle: '集结列表', level: '等级', unlimited: '不限', listFilterOff: '不筛选等级',
                minLevel: '下限', maxLevel: '上限', listLoading: '加载中', listEmpty: '暂无符合条件的队伍',
                target: '目标', countdown: '倒计时',
            },
            formatRallyRemain: (seconds: number) => `${seconds}秒`,
            formatRallyTeamBonus: (pct: number) => `+${pct}%`,
        },
    };
    runInNewContext(code, {
        exports: popupExports,
        console,
        require: (name: string) => {
            if (Object.prototype.hasOwnProperty.call(mocks, name)) return mocks[name];
            throw new Error(`unexpected import ${name}`);
        },
    });

    const popup = new popupExports.RallyListPopup() as Record<string, any>;
    for (const name of ['titleLabel', 'summaryLabel', 'emptyLabel', 'minLabel', 'maxLabel']) popup[name] = new FakeLabel();
    for (const name of ['minDecreaseButton', 'minIncreaseButton', 'maxDecreaseButton', 'maxIncreaseButton', 'refreshButton', 'loadMoreButton', 'closeButton']) {
        popup[name] = new FakeButton();
    }
    const scroll = {
        renderItemFn: null as ((node: any, index: number) => void) | null,
        setTotalCount(count: number) { totalCount = count; calls.push(`setTotalCount:${count}`); },
        skipSnapToEndOnce() { calls.push('skipSnap'); },
        refreshIndex(index: number) { calls.push(`refreshIndex:${index}`); },
        scrollToTop(animate: boolean) { calls.push(`scrollToTop:${animate}`); },
    };
    popup.listScroll = scroll;
    popup.onInit();
    assert.equal(typeof scroll.renderItemFn, 'function', 'onInit 应把行渲染回调挂到 VirtualScrollView');

    const teams = Array.from({ length: 30 }, (_, i) => ({
        teamId: `t${i}`, leaderName: `队长${i}`, targetName: '', targetLevel: 3 + (i % 5),
        curCount: 1, capacity: 4, remainSeconds: 60, damageBonusPct: 5, canJoin: i !== 17,
    }));
    const state = (count: number) => ({
        list: {
            teams: teams.slice(0, count), levelMin: 0, levelMax: 0, filterEnabled: false, canStepFilter: false,
            loading: false, empty: count === 0, canRefresh: true, hasMore: count < teams.length, canLoadMore: true,
        },
    });

    popup.render(state(15));
    assert.equal(totalCount, 15, '首屏 15 条应交给虚拟列表');
    assert.deepEqual(calls, ['setTotalCount:15', 'scrollToTop:false']);

    calls.length = 0;
    popup.render(state(30));
    assert.equal(totalCount, 30, '加载更多后 30 条应全部交给虚拟列表，不再按 15 行截断');
    assert.deepEqual(calls, ['skipSnap', 'setTotalCount:30'], '追加页应跳过吸底并保持原滚动位置');

    calls.length = 0;
    popup.render(state(30));
    assert.equal(calls.length, 30, '同数量刷新应逐条 refreshIndex 刷新可见行倒计时');
    assert.equal(calls[0], 'refreshIndex:0');
    assert.equal(calls[29], 'refreshIndex:29');

    const rowLabel = new FakeLabel();
    const joinButton = new FakeButton();
    const joinNode = makeFakeNode('JoinBtn');
    joinButton.node = joinNode;
    const rowNode: Record<string, any> = {
        getChildByName(name: string) {
            if (name === 'RowLabel') return { getComponent: (type: unknown) => (type === FakeLabel ? rowLabel : null) };
            if (name === 'JoinBtn') {
                return {
                    getComponent: (type: unknown) => (type === FakeButton ? joinButton : null),
                    on: joinNode.on.bind(joinNode),
                    off: joinNode.off.bind(joinNode),
                };
            }
            return null;
        },
    };
    joinNode.parent = rowNode;
    scroll.renderItemFn!(rowNode, 16);
    assert.match(rowLabel.string, /队长16/);
    assert.match(rowLabel.string, /目标 Lv\.4/);
    assert.equal(joinButton.interactable, true);
    scroll.renderItemFn!(rowNode, 17);
    assert.equal(joinNode.listeners.length, 1, '同一行重复渲染时先 off 再 on，不叠加点击监听');
    assert.equal(joinNode.listeners[0].type, 'click');
    assert.equal(joinNode.listeners[0].target, popup);
    assert.equal(joinButton.interactable, false);

    popup.eventScope = 'scope-1';
    rowNode.getComponent = (type: unknown) => (type === FakeVScrollViewItem ? { dataIndex: 16 } : null);
    joinNode.listeners[0].cb.call(popup, joinButton);
    assert.deepEqual(JSON.parse(JSON.stringify(emitted.at(-1))), {
        type: 'rally-intent',
        payload: { intent: { kind: 'join', teamId: 't16' }, scope: 'scope-1' },
    });
    const sent = emitted.length;
    rowNode.getComponent = (type: unknown) => (type === FakeVScrollViewItem ? { dataIndex: 17 } : null);
    joinNode.listeners[0].cb.call(popup, joinButton);
    assert.equal(emitted.length, sent, '不可加入的行点击不应派发加入意图');
});
