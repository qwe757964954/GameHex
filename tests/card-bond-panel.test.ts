import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildBondDetail, cardMatchesTally, tallyNumericId } from '../assets/script/app/card/CardBondDetail';
import { ZCCardTallyKind, type ZCDeckCard } from '../assets/script/app/card/CardLineupTypes';
import { listBonds, type ZCBond } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { parseBondRules } from '../assets/script/app/zcds/model/ZCPvpTableParser';
import { cardArtConfig } from './helpers/card-art-config';
import { assetPath } from './helpers/asset-paths';
import { readRefRows } from './helpers/ref-kvc';

/** 面板测试用的最小卡：只带羁绊需要的 id / traits / 品级 / 类型。 */
function card(id: string, attack: number | undefined, camp: number | undefined): ZCDeckCard {
    return { id, name: id, type: 2, rarity: 1, traits: attack === undefined ? undefined : { attack, camp } } as unknown as ZCDeckCard;
}

const BONDS: readonly ZCBond[] = [
    {
        id: 5, name: '破阵先锋', trait: 'attack', target: 2,
        tiers: [
            { threshold: 2, text: '出战2个：战士移动速度+20%' },
            { threshold: 4, text: '出战4个：战士攻击生命值低于50%的目标时，伤害+35%' },
            { threshold: 6, text: '出战6个：战士击杀目标后，攻击力+30%，移动速度+50%，持续4秒' },
        ],
    },
];

const TALLY = { kind: ZCCardTallyKind.Class as const, key: 'warrior', name: '战士', count: 2, reached: true };

function detailOf(sortedCards: readonly ZCDeckCard[], deck: readonly ZCDeckCard[], heroLevels?: ReadonlyMap<string, number>) {
    return buildBondDetail({
        tally: TALLY,
        deck,
        catalog: sortedCards,
        sortedCards,
        fragments: new Map(),
        heroLevels,
        heroListKnown: !!heroLevels,
        fallbackLevel: 3,
        bonds: BONDS,
        art: cardArtConfig,
    });
}

test('羁绊面板：已上阵数 / 总数按同一套标签口径统计', () => {
    const deck = [card('1001', 2, 1), card('1002', 2, 1)];
    const catalog = [card('1001', 2, 1), card('1002', 2, 1), card('1003', 2, 2), card('1004', 1, 1)];
    const detail = detailOf(catalog, deck);
    assert.equal(detail.name, '战士');
    assert.equal(detail.deployed, 2);
    assert.equal(detail.total, 3, '目录里 3 张战士（含没上阵的那张）');
    assert.deepEqual(detail.cards.map((item) => item.card.id), ['1001', '1002', '1003'],
        '小卡只列该标签，组内沿用卡库顺序');
    assert.deepEqual(detail.cards.map((item) => item.onField), [true, true, false]);
});

test('羁绊小卡依次显示出战、已解锁和未解锁，组内保留卡库排序', () => {
    const cards = ['locked-a', 'owned-a', 'field-a', 'locked-b', 'field-b', 'owned-b']
        .map((id) => card(id, 2, 1));
    const detail = detailOf(cards, [cards[2], cards[4]], new Map([
        ['field-a', 1], ['field-b', 1], ['owned-a', 4], ['owned-b', 1],
    ]));
    assert.deepEqual(detail.cards.map((item) => item.card.id),
        ['field-a', 'field-b', 'owned-a', 'owned-b', 'locked-a', 'locked-b']);
});

test('羁绊面板：三档按上阵数点亮，未达成的档仍要出文案', () => {
    const deck = [card('1001', 2, 1), card('1002', 2, 1)];
    const detail = detailOf(deck, deck);
    assert.equal(detail.tiers.length, 3);
    assert.deepEqual(detail.tiers.map((tier) => tier.reached), [true, false, false]);
    assert.equal(detail.tiers[0].threshold, 2);
    assert.match(detail.tiers[1].text, /出战4个/);
});

test('羁绊面板：职业标签反查数字 id，无 traits 的卡按坦克兜底（与图标行同口径）', () => {
    assert.equal(tallyNumericId(TALLY), 2);
    assert.equal(tallyNumericId({ kind: ZCCardTallyKind.Camp, key: 'penzai', name: '盆栽', count: 0, reached: false }), 3);
    assert.equal(cardMatchesTally(card('2001', undefined, undefined), {
        kind: ZCCardTallyKind.Class, key: 'tank', name: '坦克', count: 0, reached: false,
    }), true, '金矿这类没有 traits 的卡在职业维度算坦克');
    assert.equal(cardMatchesTally(card('2001', undefined, undefined), {
        kind: ZCCardTallyKind.Camp, key: 'huaguo', name: '花果', count: 0, reached: false,
    }), false, '阵营维度没有兜底，无 traits 即不属于任何阵营');
});

test('真实 pvpBond：8 条羁绊各 3 档，档位门槛递增且文案带「出战N个」', () => {
    const bonds = listBonds(parseBondRules(readRefRows('pvpBond')));
    assert.equal(bonds.length, 8, '4 职业 + 4 阵营');
    const attacks = bonds.filter((bond) => bond.trait === 'attack').map((bond) => bond.target).sort();
    const camps = bonds.filter((bond) => bond.trait === 'camp').map((bond) => bond.target).sort();
    assert.deepEqual(attacks, [1, 2, 3, 4], '射手 / 战士 / 法师 / 坦克各一条');
    assert.deepEqual(camps, [1, 2, 3, 4], '花果 / 蘑菇 / 盆栽 / 僵尸各一条');
    for (const bond of bonds) {
        assert.equal(bond.tiers.length, 3, `${bond.name} 应有 3 档`);
        const thresholds = bond.tiers.map((tier) => tier.threshold);
        assert.deepEqual([...thresholds].sort((a, b) => a - b), thresholds, `${bond.name} 的档位要递增`);
        assert.ok(bond.tiers.every((tier) => tier.text.includes('出战')), `${bond.name} 的文案要带出战数`);
    }
});

test('pvpBond 每行的 modifierId 都能落到修改器表，且属性词条已映射', () => {
    const rules = parseBondRules(readRefRows('pvpBond'));
    const modifiers = new Map(readRefRows('skillAttrModifier').map((row) => [Number(row.id), row]));
    const attrKeys = new Set(readRefRows('pvpAttrMap').map((row) => String(row.legacyKey)));
    assert.equal(rules.length, 24, '8 条羁绊 × 3 档，一行一档');
    for (const rule of rules) {
        assert.ok(rule.modifierIds.length > 0, `${rule.name} 档${rule.threshold} 至少要挂一个修改器`);
        for (const modifierId of rule.modifierIds) {
            const modifier = modifiers.get(modifierId);
            assert.ok(modifier, `${rule.name} 档${rule.threshold} 的修改器 ${modifierId} 不在 skillAttrModifier`);
            for (const operation of modifier!.modify as Array<{ type: string; data: Record<string, unknown> }>) {
                //  `羁绊机制` 是还没落地系统的档位，只承载文案与结构化参数，不参与结算。
                if (operation.type === '羁绊机制') continue;
                assert.ok(operation.type === '修改属性' || operation.type === '替换属性',
                    `修改器 ${modifierId} 用了未知 type「${operation.type}」`);
                for (const key of Object.keys(operation.data)) {
                    assert.ok(attrKeys.has(key), `修改器 ${modifierId} 的词条「${key}」不在 pvpAttrMap`);
                }
            }
        }
    }
});

test('羁绊详情面板预制体：根挂 CardBondPage，三档 Label + Grid 容器 + 小卡预制体', () => {
    const prefabPath = assetPath('ui/card/CardBond.prefab');
    const prefab = JSON.parse(readFileSync(prefabPath, 'utf8')) as Array<Record<string, any>>;
    const at = (id: number) => prefab[id];
    const nodeNamed = (name: string) => prefab.find((item) => item.__type__ === 'cc.Node' && item._name === name);

    const root = nodeNamed('CardBond');
    assert.ok(root, '预制体根节点必须是 CardBond');
    const script = root!._components
        .map((ref: { __id__: number }) => at(ref.__id__))
        .find((component: Record<string, any>) => typeof component.popupLayer === 'number');
    assert.ok(script, '根节点必须挂 CardBondPage（PopupBase 的 popupLayer 字段）');
    assert.equal(script!.closeOnBlank, true, '点空白关闭走基类默认');
    assert.equal(script!.motionEnabled, true, '开合过渡走基类默认');
    assert.equal((script!.tierLabels as unknown[]).length, 3, '三档文案各一个 Label');
    assert.ok(script!.icon && script!.nameLabel && script!.countLabel && script!.cardArea && script!.emptyLabel);
    assert.equal(script!.cardItem.__expectedType__, 'cc.Prefab');
    assert.equal(script!.closeButton, undefined, '羁绊详情只需点空白关闭');
    assert.equal(nodeNamed('CloseBtn'), undefined);

    const titleMeta = JSON.parse(readFileSync('assets/resources/image/common/ui/panel/title.png.meta', 'utf8')) as { uuid: string };
    const titlePlate = nodeNamed('TitlePlate')!;
    const titleSprite = titlePlate._components
        .map((ref: { __id__: number }) => at(ref.__id__))
        .find((component: Record<string, any>) => component.__type__ === 'cc.Sprite');
    assert.equal(titleSprite!._spriteFrame.__uuid__, `${titleMeta.uuid}@f9941`, '标题木牌统一引用公共 420 title');
    const titleSize = titlePlate._components
        .map((ref: { __id__: number }) => at(ref.__id__))
        .find((component: Record<string, any>) => component.__type__ === 'cc.UITransform')!._contentSize;
    assert.deepEqual([titleSize.width, titleSize.height], [646, 139], '换公共皮后保留原 646×139 布局尺寸');
    for (const ref of script!.tierLabels) {
        const label = at(ref.__id__);
        const row = at(label.node.__id__);
        const transform = row._components.map((item: { __id__: number }) => at(item.__id__))
            .find((item: Record<string, unknown>) => item.__type__ === 'cc.UITransform');
        assert.ok(transform._contentSize.height >= label._lineHeight * 2, '每档须容纳两行效果说明');
    }
    assert.equal(script!.tierStatusLabels.length, 3);
    assert.equal(script!.tierBadges.length, 3);
    assert.equal(script!.tierFills.length, 3);
    for (const [index, ref] of script!.tierFills.entries()) {
        const fill = at(ref.__id__);
        const badge = at(script!.tierBadges[index].__id__);
        assert.equal(fill._type, 3, '进度条使用 FILLED');
        assert.equal(fill._fillType, 0, '进度从左向右填充');
        assert.equal(at(fill.node.__id__)._parent.__id__, badge.node.__id__, '进度条随对应档位隐藏');
    }
    assert.equal(script!.reachedIcons.length, 3);
    assert.equal(script!.lockedIcons.length, 3);

    const area = nodeNamed('CardArea');
    assert.equal(at(at(script!.cardBounds.__id__).node.__id__), area, '均分槽宽使用卡区自身宽度');
    const layout = (area!._components.map((ref: { __id__: number }) => at(ref.__id__)))
        .find((component: Record<string, any>) => component.__type__ === 'cc.Layout');
    assert.ok(layout, '卡区必须挂 Grid Layout');
    assert.equal(layout!._layoutType, 3, 'GRID');
    assert.equal(layout!._constraintNum, 4, '每行最多四张卡');
    assert.equal(layout!._resizeMode, 1, '卡区高度跟随内容');
    const scroll = at(script!.cardScroll.__id__);
    assert.equal(scroll.__type__, 'cc.ScrollView');
    assert.equal(scroll.vertical, true);
    assert.equal(scroll.horizontal, false);
    assert.equal(at(scroll._content.__id__), area);
    assert.ok(at(area!._parent.__id__)._components.some((ref: { __id__: number }) => at(ref.__id__).__type__ === 'cc.Mask'));

    const stray = prefab.filter((item) => item.__type__ === 'cc.Node' && '_children' in item && item._layer !== 33554432);
    assert.equal(stray.length, 0, 'UI 节点必须落在 33554432');

    //  `_parent` 必须是节点引用，写裸整数会让引擎拿到 number 当父节点，实例化后一 setParent 就抛
    //  `Cannot read properties of undefined` —— 弹窗点了没反应就是这么来的，这里锁死双向一致。
    for (const [index, item] of prefab.entries()) {
        if (item.__type__ !== 'cc.Node') continue;
        const parent = item._parent;
        if (item === root) {
            assert.equal(parent, null, '根节点 _parent 必须是 null');
            continue;
        }
        assert.ok(parent && typeof parent === 'object' && typeof parent.__id__ === 'number',
            `节点 ${item._name} 的 _parent 必须是 {"__id__":N}`);
        const parentNode = at(parent.__id__);
        assert.equal(parentNode.__type__, 'cc.Node', `节点 ${item._name} 的父必须是节点`);
        assert.ok((parentNode._children as Array<{ __id__: number }>).some((ref) => ref.__id__ === index),
            `节点 ${item._name} 必须出现在父 ${parentNode._name} 的 _children 里`);
    }
});
