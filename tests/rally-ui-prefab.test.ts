import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

type Obj = Record<string, any>;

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

function assertButtonProp(table: IPrefabTable, script: Obj, prop: string): void {
    const comp = compAt(table, script[prop], 'cc.Button');
    assert.ok(comp, `${prop} 应指向 cc.Button`);
    const node = table.objects[comp.node.__id__];
    const ui = compOf(table, node, 'cc.UITransform');
    assert.ok(ui && ui._contentSize.width > 0 && ui._contentSize.height > 0, `${prop} 按钮尺寸必须为正`);
    if (node._name === 'CloseBtn') return;
    const hasCaption = (node._children ?? []).some((ref: { __id__: number }) => {
        const child = table.objects[ref.__id__];
        const label = compOf(table, child, 'cc.Label');
        return !!label && String(label._string ?? '').length > 0;
    });
    assert.ok(hasCaption, `${prop} 按钮缺少带文案的 Caption 子节点`);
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
    assertSpritesResolvable(table, name);
    return { table, script: scriptCompOf(table) };
}

test('RallyTeamPopup prefab 具备完整 UI 结构、资源与脚本绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyTeamPopup.prefab', 'RallyTeamPopup');
    for (const prop of ['titleLabel', 'targetLabel', 'countdownLabel', 'bonusLabel', 'stateLabel']) {
        assertLabelProp(table, script, prop);
    }
    for (const prop of ['closeButton', 'startButton', 'disbandButton', 'quitButton', 'inviteButton', 'recruitButton']) {
        assertButtonProp(table, script, prop);
    }
    assertArrayProp(table, script, 'memberLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'memberRows', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'kickButtons', 3, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    const title = compAt(table, script.titleLabel, 'cc.Label');
    assert.equal(title._enableOutline, true, '标题需带描边');
});

test('RallyListPopup prefab 具备完整列表行、筛选控件、滚动区域与按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyListPopup.prefab', 'RallyListPopup');
    for (const prop of ['titleLabel', 'summaryLabel', 'emptyLabel', 'minLabel', 'maxLabel']) assertLabelProp(table, script, prop);
    for (const prop of [
        'refreshButton', 'loadMoreButton', 'closeButton',
        'minDecreaseButton', 'minIncreaseButton', 'maxDecreaseButton', 'maxIncreaseButton',
    ]) assertButtonProp(table, script, prop);
    assertArrayProp(table, script, 'rowLabels', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'listRows', 15, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'joinButtons', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    const content = nodeAt(table, script.listContent);
    assert.ok(content, 'listContent 应指向内容节点');
    const scroll = compAt(table, script.listScroll, 'cc.ScrollView');
    assert.ok(scroll, 'listScroll 应指向 cc.ScrollView');
    assert.equal(scroll._content.__id__, table.objects.indexOf(content), 'ScrollView._content 应指向 listContent');
    assert.equal(scroll.horizontal, false);
    assert.equal(scroll.vertical, true);
    const rows = script.listRows.map((ref: { __id__: number }) => table.objects[ref.__id__]);
    assert.ok(rows.every((row: Obj) => row._parent.__id__ === table.objects.indexOf(content)), '15 个行槽位都应挂在 listContent 下');
    const ys = rows.map((row: Obj) => row._lpos.y);
    assert.equal(new Set(ys).size, 15, '行槽位应按固定间距上下排布，可滚动');
});

test('AutoJoinPopup prefab 具备设置/状态双态所需控件绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/AutoJoinPopup.prefab', 'AutoJoinPopup');
    for (const prop of ['titleLabel', 'statusLabel', 'remainLabel', 'countLabel', 'prepaidLabel', 'refundLabel', 'lineupLabel']) {
        const comp = compAt(table, script[prop], 'cc.Label');
        assert.ok(comp, `${prop} 应指向 cc.Label`);
        if (prop !== 'remainLabel' && prop !== 'refundLabel') assert.ok(String(comp._string).length > 0, `${prop} 初始文案不能为空`);
    }
    for (const prop of ['countDecreaseButton', 'countIncreaseButton', 'lineupButton', 'startButton', 'stopButton', 'closeButton']) {
        assertButtonProp(table, script, prop);
    }
    assertArrayProp(table, script, 'typeLabels', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'typeRows', 4, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'typeButtons', 4, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
});

test('RallyInvitePopup prefab 具备好友列表行、滚动区域与邀请按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyInvitePopup.prefab', 'RallyInvitePopup');
    for (const prop of ['titleLabel', 'hintLabel', 'emptyLabel']) assertLabelProp(table, script, prop);
    assertButtonProp(table, script, 'closeButton');
    assertArrayProp(table, script, 'rowLabels', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Label')));
    assertArrayProp(table, script, 'listRows', 15, (ref) => assert.ok(nodeAt(table, ref)));
    assertArrayProp(table, script, 'inviteButtons', 15, (ref) => assert.ok(compAt(table, ref, 'cc.Button')));
    const content = nodeAt(table, script.listContent);
    assert.ok(content, 'listContent 应指向内容节点');
    const scroll = compAt(table, script.listScroll, 'cc.ScrollView');
    assert.ok(scroll, 'listScroll 应指向 cc.ScrollView');
    assert.equal(scroll._content.__id__, table.objects.indexOf(content), 'ScrollView._content 应指向 listContent');
    assert.equal(scroll.horizontal, false);
    assert.equal(scroll.vertical, true);
    const rows = script.listRows.map((ref: { __id__: number }) => table.objects[ref.__id__]);
    assert.ok(rows.every((row: Obj) => row._parent.__id__ === table.objects.indexOf(content)), '15 个好友行槽位都应挂在 listContent 下');
    assert.equal(new Set(rows.map((row: Obj) => row._lpos.y)).size, 15, '好友行槽位应按固定间距上下排布');
    const captions = script.inviteButtons.map((ref: { __id__: number }) => {
        const button = table.objects[ref.__id__];
        const node = table.objects[button.node.__id__];
        const caption = table.objects[node._children[0].__id__];
        return compOf(table, caption, 'cc.Label')?._string;
    });
    assert.ok(captions.every((text: string | undefined) => text === '邀请'), '每行邀请按钮文案应为「邀请」');
});

test('RallyInviteAnswerPopup prefab 具备邀请信息、接受/拒绝与关闭按钮绑定', () => {
    const { table, script } = assertPopupShell('assets/bundles/bigmap/ui/RallyInviteAnswerPopup.prefab', 'RallyInviteAnswerPopup');
    for (const prop of ['titleLabel', 'nameLabel', 'detailLabel']) assertLabelProp(table, script, prop);
    for (const prop of ['acceptButton', 'declineButton', 'closeButton']) assertButtonProp(table, script, prop);
    const accept = compAt(table, script.acceptButton, 'cc.Button');
    const decline = compAt(table, script.declineButton, 'cc.Button');
    const acceptCaption = compOf(table, table.objects[table.objects[accept!.node.__id__]._children[0].__id__], 'cc.Label');
    const declineCaption = compOf(table, table.objects[table.objects[decline!.node.__id__]._children[0].__id__], 'cc.Label');
    assert.equal(acceptCaption?._string, '接受');
    assert.equal(declineCaption?._string, '拒绝');
});

test('BigMapPage 预制体挂载「加入集结 / 自动加入」入口按钮并绑定到布局脚本', () => {
    const table = loadPrefab('assets/bundles/bigmap/ui/BigMapPage.prefab');
    const script = scriptCompOf(table);
    const bar = nodeAt(table, script.rallyEntryBar);
    assert.ok(bar, 'rallyEntryBar 必须指向节点');
    assert.equal(bar._name, 'RallyEntryBar');
    assert.equal(bar._parent.__id__, table.rootId, '入口栏应挂在页面根节点下');
    for (const [prop, text] of [['rallyListButton', '加入集结'], ['rallyAutoJoinButton', '自动加入']] as const) {
        const button = compAt(table, script[prop], 'cc.Button');
        assert.ok(button, `${prop} 应指向 cc.Button`);
        const node = table.objects[button.node.__id__];
        assert.equal(node._parent.__id__, table.objects.indexOf(bar), `${prop} 应挂在 RallyEntryBar 下`);
        const sprite = compOf(table, node, 'cc.Sprite');
        assert.ok(sprite?._spriteFrame?.__uuid__ && SPRITE_FRAMES.has(sprite._spriteFrame.__uuid__), `${prop} 缺少可用底图`);
        const captions = (node._children ?? []).map((ref: { __id__: number }) => compOf(table, table.objects[ref.__id__], 'cc.Label'));
        assert.ok(captions.some((label: Obj | null) => label?._string === text), `${prop} 文案应为 ${text}`);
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

test('集结 UI 入口链路源码：Layout 派发意图 → Controller 发事件 → Entry 打开列表/自动加入', () => {
    const layout = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.match(layout, /rallyListButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyListClick, this\)/);
    assert.match(layout, /rallyAutoJoinButton\.node\.on\(Button\.EventType\.CLICK, this\.onRallyAutoJoinClick, this\)/);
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
});