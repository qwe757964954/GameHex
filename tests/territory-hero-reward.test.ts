import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { loadTsModule } from './helpers/cc-sandbox';
import * as TerritoryHeroRewardSource from '../assets/script/app/territory/view/TerritoryHeroReward';
import {
    TERRITORY_HERO_BADGE_FADE_SECONDS,
    TERRITORY_HERO_BADGE_GROW_SECONDS,
    TERRITORY_HERO_BADGE_HOLD_SECONDS,
    TERRITORY_HERO_BADGE_TOTAL_SECONDS,
    TERRITORY_HERO_FLIGHT_MAX_COUNT,
    TERRITORY_HERO_FLIGHT_MIN_COUNT,
    TERRITORY_HERO_FLIGHT_SECONDS,
    TERRITORY_HERO_FLIGHT_STAGGER,
    collectTerritoryHeroRewards,
    detectTerritoryHeroBadges,
    isTerritoryHeroRewardResId,
    sortTerritoryHeroBadges,
    territoryHeroBadgeFrame,
    territoryHeroFlightArriveAt,
    territoryHeroFlightCountOf,
    territoryHeroFlightFx,
    territoryHeroFlightTotalSeconds,
    writeTerritoryHeroFlightFx,
    type ITerritoryHeroBadgeItem,
    type ITerritoryHeroUpgradeState,
} from '../assets/script/app/territory/view/TerritoryHeroReward';

const PAGE = 'assets/script/app/main/MainTerritoryMap.ts';
const VIEW = 'assets/script/app/territory/view/TerritoryMapView.ts';
const FLIGHT = 'assets/script/app/territory/view/TerritoryHeroFlight.ts';
const BADGE = 'assets/script/app/main/HeroFragmentBadge.ts';
const TAB = 'assets/script/app/common/TabButton.ts';
const SOURCE = 'assets/script/app/bootstrap/main/TerritoryHeroProgressSource.ts';
const COMPOSITION = 'assets/script/app/bootstrap/main/MainPageComposition.ts';
const MODEL = 'assets/script/app/territory/view/TerritoryHeroReward.ts';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉块注释与行注释，只留真代码 —— 防止「注释里写了就算接线」的假绿。 */
const body = (path: string): string => src(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

// ============================================================
// 需求 ①：判据「只改碎片经验」
// ============================================================

test('碎片/经验类 = 非钱包类：7/9 仍归顶部资源栏，其余一律改道英雄按钮', () => {
    assert.equal(isTerritoryHeroRewardResId(7), false, '银币仍飞资源栏');
    assert.equal(isTerritoryHeroRewardResId(9), false, '体力仍飞资源栏');
    assert.equal(isTerritoryHeroRewardResId('7'), false);
    for (const id of [10010, 16000, 16003, 18003, 19101, 19350]) {
        assert.equal(isTerritoryHeroRewardResId(id), true, `resId ${id} 属于碎片/经验类`);
    }
    for (const bad of [0, -1, NaN, Infinity, -Infinity, '', 'abc', null, undefined]) {
        assert.equal(isTerritoryHeroRewardResId(bad), false, `脏值 ${String(bad)} 不算`);
    }
    // 判据真源是「是不是钱包类」，不是硬编码 18xxx / 16xxx 白名单
    // （固定格还有 10010 卷轴、19xxx 专属道具，它们同样堆在屏幕顶部中央）。
    assert.match(body(MODEL), /isTerritoryWalletResId/, '不许另抄一份 7/9 字面量');
});

test('从一批奖励里只挑非钱包类，保序并丢掉脏值', () => {
    const picked = collectTerritoryHeroRewards([
        { resId: 7, amount: 100 },
        { resId: 18003, amount: 3 },
        { resId: 9, amount: 5 },
        { resId: 16000, amount: 20 },
        { resId: 19350, amount: 0 },
        { resId: NaN, amount: 1 },
    ]);
    assert.deepEqual(picked.map((item) => item.resId), [18003, 16000]);
});

// ============================================================
// 需求 ②：随机格飞行曲线
// ============================================================

test('飞行曲线：错峰起手、进度单调、端点收工、非法值一律 null', () => {
    const count = 4;
    assert.equal(territoryHeroFlightFx(-1, 0, count), null);
    assert.equal(territoryHeroFlightFx(NaN, 0, count), null);
    assert.equal(territoryHeroFlightFx(0, 1, count), null, '第 1 枚还没到错峰时刻');
    assert.equal(territoryHeroFlightFx(0, 0, count)?.progress, 0);
    assert.equal(territoryHeroFlightFx(0, count, count), null, '越界 index');

    let last = -1;
    for (let t = 0; t < TERRITORY_HERO_FLIGHT_SECONDS; t += 0.01) {
        const fx = territoryHeroFlightFx(t, 0, count);
        assert.ok(fx, `${t}s 这一帧不该消失`);
        assert.ok(fx.progress > last, 'easeOutQuad 进度必须单调增');
        assert.ok(fx.progress >= 0 && fx.progress <= 1);
        assert.ok(fx.scale >= 0.7 && fx.scale <= 1);
        assert.ok(fx.opacity >= 0 && fx.opacity <= 1);
        assert.ok(fx.arcRatio > 0);
        last = fx.progress;
    }
    assert.equal(territoryHeroFlightFx(TERRITORY_HERO_FLIGHT_SECONDS, 0, count), null);
    assert.equal(territoryHeroFlightFx(TERRITORY_HERO_FLIGHT_STAGGER, 1, count)?.progress, 0,
        '第 1 枚在它自己的错峰时刻刚起手');
});

test('落地时刻与总时长对齐：最后一枚落地即整批收工（按显式时刻，不看 fx 变 null）', () => {
    const count = 4;
    assert.equal(territoryHeroFlightTotalSeconds(count), territoryHeroFlightArriveAt(count - 1, count));
    assert.ok(territoryHeroFlightArriveAt(1, count) > territoryHeroFlightArriveAt(0, count));
    assert.equal(TERRITORY_HERO_FLIGHT_MIN_COUNT, 2);
    assert.equal(territoryHeroFlightCountOf(1), TERRITORY_HERO_FLIGHT_MIN_COUNT, '一格只有一种经验也别只飞孤零零一枚');
    assert.equal(territoryHeroFlightCountOf(4), TERRITORY_HERO_FLIGHT_MAX_COUNT);
    assert.equal(territoryHeroFlightCountOf(100), TERRITORY_HERO_FLIGHT_MAX_COUNT, '钳到上限');
    assert.equal(territoryHeroFlightCountOf(NaN), TERRITORY_HERO_FLIGHT_MIN_COUNT);
});

test('飞行帧零分配入口：与带返回值的版本逐字段相等，并原地覆盖同一个 sink', () => {
    const sink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    let written = 0;
    for (let index = 0; index < 6; index += 1) {
        for (let t = 0; t <= 0.75; t += 0.02) {
            const expected = territoryHeroFlightFx(t, index, 6);
            assert.equal(writeTerritoryHeroFlightFx(t, index, 6, sink), expected !== null,
                `${t}s / 第 ${index} 枚的「有没有画面」必须与分配版一致`);
            if (!expected) continue;
            written += 1;
            assert.equal(sink.progress, expected.progress);
            assert.equal(sink.arcRatio, expected.arcRatio);
            assert.equal(sink.scale, expected.scale);
            assert.equal(sink.opacity, expected.opacity);
        }
    }
    assert.ok(written > 0, '样本必须真的覆盖到有画面的帧');
});

// ============================================================
// 需求 ③：进度条从当前比例长满 → 整个 UI 消失
// ============================================================

test('进度条从当前 owned/need 起长到 100%，停一下再淡出到消失', () => {
    const from = 0.6;
    assert.equal(territoryHeroBadgeFrame(from, 0)?.progress, from, '起点是真实进度，不是 0');
    let last = from - 1e-9;
    for (let t = 0; t < TERRITORY_HERO_BADGE_GROW_SECONDS; t += 0.02) {
        const fx = territoryHeroBadgeFrame(from, t);
        assert.ok(fx);
        assert.ok(fx.progress >= last, '进度不许回退');
        assert.equal(fx.opacity, 1, '增长段不淡出');
        last = fx.progress;
    }
    assert.equal(territoryHeroBadgeFrame(from, TERRITORY_HERO_BADGE_GROW_SECONDS)?.progress, 1);
    const holdAt = TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_HOLD_SECONDS / 2;
    assert.equal(territoryHeroBadgeFrame(from, holdAt)?.progress, 1);
    assert.equal(territoryHeroBadgeFrame(from, holdAt)?.opacity, 1);
    const fading = territoryHeroBadgeFrame(
        from, TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_HOLD_SECONDS
        + TERRITORY_HERO_BADGE_FADE_SECONDS / 2);
    assert.ok(fading && fading.opacity > 0 && fading.opacity < 1, '尾段线性淡出');
    assert.equal(fading?.progress, 1, '淡出时进度保持满');
    assert.equal(territoryHeroBadgeFrame(from, TERRITORY_HERO_BADGE_TOTAL_SECONDS), null,
        '播完 = 整个 UI 消失（队列该出下一个）');
});

test('进度条：脏 from 钳到 [0,1]，非法 elapsed 一律 null', () => {
    assert.equal(territoryHeroBadgeFrame(NaN, 0)?.progress, 0);
    assert.equal(territoryHeroBadgeFrame(-3, 0)?.progress, 0);
    assert.equal(territoryHeroBadgeFrame(5, 0)?.progress, 1, '已满是 1 时演「保持满 → 消失」');
    assert.equal(territoryHeroBadgeFrame(1, 0)?.progress, 1);
    assert.equal(territoryHeroBadgeFrame(0.5, -1), null);
    assert.equal(territoryHeroBadgeFrame(0.5, NaN), null);
});

test('入队口径：本次新达成必播；本来就够、这次又掉了它的碎片也再演一遍（满了定格）', () => {
    const base = {
        priority: 0, cardOwned: 6, cardNeed: 10, iconResId: 18003, touched: false,
        canUpgradeBefore: false, canUpgradeAfter: true, maxedOrUnconfigured: false,
    };
    const states: ITerritoryHeroUpgradeState[] = [
        { ...base, cardId: 'A' },
        // 领奖前就够、这次又掉了它的碎片 ⇒ 要再演一次（2026-12-07 口径；经验不触发）
        { ...base, cardId: 'B', cardOwned: 10, canUpgradeBefore: true, touched: true },
        // 领奖前就够、这次奖励跟它没关系 ⇒ 不播，否则一格碎片会连播一堆老卡
        { ...base, cardId: 'C', cardOwned: 10, canUpgradeBefore: true },
        { ...base, cardId: 'D', canUpgradeAfter: false },   // 本次没凑齐 ⇒ 不播
        { ...base, cardId: 'E', maxedOrUnconfigured: true, touched: true }, // 满级 / 没配 ⇒ 不播
        { ...base, cardId: 'F', priority: -1, cardOwned: 9, cardNeed: 10 },
    ];
    const items = detectTerritoryHeroBadges(states);
    assert.deepEqual(items.map((item) => item.cardId), ['F', 'A', 'B'], '按 priority 排好');
    assert.equal(items[0].from, 0.9, '进度起点 = 9/10');
    assert.equal(items[1].from, 0.6, '进度起点 = 6/10');
    assert.equal(items[2].from, 1, '碎片早就够 ⇒ 起点就是满格，没有进度变化动画');
    assert.equal(items[1].iconResId, 18003);
    assert.deepEqual(detectTerritoryHeroBadges([]), []);
    assert.equal(detectTerritoryHeroBadges([{ ...base, cardId: 'G', cardNeed: 0 }])[0].from, 1,
        'need 为 0 时直接从满开始');
});

test('多英雄按优先级逐个排好，同优先级按 cardId 兜底，不改入参', () => {
    const items: ITerritoryHeroBadgeItem[] = [
        { cardId: 'B', priority: 2, from: 0, iconResId: 0 },
        { cardId: 'Z', priority: 1, from: 0, iconResId: 0 },
        { cardId: 'A', priority: 1, from: 0, iconResId: 0 },
    ];
    assert.deepEqual(sortTerritoryHeroBadges(items).map((item) => item.cardId), ['A', 'Z', 'B']);
    assert.deepEqual(items.map((item) => item.cardId), ['B', 'Z', 'A'], 'slice().sort 不改入参');
});

// ============================================================
// 接线守卫：三条需求都真的接进运行时，而不是只写在注释里
// ============================================================

test('① 随机格领奖表现：统一地图喷发，非钱包类补飞英雄按钮并让按钮抖', () => {
    const page = body(PAGE);
    assert.match(page, /this\.mapView\.playResourceGain\(cellId, gains, \{ frame: readoutFrame, amount \}\)/,
        '奖励统一在地图上喷发并合成读数，钱包类不再单独飞资源栏');
    assert.match(page, /isTerritoryHeroRewardResId\(entry\.resId\)/, '只挑非钱包类补飞英雄按钮');
    assert.match(page, /this\.mapView\.mountRewardFxLayer\(this\.rewardFxRoot\(\)\)/,
        '飞行图标挂在 MainRoot 顶层，跨到底栏也不会被页面节点盖住');
    assert.match(page, /this\.mapView\.setHeroRewardTargetWorld\(this\.heroTabWorldPositionOf\(heroButton\)\)/,
        '非钱包类落点 = 英雄按钮');
    assert.match(page, /this\.mapView\.setHeroRewardLandedHandler\(/, '落地回调必须登记');
    assert.match(page, /heroButton\?\.isValid\) heroButton\.playHitFeedback\(\)/,
        '非钱包类落地触发按钮受击抖动');
    assert.match(page, /this\.mapView\.playHeroRewardFlight\(cellId, heroEntries\)/,
        '喷发之后再补一段飞向英雄按钮的动画');
    assert.doesNotMatch(page, /setRewardCatchWorldPoint|slotWorldPositionOf|bar\.playGainFeedback/,
        '旧 ResBar 落点接线已移除，不要再接回去');
    assert.match(page, /hostHudRefs\?\.heroTab/, '底栏页签由 MainTabHost 注入，页面不再爬树');
    assert.match(readFileSync('assets/script/app/main/MainTabHost.ts', 'utf8'),
        /tabType === MainTab\.Hero/, '按 tabType 精确定位，不靠「第 2 个子节点」');
});

test('① 英雄按钮抖动复用 core 真源，不建 tween、不另抄曲线', () => {
    const tab = body(TAB);
    assert.match(tab, /spawnShakeScaleX\(/, '先 Y 后 X 的 X 段');
    assert.match(tab, /spawnShakeScaleY\(/, '先 Y 后 X 的 Y 段');
    assert.match(tab, /BUILDING_SHAKE_STRETCH/, '建筑生成 120% 档，与领地同一条脉冲');
    assert.match(tab, /SPAWN_SHAKE_TOTAL_SECONDS/, '播完显式停表');
    assert.doesNotMatch(tab, /tween\(/, '池化共用件不许挂 tween');
});

test('② 随机格：补一段飞行，但绝不替换原有喷发 + 合成读数', () => {
    const page = body(PAGE);
    assert.ok(page.includes('this.mapView.playResourceGain(cellId, gains, { frame: readoutFrame, amount });'),
        '原有喷发 + 读数必须原样保留');
    assert.match(page, /setHeroRewardTargetWorld\(/, '先登记英雄按钮终点');
    assert.match(page, /playHeroRewardFlight\(cellId, heroEntries\)/, '再补一段飞行');
    assert.match(page, /isTerritoryHeroRewardResId\(entry\.resId\)/, '只挑非钱包类，7/9 不重复飞');
    const view = body(VIEW);
    assert.match(view, /this\.stepHeroFlights\(dt\);/, '飞行挂进 update 逐帧推进');
    assert.match(view, /this\.resetHeroFlights\(\);/, '换章要收掉在飞的图标');
    assert.match(view, /convertToNodeSpaceAR\(world/, '世界坐标换算留在视图');
});

test('② 飞行视图：prefab 预挂节点 + 纯函数时间轴 + 池化，逐帧零分配', () => {
    const flight = body(FLIGHT);
    assert.match(flight, /@ccclass\('TerritoryHeroFlight'\)/, '改成挂在 prefab 根上的 Component');
    assert.match(flight, /@property\(\{ type: \[Sprite\]/, '8 枚槽位由 prefab 预挂、Inspector 可调');
    assert.doesNotMatch(flight, /new Node\(/, '节点不再由代码创建');
    assert.doesNotMatch(flight, /\.addComponent\(/, '组件不再由代码拼');
    assert.match(flight, /bindIcons\(\)/, 'play 入口绑定 prefab 预挂的 Sprite / UIOpacity');
    assert.match(flight, /writeTerritoryHeroFlightFx\(/, '曲线取 model 真源（零分配 sink 入口）');
    assert.match(flight, /territoryHeroFlightArriveAt\(/, '按显式到达时刻判落地');
    assert.doesNotMatch(flight, /lerp\(/, '贝塞尔展开成多项式，不再逐枚 4 次 lerp');
    assert.match(flight, /this\.landed = true/, '本批只通知一次，别把按钮连抖 8 次');
    assert.doesNotMatch(flight, /tween\(/, '池化节点不挂 tween');
});

test('② 飞行视图行为：读 prefab 预挂的 8 套槽位，起跳几何、收工与复用都对', () => {
    class FakeNode {
        name: string;
        active = true;
        isValid = true;
        layer = 1;
        children: FakeNode[] = [];
        parent: FakeNode | null = null;
        position = { x: 0, y: 0, z: 0 };
        scale = { x: 1, y: 1, z: 1 };
        private readonly components = new Map<Function, any>();
        constructor(name = '') { this.name = name; }
        setParent(parent: FakeNode) { this.parent = parent; parent.children.push(this); }
        addComponent(Ctor: new () => any) {
            const component = new Ctor();
            component.node = this;
            this.components.set(Ctor, component);
            return component;
        }
        getComponent(Ctor: Function) { return this.components.get(Ctor) ?? null; }
        setPosition(x: number, y: number, z: number) { this.position = { x, y, z }; }
        setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; }
    }
    class FakeSprite {
        static SizeMode = { CUSTOM: 0, RAW: 2 };
        node!: FakeNode;
        spriteFrame: unknown = null;
    }
    class FakeUIOpacity { node!: FakeNode; opacity = 255; }
    class FakeComponent { node!: FakeNode; }

    const loaded = loadTsModule<{ TerritoryHeroFlight: new () => any }>(FLIGHT, {
        modules: {
            cc: {
                _decorator: { ccclass: () => (value: any) => value, property: () => () => undefined },
                Component: FakeComponent,
                Sprite: FakeSprite,
                UIOpacity: FakeUIOpacity,
            },
            '/TerritoryHeroReward': TerritoryHeroRewardSource,
        },
    });
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整：任何兜底都等于在测空气');

    // 模拟 prefab：根 + 8 个槽位（Sprite + UIOpacity 预挂，顺序即飞行序）。
    const root = new FakeNode('TerritoryHeroFlight');
    root.active = false;
    const icons: FakeSprite[] = [];
    for (let index = 0; index < TERRITORY_HERO_FLIGHT_MAX_COUNT; index += 1) {
        const slot = new FakeNode(`HeroRewardFlightSlot_${index}`);
        slot.setParent(root);
        slot.active = false;
        icons.push(slot.addComponent(FakeSprite));
        slot.addComponent(FakeUIOpacity);
    }
    const flight = new loaded.exports.TerritoryHeroFlight();
    flight.node = root;
    flight.icons = icons;
    const slotNodes = (): FakeNode[] => root.children;
    assert.equal(slotNodes().length, TERRITORY_HERO_FLIGHT_MAX_COUNT, 'prefab 预挂满批槽位，运行时不建节点');

    let landed = 0;
    const entries = [{ frame: 'a' }, { frame: 'b' }];
    assert.equal(flight.play({ x: 100, y: 50 }, { x: 300, y: -400 }, entries, () => { landed += 1; }), true);
    assert.equal(flight.node.active, true);

    const first = slotNodes()[0];
    assert.equal(first.position.x, 100 - 6, '第 0 枚左偏 6px');
    assert.equal(first.position.y, 50 + 16, '起点再抬 16px');
    assert.equal(first.scale.x, 0.7, '出场 0.7 倍');
    assert.equal(first.getComponent(FakeUIOpacity).opacity, 255);
    assert.equal(slotNodes()[1].active, false, '第 1 枚还在错峰窗口里');
    assert.equal(slotNodes()[4].active, false, '2 种奖励只飞 4 枚，后 4 槽一律收起');
    assert.equal(slotNodes()[4].getComponent(FakeSprite).spriteFrame, null);

    let steps = 0;
    while (flight.step(1 / 60) && steps < 300) steps += 1;
    assert.ok(steps < 300, '1/60 步进必须在 5s 内收工');
    assert.equal(landed, 1, '整批只通知一次落地');
    assert.equal(flight.node.active, false);
    assert.ok(slotNodes().every((slot) => !slot.active), '收工后不许留残影');

    // 下一批更小：多出来的槽位要收起并清图，别把上一批的图标传出池。
    assert.equal(flight.play({ x: 0, y: 0 }, { x: 100, y: 100 }, [{ frame: 'a' }], null), true);
    assert.equal(slotNodes()[2].active, false);
    assert.equal(slotNodes()[2].getComponent(FakeSprite).spriteFrame, null);

    // 下一批更大：8 枚直接用满（prefab 已备好，不再建节点）。
    const many = Array.from({ length: TERRITORY_HERO_FLIGHT_MAX_COUNT }, (_, index) => ({ frame: `f${index}` }));
    flight.play({ x: 0, y: 0 }, { x: 100, y: 100 }, many, null);
    assert.equal(slotNodes().length, TERRITORY_HERO_FLIGHT_MAX_COUNT);
});

test('② 飞行 prefab：根 inactive + 8 个槽位预挂 Sprite / UIOpacity，脚本字段绑定满批', () => {
    const data = JSON.parse(src('assets/resources/ui/territory/TerritoryHeroFlight.prefab'));
    const rootIndex = data.findIndex((entry: any) => entry?.__type__ === 'cc.Node' && entry._parent === null);
    assert.ok(rootIndex >= 0, 'prefab 里找不到根节点');
    const root = data[rootIndex];
    assert.equal(root._name, 'TerritoryHeroFlight');
    assert.equal(root._active, false, '池化实例初始收起');

    const componentsOf = (node: any): any[] =>
        (node._components ?? []).map((ref: { __id__: number }) => data[ref.__id__]);
    const children = (root._children ?? []).map((ref: { __id__: number }) => data[ref.__id__]);
    assert.equal(children.length, TERRITORY_HERO_FLIGHT_MAX_COUNT, '按满批预挂 8 套槽位');
    for (const child of children) {
        const components = componentsOf(child);
        const sprite = components.find((comp) => comp.__type__ === 'cc.Sprite');
        const transform = components.find((comp) => comp.__type__ === 'cc.UITransform');
        assert.ok(sprite, `${child._name} 缺 cc.Sprite`);
        assert.ok(components.some((comp) => comp.__type__ === 'cc.UIOpacity'), `${child._name} 缺 cc.UIOpacity`);
        assert.equal(sprite._sizeMode, 0, 'CUSTOM：尺寸由 UITransform 定');
        assert.equal(sprite._isTrimmedMode, false, 'CUSTOM 尺寸必须关裁剪');
        assert.equal(sprite._spriteFrame, null, '图由 play() 注入');
        assert.equal(transform._contentSize.width, 56);
        assert.equal(transform._contentSize.height, 56);
    }

    const script = componentsOf(root).find((comp) => !String(comp.__type__).startsWith('cc.'));
    assert.ok(script, '根上必须挂 TerritoryHeroFlight 组件');
    assert.equal((script.icons ?? []).length, TERRITORY_HERO_FLIGHT_MAX_COUNT, 'icons 绑定满批 8 个 Sprite');
    for (const ref of script.icons) {
        assert.equal(data[ref.__id__].__type__, 'cc.Sprite', 'icons 必须指向 Sprite 组件');
    }
});

test('② 页面 prefab 已把 heroFlightPrefab 绑到实际飞行 prefab（uuid 与 meta 一致）', () => {
    const meta = JSON.parse(src('assets/resources/ui/territory/TerritoryHeroFlight.prefab.meta'));
    const page = JSON.parse(src('assets/resources/ui/main/MainTerritoryMap.prefab'));
    const owner = page.find((entry: any) => entry && entry.heroFlightPrefab);
    assert.ok(owner, 'MainTerritoryMap 里的 TerritoryMapView 必须绑 heroFlightPrefab');
    assert.equal(owner.heroFlightPrefab.__uuid__, meta.uuid, '绑定的 uuid 必须与飞行 prefab 的 meta 一致');
    assert.equal(owner.heroFlightPrefab.__expectedType__, 'cc.Prefab');
});

test('③ 页面：任何来源的领奖都查一次新达成，且纯表现不接管结算', () => {
    const page = body(PAGE);
    assert.match(page, /void this\.playHeroBadges\(rewards\);/, 'presentRewards 统一触发');
    const trigger = page.indexOf('void this.playHeroBadges(rewards);');
    assert.ok(trigger >= 0 && trigger < page.indexOf('if (presentation?.popup === true)'),
        '必须排在所有分流之前：随机格 / 固定格 / 银币宝箱 / 挂机弹窗都要覆盖');
    const fn = page.slice(page.indexOf('private async playHeroBadges('), page.indexOf('private async ensureHeroBadge('));
    assert.match(fn, /if \(!this\.isValid \|\| !items\.length\) return;/, 'await 之后判失效');
    assert.match(fn, /if \(!this\.isValid\) return;/, '第二次 await 之后还要判失效');
    assert.doesNotMatch(fn, /settleRewards|FW\.ShowReward|onDone/,
        '徽标是纯表现，绝不挂奖励结算');
    assert.match(page, /this\.heroBadge\?\.step\(step\);/, '徽标由页面 update 驱动');
    assert.match(page, /this\.heroBadge\?\.dispose\(\);/, '页面销毁要手动收底栏节点');
});

test('③ 徽标视图：串行队列 + 排在七格之上 + 不用 cc.ProgressBar', () => {
    const badge = body(BADGE);
    assert.match(badge, /sortTerritoryHeroBadges\(items\)/, '多英雄按优先级排队');
    assert.match(badge, /territoryHeroBadgeFrame\(/, '进度走 model 时间轴');
    assert.match(badge, /if \(!this\.current\) return;/, '一次只演一个英雄');
    assert.match(badge, /setSiblingIndex\(/, '必须压在底栏七格按钮之上');
    assert.doesNotMatch(badge, /ProgressBar|tween\(/, '按宽度重画，不用 ProgressBar / tween');
});

test('③ 数据源：组合层注入、预测叠加判可升级，不反向读两次背包', () => {
    const composition = body(COMPOSITION);
    assert.match(composition, /setHeroProgressSource\(new TerritoryHeroProgressSource\(\)\)/,
        '由 bootstrap 注入，领地页不反向 import app/card');
    const source = body(SOURCE);
    assert.match(source, /detectTerritoryHeroBadges\(states\)/, '判定用 model 纯函数');
    assert.match(source, /evaluateUpgrade\(table, entry\.card\.id, entry\.level, afterCounter\)/,
        'after 用「当前背包 + 本次增量」预测');
    assert.match(source, /createItemCounter\(\)/, '背包计数真源');
    assert.match(source, /sortLineupCards\(/, '排序复用卡库唯一真源');
    // 「这次喂到它身上没有」：只认碎片专属 id（2026-12-07 追加口径：种族经验不触发）。
    assert.match(source, /deltas\.has\(fragmentId\)/, '碎片命中');
    assert.doesNotMatch(source, /deltas\.has\((armyExpId|generalExpId)\)/,
        '种族经验（兵种 / 通用）不参与触发 —— 经验通用，一批会连播一堆卡');
    assert.doesNotMatch(source, /armyExpItemId|generalExpItemId/,
        '数据源不再读经验 id 做触发判断');
    assert.match(source, /touched: entry\.touched/, '判定摘要要把 touched 带过去');
    assert.doesNotMatch(source, /settleRewards|showRewards/, '数据源不碰发奖');
});
