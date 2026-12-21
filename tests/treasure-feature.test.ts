import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { bundleForPath } from '../assets/script/core/asset/BundleCatalog';
import { TreasureModel, TreasureTab } from '../assets/script/app/treasure/TreasureModel';
import type { ITreasureDefinition, ITreasureLevel, ITreasureStar } from '../assets/script/app/treasure/TreasureModel';

function table<T>(name: string): T[] {
    const packed = JSON.parse(fs.readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as {
        k: string[]; v: unknown[][]; c: number;
    };
    assert.equal(packed.c, 1);
    return packed.v.map(row => Object.fromEntries(packed.k.map((key, index) => [key, row[index]])) as T);
}

const definitions = table<ITreasureDefinition>('pvpTreasure');
const levels = table<ITreasureLevel>('pvpTreasureLevel');
const stars = table<ITreasureStar>('pvpTreasureStar');
const model = new TreasureModel(definitions, levels, stars);

test('藏品弹窗声明的预制体由 main-pages 加载', () => {
    const source = fs.readFileSync('assets/script/app/treasure/TreasurePage.ts', 'utf8');
    const prefabPath = /static prefabPath = '([^']+)'/.exec(source)?.[1];
    assert.ok(prefabPath);
    assert.equal(bundleForPath(prefabPath), 'main-pages');
    assert.ok(fs.existsSync(`assets/bundles/main-pages/${prefabPath}.prefab`));
});

test('图鉴按品质排序并使用真实持有状态和藏品图标', () => {
    assert.equal(definitions.length, 44);
    //  表已按 44 件 × 100 级展开，不再是 100 行共用等级模板。
    assert.equal(levels.length, definitions.length * 100);
    assert.equal(stars.length, 220);
    const cards = model.cards([{ artifactId: 69001, level: 1, star: 1 }]);
    assert.equal(cards[0].definition.quality, 6);
    assert.equal(cards.filter(card => card.star > 0).length, 1);
    assert.equal(cards.find(card => card.definition.id === 69001)?.level, 1);
    //  44 件藏品在源表里已改名（锈铁弹弓…），美术资源仍是旧名（幽光短剑…），此断言目前为红，
    //  反映的是「改名未同步美术」，不要放宽。
    for (const card of cards) {
        assert.ok(fs.existsSync(`assets/resources/image/artifact/${card.definition.advisorName}.png`),
            `缺藏品图标：${card.definition.advisorName}.png`);
    }
});

test('升级用目标等级行扣费，星级词条保留原档', () => {
    const card = model.cards([{ artifactId: 69001, level: 1, star: 1 }]).find(row => row.star > 0);
    assert.ok(card);
    const result = model.detail(card, TreasureTab.Level, new Map([['10903', 2]]), 106);
    // 等级表的 modifyDesc 给出本级词条，星级表的 desc1、desc2 独立显示。
    assert.equal(result.attack, 1);
    assert.equal(result.nextAttack, 2);
    assert.equal(result.affordable, true);
    assert.deepEqual(result.costs.map(cost => cost.count), [2, 106]);
    assert.deepEqual(result.attributes, ['射手职业攻击力+3', '射手职业最终伤害+10%']);
    assert.deepEqual(result.nextAttributes, []);
});

test('解锁二选一，升星需要两种材料，满档没有操作', () => {
    const cards = model.cards([
        { artifactId: 69022, level: 100, star: 1 },
        { artifactId: 69026, level: 100, star: 5 },
    ]);
    const locked = cards.find(row => row.definition.id === 69001);
    const tank = cards.find(row => row.definition.id === 69022);
    const full = cards.find(row => row.definition.id === 69026);
    assert.ok(locked && tank && full);
    assert.equal(model.detail(locked, TreasureTab.Level, new Map([['15001', 1]]), 0).affordable, true);
    const upgrade = model.detail(tank, TreasureTab.Star, new Map([['13022', 50]]), 0);
    assert.equal(upgrade.affordable, false);
    assert.equal(upgrade.attributes[1], '坦克职业伤害+15%');
    assert.equal(upgrade.nextAttributes[1], '坦克职业伤害+30%');
    assert.equal(model.detail(full, TreasureTab.Level, new Map(), 0).hasNext, false);
    assert.equal(model.detail(full, TreasureTab.Star, new Map(), 0).hasNext, false);
});

test('全部等级词条都能解析，非本条属性、缺失和脏数据均不能显示为数值', () => {
    for (const row of levels) {
        const card = model.cards([{ artifactId: row.id, level: row.level, star: 1 }]).find(entry => entry.star > 0);
        assert.ok(card);
        const detail = model.detail(card, TreasureTab.Level, new Map(), 0);
        assert.ok(Number.isFinite(detail.attack));
        assert.equal(`${card.definition.attribute1}+${detail.attack}`, row.modifyDesc);
    }
    for (const modifyDesc of [undefined, '防御+2', '射手职业攻击力+2%', '射手职业攻击力+']) {
        const isolated = new TreasureModel([definitions[0]], [{ ...levels[0], modifyDesc }], stars);
        const card = isolated.cards([{ artifactId: 69001, level: 1, star: 1 }]).find(entry => entry.star > 0);
        assert.ok(card);
        assert.equal(isolated.detail(card, TreasureTab.Level, new Map(), 0).attack, undefined);
    }
});
