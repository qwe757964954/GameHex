import assert from 'node:assert/strict';
import test from 'node:test';
import { deployableLineupCards, sortLineupCards, type ZCCardSortFragment } from '../assets/script/app/card/CardLineupTypes';
import { cardArtConfig } from './helpers/card-art-config';
import { ZCCardType, type ZCDeckCard, type ZCCardRarity, type ZCAttackTrait } from '../assets/script/app/zcds/model/ZCCombatCatalog';

function card(id: string, rarity: ZCCardRarity = 1, attack: ZCAttackTrait = 4): ZCDeckCard {
    return { id, name: id, type: ZCCardType.Barracks, rarity, traits: { attack, camp: 1 } };
}

function sort(
    cards: readonly ZCDeckCard[],
    deployedIds: ReadonlySet<string>,
    heroLevels: ReadonlyMap<string, number>,
    fragments: ReadonlyMap<string, ZCCardSortFragment>,
    fallbackLevel?: number,
): string[] {
    return sortLineupCards({ cards, deployedIds, heroLevels, fragments, lineup: cardArtConfig.lineup, fallbackLevel })
        .map(item => item.id);
}

test('阵容页排除所有金矿类型，保留其余卡且不改动原阵型', () => {
    const cards = [card('archer'), { ...card('mine'), type: ZCCardType.Mine },
        { ...card('tower'), type: ZCCardType.Tower }, { ...card('another-mine'), type: ZCCardType.Mine }];
    assert.deepEqual(deployableLineupCards(cards).map(item => item.id), ['archer', 'tower'],
        '阵容页站台与布阵卡池共用「可上阵」口径');
    assert.equal(cards.length, 4);
});

test('状态优先于品质和等级：可解锁、已上阵、已解锁、有碎片未解锁、未获得', () => {
    const cards = [card('missing', 4), card('fragments', 3), card('unlocked', 2), card('deployed')];
    const levels = new Map([['deployed', 1], ['unlocked', 20], ['fragments', 0]]);
    const fragments = new Map([['unlocked', { owned: 100 }], ['fragments', { owned: 1 }]]);
    assert.deepEqual(sort(cards, new Set(['deployed']), levels, fragments),
        ['deployed', 'unlocked', 'fragments', 'missing']);
    assert.deepEqual(cards.map(item => item.id), ['missing', 'fragments', 'unlocked', 'deployed']);
});

for (const group of ['deployed', 'unlocked', 'fragments', 'missing']) {
    test(`${group} 同类依次按品质降序、等级降序、射法战坦排序`, () => {
        const cards = [card('green'), card('blue', 2), card('purple', 3),
            card('tank', 4), card('warrior', 4, 2), card('mage', 4, 3), card('archer', 4, 1)];
        const deployed = group === 'deployed' ? new Set(cards.map(item => item.id)) : new Set<string>();
        const levels = new Map(cards.map(item => [item.id, group === 'unlocked' || group === 'deployed' ? 5 : 0]));
        const fragments = new Map(cards.map(item => [item.id, { owned: group === 'fragments' ? 1 : 0 }]));
        if (group === 'unlocked' || group === 'deployed') {
            cards.push(card('higher-level', 4));
            levels.set('higher-level', 6);
            levels.set('purple', 99);
            if (group === 'deployed') deployed.add('higher-level');
        }
        const expected = ['archer', 'mage', 'warrior', 'tank', 'purple', 'blue', 'green'];
        if (group === 'unlocked' || group === 'deployed') expected.unshift('higher-level');
        assert.deepEqual(sort(cards, deployed, levels, fragments), expected);
    });
}

test('等级与碎片刷新会重新分组；全条件相同时保留原顺序', () => {
    const cards = [card('a'), card('b')];
    assert.deepEqual(sort(cards, new Set(), new Map(), new Map()), ['a', 'b']);
    assert.deepEqual(sort(cards, new Set(), new Map(), new Map([['b', { owned: 10 }]])), ['b', 'a']);
    assert.deepEqual(sort(cards, new Set(), new Map([['a', 1]]), new Map([['b', { owned: 10 }]])), ['a', 'b']);
});

test('后端不可用时沿用离线等级；已上阵的卡不依赖英雄列表是否返回等级', () => {
    const cards = [card('a', 4), card('b')];
    assert.deepEqual(sort(cards, new Set(['b']), new Map(), new Map(), 3), ['b', 'a']);
});

test('可升级的卡排在最前，已上阵的也不例外（判据与条目上的升级箭头同源）', () => {
    const cards = [card('deployed', 4), card('rich'), card('exp-short'), card('not-enough'), card('maxed')];
    const levels = new Map([['deployed', 5], ['rich', 3], ['exp-short', 4], ['not-enough', 4], ['maxed', 9]]);
    const fragments = new Map([
        // 碎片与种族经验同时够（升级按钮激活）⇒ 排最前，哪怕它没上阵、品质也更低。
        ['rich', { owned: 10, need: 10, maxed: false, upgradeable: true }],
        // 碎片够了、种族经验还差一截（按钮是灰的）⇒ 不进第一组（用户 2026-11-20 口径）。
        ['exp-short', { owned: 10, need: 10, maxed: false, upgradeable: false }],
        // 差一片 ⇒ 不进第一组。
        ['not-enough', { owned: 9, need: 10, maxed: false, upgradeable: false }],
        // 满级 ⇒ 不是「可升级」（箭头也不显示）。
        ['maxed', { owned: 99, need: 0, maxed: true, upgradeable: false }],
    ]);
    assert.deepEqual(sort(cards, new Set(['deployed']), levels, fragments),
        // 后四张都只是「已解锁」，按等级降序（满级 9 > exp-short 4 = not-enough 4）。
        ['rich', 'deployed', 'maxed', 'exp-short', 'not-enough']);
    // 未解锁（0 级）的卡即使按钮激活也不算可升级 —— 那张图上是「解锁」，没有升级箭头。
    const locked = new Map([['not-enough', { owned: 30, need: 10, maxed: false, upgradeable: true }]]);
    assert.deepEqual(sort([card('locked'), card('deployed')], new Set(['deployed']),
        new Map([['locked', 0], ['deployed', 5]]), locked), ['deployed', 'locked']);
});

test('可解锁的 0 级卡排在最前（压过出战的可升级卡），碎片够但经验不够的不算', () => {
    const cards = [card('deployed', 4), card('upgradeable'), card('unlockable'), card('fragments')];
    const levels = new Map([['deployed', 5], ['upgradeable', 3], ['unlockable', 0], ['fragments', 0]]);
    const fragments = new Map([
        ['upgradeable', { owned: 10, need: 10, maxed: false, upgradeable: true, unlockReady: false }],
        // 解锁条件（碎片 + 经验）都满足 ⇒ 可解锁，2026-12-08：压过出战的卡，排第一。
        ['unlockable', { owned: 15, need: 15, maxed: false, upgradeable: true, unlockReady: true }],
        // 有碎片但经验还差：仍是「解锁中」，留在最后。
        ['fragments', { owned: 9, need: 15, maxed: false, upgradeable: false, unlockReady: false }],
    ]);
    assert.deepEqual(sort(cards, new Set(['deployed']), levels, fragments),
        ['unlockable', 'upgradeable', 'deployed', 'fragments']);
    // 可解锁组内部同样按品质降序，再按职业序 —— 与其它组同一套比较器。
    const tie = [card('low', 2), card('high', 4)];
    const tieLevels = new Map([['low', 0], ['high', 0]]);
    const tieFragments = new Map(tie.map(item =>
        [item.id, { owned: 15, need: 15, maxed: false, upgradeable: true, unlockReady: true }]));
    assert.deepEqual(sort(tie, new Set(), tieLevels, tieFragments), ['high', 'low']);
});
