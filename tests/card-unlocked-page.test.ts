/**
 * 「恭喜解锁新角色」页（`CardUnlockedPage`）的版式与接线守卫（2026-12-08）。
 *
 * 需求：0 级卡点「解锁」后**不再弹升级界面**，改弹这一页 ——
 * 背景用品阶背景（卡牌升级那套 `kpxx_bg_01..04`）、
 * 内容只有标题 + 立绘 + 名字 + 「点击任意地方关闭」，点任意处收起。
 *
 * 这里钉三件事：
 * ① prefab 的节点/尺寸/文案/引用（改版时数字同步，别让它们漂回去）；
 * ② 控制器按「升级前等级 0」分流，不再走 `openUpgraded`；
 * ③ 视图的点击关闭走整屏 Button（这一页整屏都是内容，没有空白可点）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CARD_LINEUP_TEXTS } from '../assets/script/app/card/CardLineupTexts';

const PREFAB_PATH = 'assets/bundles/main-pages/ui/card/CardUnlocked.prefab';
const prefab = JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as Array<Record<string, any>>;

const nodeOf = (name: string) =>
    prefab.find((item) => item.__type__ === 'cc.Node' && item._name === name) as Record<string, any> | undefined;
const idOf = (name: string) => prefab.indexOf(nodeOf(name)!);
const componentsOf = (node: Record<string, any>) =>
    node._components.map((ref: { __id__: number }) => prefab[ref.__id__]) as Array<Record<string, any>>;
const componentOf = (node: Record<string, any>, type: string) =>
    componentsOf(node).find((component) => component.__type__ === type);
const sizeOf = (node: Record<string, any>) => {
    const transform = componentOf(node, 'cc.UITransform');
    assert.ok(transform, `${node._name} 缺少 UITransform`);
    return { width: transform!._contentSize.width, height: transform!._contentSize.height };
};
/** 脚本组件的 `__type__` = 脚本 uuid 的压缩串（Cocos 序列化约定）。 */
const compressUuid = (uuid: string): string => {
    const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += table[value >> 6] + table[value & 63];
    }
    return out;
};

test('解锁页版式：背景按品阶、标题/立绘/名字/提示各就位，脚本引用全绑上', () => {
    const root = nodeOf('CardUnlocked');
    assert.ok(root, '缺少根节点 CardUnlocked');
    assert.deepEqual(sizeOf(root!), { width: 720, height: 1280 });

    // 子节点顺序 = 渲染层级：背景 → 整屏点击 → 舞台。
    const children = root!._children.map((ref: { __id__: number }) => prefab[ref.__id__]._name);
    assert.deepEqual(children, ['Bg', 'Touch', 'Stage'], '层级固定：Bg(底) → Touch(全屏点击) → Stage');

    // 背景与升级弹窗同一组品阶图（720×1610，Widget 居中）；默认挂 04（金/橙）等待运行时换。
    const bg = nodeOf('Bg')!;
    assert.deepEqual(sizeOf(bg), { width: 720, height: 1610 });
    assert.equal(componentOf(bg, 'cc.Sprite')!._spriteFrame?.__uuid__, '42621ffd-98be-4f61-8a74-44e907a230d7@f9941',
        '默认背景 = kpxx_bg_04（运行时按 pvpCard.rarity 换成 01..04）');

    // 整屏点击：720×1280 全屏 + Button，且必须透明（不挡背景）。
    const touch = nodeOf('Touch')!;
    assert.deepEqual(sizeOf(touch), { width: 720, height: 1280 }, '点击区必须铺满整屏');
    assert.ok(componentOf(touch, 'cc.Button'), '整屏点击走 cc.Button（onInit 绑 closeByButton）');
    assert.equal(componentOf(touch, 'cc.UIOpacity')!._opacity, 0, '点击层不能有可见底色');

    // 舞台：720×1610、锚点在顶边、整体挂在 805（与获得英雄页同一套坐标）。
    const stage = nodeOf('Stage')!;
    assert.deepEqual(sizeOf(stage), { width: 720, height: 1610 });
    const stageTransform = componentOf(stage, 'cc.UITransform')!;
    assert.equal(stageTransform._anchorPoint.y, 1, '舞台锚点在顶边，子节点按「距顶多少」定位');
    assert.equal(stage._lpos.y, 805);

    const title = nodeOf('Title')!;
    const titleLabel = componentOf(title, 'cc.Label')!;
    assert.equal(titleLabel._string, CARD_LINEUP_TEXTS.unlockedTitle, '标题文案与文本常量同源');
    assert.ok(titleLabel._fontSize >= 40, '标题是整页第一眼，字号不能小于 40');
    assert.equal(titleLabel._enableOutline, true, '压在背景上，必须有描边');

    // 立绘：421×426 的框（与获得英雄页同一尺寸），立绘节点为空图等待运行时写。
    const heroRoot = nodeOf('HeroRoot')!;
    assert.deepEqual(sizeOf(heroRoot), { width: 421, height: 426 });
    const hero = nodeOf('Hero')!;
    assert.equal(hero._parent.__id__, idOf('HeroRoot'));
    assert.deepEqual(sizeOf(hero), { width: 421, height: 426 });
    assert.equal(componentOf(hero, 'cc.Sprite')!._spriteFrame, null, '立绘由页面按卡写入，prefab 不预设');

    // 名字底板用「卡牌升级」同 bundle 的 xxk_di，名字压在上面。
    const plate = nodeOf('Plate')!;
    assert.equal(componentOf(plate, 'cc.Sprite')!._spriteFrame?.__uuid__,
        '9fad2c6e-5096-4101-8ece-346bcfd3cb8b@f9941', '底板 = 升级弹窗的 xxk_di（同分包，不跨包引用）');
    const name = nodeOf('Name')!;
    const nameLabel = componentOf(name, 'cc.Label')!;
    assert.ok(nameLabel._fontSize >= 28 && nameLabel._fontSize <= 34, '名字要压得住底板（30 号左右）');
    assert.equal(nameLabel._enableOutline, true);

    const hint = nodeOf('Hint')!;
    assert.equal(componentOf(hint, 'cc.Label')!._string, CARD_LINEUP_TEXTS.unlockedHint);

    // 脚本组件：字段必须全绑，且这两个开关是这一页的立身之本。
    const scriptUuid = JSON.parse(readFileSync('assets/script/app/card/CardUnlockedPage.ts.meta', 'utf8')).uuid;
    const script = prefab.find((item) => item.__type__ === compressUuid(scriptUuid));
    assert.ok(script, '根节点没挂 CardUnlockedPage（或脚本 uuid 与 type 串对不上，编辑器会显示 Missing Script）');
    assert.equal(script!.closeOnBlank, false, '整屏都是内容，没有空白可点 —— 走整屏 Touch，不走点空白关闭');
    assert.equal(script!.motionEnabled, true, '独立页保留统一淡入过渡');
    const targetOf = (key: string) => {
        const ref = script![key];
        assert.ok(ref && typeof ref.__id__ === 'number', `${key} 未绑定`);
        return prefab[ref!.__id__];
    };
    assert.equal(targetOf('background')['__type__'], 'cc.Sprite');
    assert.equal(prefab[targetOf('background').node.__id__]._name, 'Bg');
    assert.equal(targetOf('titleLabel')['__type__'], 'cc.Label');
    // heroRoot 引用的是**节点**（不是组件），直接看下标指向的节点名。
    assert.equal(prefab[script!.heroRoot.__id__]._name, 'HeroRoot', 'heroRoot 要指向 HeroRoot 节点');
    assert.equal(targetOf('hero')['__type__'], 'cc.Sprite');
    assert.equal(targetOf('nameLabel')['__type__'], 'cc.Label');
    assert.equal(targetOf('hintLabel')['__type__'], 'cc.Label');
    assert.equal(targetOf('touchButton')['__type__'], 'cc.Button');
});

test('页面：整屏点击关闭，打开时按数据全量写背景/立绘/名字', () => {
    const source = readFileSync('assets/script/app/card/CardUnlockedPage.ts', 'utf8');
    assert.match(source, /static prefabPath = 'ui\/card\/CardUnlocked'/, 'prefab 必须在 main-pages 的 ui/card 下');
    assert.match(source, /this\.touchButton\.node\.on\(Button\.EventType\.CLICK, this\.closeByButton, this\)/,
        '点击绑定必须是具名方法 + 宿主 this（禁止匿名回调与字符串事件名）');
    assert.match(source, /if \(data\.background\) this\.background\.spriteFrame = data\.background/,
        '背景按品阶换图；缺失时保留 prefab 默认图，不闪白块');
    assert.match(source, /this\.hero\.spriteFrame = data\.hero \?\? null/, '立绘全量写：null 也要清，别留上一张');
    assert.match(source, /this\.heroRoot\.active = !!data\.hero/, '没立绘整块收起');
    assert.match(source, /this\.nameLabel\.string = data\.name/);
    assert.match(source, /this\.hintLabel\.string = CARD_LINEUP_TEXTS\.unlockedHint/);
    assert.match(source, /this\.titleLabel\.string = CARD_LINEUP_TEXTS\.unlockedTitle/);
});

test('控制器：0 → 1 走解锁页，1 级以上仍走升级成功弹窗', () => {
    const controller = readFileSync('assets/script/app/card/CardUpgradeController.ts', 'utf8');
    // 分流判据是「升级前的等级」（`level` 来自提交前的快照），不是升级后的结果。
    assert.match(controller, /if \(level === 0\) \{\s*if \(upgradedArt\) await this\.openUnlocked\(card\.name, upgradedArt\);\s*\}\s*else if \(upgradedArt\) \{\s*await this\.openUpgraded\(/,
        '等级 0 = 解锁 → 解锁页；其余仍弹升级成功页');
    const openUnlocked = /private async openUnlocked\([\s\S]*?\n {4}\}/.exec(controller);
    assert.ok(openUnlocked, '`openUnlocked` 要能定位');
    assert.match(openUnlocked![0], /chrome\.background/, '背景复用升级弹窗那组品阶图');
    assert.match(openUnlocked![0], /hero: this\.art\?\.hero \?\? null/, '立绘取详情页同一份');
    assert.match(openUnlocked![0], /name/, '名字取自卡表');
    assert.match(openUnlocked![0], /if \(!chrome\.background\)/, '背景缺失不弹（没底图的整屏页读不清）');

    const events = readFileSync('assets/script/app/card/CardPopupEvents.ts', 'utf8');
    assert.match(events, /OpenUnlocked = 'openUnlocked'/, '输出事件要登记');
});

test('组合层：OpenUnlocked 打开解锁页', () => {
    const composition = readFileSync('assets/script/app/bootstrap/card/CardPopupComposition.ts', 'utf8');
    assert.match(composition, /case CardUpgradeOutput\.OpenUnlocked:[\s\S]{0,160}CardUnlockedPage\.open\(\{ userData: output\.data \}\)/,
        'OpenUnlocked 必须落到 CardUnlockedPage');
});
