import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { readExpandedPrefab } from './helpers/prefab-expand';

const uiRoot = 'assets/bundles/bigmap/ui';
const path = `${uiRoot}/BigMapPage.prefab`;

test('大地图预制体的父节点不能重复挂载同一个子节点，否则 Cocos Node.walk 会卡死', () => {
    for (const file of readdirSync(uiRoot).filter(name => name.endsWith('.prefab'))) {
        const entries: { __type__: string; _name: string; _children: { __id__: number }[] }[] =
            JSON.parse(readFileSync(`${uiRoot}/${file}`, 'utf8'));
        for (const node of entries) {
            if (node.__type__ !== 'cc.Node') continue;
            const seen = new Set<number>();
            for (const { __id__: id } of node._children ?? []) {
                assert.ok(!seen.has(id), `${file} 的 ${node._name} 重复挂载 ${entries[id]._name} (#${id})`);
                seen.add(id);
            }
        }
    }
});

test('大地图预制体直接放在 ui 根目录', () => {
    assert.deepEqual(readdirSync(uiRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()), []);
});
test('页面、基地与公共样式不再运行时搭建 UI', () => {
    for (const file of readdirSync('assets/script/app/bigmap/view').filter((name) => name.endsWith('.ts'))) {
        const source = readFileSync(`assets/script/app/bigmap/view/${file}`, 'utf8');
        assert.doesNotMatch(source, /new Node\(|\.addComponent\(|createUiNode|createLabel|createButton|createBigMapSprite|destroyAllChildren/);
    }
    assert.ok(existsSync(path), '固定界面必须落为可编辑 Prefab');
});

test('基地建筑走贴底卡：不再进居中 InfoPopup，点空地能收起，卡片节点与引用完整', () => {
    const page = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    // 卡片是**非模态**的那一层，必须由页面主动驱动。
    assert.match(page, /renderPlotCard/);
    // 旧路径：基地建筑曾走 `mode === 'base' && selectedPlotHexId >= 0` 分支塞进居中详情弹窗。
    assert.doesNotMatch(page, /this\.mode === 'base' && this\.selectedPlotHexId >= 0/,
        '基地建筑不该再走居中 InfoPopup');
    // 非模态没有"点空白关闭"的天然时机，必须在地图侧补一条 clear。
    assert.match(readFileSync('assets/script/app/bigmap/view/BigMapBaseView.ts', 'utf8'), /kind: BigMapIntent\.Clear/);

    const objects = JSON.parse(readFileSync(path, 'utf8'));
    const card = objects.find((o: { __type__: string; _name?: string }) => o.__type__ === 'cc.Node' && o._name === 'PlotCard');
    assert.ok(card, '页面预制体必须有 PlotCard 节点');
    const widget = card._components
        .map((r: { __id__: number }) => objects[r.__id__])
        .find((c: { __type__: string }) => c.__type__ === 'cc.Widget');
    assert.ok(widget, 'PlotCard 必须挂 cc.Widget');
    assert.equal(widget._alignFlags, 20, '卡片必须贴底 + 水平居中');
    assert.match(readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8'),
        /cardWidget\.bottom = dockHeight \+ 12/, '详情应放在基地底栏上方');

    const layout = objects.find((o: object) => 'plotCard' in o && 'baseView' in o);
    assert.ok(layout, 'BigMapPageLayout 应持有 plotCard');
    assert.ok(objects[layout.plotCard.__id__], 'plotCard 引用必须能解析');
});

test('页面模板引用完整，所有 UI 节点都有尺寸组件，CUSTOM Sprite 禁止裁剪回写', () => {
    const objects = readExpandedPrefab(path);
    const bindings = objects.find((o: object) => 'topHud' in o && 'buildMenuButton' in o);
    assert.ok(bindings);
    for (const [name, ref] of Object.entries(bindings)) {
        if (ref && typeof ref === 'object' && '__id__' in ref) assert.ok(objects[ref.__id__ as number], name);
    }
    const topHud = objects.find((o: any) => o && 'hudTopBar' in o && 'queueCard' in o);
    assert.ok(topHud, 'TopHud 组件必须持有 HudTopBar 公共件（玩家卡 + 资源栏）');
    const hudTopBar = objects[topHud.hudTopBar.__id__];
    assert.ok(hudTopBar && 'playerCard' in hudTopBar && 'resBar' in hudTopBar, 'hudTopBar 必须解析到 HudTopBar 组件');
    const playerCard = objects[hudTopBar.playerCard.__id__];
    assert.ok(playerCard && 'avatarIcon' in playerCard && 'powerLabel' in playerCard, 'playerCard 必须解析到 MainResBar 组件');
    const resBar = objects[hudTopBar.resBar.__id__];
    assert.ok(resBar && 'resKeys' in resBar, 'resBar 必须解析到 ResBar 组件');
    for (const key of ['slot0', 'slot1', 'slot2', 'slot3', 'slot4']) assert.ok(objects[resBar[key].__id__], key);
    for (const node of objects.filter((o: { __type__: string }) => o.__type__ === 'cc.Node')) {
        assert.equal(node._layer, 33554432, node._name);
        assert.ok(node._components.some((r: { __id__: number }) => objects[r.__id__].__type__ === 'cc.UITransform'), node._name);
    }
    for (const sprite of objects.filter((o: { __type__: string; _sizeMode: number }) => o.__type__ === 'cc.Sprite' && o._sizeMode === 0)) {
        assert.equal(sprite._isTrimmedMode, false);
    }
    // 贴图引用的**类型**必须是 SpriteFrame。
    // 2026-11-11 踩过：MCP 用 png 主 uuid 设 `spriteFrame`，落盘成
    // `__expectedType__: cc.ImageAsset`，于是 `Sprite.__preload` → `Simple.updateUVs`
    // 读 `imageAsset.uv[0]` 直接崩（编辑器打 prefab 就一串 `Cannot read properties of undefined (reading '0')`）。
    // 正确写法是 spriteFrame 子资源 uuid：`<pngUuid>@f9941`。
    for (const sprite of objects.filter((o: { __type__: string }) => o.__type__ === 'cc.Sprite')) {
        const frame = sprite._spriteFrame;
        if (!frame) continue;
        assert.equal(frame.__expectedType__, 'cc.SpriteFrame',
            `Sprite 的 spriteFrame 类型写成 ${frame.__expectedType__}，运行时会崩在 Simple.updateUVs`);
    }
    const base = objects.find((o: object) => 'plotTemplate' in o && 'viewport' in o);
    assert.ok(base);
    const plot = objects.find((o: object) => 'resource' in o && 'badgeTransform' in o);
    assert.ok(plot);
    assert.equal(plot.node.__id__, base.plotTemplate.__id__);
    assert.ok(!('selection' in plot), '399 个格子只共用一个选区');
    const graphics = objects[base.selectionLayer.__id__];
    assert.equal(graphics.__type__, 'cc.Graphics');
    assert.equal(graphics._enabled, false);
    const layer = objects[graphics.node.__id__];
    assert.equal(layer._name, 'SelectionLayer');
    const graphicNodes = objects.filter((o: { __type__: string }) => o.__type__ === 'cc.Graphics')
        .map((o: { node: { __id__: number } }) => objects[o.node.__id__]._name);
    assert.deepEqual(graphicNodes.sort(), ['BaseViewport', 'SelectionLayer']);
    assert.equal(layer._parent.__id__, base.content.__id__);
    const order = objects[base.content.__id__]._children.map((ref: { __id__: number }) => ref.__id__);
    assert.equal(order.indexOf(graphics.node.__id__), order.indexOf(base.plots.__id__) - 1);
});

test('页面宿主也走 prefab：入口不再用代码 new 节点 / addComponent 搭 UI', () => {
    const source = readFileSync('assets/script/app/bigmap/application/BigMapEntry.ts', 'utf8');
    // 注释里提到 `addComponent` 是允许的（说明历史做法），只查真实代码行。
    const code = source.split('\n').filter((line) => {
        const text = line.trim();
        return !text.startsWith('*') && !text.startsWith('//') && !text.startsWith('/*');
    });
    assert.equal(code.some((line) => /new\s+Node\(/.test(line)), false,
        '入口不该 new Node 搭页面宿主 —— 应使用 ui/BigMapPageHost.prefab');
    assert.equal(code.some((line) => /\.addComponent\(/.test(line)), false,
        '入口不该 addComponent 搭 UI —— 组件配置应在 prefab 里');
});

test('建造目录已下线独立弹窗，统一收归底栏 DesignDock：Popup 已彻底移除，DesignDock 承载完整建造与升级', () => {
    const popupPath = 'assets/bundles/bigmap/ui/BigMapBuildMenuPopup.prefab';
    const popupScriptPath = 'assets/script/app/bigmap/view/BigMapBuildMenuPopup.ts';
    assert.equal(existsSync(popupPath), false, 'BigMapBuildMenuPopup.prefab 必须已删除');
    assert.equal(existsSync(popupScriptPath), false, 'BigMapBuildMenuPopup.ts 必须已删除');

    // 页面侧：面板与手写遮罩都已移除，BigMapPage.ts 中不再引用或打开独立弹窗
    const pageObjects = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>[];
    for (const name of ['BuildPanel', 'BuildMenuDim', 'BuildRowTemplate', 'Backdrop']) {
        assert.equal(pageObjects.some((item) => item.__type__ === 'cc.Node' && item._name === name), false,
            `页面里不该再有 ${name}`);
    }

    // 验证 DesignDock 结构完整
    const dock = pageObjects.find((item) => item.__type__ === 'cc.Node' && item._name === 'DesignDock');
    assert.ok(dock, '页面预制体中必须存在 DesignDock');
    const topRow = pageObjects.find((item) => item.__type__ === 'cc.Node' && item._name === 'TopRow');
    assert.ok(topRow, 'DesignDock 必须包含 TopRow');
    const cards = pageObjects.find((item) => item.__type__ === 'cc.Node' && item._name === 'Cards');
    assert.ok(cards, 'DesignDock 必须包含 Cards 建筑卡容器');

    // 未解锁展示卡（Card0）补置灰按钮底图：锁卡点击无反馈，视觉上仍保留「置灰按钮」。
    const card0 = pageObjects.find((item) => item.__type__ === 'cc.Node' && item._name === 'Card0') as
        { _children: { __id__: number }[] } | undefined;
    assert.ok(card0, 'Cards 必须包含 Card0 未解锁展示卡');
    const card0Children = card0!._children.map((ref) => pageObjects[ref.__id__] as { _name: string });
    const lockIndex = card0Children.findIndex((child) => child._name === 'BtnLock');
    const reasonIndex = card0Children.findIndex((child) => child._name === 'Reason');
    assert.ok(lockIndex >= 0, 'Card0 必须有置灰按钮底图 BtnLock');
    assert.ok(lockIndex < reasonIndex, 'BtnLock 必须在 Reason 之下，解锁条件文字盖在按钮上');
    const lockNode = pageObjects[card0!._children[lockIndex].__id__] as { _components: { __id__: number }[] };
    const lockSprite = lockNode._components
        .map((ref) => pageObjects[ref.__id__] as Record<string, any>)
        .find((item) => item.__type__ === 'cc.Sprite');
    assert.ok(lockSprite, 'BtnLock 必须挂 Sprite');
    assert.equal(lockSprite!._spriteFrame.__uuid__, '629dadbf-58fb-4f07-8c9f-16f310898464@f9941',
        'BtnLock 复用公共九宫绿钮 btn_secondary_green（与建造按钮同源）');
    assert.equal(lockSprite!._type, 1, '公共九宫按钮必须 SLICED');
    assert.equal(lockSprite!._sizeMode, 0, '公共九宫按钮必须 CUSTOM');
    assert.equal(lockSprite!._isTrimmedMode, false, '公共九宫按钮必须关 trim');
    assert.deepEqual([lockSprite!._color.r, lockSprite!._color.g, lockSprite!._color.b],
        [112, 116, 126], 'BtnLock 底色必须是置灰态 lockedArt');

    const pageSource = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.doesNotMatch(pageSource, /BigMapBuildMenuPopup/, 'BigMapPage.ts 不得再引用 BigMapBuildMenuPopup');
    assert.doesNotMatch(pageSource, /refreshBuildMenu/, 'BigMapPage.ts 不得再有 refreshBuildMenu');
});

test('建筑卡主按钮两段式：取消建造 / 升级必须二次确认', () => {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPlotCard.ts', 'utf8');
    assert.match(source, /confirmPending/, '主按钮要有确认态');
    assert.match(source, /确认取消？/, '取消建造的确认文案');
    assert.match(source, /确认升级？/, '升级的确认文案');
    // 第一下只改文案，不能直接发意图 —— 否则「点错就丢资源」的老问题会回来。
    assert.doesNotMatch(source, /private handlePrimary\(\): void \{ this\.sendIntent/,
        'handlePrimary 不能一进来就发意图');
    // 500ms 全量 refresh 会覆盖按钮文案，确认态必须优先。
    assert.match(source, /if \(this\.confirmPending\) \{[\s\S]{0,120}primaryLabel\.string/,
        'render 里确认态要盖过常规文案');
});

test('底板染色代理 BigMapPanel 已整文件移除：prefab 不再挂它，底板色只留在 Sprite 的 _color 上', () => {
    // 2026-11-12 彻底清：`BigMapPanel` 只做一件事 —— `onEnable` 把 `background.color` 写成 `fill`。
    // 它挂过的 5 个节点（BigMapPage 的 BaseFallback / ResourceCard / QueueStatus / ModeFrameFallback
    // ＋ 建造目录弹窗根节点）Sprite `_color` **全都恰好等于自己的 `fill`** ⇒ 运行时是 no-op 复写，
    // 而且还和 Sprite 构成两个真源（改 Sprite 的颜色会被 `onEnable` 刷回 `fill`）。
    // 全工程 `getComponent(BigMapPanel)` 零命中 ⇒ 脚本与 meta 一并 svn delete。
    assert.equal(existsSync('assets/script/app/bigmap/view/BigMapPanel.ts'), false,
        'BigMapPanel.ts 必须已删除 —— 留着会被当成活代码，也让下面的计数守卫失去意义');

    const page = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8')) as Record<string, unknown>[];
    assert.equal(page.filter((item) => item.__type__ === 'b8a05X1iStIKZKq2Ksls5lW').length, 0,
        'BigMapPage.prefab 不该再挂 BigMapPanel —— 底板色直接写在 Sprite 的 _color 上');

    // 视觉不能跟着组件一起删：5 处底板色原样留在 Sprite 上（数值取自删除前的 `fill`）。
    const spriteColor = (objects: Record<string, unknown>[], nodeName: string) => {
        const node = objects.find((item) => item.__type__ === 'cc.Node' && item._name === nodeName) as Record<string, unknown> | undefined;
        assert.ok(node, `${nodeName} 节点必须还在（底板是它，不是组件）`);
        const sprite = (node._components as { __id__: number }[])
            .map((ref) => objects[ref.__id__])
            .find((item) => item.__type__ === 'cc.Sprite') as Record<string, unknown> | undefined;
        assert.ok(sprite, `${nodeName} 必须有 cc.Sprite 才看得见`);
        const color = sprite._color as Record<string, number>;
        return [color.r, color.g, color.b, color.a];
    };
    const expected: Record<string, [number, number, number, number]> = {
        BaseFallback: [246, 176, 82, 255],
        ModeFrameFallback: [245, 224, 172, 255],
    };
    for (const [name, rgba] of Object.entries(expected)) {
        assert.deepEqual(spriteColor(page, name), rgba, `${name} 的底板色不能跟着删组件一起变`);
    }
});

test('建造队列改由设计稿底栏顶行显示，旧队列条已清理', () => {
    const objects = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>[];
    const node = (name: string) => objects.find((item) => item.__type__ === 'cc.Node' && item._name === name) as Record<string, unknown> | undefined;
    assert.equal(node('QueueStatus'), undefined, '旧队列条节点必须删除');
    assert.equal(node('QueueText'), undefined, '旧队列摘要文本必须删除');
    const queueValue = node('QueueValue');
    assert.ok(queueValue, '设计稿顶行的队列数值必须存在');
    const label = (queueValue._components as { __id__: number }[]).map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.Label') as Record<string, unknown> | undefined;
    assert.ok(label, 'QueueValue 必须是 Label');
    assert.equal(label._string, '0/1');
    const topRow = node('TopRow');
    assert.ok(topRow, 'DesignDock/TopRow 必须存在');
});

test('世界与基地共用一套 TopHud：玩家卡 + 资源栏走 HudTopBar 公共件（实例覆写 2 列网格），基地队列保留', () => {
    const objects = readExpandedPrefab(path);
    const node = (name: string) => objects.find((item: any) => item?.__type__ === 'cc.Node' && item._name === name);
    const refName = (ref: any): string | null => {
        if (!ref || ref.__id__ == null) return null;
        const item = objects[ref.__id__];
        if (!item) return null;
        if (item._name) return item._name;
        return item.node ? refName(item.node) : item.__type__;
    };
    const component = (owner: any, predicate: (item: any) => boolean) => (owner?._components ?? [])
        .map((ref: any) => objects[ref.__id__]).find(predicate);
    const resolve = (ref: any): any => (ref && typeof ref === 'object' && ref.__id__ != null && ref.__type__ === undefined
        ? objects[ref.__id__] : ref);
    const transformOf = (owner: any) => owner._components.map((ref: any) => objects[ref.__id__])
        .find((item: any) => item.__type__ === 'cc.UITransform');
    const childOf = (owner: any, name: string) => owner._children.map((ref: any) => objects[ref.__id__])
        .find((item: any) => item._name === name);

    const topHudNode = node('TopHud');
    assert.ok(topHudNode, '页面必须有唯一的 TopHud');
    assert.equal(node('DesignHud'), undefined, '基地旧顶栏名应已并入 TopHud');
    assert.equal(node('Header'), undefined, '世界旧顶栏 Header 必须删除');
    assert.equal(node('ResourceCard'), undefined, '旧 568 宽资源条必须删除');

    const topHud = component(topHudNode, (item: any) => 'hudTopBar' in item && 'queueCard' in item);
    assert.ok(topHud, 'TopHud 节点必须挂 BigMapTopHud');
    assert.equal(refName(topHud.queueCard), 'QueueCard');
    assert.equal(refName(topHud.buildQueueValue), 'QueueBuildValue');
    assert.equal(refName(topHud.researchQueueValue), 'QueueResearchValue');

    // 队列卡的所有可见内容必须在 QueueCard 子树里：TopHud 在世界模式只关这个节点，
    // 图标 / 标题 / 数值若留在 TopHud 下会继续浮在 SLG 顶栏上。
    const queueCard = node('QueueCard');
    for (const queueName of ['QueueBuildIcon', 'QueueResearchIcon', 'QueueBuildLabelBg', 'QueueBuildTitle',
        'QueueBuildValue', 'QueueResearchTitle', 'QueueResearchValue']) {
        assert.equal(refName(node(queueName)._parent), 'QueueCard', `${queueName} 必须挂在 QueueCard 子树内`);
    }
    assert.equal(queueCard._active, true, 'QueueCard 本体保留，由 BigMapTopHud.render 按模式切换');

    // 玩家卡 + 资源栏：公共件 HudTopBar 的嵌套实例（页面只通过实例覆写改排版，不再内联一份）
    const hudTopBar = resolve(topHud.hudTopBar);
    assert.ok(hudTopBar && 'playerCard' in hudTopBar && 'resBar' in hudTopBar, 'TopHud.hudTopBar 必须解析到 HudTopBar 组件');
    const hudNode = resolve(hudTopBar.node);
    assert.equal(hudNode._name, 'HudTopBar');
    assert.deepEqual([hudNode._lpos.x, hudNode._lpos.y], [0, 584], 'HudTopBar 在 TopHud 内的基准局部位置保持 584，运行时按顶部留白确定 TopHud 容器 y');
    assert.equal(objects[hudNode._parent.__id__]._name, 'TopHud');

    const playerCard = resolve(hudTopBar.playerCard);
    assert.equal(resolve(playerCard.node)._name, 'PlayerCard');
    assert.equal(refName(playerCard.avatarIcon) || refName(resolve(playerCard.avatarIcon).node), 'AvatarHead');
    assert.equal(refName(playerCard.nameLabel) || refName(resolve(playerCard.nameLabel).node), 'NameLabel');
    assert.equal(refName(playerCard.levelLabel) || refName(resolve(playerCard.levelLabel).node), 'LevelLabel');
    assert.equal(refName(playerCard.expFill) || refName(resolve(playerCard.expFill).node), 'ExpFill');
    assert.equal(refName(playerCard.powerLabel) || refName(resolve(playerCard.powerLabel).node), 'PowerLabel');

    const resBar = resolve(hudTopBar.resBar);
    const resBarNode = resolve(resBar.node);
    assert.equal(resBarNode._name, 'ResBar');
    assert.deepEqual([resBarNode._lpos.x, resBarNode._lpos.y], [184, -21.5], '大地图资源栏落位走实例覆写');
    assert.deepEqual([transformOf(resBarNode)._contentSize.width, transformOf(resBarNode)._contentSize.height], [301, 185]);
    assert.equal(resBar.itemMode, true, '大地图资源栏走外部快照模式');
    assert.equal(component(resBarNode, (item: any) => item.__type__ === 'cc.Widget')._enabled, false,
        '大地图关掉公共件自带 Widget（尺寸由实例覆写）');

    // 世界模式是 5 格 2 列网格：粮 木 / 铁 行动力 / 金币；基地只保留前 4 格（金币格默认隐藏）
    const slotOf = (index: number) => resolve(resBar[`slot${index}`]);
    const slotNodeOf = (index: number) => resolve(slotOf(index).node);
    const expectedSlots = [
        { active: true, x: -73.5, y: 63.5, frame: '736907cd-9e2a-4f34-b589-1cc0be55c89c@f9941', icon: [39, 48], at: [-47, 3] },
        { active: true, x: 73.5, y: 66.5, frame: '7f9770fd-2f7e-4860-acda-7bafc1c97671@f9941', icon: [43, 39], at: [-53, 1.5] },
        { active: true, x: -74.5, y: -1.5, frame: '8f324deb-ed43-4a78-9a53-bf04d53bc468@f9941', icon: [41, 39], at: [-49, 1.5] },
        { active: true, x: 74.5, y: -1.5, frame: 'ef860d9c-dcb0-46f5-8090-228d1ce19aef@f9941', icon: [32, 40], at: [-52.5, -1] },
        { active: false, x: -73.5, y: -66.5, frame: 'db512b1d-b61d-4954-b1ee-2dc2da2990a9@f9941', icon: [32, 32], at: [-47, -1] },
    ];
    for (const [index, expected] of expectedSlots.entries()) {
        const slot = slotOf(index);
        const slotNode = slotNodeOf(index);
        assert.equal(slotNode._name, `Res${index}`);
        assert.equal(slotNode._active, expected.active, `Res${index} 默认显隐`);
        assert.deepEqual([slotNode._lpos.x, slotNode._lpos.y], [expected.x, expected.y], `Res${index} 2 列网格落位`);
        assert.equal(slot.alwaysShowPlus, false, `Res${index} 大地图不常显加号（基地由 render 的 showPlus 展开）`);
        assert.equal(slot.playHitOnGain, index < 4, `Res${index} 数值增加弹跳（金币格不播）`);
        assert.equal(slot.iconOverride?.__uuid__, expected.frame, `Res${index} 图标走 concept/top_* 切图`);
        const iconNode = resolve(resolve(slot.icon).node);
        assert.deepEqual([transformOf(iconNode)._contentSize.width, transformOf(iconNode)._contentSize.height], expected.icon,
            `Res${index} 图标尺寸`);
        assert.deepEqual([iconNode._lpos.x, iconNode._lpos.y], expected.at, `Res${index} 图标位置`);
        const valueRef = resolve(slot.valueLabel);
        const valueNode = valueRef?.node ? resolve(valueRef.node) : valueRef;
        assert.equal(valueNode._name, 'Value');
        assert.deepEqual([valueNode._lpos.x, valueNode._lpos.y], [7.5, 0], `Res${index} 读数对齐`);
        assert.equal(slot.spendFloatPrefab?.__uuid__, '7d1f4a26-3b59-4c8e-a0f2-6b8d3e5c1a73', `Res${index} 绑定扣除飘字模板`);
    }

    // 底条 / 加号 / 读数排版沿用公共件母版（119×32 / 28×29 / 22 号加粗描边）
    const firstSlotNode = slotNodeOf(0);
    const bgNode = childOf(firstSlotNode, 'Bg');
    const bgSprite = component(bgNode, (item: any) => item.__type__ === 'cc.Sprite');
    assert.equal(bgSprite._spriteFrame.__uuid__, '14bf6f59-1e25-428c-b7be-5c2227e5d5e6@f9941', '底条统一使用 ArenaRoot 底条 hud_coin_bg');
    assert.deepEqual([transformOf(bgNode)._contentSize.width, transformOf(bgNode)._contentSize.height], [119, 32], '底条统一 119×32');
    assert.deepEqual([bgSprite._color.r, bgSprite._color.g, bgSprite._color.b, bgSprite._color.a], [255, 255, 255, 255]);
    const plusNode = childOf(firstSlotNode, 'Plus');
    const plusSprite = component(plusNode, (item: any) => item.__type__ === 'cc.Sprite');
    assert.equal(plusSprite._spriteFrame.__uuid__, 'd81867c6-e60b-42af-9766-9a9e28a42933@f9941', '加号统一使用 ArenaRoot 加号切图');
    assert.deepEqual([transformOf(plusNode)._contentSize.width, transformOf(plusNode)._contentSize.height], [28, 29], '加号必须按 28×29 落位');
    for (let index = 0; index < 5; index += 1) {
        const labelNode = childOf(slotNodeOf(index), 'Value');
        const label = component(labelNode, (item: any) => item.__type__ === 'cc.Label');
        assert.equal(label._fontSize, 22, `Res${index} 读数统一 22 号字`);
        assert.equal(label._isBold, true, `Res${index} 读数统一加粗`);
        assert.equal(label._enableOutline, true, `Res${index} 读数统一黑描边`);
    }

    const layout = component(node('BigMapPage'), (item: any) => 'topHud' in item && 'harvestButton' in item);
    assert.ok(layout, 'BigMapPageLayout 必须绑定唯一 TopHud');
    assert.equal(refName(layout.topHud), 'TopHud');
    for (const key of ['resourceLabels', 'resourceIcons', 'legacyHeader', 'designHud', 'designResourceLabels',
        'designBuildQueueValue', 'designResearchQueueValue']) {
        assert.equal(key in layout, false, `旧顶栏字段 ${key} 应已从 Layout 移除`);
    }

    // QueueCard 必须挂 cc.Button，且 TopHud 绑定 queueButton
    const queueCardNode = node('QueueCard');
    const queueBtn = component(queueCardNode, (item: any) => item.__type__ === 'cc.Button');
    assert.ok(queueBtn, 'QueueCard 必须挂 cc.Button（用于点击呼出/收起底部建造面板）');
    assert.equal(queueBtn._transition, 0, 'QueueCard 按钮 transition 必须是 NONE(0)');
    assert.equal(queueBtn._target, null, 'QueueCard 按钮 target 必须是 null');
    assert.equal(refName(topHud.queueButton), 'QueueCard', 'TopHud 必须持有 queueButton 引用');

    // 建造面板空白接收层（DockBlankCatcher）：全屏尺寸、Widget、Button 完整，且默认隐藏
    const catcherNode = node('DockBlankCatcher');
    assert.ok(catcherNode, '页面必须有 DockBlankCatcher 节点（用于点击空白隐藏建造面板）');
    assert.equal(catcherNode._active, false, 'DockBlankCatcher 默认必须隐藏');
    assert.equal(catcherNode._layer, 33554432, 'DockBlankCatcher 必须在 UI_2D 层');
    const catcherBtn = component(catcherNode, (item: any) => item.__type__ === 'cc.Button');
    assert.ok(catcherBtn, 'DockBlankCatcher 必须挂 cc.Button');
    assert.equal(catcherBtn._transition, 0);
    assert.equal(catcherBtn._target, null);
    assert.ok(component(catcherNode, (item: any) => item.__type__ === 'cc.Widget'), 'DockBlankCatcher 必须挂 cc.Widget');
    assert.equal(refName(layout.dockBlankCatcher), 'DockBlankCatcher', 'BigMapPageLayout 必须绑定 dockBlankCatcher 引用');

    // 检查所有 Label：当 _overflow=SHRINK (2) 时禁止开启 _enableWrapText
    for (const label of objects.filter((o: any) => o.__type__ === 'cc.Label')) {
        if (label._overflow === 2) {
            const ownerNode = objects[label.node.__id__];
            assert.equal(label._enableWrapText, false, `Label on ${ownerNode._name} overflow 为 SHRINK 时必须关掉 enableWrapText`);
        }
    }

    const harvest = node('HarvestAll');
    assert.equal(refName(harvest._parent), 'BigMapPage', '收获按钮挂在页面根，基地模式由 Layout 隐藏');
    assert.equal(harvest._active, false, 'Prefab 默认隐藏：一键收取不在大地图/基地显示');
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPageLayout.ts', 'utf8');
    assert.match(source, /this\.harvestButton\.node\.active = false/);

    // 未开放页签（赛季、战争）必须挂载 cc.Button，包含 LockIcon 锁图标，且 Layout 绑定引用
    const seasonBtn = node('SeasonButton');
    assert.ok(seasonBtn, 'Nav 下必须有 SeasonButton 节点');
    assert.ok(component(seasonBtn, (item: any) => item.__type__ === 'cc.Button'), 'SeasonButton 必须挂载 cc.Button');
    const warBtn = node('WarButton');
    assert.ok(warBtn, 'Nav 下必须有 WarButton 节点');
    assert.ok(component(warBtn, (item: any) => item.__type__ === 'cc.Button'), 'WarButton 必须挂载 cc.Button');

    assert.equal(refName(layout.seasonButton), 'SeasonButton', 'Layout 必须绑定 seasonButton');
    assert.equal(refName(layout.warButton), 'WarButton', 'Layout 必须绑定 warButton');

    for (const parent of [seasonBtn, warBtn]) {
        const lockChild = parent._children
            .map((c: any) => objects[c.__id__])
            .find((c: any) => c._name === 'LockIcon');
        assert.ok(lockChild, `${parent._name} 必须有 LockIcon 子节点`);
        const sprite = component(lockChild, (item: any) => item.__type__ === 'cc.Sprite');
        assert.ok(sprite, 'LockIcon 必须挂载 cc.Sprite');
        assert.equal(sprite._spriteFrame.__uuid__, 'bf2cde12-f4ce-4761-bcd5-e114aa22dba8@f9941', '锁图标必须使用统一 icon_lock');
    }
});

test('Layout控件引用私有，宿主只调用展示接口，不持有控件或渲染其内容', () => {
    const source = readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8');
    assert.doesNotMatch(source, /this\.(?:resLabels|resourceIcons|buildRows|buildPanel|harvestButton|buildMenuButton|queueLabel|queuePanel|modeButton|baseView)\b/);
    assert.doesNotMatch(source, /(?:ui|this\.layout)\.(?:resourceLabels|resourceIcons|baseView|harvestButton|buildMenuButton|modeNode|modeLabel|modeIcon|modeFrame|modeFallback|buildPanel|buildRowTemplate|exploreButton|queuePanel|queueLabel|topHud)\b/);
    for (const file of ['BigMapPageLayout.ts', 'BigMapTopHud.ts']) {
        const layout = readFileSync(`assets/script/app/bigmap/view/${file}`, 'utf8');
        const lines = layout.split('\n');
        for (let index = 0; index < lines.length; index += 1) {
            if (!lines[index].includes('@property(')) continue;
            assert.ok(/\)\s+private\s/.test(lines[index]) || /^\s*private\s/.test(lines[index + 1] ?? ''),
                `${file}: ${lines[index]}`);
        }
    }
});
