import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as MatchTypes from '../assets/script/app/matching/MatchTypes';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { createControllerContext } from './helpers/controller-context';
import { loadMatchIcons } from './helpers/sprite-frame-cache';

test('matching page destruction clears local state without accessing destroyed child nodes', () => {
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/matching/MatchingPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require(name: string) {
        if (name === 'cc') return { Component: class {}, _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} } };
        if (name === './MatchTypes') return MatchTypes;
        return {};
    } });
    const page = new exports.MatchingPage();
    page.waveNodes = [{ node: { set active(_v: boolean) { throw new Error('destroyed'); } } }];
    assert.doesNotThrow(() => page.onDestroy());
    assert.equal(page.waveNodes.length, 0);
});

function playerFixture(waitForAsset?: (path: string) => boolean, withSearchBar = false) {
    let complete!: () => void;
    let loading!: () => void;
    const ready = new Promise<void>(resolve => { complete = resolve; });
    const started = new Promise<void>(resolve => { loading = resolve; });
    const scope = new ResourceScope('matching');
    const paths: string[] = [];
    const context = createControllerContext();
    const { MatchIcons } = loadMatchIcons();
    const icons = new MatchIcons({ ...context.assets,
        async load(path, Type, options) {
            assert.equal(options?.scope, scope);
            paths.push(path);
            loading();
            if (waitForAsset?.(path)) await ready;
            const frame = new Type();
            Object.assign(frame as object, { assetPath: path });
            return frame;
        },
    }, scope);
    function load(file: 'MatchPlayerItem' | 'MatchCardSlot') {
        const exports: Record<string, any> = {};
        runInNewContext(ts.transpileModule(readFileSync(`assets/script/app/matching/${file}.ts`, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText, { exports, require(name: string) {
            if (name === 'cc') return { Component: class { isValid = true; node = { active: true }; }, Vec3: class { set() {} },
                UITransform: class {},
                Color: class { constructor(..._args: number[]) {} },
                Label: class {},
                Tween: { stopAllByTarget() {} },
                game: { totalTime: 0 },
                _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} } };
            if (name.endsWith('/ArtPaths')) return {
                ARTIFACT_ART_ROOT: 'artifacts', ICON_ART_ROOT: 'icons', MATCH_ART_ROOT: 'matching', MATCH_SLOT_BARS: ['bar'],
                MATCH_SLOT_PILLS: ['pill'], MATCH_SEARCH_BARS: withSearchBar ? ['searchbar'] : [], MATCH_SLOT_TINTS: [[0, 0, 0]],
                MATCH_CARD_FRAME_ART: { blue: 'frame' },
            };
            if (name === './MatchSlots') return { normalizeMatchSlotIndex: () => 0 };
            if (name === './MatchTypes') return MatchTypes;
            return {};
        } });
        return exports[file];
    }
    const PlayerItem = load('MatchPlayerItem');
    const item = new PlayerItem();
    let writes = 0;
    const barTransform = {
        width: 0,
        height: 0,
        setContentSize(width: number, height: number) { this.width = width; this.height = height; },
    };
    const sprite = { node: { getComponent: () => barTransform }, set spriteFrame(_value: unknown) { writes++; } };
    const cardList = { count: 0, renderItemFn: (_node: unknown, _index: number) => {},
        refreshList(count: number) { this.count = count; }, scrollToTop() {} };
    Object.assign(item, { barFrame: sprite, powerBg: sprite, trophyBg: sprite, avatar: sprite,
        artifactIcon: { node: { active: false }, spriteFrame: null },
        searchAvatar: { color: null, node: { active: false } },
        contentRoot: { active: true },
        nameLabel: {}, trophyLabel: {}, powerValueLabel: {},
        searchIcon: { node: { active: false, position: {}, setPosition() {} } }, cardList });
    item.initialize(icons.load);
    item.onLoad();
    return { item, cardList, barTransform, load, complete, started, scope, paths, icons, get writes() { return writes; } };
}

test('信息条销毁使配色和内容加载失效，迟到图标不再写组件', async () => {
    const h = playerFixture(() => true);
    const slot = h.item.applySlot(0);
    const content = h.item.refresh({ name: '我方', trophy: 0, power: 0, avatarIcon: 'avatar', cards: [] });
    await h.started;
    h.item.isValid = false;
    h.item.onDestroy();
    assert.equal(h.scope.disposed, false);
    h.complete();
    await Promise.all([slot, content]);
    assert.equal(h.writes, 0);
    assert.equal(h.cardList.count, 0);
    h.scope.dispose();
});

test('信息条仍存活时正常应用异步图标', async () => {
    const h = playerFixture();
    await h.item.applySlot(0);
    assert.equal(h.writes, 3);
});

test('信息条底图九宫格化后按搜索态显式切换节点尺寸，未加载搜索条时保持普通高度', async () => {
    const h = playerFixture(undefined, true);
    await h.item.applySlot(0);
    assert.deepEqual([h.barTransform.width, h.barTransform.height], [638, 205]);
    h.item.setSearching(true);
    assert.deepEqual([h.barTransform.width, h.barTransform.height], [638, 147]);
    h.item.setSearching(false);
    assert.deepEqual([h.barTransform.width, h.barTransform.height], [638, 205]);
    h.scope.dispose();

    const fallback = playerFixture();
    await fallback.item.applySlot(0);
    fallback.item.setSearching(true);
    assert.deepEqual([fallback.barTransform.width, fallback.barTransform.height], [638, 205]);
    fallback.scope.dispose();
});

test('匹配信息条按参战方渲染神器，旧请求不能覆盖复用后的槽位', async () => {
    const h = playerFixture(path => path.includes('old-artifact'));
    const base = { name: '', trophy: 0, power: 0, avatarIcon: '', cards: [] };
    const stale = h.item.refresh({ ...base, artifactIcon: 'old-artifact' });
    await h.started;
    await h.item.refresh({ ...base, artifactIcon: 'new-artifact' });
    assert.equal(h.item.artifactIcon.node.active, true);
    assert.match(h.item.artifactIcon.spriteFrame.assetPath, /^artifacts\/new-artifact\//);
    await h.item.refresh({ ...base, artifactIcon: '' });
    h.complete();
    await stale;
    assert.equal(h.item.artifactIcon.node.active, false);
    assert.equal(h.item.artifactIcon.spriteFrame, null);
});

test('信息条把八张卡牌交给虚拟列表，滚到末尾时同一个条目可重绘', async () => {
    const h = playerFixture();
    const cards = Array.from({ length: 8 }, (_, index) => ({ rarity: 2, headRoot: 'heads', headIcon: `hero-${index}` }));
    await h.item.refresh({ name: '我方', trophy: 0, power: 0, avatarIcon: 'avatar', cards });
    assert.equal(h.writes, 1);
    assert.equal(h.cardList.count, 8);
    assert.deepEqual(h.paths, ['matching/avatar/spriteFrame']);
    const heroes: unknown[] = [];
    const cardSlot = { render(card: MatchTypes.MatchCardData, icons: unknown) {
        assert.equal(icons, h.icons.load);
        heroes.push(card.headIcon);
    } };
    const node = { getComponent() { return cardSlot; } };
    h.cardList.renderItemFn(node, 0);
    h.cardList.renderItemFn(node, 7);
    assert.deepEqual(heroes, ['hero-0', 'hero-7']);
    h.item.clear();
    assert.equal(h.cardList.count, 0);
});

test('卡牌格复用时先清空图标，并与信息条共用加载器', async () => {
    const h = playerFixture();
    const CardSlot = h.load('MatchCardSlot');
    const slot = new CardSlot();
    slot.hero = { spriteFrame: null };
    slot.frame = { spriteFrame: null };
    slot.badge = { spriteFrame: null, node: { active: false } };
    slot.levelLabel = { node: { active: false }, string: '' };

    await Promise.all([
        slot.render({ id: 'current', rarity: 'blue', headRoot: 'heads', headIcon: 'current', roleIcon: 'role', level: 3 }, h.icons.load),
        h.item.refresh({ name: '我方', trophy: 0, power: 0, avatarRoot: 'heads', avatarIcon: 'current', cards: [] }),
    ]);
    assert.equal(h.paths.filter(path => path === 'heads/current/spriteFrame').length, 1);
    assert.equal(slot.hero.spriteFrame.assetPath, 'heads/current/spriteFrame');
    assert.equal(slot.frame.spriteFrame.assetPath, 'matching/frame/spriteFrame');
    assert.equal(slot.badge.spriteFrame.assetPath, 'icons/role/spriteFrame');
    assert.equal(slot.badge.node.active, true);
    const last = slot.render({ id: 'last', rarity: 'blue', headRoot: 'heads', headIcon: 'last', roleIcon: '', level: 0 }, h.icons.load);
    assert.equal(slot.hero.spriteFrame, null);
    assert.equal(slot.frame.spriteFrame, null);
    assert.equal(slot.badge.spriteFrame, null);
    assert.equal(slot.badge.node.active, false);
    await last;
    assert.equal(slot.hero.spriteFrame.assetPath, 'heads/last/spriteFrame');
    assert.equal(slot.badge.spriteFrame, null);
    assert.equal(slot.badge.node.active, false);
    h.scope.dispose();
});

test('旧匹配的迟到图标和释放动作不影响新一轮匹配', async () => {
    const { MatchIcons } = loadMatchIcons();
    const { assets } = createControllerContext();
    const oldScope = new ResourceScope('old-matching');
    const nextScope = new ResourceScope('next-matching');
    const nextIcons = new MatchIcons(assets, nextScope);
    const frame = await nextIcons.load('avatar', 'matching');
    assert.ok(frame);
    let finishOld!: () => void;
    const waitForOld = new Promise<void>(resolve => { finishOld = resolve; });
    const oldIcons = new MatchIcons({ ...assets, async load(_path, Type) {
        await waitForOld;
        return new Type();
    } }, oldScope);
    const old = oldIcons.load('avatar', 'matching');
    await Promise.resolve();
    oldScope.dispose();
    finishOld();
    assert.equal(await old, null);
    assert.equal(await nextIcons.load('avatar', 'matching'), frame);
    nextScope.dispose();
    assert.equal(await nextIcons.load('avatar', 'matching'), null);
});

test('虚拟列表复用卡牌格后，旧图标晚到不能覆盖新卡牌', async () => {
    const h = playerFixture(path => path === 'heads/old/spriteFrame');
    const CardSlot = h.load('MatchCardSlot');
    const slot = new CardSlot();
    slot.hero = { spriteFrame: null };
    slot.frame = { spriteFrame: null };
    slot.badge = { spriteFrame: null, node: { active: false } };
    slot.levelLabel = { node: { active: false }, string: '' };
    const card = { id: 'old', rarity: 'blue', headRoot: 'heads', headIcon: 'old', roleIcon: '', level: 5 };
    const old = slot.render(card, h.icons.load);
    await h.started;
    await slot.render({ ...card, id: 'next', headIcon: 'next', level: 6 }, h.icons.load);
    h.complete();
    await old;
    assert.equal(slot.hero.spriteFrame.assetPath, 'heads/next/spriteFrame');
    assert.equal(slot.levelLabel.string, '6级', '复用格要跟着新卡牌换等级');
    h.scope.dispose();
});

test('卡牌右下角等级只认服务端：有值拼「N级」，0 整块隐藏', async () => {
    const h = playerFixture();
    const CardSlot = h.load('MatchCardSlot');
    const slot = new CardSlot();
    slot.hero = { spriteFrame: null };
    slot.frame = { spriteFrame: null };
    slot.badge = { spriteFrame: null, node: { active: false } };
    slot.levelLabel = { node: { active: false }, string: '' };

    await slot.render({ id: 'a', rarity: 2, headRoot: 'heads', headIcon: 'a', roleIcon: '', level: 12 }, h.icons.load);
    assert.equal(slot.levelLabel.string, '12级');
    assert.equal(slot.levelLabel.node.active, true);

    // 0 = 服务端还没回包（搜索阶段的我方条目）：不显示、不留空角标、不拿本地等级兜底。
    await slot.render({ id: 'b', rarity: 2, headRoot: 'heads', headIcon: 'b', roleIcon: '', level: 0 }, h.icons.load);
    assert.equal(slot.levelLabel.string, '');
    assert.equal(slot.levelLabel.node.active, false);
    h.scope.dispose();
});

test('匹配信息条预制体绑定带裁剪的横向虚拟列表和卡牌模板', () => {
    const prefab = JSON.parse(readFileSync('assets/resources/ui/matching/MatchPlayerItem.prefab', 'utf8'));
    const item = prefab.find((entry: object) => 'contentRoot' in entry && 'searchIcon' in entry);
    assert.ok(item);
    const artifact = prefab[item.artifactIcon.__id__];
    const artifactNode = prefab[artifact.node.__id__];
    assert.equal(artifact.__type__, 'cc.Sprite');
    assert.equal(artifact._spriteFrame, null);
    assert.equal(artifactNode._parent.__id__, item.contentRoot.__id__);
    assert.equal(artifactNode._active, false);
    const list = prefab[item.cardList.__id__];
    assert.equal(list.useVirtualList, true);
    assert.equal(list.direction, 1);
    const viewport = prefab[list.node.__id__];
    assert.ok(viewport._components.some((ref: { __id__: number }) => prefab[ref.__id__].__type__ === 'cc.Mask'));
    const content = prefab[list.content.__id__];
    assert.equal(content._children.length, 1);
    const root = prefab[content._children[0].__id__];
    const slot = root._components.map((ref: { __id__: number }) => prefab[ref.__id__])
        .find((component: object) => 'hero' in component && 'frame' in component && 'badge' in component);
    assert.ok(slot);
    for (const [key, name] of [['hero', 'Hero'], ['frame', 'Frame'], ['badge', 'Badge']]) {
        const sprite = prefab[slot[key].__id__];
        assert.equal(sprite.__type__, 'cc.Sprite');
        const node = prefab[sprite.node.__id__];
        assert.equal(node._name, name);
        const parent = prefab[node._parent.__id__];
        assert.equal(key === 'hero' ? prefab[parent._parent.__id__] : parent, root);
    }
    // 等级角标：白字描边，贴卡面右下角，且必须挂在卡牌模板根节点下（不是整条信息条上）。
    const level = prefab[slot.levelLabel.__id__];
    assert.equal(level.__type__, 'cc.Label');
    assert.equal(level._enableOutline, true);
    assert.equal(level._horizontalAlign, 2, '右对齐：数字贴着右下角往左排');
    const levelNode = prefab[level.node.__id__];
    assert.equal(levelNode._name, 'LevelLabel');
    assert.equal(prefab[levelNode._parent.__id__], root);
    const levelSize = prefab[levelNode._components[0].__id__];
    assert.equal(levelSize.__type__, 'cc.UITransform');
    assert.equal(levelSize._anchorPoint.x, 1);
    assert.equal(levelSize._anchorPoint.y, 0);
});

test('matching composition starts after mounting the child views and building the cover', () => {
    const code = readFileSync('assets/script/app/bootstrap/matching/MatchingComposition.ts', 'utf8');
    assert.match(code, /this\.listen\(MATCHING_EVENTS\.STATE,[^\n]*\)[\s\S]*?node\.setParent\(this\.host\);\s*this\.buildCover[^\n]*\n\s*controller\.start\(\);/);
});
