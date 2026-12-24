import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guideMapFocusCells, isGuideRescueLevelFallback } from '../assets/script/app/territory/application/TerritoryViewState';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
type FocusState = Parameters<typeof guideMapFocusCells>[1];
const state: FocusState = {
    map: null,
    randomResourceOpenableCells: [5, 8], siteOpenableCells: [12], progress: null,
    stageByCell: new Map(),
    chestRescueRules: new Map(),
};

test('翻地焦点消费模型的可翻集合：不扫描未拥有的锁定格或关卡格', () => {
    // `Tile_N` 的 N = 「第几块要翻的地」⇒ 候选池是同一份，但会把第 N 个排到最前
    // （顺序即语义，调用方取第一个可见格；不加这一步 3-1/3-1 会永远指向同一格）。
    assert.deepEqual(guideMapFocusCells('Map/Tile_1', state), state.randomResourceOpenableCells);
    assert.deepEqual(guideMapFocusCells('Map/Tile_2', state), [...state.randomResourceOpenableCells].reverse());
    assert.deepEqual(guideMapFocusCells('Map/Tile_3', state), [...state.randomResourceOpenableCells].reverse());
    assert.equal(guideMapFocusCells('Map/TileNew_1', state), state.randomResourceOpenableCells);
    // 没有候选就从空集，别退化成「随便指一个」。
    const empty = { ...state, randomResourceOpenableCells: [] };
    for (const key of ['Map/Tile_1', 'Map/Tile_2', 'Map/Tile_3', 'Map/TileNew_1']) {
        assert.deepEqual(guideMapFocusCells(key, empty), []);
    }
});

test('第一章新号没有相邻随机格时，仍能找到可开启的固定资源宝箱', () => {
    const map = read('assets/resources/config/territory-maps/chapter_01.json');
    const first: FocusState = { ...state, map, randomResourceOpenableCells: [],
        siteOpenableCells: [348, 327, 346, 366, 387, 368] };
    // 2026-11-18 地图重导（`chapter_01.json`）后一章开局不止一只可翻的宝箱（多了野怪宝箱
    // `patrolChest`），候选从「只有 348」变成多只 ⇒ 期望值改成按地图数据自己算，别再硬写一只。
    // 钉的是两件事：**只收点了能翻出来的宝箱格**（野怪宝箱第一下也算翻地），
    // 且第一只必须是固定资源宝箱 348 —— 手指先指的永远是它。
    const chests = (map.sites as { readonly cellId: number; readonly type: string }[])
        .filter(site => site.type === 'fixedResource' || site.type === 'patrolChest')
        .filter(site => first.siteOpenableCells.includes(site.cellId))
        .map(site => site.cellId);
    assert.equal(chests[0], 348, '第一只候选必须是固定资源宝箱 348');
    assert.deepEqual(guideMapFocusCells('Map/Tile_1', first), chests);
    assert.deepEqual(guideMapFocusCells('Map/Tile_1', { ...first, siteOpenableCells: [] }), []);
});

test('救援宝箱焦点：只认还没被占领的救援格，不掺别的宝箱', () => {
    // `6-1 前往救援` 的焦点是 `Map/Chest_Rescue`：候选来自 `monsterBoxRescue` 表（按格子索引），
    // 且只挑**还没占领**的格 —— 救出来之后那格就是普通据点，别再指着它。
    const rules = new Map([[267, {}], [346, {}]]) as unknown as FocusState['chestRescueRules'];
    const progress = {
        isOwned: (id: number) => id === 346,
        isCellUnlocked: () => false,
        isDisabled: () => false,
        isPrerequisitePending: () => false,
    } as unknown as FocusState['progress'];
    const withRescue: FocusState = { ...state, chestRescueRules: rules, progress };
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', withRescue), [267]);
    // 全占了 ⇒ 空集（这一步早该结束了，不许指回已经开过的箱子）
    const allOwned = {
        ...progress, isOwned: () => true,
    } as unknown as FocusState['progress'];
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', { ...withRescue, progress: allOwned }), []);
    // 没有救援表 / 没有进度 ⇒ 空集，不退化成「随便指一个」。
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', state), []);
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', { ...state, progress }), []);
});

test('救援格的前置关卡还没通关：手指改指那颗前置关卡格（1-1 主格 328），通关后才回救援宝箱', () => {
    // 2026-12-14 第 223 批（用户）：「巡逻宝箱的引导要检测下关卡 1-1 是否胜利通过，没有胜利通过
    // 点击后可以继续去打 1-1，直到 1-1 胜利通过才重新触发巡逻宝箱 1001 的强制引导」。
    // 267 的 `requiredCells` 是 327（1-1 的一格）；前置没通时它点不动 ⇒ 手指指 1-1 的主格
    // （同关多格时优先有建筑的那格 = 328，与 `Map/Level_10001` 同一套口径）；通关后 blocker 清空。
    const rules = new Map([[267, {}]]) as unknown as FocusState['chestRescueRules'];
    const sites = [
        { cellId: 327, type: 'stage', footprint: [327], configId: '10001' },
        { cellId: 328, type: 'stage', footprint: [328], configId: '10001', buildingId: '69004' },
        { cellId: 347, type: 'stage', footprint: [347], configId: '10001' },
        { cellId: 267, type: 'patrolChest', footprint: [267], battleId: 1001 },
    ];
    const blocked = {
        isOwned: () => false,
        isCellUnlocked: () => true,
        isDisabled: () => false,
        isPrerequisitePending: (id: number) => id === 267,
        prerequisiteBlockers: (id: number) => (id === 267 ? [327] : []),
    } as unknown as FocusState['progress'];
    const data = {
        ...state,
        map: { sites } as unknown as FocusState['map'],
        stageByCell: new Map([
            [327, { levelId: 10001 }], [328, { levelId: 10001 }], [347, { levelId: 10001 }],
        ]) as FocusState['stageByCell'],
        chestRescueRules: rules,
        progress: blocked,
    };
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', data), [328, 327, 347],
        '1-1 还没通关 ⇒ 候选是 1-1 的三格（主格 328 排第一），别指 267 那颗点不动的宝箱');
    // 文案层用同一个判据：回退时气泡从「点击打开宝箱」换成「点击关卡」。
    assert.equal(isGuideRescueLevelFallback('Map/Chest_Rescue', data), true, '前置未通关 ⇒ 命中回退判据');
    assert.equal(isGuideRescueLevelFallback('Map/Level_10001', data), false, '不是救援宝箱键 ⇒ 不算回退');
    const cleared = { ...blocked, isPrerequisitePending: () => false, prerequisiteBlockers: () => [] };
    assert.deepEqual(guideMapFocusCells('Map/Chest_Rescue', { ...data, progress: cleared }), [267],
        '1-1 通关 ⇒ 前置清空，手指回到救援宝箱 267');
    assert.equal(isGuideRescueLevelFallback('Map/Chest_Rescue', { ...data, progress: cleared }), false,
        '前置已通关 ⇒ 不再算回退');
});

test('纯对话和非地图控件不得退化成地图焦点', () => {
    for (const key of ['', 'Main/CardEntry', 'CardDetail/BtnUpgrade', 'Popup/GridReward', 'Map/Tile_99']) {
        assert.deepEqual(guideMapFocusCells(key, state), []);
    }
});

test('关卡入口按真实 levelId 匹配：只认「点得动」的格，且优先「有建筑」的那一格', () => {
    // `stageByCell` 是**扩散后**的表：同一区域的多个站点共享同一个关卡号，
    // 所以光按 levelId 挑会指到「没有建筑的兄弟格」上（用户 2026-11-17 第 17 条：
    // 手指落在空地、关卡建筑在下面一格）。
    const site = (cellId: number, type: string, buildingId?: string) =>
        ({ cellId, type, buildingId, footprint: [] });
    const data = {
        ...state,
        map: {
            sites: [
                site(12, 'stage'),                  // 同区域兄弟格（没建筑）—— 旧口径会指它
                site(18, 'stage', 'building_1_1'),  // 真正的关卡建筑
                site(15, 'fixedResource'),          // 号相同但不是关卡站点，别混进来
                site(20, 'stage'),                  // 同样共享 10001，没解锁但前置满足
            ],
        } as unknown as FocusState['map'],
        stageByCell: new Map([[12, { levelId: 10001 }], [15, { levelId: 10002 }],
            [18, { levelId: 10001 }], [20, { levelId: 10001 }]]) as FocusState['stageByCell'],
        progress: {
            isCellUnlocked: (id: number) => id === 12 || id === 18,
            isDisabled: () => false,
            isPrerequisitePending: () => false,
        } as unknown as FocusState['progress'],
    };
    // 有建筑的排前（就算 cellId 更大），兄弟格留作兜底。
    //
    // 20 没解锁但**没锁标** ⇒ 仍在候选里（用户 2026-11-17 第 21 条）：那一格显示「银币 + 数字」，
    // 点一下就是「花银币解锁 + 直接开战」，正是 4-1 要让玩家做的那一下。
    // 只按 `isCellUnlocked` 筛会漏掉它 ⇒ 光圈不出现、只剩一句台词飘在屏幕底部。
    assert.deepEqual(guideMapFocusCells('Map/Level_10001', data), [18, 12, 20]);
    // 关号只对得上资源点 ⇒ 没有可指的关卡入口。
    assert.deepEqual(guideMapFocusCells('Map/Level_10002', data), []);
    // 🔴 第 24 条：**关卡建筑那一格顶锁标**（前置关卡没打通 / 前置宝箱没点开）⇒ 整步不出引导。
    // 绝不能退到「同区域共享关卡号的兄弟格」上：兄弟格自己能开 ⇒ 光圈画到隔壁空地，
    // 而玩家认的是带 `1-1` 气泡的建筑格（现场：光圈套在左侧价格格上，绿框的建筑格还挂着锁）。
    const buildingLocked = {
        ...data,
        progress: {
            isCellUnlocked: (id: number) => id === 12,
            isDisabled: () => false,
            isPrerequisitePending: (id: number) => id === 18,
        } as unknown as FocusState['progress'],
    };
    assert.deepEqual(guideMapFocusCells('Map/Level_10001', buildingLocked), []);
    // 兄弟格顶锁标不影响：建筑格可解锁 ⇒ 照样给（只是不带那一格）。
    const siblingLocked = {
        ...data,
        progress: {
            isCellUnlocked: () => false,
            isDisabled: () => false,
            isPrerequisitePending: (id: number) => id === 20,
        } as unknown as FocusState['progress'],
    };
    assert.deepEqual(guideMapFocusCells('Map/Level_10001', siblingLocked), [18, 12]);
    // 没有地图 / 没有进度 ⇒ 空集，不退化成「随便指一个」。
    assert.deepEqual(guideMapFocusCells('Map/Level_10001', state), []);
});

test('步骤表补齐关卡入口和卡牌入口，苏醒两步保持无焦点', () => {
    const table = read('assets/remoteRef/guideStep.json');
    const rows = table.v.map((row: unknown[]) => Object.fromEntries(table.k.map((key: string, i: number) => [key, row[i]])));
    for (const id of ['1-1', '1-2']) assert.equal(rows.find(row => row.stepId === id).focusNode ?? '', '');
    assert.equal(rows.find(row => row.stepId === '4-1').focusNode, 'Map/Level_10001');
    assert.equal(rows.find(row => row.stepId === '5-1').focusNode, 'Main/CardEntry');
    assert.equal(rows.find(row => row.stepId === '4-2').completeCond, 'battleEntered');
    // 战场教学插在 4-2 与抽卡展示之间：4-3 缩放（焦点为空、判据 battleZoomed）、
    // 4-4 规则（点任意处），抽卡展示顺延到 4-5。
    assert.equal(rows.find(row => row.stepId === '4-3').focusNode ?? '', '');
    assert.equal(rows.find(row => row.stepId === '4-3').requireAction, 'pinch');
    assert.equal(rows.find(row => row.stepId === '4-3').completeCond, 'battleZoomed');
    assert.equal(rows.find(row => row.stepId === '4-4').completeCond, 'click');
    assert.equal(rows.find(row => row.stepId === '4-5').focusNode, 'Battle/DrawnCard');
    assert.equal(rows.find(row => row.stepId === '4-5').requireAction ?? '', '');
    assert.equal(rows.find(row => row.stepId === '4-5').completeCond, 'cardRevealFinished');
    // 2026-12-14 主链尾巴按 v02 重排：`6-1 前往救援` 高亮 267 那颗巡逻宝箱 → `8-2 解救完成` 收尾。
    // 当天又把原 `6-2 拯救完成` 并进 `8-2`（两步合成一步，奖励只发一份）；旧 `7-1`（高亮底栏任务入口、
    // `holeThrough` 点击穿透）随「删除任务引导」整行删掉。
    const rescue = rows.find(row => row.stepId === '6-1');
    assert.equal(rescue.focusNode, 'Map/Chest_Rescue', '6-1 要高亮救援宝箱那一格（267）');
    // 2026-12-14 第 223 批：判据从 `battleStarted` 换成 `patrolChestWon` —— 前者对所有开战都上报，
    // 玩家回头去打 1-1 就会把 6-1 判过、提前播 8-2 / D20「解救完成」；后者只在巡逻宝箱胜利结算上报。
    assert.equal(rescue.completeCond, 'patrolChestWon', '巡逻宝箱那一场胜利才算完成');
    assert.equal(rescue.requireAction, 'click', '要求操作仍是 click（表列不跟着判据改）');
    assert.equal(rescue.maskType, 'none', '2026-12-16：6-1 改弱引导（点击后光圈/手指消失，回退到 1-1 时不再挡关卡面板）');
    assert.equal(rows.some(row => row.stepId === '6-2'), false, '`6-2` 已并入 8-2，不许留半截');
    const finish = rows.find(row => row.stepId === '8-2');
    assert.equal(finish.focusNode ?? '', '', '收尾步没有焦点控件（打完救援关回主界面）');
    assert.equal(finish.maskType, 'full', '收尾压暗：入队三句念完再放玩家去点角色');
    assert.equal(finish.completeCond, 'click', '`D20` 三句要玩家读完点掉，不能一回城就自动完成');
    assert.equal(finish.triggerType, 'prevDone', '它是主链收尾步，不再是点名播放的旁支');
    assert.ok(rows.every(row => row.maskType !== 'holeThrough'),
        '`7-1` 删掉后表里没有 holeThrough 了（解析器仍要接住它，见 guide-progress）');
});

test('光圈与手指画在遮罩之上：孔外的压暗不许盖住高亮和手指', () => {
    // 需求（2026-11-19）：主线任务入口的「圈圈 + 手指」不能被遮罩遮挡。
    // 渲染顺序 = `Canvas` 子节点顺序，所以这条只能在 prefab 上钉死：
    // Dim → 四块 FocusMask → Portrait → FocusRing → FocusHand → MapHint → DialogBox → Blocker。
    const data = read('assets/bundles/main-pages/ui/Guide/GuideDialog.prefab');
    const root = data.find((item: { _name?: string }) => item.__type__ === 'cc.Node' && item._name === 'GuideDialog');
    const order = (root._children as { __id__: number }[]).map(ref => data[ref.__id__]._name as string);
    const at = (name: string) => {
        const index = order.indexOf(name);
        assert.ok(index >= 0, `GuideDialog 缺子节点 ${name}`);
        return index;
    };
    const maskTop = Math.max(...order.filter(name => name.startsWith('FocusMask')).map(at));
    assert.ok(order.some(name => name.startsWith('FocusMask')), '四块遮罩必须还在（孔靠它们挖）');
    assert.ok(at('FocusRing') > maskTop, 'FocusRing 必须排在四块遮罩之后，否则圈被压暗盖住');
    assert.ok(at('FocusHand') > at('FocusRing'), 'FocusHand 必须排在 FocusRing 之后（手指压在圈上）');
    assert.ok(at('Dim') < maskTop, 'Dim 在最底层');
});

test('遮罩孔四边预挂 Sprite 和消费输入的 Button，引用完整且没有 Widget 覆盖坐标', () => {
    const data = read('assets/bundles/main-pages/ui/Guide/GuideDialog.prefab');
    const view = data.find(item => item.dialogBox);
    assert.equal(view.focusMasks.length, 4);
    for (const ref of view.focusMasks) {
        const node = data[ref.__id__];
        const components = node._components.map(ref => data[ref.__id__]);
        assert.ok(components.some(component => component.__type__ === 'cc.Sprite'));
        assert.ok(components.some(component => component.__type__ === 'cc.UITransform'));
        assert.ok(!components.some(component => component.__type__ === 'cc.Widget'));
        const button = components.find(component => component.__type__ === 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
        assert.equal(node._layer, 33554432);
    }
    assert.equal(data[view.focusHintText.__id__].__type__, 'cc.Label');
});

test('弹窗焦点绑定各自的实际面板或按钮，不使用节点路径猜测', () => {
    for (const [path, key, name] of [
        ['assets/bundles/main-pages/ui/ShowReward/ShowReward.prefab', 'Popup/GridReward', 'PanelBg'],
        ['assets/resources/ui/MainTask/MainTaskDetail.prefab', 'Popup/MainGoal', 'CloseBtn'],
        ['assets/bundles/main-pages/ui/card/CardUpgrade.prefab', 'CardDetail/BtnUpgrade', 'BtnUpgrade'],
        ['assets/bundles/battle/ui/ZCSettlement.prefab', 'BattleResult/BtnOk', 'BtnConfirm'],
    ]) {
        const data = read(path);
        const anchor = data.find(item => item.key === key);
        assert.ok(anchor, path);
        assert.equal(data[anchor.node.__id__]._name, name);
        if (key === 'BattleResult/BtnOk') {
            assert.equal(anchor.hideHand, true, '4-6 结算确定按钮不展示手指');
            assert.equal(anchor.hideRing, true, '4-6 结算确定按钮同时隐藏光圈点击效果');
        }
    }
});

test('指示动画（手指 / 光圈 / 文字提示）独立成层插在 Popup 之前，弹窗永远压在它上面', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    const overlay = readFileSync('assets/script/app/guide/ui/GuideFocusOverlay.ts', 'utf8');
    assert.match(overlay, /const INDICATOR_LAYER_NAME = 'GuideIndicatorLayer'/, '指示层节点名必须是独立常量');
    assert.match(overlay, /const POPUP_ROOT_NAME = 'Popup'/, '弹窗容器按场景固定名 Popup 定位');
    assert.match(overlay, /parent\.insertChild\(layer, popup\.getSiblingIndex\(\)\)/,
        '指示层必须插在 Popup 兄弟位之前（弹窗层在它之上）');
    assert.match(overlay, /this\.adoptIndicatorNode\(this\.host\.focusRing\)/, '光圈必须移入指示层');
    assert.match(overlay, /this\.adoptIndicatorNode\(this\.host\.focusHand\)/, '手指必须移入指示层');
    assert.match(overlay, /this\.adoptIndicatorNode\(this\.host\.mapHint\)/, '文字提示必须移入指示层');
    assert.match(view, /protected onEnable\(\): void \{\s*this\.focusOverlay\?\.syncIndicatorLayerActive\(true\);/, 'onEnable 必须显示指示层');
    assert.match(view, /protected onDisable\(\): void \{\s*this\.focusOverlay\?\.syncIndicatorLayerActive\(false\);/, 'onDisable 必须隐藏指示层');
    assert.match(overlay, /const parent = this\.indicatorParent\(\);/, '孔点击区必须挂到 focusRing 所在层');
    assert.match(overlay, /this\.indicatorLayer\.destroy\(\)/, '销毁时回收独立层');
});

test('焦点落在弹窗内时指示层抬到 GuideDialog 之上，普通焦点仍压在 Popup 之下', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    const overlay = readFileSync('assets/script/app/guide/ui/GuideFocusOverlay.ts', 'utf8');
    assert.match(overlay, /isPopupFocusNode\(node: Node \| null\): boolean/, '需要按焦点节点祖先识别弹窗内焦点');
    assert.match(view, /overlay\?\.syncIndicatorLayerOrder\(overlay\.isPopupFocusNode\(focusNode\)\)/,
        'placeFocusRing 每次定位都要同步指示层顺位');
    assert.match(overlay, /layer\.setSiblingIndex\(this\.host\.rootNode\.getSiblingIndex\(\) \+ 1\)/,
        '弹窗内焦点：指示层抬到 GuideDialog（含四块遮罩）之后');
    assert.match(overlay, /layer\.setSiblingIndex\(popup\.getSiblingIndex\(\)\)/,
        '普通焦点：指示层回到 Popup 之前，保持弹窗压住指示动画');
});
