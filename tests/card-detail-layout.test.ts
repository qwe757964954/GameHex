import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { CARD_LINEUP_TEXTS } from '../assets/script/app/card/CardLineupTexts';
import { milestoneAnchorIndex, resolveDetailNeighbor } from '../assets/script/app/card/CardDetailPresenter';
import { formatCritDamageGain } from '../assets/script/app/card/CardDetailCritDamage';
import { createSlotStub } from './helpers/card-detail-hex-slot-stub';
import { buildCardLevelUpTable, evaluateUpgrade } from '../assets/script/app/card/CardUpgradeCost';
import { readRefRows } from './helpers/ref-kvc';
import { CardUpgradePhase } from '../assets/script/app/card/CardPresentations';

const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/card/CardUpgrade.prefab', 'utf8'));
const pageBinding = prefab.find(item => 'closeButton' in item);
const component = (node, type) => node._components.map(ref => prefab[ref.__id__]).find(item => item.__type__ === type);

test('品质与职业使用对应完整切图，原尺寸显示且品质不重复叠字', () => {
    const quality = prefab.find(item => item._name === 'QualityDiamond');
    const tag = prefab.find(item => item._name === 'TagClass');
    assert.equal(prefab.some(item => item._name === 'QualityLabel'), false);
    assert.equal('qualityLabel' in pageBinding, false);
    for (const node of [quality, tag]) {
        const sprite = component(node, 'cc.Sprite');
        assert.equal(sprite._type, 0);
        assert.equal(sprite._sizeMode, 2, 'RAW 尺寸随当前切图更新，传说品质比其他品质宽 1px');
        assert.equal(sprite._isTrimmedMode, false);
    }
    assert.equal(prefab[pageBinding.tagClassSprite.__id__], component(tag, 'cc.Sprite'));
    assert.ok(prefab.find(item => item._name === 'TagClassLabel')._lpos.x > 0, '职业文字避开左侧图标');
    const folder = 'assets/bundles/main-pages/image/carddetail/identity';
    const images = readdirSync(folder).filter(name => name.endsWith('.png'));
    assert.equal(images.length, 8);
    for (const name of images) {
        const meta = JSON.parse(readFileSync(`${folder}/${name}.meta`, 'utf8'));
        assert.ok(meta.subMetas.f9941, `${name} 未导入 SpriteFrame`);
    }
    assert.equal(existsSync(`${folder}/auto-atlas.pac`), false);
});

test('新版详情的静态引用全部绑定，升级栏与详情同屏显示', () => {
    const source = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');
    for (const match of source.matchAll(/\n    (\w+): \w+ = null!;/g)) {
        assert.ok(pageBinding[match[1]], `${match[1]} 未绑定`);
        assert.ok(prefab[pageBinding[match[1]].__id__], `${match[1]} 引用丢失`);
    }
    assert.equal('folderTabButton' in pageBinding, false);
    assert.equal('backButton' in pageBinding, false);
    assert.equal('teamButton' in pageBinding, false, '队伍编辑入口已删除');
    assert.equal(prefab.some(item => item._name === 'BtnTeam' || item._name === 'BtnTeamLabel'), false);
    assert.equal(prefab.filter(item => item._name === 'CloseBtn').length, 1);
    const close = prefab[prefab[pageBinding.closeButton.__id__].node.__id__];
    assert.ok(close._lpos.x < 0, '关闭入口应位于左侧');
    const upgrade = prefab.find(item => item._name === 'UpgradePanel');
    assert.equal(upgrade._active, true);
    assert.equal(pageBinding.closeOnBlank, false);
    const root = prefab[prefab[0].data.__id__];
    assert.equal(component(root, 'cc.BlockInputEvents')._enabled, true,
        '禁止空白关闭时，全屏根节点仍拦截触摸，角色区域不能穿透到底层');
    for (const field of ['closeButton', 'previousButton', 'nextButton', 'upgradeButton']) {
        const button = prefab[pageBinding[field].__id__];
        assert.equal(button.__type__, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    }
    for (const node of prefab.filter(item => item.__type__ === 'cc.Node')) {
        assert.ok(component(node, 'cc.UITransform'), `${node._name} 缺少 UITransform`);
    }
    // 描述全空时的占位条：挂在遮罩视口里（不是 content），默认隐藏，四个方向撑满。
    const empty = prefab[pageBinding.milestoneEmpty.__id__];
    assert.equal(empty._name, 'MilestoneEmpty');
    assert.equal(prefab[empty._parent.__id__]._name, 'MilestoneViewport');
    assert.equal(empty._active, false, '默认隐藏，由 renderMilestones 开关');
    assert.equal(component(empty, 'cc.Widget')._alignFlags, 45);
    assert.equal(component(empty, 'cc.Label').__type__, 'cc.Label');
    assert.equal(prefab[pageBinding.milestoneEmptyLabel.__id__].__type__, 'cc.Label');
});

function nativeDriver(scroll) {
    assert.equal(scroll.__type__, '544earF5qRLB4JTuTnSr11+');
    assert.equal(scroll.useVirtualList, true);
    const native = prefab[scroll.nativeScrollView.__id__];
    assert.equal(native.__type__, 'cc.ScrollView');
    assert.equal(native.node.__id__, scroll.node.__id__);
    assert.equal(native._content.__id__, scroll.content.__id__);
    assert.equal(native.inertia, true);
    assert.equal(native.elastic, true);
    assert.equal(native.cancelInnerEvents, true);
    return native;
}

test('技能说明由原生 ScrollView 驱动虚拟列表，长行按真实高度排版', () => {
    const scroll = prefab[pageBinding.milestoneScroll.__id__];
    const native = nativeDriver(scroll);
    assert.equal(native.vertical, true);
    assert.equal(native.horizontal, false);
    assert.equal(scroll.useDynamicSize, true);
    const viewport = prefab[scroll.node.__id__];
    assert.ok(component(viewport, 'cc.Mask'));
    const content = prefab[scroll.content.__id__];
    assert.equal(component(content, 'cc.Layout'), undefined);
    assert.equal(content._children.length, 0);
    assert.equal(component(content, 'cc.UITransform')._anchorPoint.y, 1);
    assert.equal(scroll.itemNodes.length, 1);
    const template = prefab[scroll.itemNodes[0].__id__];
    assert.equal(prefab[template._parent.__id__]._active, false);
    const row = template._components.map(ref => prefab[ref.__id__]).find(c => c.rowBg);
    // 描述要分数字两色 ⇒ DescLabel 是 RichText；宽度靠 maxWidth（RichText 没有 overflow/wrap）。
    const desc = prefab[row.descLabel.__id__];
    assert.equal(desc.__type__, 'cc.RichText');
    assert.equal(desc._maxWidth, prefab[row.descTransform.__id__]._contentSize.width);
    assert.equal(desc._lineHeight, 28);
    // RichText 默认拦触摸，压在文字上会划不动列表。
    assert.equal(desc._handleTouchEvent, false);
});

test('SkillChain 在原生 ScrollView 上挂单模板虚拟列表，保留技能样式与引擎点击取消', () => {
    const scroll = prefab[pageBinding.chainScroll.__id__];
    const native = nativeDriver(scroll);
    assert.equal(native.horizontal, true);
    assert.equal(native.vertical, false);
    assert.equal(scroll.direction, 1);
    assert.equal(scroll.useDynamicSize, false);
    assert.equal(scroll.spacing, 16);
    assert.equal(scroll.headerSpacing, 6);
    assert.equal(scroll.itemNodes.length, 0);
    const content = prefab[scroll.content.__id__];
    assert.equal(component(content, 'cc.Layout'), undefined);
    assert.equal(content._children.length, 0);
    const template = prefab[scroll.itemNode.__id__];
    assert.equal(template._name, 'HexTemplate');
    assert.equal(prefab[template._parent.__id__]._active, false);
    assert.equal(component(template, 'cc.Widget'), undefined);
    assert.equal(prefab.some(n => n._name === 'ActiveHexTemplate'), false);
    const source = readFileSync('assets/script/app/card/CardDetailHexSlot.ts', 'utf8');
    assert.doesNotMatch(source, /_onTouch|propagationStopped/);
});

test('切图已导入为 spriteFrame，复用父目录图集，没有重复子图集', () => {
    const folder = 'assets/bundles/main-pages/image/carddetail';
    assert.deepEqual(readdirSync(folder).filter(name => name.endsWith('.png')), [], '旧版顶层切图已全部退役');
    assert.equal(existsSync(`${folder}/slices.json`), false, '旧版切图清单已退役');
    const uuids = new Set<string>();
    for (const sub of ['upgrade', 'skill', 'identity']) {
        for (const name of readdirSync(`${folder}/${sub}`).filter(name => name.endsWith('.png.meta'))) {
            const meta = JSON.parse(readFileSync(`${folder}/${sub}/${name}`, 'utf8'));
            assert.ok(meta.subMetas.f9941, `${sub}/${name} 未导入 SpriteFrame`);
            uuids.add(meta.subMetas.f9941.uuid);
        }
    }
    assert.deepEqual(readdirSync(`${folder}/upgrade`).filter(name => name.endsWith('.pac')), []);
    assert.deepEqual(readdirSync(folder).filter(name => name.endsWith('.pac')), ['auto-atlas.pac']);
    const imageRefs = prefab.filter(item => item._spriteFrame).map(item => item._spriteFrame.__uuid__);
    assert.ok(imageRefs.filter(id => uuids.has(id)).length >= 20);
});

test('切卡边界：首尾循环，单卡、空卡库不跳；当前卡不在目录时落到目录首/尾', () => {
    const cards = [{ id: '1' }, { id: '2' }, { id: '3' }];
    assert.equal(resolveDetailNeighbor(cards, '1', -1), cards[2]);
    assert.equal(resolveDetailNeighbor(cards, '3', 1), cards[0]);
    // 金矿已从卡牌列表移除，但它自己的详情还能从别处点开：箭头按方向翻出列表，不能变成哑键。
    assert.equal(resolveDetailNeighbor(cards, 'missing', 1), cards[0], '向后落到目录首张');
    assert.equal(resolveDetailNeighbor(cards, 'missing', -1), cards[2], '向前落到目录末张');
    assert.equal(resolveDetailNeighbor([], '1', 1), null);
    assert.equal(resolveDetailNeighbor(cards.slice(0, 1), '1', 1), null);
});

test('详情切卡：金矿不进目录，站在金矿自己的详情上按箭头落到目录首/尾', () => {
    // 金矿走独立入口、不进卡牌列表（仓库侧 `catalogOf` 已摘掉），所以切换目录里只有兵种卡。
    const visible = [{ id: '68001' }, { id: '68002' }, { id: '68003' }];
    assert.equal(resolveDetailNeighbor(visible, '68001', 1)?.id, '68002', '相邻切换不受影响');
    assert.equal(resolveDetailNeighbor(visible, '68003', 1)?.id, '68001', '首尾循环仍然成立');
    assert.equal(resolveDetailNeighbor(visible, '2001', 1)?.id, '68001', '正停在金矿上向后翻，落到目录首张');
    assert.equal(resolveDetailNeighbor(visible, '2001', -1)?.id, '68003', '正停在金矿上向前翻，落到目录末张');
});

/** 技能图标「已到货」的表（键 = 技能名）：用例按需塞一张，页面就会当场换图。 */
const skillIconFrames = new Map<string, string>();

function createPage() {
    const itemInfo: unknown[] = [];
    const exports: Record<string, any> = {};
    const heroLoads: Array<(value: unknown) => void> = [];
    const modelLoads: Array<(value: unknown) => void> = [];
    const shown: unknown[] = [];
    const releases: Array<() => void> = [];
    const intents: unknown[] = [];
    let cleared = 0;
    class PopupBase {
        isPopupOpen = true;
        node = { isValid: true, on() {}, off() {} };
        resourceScope = { disposed: false, defer: release => releases.push(release) };
        assets = { load: () => new Promise(resolve => modelLoads.push(resolve)) };
        // 解锁演出的闸门要排定时（`onReveal` 错开一拍、`holdSkillUnlock` 兜底）。
        // 桩里只记账、不真跑：用例关心的是「关页时有没有排/撤」，不是等 3 秒。
        timers: Array<{ callback: () => void; delay: number }> = [];
        scheduleOnce(callback: () => void, delay: number): void { this.timers.push({ callback, delay }); }
        unschedule(callback: () => void): void { this.timers = this.timers.filter(entry => entry.callback !== callback); }
    }
    const rowExports: Record<string, any> = {};
    // 描述行的数字着色是独立纯模块，行组件直接 require 真实实现（不复制算法）。
    const markupExports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/card/CardSkillDescMarkup.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports: markupExports, require: () => ({}) });
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/card/CardDetailMilestoneRow.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports: rowExports, require: name => name === 'cc' ? {
        _decorator: { ccclass: () => value => value, property: () => () => {} }, Component: class {}, Color: class {},
    } : name === './CardSkillDescMarkup' ? markupExports : name === './CardTheme'
        ? { CARD_THEME_COLORS: { normal: 'white', milestoneLockedBackground: 'dim' } } : { CARD_LINEUP_TEXTS } });
    const makeRow = () => {
        const row: any = Object.assign(new rowExports.CardDetailMilestoneRow(), {
            rowTransform: {}, backgroundTransform: {}, descTransform: { height: 100, width: 514 }, rowBg: {},
            levelLabel: {}, unlockedColor: 'unlocked', lockedColor: 'locked',
            descLabel: { string: '', maxWidth: 0, fontColor: null },
            boostNumberColor: { r: 24, g: 115, b: 30 },
            plainNumberColor: { r: 28, g: 74, b: 168 },
        });
        row.node = { active: true, setPosition(_x, y) { row.y = y; }, getComponent: () => row };
        return row;
    };
    const code = ts.transpileModule(readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => value => value, property: () => () => {} },
            Color: class {}, Button: { EventType: { CLICK: 'click' } }, Node: { EventType: { SIZE_CHANGED: 'size-changed' } },

        };
        if (name.endsWith('/PopupBase')) return { PopupBase };
        if (name.endsWith('/EventMgr')) return { EventMgr: { instance: { emit: (_event, payload) => intents.push(payload) } } };
        if (name === './CardPresentations') return { CardUpgradePhase };
        if (name === './CardPopupEvents') return {
            CardPopupEvent: { UpgradeIntent: 'upgrade-intent' },
            CardUpgradeIntent: { Skills: 'skills', Submit: 'submit', Previous: 'previous', Next: 'next' },
        };
        if (name === '../itemdetail/ItemInfoPage') return { ItemInfoPage: {
            open: async options => { itemInfo.push(options.userData); },
        } };
        if (name === '../itemdetail/ItemDetailRepository' || name === '../itemdetail/ItemDetailArtLoader') {
            throw new Error('材料查询与加载应由 Controller / Repository 持有');
        }
        if (name === './CardArtProvider') return { cardArtProvider: {
            loadLineupCard: () => new Promise(resolve => heroLoads.push(resolve)),
        } };
        if (name === './CardUnitPreviewAssets') return { CardUnitPreviewAssets: class {
            constructor(private loader) {}
            load(card) { return this.loader(card.unitPrefabPath); }
        } };
        if (name === './CardUnitPreview') return { CardUnitPreview: class {
            show(prefab) { shown.push(prefab); return Boolean(prefab); }
            clear() { cleared++; }
        } };
        if (name === './CardLineupTexts') return { CARD_LINEUP_TEXTS };
        // 技能图标走会话缓存异步取图；布局用例只关心节点开合与文字，图一律「没到货」。
        if (name === './CardLineupIcons') return {
            loadSkillIcon: () => Promise.resolve(null),
            peekSkillIcon: (iconName: string) => skillIconFrames.get(iconName) ?? null,
        };
        if (name === './CardUpgradeCost') return { upgradeButtonText: () => '升级' };
        // 详情返回按钮的引导锚点（§232 11-3）：沙盒桩提供组件化的挂载 / 声明接口。
        if (name.endsWith('/GuideFocusAnchor')) {
            class GuideFocusAnchorStub {
                key = '';
                shownAt = 0;
                setFocus(key: string, options: { priority?: number } = {}) {
                    if (!key) return this.clearFocus();
                    this.key = key;
                    this.shownAt = options.priority ?? this.shownAt + 1;
                    return this;
                }
                clearFocus() {
                    this.key = '';
                    this.shownAt = 0;
                    return this;
                }
                static attach(node: { isValid?: boolean; getComponent: (type: unknown) => unknown; addComponent: (type: new () => unknown) => unknown }, key: string) {
                    if (!node?.isValid) return null;
                    const anchor = (node.getComponent(GuideFocusAnchorStub) ?? node.addComponent(GuideFocusAnchorStub)) as GuideFocusAnchorStub;
                    anchor.setFocus(key);
                    return anchor;
                }
            }
            return { GuideFocusAnchor: GuideFocusAnchorStub };
        }
        if (name.endsWith('/GuideLineupConfig')) return { LINEUP_GUIDE_BACK_COND: 'cardDetailBackTapped', LINEUP_GUIDE_BACK_FOCUS: 'CardDetail/Back' };
        if (name.endsWith('/GuideEvents')) return { reportGuideComplete: () => {} };
        if (name === './CardDetailPresenter') return { milestoneAnchorIndex };
        if (name === './CardDetailCritDamage') return { formatCritDamageGain };
        return {};
    } });
    const page = new exports.CardUpgradePage();
    for (const field of ['statHpValue', 'statAttackValue', 'statBuildHpValue', 'statSpawnValue', 'statRangeValue',
        'statSpeedValue', 'statHpGain', 'statAttackGain', 'statBuildHpGain', 'statRangeGain', 'statSpeedGain', 'levelBigLabel']) page[field] = {};
    page.qualitySprite = { spriteFrame: null };
    page.tagClassSprite = { spriteFrame: null };
    const counts: number[] = [];
    const chainCounts: number[] = [];
    const anchors: number[] = [];
    page.milestoneScroll = { refreshList: count => counts.push(count), scrollToIndex: index => anchors.push(index) };
    page.milestoneEmpty = { active: true };
    page.milestoneEmptyLabel = { string: '' };
    page.chainScroll = { refreshList: count => chainCounts.push(count) };
    page.upgradeLabel = { color: { clone: () => 'label-color' } };
    page.upgradeButtonSprite = { grayscale: false };
    for (const field of ['closeButton', 'previousButton', 'nextButton', 'upgradeButton', 'expIconButton']) {
        page[field] = { node: { isValid: true, on() {}, getComponent: () => null, addComponent: (type: new () => object) => new type() } };
    }
    page.onInit();
    page.heroSprite = {};
    return { page, counts, chainCounts, anchors, intents, makeRow, heroLoads, modelLoads, shown, releases, itemInfo, clearCount: () => cleared };
}

test('材料图标引用保持绑定，页面只同步展示 ViewState 中的图标与点击身份', () => {
    const { page, itemInfo } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    page.renderHeader = () => {};
    const state = { cardId: '1', level: 1, detail: null, phase: 'ready', status: {
        configured: true, maxed: false, level: 1, targetLevel: 2,
        requirements: [{ key: 'card', itemId: '18003', owned: 100, need: 53, enough: true }],
        generalExpOwned: 100, armyExpOwned: 25, canUpgrade: true,
    }, materials: {
        card: { itemId: '18003', frame: 'card-frame', owned: 100 },
        exp: { itemId: '16003', frame: 'army-frame', owned: 25 },
    } };
    page.render(state);
    assert.equal(page.matCardIcon.spriteFrame, 'card-frame');
    assert.equal(page.matExpIcon.spriteFrame, 'army-frame');
    page.onExpIconClick();
    assert.equal(JSON.stringify(itemInfo[0]), JSON.stringify({ resId: 16003, number: 25 }));
    page.render({ ...state, materials: { card: null, exp: null } });
    assert.equal(page.matCardIcon.spriteFrame, null);
    assert.equal(page.matExpIcon.spriteFrame, null);
    page.onExpIconClick();
    assert.equal(itemInfo.length, 1, '没有实际图标时不保留上一件物品的点击身份');
    for (const [field, name] of [['matCardIcon', 'CardIcon'], ['matExpIcon', 'ExpIcon']]) {
        const bound = prefab[pageBinding[field].__id__];
        assert.equal(bound.__type__, 'cc.Sprite');
        assert.equal(prefab[bound.node.__id__]._name, name);
        assert.equal(bound._spriteFrame, null);
    }
});

test('战力胶囊：取数未回时沿用同卡上一次的值，换卡才退回中性占位', () => {
    // 2026-11-23 用户：「切换到英雄界面也会闪」。战力要读卡表 / 成长表，是异步的，
    // 打开页面第一帧 `detail` 还是 null ⇒ 以前直接写 `'--'`，真值一到就跳。
    const { page } = createPage();
    page.nameLabel = { string: '' };
    page.campTagRoot = { active: false };
    page.tagCampLabel = { string: '' };
    page.tagClassLabel = { string: '' };
    page.powerLabel = { string: '' };
    page.renderHero = () => {};
    const header = (cardId: string, powerText: string | null) => page.renderHeader({
        cardId,
        data: { card: { id: cardId, name: `卡${cardId}` } },
        detail: powerText === null ? null : { powerText },
        art: null,
        lineup: null,
    });

    header('1', '战力 326');
    assert.equal(page.powerLabel.string, '战力 326', '真值到了就照写');

    header('1', null);
    assert.equal(page.powerLabel.string, '战力 326',
        '同一张卡取数没回来时沿用上一次的真值 —— 等级没变战力就不变，不许退回占位再跳一次');

    header('2', null);
    assert.equal(page.powerLabel.string, '战力 —',
        '换卡时必须回到中性占位：绝不能把上一张卡的战力挂到这张上');

    header('2', '战力 12.3K');
    assert.equal(page.powerLabel.string, '战力 12.3K');
});

test('材料两行按 key 取，requirements 倒序也不会把卡牌与经验串位', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    page.renderStatus({ configured: true, maxed: false, level: 1, targetLevel: 2,
        // 顺序与生成器相反：角色必须由 `key` 决定。
        requirements: [{ key: 'exp', itemId: '16000', name: '', owned: 200, need: 160, enough: false },
            { key: 'card', itemId: '18003', name: '卡牌', owned: 100, need: 53, enough: true }],
        generalExpItemId: '16000', armyExpItemId: '16003', generalExpOwned: 100, armyExpOwned: 100,
        canUpgrade: false }, 'ready');
    assert.equal(page.matCardCountLabel.string, '100/53', '卡牌行只认 key=card');
    assert.equal(page.matCardItemLabel.string, '卡牌');
    assert.equal(page.matExpCountLabel.string, '200/160', '经验行只认 key=exp');
});

test('材料不足时升级按钮置灰，材料齐备后恢复原色并可点', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    const status = (enough: boolean) => ({ configured: true, maxed: false, level: 1, targetLevel: 2,
        requirements: [{ key: 'card', itemId: '18003', name: '卡牌', owned: enough ? 100 : 0, need: 53, enough },
            { key: 'exp', itemId: '16000', name: '', owned: 200, need: 160, enough: true }],
        generalExpItemId: '16000', armyExpItemId: '16003', generalExpOwned: 100, armyExpOwned: 100,
        canUpgrade: enough, blockedReason: enough ? '' : '卡牌不足（0/53）' });
    page.renderStatus(status(false), 'ready');
    assert.equal(page.hintLabel.string, '', '这一栏不再报「材料不足」，改由按钮置灰 + 材料数字表达');
    assert.equal(page.upgradeButton.interactable, false);
    assert.equal(page.upgradeButtonSprite.grayscale, true, '材料不足时按钮整体置灰');
    assert.equal(page.upgradeLabel.color, page.disabledUpgradeLabelColor);
    page.renderStatus(status(true), 'ready');
    assert.equal(page.upgradeButton.interactable, true);
    assert.equal(page.upgradeButtonSprite.grayscale, false);
    assert.equal(page.upgradeLabel.color, 'label-color', '可点时回到 prefab 里的文字颜色');
    page.renderStatus({ ...status(true), maxed: true }, 'ready');
    assert.equal(page.upgradeButtonSprite.grayscale, true, '满级不可点同样置灰');
});

test('奖励条显示「升级增加全队暴击伤害」，数值取卡牌下一级的真实增量', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    const status = { configured: true, maxed: false, level: 12, targetLevel: 13,
        requirements: [{ key: 'card', itemId: '68003', name: '火焰树妖', owned: 21, need: 325, enough: false }],
        generalExpItemId: '16000', armyExpItemId: '16003', generalExpOwned: 6108, armyExpOwned: 0,
        canUpgrade: false, blockedReason: '卡牌不足（21/325）' };
    page.renderDetail({ stats: [], chain: [], critDamageGain: 1, milestones: [] });
    page.renderStatus(status, 'ready');
    assert.equal(page.hintLabel.string, '升级增加全队暴击伤害：1%');
    assert.equal(page.hintLabel.color, page.critColor);
    page.renderDetail({ stats: [], chain: [], critDamageGain: 0.5, milestones: [] });
    page.renderStatus(status, 'ready');
    assert.equal(page.hintLabel.string, '升级增加全队暴击伤害：0.5%');
    page.renderDetail({ stats: [], chain: [], critDamageGain: 0, milestones: [] });
    page.renderStatus(status, 'ready');
    assert.equal(page.hintLabel.string, '', '链上没有下一档时不显示');
    page.renderStatus({ ...status, canUpgrade: true, blockedReason: '' }, 'failed');
    assert.equal(page.hintLabel.string, CARD_LINEUP_TEXTS.upgradeFailed, '失败/未连接仍占用这一栏');
});

test('说明交给虚拟列表，复用行完整覆盖颜色、文字和高度', () => {
    const { page, counts, makeRow } = createPage();
    const milestones = Array.from({ length: 100 }, (_, index) => ({ unlockLevel: index + 1, desc: '技能说明 ' + index, unlocked: index < 2 }));
    page.renderDetail({ stats: [], chain: [], milestones });
    assert.deepEqual(counts, [100]);
    assert.equal(page.milestoneEmpty.active, false, '有行时不占位');
    const row = makeRow();
    page.milestoneScroll.renderItemFn(row.node, 99);
    assert.equal(row.rowTransform.height, 120);
    // 「技能说明 99」的 99 不是增益百分比 ⇒ 蓝色（绿色只给「提高/增加/提升 + %」）。
    assert.equal(row.descLabel.string, '技能说明 <color=#1C4AA8>99</color>');
    assert.equal(row.descLabel.maxWidth, 514, 'RichText 靠 maxWidth 换行，宽度要跟节点一致');
    assert.equal(row.descLabel.fontColor, 'locked');
    assert.equal(row.rowBg.color, 'dim');
    row.descTransform.height = 14;
    page.milestoneScroll.renderItemFn(row.node, 0);
    assert.equal(row.rowTransform.height, 61);
    assert.equal(row.descLabel.fontColor, 'unlocked');
    assert.equal(row.rowBg.color, 'white');
    page.renderDetail(null);
    assert.equal(counts.at(-1), 0);
    assert.equal(page.milestones.length, 0);
});

test('技能描述一条都没有时显示空态占位（如分裂菇 68014 四个技能全未填）', () => {
    const { page, counts, anchors } = createPage();
    page.renderDetail({ stats: [], chain: [], critDamageGain: 0, milestones: [] });
    assert.deepEqual(counts, [0]);
    assert.equal(page.milestoneEmpty.active, true);
    assert.equal(page.milestoneEmptyLabel.string, CARD_LINEUP_TEXTS.detailMilestoneEmpty);
    assert.deepEqual(anchors, [0], '空列表落点回 0，不残留上次卡牌的滚动位置');
    page.renderDetail({ stats: [], chain: [], critDamageGain: 0, milestones: [
        { name: '魔力塑能', unlockLevel: 1, desc: '攻击提高10%', unlocked: true },
    ] });
    assert.equal(page.milestoneEmpty.active, false, '换到有描述的卡要收起来');
    page.renderDetail(null);
    assert.equal(page.milestoneEmpty.active, false, '详情还没到（加载中）不显示占位');
});

test('描述行带技能名，首档（解锁等级 0）显示「1级」，打开时落在最新解锁档', () => {
    const { page, anchors, makeRow } = createPage();
    const milestones = [
        { name: '魔力塑能', unlockLevel: 0, desc: '攻击提高10%（三级同值，不叠加）', unlocked: true },
        { name: '魔力回路', unlockLevel: 6, desc: '射程提高10%（三级同值，不叠加）', unlocked: true },
        { name: '灼热地带', unlockLevel: 12, desc: '灼热35%', unlocked: false },
    ];
    page.renderDetail({ stats: [], chain: [], critDamageGain: 0, milestones });
    assert.deepEqual(anchors, [1], '落在最新解锁的那一档');
    const row = makeRow();
    page.milestoneScroll.renderItemFn(row.node, 0);
    assert.equal(row.levelLabel.string, '1级', '表里 0 = 开局即解锁，按「1级」展示');
    assert.equal(row.descLabel.string, '魔力塑能：攻击提高<color=#18731E>10%</color>（三级同值，不叠加）');
    assert.equal(row.descLabel.fontColor, 'unlocked');
    page.milestoneScroll.renderItemFn(row.node, 1);
    assert.equal(row.levelLabel.string, '6级');
    page.milestoneScroll.renderItemFn(row.node, 2);
    assert.equal(row.descLabel.fontColor, 'locked');
});

test('升级等待新消耗时保留原材料展示，刷新技能不清空列表或重置滚动', () => {
    const { page, counts, anchors } = createPage();
    for (const field of ['nameLabel', 'levelTransitionLabel', 'tagClassLabel', 'powerLabel',
        'matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel', 'hintLabel',
        'matCardIcon', 'matExpIcon', 'campTagRoot']) page[field] = {};
    const detail = { stats: [], chain: [], critDamageGain: 0, milestones: [{ name: '技能', unlockLevel: 2, desc: '技能', unlocked: false }] };
    const state = { materials: { card: null, exp: null }, data: { cardId: '1', level: 1 }, cardId: '1', level: 1, detail, phase: 'ready', status: {
        configured: true, maxed: false, level: 1, targetLevel: 2, canUpgrade: true,
        requirements: [{ key: 'card', itemId: '18003', name: '卡牌', owned: 100, need: 53, enough: true }],
        generalExpItemId: '16000', armyExpItemId: '16003', generalExpOwned: 100, armyExpOwned: 100,
    } };
    page.render({ ...state, status: null, phase: 'loading' });
    assert.equal(page.matCardCountLabel.string, '', '首次加载仍清除占位材料');
    assert.deepEqual(anchors, [0], '首次铺列表时落到锚点行');
    page.render(state);
    assert.equal(page.matCardCountLabel.string, '100/53');
    page.render({ ...state, phase: 'submitting' });
    page.render({ ...state, status: null, phase: 'loading', level: 2 });
    assert.equal(page.matCardCountLabel.string, '100/53', '刷新期间不能闪空');
    assert.equal(page.upgradeButton.interactable, false, '新消耗未就绪时禁止再次升级');
    page.render({ ...state, level: 2, status: { ...state.status, level: 2, targetLevel: 3,
        requirements: [{ ...state.status.requirements[0], owned: 47, need: 60, enough: false }], canUpgrade: false } });
    assert.equal(page.matCardCountLabel.string, '47/60');
    assert.equal(page.upgradeButton.interactable, false);
    assert.ok(counts.every(count => count === 1));
    assert.deepEqual(anchors, [0], '落点没变就不重复滚动，同弹窗刷新保留当前阅读位置');
});


test('详情使用当前卡模型待机，迟到的上一张模型与关闭后的加载均不能挂回页面', async () => {
    const { page, heroLoads, modelLoads, shown, releases, clearCount } = createPage();
    page.renderHero({ unitPrefabPath: 'old' }, 'old-art');
    page.renderHero({ unitPrefabPath: 'current' }, 'current-art');
    modelLoads[1]('current-model');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown, ['current-model']);
    assert.equal(page.heroSprite.spriteFrame, 'current-art');
    modelLoads[0]('old-model');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown, ['current-model']);
    assert.equal(page.heroSprite.spriteFrame, 'current-art');
    page.renderHero({ unitPrefabPath: 'late' }, 'late-art');
    page.onClose();
    page.isPopupOpen = false;
    assert.equal(clearCount(), 2, '切卡与关闭分别清除预览');
    assert.equal(page.previewAssets, null);
    modelLoads[2]('late-model');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown, ['current-model']);
    releases.forEach(release => release());
    assert.equal(clearCount(), 3, '资源作用域销毁也释放模型实例');
});

test('详情立绘先显示，不等待骨骼；同卡刷新不重复备图或挂载模型', async () => {
    const { page, heroLoads, modelLoads, shown } = createPage();
    const card = { id: '1', unitPrefabPath: 'current' };
    page.renderHero(card, 'ready-art');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.heroSprite.spriteFrame, 'ready-art');
    assert.equal(shown.length, 0, '骨骼尚未加载完时保留立绘');
    page.renderHero({ ...card }, 'ready-art');
    assert.equal(heroLoads.length, 0, 'View 不再发起卡牌图或配置加载');
    assert.equal(modelLoads.length, 1);
    modelLoads[0]('ready-model');
    await new Promise(resolve => setImmediate(resolve));
    page.renderHero(card, 'ready-art');
    assert.deepEqual(shown, ['ready-model']);
});

test('详情没有兵种模型时保留当前卡立绘，空卡清除旧模型', async () => {
    const { page, heroLoads, modelLoads, shown, clearCount } = createPage();
    page.renderHero({ unitPrefabPath: null }, 'fallback');
    modelLoads[0](null);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown, [null]);
    assert.equal(page.heroSprite.spriteFrame, 'fallback');
    page.renderHero(null, null);
    assert.equal(clearCount(), 1);
    assert.equal(page.heroSprite.spriteFrame, null);
});


test('详情使用顶底分区约束：技能列表背景填充中段，升级和提示跟随底部', () => {
    const named = name => prefab.find(item => item.__type__ === 'cc.Node' && item._name === name);
    const widget = name => component(named(name), 'cc.Widget');
    assert.equal(widget('Layout')._alignFlags, 45);
    assert.equal(widget('TopRegion')._alignFlags, 17, '上方展示按顶边与水平居中对齐');
    assert.equal(widget('TopRegion')._top, 0);
    assert.equal(widget('BottomRegion')._alignFlags, 45);
    assert.equal(widget('BottomRegion')._bottom, 0);
    for (const name of ['Layout', 'TopRegion', 'BottomRegion']) {
        assert.equal(named(name)._lscale.x, 1);
        assert.equal(named(name)._lscale.y, 1);
    }
    for (const name of ['Header', 'StatsPanel']) {
        assert.equal(prefab[named(name)._parent.__id__]._name, 'TopRegion');
    }
    for (const name of ['TitleBar', 'UpgradePanel', 'RewardStrip']) {
        assert.equal(prefab[named(name)._parent.__id__]._name, 'BottomRegion');
    }
    for (const name of ['CloseBtn', 'LevelTab']) assert.equal(prefab[named(name)._parent.__id__]._name, 'TitleBar');
    assert.equal(prefab[named('Hint')._parent.__id__]._name, 'RewardStrip');
    const viewport = widget('MilestoneViewport');
    assert.equal(viewport._alignFlags, 45);
    const panel = named('SkillsPanel');
    assert.equal(prefab[panel._parent.__id__]._name, 'Layout');
    assert.equal(component(panel, 'cc.Sprite')._type, 1, '完整背景使用九宫格拉伸');
    assert.equal(widget('SkillsPanel')._alignFlags, 45);
    assert.equal(prefab[named('SkillHeader')._parent.__id__]._name, 'SkillsPanel');
    assert.equal(prefab[named('SkillChain')._parent.__id__]._name, 'SkillHeader');
    assert.equal(prefab[named('MilestoneViewport')._parent.__id__]._name, 'SkillsPanel');
    assert.equal(named('SkillsListBackground'), undefined);
    assert.equal(named('MilestonePaper'), undefined);
    const headerHeight = component(named('SkillHeader'), 'cc.UITransform')._contentSize.height;
    assert.ok(Math.abs(headerHeight - viewport._top) < 0.001, '列表紧接技能栏底边');
    const meta = JSON.parse(readFileSync('assets/bundles/main-pages/image/carddetail/upgrade/kp_bg.png.meta', 'utf8')); // 当前详情页九宫格底板
    for (const key of ['borderTop', 'borderBottom', 'borderLeft', 'borderRight']) {
        assert.ok(meta.subMetas.f9941.userData[key] > 0, `${key} 保留完整边框`);
    }
    const source = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');
    assert.doesNotMatch(source, /fitLayout|alignDesignLayout|setScale|SIZE_CHANGED|pageTransform|skillsWidget|paperWidget/);
});

test('展示栏压缩 90px 全部让给技能描述列表，底边仍钉在奖励条上沿', () => {
    const named = name => prefab.find(item => item.__type__ === 'cc.Node' && item._name === name);
    const size = name => component(named(name), 'cc.UITransform')._contentSize;
    const widget = name => component(named(name), 'cc.Widget');
    const cardTop = size('CardUpgrade').height / 2;
    const COMPACT = 90;
    // 展示栏 = 卡顶到米色纸面上沿（立绘 / 名字 / 品质职业 / 战力都在这段里）。
    const paperTop = cardTop - widget('BodyPaper')._top;
    assert.equal(cardTop - paperTop, 512, '展示栏由 602 压到 512');
    assert.equal(602 - (cardTop - paperTop), COMPACT, '让出的高度就是 90（70 + 立绘再让 20）');

    // 技能面板顶边随之上移，底边（0~1 比例，钉在奖励条上沿）不动 ⇒ 整体长高 90。
    const panelTop = cardTop - widget('SkillsPanel')._top;
    const panelHeight = size('SkillsPanel').height;
    assert.equal(panelHeight, 183.73913043478262 + COMPACT, '技能面板整体长高 90');
    assert.equal(widget('SkillsPanel')._bottom, 0.21739130434782608, '底边比例不变，跟着画布底部走');

    // 描述视口吃满「面板高 - 技能栏高」，正是多出来的那 90px。
    const headerHeight = size('SkillHeader').height;
    assert.equal(size('MilestoneViewport').height, panelHeight - headerHeight);
    assert.equal(size('MilestoneViewport').height, 42.73913043478262 + COMPACT, '描述视口由 42.74 涨到 132.74');
    assert.equal(size('MilestoneEmpty').height, size('MilestoneViewport').height, '空态占位跟着视口一起长');

    // 展示栏内部：顶边仍贴卡顶，战力牌与纸面上沿、属性区与纸面上沿的相对间距不因压缩而变化。
    const regionHeight = size('TopRegion').height;
    const regionCenter = cardTop - regionHeight / 2;
    assert.equal(regionCenter, named('TopRegion')._lpos.y, 'TopRegion 位置与顶边对齐一致');
    const headerCenter = regionCenter + named('Header')._lpos.y;
    assert.equal(cardTop, headerCenter + size('Header').height / 2, '名字/立绘栏顶边仍贴住卡顶');
    assert.equal(size('Header').height, cardTop - paperTop, '展示栏高度 = Header 高度');
    const barBottom = regionCenter + named('PowerBar')._lpos.y - size('PowerBar').height / 2;
    assert.equal(barBottom - paperTop, 17, '战力牌底边仍距纸面上沿 17');
    const statsTop = regionCenter + named('StatsPanel')._lpos.y + size('StatsPanel').height / 2;
    assert.equal(paperTop - statsTop, 7, '属性区顶边仍在纸面以内 7');
    assert.ok(panelTop < statsTop - size('StatsPanel').height, '属性区整体落在纸面以内');

    // 上排（名字 / 品质 / 职业）到卡顶留 40 空：把上一版挤到 24 的留白还回来。
    const rowTop = headerCenter + named('NameLabel')._lpos.y + size('NameLabel').height / 2;
    assert.equal(cardTop - rowTop, 40, '上排留空 40');

    // 立绘等比缩小，高度贴着「战力牌顶 → 上排底」那段可用带（原版 390 对 388.5 的带）。
    // 锚点是 (0.5, 0)：`_lpos.y` 就是脚点，不是中心。
    const hero = named('Hero');
    const heroHeight = size('Hero').height * hero._lscale.y;
    const bandBottom = regionCenter + named('PowerBar')._lpos.y + size('PowerBar').height / 2;
    const bandTop = headerCenter + named('QualityDiamond')._lpos.y - size('QualityDiamond').height / 2;
    assert.equal(heroHeight, 318, '立绘可见高度 390 → 318');
    assert.ok(Math.abs(heroHeight - (bandTop - bandBottom)) <= 1, '立绘高度 ≈ 可用带高度');
    assert.equal(hero._lscale.x, hero._lscale.y, '等比缩放，别拉扁');
    assert.equal(headerCenter + hero._lpos.y - bandBottom, 12, '脚点仍距战力牌顶 12');

    // spine 预览只认代码里的归一高度（`cardPreviewFactor` 会抵消节点缩放），
    // 静态立绘只认节点缩放 ⇒ 两处必须是同一个 318。
    const source = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');
    assert.match(source, /const HERO_PREVIEW_HEIGHT = 318;/, 'spine 归一高度要跟着立绘高度');
});


test('技能链按真实解锁状态切换标签、锁和角标，重复渲染不会残留上一种状态', () => {
    const { page } = createPage();
    const slot = createSlotStub();
    page.renderHexSlot(slot, null, 0);
    assert.equal(slot.nameLabel.string, CARD_LINEUP_TEXTS.detailChainLocked);
    assert.equal(slot.lockRoot.active, true);
    assert.equal(slot.skillArt.node.active, true, '图标统一共用，未配置格也不留灰底');
    assert.equal(slot.namePlate.node.active, false);
    assert.equal(slot.badgeSprite.node.active, false);
    assert.equal(slot.interactable, false);
    page.renderHexSlot(slot, { unlocked: true, empty: false, unlockLevel: 3, tier: 2, name: '灵巧投掷' }, 0);
    assert.equal(slot.nameLabel.string, '灵巧投掷');
    assert.equal(slot.nameTransform.width, 64);
    assert.equal(slot.lockRoot.active, false);
    assert.equal(slot.namePlate.node.active, true);
    assert.equal(slot.badgeSprite.node.active, true);
    assert.equal(slot.badgeLabel.string, '2', '角标是技能阶数（tier），不是解锁等级 3');
    assert.equal(slot.interactable, true);
    page.renderHexSlot(slot, { unlocked: false, empty: false, unlockLevel: 6, tier: 0, name: '铁质飞镖' }, 1);
    assert.equal(slot.nameLabel.string, '6级解锁');
    assert.equal(slot.nameTransform.width, 114);
    assert.equal(slot.skillArt.node.active, true);
    assert.equal(slot.lockRoot.active, true);
    assert.equal(slot.namePlate.node.active, false);
    assert.equal(slot.badgeSprite.node.active, false);
    assert.equal(slot.badgeLabel.string, '');
    page.renderHexSlot(slot, { unlocked: true, empty: false, unlockLevel: 0, tier: 1, name: '克制' }, 1);
    assert.equal(slot.nameLabel.string, '克制');
    assert.equal(slot.nameTransform.width, 60);
    assert.equal(slot.lockRoot.active, false);
    assert.equal(slot.namePlate.node.active, true);
    assert.equal(slot.badgeSprite.node.active, true, '解锁等级 0 也要按阶数挂角标');
    assert.equal(slot.badgeLabel.string, '1');
    page.renderHexSlot(slot, { unlocked: true, empty: true, unlockLevel: 99, tier: 0, name: '占位' }, 1);
    assert.equal(slot.nameLabel.string, CARD_LINEUP_TEXTS.detailChainLocked);
    assert.equal(slot.lockRoot.active, true);
    assert.equal(slot.namePlate.node.active, false);
    assert.equal(slot.interactable, false);
    assert.equal(slot.hexSprite.spriteFrame, 'gray', '底图预绑，运行时不再覆盖为旧绿色技能图');
});

test('技能格按技能名贴六边形技能图标，空占位格清掉上一格的图', () => {
    const { page } = createPage();
    const slot = createSlotStub();
    skillIconFrames.set('灵巧投掷', 'frame:灵巧投掷');
    page.renderHexSlot(slot, { unlocked: true, empty: false, unlockLevel: 3, tier: 2, name: '灵巧投掷' }, 0);
    assert.equal(slot.skillArt.spriteFrame, 'frame:灵巧投掷', '有图就换掉 prefab 里烘焙的占位图');
    assert.equal(slot.skillArt.node.active, true);

    // 同一格复用给「没配技能」：图必须清掉，不然看着像这一格也有技能。
    page.renderHexSlot(slot, { unlocked: true, empty: true, unlockLevel: 99, tier: 0, name: '占位' }, 1);
    assert.equal(slot.skillArt.spriteFrame, null);
    assert.equal(slot.skillArt.node.active, true, '格子底由 hexSprite 画，图标层不隐藏');

    // 换成另一张已到货的技能：当场换图（不必等异步回调）。
    skillIconFrames.set('横扫', 'frame:横扫');
    page.renderHexSlot(slot, { unlocked: true, empty: false, unlockLevel: 0, tier: 1, name: '横扫' }, 0);
    assert.equal(slot.skillArt.spriteFrame, 'frame:横扫');
});

test('技能格子按列表索引复用，切卡后点击当前技能，空态清空列表', () => {
    const { page, chainCounts, intents } = createPage();
    const chain = Array.from({ length: 5 }, (_, index) => ({
        skillId: 100 + index, name: `技能${index}`, unlocked: index < 2, unlockLevel: index * 3, tier: index < 2 ? index + 1 : 0, empty: false,
    }));
    page.renderDetail({ stats: [], chain, milestones: [] });
    assert.deepEqual(chainCounts, [5]);
    const slot = createSlotStub();
    const handlers = new Set<Function>();
    const node = { getComponent: () => slot, on: (_event, callback) => handlers.add(callback) };
    page.chainScroll.onItemInitFn(node);
    page.renderHexSlot(slot, chain[4], 4);
    assert.equal(slot.nameLabel.string, '12级解锁');
    assert.equal(slot.skillArt.node.active, true);
    page.renderHexSlot(slot, chain[0], 0);
    assert.equal(slot.nameLabel.string, '技能0');
    assert.equal(slot.skillArt.node.active, true, '首格也共用同一张技能图标（暂无专属图）');
    page.renderHexSlot(slot, chain[1], 1);
    assert.equal(slot.namePlate.spriteFrame, 'purple');
    assert.equal(slot.namePlateTransform.width, 68);
    assert.equal(slot.namePlateTransform.height, 31);
    assert.equal(slot.badgeTransform.width, 32.4);
    assert.equal(slot.badgeWidget.left, 75.8);
    page.renderHexSlot(slot, chain[0], 0);
    assert.equal(slot.namePlate.spriteFrame, 'blue');
    assert.equal(slot.namePlateTransform.width, 72);
    assert.equal(slot.namePlateTransform.height, 35);
    assert.equal(slot.badgeTransform.width, 36);
    assert.equal(slot.badgeWidget.left, 73);
    for (const handler of handlers) handler(slot);
    assert.equal((intents.at(-1) as { skillId: number }).skillId, 100);
    page.renderDetail({ stats: [], chain: [{ ...chain[0], skillId: 900, name: '新卡技能' }], milestones: [] });
    page.chainScroll.onItemInitFn(node);
    page.chainScroll.renderItemFn(node, 0);
    assert.equal(handlers.size, 1, '复用时不重复绑定 CLICK');
    for (const handler of handlers) handler(slot);
    assert.equal((intents.at(-1) as { skillId: number }).skillId, 900);
    page.onSkillClick();
    assert.equal((intents.at(-1) as { skillId: number }).skillId, 900, '独立技能入口从当前数据选择技能');
    page.renderDetail(null);
    assert.deepEqual(chainCounts, [5, 1, 0]);
});

/**
 * 2026-12-03 用户：「升级解锁技能的动画再关闭升级界面后回到卡牌详情再播放」。
 *
 * 病根是**顺序**：升级成功后控制器先刷新详情（技能链重画 ⇒ 判出「刚解锁」⇒ 立刻起播），
 * 再把成功弹窗盖上来 —— 演出整个在弹窗底下演完，玩家关掉弹窗只看到锁已经没了。
 * 这条用例把状态机真跑一遍：关闸期间只登记，`onReveal` 放行后才起，且只起一次。
 */
test('解锁演出：成功弹窗盖上来时只登记不播，关掉回到详情页才起', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};

    const played: number[] = [];
    const slot = createSlotStub({ played });
    // 虚拟列表的真实入口：`refreshList` 逐格回调 `renderItemFn`，格子里就是这一格的数据。
    const renderItemFn = page.chainScroll.renderItemFn;
    page.chainScroll = {
        refreshList(count: number) {
            for (let index = 0; index < count; index += 1) renderItemFn({ getComponent: () => slot }, index);
        },
    };
    // 头部与属性刷光与本用例无关（它们各自有用例钉），这里只留下「技能链 + 演出」这条链。
    page.renderHeader = () => {};
    page.startStatShine = () => {};

    const locked = { empty: false, skillId: 101, name: '超视孢子', unlocked: false, unlockLevel: 3, tier: 0 };
    const unlocked = { ...locked, unlocked: true };
    const state: any = {
        cardId: '1', level: 1, phase: 'ready', status: null, materials: { card: null, exp: null },
        detail: { stats: [], chain: [locked], milestones: [], critDamageGain: 0 },
    };

    page.render(state);
    assert.deepEqual(played, [], '首次打开只记录锁定态，不播（玩家没见过这把锁）');

    // 控制器在刷新详情之前关闸（`holdSkillUnlock` output 的落点）。
    page.holdSkillUnlock();
    page.render({ ...state, level: 2, detail: { ...state.detail, chain: [unlocked] } });
    assert.deepEqual(played, [], '成功弹窗马上就要盖上来，这一拍绝不能起播');
    assert.ok(page.heldSkillUnlock.has(101), '「刚解锁」要攒着等回到详情页');

    // 弹窗关掉、本页重新露出。
    page.onReveal();
    const timer = page.timers[page.timers.length - 1];
    assert.ok(timer && Math.abs(timer.delay - 0.2) < 1e-6, '放行要错开成功弹窗的离场淡出');
    timer.callback();
    assert.deepEqual(played, [101], '回到详情页才播，且只播一次');
    assert.equal(page.heldSkillUnlock.size, 0, '播过就出队');
    assert.equal(page.unlockHeld, false, '闸门放行后要复位，否则下一次升级永远不播');
});

/**
 * 2026-12-04 用户：「没看到技能解锁动画」（升级成功弹窗停了一会儿才关）。
 *
 * 关闸时排的那条 `SKILL_UNLOCK_HOLD_FALLBACK`（3s）本是「成功弹窗因美术缺失根本没弹出来」的保险。
 * 但玩家看成功弹窗（等级 / 属性 / 增益条）本来就会超过 3s ⇒ 兜底一响就**在弹窗底下**把演出
 * 整段演完，等真的 `onReveal` 回来手里已经空了，于是「关掉升级界面再播放」一次都看不到。
 * 口径：**真的被盖住**就把兜底撤掉 —— `onReveal` 一定会来（`PopupManager._refreshCover`）。
 */
test('成功弹窗真的盖上来时撤掉兜底定时，演出留到关窗之后才起', () => {
    const { page } = createPage();
    page.holdSkillUnlock();
    assert.equal(page.timers.length, 1, '关闸先排一条兜底');
    assert.equal(page.timers[0].delay, 3, '兜底是 3s');

    page.onCover();
    assert.equal(page.timers.length, 0, '被盖住就不能再靠兜底：否则演出在弹窗底下演完');
    assert.equal(page.unlockHeld, true, '闸门还关着，等 onReveal');

    page.onReveal();
    assert.equal(page.timers.length, 1, '重新露出才排放行');
    assert.ok(Math.abs(page.timers[0].delay - 0.2) < 1e-6);
});

/**
 * 2026-12-03 用户：「卡牌升级界面 生命值和攻击力这类属性框也需要播放刷光特效，刷光，再刷新新的 UI 数字」。
 *
 * 病根同样是**顺序**：升级成功后控制器先 `confirm(新等级)` 再 `refresh()`，
 * 两拍都把新属性写了出去，而刷光在 loading / 成功弹窗底下就扫完了 —— 玩家关掉弹窗
 * 只看到数字已经变了。口径改成：**成功弹窗盖着不换 → 回场起扫（框里仍是旧值）
 * → 扫完那一拍才换**。刷光本身在 `card-stat-shine.test.ts` 里钉，这里只钉时序。
 */
test('升级回场：属性框先刷光，扫完才刷新新数字', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    page.renderHeader = () => {};
    // 光带要引擎节点，用例里只关心「谁在什么时候写数字」，起扫这一拍按已起扫处理。
    page.startStatShine = () => {};

    const statLines = (hp: string, attack: string) => [
        { key: 'hp', value: hp, gain: '' },
        { key: 'attack', value: attack, gain: '' },
        { key: 'buildHp', value: '0', gain: '' },
        { key: 'range', value: '0', gain: '' },
        { key: 'speed', value: '0', gain: '' },
    ];
    const state = (cardId: string, level: number, hp: string, attack: string) => ({
        cardId, level, phase: 'ready', status: null, materials: { card: null, exp: null },
        detail: { stats: statLines(hp, attack), chain: [], milestones: [], critDamageGain: 0 },
    });

    page.render(state('1', 1, '45', '14'));
    assert.equal(page.statHpValue.string, '45', '常态照写');

    // 控制器在刷新详情之前关闸（与解锁演出同一个 output），随后等级与属性一起换新。
    page.holdSkillUnlock();
    page.render(state('1', 2, '60', '21'));
    assert.equal(page.statHpValue.string, '45', '成功弹窗盖着：属性框必须还是升级前的旧值');
    assert.equal(page.statAttackValue.string, '14');

    // 材料回包 / 状态重发又刷一拍：夹住期间不许抢先写。
    page.render(state('1', 2, '60', '21'));
    assert.equal(page.statHpValue.string, '45', '夹住期间任何刷新都不许换代');

    // 关掉成功弹窗、回到详情页：这一拍起扫，数字仍然不动。
    page.onReveal();
    page.timers[page.timers.length - 1].callback();
    assert.equal(page.statHpValue.string, '45', '光正在扫：框里还是旧值');
    assert.equal(page.statAttackValue.string, '14');

    // 扫完那一拍（`update` 的落点）。
    page.applyPendingStatSwap();
    assert.equal(page.statHpValue.string, '60', '光扫完才换新数字');
    assert.equal(page.statAttackValue.string, '21');
    assert.equal(page.pendingStatSwap, null, '换过就出队，下一拍不能再写一遍');
});

test('升级夹住的待换数值不串到另一张卡上', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    page.renderHeader = () => {};
    page.startStatShine = () => {};
    const state = (cardId: string, level: number, hp: string) => ({
        cardId, level, phase: 'ready', status: null, materials: { card: null, exp: null },
        detail: { stats: [{ key: 'hp', value: hp, gain: '' }], chain: [], milestones: [], critDamageGain: 0 },
    });

    page.render(state('1', 1, '45'));
    page.holdSkillUnlock();
    page.render(state('1', 2, '60'));
    assert.equal(page.statHpValue.string, '45', '升级途中还夹着旧值');

    page.render(state('2', 1, '88'));
    assert.equal(page.statHpValue.string, '88', '换卡立刻写新卡的真值 —— 夹住的那份属于上一张卡');
    assert.equal(page.pendingStatSwap, null, '换卡要作废待换数值');
});

test('升级表不再重复导出名称时，每个可升级档的材料行都显示 pvpCard 卡名', () => {
    const { page } = createPage();
    for (const field of ['matCardCountLabel', 'matCardItemLabel', 'matExpCountLabel', 'matExpItemLabel',
        'levelTransitionLabel', 'hintLabel', 'matCardIcon', 'matExpIcon']) page[field] = {};
    const names = new Map(readRefRows('pvpCard').map(row => [String(row.id), row.name]));
    const table = buildCardLevelUpTable(readRefRows('cardLevelUp'));
    let rendered = 0;
    for (const [id, levels] of table) {
        page.renderedCardName = names.get(id);
        for (const target of levels.keys()) {
            if (target === 0) continue;
            const status = evaluateUpgrade(table, id, target - 1, () => 0);
            page.renderStatus(status, 'ready');
            assert.equal(page.matCardItemLabel.string, names.get(id), id + '/' + target);
            rendered++;
        }
    }
    assert.equal(rendered, 35 * 50);
});
