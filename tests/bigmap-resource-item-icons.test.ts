/**
 * 大地图顶栏资源图标「走背包」的那条链（2026-10-26 用户口径：
 * *「大地图顶部资源 18501 18502 18503 18504 18505 用这几个，走背包的」*）。
 *
 * 链路：`bigmapResource.itemId` →（`item` 表）`resId` → `item.icon` → `attachBigMapResourceItemIcons`
 * → `config.resourceIcons` → `BigMapArtLoader` 优先按它加载（`icons/item/xxx` + `main-pages` 分包）。
 *
 * 钉住四件事：
 * 1. 五张资源表确实配了 18501..18505；
 * 2. `item.icon` 有值就并进 `resourceIcons`；
 * 3. `item.icon` 为空 / item 表缺行 **不并**（视图退回概念图，绝不留空图标）；
 * 4. 没有 `itemId` 列时按既有道具约定连接背包。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
    BIGMAP_TABLE, attachBigMapResourceItemIcons, decompressBigMapRows, parseBigMapConfig,
} from '../assets/script/app/bigmap/model/BigMapConfig';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';
import { normalizeRefKvc, rowsOf } from './helpers/ref-kvc';

function currentTables(): Record<string, unknown> {
    return Object.fromEntries(Object.values(BIGMAP_TABLE).map((name) => [name,
        JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'))]));
}

test('五种资源归一为背包道具 id：18501 粮食 / 18502 木材 / 18503 矿石 / 18504 钻石 / 18505 行动力', () => {
    const config = loadBigMapConfig();
    const expected: Record<string, number> = {
        grain: 18501, wood: 18502, iron: 18503, coin: 18504, stamina: 18505,
    };
    for (const [resType, itemId] of Object.entries(expected)) {
        assert.equal(config.resources.get(resType as never)?.itemId, itemId, `${resType} 的道具 id 不对`);
    }
});

test('item 表里的 icon 会被并进 resourceIcons（这是「走背包」的落点）', () => {
    const config = loadBigMapConfig();
    const merged = attachBigMapResourceItemIcons(config, [
        { resId: 18501, name: '粮食', icon: 'icons/item/图标_粮食' },
        { resId: 18502, name: '木材', icon: 'icons/item/图标_木材' },
        { resId: 18505, name: '行动力', icon: 'icons/item/图标_体力' },
    ]);
    assert.equal(merged.resourceIcons.get('grain'), 'icons/item/图标_粮食');
    assert.equal(merged.resourceIcons.get('wood'), 'icons/item/图标_木材');
    assert.equal(merged.resourceIcons.get('stamina'), 'icons/item/图标_体力');
    // 表里没给 icon / 没给行 ⇒ 不并，视图退回概念图。
    assert.equal(merged.resourceIcons.has('iron'), false);
    assert.equal(merged.resourceIcons.has('coin'), false);
    // 原配置不能被就地改（纯函数口径）。
    assert.equal(config.resourceIcons.size, 0);
});

test('item.icon 全为空 / item 表缺失时原样返回，一个空图标都不塞', () => {
    const config = loadBigMapConfig();
    assert.equal(attachBigMapResourceItemIcons(config, []).resourceIcons.size, 0);
    assert.equal(attachBigMapResourceItemIcons(config, null).resourceIcons.size, 0);
    const blank = attachBigMapResourceItemIcons(config, [
        { resId: 18501, icon: '' },
        { resId: 18502, icon: '   ' },
    ]);
    assert.equal(blank.resourceIcons.size, 0);
    // 未知 resId 不参与映射。
    const stranger = attachBigMapResourceItemIcons(config, [{ resId: 10001, icon: 'icons/item/x' }]);
    assert.equal(stranger.resourceIcons.size, 0);
});

test('资源表没有 itemId 列时仍使用背包图标', () => {
    const tables = currentTables();
    const rows = decompressBigMapRows(tables[BIGMAP_TABLE.Resource]) as Array<Record<string, unknown>>;
    const withoutColumn = rows.map(({ itemId: _drop, ...rest }) => rest);
    const config = parseBigMapConfig({ ...tables, [BIGMAP_TABLE.Resource]: withoutColumn });
    for (const res of config.resources.values()) {
        assert.ok(res.itemId > 0, `${res.resType} 缺列时仍须关联背包`);
    }
    assert.equal(attachBigMapResourceItemIcons(config, [{ resId: 18501, icon: 'icons/item/x' }])
        .resourceIcons.get('grain'), 'icons/item/x');
});

test('显式 itemId 优先于缺列约定，0 仍可关闭背包映射', () => {
    const tables = currentTables();
    const rows = decompressBigMapRows(tables[BIGMAP_TABLE.Resource]);
    for (const itemId of [19999, 0]) {
        const config = parseBigMapConfig({ ...tables, [BIGMAP_TABLE.Resource]: rows.map((row) => ({
            ...row, ...(row.resType === 'stamina' ? { itemId } : {}),
        })) });
        assert.equal(config.resources.get('stamina')?.itemId, itemId);
        assert.equal(config.resources.get('iron')?.itemId, 18503);
    }
});
test('真实 item 表已配 18501~18505 的图标，且图真的在 bigmap/concept 下', () => {
    const config = loadBigMapConfig();
    const itemRows = JSON.parse(readFileSync('assets/remoteRef/item.json', 'utf8'));
    const merged = attachBigMapResourceItemIcons(config, itemRows);
    // 表与图必须成对：只配了表没交图 ⇒ 加载必然 null；只交了图没配表 ⇒ 走不到这条链。
    // 2026-11-26：18501-18504 从背包 `icons/item/图标_*` 改指 `concept/top_*`（金币也换成 top_coin），
    // `concept/sprites/` 整目录已删除 —— 这条用例同时守住「表里写的新图真的在库里」。
    const expected: Record<string, string> = {
        grain: 'image/concept/top_grain',
        wood: 'image/concept/top_wood',
        iron: 'image/concept/top_iron',
        coin: 'image/concept/top_coin',
        stamina: 'image/concept/top_stamina',
    };
    for (const [resType, icon] of Object.entries(expected)) {
        assert.equal(merged.resourceIcons.get(resType as never), icon);
        assert.ok(existsSync(`assets/bundles/bigmap/${icon}.png`), `缺图：${icon}.png`);
    }
});

test('运行时真正读的那份表（refSmallAll.json 的 item 块）也指向 concept/top_* —— 只改 item.json 不生效', () => {
    // `RefUtil.loadRefSmallAll()` 把 refSmallAll 里出现的表名登记进 `tmMergeRef`，
    // 之后 `getTable('item')` 只从这份合并表取；`assets/remoteRef/item.json` 只是拆分副本。
    // 2026-11-30 `concept/ui/` 拍平后只改了拆分副本 ⇒ 运行时仍读 `image/concept/ui/top_*`：
    // 进大地图每次刷 5 条「资源未命中」，背包 / 奖励侧同 5 个道具同样失图。
    const small = JSON.parse(readFileSync('assets/remoteRef/refSmallAll.json', 'utf8')) as Record<string, unknown>;
    const block = small.item;
    assert.ok(block, 'refSmallAll.json 里没有 item 表');
    const rows = rowsOf(normalizeRefKvc(block));
    const expected: Record<number, string> = {
        18501: 'image/concept/top_grain',
        18502: 'image/concept/top_wood',
        18503: 'image/concept/top_iron',
        18504: 'image/concept/top_coin',
        18505: 'image/concept/top_stamina',
    };
    for (const [id, icon] of Object.entries(expected)) {
        const row = rows.find((item) => item.resId === Number(id));
        assert.ok(row, `refSmallAll 的 item 里没有 ${id}`);
        assert.equal(row.icon, icon, `${id} 的 icon 还是旧路径（重跑 tools/ref/ref_compress_json.py）`);
        assert.ok(existsSync(`assets/bundles/bigmap/${icon}.png`), `缺图：${icon}.png`);
    }
});
