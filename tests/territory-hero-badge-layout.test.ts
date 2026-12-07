/**
 * 2026-11-22 用户口径修正：**只有卡牌可以升级（碎片 + 经验都满）才展示碎片与进度**，
 * 11-20 加的「本次进度涨了一截就播」回落通道实机变成「每次领奖都弹一个 26%」，已整条撤掉。
 *
 * 本文件锁两件事：
 * ① 触发口径回到 11-10 的 `detectTerritoryHeroBadges`（仅本次新达成，长满 100% + 刷光）；
 * ② 版面：碎片**可见图案**右缘到进度条左缘 1px（2026-12-04 由 2px 收紧，且按内容宽占位，
 *    不再按 44 节点边界算）、整组摆在底栏「英雄 / 卡牌」按钮图标上方 10px、
 *    白色 `NN%` + 深灰槽 + 满进度刷光。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
    TERRITORY_HERO_BADGE_FADE_SECONDS,
    TERRITORY_HERO_BADGE_GROW_SECONDS,
    TERRITORY_HERO_BADGE_HOLD_SECONDS,
    TERRITORY_HERO_BADGE_SHINE_SECONDS,
    TERRITORY_HERO_BADGE_TOTAL_SECONDS,
    detectTerritoryHeroBadges,
    territoryHeroBadgeFrame,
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
/**
 * 从视图源码读一个**数值常量**。
 * 不 `import` 视图模块：`HeroFragmentBadge` 顶层引用 `COMMON_THEME_COLORS`（`new Color(...)`），
 * 沙盒桩里没有 `Color` 类，import 会让整个夹具加载失败（§踩坑：夹具禁止 import 顶层 new Color 的 view）。
 */
const viewNumber = (name: string): number => {
    const found = body(VIEW).match(new RegExp(`${name}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`));
    assert.ok(found, `HeroFragmentBadge.ts 缺数值常量 ${name}`);
    return Number(found[1]);
};
/** 版面间距的真源（视图导出的 `HERO_FRAGMENT_BADGE_ICON_GAP`）。 */
const ICON_GAP = viewNumber('HERO_FRAGMENT_BADGE_ICON_GAP');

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
    assert.match(view, /this\.barFill\.rect\(/, '刷光复用同一支 Graphics，不新建节点');
    assert.doesNotMatch(view, /addComponent\(/, 'prefab 上已有组件，不许运行时补挂');
    assert.doesNotMatch(view, /ProgressBar|tween\(/, '按宽度重画，不用 ProgressBar / tween');
});

// ============================================================
// ③ 版面：间隔 1px（2026-12-04 由 2px 收紧）+ 图标上方 10px
// ============================================================

test('★ prefab：碎片 icon 与进度条间隔恰好 1px，百分比压在进度条正中央', () => {
    const all = objects();
    const icon = named(all, 'BadgeIcon');
    const bar = named(all, 'BadgeBarBg');
    const fill = named(all, 'BadgeBarFill');
    const percent = named(all, 'BadgePercent');
    const iconWidth = transformOf(all, icon)._contentSize?.width ?? 0;
    const barWidth = transformOf(all, bar)._contentSize?.width ?? 0;
    const iconRight = (icon._lpos?.x ?? 0) + iconWidth / 2;
    const barLeft = (bar._lpos?.x ?? 0) - barWidth / 2;
    assert.equal(iconWidth, 44);
    assert.equal(barWidth, 100);
    assert.equal(barLeft - iconRight, ICON_GAP,
        `icon 右缘到进度条左缘只能有 ${ICON_GAP}px（满槽口径）`);
    assert.equal(fill._lpos?.x, bar._lpos?.x, '填充与槽底对齐');
    assert.equal(percent._lpos?.x, bar._lpos?.x, '百分比与进度条同一中心');
    assert.equal(percent._lpos?.y, bar._lpos?.y);
});

test('★ 位置：按图标顶边世界坐标 + 10px + 徽标半高，不再用固定 58 上抬', () => {
    const all = objects();
    const lift = named(all, 'LiftAnchor');
    assert.equal(lift._lpos?.y, 10, 'LiftAnchor.y 现在是「距图标顶边 10px」');
    const view = body(VIEW);
    assert.match(view, /new Vec3\(0, iconTransform\.height \/ 2, 0\)/,
        '必须取图标顶边，不是猜一个截图高度');
    assert.match(view, /navTransform\.convertToNodeSpaceAR\(iconTop, new Vec3\(\)\)/,
        '顶边也要换回 BottomNav 局部坐标');
    assert.match(view, /top\.y \+ this\.lift \+ rootTransform\.height \/ 2/,
        '徽标底边 = 图标顶边 + 10，中心再抬自身半高');
    assert.doesNotMatch(view, /local\.y \+ this\.lift/, '旧的「中心 + 58」写法不许留');
});

test('prefab：根节点 / BadgePercent 的 Label 版面，且四个既有节点一个不丢', () => {
    const all = objects();
    const root = all[1];
    assert.equal(root?._name, 'HeroFragmentBadge');
    const rootTransform = transformOf(all, root);
    assert.equal(rootTransform._contentSize?.width, 150);
    assert.equal(rootTransform._contentSize?.height, 44);
    const percent = named(all, 'BadgePercent');
    const index = all.indexOf(percent);
    assert.ok(root._children?.some((child) => child.__id__ === index), '必须挂在根节点下');
    const componentTypes = (percent._components ?? []).map((ref) => all[ref.__id__]?.__type__);
    assert.deepEqual(componentTypes, ['cc.UITransform', 'cc.Label']);
    const label = all[(percent._components ?? [])[1].__id__];
    assert.equal(label?._string, '0%');
    assert.equal(label?._fontSize, 20);
    assert.equal(label?._isSystemFontUsed, true);
    assert.equal(label?._font, null);
    assert.equal(label?._overflow, 0, 'SHRINK 会把字缩虚，用 NONE + 固定字号');
    assert.equal(all[percent._prefab?.__id__ ?? -1]?.__type__, 'cc.PrefabInfo');
    for (const name of ['BadgeIcon', 'BadgeBarBg', 'BadgeBarFill', 'LiftAnchor']) {
        assert.ok(all.some((item) => item._name === name), `${name} 还在`);
    }
});

test('视图：prefab 被外部回滚到旧版时软降级，不抛错、进度条照常', () => {
    const view = body(VIEW);
    assert.match(view, /getChildByName\('BadgePercent'\)/);
    assert.match(view, /percentNode \? percentNode\.getComponent\(Label\) : null/);
    assert.match(view, /if \(this\.percentLabel && this\.percentLabel\.string !== text\)/);
});

// ============================================================
// ④ 槽位按「看得见的图案」占位：没图不留空、有透明边也不许当间距
//   两次用户截图：2026-11-30「离得老远」（没图仍留 44 槽）、
//   2026-12-04「只保留 1」（有图，但按节点算，图自带透明边被算成了间距）
// ============================================================

test('★ prefab：图标槽 44、条 100 不变，x 按 1px 契约收紧', () => {
    const all = objects();
    assert.equal(transformOf(all, named(all, 'BadgeIcon'))._contentSize?.width, 44);
    assert.equal(transformOf(all, named(all, 'BadgeBarBg'))._contentSize?.width, 100);
    assert.equal(named(all, 'BadgeIcon')._lpos?.x, -50, 'icon 右缘 = -28');
    assert.equal(named(all, 'BadgeBarBg')._lpos?.x, 23, '条左缘 = -27 ⇒ 差 1');
    assert.equal(named(all, 'BadgeBarFill')._lpos?.x, 23);
    assert.equal(named(all, 'BadgePercent')._lpos?.x, 23);
});

test('★ 视图：占位宽 = 碎片图可见内容宽，图案右缘到条左缘恒为 1px', () => {
    const view = body(VIEW);
    // 起播时先排版再写帧（`barLeft` 现算，顺序反了会用到旧位置）
    const start = view.slice(view.indexOf('private startNext()'), view.indexOf('private apply('));
    assert.match(start, /this\.applyIconLayout\(next\.frame\)/);
    assert.ok(start.indexOf('applyIconLayout') < start.indexOf('this.apply('),
        '先定图标占位，再写这一帧');

    const method = view.slice(view.indexOf('private applyIconLayout('));
    const fn = method.slice(0, method.indexOf('\n    }'));
    // 占位宽来自「可见内容宽」，不是节点 44
    assert.match(fn, /const contentWidth = this\.iconContentWidth\(frame\)/);
    assert.match(fn, /const hasArt = contentWidth > 0/);
    assert.match(fn, /const gap = hasArt \? HERO_FRAGMENT_BADGE_ICON_GAP : 0/);
    assert.match(fn, /const groupWidth = contentWidth \+ gap \+ this\.barWidth/);
    assert.match(fn, /const left = -groupWidth \/ 2/);
    assert.match(fn, /const barX = left \+ contentWidth \+ gap \+ this\.barWidth \/ 2/);
    // 三个节点一起挪：条 / 填充 / 百分比共用同一个中心
    assert.match(fn, /this\.barNode\.setPosition\(barX, this\.barNode\.position\.y, 0\)/);
    assert.match(fn, /this\.fillNode\.setPosition\(barX, this\.fillNode\.position\.y, 0\)/);
    assert.match(fn, /this\.percentNode\?\.setPosition\(barX, this\.percentNode\.position\.y, 0\)/);

    // 内容宽怎么来的：rect（导入期 alpha 内容框）÷ originalSize（整张原图）× 槽宽
    const content = view.slice(view.indexOf('private iconContentWidth('));
    const contentFn = content.slice(0, content.indexOf('\n    }'));
    assert.match(contentFn, /frame\.originalSize\?\.width/);
    assert.match(contentFn, /frame\.rect\?\.width/);
    assert.match(contentFn, /this\.iconWidth \* Math\.min\(1, kept \/ raw\)/);

    // 左缘必须从节点位置现算：写死 -25 的话，挪了条还会画在旧位置
    assert.match(view, /private get barLeft\(\): number \{[\s\S]{0,80}this\.barNode\.position\.x - this\.barWidth \/ 2/,
        'barLeft 要跟着节点位置走');
    assert.doesNotMatch(view, /this\.barLeft = barNode\.position\.x/,
        'barLeft 不许再是构造时算死的常量');
    // 没图时 contentWidth = 0 ⇒ groupWidth = 条宽 ⇒ barX = 0（整条回根中心），不留空槽
    assert.doesNotMatch(fn, /barHomeX/, 'prefab 的原点 x 不再参与排版');
});
