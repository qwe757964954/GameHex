import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    configureZCMap, ZC_HEX_CONFIG, ZC_PLAYER_HOME_ID, ZCGameModel, ZCMapLayout, ZCSnapshot,
} from '../assets/script/app/zcds/model/ZCGameModel';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { ZCPvpTileType } from '../assets/script/app/zcds/model/ZCPvpTileRules';
import { ZC_ENEMY_HOME_ID, type ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';

/**
 * 金矿产金数量跟着**服务端下发的等级**走（`mineLevelUp.digGoldNum`），不是卡表固定值。
 *
 * 4 人局里各席位的金矿等级不同（自己升自己的），所以数量不能写进共用的那张 `2001` 卡上，
 * 只能按 `ownerBuildingLevels[owner].mine` 现查 —— 这里用两个席位不同的值钉住这一点。
 * 金币增量里还混着主城收入与收入加成，所以只看**金矿那一格**飘出来的 `goldincome`。
 */

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(
        source.k.map((key, index) => [key, values[index]]),
    ));
}

loadPvpTables(Object.fromEntries([
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'mineLevelUp',
].map((name) => [name, readRows(name)]) as unknown as ZCPvpTables));
configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);

const MINE_CARD_ID = '2001';

function plantMine(game: ZCGameModel, hexId: number, owner: ZCOwner): void {
    const hex = game.snapshot.hexes[hexId];
    hex.owner = owner;
    hex.state = 'developed';
    hex.developmentResolved = true;
    hex.building = 'mine';
    hex.tileType = ZCPvpTileType.Mine;
    hex.cardId = MINE_CARD_ID;
    hex.tier = 1;
    hex.hp = 100;
    hex.maxHp = 100;
    hex.constructionRemainingSeconds = 0;
    hex.constructionTotalSeconds = 0;
}

function tick(game: ZCGameModel, seconds: number): void {
    const step = 1 / 30;
    let left = seconds;
    while (left > 1e-9) {
        const dt = Math.min(step, left);
        game.tick(dt);
        left -= dt;
    }
}

/** 某一格上「产金」飘字的数值之和（主城收入飘在主城格，不会混进来）。 */
function mineGoldAt(game: ZCGameModel, hexId: number): number {
    const center = ZC_HEX_CONFIG[hexId];
    return game.floatTexts
        .filter((text) => text.kind === 'goldincome' && text.x === center.x && text.y === center.y)
        .reduce((total, text) => total + text.value, 0);
}

test('金矿产金按各席位自己的服务端等级：Lv3=22 / Lv2=16', () => {
    const base = captureZCMatchConfig();
    const config = captureZCMatchConfig({
        ...base,
        ownerBuildingLevels: { player: { mine: 3 }, enemy: { mine: 2 } },
        mineIncomes: { '2001': { '2': 16, '3': 22 } },
    });
    const playerMine = ZC_HEX_CONFIG[ZC_PLAYER_HOME_ID].neighbors[0];
    const enemyMine = ZC_HEX_CONFIG[ZC_ENEMY_HOME_ID].neighbors[0];
    const game = new ZCGameModel(null, () => 0.3, config);
    plantMine(game, playerMine, 'player');
    plantMine(game, enemyMine, 'enemy');

    tick(game, 6.4); // 金矿产金周期 = 卡表 `goldDigTime` 6 秒。

    assert.equal(mineGoldAt(game, playerMine), 22, '我方 Lv3 ⇒ 每次 22');
    assert.equal(mineGoldAt(game, enemyMine), 16, '敌方 Lv2 ⇒ 每次 16（不能共用我方那份）');
});

test('没下发等级 / 表缺该级时回落卡表 base=10', () => {
    const base = captureZCMatchConfig();
    const config = captureZCMatchConfig({
        ...base,
        ownerBuildingLevels: { player: { mine: 50 } },
        mineIncomes: {},
    });
    const playerMine = ZC_HEX_CONFIG[ZC_PLAYER_HOME_ID].neighbors[0];
    const game = new ZCGameModel(null, () => 0.3, config);
    plantMine(game, playerMine, 'player');

    tick(game, 6.4);

    assert.equal(mineGoldAt(game, playerMine), 10, '表里没有 Lv50 ⇒ 回落 `pvpCard.buildDigGoldNum` 10');
});
