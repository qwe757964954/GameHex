/**
 * 货币口径唯一出口（`common/ResTypes.ts`）的守卫。
 *
 * 这一组用例盯的是**"同一个货币在几处各写一遍"**这条老坑 —— 2026-09-29 之前工程里
 * 「某货币长什么样」手抄了三份（`MainResBarTypes.RES_BAR_ICON_ART` 按 `key`、
 * `GiftArt.GIFT_RES_ICON_ART` 按 `resId`、`MonthCardGiftTable.MONTHCARD_IMPORTED_CURRENCY_ART`
 * 又一份字面量），**目录还有两套**（`image/main/resbar` 与 `icons/resource` 里 5 张图有 4 张同 md5）。
 *
 * 所以这里全部**对着真表/磁盘**断言，不看实现：
 *   ① 两张真表（`roleProperty.json` / `open.json`）→ 逐条核解析结果；
 *   ② 手抄表的每一项都必须等于真表里的 `icon`（表改了不跟 ⇒ 用例红）；
 *   ③ 每张图真的在 `resIconRoot()` 解析出的目录下（默认 `icons/resource`，3 条例外查覆盖表）；
 *   ④ `resShowType` 里落在 `item` 表的 id 钉成快照（这些格需要背包数据源，不能悄悄少一格）。
 *
 * 只 import 零 `cc` 的模块（规则 78）：`ResTypes` 的依赖链只有 `ArtPaths` + `RequestGuard`。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { readRefRows, readSmallRefRows } from './helpers/ref-kvc';
import { RESOURCE_ICON_ART_ROOT } from '../assets/script/app/ArtPaths';
import {
    ITEM_TABLE,
    OPEN_TABLE,
    ROLE_PROPERTY_TABLE,
} from '../assets/script/core/config/TableNames';
import {
    equipIconArtPath,
    FALLBACK_RES_ICON_ART,
    RES_BAR_MAX_SLOTS,
    parseEquipRows,
    parseResKeys,
    resBarCellOfRefId,
    resBarIconSpritePath,
    resIconArt,
    resIconOfKey,
    resIconRoot,
    resKeyOfRefId,
    resRefIdOfKey,
    resolveResBarCells,
    resolveResBarRefIds,
    unknownResIds,
    type IItemRefRow,
    type IOpenRefRow,
    type IResPropertyRow,
} from '../assets/script/app/common/ResTypes';
import { GIFT_RES_ICON_ART } from '../assets/script/app/gift/GiftArt';
import { MONTHCARD_IMPORTED_CURRENCY_ART } from '../assets/script/app/monthcard/MonthCardGiftTable';

const RESOURCES = 'assets/resources';

/** 运行时真源：`refSmallAll.json`（同目录的独立单表 json 是历史残留，RefUtil 运行时不读）。 */
const PROP_ROWS = readSmallRefRows('roleProperty') as IResPropertyRow[];
const OPEN_ROWS = readSmallRefRows('open') as IOpenRefRow[];
const ITEM_ROWS = readSmallRefRows('item') as IItemRefRow[];

/** 真表里出现过的图标名集合（`roleProperty.icon`）。 */
const PROP_ICON_NAMES = new Set(
    PROP_ROWS.map((row) => (typeof row.icon === 'string' ? row.icon : '')).filter((one) => one !== ''),
);

/**
 * 剥掉行注释与块注释再断言 —— 规则 104：
 * 源码级**反向**断言（"不许出现 XXX"）必须先剥注释，否则注释里提到旧写法的说明文字会假红。
 */
function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// ── 表名 / 常量 ──────────────────────────────────────────────────────

test('表名与格数上限是常量，不是散落的字面量', () => {
    assert.equal(ROLE_PROPERTY_TABLE, 'roleProperty');
    assert.equal(OPEN_TABLE, 'open');
    assert.equal(ITEM_TABLE, 'item');
    assert.equal(RES_BAR_MAX_SLOTS, 5, '顶栏公共件 HudTopBar 需容纳 2 格横排 / 5 格 2 列网格（粮 木 铁 行动力 金币）');
});

test('货币图标目录只有一处真源：ArtPaths.RESOURCE_ICON_ART_ROOT', () => {
    assert.equal(RESOURCE_ICON_ART_ROOT, 'icons/resource');

    // `HangArt` 仍保留业务别名，但必须转发 ArtPaths；`LayerActivityArt` 已退掉该转发。
    const hangArt = stripComments(readFileSync('assets/script/app/hang/HangArt.ts', 'utf8'));
    assert.doesNotMatch(hangArt, /=\s*'icons\/resource'/, 'HangArt 又写了一份字面量，应当转发 ArtPaths');
    assert.match(hangArt, /RESOURCE_ICON_ART_ROOT as ART_RESOURCE_ICON_ROOT/, 'HangArt 没有从 ArtPaths 转发目录常量');

    const layerArt = stripComments(readFileSync('assets/script/app/activity/LayerActivityArt.ts', 'utf8'));
    assert.doesNotMatch(layerArt, /RESOURCE_ICON_ART_ROOT|COMMON_ICON_ART_ROOT|ROLE_PROPERTY_ICON_ROOT_OVERRIDE|resIconRoot|resolveRewardIconRef|resolveItemIconRef|splitIconPath/,
        'LayerActivityArt 已不再承担资源目录 / 奖励图标转发');

    // 顶部货币条与主界面 HUD 取图都必须走 icons/resource（不许回到已退役的 image/main/resbar）
    for (const file of ['assets/script/app/main/MainResBarArt.ts', 'assets/script/app/common/ResBar.ts']) {
        assert.doesNotMatch(
            stripComments(readFileSync(file, 'utf8')),
            /image\/main\/resbar|RESBAR_ART_ROOT/,
            `${file} 仍在引用已退役的 resbar 目录`,
        );
    }
});

// ── `resKeys` 文本 ───────────────────────────────────────────────────

test('parseResKeys：逗号分隔、去空白、丢空串', () => {
    assert.deepEqual(parseResKeys('coin,gold'), ['coin', 'gold']);
    assert.deepEqual(parseResKeys(' coin , gold '), ['coin', 'gold']);
    assert.deepEqual(parseResKeys('end'), ['end']);
    // 空 / 只有分隔符 → 空数组（`ResBar` 据此整条不画，而不是画三个空壳）
    assert.deepEqual(parseResKeys(''), []);
    assert.deepEqual(parseResKeys(' , , '), []);
});

// ── 真表查询 ────────────────────────────────────────────────────────

test('roleProperty 真表：resId ↔ key ↔ icon 三向都对得上', () => {
    // 老端 open.json 里出现的枚举：6 gem / 7 gold / 9 end / 10 coin / 11 unionCoin / 12 unionGold / 14 jianGeCoin
    assert.equal(resKeyOfRefId(PROP_ROWS, 10), 'coin');
    assert.equal(resKeyOfRefId(PROP_ROWS, 7), 'gold');
    assert.equal(resKeyOfRefId(PROP_ROWS, 9), 'end');
    assert.equal(resKeyOfRefId(PROP_ROWS, 6), 'gem');
    assert.equal(resKeyOfRefId(PROP_ROWS, 11), 'unionCoin');
    assert.equal(resKeyOfRefId(PROP_ROWS, 14), 'jianGeCoin');

    assert.equal(resIconOfKey(PROP_ROWS, 'gold'), '图标_铜币');
    assert.equal(resIconOfKey(PROP_ROWS, 'coin'), '图标_钻石');
    assert.equal(resIconOfKey(PROP_ROWS, 'end'), '图标_体力');

    assert.equal(resRefIdOfKey(PROP_ROWS, 'end'), 9);
    assert.equal(resRefIdOfKey(PROP_ROWS, 'coin'), 10);

    // 查不到不抛（新货币还没登记时要能安静跳过）
    assert.equal(resKeyOfRefId(PROP_ROWS, 99999), '');
    assert.equal(resIconOfKey(PROP_ROWS, 'nope'), '');
    assert.equal(resRefIdOfKey(PROP_ROWS, 'nope'), 0);
    // 表没读到时也要安全（登录前）
    assert.equal(resKeyOfRefId(null, 10), '');
    assert.equal(resIconOfKey(undefined, 'gold'), '');
});

test('兜底白名单与 roleProperty 真表逐条一致（表改了不跟 ⇒ 这条红）', () => {
    for (const [key, icon] of Object.entries(FALLBACK_RES_ICON_ART)) {
        assert.equal(
            resIconOfKey(PROP_ROWS, key),
            icon,
            `FALLBACK_RES_ICON_ART.${key} = ${icon}，但 roleProperty 表里是 ${resIconOfKey(PROP_ROWS, key)}`,
        );
    }
    // 兜底表里的每个键都得真在表里（不然就是凭空造的键）
    for (const key of Object.keys(FALLBACK_RES_ICON_ART)) {
        assert.ok(resRefIdOfKey(PROP_ROWS, key) > 0, `兜底表里的 key「${key}」在 roleProperty 表里不存在`);
    }
});

test('resIconArt：表优先，表缺失才落兜底白名单', () => {
    // 表在：以表为准（哪怕兜底表写错也能被真表纠正）
    assert.equal(resIconArt('gold', PROP_ROWS), '图标_铜币');
    // 表不在：落兜底（登录前也要有图，规则 140）
    assert.equal(resIconArt('gold', null), '图标_铜币');
    // 表在但键没登记、兜底也没有 → 空串（那格留白，不画上一格的图）
    assert.equal(resIconArt('mystery', PROP_ROWS), '');
    assert.equal(resIconArt('', PROP_ROWS), '');
});

// ── 「哪几格」：open.json 真源 ──────────────────────────────────────

test('resolveResBarRefIds/resolveResBarCells：天赋页 refId=18 ⇒ resShowType [10,7] ⇒ coin,gold', () => {
    assert.deepEqual(resolveResBarRefIds(18, OPEN_ROWS), [10, 7]);

    const cells = resolveResBarCells(18, OPEN_ROWS, PROP_ROWS, ITEM_ROWS);
    assert.deepEqual(cells.map((cell) => cell.key), ['coin', 'gold']);
    assert.deepEqual(cells.map((cell) => cell.kind), ['roleProperty', 'roleProperty']);
    assert.deepEqual(cells.map((cell) => cell.icon), ['图标_钻石', '图标_铜币']);
    // 第 1 格是 coin（钻石），顺序错了界面就会串格
    assert.equal(cells[0].refId, 10);
});

test('resolveResBarRefIds：战斗页 refId=3 ⇒ [10,7,9]，第 3 格是体力', () => {
    const cells = resolveResBarCells(3, OPEN_ROWS, PROP_ROWS, ITEM_ROWS);
    assert.deepEqual(cells.map((cell) => cell.key), ['coin', 'gold', 'end']);
    assert.deepEqual(cells.map((cell) => cell.icon), ['图标_钻石', '图标_铜币', '图标_体力']);
});

test('没有 resShowType 时按老端口径继承 preResId（GetPreTlShowType）', () => {
    const openRows: IOpenRefRow[] = [
        { refId: 900, resShowType: [] as unknown[], preResId: 901 },
        { refId: 901, resShowType: [], preResId: 902 },
        { refId: 902, resShowType: [10, 7] },
    ];
    assert.deepEqual(resolveResBarRefIds(900, openRows), [10, 7]);
    // 整条链都没有 → 空数组（货币条整条不画，而不是瞎给三格）
    assert.deepEqual(resolveResBarRefIds(950, openRows), []);
    // 表里没有这个 refId → 空数组，不抛
    assert.deepEqual(resolveResBarRefIds(1, null), []);
});

test('resShowType 里的 id 必然落在 roleProperty 或 item 表上（unknown 清单必须是空的）', () => {
    const unknownAll: string[] = [];
    for (const row of OPEN_ROWS) {
        const cells = resolveResBarCells(row.refId, OPEN_ROWS, PROP_ROWS, ITEM_ROWS);
        for (const id of unknownResIds(cells)) unknownAll.push(`${row.refId}/${id}`);
    }
    assert.deepEqual(unknownAll, [], `这些 resShowType 的 id 两张表都查不到，货币条会少格子：${unknownAll.join(', ')}`);
});

test('落在 item 表的 resShowType 格钉成快照（要画它们得先接背包数据源）', () => {
    const itemCells: string[] = [];
    for (const row of OPEN_ROWS) {
        const cells = resolveResBarCells(row.refId, OPEN_ROWS, PROP_ROWS, ITEM_ROWS);
        for (const cell of cells) {
            if (cell.kind !== 'item') continue;
            // 图标路径必须解析得出来，否则那一格只剩个空壳
            assert.ok(cell.icon.length > 0, `${row.refId} 的 ${cell.refId} 落在 item 表但没有 icon`);
            itemCells.push(`${cell.refId}(${cell.icon})`);
        }
    }
    assert.deepEqual(
        Array.from(new Set(itemCells)),
        [
            // 通用道具（`item.icon` 是相对 resources 的路径，直通不再拼目录）
            '18001(icons/common/图标_突破丹)', // 主角升级材料（沿用 16014 天赋石名称/图标）
            '10901(icons/common/图标_守卫塔招募券)', // 守卫塔芯片
            '10993(icons/item/图标_金钥匙)', // 吉骨（转盘活动）
            '10994(icons/item/图标_金钥匙)', // 远航商币
            '10998(icons/item/图标_金钥匙碎片)', // 圣殿圣币碎片
            '10910(icons/item/图标_金钥匙)', // 观星仪
            '10302(icons/common/图标_武库石板)', // 武库石板
        ],
        'item 支清单变了：新出现的是"多了个货币格"，消失的是"某页少了格"，都要先确认',
    );
});

test('resBarCellOfRefId：roleProperty 优先于 item，两张都没有给 unknown', () => {
    const prop = resBarCellOfRefId(10, PROP_ROWS, ITEM_ROWS);
    assert.equal(prop.kind, 'roleProperty');
    assert.equal(prop.iconIsPath, false);

    const item = resBarCellOfRefId(16014, PROP_ROWS, ITEM_ROWS);
    assert.equal(item.kind, 'item');
    assert.equal(item.iconIsPath, true, 'item 表的 icon 是相对 resources 的路径（直通，不能再拼目录）');

    const none = resBarCellOfRefId(987654, PROP_ROWS, ITEM_ROWS);
    assert.equal(none.kind, 'unknown');
    assert.equal(none.icon, '');
});

test('parseEquipRows：equip.icon 裸名拼到 icons/equip，真表逐行都有图', () => {
    const rows = readRefRows('equip');
    const equips = parseEquipRows(rows);
    assert.equal(equips.size, rows.length);
    const wrist = equips.get(401215)!;
    assert.equal(wrist.name, '护腕');
    assert.equal(wrist.quality, 2);
    assert.equal(wrist.icon, 'icons/equip/图标_装备_戒指6');
    assert.equal(wrist.iconIsPath, true);
    assert.equal(equipIconArtPath(''), '');
    assert.equal(equipIconArtPath(null), '');
    assert.equal(equipIconArtPath(' 图标_装备_戒指6 '), 'icons/equip/图标_装备_戒指6');
    assert.equal(parseEquipRows([{ resId: 0 }, null, 'x']).size, 0);

    const missing: string[] = [];
    for (const [resId, info] of equips) {
        if (!existsSync(`${MAIN_PAGES}/${info.icon}.png`)) missing.push(`${resId}:${info.icon}`);
    }
    assert.deepEqual(missing, [], 'equip 表每行 icon 都必须在 main-pages/icons/equip 有图');
});

// ── 磁盘核对 ────────────────────────────────────────────────────────

test('roleProperty 的每张货币图都在 resIconRoot() 解析出的目录下（漏一张 = 某格静默留白）', () => {
    // ⚠️ 不是「都在 icons/resource」—— 有 2 张例外（联盟贡献 / 补天神石落 `icons/common`，
    //    见 ROLE_PROPERTY_ICON_ROOT_OVERRIDE；经验值已归位 `icons/resource`）。这里跟着
    //    `resIconRoot()` 走，与 `resolveRewardIconRef` 同口径；例外表本身由 B11 复算。
    const missing: string[] = [];
    for (const name of PROP_ICON_NAMES) {
        if (!existsSync(`${RESOURCES}/${resIconRoot(name)}/${name}.png`)) missing.push(name);
    }
    assert.deepEqual(
        missing,
        [],
        `这些 roleProperty.icon 没有对应美术（新增货币时按规则 138 导入）：${missing.join(', ')}`,
    );
});

test('月卡/礼包的手抄映射与真表一致（不许各写一份）', () => {
    // 礼包按 resId 索引
    for (const [resId, icon] of Object.entries(GIFT_RES_ICON_ART)) {
        assert.equal(
            resIconOfKey(PROP_ROWS, resKeyOfRefId(PROP_ROWS, Number(resId))),
            icon,
            `GIFT_RES_ICON_ART[${resId}] = ${icon}，与 roleProperty 表不一致`,
        );
        assert.ok(
            existsSync(`${RESOURCES}/${resIconRoot(icon)}/${icon}.png`),
            `GIFT_RES_ICON_ART[${resId}] 的图 ${icon} 在 ${resIconRoot(icon)} 下不存在`,
        );
    }

    // 月卡的预加载清单：每张都得是真表里的图标名（值已由 ResTypes 派生，这里防的是"手抄回来"）
    for (const icon of MONTHCARD_IMPORTED_CURRENCY_ART) {
        assert.ok(PROP_ICON_NAMES.has(icon), `MONTHCARD_IMPORTED_CURRENCY_ART 里的「${icon}」不在 roleProperty 表里`);
        assert.ok(
            existsSync(`${RESOURCES}/${resIconRoot(icon)}/${icon}.png`),
            `月卡预加载清单里的「${icon}」缺美术`,
        );
    }
});

test('GIFT_RES_ICON_ART 覆盖的 resId 都在真表里（含补上的 8 洗炼石）', () => {
    assert.equal(GIFT_RES_ICON_ART[8], '图标_洗炼石');
    assert.ok(
        existsSync(`${RESOURCES}/${RESOURCE_ICON_ART_ROOT}/图标_洗炼石.png`),
        '2026-09-29 起 icons/resource/图标_洗炼石.png 已存在，8 不该再走"只画品质框"的降级',
    );
    for (const resId of Object.keys(GIFT_RES_ICON_ART)) {
        assert.ok(resKeyOfRefId(PROP_ROWS, Number(resId)) !== '', `${resId} 在 roleProperty 表里查不到 key`);
    }
});

// ── 装配路径（`resBarIconSpritePath`） ──────────────────────────────────
//
// 两支 `icon` 的拼法**不一样**，混用就是「有表、有图、但取不到图」：
//   · `roleProperty` 存 FGUI 裸名 `图标_铜币`  → `<resIconRoot(name)>/name/spriteFrame`（首包）
//   · `item`       存相对**分包**的路径 `icons/item/图标_兵书弓兵` → `path/spriteFrame`（main-pages）
//
// 2026-10-26 的领地随机格就是这个坑：`ensureRewardIcon` 连 `item` 表都没查，
// 道具（兵种经验等）全解析成 `unknown`；就算查到，`assets.load(cell.icon)` 也必然失败
// （少 `/spriteFrame` + 图根本不在 `resources` 里）⇒ 飘字没图标、喷发粒子全空。

/** `main-pages` 分包的实盘根（`BundleCatalog.MAIN_PAGES_BUNDLE`）。 */
const MAIN_PAGES = 'assets/bundles/main-pages';

/** 装配路径 → 实盘 png（`xxx/spriteFrame` 对应 `xxx.png`）。 */
const iconPng = (path: string): string => `${path.replace(/\/spriteFrame$/, '')}.png`;

test('图标路径：roleProperty 裸名 → 首包目录；三张例外走覆盖表', () => {
    assert.equal(
        resBarIconSpritePath(resBarCellOfRefId(7, PROP_ROWS, ITEM_ROWS)),
        `${RESOURCE_ICON_ART_ROOT}/图标_铜币/spriteFrame`,
        '银币 7 的图在 icons/resource',
    );
    // 三张不在 `icons/resource` 的例外：路径必须跟着覆盖表走，且实盘对得上。
    const exceptions: Array<[number, string]> = [
        [3, '图标_经验值'],
        [13, '图标_联盟贡献'],
        [14, '图标_补天神石'],
    ];
    for (const [resId, name] of exceptions) {
        const path = resBarIconSpritePath(resBarCellOfRefId(resId, PROP_ROWS, ITEM_ROWS));
        assert.equal(path, `${resIconRoot(name)}/${name}/spriteFrame`, `resId ${resId} 的目录不对`);
        assert.ok(existsSync(`${RESOURCES}/${iconPng(path)}`), `resId ${resId} 的图实盘缺失：${path}`);
    }
});

test('图标路径：item 走**分包** `main-pages`，且后缀幂等', () => {
    // 16001 精灵弓箭手 → icons/item/图标_兵书弓兵（这就是随机格发的那类奖励）
    const cell = resBarCellOfRefId(16001, PROP_ROWS, ITEM_ROWS);
    assert.equal(cell.kind, 'item', '16001 只登记在 item 表里');
    const path = resBarIconSpritePath(cell);
    assert.equal(path, 'icons/item/图标_兵书弓兵/spriteFrame');
    assert.ok(
        existsSync(`${MAIN_PAGES}/${iconPng(path)}`),
        'item 的图不在 resources，必须在 main-pages 分包里（assets/bundles/main-pages/icons/item/…）',
    );
    // 幂等：`icon` 已经带后缀时不许拼成 `…/spriteFrame/spriteFrame`。
    assert.equal(
        resBarIconSpritePath({ ...cell, icon: 'icons/item/图标_兵书弓兵/spriteFrame' }),
        'icons/item/图标_兵书弓兵/spriteFrame',
    );
    // 解析不出就给空串（调用方据此"只让那一枚没图"，不抛）。
    assert.equal(resBarIconSpritePath(resBarCellOfRefId(987654, PROP_ROWS, ITEM_ROWS)), '');
    assert.equal(resBarIconSpritePath(null), '');
});

test('图标路径：item 全表逐行核对所属资源包', () => {
    const concept = new Map([
        [18501, 'top_grain'], [18502, 'top_wood'], [18503, 'top_iron'],
        [18504, 'top_coin'], [18505, 'top_stamina'],
    ]);
    // 10012 随机卡牌碎片直接复用主界面宝箱图 `image/main/chest/chest_box`（resources 包），不走 icons/。
    const sharedChest = new Set([10012]);
    const noArt: number[] = [];
    for (const row of ITEM_ROWS) {
        const path = resBarIconSpritePath(resBarCellOfRefId(row.resId, [], ITEM_ROWS));
        const art = concept.get(Number(row.resId));
        if (art) {
            assert.equal(path, `image/concept/${art}/spriteFrame`);
            assert.ok(existsSync(`assets/bundles/bigmap/${iconPng(path)}`), path);
            concept.delete(Number(row.resId));
            continue;
        }
        if (sharedChest.has(Number(row.resId))) {
            assert.equal(path, 'image/main/chest/chest_box/spriteFrame');
            assert.ok(existsSync(`${RESOURCES}/${iconPng(path)}`), path);
            sharedChest.delete(Number(row.resId));
            continue;
        }
        if (!path) continue; // 表里没填 icon 的行（当前 11 行）—— 只能飘数字
        assert.match(path, /^icons\/[^/]+\/.+\/spriteFrame$/, `${row.resId} 的路径形状不对：${path}`);
        assert.doesNotMatch(path, /spriteFrame\/spriteFrame/, `${row.resId} 后缀拼重了`);
        if (!existsSync(`${RESOURCES}/${iconPng(path)}`) && !existsSync(`${MAIN_PAGES}/${iconPng(path)}`)) {
            noArt.push(Number(row.resId));
        }
    }
    assert.equal(concept.size, 0, '大地图五种资源应全部配置');
    assert.equal(sharedChest.size, 0, '10012 共享宝箱图应命中');
    // 容差 = 「表里没填 icon 的行」+ 真正的美术缺口，**不许再涨**。
    // 涨了说明有道具的图两边都没有 ⇒ 随机格奖励会飘一个没有图标的 `+N`，及时催美术。
    assert.ok(
        noArt.length <= 12,
        `item 表里有 ${noArt.length} 行的美术两边都缺：${noArt.slice(0, 20).join(', ')}`,
    );
});
