import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    BIGMAP_TABLE, decompressBigMapRows, parseBigMapConfig,
} from '../assets/script/app/bigmap/model/BigMapConfig';
import { normalizeCardRow, parseAttackProfiles, parseCard } from '../assets/script/app/zcds/model/ZCPvpTableParser';

function rows(name: string): Array<Record<string, unknown>> {
    return decompressBigMapRows(JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')))
        .map((row) => ({ ...row }));
}

function bigMapTables(): Record<string, Array<Record<string, unknown>>> {
    return Object.fromEntries(Object.values(BIGMAP_TABLE).map((name) => [name, rows(name)]));
}

test('PVP 配置入口保持数字严格校验、周期字段必填与缩放默认值', () => {
    const row = normalizeCardRow(rows('pvpCard').find((entry) => Number(entry.type) === 2)!);
    const parsed = parseCard({ ...row, prefabSize: '', buildSeconds: 0 });
    assert.equal(parsed.prefabSize, 1);
    assert.equal(parsed.buildSeconds, 0);
    assert.throws(() => parseCard({ ...row, buildSeconds: '' }), /buildSeconds/);
    for (const field of ['cycleBaseValue', 'cyclePerTierValue', 'buildDigGoldNum']) {
        assert.throws(() => parseCard({ ...row, [field]: '' }), new RegExp(field));
    }
    for (const baseHp of [String(row.baseHp), 0, -1, NaN, Infinity]) {
        assert.throws(() => parseCard({ ...row, baseHp }), /baseHp/);
    }
    for (const prefabSize of [0, -1, '1']) {
        assert.throws(() => parseCard({ ...row, prefabSize }), /prefabSize/);
    }
});

test('技能落点接受两个端点和未配置值，非法输入在读表时带行号报错', () => {
    const read = (impactEffectAnchor: unknown) => parseAttackProfiles([{
        skillId: 30715, name: '普攻', mode: 1, impactEffectAnchor,
    }]).get(30715)?.impactEffectAnchor;
    for (const value of [0, 0.5, 1]) assert.equal(read(value), value);
    for (const value of [null, undefined, '']) assert.equal(read(value), undefined);
    for (const value of [-0.01, 1.01, NaN, Infinity, '0.5']) {
        assert.throws(() => read(value), /pvpSkill.*30715.*impactEffectAnchor/);
    }
});

test('PVP 配置错误包含表、行标识、字段与实际值', () => {
    const row = normalizeCardRow(rows('pvpCard').find((entry) => Number(entry.type) === 2)!);
    assert.throws(() => parseCard({ ...row, id: 'broken-card', baseHp: 'wrong-hp' }),
        /pvpCard.*broken-card.*baseHp.*wrong-hp/);
});

test('SLG 旧表数字转换、取整、候选字段与缺列默认值保持原样', () => {
    const raw = bigMapTables();
    raw[BIGMAP_TABLE.World][0].npcBaseCount = '3.6';
    raw[BIGMAP_TABLE.World][0].cityRing1 = 'broken';
    assert.throws(() => parseBigMapConfig(raw), /cityRing1/);
    raw[BIGMAP_TABLE.World][0].cityRing1 = rows(BIGMAP_TABLE.World)[0].cityRing1;
    const building = raw[BIGMAP_TABLE.Building][0];
    delete building.baseBuildSize;
    building.occupyHex = '2.6';
    delete building.unlockType;
    delete building.unlockParam;
    const config = parseBigMapConfig(raw);
    assert.equal(config.world.npcBaseCount, 4);
    assert.equal(config.buildings.get(Number(building.id)).occupyHex, 3);
    assert.equal(config.buildings.get(Number(building.id)).unlockType, 1);
    assert.equal(config.queue.offlineMaxHours, 8);

    building.baseBuildSize = 'broken';
    assert.throws(() => parseBigMapConfig(raw), /baseBuildSize/);
});

test('建筑视觉缩放 baseBuildVisualScale：缺省 1、主城配 1.5、越界夹紧、非法报错', () => {
    const raw = bigMapTables();
    const buildRow = () => raw[BIGMAP_TABLE.Building][0];
    // 主城（remoteRef 第一条）配了 1.5。
    assert.equal(parseBigMapConfig(raw).buildings.get(Number(buildRow().id)).visualScale, 1.5);
    // 缺字段默认 1。
    const saved = buildRow().baseBuildVisualScale;
    delete buildRow().baseBuildVisualScale;
    assert.equal(parseBigMapConfig(raw).buildings.get(Number(buildRow().id)).visualScale, 1);
    // 越界夹紧到 [0.5, 3]。
    buildRow().baseBuildVisualScale = '9';
    assert.equal(parseBigMapConfig(raw).buildings.get(Number(buildRow().id)).visualScale, 3);
    buildRow().baseBuildVisualScale = '0.1';
    assert.equal(parseBigMapConfig(raw).buildings.get(Number(buildRow().id)).visualScale, 0.5);
    // 非法值报错带字段名。
    buildRow().baseBuildVisualScale = 'broken';
    assert.throws(() => parseBigMapConfig(raw), /baseBuildVisualScale/);
    buildRow().baseBuildVisualScale = saved;
});

test('SLG 新表按数值口径转换，字符串数字与小数不再拒绝，越界值仍在边界报错', () => {
    const raw = bigMapTables();
    const camp = raw[BIGMAP_TABLE.Camp][0];
    camp.warScoreRate = 0;
    assert.equal(parseBigMapConfig(raw).camps.get(Number(camp.campId)).warScoreRate, 0);

    // 与旧表同一口径：`'1'` 当 1，`1.5` 四舍五入成 2。
    camp.campSize = '1';
    assert.equal(parseBigMapConfig(raw).camps.get(Number(camp.campId)).campSize, 1);
    camp.campSize = 1.5;
    assert.equal(parseBigMapConfig(raw).camps.get(Number(camp.campId)).campSize, 2);

    for (const value of [0, Number.MAX_SAFE_INTEGER + 1]) {
        camp.campSize = value;
        assert.throws(() => parseBigMapConfig(raw), /campSize/);
    }
    assert.throws(() => parseBigMapConfig(raw), /bigMapCamp.*campId.*campSize.*收到/);
});

test('据点与野怪掉落共享结构校验，错误定位到所属表和数组元素', () => {
    for (const [tableName, field] of [[BIGMAP_TABLE.Camp, 'firstReward'],
        [BIGMAP_TABLE.Monster, 'normalDropId']]) {
        const raw = bigMapTables();
        const row = raw[tableName][0];
        row[field] = [{ resId: 18501, number: 0, pro: 10000 }];
        assert.doesNotThrow(() => parseBigMapConfig(raw));
        for (const value of [null, {}, [null], [[]], [{ resId: 18501, number: 1, pro: 10001 }]]) {
            row[field] = value;
            assert.throws(() => parseBigMapConfig(raw), new RegExp(`${tableName}.*${field}`));
        }
        row[field] = [{ resId: 18501, number: 'wrong-count', pro: 0 }];
        assert.throws(() => parseBigMapConfig(raw),
            new RegExp(`${tableName}.*${field}\\[0\\]\\.number.*wrong-count`));
    }
});
