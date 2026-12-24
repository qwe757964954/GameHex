/**
 * 2026-11-22 用户口径修正：**只有卡牌可以升级（碎片 + 经验都满）才展示碎片与进度**，
 * 11-20 加的「本次进度涨了一截就播」回落通道实机变成「每次领奖都弹一个 26%」，已整条撤掉。
 *
 * 本文件锁两件事：
 * ① 触发口径回到 11-10 的 `detectTerritoryHeroBadges`（仅本次新达成，长满 100% + 刷光）；
 * ② 版面（2026-12-23 品质框换新）：整条换成战斗里「点地块翻出来的小卡牌」——
 *    品级方框 113×113 + 碎片图标 98×98 居中当卡面，进度条（88×18）压在方框底部内侧，
 *    卡牌底边贴在底栏「卡牌」图标顶边（`LiftAnchor.y = 0`，旧口径是再上抬 10px）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
    TERRITORY_HERO_BADGE_FADE_SECONDS,
    TERRITORY_HERO_BADGE_GROW_SECONDS,
    TERRITORY_HERO_BADGE_HOLD_SECONDS,
    TERRITORY_HERO_BADGE_SHINE_SECONDS,
    TERRITORY_HERO_BADGE_TOTAL_SECONDS,
    detectTerritoryHeroBadges,
    territoryHeroBadgeFrame,
    territoryHeroBadgeFrameName,
    territoryHeroBadgeShineFrame,
    type ITerritoryHeroUpgradeState,
} from '../assets/script/app/territory/view/TerritoryHeroReward';

const MODEL = 'assets/script/app/territory/view/TerritoryHeroReward.ts';
const VIEW = 'assets/script/app/main/HeroFragmentBadge.ts';
const SOURCE = 'assets/script/app/bootstrap/main/TerritoryHeroProgressSource.ts';
const PREFAB = 'assets/resources/ui/main/HeroFragmentBadge.prefab';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉块 / 行注释，只留真代码 —— 防止「注释里写了就算接线」的假绿。 */
const body = (path: string): string => src(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

interface IPrefabObject {
    readonly __type__?: string;
    readonly _name?: string;
    readonly _string?: string;
    readonly _overflow?: number;
    readonly _isSystemFontUsed?: boolean;
    readonly _font?: unknown;
    readonly _fontSize?: number;
    readonly _lpos?: { readonly x: number; readonly y: number; readonly z: number };
    readonly _contentSize?: { readonly width: number; readonly height: number };
    readonly node?: { readonly __id__: number };
    readonly _parent?: { readonly __id__: number };
    readonly _children?: readonly { readonly __id__: number }[];
    readonly _components?: readonly { readonly __id__: number }[];
    readonly _prefab?: { readonly __id__: number };
}
const objects = (): IPrefabObject[] => JSON.parse(src(PREFAB)) as IPrefabObject[];
const named = (all: IPrefabObject[], name: string): IPrefabObject => {
    const found = all.find((item) => item._name === name);
    assert.ok(found, `prefab 缺节点 ${name}`);
    return found;
};
/** 节点对应的 cc.UITransform 组件对象。 */
const transformOf = (all: IPrefabObject[], node: IPrefabObject): IPrefabObject => {
    const ref = (node._components ?? []).find((item) => all[item.__id__]?.__type__ === 'cc.UITransform');
    assert.ok(ref, `${node._name} 缺 UITransform`);
    return all[ref.__id__];
};

// ============================================================
// ① 入队口径：新达成 + 「本来就够、这次又掉了它的碎片」（12-07；经验不触发）
// ============================================================

test('★ 入队：新达成必播；本来够且这次掉了它的碎片再演一次；无关 / 没凑齐 / 满级都不播', () => {
    const base: ITerritoryHeroUpgradeState = {
        cardId: 'A', priority: 0, cardOwned: 6, cardNeed: 10, iconResId: 18003, touched: false,
        canUpgradeBefore: false, canUpgradeAfter: true, maxedOrUnconfigured: false,
    };
    const states: ITerritoryHeroUpgradeState[] = [
        base,
        // 领奖前就够、这次又掉了这张卡的碎片 ⇒ 再演一遍（12-07 口径，满格起步）
        { ...base, cardId: 'B', cardOwned: 10, canUpgradeBefore: true, touched: true },
        // 领奖前就够、这次奖励跟它无关 ⇒ 不播（否则一格碎片会连播一堆老卡）
        { ...base, cardId: 'C', cardOwned: 10, canUpgradeBefore: true },
        { ...base, cardId: 'D', canUpgradeAfter: false },    // 本次没凑齐 ⇒ 不播
        { ...base, cardId: 'E', maxedOrUnconfigured: true, touched: true },// 满级 / 没配 ⇒ 不播
        { ...base, cardId: 'F', priority: -1, cardOwned: 9, cardNeed: 10 },
    ];
    const items = detectTerritoryHeroBadges(states);
    assert.deepEqual(items.map((item) => item.cardId), ['F', 'A', 'B'], '按 priority 排好');
    assert.equal(items[0].from, 0.9);
    assert.equal(items[1].from, 0.6);
    assert.equal(items[2].from, 1, '本来就够 ⇒ 定格满格，没有进度变化动画');
    assert.equal(items[1].iconResId, 18003);
    assert.deepEqual(detectTerritoryHeroBadges([]), []);
});

test('★ 每次领奖都展示是错的：组合层只接 detectTerritoryHeroBadges，回落通道已整条撤掉', () => {
    const source = body(SOURCE);
    assert.match(source, /return detectTerritoryHeroBadges\(states\);/, '判定出口只有这一条');
    assert.doesNotMatch(source, /detectTerritoryHeroBadgeProgress|cardOwnedAfter|expOwnedAfter/,
        '不许再按「本次进度涨了一截」补播');
    const model = body(MODEL);
    assert.doesNotMatch(model, /detectTerritoryHeroBadgeProgress|territoryHeroBadgeProgress|cardOwnedAfter/,
        'model 里也不许留回落通道死代码');
    const view = body(VIEW);
    assert.doesNotMatch(view, /territoryHeroBadgeProgress|item\.to|\.to \?\? 1/,
        '视图不许再按 to 演「没凑满的进度」');
});

test('进度仍从当前 owned/need 长到 100%，不是从 0 起', () => {
    const from = 0.6;
    assert.equal(territoryHeroBadgeFrame(from, 0)?.progress, from);
    let last = from - 1e-9;
    for (let t = 0; t < TERRITORY_HERO_BADGE_GROW_SECONDS; t += 0.02) {
        const fx = territoryHeroBadgeFrame(from, t);
        assert.ok(fx && fx.progress >= last && fx.progress <= 1, '进度单调涨到 1');
        assert.equal(fx.opacity, 1, '增长段不淡出');
        last = fx.progress;
    }
    assert.equal(territoryHeroBadgeFrame(from, TERRITORY_HERO_BADGE_GROW_SECONDS)?.progress, 1);
    assert.equal(territoryHeroBadgeFrame(from, TERRITORY_HERO_BADGE_TOTAL_SECONDS), null);
});

// ============================================================
// ② 满进度刷光
// ============================================================

test('★ 刷光时钟：长满那一刻起扫，扫完即收，时长正好等于 hold + fade', () => {
    assert.equal(TERRITORY_HERO_BADGE_SHINE_SECONDS,
        TERRITORY_HERO_BADGE_HOLD_SECONDS + TERRITORY_HERO_BADGE_FADE_SECONDS);
    assert.equal(TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_SHINE_SECONDS,
        TERRITORY_HERO_BADGE_TOTAL_SECONDS, '刷光不许把整个徽标多留一帧');
    assert.equal(territoryHeroBadgeShineFrame(TERRITORY_HERO_BADGE_GROW_SECONDS - 0.01), null);
    const first = territoryHeroBadgeShineFrame(TERRITORY_HERO_BADGE_GROW_SECONDS);
    assert.ok(first && first.offset === 0 && first.opacity === 0, '从条左端淡入');
    const mid = territoryHeroBadgeShineFrame(
        TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_SHINE_SECONDS / 2);
    assert.ok(mid && Math.abs(mid.offset - 0.5) < 1e-9 && Math.abs(mid.opacity - 1) < 1e-9);
    let last = -1;
    for (let t = TERRITORY_HERO_BADGE_GROW_SECONDS;
        t < TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_SHINE_SECONDS; t += 0.01) {
        const shine = territoryHeroBadgeShineFrame(t);
        assert.ok(shine, `${t}s 刷光帧不该消失`);
        assert.ok(shine.offset >= last, '光带只向右扫');
        assert.ok(shine.opacity >= 0 && shine.opacity <= 1);
        last = shine.offset;
    }
    assert.equal(territoryHeroBadgeShineFrame(TERRITORY_HERO_BADGE_TOTAL_SECONDS), null,
        '浮点边界必须收干净（TOTAL = grow + SHINE，同一表达式）');
    for (const bad of [NaN, Infinity, -Infinity]) assert.equal(territoryHeroBadgeShineFrame(bad), null);
});

test('视图：每场都长满 ⇒ 每场都刷光，白字百分比、不补挂组件、不建 tween', () => {
    const view = body(VIEW);
    assert.match(view, /territoryHeroBadgeShineFrame\(this\.elapsed\)/, '长满后逐帧取刷光帧');
    assert.match(view, /this\.apply\(fx\.progress, fx\.opacity,/, '进度仍走 model 时间轴');
    assert.match(view, /Math\.round\(ratio \* 100\)/, '百分比数字');
    assert.match(view, /this\.percentLabel/);
    // 槽底色后来搬进 `COMMON_THEME_COLORS`（与其它主题色统一），判据改成「引用主题色 + 主题里就是这个值」：
    // 钉字面量的话，一次集中收口就会把这条守卫钉死在一个已经搬走的写法上。
    assert.match(view, /BAR_BG_COLOR = COMMON_THEME_COLORS\.heroBadgeBg/, '深灰槽底：白槽上白字看不见');
    assert.match(readFileSync('assets/script/app/common/CommonTheme.ts', 'utf8'),
        /heroBadgeBg: Object\.freeze\(new Color\(62, 64, 72, 255\)\)/);
    assert.match(view, /this\.barShine\.node/, '刷光走预挂载 BadgeBarShine Sprite，不新建节点');
    assert.match(view, /this\.barShineTransform/);
    assert.doesNotMatch(view, /\bGraphics\b/, '徽标进度条已迁 Sprite，不再依赖 Graphics');
    assert.doesNotMatch(view, /addComponent\(/, 'prefab 上已有组件，不许运行时补挂');
    assert.doesNotMatch(view, /ProgressBar|tween\(/, '按宽度缩放九宫格 Sprite，不用 ProgressBar / tween');
});

// ============================================================
// ③ 版面：战斗里那张小卡牌（品级方框 113×113 + 卡面，进度压在方框底部内侧）
// ============================================================

test('★ prefab：卡框 113×113 打底、卡面 98×98 居中，且卡框排在卡面之前', () => {
    const all = objects();
    const root = all[1];
    const card = named(all, 'BadgeCard');
    assert.equal(card._parent?.__id__, 1, '卡框挂在根节点下');
    assert.equal(transformOf(all, card)._contentSize?.width, 113, '与 ZCGameCardReveal 的 Frame 同尺寸');
    assert.equal(transformOf(all, card)._contentSize?.height, 113);
    const types = (card._components ?? []).map((ref) => all[ref.__id__]?.__type__);
    assert.ok(types.includes('cc.Sprite'), '卡框是美术图（Sprite），不是画出来的');

    const icon = named(all, 'BadgeIcon');
    assert.equal(transformOf(all, icon)._contentSize?.width, 98);
    assert.equal(transformOf(all, icon)._contentSize?.height, 98);
    assert.equal(icon._lpos?.x, 0, '卡面水平居中');
    assert.equal(icon._lpos?.y, 0, '卡面在方形框内居中（与战斗那张卡同一条）');

    const children = (root._children ?? []).map((child) => all[child.__id__]?._name);
    assert.ok(children.indexOf('BadgeCard') < children.indexOf('BadgeIcon'),
        '渲染序：卡框在卡面下面');
});

test('★ prefab：进度压在卡框底部内侧 —— 88×18 居中，百分比压在条正中且不出框', () => {
    const all = objects();
    const bar = named(all, 'BadgeBarBg');
    const fill = named(all, 'BadgeBarFill');
    const percent = named(all, 'BadgePercent');
    assert.equal(transformOf(all, bar)._contentSize?.width, 88);
    assert.equal(transformOf(all, bar)._contentSize?.height, 18);
    // 新方框 113×113，边框约 4px，内容区局部 y -52.5 ~ 52.5；进度条贴底内沿居中
    assert.equal(bar._lpos?.x, 0, '条水平居中（旧版靠 x=23 与碎片图并排）');
    assert.equal(bar._lpos?.y, -43.5);
    assert.equal(fill._lpos?.x, bar._lpos?.x, '填充与槽底对齐');
    assert.equal(fill._lpos?.y, bar._lpos?.y);
    assert.equal(percent._lpos?.x, bar._lpos?.x, '百分比与进度条同一中心');
    assert.equal(percent._lpos?.y, bar._lpos?.y);
    const half = 9;
    assert.ok((bar._lpos?.y ?? 0) + half <= -34.5 && (bar._lpos?.y ?? 0) - half >= -52.5,
        '进度条必须整体落在方框内沿里（啃到描边就说明底部内距没量对）');
});

test('★ 位置：卡牌底边贴底栏卡牌图标顶边（LiftAnchor 0），中心再抬自身半高', () => {
    const all = objects();
    const lift = named(all, 'LiftAnchor');
    assert.equal(lift._lpos?.y, 0, '2026-12-08 口径：小卡牌底部与底栏卡牌 icon 平齐，不再上抬 10px');
    const view = body(VIEW);
    assert.match(view, /new Vec3\(0, iconTransform\.height \/ 2, 0\)/,
        '必须取图标顶边，不是猜一个截图高度');
    assert.match(view, /navTransform\.convertToNodeSpaceAR\(iconTop, new Vec3\(\)\)/,
        '顶边也要换回 BottomNav 局部坐标');
    assert.match(view, /top\.y \+ this\.lift \+ this\.rootTransform\.height \/ 2/,
        '卡牌底边 = 图标顶边 + LiftAnchor，中心再抬自身半高');
    assert.doesNotMatch(view, /local\.y \+ this\.lift/, '旧的「中心 + 固定偏移」写法不许留');
});

test('prefab：根节点 = 卡框尺寸，BadgePercent 的 Label 版面，五个节点一个不丢', () => {
    const all = objects();
    const root = all[1];
    assert.equal(root?._name, 'HeroFragmentBadge');
    const rootTransform = transformOf(all, root);
    assert.equal(rootTransform._contentSize?.width, 113);
    assert.equal(rootTransform._contentSize?.height, 113);
    const percent = named(all, 'BadgePercent');
    const index = all.indexOf(percent);
    assert.ok(root._children?.some((child) => child.__id__ === index), '必须挂在根节点下');
    const componentTypes = (percent._components ?? []).map((ref) => all[ref.__id__]?.__type__);
    assert.deepEqual(componentTypes, ['cc.UITransform', 'cc.Label']);
    const label = all[(percent._components ?? [])[1].__id__];
    assert.equal(label?._string, '0%');
    assert.equal(label?._fontSize, 14, '进度条只有 18px 高，字号跟着收');
    assert.equal(label?._lineHeight, 18);
    assert.equal(label?._isSystemFontUsed, true);
    assert.equal(label?._font, null);
    assert.equal(label?._overflow, 0, 'SHRINK 会把字缩虚，用 NONE + 固定字号');
    assert.equal(all[percent._prefab?.__id__ ?? -1]?.__type__, 'cc.PrefabInfo');
    for (const name of ['BadgeCard', 'BadgeIcon', 'BadgeBarBg', 'BadgeBarFill', 'LiftAnchor']) {
        assert.ok(all.some((item) => item._name === name), `${name} 还在`);
    }
});

test('根组件全绑定：prefab 根挂 HeroFragmentBadge，@property 引用指向真实节点；视图不再按名字软取', () => {
    const all = objects();
    const root = all[1];
    const componentsOf = (node: IPrefabObject): IPrefabObject[] =>
        (node._components ?? []).map((ref) => all[ref.__id__]);
    const componentOf = (nodeName: string, type: string): IPrefabObject => {
        const found = componentsOf(named(all, nodeName)).find((item) => item.__type__ === type);
        assert.ok(found, `${nodeName} 缺 ${type}`);
        return found;
    };
    const script = componentsOf(root).find((item) => !String(item.__type__).startsWith('cc.')) as
        Record<string, any> | undefined;
    assert.ok(script, '根节点必须挂 HeroFragmentBadge 组件');
    assert.equal(script._enabled, true);
    const assertRef = (field: string, target: IPrefabObject, where: string): void => {
        assert.equal(script[field]?.__id__, all.indexOf(target), `${field} 必须绑定 ${where}`);
    };
    assertRef('cardSprite', componentOf('BadgeCard', 'cc.Sprite'), 'BadgeCard Sprite');
    assertRef('iconSprite', componentOf('BadgeIcon', 'cc.Sprite'), 'BadgeIcon Sprite');
    assertRef('barBg', componentOf('BadgeBarBg', 'cc.Sprite'), 'BadgeBarBg Sprite');
    assertRef('barBgTransform', componentOf('BadgeBarBg', 'cc.UITransform'), 'BadgeBarBg UITransform');
    assertRef('barFill', componentOf('BadgeBarFill', 'cc.Sprite'), 'BadgeBarFill Sprite');
    assertRef('barFillTransform', componentOf('BadgeBarFill', 'cc.UITransform'), 'BadgeBarFill UITransform');
    assertRef('barShine', componentOf('BadgeBarShine', 'cc.Sprite'), 'BadgeBarShine Sprite');
    assertRef('barShineTransform', componentOf('BadgeBarShine', 'cc.UITransform'), 'BadgeBarShine UITransform');
    assertRef('percentLabel', componentOf('BadgePercent', 'cc.Label'), 'BadgePercent Label');
    assertRef('liftAnchor', named(all, 'LiftAnchor'), 'LiftAnchor 节点');
    const rootComponent = (type: string): IPrefabObject => {
        const found = componentsOf(root).find((item) => item.__type__ === type);
        assert.ok(found, `根节点缺 ${type}`);
        return found;
    };
    assertRef('rootTransform', rootComponent('cc.UITransform'), '根 UITransform');
    assertRef('rootOpacity', rootComponent('cc.UIOpacity'), '根 UIOpacity');

    const view = body(VIEW);
    assert.doesNotMatch(view, /getChildByName\(/, '节点引用走 @property，不再按名字软取');
    assert.match(view, /if \(art\.card\) this\.cardSprite\.spriteFrame = art\.card/,
        '卡框有图才换，缺图保留 prefab 的默认框（清成透明会剩一张空牌）');
    assert.match(view, /this\.percentLabel\.string = `\$\{Math\.round\(ratio \* 100\)\}%`;/);
});

// ============================================================
// ④ 进度按「节点原点」居中画：Graphics 用的是自己节点的局部坐标
//    （旧版条节点在 x=23 又减半宽 ⇒ 整条视觉上偏 23px，量图对不上就是这里）
// ============================================================

test('★ 视图：一律 left = -width/2，不再有「碎片图 + 条」的水平排版', () => {
    const view = body(VIEW);
    const apply = view.slice(view.indexOf('private apply('));
    const fn = apply.slice(0, apply.indexOf('\n    }'));
    assert.match(fn, /const left = -width \/ 2/);
    assert.match(fn, /this\.barFillTransform\.setContentSize\(filled, this\.barHeight\)/);
    assert.match(fn, /this\.barFill\.node\.setPosition\(left \+ filled \/ 2, this\.barY, 0\)/);
    // 排版 / 占位那套整条退场：卡在横向已经不摆了
    assert.doesNotMatch(view, /iconContentWidth/, '可见内容宽占位只对「并排」有意义');
    assert.doesNotMatch(view, /applyIconLayout|HERO_FRAGMENT_BADGE_ICON_GAP|barNode\.setPosition/,
        '碎片图不再与条并排，不再挪节点');
    assert.doesNotMatch(view, /iconWidth/, '44 槽宽常量跟着退场');
});

test('★ 视图：卡框按品级换图；卡面为空只关卡面（卡框留着），卡框缺图保留默认', () => {
    const view = body(VIEW);
    assert.match(view, /if \(art\.card\) this\.cardSprite\.spriteFrame = art\.card/,
        '卡框有图才换，缺图保留 prefab 的默认框（清成透明会剩一张空牌）');
    assert.match(view, /this\.iconSprite\.node\.active = art\.icon !== null/, '卡面为空 ⇒ 只关 BadgeIcon');
    assert.match(view, /this\.applyArt\(next\.art\)/, '起播时先贴卡面 / 卡框，再写这一帧');
});

// ============================================================
// ⑤ 品级 → 品质框：卡表 1 绿 / 2 蓝 / 3 紫 / 4 金 ↔ 美术 01 金 / 02 紫 / 03 绿 / 04 蓝
// ============================================================

test('★ 模型：品级映射四档齐全、越界 / 缺字段按绿框兜底，四张图真的在包里', () => {
    assert.equal(territoryHeroBadgeFrameName(4), 'common_img_pzk_01', '金');
    assert.equal(territoryHeroBadgeFrameName(3), 'common_img_pzk_02', '紫');
    assert.equal(territoryHeroBadgeFrameName(2), 'common_img_pzk_04', '蓝');
    assert.equal(territoryHeroBadgeFrameName(1), 'common_img_pzk_03', '绿');
    for (const bad of [undefined, 0, -1, 9, NaN]) {
        assert.equal(territoryHeroBadgeFrameName(bad), 'common_img_pzk_03', `${bad} ⇒ 绿框兜底`);
    }
    for (const name of ['common_img_pzk_01', 'common_img_pzk_02', 'common_img_pzk_03', 'common_img_pzk_04']) {
        assert.ok(existsSync(`assets/resources/image/frame/${name}.png`), `${name} 缺失（改映射要同步改图）`);
    }
});

test('★ 接线：组合层把卡牌品级带进 states，detect 原样透传给视图', () => {
    const base: ITerritoryHeroUpgradeState = {
        cardId: 'A', priority: 0, cardOwned: 6, cardNeed: 10, iconResId: 18003, rarity: 3, touched: false,
        canUpgradeBefore: false, canUpgradeAfter: true, maxedOrUnconfigured: false,
    };
    assert.equal(detectTerritoryHeroBadges([base])[0].rarity, 3);
    assert.match(body(SOURCE), /rarity: Number\(entry\.card\.rarity\) \|\| 0/,
        '品级取自 pvpCard.rarity');
    assert.match(body('assets/script/app/main/MainTerritoryMap.ts'),
        /card: this\.heroBadgeCardFrames\.get\(territoryHeroBadgeFrameName\(item\.rarity\)\) \?\? null/,
        '页面按品级取卡框图交给徽标');
    assert.match(body('assets/script/app/main/MainTerritoryMap.ts'),
        /spriteFramePath\(FRAME_ART_ROOT, name\)/,
        '卡框图走统一的 `spriteFramePath` + `FRAME_ART_ROOT`');
});
