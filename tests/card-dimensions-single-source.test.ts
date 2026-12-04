/**
 * 卡牌维度「单源」护栏。
 *
 * ① 品级档位由表 `cardUiArtRarity.sort` 派生，代码里不再有第二份 rank 表：
 *    `rarityRank` 的输入只有一份元数据，改表权重档位就必须跟着变。
 * ② `pvpCard.traits` 里出现的职业 / 阵营数字 id 必须全部落在 `ZCCombatCatalog` 的词表内。
 *    表里新增一个词（比如第五个职业）不会报任何错：`resolveCardClass` 静默兜底成 `tank`、
 *    `resolveCardCamp` 静默返回 `null`，规则与表现一起歪，而且没有任何日志。
 * ③ 品级 id 数组在卡牌侧是 re-export，不是第二份副本 —— 用引用相等钉死。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    cardRarityMeta, rarityNameOfTier, rarityRank, setCardRarityMeta,
    ZC_ATTACK_TRAITS, ZC_CAMP_TRAITS, ZC_ATTACK_TRAIT_NAMES, ZC_CAMP_TRAIT_NAMES, ZCAttackTrait,
    type ZCCampTrait,
} from '../assets/script/app/zcds/model/ZCCombatCatalog';
import {
    ZC_CARD_RARITIES as CARD_RARITIES, ZC_CARD_CLASSES, ZC_CARD_CAMPS, cardClassOfTrait,
} from '../assets/script/app/card/CardLineupTypes';
import {
    ZC_ATTACK_TRAIT_ART_KEYS, ZC_CAMP_TRAIT_ART_KEYS,
} from '../assets/script/app/generated/refGen/ZCConfigEnumMeta';
import { ZC_CARD_RARITIES as MODEL_RARITIES } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { cardArtConfig } from './helpers/card-art-config';
import { readRefKvc } from './helpers/ref-kvc';

test('品级 id 数组只有一份：卡牌侧 re-export 的是同一个引用', () => {
    assert.equal(CARD_RARITIES, MODEL_RARITIES, 'CardLineupTypes 里不应再写一份品级数组');
    assert.deepEqual([...MODEL_RARITIES].sort(), [1, 2, 3, 4]);
});

test('职业 / 阵营白名单与生成的资源键同源', () => {
    assert.deepEqual(
        [...ZC_CARD_CLASSES].sort(),
        [...new Set(Object.values(ZC_ATTACK_TRAIT_ART_KEYS))].sort(),
        'ZC_CARD_CLASSES 与 cardUiArtClass.class 生成物不一致',
    );
    assert.deepEqual(
        [...ZC_CARD_CAMPS].sort(),
        [...new Set(Object.values(ZC_CAMP_TRAIT_ART_KEYS))].sort(),
        'ZC_CARD_CAMPS 与 cardUiArtCamp.camp 生成物不一致',
    );
});

test('traits 数字 id 映射到卡牌美术键，不再拿数字去查英文名', () => {
    assert.equal(cardClassOfTrait(ZCAttackTrait.Archer), 'archer');
    assert.equal(cardClassOfTrait(ZCAttackTrait.Warrior), 'warrior');
    assert.equal(cardClassOfTrait(ZCAttackTrait.Mage), 'mage');
    assert.equal(cardClassOfTrait(ZCAttackTrait.Tank), 'tank');
    assert.equal(cardClassOfTrait(undefined), null);
    assert.equal(cardClassOfTrait(99 as ZCAttackTrait), null);
});

test('品级档位由表 sort 派生，改表权重档位自动跟随', () => {
    try {
        setCardRarityMeta(cardArtConfig.lineup.rarities);
        assert.deepEqual(cardRarityMeta().map((meta) => meta.sort), [0, 1, 2, 3], '注入后按 sort 升序');
        assert.equal(rarityRank(1), 1);
        assert.equal(rarityRank(2), 2);
        assert.equal(rarityRank(3), 3);
        assert.equal(rarityRank(4), 4);
        assert.equal(rarityNameOfTier(4), '传说');
        assert.equal(rarityNameOfTier(5), '', '越界档位返回空串，不抛错');

        // 表把权重整体倒过来：金最靠后、绿最前，档位必须跟着反过来。
        setCardRarityMeta([
            { id: 4, name: '传说', sort: 3 },
            { id: 3, name: '史诗', sort: 2 },
            { id: 2, name: '稀有', sort: 1 },
            { id: 1, name: '普通', sort: 0 },
        ]);
        assert.equal(rarityRank(1), 4);
        assert.equal(rarityRank(4), 1);
        assert.equal(rarityNameOfTier(4), '普通');
    } finally {
        setCardRarityMeta([]);
        assert.equal(rarityRank(4), 4, '空注入回退默认兜底');
    }
});

test('pvpCard.traits 的职业 / 阵营取值与 ZCCombatCatalog 的词表完全一致', () => {
    const table = readRefKvc('assets/remoteRef/pvpCard.json');
    const column = table.k.indexOf('traits');
    assert.ok(column >= 0, 'pvpCard 表没有 traits 列');

    const attacks = new Set<ZCAttackTrait>();
    const camps = new Set<ZCCampTrait>();
    for (const row of table.v) {
        const traits = row[column] as { attack?: ZCAttackTrait; camp?: ZCCampTrait } | null;
        if (!traits) continue;
        if (traits.attack) attacks.add(traits.attack);
        if (traits.camp) camps.add(traits.camp);
    }

    assert.deepEqual([...attacks].sort((a, b) => a - b), [...ZC_ATTACK_TRAITS].sort((a, b) => a - b),
        '职业词表与 pvpCard 不一致：表里新词会被 resolveCardClass 静默兜底成 tank');
    assert.deepEqual([...camps].sort((a, b) => a - b), [...ZC_CAMP_TRAITS].sort((a, b) => a - b),
        '阵营词表与 pvpCard 不一致：表里新词会被 resolveCardCamp 静默返回 null');
    assert.deepEqual(
        cardArtConfig.lineup.classes.map(meta => meta.name).sort(),
        [...attacks].map(id => ZC_ATTACK_TRAIT_NAMES[id]).sort(),
        'cardUiArtClass.name 必须覆盖 pvpCard.traits.attack',
    );
    assert.deepEqual(
        cardArtConfig.lineup.camps.map(meta => meta.name).sort(),
        [...camps].map(id => ZC_CAMP_TRAIT_NAMES[id]).sort(),
        'cardUiArtCamp.name 必须覆盖 pvpCard.traits.camp',
    );
});
