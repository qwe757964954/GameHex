import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';
import { CardLineupEvent } from '../assets/script/app/card/CardLineupEvents';

const source = readFileSync('assets/script/app/card/CardLineupPage.ts', 'utf8');
const cardSource = readFileSync('assets/script/app/card/CardLineupCard.ts', 'utf8');
const controllerSource = readFileSync('assets/script/app/card/CardLineupController.ts', 'utf8');
//  卡库条目与站台都在 `main-pages` 分包里（assetPath(`ui/card/`) 已不存在 ——
//  这是本用例在 2026-10-27 之前一直红着的根因，与业务无关）。
const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/card/CardLineupCard.prefab', 'utf8')) as Array<Record<string, any>>;
const nodes = prefab.filter((item) => item.__type__ === 'cc.Node');
const nodeNamed = (name: string) => nodes.find((node) => node._name === name);
const components = (node: Record<string, any>) => node._components.map((ref: { __id__: number }) => prefab[ref.__id__]);

test('卡库碎片进度条绑定在对应节点', () => {
    const track = nodeNamed('CardFragmentProgress');
    const fill = nodeNamed('CardFragmentFill');
    const label = nodeNamed('CardFragmentCountLabel');
    assert.ok(track && fill && label);
    const bar = components(track).find((component: Record<string, any>) => component.__type__ === 'cc.ProgressBar');
    assert.ok(bar);
    assert.equal(prefab[bar._barSprite.__id__].node.__id__, prefab.indexOf(fill));
    assert.match(cardSource, /this\.progressBar\.progress\s*=/);
});

test('等级底板包含等级标签，0 级时整体隐藏', () => {
    const plate = nodeNamed('LevelPlate');
    const label = nodeNamed('LevelLabel');
    assert.ok(plate && label);
    assert.equal(label._parent.__id__, prefab.indexOf(plate));
    assert.match(cardSource, /this\.levelPlate\.active\s*=\s*normalizedLevel\s*>\s*0/);
});

// ============================================================================
// 未解锁卡的「压暗 + 挂锁」
//
// 锁标是 prefab 上的固定节点：绑定漏了 = 未解锁卡永远看不到锁，且零报错（同 TeamEdit 那条）。
// 默认**隐藏** —— 列表还没渲染就先挂一把锁，比空着更误导；压暗口径与排序分组同一把尺子
// （`sortLineupCards` 也是「等级 > 0 才算已解锁」）。
// ============================================================================

test('未解锁卡：卡框右上角锁标挂在 prefab 上、默认隐藏，压暗与排序同口径', () => {
    const lock = nodeNamed('Lock');
    assert.ok(lock, 'CardLineupCard 里找不到 Lock 节点（卡框右上角的锁标）');
    const sprite = components(lock!).find((component: Record<string, any>) => component.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'Lock 上要挂 cc.Sprite');
    assert.equal(sprite!._spriteFrame?.__uuid__, '2d2f47c1-e82c-4725-b864-06b1b57171f2@f9941',
        'Lock 用的图是 main-pages/image/card_lineup/icon_lock（卡牌阵容新版锁标）');
    assert.equal(lock!._active, false, 'Lock 默认隐藏：数据没到不许先挂一把锁');
    assert.ok(lock!._lpos.x > 0 && lock!._lpos.y > 0, '锁标要贴在卡框右上角（x / y 均为正）');

    const host = prefab.find((item) => item && typeof item === 'object' && 'lock' in item && 'face' in item);
    assert.ok(host, 'prefab 里找不到 CardLineupCard 组件（字段改名了？）');
    const bound = prefab[(host as Record<string, any>).lock.__id__];
    assert.equal(bound._name, 'Lock', 'lock 字段必须绑到 Lock 节点');

    assert.match(cardSource, /this\.applyLocked\(normalizedLevel <= 0, unlockReady\)/,
        '未解锁口径 = 等级 0（与 sortLineupCards 的「等级 > 0 才算解锁」同一把尺子）');
    assert.match(cardSource, /this\.lockVeil\.active = locked/, '压暗遮罩显隐必须随未解锁态无条件写');
    assert.match(cardSource, /this\.lock\.active = locked && !unlockReady/, '锁仅在未解锁且不可解锁时挂出');
});

// ============================================================================
// 可解锁态（2026-12-07 用户：「卡牌阵容内，卡牌可解锁的状态丢失了」）
//
// 0 级但解锁条件（碎片 + 经验）都满足 ⇒ 保持压暗、不挂锁，右上角改显绿色「可解锁」小字，
// 绿字必须压在遮罩与锁之上；解锁成 1 级后遮暗才消失。
// 绑定漏了 = 绿字永远不出现且零报错（与锁标同一条坑）；节点默认隐藏，
// 因为列表渲染前还没算过条件，先亮一个「可解锁」比空着更误导。
// ============================================================================

test('可解锁：右上角绿字挂在 prefab、默认隐藏、压在遮罩与锁之上，遮暗保持', () => {
    const ready = nodeNamed('UnlockReadyLabel');
    assert.ok(ready, 'CardLineupCard 里找不到 UnlockReadyLabel 节点（可解锁绿字）');
    assert.equal(ready!._active, false, 'UnlockReadyLabel 默认隐藏');
    assert.ok(ready!._lpos.x > 0 && ready!._lpos.y > 0, '绿字要贴在卡框右上角（x / y 均为正）');

    const transform = components(ready!).find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    assert.ok(transform, 'UnlockReadyLabel 上要挂 cc.UITransform');
    const card = nodeNamed('CardLineupCard');
    const cardTransform = components(card!).find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    assert.ok(
        ready!._lpos.x + transform!._contentSize.width / 2 <= cardTransform!._contentSize.width / 2,
        '绿字右边缘不许越出卡框（越出去会被横向列表裁掉）',
    );

    const label = components(ready!).find((component: Record<string, any>) => component.__type__ === 'cc.Label');
    assert.ok(label, 'UnlockReadyLabel 上要挂 cc.Label');
    assert.equal(label!._string, '可解锁');
    assert.ok(label!._color.g > label!._color.r && label!._color.g > label!._color.b,
        '「可解锁」必须是绿色（G 通道最高）');
    assert.ok(label!._fontSize <= 18, '右上是小字，不许比出战中/等级更大');
    assert.equal(label!._enableOutline, true, '深色卡面上要带描边才读得清');

    const host = prefab.find((item) => item && typeof item === 'object' && 'unlockReadyLabel' in item);
    assert.ok(host, 'CardLineupCard 缺少 unlockReadyLabel 字段（漏绑 = 绿字永远不出现且零报错）');
    assert.equal(prefab[(host as Record<string, any>).unlockReadyLabel.__id__].__type__, 'cc.Label');

    const childNames = card!._children.map((ref: { __id__: number }) => prefab[ref.__id__]._name);
    assert.ok(childNames.indexOf('UnlockReadyLabel') > childNames.indexOf('Lock'),
        '绿字与锁同占右上角，必须排在 Lock 之后（否则被锁挡住）');
    assert.ok(childNames.indexOf('UnlockReadyLabel') > childNames.indexOf('LockVeil'),
        '可解锁字必须在压暗遮罩 LockVeil 之后（渲染在最上层，保持遮暗也读得清）');
    assert.match(cardSource, /this\.lockVeil\.active = locked/,
        '可解锁仍保持遮暗，解锁后才撤：遮罩显隐只看 locked');
    assert.match(cardSource, /this\.unlockReadyLabel\.node\.active = unlockReady/,
        '绿字显隐必须随可解锁态无条件写（槽位复用要能收回去）');
});

// ============================================================================
// 上阵站台的空台默认值
//
// 背景（2026-10-27）：进角色页到服务端回包之间，8 个站台显示的是 `LineupSlot.prefab` 的
// 字面默认值 —— 全是一个同款雕像 + 一律「3级」。玩家会把它读成「我的阵容就是这样」，
// 回包后整体换掉就是一次明显的跳变。所以默认值本身必须是**空台**：任何人把预设立绘 /
// 预设文案写回 prefab，下面的断言都要拦住。
// ============================================================================

const slotPrefab = JSON.parse(
    readFileSync('assets/bundles/main-pages/ui/card/LineupSlot.prefab', 'utf8'),
) as Array<Record<string, any>>;
const slotNode = (name: string) =>
    slotPrefab.find((item) => item.__type__ === 'cc.Node' && item._name === name);
const slotComponent = (node: Record<string, any>, type: string) =>
    node._components
        .map((ref: { __id__: number }) => slotPrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === type);

test('站台默认外观必须是空台：不带「N级」文案、不带预设立绘与职业角标', () => {
    const levelNode = slotNode('LevelLabel');
    const heroNode = slotNode('Hero');
    const badgeNode = slotNode('ClassBadge');
    assert.ok(levelNode && heroNode && badgeNode, '站台结构变了（LevelLabel / Hero / ClassBadge 缺一）');

    const label = slotComponent(levelNode, 'cc.Label');
    assert.equal(label?._string, '',
        'LevelLabel 默认文案必须为空：写着「3级」等于把假等级塞进加载空窗，且与 fallbackLevel=3 完全同形');

    const hero = slotComponent(heroNode, 'cc.Sprite');
    assert.equal(hero?._spriteFrame, null,
        'Hero 默认不许挂立绘：数据没到就画一个同款雕像，玩家会当成自己的上阵兵种');

    const badge = slotComponent(badgeNode, 'cc.Sprite');
    assert.equal(badge?._spriteFrame, null,
        'ClassBadge 默认不许挂角标：会给出一个假的职业');
});

test('首屏先收起站台再取数，且走「快照 → 权威值」两段式', () => {
    assert.ok(source.indexOf('this.renderLoading();') < source.indexOf('EventMgr.instance.on(CardLineupUiEvent.Render'));
    assert.match(controllerSource, /loadLineupSnapshot\(\)/);
    assert.ok(controllerSource.indexOf('this.publish(snapshot)') < controllerSource.indexOf('void this.refresh()'));
    assert.doesNotMatch(source, /CardRepository|async presentLineup|Promise\.all/,
        '阵容数据由 Controller 准备，页面同步提交');
});

// ============================================================================
// 「队伍编辑」入口的绑定方式
//
// 全工程 375 个 `cc.Button` 没有一个用 prefab 的 clickEvents（拖拽绑定），185 处都是代码 `on` ——
// 所以这里不引入第二套风格。代价是「漏绑」只能靠断言当场逮住，不能靠运行期兜底藏起来。
// ============================================================================

const pagePrefab = JSON.parse(
    readFileSync('assets/bundles/main-pages/ui/card/CardLineup.prefab', 'utf8'),
) as Array<Record<string, any>>;

test('「队伍编辑」按钮必须绑在 prefab 上（代码不再按路径兜底）', () => {
    // 脚本组件在 prefab 里是 uuid 键，按字段名定位最稳（字段改名时这条先红，比运行期静默好）。
    const page = pagePrefab.find((item) => item && typeof item === 'object' && 'teamEditButton' in item);
    assert.ok(page, 'prefab 里找不到 CardLineupPage 组件（字段全改名了？）');

    const ref = page!.teamEditButton as { __id__?: number } | null;
    assert.ok(ref && typeof ref.__id__ === 'number',
        'teamEditButton 未绑定：代码已不判空，漏绑就是点了没反应且零报错');

    // 字段声明是 `cc.Button` ⇒ 这里必须指向【组件】而不是节点（存成节点会一路静默）。
    const button = pagePrefab[ref!.__id__!];
    assert.equal(button.__type__, 'cc.Button',
        'teamEditButton 必须直接绑 cc.Button 组件，不是 MidBar/TeamEdit 节点');
    assert.equal(pagePrefab[button.node.__id__]._name, 'TeamEdit',
        '这个 cc.Button 必须挂在 MidBar/TeamEdit 上');

    assert.doesNotMatch(source, /getChildByPath\(/,
        '别再给 @property 加按路径查找的兜底：那会把「漏绑」变成静默成功');
});
// ============================================================================
// 站台顺序的真源：Layout 的兄弟顺序
//
// `cc.Layout` 按**子节点顺序**从左上排到右下，那些 `_lpos` 就是它算出来的产物。
// 于是「再按坐标排序」是原地转圈：兄弟顺序真错了，坐标也跟着错，排序只会还原成同一个顺序。
// 顺序契约因此落在两件事上：容器必须挂 Layout，且代码不按坐标反推。
// 反例：`PresetRow` 那 4 个页签**没有** Layout，坐标是唯一真源，必须继续按 x 排。
// ============================================================================

const boardSource = readFileSync('assets/script/app/card/LineupBoardPage.ts', 'utf8');
const boardPrefab = JSON.parse(
    readFileSync('assets/bundles/main-pages/ui/card/LineupBoard.prefab', 'utf8'),
) as Array<Record<string, any>>;

test('LineupBoard 标题横幅统一引用公共 420 title，保留 425×122 布局', () => {
    const titleMeta = JSON.parse(readFileSync('assets/resources/image/common/ui/panel/title.png.meta', 'utf8')) as { uuid: string };
    const banner = boardPrefab.find((item) => item.__type__ === 'cc.Node' && item._name === 'Banner');
    assert.ok(banner, 'LineupBoard 缺少 Banner 节点');
    const components = banner!._components.map((ref: { __id__: number }) => boardPrefab[ref.__id__]);
    const sprite = components.find((component: Record<string, any>) => component.__type__ === 'cc.Sprite');
    const transform = components.find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    assert.equal(sprite!._spriteFrame.__uuid__, `${titleMeta.uuid}@f9941`, '标题横幅统一引用公共 420 title');
    assert.deepEqual([transform!._contentSize.width, transform!._contentSize.height], [425, 122], '换公共皮后保留原 425×122 几何');
});

const layoutOf = (items: Array<Record<string, any>>, nodeName: string) => {
    const node = items.find((item) => item.__type__ === 'cc.Node' && item._name === nodeName);
    if (!node) return undefined;
    return node._components
        .map((ref: { __id__: number }) => items[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.Layout');
};

test('站台整体居中：容器宽 = 内容宽 + 左右 padding，两侧留白必须相等', () => {
    // 2026-11-23 用户：「红框内的阵容没有整体居中，右侧留白比左侧多」。
    // 根因不是站台坐标，是 `cc.Layout` 的 GRID 排版口径（engine cocos/ui/layout.ts）：
    //   const startPos = (this._horizontalDirection - layoutAnchor.x) * baseWidth + sign * paddingX;
    // `horizontalDirection=0`、`layoutAnchor.x=0.5` ⇒ 从容器**左边缘**开始排，没有「行内居中」；
    // 容器比内容宽时，多出来的宽度**全落在右边**。TeamArea 720 宽、内容 4×151+3×23.5=674.5，
    // 于是右侧凭空多 45.5px。修法是把这份多余量劈成对称 padding，别改站台尺寸（视觉密度不能变）。
    const uiTransformOf = (items: Array<Record<string, any>>, nodeName: string) => {
        const node = items.find((item) => item.__type__ === 'cc.Node' && item._name === nodeName);
        if (!node) return undefined;
        return node._components
            .map((ref: { __id__: number }) => items[ref.__id__])
            .find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    };

    const check = (items: Array<Record<string, any>>, nodeName: string, columns: number) => {
        const layout = layoutOf(items, nodeName);
        const width = uiTransformOf(items, nodeName)?._contentSize?.width as number;
        assert.ok(layout && width, `${nodeName} 必须挂 Layout 且有宽度`);
        const content = columns * layout!._cellSize.width + (columns - 1) * layout!._spacingX;
        const left = layout!._paddingLeft as number;
        const right = layout!._paddingRight as number;
        assert.equal(left, right, `${nodeName}：左右 padding 必须相等（右侧多出来的留白就是从这漏的）`);
        assert.ok(Math.abs(width - content - left - right) <= 0.5,
            `${nodeName}：容器宽 ${width} 与 内容 ${content} + padding ${left}/${right} 对不上，`
            + 'GRID 会把差额全排到右边');
    };

    // 阵容页：TeamArea 4 列（`_constraint: 2` FIXED_COL + `_constraintNum: 4`）。
    check(pagePrefab, 'TeamArea', 4);
    // 布阵面板：Slots 570 宽、内容 4×125+3×23.3=569.9，本来就只有 0.1 的差。
    check(boardPrefab, 'Slots', 4);
});

test('站台顺序靠 Layout 的兄弟顺序，不再按坐标反推', () => {
    const teamLayout = layoutOf(pagePrefab, 'TeamArea');
    assert.ok(teamLayout, 'TeamArea 必须挂 cc.Layout —— 站台顺序的契约就是它的兄弟顺序');
    assert.equal(teamLayout!._layoutType, 3, 'TeamArea 的 Layout 必须是 GRID（3）');
    assert.equal(teamLayout!._cellSize?.width, 151, 'cellSize 变了要同步这条断言');
    assert.equal(teamLayout!._cellSize?.height, 204, '站台高 204：蓝湖两行组 204 高，行距 5');
    assert.equal(teamLayout!._spacingX, 23.5, '列间距 23.5：蓝湖站台 151 + 间距 23~24');
    assert.equal(teamLayout!._spacingY, 5, '行间距 5：蓝湖行组 204 + 5');

    assert.doesNotMatch(source, /static gridOrder/,
        'CardLineupPage 不再按坐标排序：Layout 的坐标就是兄弟顺序的产物，反推是原地转圈');

    assert.ok(layoutOf(boardPrefab, 'Slots'), 'Arena/Slots 必须挂 Layout（布阵面板 8 个站台靠它排）');
    assert.ok(layoutOf(boardPrefab, 'ClassRow'), 'ClassRow 必须挂 Layout（职业计数那一行）');
    assert.equal(layoutOf(boardPrefab, 'PresetRow'), undefined,
        'PresetRow 没有 Layout：4 个页签的坐标是手摆的，顺序只能靠坐标');
    assert.match(boardSource, /gridOrder\(/,
        'PresetRow 仍要按坐标排序 —— 删了它就等于赌节点树顺序，而它没有 Layout 兜底');
    assert.match(boardSource, /private arenaSlots\(\)[\s\S]{0,220}?getComponentsInChildren\(LineupBoardSlot\)/,
        '布阵面板的站台顺序也直接取节点树，别把坐标排序加回来');
});
// ============================================================================
// 布阵保存的结果走事件，不走「共享字段 + onClose」
//
// `PopupDef.onClose` 是框架契约（只有一个 reason），装不下业务结果；以前用
// `session.saved` 补位，代价是「结果绑在关闭上」+ 两边靠共享可变字段互相猜。
// 现在：面板保存成功当场 emit，页面 start 订阅、onDestroy 摘掉。
// ============================================================================

const boardPageSource = readFileSync('assets/script/app/card/LineupBoardPage.ts', 'utf8');
const eventsSource = readFileSync('assets/script/app/card/CardLineupEvents.ts', 'utf8');

test('布阵保存结果走事件，不再用 session.saved + onClose 回调', () => {
    assert.doesNotMatch(source, /session\.saved/,
        'CardLineupPage 不许再用 session.saved 判断「这轮存没存」—— 那是共享可变字段');
    assert.doesNotMatch(source, /onClose:\s*\(/,
        'CardLineupPage 不许再传 onClose 回调（框架契约只有一个 reason，装不下业务结果）');
    assert.match(controllerSource, /this\.listen\(CardLineupEvent\.DeckSaved, this\.onDeckSaved\)/,
        '订阅要挂在 start() 里，且 target 传 this（不然 offTarget 摘不掉）');
    assert.match(source, /EventMgr\.instance\.offTarget\(this\)/,
        'onDestroy 必须 offTarget(this)：EventMgr 是全局单例，页面切 tab 就销毁重建');

    assert.match(readFileSync('assets/script/app/card/LineupBoardController.ts', 'utf8'), /EventMgr\.instance\.emit\(CardLineupEvent\.DeckSaved/,
        '面板保存成功后要当场派发，不要等关闭');
    assert.doesNotMatch(boardPageSource, /saved\s*=\s*true/,
        '面板不许再往共享对象上写 saved');

    // 契约文件必须零引擎依赖（纯 TS 才能被单测直接 require）
    assert.doesNotMatch(eventsSource, /from 'cc'/, 'CardLineupEvents 不许 import cc');
});
// ============================================================================
// 一次性动画不进常驻 update
//
// `update` 是每帧都进的：`enterFxStartedAt === 0` 也得进函数判断一次，而落位淡入整页
// 生命期只播一次。改用 `schedule`，播完 `unschedule` 自己收掉。
// （规范仍要求「startedAt + 纯函数算进度」，禁的是散建 tween 与 dt 累加，不是禁时间轴。）
// ============================================================================

test('站台动画不用 tween', () => {
    assert.doesNotMatch(source, /tween\(/,
        '站台是长期存活的 prefab 实例，别用 tween：播到一半被切页会留悬空回调');
});
// ============================================================================
// 长屏适配：按设计值钉顶，多出来的高度全给卡库
//
// 曾用 `RatioTopLayout` 把「设计稿距顶」按 `实高/1280` 等比放大，想让长屏上的相对位置一致。
// 实测相反：它只放大**距顶距离**、块自身高度不变 ⇒ 块与块的**空隙**被放大 2~3 倍
// （TeamArea 底边到 MidBar 顶边设计稿 58.6，长屏 k=1.25 时变成 165.7）——「上阵区和
// 队伍编辑之间一大片草地」就是这么来的。现在：四块按设计值钉顶，多出来的高度全给 `CardGrid`。
// ============================================================================

test('长屏适配：四块按设计值钉顶，多出来的高度只进卡库', () => {
    const widgetOf = (name: string) => {
        const node = pagePrefab.find((item) => item.__type__ === 'cc.Node' && item._name === name);
        assert.ok(node, `prefab 里找不到 ${name}`);
        const widget = (node as Record<string, any>)._components
            .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
            .find((component: Record<string, any>) => component.__type__ === 'cc.Widget');
        assert.ok(widget, `${name} 必须挂 cc.Widget`);
        return widget as Record<string, any>;
    };

    //  新版 UI：绿框（8 张卡）上移 80 + 战力飘带上移 30 ⇒ 上阵区底边从 610 抬到 530，
    //  下面三块顺势收拢（原 643 / 732 / 790，块间距 33 / 21 / 6 → 20 / 14 / 6），
    //  省出来的 100px 全给卡库（586 → 686）。
    const expected: Array<[string, number]> = [
        ['TeamArea', 117],
        ['MidBar', 550],
        ['Banner', 632],
        ['CardGrid', 690],
    ];
    for (const [name, designTop] of expected) {
        assert.equal(widgetOf(name)._top, designTop,
            `${name} 的 Widget.top 必须保持设计值 ${designTop}：按比例放大会把块间距放大 2~3 倍`);
    }

    //  剩余高度只能落在卡库上：它必须同时对齐顶(1)和底(4)，否则长屏底部会空一块。
    const gridFlags = widgetOf('CardGrid')._alignFlags as number;
    assert.ok((gridFlags & 1) !== 0 && (gridFlags & 4) !== 0,
        `CardGrid 必须同时对齐顶和底（alignFlags 含 1 和 4），实际 ${gridFlags}`);
});
// ============================================================================
// 布阵面板的三个按钮：字段声明成 `cc.Button`，prefab 里就必须存组件
//
// 与 `teamEditButton` 同一条规则：声明 `cc.Button` 而 prefab 存节点 ⇒ 运行时字段里是
// `cc.Node`，`.interactable = x` 不报错但也不生效（静默失效）。
// 页签（`PresetRow`）那 4 个例外：它们没有 @property，只能遍历 children + getComponent。
// ============================================================================

test('布阵面板三个按钮直接绑 cc.Button，不再 getComponent', () => {
    const board = boardPrefab.find((item) => item && typeof item === 'object' && 'resetButton' in item);
    assert.ok(board, 'prefab 里找不到 LineupBoardPage 组件');

    const expected: Array<[string, string]> = [
        ['resetButton', 'BtnReset'],
        ['saveButton', 'BtnSave'],
        ['closeButton', 'CloseBtn'],
    ];
    for (const [key, nodeName] of expected) {
        const ref = (board as Record<string, any>)[key] as { __id__?: number } | null;
        assert.ok(ref && typeof ref.__id__ === 'number', `${key} 未绑定：漏绑就是点了没反应且零报错`);
        const component = boardPrefab[ref!.__id__!];
        assert.equal(component.__type__, 'cc.Button', `${key} 必须直接绑 cc.Button 组件，不是节点`);
        assert.equal(boardPrefab[(component.node as { __id__: number }).__id__]._name, nodeName,
            `${key} 必须指向 ${nodeName}`);
    }

    assert.doesNotMatch(boardSource, /(resetButton|saveButton|closeButton)\.getComponent\(/,
        '字段已是 cc.Button，别再 getComponent —— 页签那种没有 @property 的场景才需要');
});
// ============================================================================
// 升级结果也走事件（`CardLineupEvent.HeroUpgraded`）
//
// 原来：`ICardUpgradeOpenData.onUpgraded` 让升级弹窗持有调用方的闭包 —— 漏传就是
// 「升完级外面等级不更新，零报错」。现在弹窗只管派发，卡牌页订阅后回写等级缓存。
// ============================================================================

const presentationsSource = readFileSync('assets/script/app/card/CardPresentations.ts', 'utf8');

test('升级结果走事件，不再用 onUpgraded 回调', () => {
    assert.doesNotMatch(presentationsSource, /onUpgraded/,
        'ICardUpgradeOpenData 不许再有 onUpgraded：弹窗不该持有调用方闭包');
    assert.match(readFileSync('assets/script/app/card/CardUpgradeController.ts', 'utf8'), /EventMgr\.instance\.emit\(CardLineupEvent\.HeroUpgraded/,
        '升级成功要当场派发，不要等弹窗关闭（这条在弹窗自己身上，不再有 Presenter）');
    assert.match(controllerSource, /this\.listen\(CardLineupEvent\.HeroUpgraded, this\.onHeroUpgraded\)/,
        '卡牌页要在 start() 里订阅，target 传 this（offTarget 才摘得掉）');
    assert.doesNotMatch(source, /onUpgraded:/,
        'openUpgrade 不许再传回调，userData 只带 card / cardId / level');
});
// ============================================================================
// 列表字段直接绑 VirtualScrollView
//
// `cardGrid` 原来是 `@property(Node)` + `getComponent(VirtualScrollView)`，`iconList` 早就直接绑组件 ——
// 同一件事两种写法。统一成绑组件后：
//   - 不需要 `getComponent`，也不需要 `!list` 判空；
//   - `!list.node.isValid` 是死分支：列表是页面节点的后代，页面活 ⇒ 它必然也活。
// ============================================================================

test('列表字段直接绑 VirtualScrollView，且不再多判一层节点存活', () => {
    const page = pagePrefab.find((item) => item && typeof item === 'object' && 'cardGrid' in item);
    assert.ok(page, 'prefab 里找不到 CardLineupPage 组件');

    const cardGrid = pagePrefab[(page as Record<string, any>).cardGrid.__id__];
    const iconList = pagePrefab[(page as Record<string, any>).iconList.__id__];
    assert.equal(cardGrid.__type__, iconList.__type__,
        'cardGrid 与 iconList 必须绑同一类组件（VirtualScrollView），别一个绑组件一个绑节点');
    assert.equal(pagePrefab[(cardGrid.node as { __id__: number }).__id__]._name, 'CardGrid',
        'cardGrid 必须指向 CardGrid 节点上的那个列表组件');

    assert.doesNotMatch(source, /getComponent\(VirtualScrollView\)/,
        '字段已是 VirtualScrollView，别再 getComponent');
    assert.doesNotMatch(source, /list\.node\.isValid/,
        '列表是页面节点的后代，页面活它就活 —— 别再补节点存活判空');
});
// ============================================================================
// 列表条目渲染必须「无条件赋图」
//
// 虚拟列表的槽位是复用出来的：条目 A 占到槽位后，滚走时这个槽位会直接换成条目 B。
// 渲染时若图带 `if (frames.x)` 条件跳过，"没有图的条目"就会留着上一项的图（串图）——
// 阵营图标现在正好拿不到图，于是职业格子滑过去之后阵营格子还顶着职业图标。
// 宿主组件都是 `@property` 必绑，所以只判数据、不判组件。
// ============================================================================

const bondSource = readFileSync('assets/script/app/card/CardLineupBond.ts', 'utf8');
const boardCardSource = readFileSync('assets/script/app/card/LineupBoardCard.ts', 'utf8');

test('列表条目渲染无条件赋图（有条件的写法会在复用槽位上留下上一项的图）', () => {
    assert.doesNotMatch(bondSource, /if \(icon\)/,
        'CardLineupBond：icon 为 null 时必须清空，不能保留上一项的图标');
    assert.match(bondSource, /this\.icon\.spriteFrame = icon;/,
        'CardLineupBond 要无条件写 spriteFrame');
    assert.doesNotMatch(cardSource, /if \(frames\./,
        'CardLineupCard：face / badge 必须无条件写');
    assert.doesNotMatch(boardCardSource, /if \(frames\./,
        'LineupBoardCard：frame / badge 必须无条件写');
    assert.match(boardCardSource, /this\.hero\.spriteFrame = frames\.hero;/);
    assert.doesNotMatch(boardCardSource, /applyCardHeroArt|heroTransform|\.setScale\(|\.sizeMode\s*=/,
        '布阵卡池立绘尺寸由 prefab 控制');
    assert.match(cardSource, /this\.hero\.spriteFrame = frames \? frames\.hero : null;/, '缺图时必须清空复用槽位');
    assert.doesNotMatch(cardSource, /applyCardHeroArt|\.setScale\(|\.sizeMode\s*=/, '卡库立绘尺寸由 prefab 控制');
});
// ============================================================================
// 条目 prefab 也不许预置立绘 / 头像
//
// 跟 `LineupSlot` 同一条原则（347）：prefab 里存着的图会被编辑器预览、也会在
// 「代码还没渲染」的那一帧被看见，而且它显示的是**别人**（camp 雕像），不是这张卡。
// 运行期图片由各组件按卡牌数据直接赋值。
// ============================================================================

test('条目 prefab 的 Hero 不许预置图片', () => {
    const cases: Array<[string, string[]]> = [
        ['CardLineupCard', ['Hero']],
        ['LineupBoardCard', ['Hero']],
        ['LineupBoardSlot', ['Hero']],
        ['CardUpgrade', ['Hero']],
    ];
    for (const [fileName, nodeNames] of cases) {
        const items = JSON.parse(
            readFileSync(`assets/bundles/main-pages/ui/card/${fileName}.prefab`, 'utf8'),
        ) as Array<Record<string, any>>;
        const nodes = items.filter((item) => item.__type__ === 'cc.Node');
        for (const nodeName of nodeNames) {
            const node = nodes.find((item) => item._name === nodeName);
            assert.ok(node, `${fileName} 里找不到 ${nodeName} 节点`);
            const sprite = (node as Record<string, any>)._components
                .map((ref: { __id__: number }) => items[ref.__id__])
                .find((component: Record<string, any>) => component.__type__ === 'cc.Sprite');
            assert.ok(sprite, `${fileName}/${nodeName} 上应有 cc.Sprite`);
            assert.equal(sprite!._spriteFrame, null,
                `${fileName}/${nodeName} 不许预置图：运行期按卡牌数据赋值`);
        }
    }
});
// ============================================================================
// Presenter 不持有 View（`isAlive` 契约已删）
//
// 原来的形态是 `presenter.refresh(autoLoadDecks, view)` + `await view.presentLineup(data)`，
// 于是每个 `await` 之后都要 `view.isAlive()` 判一次。现在 Presenter 只负责「取数 → 派发事件」，
// 页面在 `start()/onOpen()` 里订阅、`onDestroy()/onClose()` 里 `offTarget` —— 判活由订阅生命周期兜。
// ============================================================================

test('升级和布阵取数归外部控制器，Page 只保留呈现状态', () => {
    for (const [pageName, controllerName, method] of [
        ['LineupBoardPage', 'LineupBoardController', 'loadBoard'],
        ['CardUpgradePage', 'CardUpgradeController', 'loadUpgradeStatus'],
    ]) {
        const page = readFileSync(`assets/script/app/card/${pageName}.ts`, 'utf8');
        const controller = readFileSync(`assets/script/app/card/${controllerName}.ts`, 'utf8');
        assert.doesNotMatch(page, /cardRepository|Controller|new LineupDraftStore|saveFormation|upgradeHero/);
        assert.match(page, /CardPopupEvent/);
        assert.match(controller, new RegExp(`repository\\.${method}\\(`));
        assert.match(controller, /this.isDisposed/);
    }
    assert.doesNotMatch(presentationsSource, /readonly draft:/);

    //  数据 Ready 事件是"Presenter 通知 View"的产物，层没了就该一起消失。
    //  枚举是契约真源：删掉的事件不能再回来，跨对象的必须保留。
    for (const gone of ['LineupReady', 'BoardReady', 'SkillsReady', 'UpgradeReady']) {
        assert.equal(gone in CardLineupEvent, false,
            `${gone} 应随 Presenter 一起删除：同一个人取数又渲染，不需要自己通知自己`);
    }
    for (const kept of ['DeckSaved', 'HeroUpgraded', 'SkillStep']) {
        assert.equal(kept in CardLineupEvent, true, `${kept} 是跨对象的，必须保留`);
    }
});
// ============================================================================
// 升级弹窗的按钮：字段声明成 `cc.Button`，prefab 里就必须存组件
//
// 与 `teamEditButton` / 布阵面板三个按钮同一条规则：声明 `cc.Button` 而 prefab 存节点
// ⇒ 运行时字段里是 `cc.Node`，`upgradeButton.interactable = x` 不报错但也不生效。
// ============================================================================

const upgradePageSource = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');
const upgradePrefab = JSON.parse(
    readFileSync('assets/bundles/main-pages/ui/card/CardUpgrade.prefab', 'utf8'),
) as Array<Record<string, any>>;

test('升级弹窗的按钮直接绑 cc.Button，不再 getComponent', () => {
    const page = upgradePrefab.find((item) => item && typeof item === 'object' && 'closeButton' in item);
    assert.ok(page, 'prefab 里找不到 CardUpgradePage 组件');

    for (const [key, nodeName] of [['closeButton', 'CloseBtn'], ['upgradeButton', 'BtnUpgrade']]) {
        const ref = page![key] as { __id__?: number } | null;
        assert.ok(ref && typeof ref.__id__ === 'number', `${key} 未绑定`);
        const component = upgradePrefab[ref!.__id__!];
        assert.equal(component.__type__, 'cc.Button', `${key} 必须直接绑 cc.Button 组件，不是节点`);
        assert.equal(upgradePrefab[(component.node as { __id__: number }).__id__]._name, nodeName,
            `${key} 必须指向 ${nodeName}`);
    }

    assert.doesNotMatch(upgradePageSource, /(closeButton|upgradeButton|skillButton)\.getComponent\(/,
        '字段已是 cc.Button，别再 getComponent');
    //  `skillButton` 允许留空（prefab 里就是 null），所以保留可选链。
    assert.match(upgradePageSource, /this\.skillButton\?\.node\.on\(/,
        'skillButton 可空，用可选链；但只要非空就是组件，不该再 getComponent');
});
// ============================================================================
// 技能槽位：六个引用全部直接绑组件（`setLabel` 那套已删）
//
// 旧写法绑的是**节点**，运行时 `getComponent(Label)` + 往子节点找 Label，找不到就静默跳过
// ⇒ 表现是「技能行文字空白、日志一个字都没有」。现在每个文字位直接绑 `cc.Label`，
// 升级按钮绑 `cc.Button`，绑定错了打开面板就抛错。
// 注意 prefab 里有 **4 个槽位实例**（Row1~Row4 各一个 `Left`），每个都要绑自己的子树。
// ============================================================================

test('旧多技能行预制体已经退役，单技能弹窗继续使用当前切图', () => {
    assert.equal(existsSync('assets/bundles/main-pages/ui/card/CardSkillRow.prefab'), false);
    const current = readFileSync('assets/bundles/main-pages/ui/card/CardSkill.prefab', 'utf8');
    assert.ok(current.includes('tierScroll'));
    assert.equal(current.includes('15627250-f840-421f-9691-c1e6e4672059'), false);
});
// ============================================================================
// 技能弹窗的意图链路（`CardPopupEvent.SkillIntent`）
//
// 旧实现是三层注入式回调：`CardSkillPage` → 列表视图 → 行视图 `host`
// → `onSkillStep`；为了兜住「注入失败」还写了沿父链**鸭子类型反射**找宿主的
// `findHostUpward()`。列表与行视图退役后，页面直接派发意图、Controller 订阅 ——
// "找不到宿主"这个状态从根上不存在。
// ============================================================================

const skillPageSource = readFileSync('assets/script/app/card/CardSkillPage.ts', 'utf8');
const skillControllerSource = readFileSync('assets/script/app/card/CardSkillController.ts', 'utf8');
const cardCompositionSource = readFileSync('assets/script/app/bootstrap/card/CardPopupComposition.ts', 'utf8');

test('技能弹窗：View 只派发意图，Controller 订阅，组合层装配', () => {
    //  P0 架构整改：View 只做只读渲染，意图订阅 / 业务状态归 Controller，由组合层装配。
    assert.doesNotMatch(skillPageSource, /cardRepository/, 'View 不得直连 repository');
    assert.doesNotMatch(skillPageSource, /EventMgr\.instance\.(on|off)/, 'View 不得订阅业务意图');
    assert.match(skillPageSource, /emit\(CardPopupEvent\.SkillIntent\)/);
    assert.match(skillPageSource, /render\(state: CardSkillListPresentation \| null\)/,
        'Page 只按只读 ViewState 渲染');
    assert.match(skillControllerSource, /this\.listen\(CardPopupEvent\.SkillIntent, this\.onUpgradeIntent\)/,
        'Controller 订阅 SkillStep，由组合层持有并在 dispose 时解绑');
    assert.match(cardCompositionSource, /createSkillController\(view: CardSkillPage/,
        '组合层要装配技能会话');
    assert.doesNotMatch(skillPageSource, /skillList\.host\s*=/, '页面不许再往列表注入宿主');
});

test('单技能预制体：三档说明、单个升级按钮和两类消耗引用齐全', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/card/CardSkill.prefab', 'utf8'));
    const page = prefab.find(item => 'tierScroll' in item && 'coinIcon' in item);
    assert.ok(page);
    for (const key of ['nameLabel', 'kindLabel', 'cooldownLabel', 'cooldownValue', 'upgradeLabel', 'coinLabel', 'materialLabel']) {
        assert.equal(prefab[page[key].__id__].__type__, 'cc.Label', key);
    }
    const button = prefab[page.upgradeButton.__id__];
    assert.equal(button.__type__, 'cc.Button');
    assert.equal(button._transition, 0);
    assert.equal(button._target, null);
    assert.equal(prefab.filter(c => c.__type__ === 'cc.Button').length, 1);
    const scroll = prefab[page.tierScroll.__id__];
    assert.equal(scroll.useVirtualList, true); assert.equal(scroll.useDynamicSize, true);
    assert.equal(scroll.itemNodes.length, 1);
    assert.equal(prefab[scroll.content.__id__]._children.length, 0);
    for (const key of ['TierTemplate']) {
        const tier = prefab.find(c => 'descTransform' in c && 'tierLabel' in c);
        for (const field of ['unlockedBackground', 'lockedBackground', 'tierLabel', 'descLabel', 'lockLabel', 'lockRoot']) {
            assert.ok(tier[field]?.__id__ > 0, `${key}.${field}`);
        }
    }
    assert.equal(prefab.some(n => n.__type__ === 'cc.Node' && /^Row[1-4]$/.test(n._name)), false);
});

// ============================================================================
// 「卡牌阵容-新」版式（720×1610 设计稿）
//
// prefab 是视觉真源：尺寸、间距、层级、图都钉在这里；代码只按数据换图/显隐。
// 下面这些数字来自蓝湖节点 bounds，改版时同步更新，别让它们在编辑器里漂回去。
// ============================================================================

const nodeOf = (items: Array<Record<string, any>>, name: string) =>
    items.find((item) => item.__type__ === 'cc.Node' && item._name === name) as Record<string, any> | undefined;

const sizeOf = (items: Array<Record<string, any>>, node: Record<string, any>) => {
    const transform = node._components
        .map((ref: { __id__: number }) => items[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    assert.ok(transform, `${node._name} 缺少 UITransform`);
    return { width: transform!._contentSize.width, height: transform!._contentSize.height };
};

const spriteOf = (items: Array<Record<string, any>>, node: Record<string, any>) =>
    node._components
        .map((ref: { __id__: number }) => items[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.Sprite') as Record<string, any> | undefined;

test('卡库条目按新版设计：169×230、底部三件套与新图', () => {
    const root = nodeOf(prefab, 'CardLineupCard');
    assert.ok(root);
    assert.deepEqual(sizeOf(prefab, root!), { width: 169, height: 230 });

    const face = nodeOf(prefab, 'Face');
    assert.ok(face);
    assert.deepEqual(sizeOf(prefab, face!), { width: 160, height: 223 });
    assert.equal(spriteOf(prefab, face!)!._spriteFrame?.__uuid__, 'a21c4c86-e7b0-4be6-870b-8068514c50c2@f9941');

    const progress = nodeOf(prefab, 'CardFragmentProgress');
    const fill = nodeOf(prefab, 'CardFragmentFill');
    assert.ok(progress && fill);
    assert.deepEqual(sizeOf(prefab, progress!), { width: 156, height: 28 });
    assert.deepEqual(sizeOf(prefab, fill!), { width: 144, height: 16 });
    const fillTransform = fill!._components
        .map((ref: { __id__: number }) => prefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.UITransform');
    assert.equal(fillTransform!._anchorPoint.x, 0, '进度条从左侧填充');

    const plate = nodeOf(prefab, 'LevelPlate');
    const ribbon = nodeOf(prefab, 'OnField');
    const lock = nodeOf(prefab, 'Lock');
    const badge = nodeOf(prefab, 'ClassBadge');
    assert.ok(plate && ribbon && lock && badge);
    assert.deepEqual(sizeOf(prefab, plate!), { width: 36, height: 39 });
    assert.deepEqual(sizeOf(prefab, ribbon!), { width: 74, height: 26 });
    assert.deepEqual(sizeOf(prefab, lock!), { width: 29, height: 40 });
    assert.deepEqual(sizeOf(prefab, badge!), { width: 40, height: 40 });

    // 状态差异：压暗遮罩与可升级箭头必须是卡条目自己的节点，默认隐藏。
    const script = prefab.find((item) => 'lockVeil' in item && 'upgradeArrow' in item);
    assert.ok(script, 'CardLineupCard 缺少 lockVeil / upgradeArrow 字段');
    for (const key of ['lockVeil', 'upgradeArrow']) {
        assert.ok(script![key]?.__id__ > 0, `${key} 未绑定`);
        assert.equal(prefab[script![key].__id__]._active, false, `${key} 默认隐藏`);
    }
    const veil = nodeOf(prefab, 'LockVeil');
    assert.ok(veil);
    assert.deepEqual(sizeOf(prefab, veil!), { width: 167, height: 227 });
    assert.equal(spriteOf(prefab, veil!)!._spriteFrame?.__uuid__, '10ed9e5f-3f88-4185-8549-86afd8f06e74@f9941');

    // 可升级箭头的上下浮动（2026-12-07 起、2026-12-08 改成连续 + Q 弹 + 变慢）：
    // 时间轴必须借共用曲线，只走 y 通道、只往上抬 15px。
    // 卡框半高 115、箭头 y=−88 半高 16 ⇒ 往下 15 会探出卡框（−119 < −115），所以曲线只返回 0~1。
    const arrow = nodeOf(prefab, 'UpgradeArrow');
    assert.ok(arrow);
    assert.deepEqual(sizeOf(prefab, arrow!), { width: 30, height: 32 });
    assert.equal(arrow!._lpos.y, -88, '浮动基准 = prefab 原位，代码不另存一份数字');
    assert.ok(arrow!._lpos.y - 16 >= -115, '原位整颗都在卡框内');
    const floatPx = Number(/CARD_UPGRADE_ARROW_FLOAT_PX = (\d+)/.exec(cardSource)![1]);
    assert.equal(floatPx, 15, '需求给的位移量级');
    assert.ok(arrow!._lpos.y + floatPx + 16 <= 115, '抬到最高点也不越卡框上边界');
    assert.match(cardSource, /uiIdleFloatFactor/,
        '浮动必须用 `framework/ui/IdleFloat` 的共用时间轴，别在视图里另建 tween');
    assert.doesNotMatch(cardSource, /uiIdleShakeFactor/,
        '别再借 IdleShake：那 3 秒静止正是这次要去掉的东西');
    assert.match(cardSource, /uiIdleFloatFactor\(this\.arrowFloatClock\) \* CARD_UPGRADE_ARROW_FLOAT_PX/,
        '幅度乘的是浮动位移量（曲线本身只返回 0~1，不需要 Math.abs）');
    assert.match(cardSource, /setPosition\(current\.x, homeY \+ this\.arrowFloatOffsetY, current\.z\)/,
        '浮动只写 y；x/z 保持 prefab 位置，基准 y 只抓一次');
    assert.match(cardSource, /this\.arrowFloatActive = active;[\s\S]{0,200}this\.arrowFloatOffsetY = 0;/,
        '显隐翻面要把相位与位移一起归零（槽位复用不带走半截相位）');

    // 锁定态层级：遮罩压卡面/立绘，锁标必须压在遮罩上，锁不会被压灰。
    const cardRoot = nodeOf(prefab, 'CardLineupCard');
    assert.ok(cardRoot);
    const childNames = cardRoot!._children.map((ref: { __id__: number }) => prefab[ref.__id__]._name);
    assert.ok(childNames.indexOf('Lock') > childNames.indexOf('LockVeil'), 'Lock 必须排在 LockVeil 之后');
    assert.ok(childNames.indexOf('LockVeil') > childNames.indexOf('UpgradeArrow'), 'LockVeil 必须排在 UpgradeArrow 之后');
});

test('站台按新版设计：151×204、台座/光效/角标/等级各就位', () => {
    const root = nodeOf(slotPrefab, 'LineupSlot');
    assert.ok(root);
    assert.deepEqual(sizeOf(slotPrefab, root!), { width: 151, height: 204 });

    const stage = nodeOf(slotPrefab, 'Stage');
    const disc = nodeOf(slotPrefab, 'Disc');
    const hero = nodeOf(slotPrefab, 'Hero');
    assert.ok(stage && disc && hero);
    assert.deepEqual(sizeOf(slotPrefab, stage!), { width: 151, height: 63 });
    assert.equal(stage!._lpos.y, -70.5, '台座中心：站台 204 高、台座顶距 141');
    assert.deepEqual(sizeOf(slotPrefab, disc!), { width: 117, height: 31 });
    assert.equal(spriteOf(slotPrefab, stage!)!._spriteFrame?.__uuid__, '5729b272-2fb2-490b-8721-51593fde7dbe@f9941');
    assert.equal(hero!._lscale.x, 0.65);
    assert.equal(disc!._lpos.y, -59.5, '光效中心：台座顶 +5');
    assert.equal(hero!._lpos.y, -70.5, '立绘底边落在台座中心');
    // 全身立绘在 256 画布里自带透明留白（`icons/cardHead` 35 张的 trimY 是 1~49px，逐张不同），
    // 用 RAW 会把留白算进高度 ⇒ 整只浮在台面上；TRIMMED 让节点高度 = 不透明区高度，
    // 底边才真的压在台座中心。统一加一个 Y 偏移必然是「有的沉、有的浮」
    //（2026-11-25 用户：「没有以角色的底位置去对齐底座的中心位置」）。
    const heroSprite = spriteOf(slotPrefab, hero!);
    assert.equal(heroSprite!._sizeMode, 1, 'Hero 必须用 TRIMMED，RAW 会把透明留白一起算进高度');
    assert.equal(heroSprite!._isTrimmedMode, true);

    const badge = nodeOf(slotPrefab, 'ClassBadge');
    const level = nodeOf(slotPrefab, 'LevelLabel');
    assert.ok(badge && level);
    assert.deepEqual(sizeOf(slotPrefab, badge!), { width: 36, height: 36 });
    const label = slotComponent(level!, 'cc.Label');
    assert.equal(label!._fontSize, 22);
});

test('页面版式按新版设计：四块钉顶、卡库/羁绊/页签尺寸与间距', () => {
    const team = nodeOf(pagePrefab, 'TeamArea');
    const mid = nodeOf(pagePrefab, 'MidBar');
    const banner = nodeOf(pagePrefab, 'Banner');
    const grid = nodeOf(pagePrefab, 'CardGrid');
    const tabs = nodeOf(pagePrefab, 'TabBar');
    assert.ok(team && mid && banner && grid && tabs);
    assert.deepEqual(sizeOf(pagePrefab, team!), { width: 720, height: 413 });
    assert.deepEqual(sizeOf(pagePrefab, mid!), { width: 720, height: 68 });
    assert.deepEqual(sizeOf(pagePrefab, banner!), { width: 576, height: 52 });
    //  卡库高度 = 1610（设计页高）− top 690 − bottom 234；上方三块收拢省下的 100px 全在这
    assert.deepEqual(sizeOf(pagePrefab, grid!), { width: 688, height: 686 });
    assert.deepEqual(sizeOf(pagePrefab, tabs!), { width: 495, height: 65 });

    const tabWidget = tabs!._components
        .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.Widget');
    assert.equal(tabWidget!._bottom, 166, '页签底边设计值 = 1610-1444');

    const teamWidget = team!._components
        .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.Widget');
    // 蓝湖首行组 top 197，新版 UI 再上移 80 ⇒ 117（卡片视觉顶 = +516.9）
    assert.equal(teamWidget!._top, 117, '上阵区顶边 = 蓝湖首行组 197 上移 80');

    const bond = nodeOf(pagePrefab, 'BondList');
    assert.ok(bond);
    assert.deepEqual(sizeOf(pagePrefab, bond!), { width: 512, height: 68 });
    const bondScroll = bond!._components
        .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === '544earF5qRLB4JTuTnSr11+');
    assert.equal(bondScroll!.spacing, 42, '图标步进 82 = 40 图标 + 42 间距');
    assert.equal(bondScroll!.gridCount, 1);
});

test('加成条文案单行：标题 158 宽、数值 81 宽，禁止换行并自动缩放', () => {
    const cases: Array<[string, number]> = [['BondTitleLabel', 158], ['BondValueLabel', 81]];
    for (const [name, width] of cases) {
        const node = nodeOf(pagePrefab, name);
        assert.ok(node, name);
        assert.equal(sizeOf(pagePrefab, node!).width, width, `${name} 宽度`);
        const label = node!._components
            .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
            .find((component: Record<string, any>) => component.__type__ === 'cc.Label');
        assert.ok(label, `${name} 缺少 Label`);
        assert.equal(label!._enableWrapText, false, `${name} 不许换行`);
        assert.equal(label!._overflow, 2, `${name} 用 SHRINK 保证标题/数值单行可读`);
    }
});

test('加成条固定写「暴击伤害加成：」，不再拿羁绊名/羁绊百分比覆盖蓝湖文案', () => {
    assert.match(source, /CARD_LINEUP_TEXTS\.critDamageBonusTitle/,
        '标题必须用蓝湖固定文案');
    assert.match(source, /renderCritDamageBanner\(data\.critDamageBonus\)/,
        '数值取上阵卡累计的全队暴击伤害');
    assert.doesNotMatch(source, /activeBondTitle|bondPercentTotal|renderBondBanner/,
        '运行时不许再把 Banner 改写成羁绊名 + 羁绊百分比');
});

test('卡库虚拟列表按新版单元格：169 宽 + 4 列间距 + 6 行间距 + 10 顶部留白', () => {
    const grid = nodeOf(pagePrefab, 'CardGrid');
    const scroll = grid!._components
        .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === '544earF5qRLB4JTuTnSr11+');
    assert.ok(scroll);
    assert.equal(scroll!.gridCount, 4);
    assert.equal(scroll!.gridSpacing, 4);
    assert.equal(scroll!.spacing, 6);
    assert.equal(scroll!.headerSpacing, 10);
    assert.equal(scroll!.itemPrefab.__uuid__, '48e8058e-d1f5-4bb3-b995-be259a10a917');
});


// ============================================================================
// 队力变化提示（保存阵容后「+N」）
//
// 用户 2026-12-04：
// > 「升级卡牌，更换阵容（点击保存后），全队攻击力变化的提示没做……做 当前攻击力 + 变化攻击力
// >   合并、数字跳动，展示加成后的攻击力，和关闭提示」
//
// 提示节点是 prefab 上的固定件：漏绑 / 默认可见 / 挂错父节点都只能靠断言逮住，
// 运行期不会报错（只是「看不见」或「位置飘到数字上」）。
// ============================================================================

const feedbackSource = readFileSync('assets/script/app/card/CardLineupPowerFeedback.ts', 'utf8');

test('队力变化提示：节点挂在飘带下、默认收起、绑到页面字段', () => {
    const ribbon = nodeOf(pagePrefab, 'Ribbon');
    const delta = nodeOf(pagePrefab, 'PowerDeltaLabel');
    assert.ok(ribbon && delta, 'Ribbon 下缺少 PowerDeltaLabel 节点');
    assert.ok(
        ribbon!._children.some((ref: { __id__: number }) => ref.__id__ === pagePrefab.indexOf(delta!)),
        'PowerDeltaLabel 必须是 Ribbon 的子节点 —— 换个父节点位置就跟不上飘带了',
    );
    assert.equal(delta!._active, false, '默认收起：没保存过阵容就不该挂一个 +N 在那里');
    assert.ok(delta!._lpos.y > 20, '提示浮在飘带上方，别压在队力数字上');

    const label = delta!._components
        .map((ref: { __id__: number }) => pagePrefab[ref.__id__])
        .find((component: Record<string, any>) => component.__type__ === 'cc.Label');
    assert.ok(label, 'PowerDeltaLabel 缺少 cc.Label');
    assert.equal(label!._enableOutline, true, '浮字压在场景上，必须有描边');

    const page = pagePrefab.find((item) => item && typeof item === 'object' && 'powerDeltaLabel' in item);
    assert.ok(page, 'prefab 里找不到 CardLineupPage 的 powerDeltaLabel 字段（漏绑 = 保存后什么都不演）');
    assert.equal((page!.powerDeltaLabel as { __id__?: number }).__id__, pagePrefab.indexOf(label!));
});

test('队力文案只由反馈类写：值变了才演，update 里推进', () => {
    assert.match(source, /this\.powerFeedback\.sync\(data\.power\)/, '刷新数据要经 sync 判断「值变了没有」');
    assert.doesNotMatch(source, /this\.powerLabel\.string\s*=/, '不许绕过反馈类直接写队力（会盖掉滚动中的中间值）');
    assert.match(source, /protected update\(dt: number\): void \{[\s\S]{0,160}powerFeedback\.step\(dt\)/,
        'update 要推进反馈时间轴，否则数字滚不动');
    //  首屏缓存走 set（只落值不演），否则一进页就在跳。
    assert.match(source, /powerFeedback\.set\(/, '进页必须用 set 落缓存值');
});

test('反馈类：首帧只建基线、提示演完自己收起', () => {
    assert.match(feedbackSource, /if \(this\.settled === null\) \{\s*this\.set\(next\);\s*return;/, 
        '第一次拿到战力只建基线，不许演「0 → 342」');
    assert.match(feedbackSource, /deltaLabel\.node\.active = false/, '演完要把提示节点收起来');
    assert.match(feedbackSource, /finishDelta\(\)/);
});
