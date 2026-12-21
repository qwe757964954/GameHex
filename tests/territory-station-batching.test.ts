import { readFileSync } from 'node:fs';
/**
 * `TerritoryStationView` 的三条硬约束：
 *  1. 四个视觉节点必须 reparent 到**共享 layer** 上（合批），并保留 prefab 的偏移；
 *  2. 未解锁格「银币图标 + 数值」的成对排布 —— 缩放与间距**不在这里抄数字**，
 *     一律取 `TerritoryStationView` 的 `CONDITION_*` 导出常量（2026-11-10 缩小过一轮）；
 *  3. 切 tab 销毁页面时，`cc.Button` 先于本组件被 `_destruct()`（`onDestroy` 不许抛）。
 *
 * ⚠️ VM 夹具（Fake* / loader）已挪到 `tests/helpers/territory-station-fixtures.ts` ——
 *    2026-10-16 的建筑生成抖动用例（`territory-building-shake.test.ts`）要吃同一套桩。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAP_MARKER_BUBBLE_HEIGHT } from '../assets/script/app/common/MapMarkerBadge';
import {
    TERRITORY_PVP_BUBBLE_WIDTH, TERRITORY_PVP_BUBBLE_HEIGHT,
    TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE, TERRITORY_PVP_BUBBLE_PORTRAIT_Y,
} from '../assets/script/app/territory/model/TerritoryLevelBubble';
import {
    CONDITION_ICON_SCALE,
    CONDITION_VALUE_SCALE,
} from '../assets/script/app/territory/model/TerritoryConditionBadge';
import {
    FakeButton,
    FakeColor,
    FakeLabel,
    FakeNode,
    FakeSprite,
    FakeUIOpacity,
    FakeUITransform,
    attach,
    bindChestBubble,
    createChestBubble,
    createLevelBubble,
    loadTerritoryStationModule,
    loadTerritoryStationView,
    makeStationView,
    withTransform,
    type StationLayers,
    type StationView,
    stationEmitLog,
} from './helpers/territory-station-fixtures';

/** 本文件只关心「节点摆放 + 排布」，名字沿用旧调用点。 */
const loadStationView = loadTerritoryStationView;

/**
 * 条件格（银币 + 数值）的四个排版常量，**一律取真源**。
 *
 * 2026-11-10 用户第二轮口径把这一组整体缩小过（图标 1.1 → 0.85、数值 1.5 → 1.2、
 * 间距 2 → 1），当时用例里硬编码的 `1.1 / 1.5 / 2` 与派生坐标（`77.625` / `123`）一起全红
 * —— 抄一遍数字就等于「两边各改一半也能一起绿」，所以这里直接读模块导出。
 * 缩放/间距常量的生产消费方是 `TerritoryStationView`（测试与视图共用同一份 model 真源）。
 */
const STATION_MODULE = loadTerritoryStationModule();
const ICON_SCALE = CONDITION_ICON_SCALE as number;
const VALUE_SCALE = CONDITION_VALUE_SCALE as number;
const GAP = STATION_MODULE.CONDITION_GAP as number;
/** 图标节点未缩放时的可见宽（prefab `CaptionBg` 是 40×40，读不到就退回同一个兜底值）。 */
const ICON_BASE_WIDTH = STATION_MODULE.CONDITION_ICON_WIDTH_FALLBACK as number;

test('PVP 红框头像复用左上角玩家卡的头像资源，通关及池化后恢复文字、尺寸和点击', () => {
    const { view, badge } = makeStationView();
    const content = { site: {}, icon: { originalSize: { width: 128, height: 128 }, rect: { width: 128, height: 128 }, offset: { x: 0, y: 0 } },
        levelBubble: 'PVP', levelBubbleFrame: {},
        levelBubblePortrait: {}, levelBubbleAvatarFrame: {}, levelBubbleLevelFrame: {}, levelBubbleLevel: 12,
        caption: '', badge: '', tint: FakeColor.WHITE, interactive: true };
    view.render(content);
    const bubble = view.levelBubbleNode;
    const portrait = view.levelBubbleIconSprite.node;
    const plate = view.levelBubbleAvatarFrameSprite.node;
    const levelBadge = view.levelBubbleLevelBadgeSprite.node;
    const levelLabel = view.levelBubbleLevelLabel;
    assert.equal(bubble.active, true);
    assert.equal(badge.active, false, 'PVP 形态藏掉编号 Label，等级数字改走角标字');
    assert.equal(levelLabel.node.active, true);
    assert.equal(levelLabel.string, '12');
    assert.equal(view.levelBubbleSprite.type, FakeSprite.Type.SLICED);
    assert.equal(view.levelBubbleTransform.contentSize.width, TERRITORY_PVP_BUBBLE_WIDTH);
    assert.equal(view.levelBubbleTransform.contentSize.height, TERRITORY_PVP_BUBBLE_HEIGHT);
    assert.equal(view.levelBubbleIconTransform.contentSize.width, TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE);
    assert.equal(portrait.position.y, TERRITORY_PVP_BUBBLE_PORTRAIT_Y);
    assert.equal(view.levelBubbleIconSprite.spriteFrame, content.levelBubblePortrait);
    assert.equal(plate.active, true);
    assert.equal(levelBadge.active, true);
    stationEmitLog.length = 0;
    bubble.emit(FakeButton.EventType.CLICK);
    assert.equal(stationEmitLog.length, 1);
    view.render({ ...content, hidden: true });
    assert.equal(bubble.active, false);
    assert.equal(levelLabel.node.active, false);
    view.render({ ...content, levelBubblePortrait: null });
    assert.equal(badge.active, true);
    assert.equal(levelLabel.node.active, false);
    assert.equal(portrait.active, false);
    assert.equal(plate.active, false, '退回文字气泡时头像框要收起');
    assert.equal(levelBadge.active, false, '退回文字气泡时等级角标要收起');
    assert.equal(view.badgeLabel.string, 'PVP');
    assert.equal(view.levelBubbleTransform.contentSize.height, MAP_MARKER_BUBBLE_HEIGHT);
});

test('随机格等待期间不展示文字，重复渲染和失败恢复保持正确', () => {
    const { view, caption, text, captionLabel } = makeStationView();
    view.setMapPosition(100, 200);
    const content = { site: null, icon: null, isCondition: true, isLoading: true,
        caption: '', conditionIcon: {},
        tint: new FakeColor(255, 255, 255, 255), badge: '', interactive: false };
    view.render(content);
    assert.equal(caption.active, false);
    assert.equal(text.active, false);
    view.update(5);
    assert.equal(text.active, false);
    view.render(content);
    assert.equal(text.active, false, '全量重绘也不显示等待文字');
    assert.equal(captionLabel.string, '');
    assert.equal(view.button.interactable, false);
    view.render({ ...content, site: {}, isLoading: false,
        caption: '10', interactive: true });
    assert.equal(caption.active, true);
    assert.equal(text.active, true);
    assert.equal(captionLabel.string, '10');
    assert.equal(view.button.interactable, true);
});

test('已解锁关卡气泡显示编号、贴在可见建筑上方，点击沿用站点事件且复用会隐藏', () => {
    const { view, badge, icon } = makeStationView();
    withTransform(badge, 88, 30);
    const frame = { originalSize: { width: 128, height: 128 }, rect: { width: 100, height: 80 },
        offset: { x: 8, y: -3 } };
    const tint = new FakeColor(45, 150, 210, 255);
    const bubbleFrame = { name: 'frame_03' };
    view.setMapPosition(100, 200);
    view.render({ site: {}, icon: frame, levelBubble: '12', levelBubbleFrame: bubbleFrame, caption: '', badge: '', tint, interactive: true });
    assert.equal(badge.active, true);
    assert.equal(view.badgeLabel.string, '12');
    const bubble = badge.parent;
    assert.ok(bubble && bubble.name === 'LevelBubble');
    assert.equal(bubble.active, true);
    const background = bubble.getComponent(FakeSprite) as FakeSprite | null;
    assert.ok(background, '关卡气泡使用 Sprite 美术底图');
    assert.equal(background.spriteFrame, bubbleFrame);
    assert.equal(background.sizeMode, FakeSprite.SizeMode.CUSTOM);
    assert.equal(background.trim, false);
    assert.equal(background.type, FakeSprite.Type.SLICED);
    assert.ok(background.color.equals(FakeColor.WHITE), '保留 frame_03 的蓝色原色');
    view.setSpawnOpacity(0.5);
    const opacity = (bubble as unknown as { getComponent(type: unknown): { opacity: number } }).getComponent(
        FakeUIOpacity,
    );
    assert.equal(opacity.opacity, 128, '气泡背景与文字随站点一起渐入');
    assert.equal(bubble.position.x, 100);
    assert.ok(Math.abs(bubble.position.y - (200 + 80 * 0.84 / 2 + 25.5)) < 1e-9);
    stationEmitLog.length = 0;
    bubble.emit(FakeButton.EventType.CLICK);
    assert.equal(stationEmitLog.length, 1, '气泡点击也派发原站点意图');
    view.setMapPosition(50, 75);
    assert.equal(bubble.position.x, 50);
    assert.ok(Math.abs(bubble.position.y - (75 + 80 * 0.84 / 2 + 25.5)) < 1e-9);
    view.render({ site: {}, icon: frame, levelBubble: '12', levelBubbleFrame: bubbleFrame, hidden: true, caption: '', badge: '', tint, interactive: true });
    assert.equal(bubble.active, false, '建筑展示滞后时气泡必须一起隐藏');
    view.render({ site: {}, icon: frame, levelBubble: '12', levelBubbleFrame: bubbleFrame, isLoading: true, caption: '', badge: '', tint, interactive: true });
    assert.equal(bubble.active, false, '请求在途不留可点击的气泡');
    view.render({ site: {}, icon: null, isCondition: true, conditionIcon: {}, caption: '399', badge: '', tint, interactive: true });
    assert.equal(bubble.active, false, '条件格复用时不留关卡气泡');
    view.render({ site: {}, icon: frame, caption: '', badge: '', tint, interactive: true });
    assert.equal(bubble.active, false, '资源建筑不显示关卡编号');
    assert.equal(icon.active, true);
    view.dispose();
    assert.equal(bubble.destroyCount, 1, '游离到共享层的气泡由站点统一释放');
});

test('station visuals move into contiguous global render layers and preserve prefab offsets', () => {
    const View = loadStationView();
    const view = new View();
    const root = new FakeNode('TerritoryStation');
    const icon = withTransform(attach(new FakeNode('Icon'), root, 0, 0), 128, 128);
    const caption = withTransform(attach(new FakeNode('CaptionBg'), root, 0, 52), 40, 40);
    const text = withTransform(attach(new FakeNode('CaptionLabel'), root, 0, 52), 92, 28);
    const badge = attach(new FakeNode('BadgeLabel'), root, 35, 35);
    const level = createLevelBubble(root);
    const chest = createChestBubble(root);
    const button = new FakeButton();
    button.node = root;
    const iconSprite = new FakeSprite();
    iconSprite.node = icon;
    const captionSprite = new FakeSprite();
    captionSprite.node = caption;
    const captionFrame = { name: 'caption background' };
    captionSprite.spriteFrame = captionFrame;
    const captionLabel = new FakeLabel();
    captionLabel.node = text;
    const badgeLabel = new FakeLabel();
    badgeLabel.node = badge;
    Object.assign(view, {
        node: root, button, iconSprite, captionSprite, captionLabel, badgeLabel,
        iconTransform: icon.uiTransform,
        captionIconTransform: caption.uiTransform,
        captionTextTransform: text.uiTransform,
        levelBubbleNode: level.node,
        levelBubbleTransform: level.transform,
        levelBubbleSprite: level.sprite,
        levelBubbleButton: level.button,
        levelBubbleAvatarFrameSprite: level.avatarFrameSprite,
        levelBubbleIconSprite: level.iconSprite,
        levelBubbleIconTransform: level.iconTransform,
        levelBubbleLevelBadgeSprite: level.levelBadgeSprite,
        levelBubbleLevelLabel: level.levelLabel,
    });
    bindChestBubble(view, chest);
    view.onLoad();

    const layers: StationLayers = {
        icon: new FakeNode('StationIconLayer'),
        caption: new FakeNode('StationCaptionLayer'),
        text: new FakeNode('StationTextLayer'),
        badge: new FakeNode('StationBadgeLayer'),
        hit: new FakeNode('StationHitLayer'),
    };
    view.initialize(layers);
    view.setMapPosition(100, 200, 0);
    const tint = new FakeColor(20, 40, 60, 255);
    view.render({ site: {}, icon: {}, caption: '关卡 1', tint, badge: '锁', interactive: false });

    assert.equal(root.parent, layers.hit);
    assert.equal(icon.parent, layers.icon);
    assert.equal(caption.parent, layers.caption);
    assert.equal(text.parent, layers.text);
    assert.equal(level.node.parent, layers.badge);
    assert.equal(badge.parent, level.node, '编号文字跟着气泡子树一起挂角标层');
    assert.deepEqual([root.position.x, root.position.y], [100, 200]);
    assert.deepEqual([caption.position.x, caption.position.y], [100, 252]);
    assert.equal(root.listenerCount(FakeButton.EventType.CLICK), 1, 'onLoad binds the station click once');
    assert.equal(captionSprite.color, tint);
    assert.equal(captionLabel.string, '关卡 1');
    assert.equal(caption.active, false, 'building art hides its name background');
    assert.equal(text.active, false, 'building art hides its name');
    assert.equal(badge.active, false, 'building art hides its badge');
    assert.equal(button.interactable, false);
    const silverIcon = { name: 'silver' };
    const red = new FakeColor(230, 30, 24, 255);
    view.render({ site: null, icon: null, isCondition: true, conditionIcon: silverIcon,
        conditionTextColor: red, caption: '399', tint, badge: '', interactive: false });
    assert.equal(iconSprite.enabled, false);
    assert.equal(captionSprite.spriteFrame, silverIcon);
    assert.equal(captionSprite.type, FakeSprite.Type.SIMPLE);
    assert.equal(caption.active, true, 'locked condition restores the cost icon');
    assert.equal(text.active, true, 'locked condition restores the cost value');
    // 条件格的位置**按实测文本宽算**（图标 ×CONDITION_ICON_SCALE、数值 ×CONDITION_VALUE_SCALE、
    // 间距 CONDITION_GAP），不再是两个固定偏移。
    // 这一帧 Label 的宽还是 prefab 出厂宽 92 ⇒ 视图按「引擎还没量过」退回**按位数估**的宽
    // （「399」3 位 ⇒ 28.5）⇒ 数值可见宽 28.5 × 1.2 = 34.2、图标可见宽 40 × 0.85 = 34、
    // 总宽 69.2 ⇒ 图标中心 100 − 34.6 + 17、数值中心 100 + 34.6 − 17.1。
    // 完整的不变量（间距恒定、与位数无关、出厂宽的处理）在下面那条用例里。
    // ⚠️ 用容差而不是 `deepEqual`：`40 × 0.85` 在浮点下不是精确的 34。
    const cellIconWidth = ICON_BASE_WIDTH * ICON_SCALE;
    const cellValueWidth = 28.5 * VALUE_SCALE;
    const cellTotal = cellIconWidth + GAP + cellValueWidth;
    const iconCenterX = 100 - cellTotal / 2 + cellIconWidth / 2;
    const valueCenterX = 100 + cellTotal / 2 - cellValueWidth / 2;
    assert.ok(Math.abs(caption.position.x - iconCenterX) < 1e-9,
        `图标中心应在 ${iconCenterX}，实际 ${caption.position.x}`);
    assert.deepEqual([caption.position.y], [200]);
    assert.ok(Math.abs(text.position.x - valueCenterX) < 1e-9,
        `数值中心应在 ${valueCenterX}，实际 ${text.position.x}`);
    assert.deepEqual([text.position.y], [200]);
    assert.deepEqual([caption.scale.x, caption.scale.y], [ICON_SCALE, ICON_SCALE]);
    assert.deepEqual([text.scale.x, text.scale.y], [VALUE_SCALE, VALUE_SCALE]);
    assert.equal(captionLabel.overflow, FakeLabel.Overflow.NONE);
    assert.equal(captionLabel.color, red);
    view.render({ site: null, icon: null, isCondition: true, conditionIcon: silverIcon,
        caption: '', tint, badge: '', interactive: false, isLoading: true });
    assert.equal(caption.active, false, 'pending cell hides the cost icon');
    assert.equal(text.active, false, 'pending cell hides the cost text');
    assert.equal(button.interactable, false);
    view.render({ site: {}, icon: {}, caption: '资源点', tint, badge: '可领取', interactive: true });
    assert.equal(caption.active, false, 'opening a condition cell hides the cost icon under building art');
    assert.equal(text.active, false, 'opening a condition cell hides the cost value under building art');
    assert.equal(badge.active, false, 'opening a condition cell hides the badge under building art');
    view.render({ site: {}, icon: null, caption: '待配置', tint, badge: '', interactive: true });
    assert.equal(captionSprite.spriteFrame, captionFrame, 'reused caption must regain its normal frame');
    assert.equal(captionSprite.type, FakeSprite.Type.SLICED);
    assert.equal(caption.active, false, 'missing art must not show a name background');
    assert.equal(text.active, false, 'missing art must not show fallback names');
    assert.deepEqual([caption.position.x, caption.position.y], [100, 252]);
    assert.deepEqual([text.position.x, text.position.y], [100, 252]);
    // 池化复用的硬要求：退出条件模式必须把「放大」与「overflow = NONE」都还给 prefab 原值，
    // 否则下一个借到这个节点的名称格会莫名放大、且盒子不再受 SHRINK 保护。
    assert.deepEqual([caption.scale.x, caption.scale.y], [1, 1]);
    assert.deepEqual([text.scale.x, text.scale.y], [1, 1]);
    assert.equal(captionLabel.overflow, FakeLabel.Overflow.SHRINK);
    assert.ok(captionLabel.color.equals(new FakeColor(62, 43, 30, 255)));
    assert.equal(iconSprite.enabled, false);
    assert.equal(badgeLabel.node.active, false);

    view.dispose();
    view.dispose();
    assert.equal(root.listenerCount(FakeButton.EventType.CLICK), 0);
    for (const node of [icon, caption, text]) assert.equal(node.destroyCount, 1);
    for (const bubble of [view.levelBubbleNode, view.chestBubbleNode]) {
        assert.equal(bubble.listenerCount(FakeButton.EventType.CLICK), 0);
        assert.equal(bubble.destroyCount, 1, '共享层里的气泡整棵子树必须被销毁');
    }
    assert.equal(root.destroyCount, 0, 'owner destroys the station hit root');
});

test('地图不显示关卡名称及状态文字，复用后仍保留银币条件和站点交互', () => {
    const { view, icon, caption, text, badge, captionLabel, root } = makeStationView();
    const tint = new FakeColor(255, 255, 255, 255);
    stationEmitLog.length = 0;
    for (const frame of [null, { name: 'building' }, null]) {
        view.render({ site: {}, icon: frame, caption: '首领 5', tint, badge: '已通关', interactive: true });
        assert.equal(caption.active, false);
        assert.equal(text.active, false);
        assert.equal(badge.active, false);
        assert.equal(view.button.interactable, true);
        assert.equal(view.iconSprite.enabled, frame !== null);
        root.emit(FakeButton.EventType.CLICK);
    }
    //  点击不再走节点事件（已改 `EventMgr`）：这里只守「handleClick 发的是 STATION_TAP」，
    //  运行期派发由 `territory-tap-feedback` 与端到端覆盖。
    assert.match(
        readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8'),
        /EventMgr\.instance\.emit\(TERRITORY_EVENTS\.STATION_TAP/,
        '隐藏文字不影响站点点击事件：handleClick 必须发 STATION_TAP',
    );
    view.render({ site: {}, icon: null, caption: '399', isCondition: true,
        conditionIcon: { name: 'silver' }, tint, badge: '', interactive: true });
    assert.equal(caption.active, true);
    assert.equal(text.active, true);
    assert.equal(captionLabel.string, '399');
    assert.equal(badge.active, false);
    view.render({ site: {}, icon: null, caption: '关卡', tint, badge: '可开战', interactive: true });
    assert.equal(text.active, false);
    assert.equal(badge.active, false);
    assert.equal(icon.active, true);
});

/**
 * 未解锁格「银币图标 + 数值」的排布口径（2026-10-16 冒险模块 UI 优化，
 * 2026-11-10 用户第二轮：**图标缩到 0.85、数字缩到 1.2、间距收到 1px**）：
 * **图标 ×`CONDITION_ICON_SCALE`、数字 ×`CONDITION_VALUE_SCALE`、两者间距恒 `CONDITION_GAP`**。
 *
 * 这里钉的不是「某两个固定坐标」——那正是旧实现的写法（`−24` / `+22`），间距会随位数漂。
 * 钉的是**不变量**：
 *   1. 数值左缘 − 图标右缘 === `CONDITION_GAP`（对 1 / 3 / 5 位数都成立）；
 *   2. 这一对**以格心为中心**（总数位变化时整体不漂，只是图标往左让位）；
 *   3. 缩放与 `overflow` 在退出条件模式时全部还原（站点节点池化复用）。
 *
 * ⚠️ 引擎按文本刷新 `contentSize` 有**一帧延迟**，用例里靠改 `FakeUITransform.contentSize.width`
 * 来模拟「引擎已经把实测文本宽写回来了」；把宽留在 prefab 出厂值 92 就是「还没量过」那一帧。
 */
test(`locked-cell cost shows icon ×${ICON_SCALE} / value ×${VALUE_SCALE} with a constant ${GAP}px gap, centered on the cell`, () => {
    const View = loadStationView();
    const view = new View();
    const root = new FakeNode('TerritoryStation');
    const icon = withTransform(attach(new FakeNode('Icon'), root, 0, 0), 128, 128);
    const caption = withTransform(attach(new FakeNode('CaptionBg'), root, 0, 52), 40, 40);
    const text = withTransform(attach(new FakeNode('CaptionLabel'), root, 0, 52), 92, 28);
    const badge = attach(new FakeNode('BadgeLabel'), root, 35, 35);
    const level = createLevelBubble(root);
    const chest = createChestBubble(root);
    const button = new FakeButton();
    button.node = root;
    const iconSprite = new FakeSprite();
    iconSprite.node = icon;
    const captionSprite = new FakeSprite();
    captionSprite.node = caption;
    const captionLabel = new FakeLabel();
    captionLabel.node = text;
    const badgeLabel = new FakeLabel();
    badgeLabel.node = badge;
    Object.assign(view, {
        node: root, button, iconSprite, captionSprite, captionLabel, badgeLabel,
        iconTransform: icon.uiTransform,
        captionIconTransform: caption.uiTransform,
        captionTextTransform: text.uiTransform,
        levelBubbleNode: level.node,
        levelBubbleTransform: level.transform,
        levelBubbleSprite: level.sprite,
        levelBubbleButton: level.button,
        levelBubbleAvatarFrameSprite: level.avatarFrameSprite,
        levelBubbleIconSprite: level.iconSprite,
        levelBubbleIconTransform: level.iconTransform,
        levelBubbleLevelBadgeSprite: level.levelBadgeSprite,
        levelBubbleLevelLabel: level.levelLabel,
    });
    bindChestBubble(view, chest);
    view.onLoad();
    view.initialize({
        icon: new FakeNode('StationIconLayer'),
        caption: new FakeNode('StationCaptionLayer'),
        text: new FakeNode('StationTextLayer'),
        badge: new FakeNode('StationBadgeLayer'),
        hit: new FakeNode('StationHitLayer'),
    });
    view.setMapPosition(100, 200, 0);

    const tint = new FakeColor(20, 40, 60, 255);
    const silverIcon = { name: 'silver' };
    const iconWidth = ICON_BASE_WIDTH * ICON_SCALE;

    /** 按「引擎量到的文本宽」渲染一格条件，并返回两个节点的可见区间。 */
    const renderCondition = (measuredTextWidth: number, captionText: string) => {
        text.uiTransform!.contentSize.width = measuredTextWidth;
        view.render({ site: null, icon: null, isCondition: true, conditionIcon: silverIcon,
            conditionTextColor: tint, caption: captionText, tint, badge: '', interactive: false });
        const valueWidth = measuredTextWidth * VALUE_SCALE;
        return {
            iconLeft: caption.position.x - iconWidth / 2,
            iconRight: caption.position.x + iconWidth / 2,
            valueLeft: text.position.x - valueWidth / 2,
            valueRight: text.position.x + valueWidth / 2,
        };
    };

    // `fontSize 17`（Arial，数字等宽 0.556em ⇒ 每位 9.45px）下 1 / 3 / 5 位数字的近似实测宽。
    // 这里故意用 `位数 × 9.5`（= 视图兜底用的 `CONDITION_DIGIT_WIDTH`），下面才好直接对照。
    for (const [measured, captionText] of [[9.5, '9'], [28.5, '399'], [47.5, '12000']] as const) {
        const box = renderCondition(measured, captionText);
        assert.ok(Math.abs(box.valueLeft - box.iconRight - GAP) < 1e-9,
            `「${captionText}」的数值左缘应距图标右缘 ${GAP}px，实际 ${box.valueLeft - box.iconRight}`);
        assert.ok(Math.abs((box.iconLeft + box.valueRight) / 2 - 100) < 1e-9,
            `「${captionText}」这一对应以格心为中心`);
        assert.deepEqual([caption.position.y, text.position.y], [200, 200], '纵向仍在格心');
        assert.deepEqual([caption.scale.x, caption.scale.y], [ICON_SCALE, ICON_SCALE]);
        assert.deepEqual([text.scale.x, text.scale.y], [VALUE_SCALE, VALUE_SCALE]);
        assert.equal(captionLabel.overflow, FakeLabel.Overflow.NONE, '量文本必须先把盒子切成 NONE');
    }

    // 「这一对以格心为中心」的另一种说法：数字越长，图标越往左让位，而数值**左缘**始终贴着图标。
    // 位数变化时数值中心相对格心恒定在 `(图标宽 + 间距) / 2`。
    const oneDigit = renderCondition(9.5, '9');
    const fiveDigits = renderCondition(47.5, '12000');
    assert.ok(oneDigit.iconLeft > fiveDigits.iconLeft, '位数变多 ⇒ 图标往左让位');
    assert.ok(Math.abs((oneDigit.valueLeft + oneDigit.valueRight) / 2 - (100 + (iconWidth + GAP) / 2)) < 1e-9);
    assert.ok(Math.abs((fiveDigits.valueLeft + fiveDigits.valueRight) / 2 - (oneDigit.valueLeft + oneDigit.valueRight) / 2) < 1e-9,
        '数值中心与位数无关');

    // 引擎还没量过的那一帧：读到的还是 prefab 出厂宽 92 ⇒ 按**位数**估宽（3 位 ⇒ 28.5，
    // 真值 3×17×0.556 = 28.36，差 0.15px）。把 92 当成真实文本宽会把图标推到格子外面去。
    const stubFrame = renderCondition(92, '399');
    const measuredFrame = renderCondition(28.5, '399');
    assert.ok(Math.abs(stubFrame.iconLeft - measuredFrame.iconLeft) < 1e-9,
        '出厂宽必须按「还没量过」处理、按位数估，而不是当成真实文本宽');

    // 每秒一次的 `setMapPosition`（地图滑动 / 刷新）之后口径必须一致，否则这一对会「归位」到旧坐标。
    const valueWidth = 28.5 * VALUE_SCALE;
    view.render({ site: null, icon: null, isCondition: true, conditionIcon: silverIcon,
        conditionTextColor: tint, caption: '399', tint, badge: '', interactive: false });
    view.setMapPosition(300, 400, 0);
    const iconRight = caption.position.x + iconWidth / 2;
    const valueLeft = text.position.x - valueWidth / 2;
    assert.ok(Math.abs(valueLeft - iconRight - GAP) < 1e-9, `滑动后间距仍是 ${GAP}px`);
    assert.ok(Math.abs((caption.position.x - iconWidth / 2 + text.position.x + valueWidth / 2) / 2 - 300) < 1e-9,
        '滑动后仍以新格心为中心');
    assert.deepEqual([caption.position.y, text.position.y], [400, 400]);
});

/**
 * 回归：切 tab 销毁页面时，站点节点上的 `cc.Button` 排在 `TerritoryStationView` **之前**
 * 被引擎 `_destruct()`（prefab `_components` 数组序：UITransform → Sprite → cc.Button → 本脚本），
 * 于是 `Button.node` 已被置 `null`。此时 `onDestroy` 里若再 `button.node.off(...)` 就会抛
 * `Cannot read properties of null (reading 'off')`，异常打断组件销毁循环还会连带刷
 * 「destroy an object twice or more」。这里按引擎的销毁序复现并断言不抛。
 */
test('station survives the engine destroy order where cc.Button is destructed before the view', () => {
    const View = loadStationView();
    const view = new View();
    const root = new FakeNode('TerritoryStation');
    const icon = attach(new FakeNode('Icon'), root, 0, 0);
    const caption = attach(new FakeNode('CaptionBg'), root, 0, 52);
    const text = attach(new FakeNode('CaptionLabel'), root, 0, 52);
    const badge = attach(new FakeNode('BadgeLabel'), root, 35, 35);
    const level = createLevelBubble(root);
    const chest = createChestBubble(root);
    const button = new FakeButton();
    button.node = root;
    const iconSprite = new FakeSprite();
    iconSprite.node = icon;
    const captionSprite = new FakeSprite();
    captionSprite.node = caption;
    const captionLabel = new FakeLabel();
    captionLabel.node = text;
    const badgeLabel = new FakeLabel();
    badgeLabel.node = badge;
    Object.assign(view, {
        node: root, button, iconSprite, captionSprite, captionLabel, badgeLabel,
        iconTransform: icon.uiTransform,
        captionIconTransform: caption.uiTransform,
        captionTextTransform: text.uiTransform,
        levelBubbleNode: level.node,
        levelBubbleTransform: level.transform,
        levelBubbleSprite: level.sprite,
        levelBubbleButton: level.button,
        levelBubbleAvatarFrameSprite: level.avatarFrameSprite,
        levelBubbleIconSprite: level.iconSprite,
        levelBubbleIconTransform: level.iconTransform,
        levelBubbleLevelBadgeSprite: level.levelBadgeSprite,
        levelBubbleLevelLabel: level.levelLabel,
    });
    bindChestBubble(view, chest);
    view.onLoad();

    const layers: StationLayers = {
        icon: new FakeNode('StationIconLayer'),
        caption: new FakeNode('StationCaptionLayer'),
        text: new FakeNode('StationTextLayer'),
        badge: new FakeNode('StationBadgeLayer'),
        hit: new FakeNode('StationHitLayer'),
    };
    view.initialize(layers);
    assert.equal(root.listenerCount(FakeButton.EventType.CLICK), 1);

    // 引擎销毁序：先跑 cc.Button 的 _destruct()，Component.node 被重置为 null。
    button.node = null;

    assert.doesNotThrow(() => view.onDestroy());
    for (const node of [icon, caption, text, badge]) {
        assert.equal(node.destroyCount, 0, 'shared-layer visuals are destroyed with the page, not by the station');
    }
});
