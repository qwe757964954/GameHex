/**
 * 「商城」回归测试网（外壳 `Store` + 5 个分段 prefab + 内容表 + 视图交互守卫）。
 *
 * 分五段，各守一件事：
 *
 *   A. **版面表**（`StoreTable` + `store-section-layout`）—— 5 段配置、网格参数、分组高度、美术清单与九宫格。
 *   B. **内容表**（`StoreShopTable`）—— 逐格文案、数量、品质框与图标磁盘存在性。
 *   C. **6 张 prefab 结构 + 几何 + 视觉样式** —— 脚本 cid 反解、全节点 UI_2D、顶部资源条嵌套实例与领地同款皮肤、
 *      特卖/基础两页签 + 分组布局、5 段新植物卡通视觉几何与按钮组件。
 *   D. **接线** —— `MainTab.Shop` 路由、`StorePage.prefabPath` 大小写、5 段 `sectionKey`。
 *   E. **运行期行为回归** —— `StoreIcon` 防乱序回写、`StorePage` 页签切换配色与显隐。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

import {
    storeSectionOf,
    type StoreSectionKey,
} from '../assets/script/app/store/StoreTable';
import {
    STORE_ART,
    STORE_CARD_H,
    STORE_CARD_W,
    STORE_CONTENT_PADDING_BOTTOM,
    STORE_GOODS_COL_X,
    STORE_GOODS_H,
    STORE_GOLD_H,
    STORE_GRID,
    STORE_GRID_COL_X,
    STORE_GROUP_GAP,
    STORE_OFFERS_H,
    STORE_SECTION_H,
    STORE_SECTION_LIST_TOP,
    STORE_SILVER_COL_X,
    STORE_TAB_SECTIONS,
} from './fixtures/store-section-layout';
import { STORE_COST_ICON_GAP, storeCostRowX } from '../assets/script/app/store/StoreCostTable';
import {
    STORE_CHEST_ROWS,
    STORE_GIFT_ROW,
    STORE_GOLD_ROWS,
    STORE_GOODS_ROWS,
    STORE_QUALITY_FRAMES,
    STORE_SILVER_ROWS,
    storeCardCount,
    storeGoodsCardArt,
    storeQualityFrame,
} from '../assets/script/app/store/StoreShopTable';
import { mainTabTarget, MainTab } from '../assets/script/app/main/MainTabModel';
import { assetExists, assetPath } from './helpers/asset-paths';
import { applyInstanceOverrides } from './helpers/prefab-overrides';

const ICON_RES_FANTASY_JADE = 'icons/resource/图标_钻石';
const ICON_COPPER = 'icons/resource/图标_铜币';
const ICON_KEY = 'icons/item/图标_金钥匙';

// 宝箱两档的钥匙逐档不同（10991 银 / 10992 金）。
assert.equal(STORE_CHEST_ROWS[0].keyResId, 10991, '1 档钥匙应是 10991（gemBox[0].priceType）');
assert.equal(STORE_CHEST_ROWS[1].keyResId, 10992, '2 档钥匙应是 10992（gemBox[1].priceType）');
assert.equal(STORE_CHEST_ROWS[0].keyIcon, 'icons/item/图标_银钥匙', '1 档应显示银钥匙');
assert.equal(STORE_CHEST_ROWS[1].keyIcon, ICON_KEY, '2 档应显示金钥匙');
assert.notEqual(STORE_CHEST_ROWS[0].keyIcon, STORE_CHEST_ROWS[1].keyIcon, '两档钥匙图标不能相同');

// ============================================================
// A. 版面表（StoreTable）
// ============================================================

const KEYS: readonly StoreSectionKey[] = ['gem', 'gift', 'gold', 'silver', 'goods'];
const STORE_SECTIONS = KEYS.map((key) => storeSectionOf(key));
const GRID_KEYS = ['gold', 'silver', 'goods'] as const;

test('A1 5 段配置：键 / prefab 名 / 标题逐位对齐', () => {
    assert.deepEqual(STORE_SECTIONS.map((s) => s.key), [...KEYS]);
    assert.deepEqual(STORE_SECTIONS.map((s) => s.prefab), [
        'StoreGemBox', 'StoreLevelGift', 'StoreGold', 'StoreSilver', 'StoreGoods',
    ]);
    assert.deepEqual(STORE_SECTIONS.map((s) => s.title), [
        '宝石宝箱', '50关卡礼包', '钻石', '银币', '黑市宝箱',
    ]);
});

test('A2 段高按「list 顶边 + 真实行数」长出来', () => {
    assert.deepEqual({ ...STORE_SECTION_H }, { gem: 623, gift: 296, gold: 629, silver: 301, goods: 910 });
    for (const key of GRID_KEYS) {
        const rows = STORE_GRID.rows[key];
        const expect = STORE_SECTION_LIST_TOP[key] + rows * STORE_CARD_H[key] + (rows - 1) * STORE_GRID.lineGap[key];
        assert.equal(STORE_SECTION_H[key], expect, `${key} 段高`);
    }
    assert.equal(STORE_SECTION_LIST_TOP.gem + 262 + 12 + 262, STORE_SECTION_H.gem);
});

test('A3 三组高度 = 组内段高之和 + 段间距', () => {
    assert.equal(STORE_OFFERS_H, 933);
    assert.equal(STORE_GOLD_H, 629);
    assert.equal(STORE_GOODS_H, 1227, '材料商店 = 银币 301 + 间距 16 + 黑市宝箱 910（2026-12-21 银币移入材料商店）');
    assert.deepEqual([...STORE_TAB_SECTIONS.Offers], ['gift', 'gem']);
    assert.deepEqual([...STORE_TAB_SECTIONS.Gold], ['gold']);
    assert.deepEqual([...STORE_TAB_SECTIONS.Goods], ['silver', 'goods']);
});

test('A4 网格参数：黑市/金币三列 196px，银币单行四列 158px', () => {
    assert.deepEqual([...STORE_GRID_COL_X], [-231, 0, 231]);
    assert.deepEqual([...STORE_GOODS_COL_X], [-230, 0, 230]);
    assert.deepEqual([...STORE_SILVER_COL_X], [-253.5, -84.5, 84.5, 253.5]);
    assert.equal(STORE_CARD_W.goods, 196);
    assert.equal(STORE_CARD_W.gold, 196);
    assert.equal(STORE_CARD_H.gold, 261);
    assert.equal(STORE_CARD_W.silver, 158);
    for (const key of GRID_KEYS) {
        const section = STORE_SECTIONS.find((s) => s.key === key)!;
        const cols = STORE_GRID.cols[key];
        assert.equal(section.rows, STORE_GRID.rows[key], `${key} rows`);
        assert.equal(section.lineGap, STORE_GRID.lineGap[key], `${key} lineGap`);
        assert.ok(section.rows * cols >= section.cards, `${key} 的 ${section.cards} 张放不进 ${section.rows}×${cols}`);
        assert.ok(section.cards > (section.rows - 1) * cols, `${key} 的行数多算了一行`);
    }
    for (const key of ['gem', 'gift'] as const) {
        const section = STORE_SECTIONS.find((s) => s.key === key)!;
        assert.equal(section.rows, 0, `${key} 不该有 rows`);
        assert.equal(section.lineGap, 0, `${key} 不该有 lineGap`);
    }
});

test('A5b 段键索引 `storeSectionOf` 与 `STORE_SECTIONS` 逐项一致', () => {
    for (const section of STORE_SECTIONS) {
        assert.equal(storeSectionOf(section.key), section);
    }
    assert.throws(() => storeSectionOf(''), /未知商城段键/);
    assert.throws(() => storeSectionOf('gem2'), /未知商城段键/);
});

test('A6 商城美术资产齐备：蓝湖切图与历史卡面均在磁盘且 meta 合法', () => {
    assert.equal(STORE_ART.root, 'image/store');
    const artDir = 'assets/bundles/main-pages/image/store';
    const allArt = [
        ...STORE_ART.newArt,
        STORE_ART.chestLow, STORE_ART.chestHigh,
        STORE_ART.giftCard, STORE_ART.rebate, STORE_ART.slot, STORE_ART.btnGold, STORE_ART.btnCream,
        STORE_ART.oldCardBlue,
        STORE_ART.video, STORE_ART.help, STORE_ART.gemBlue, STORE_ART.gemGold, STORE_ART.gemPurple,
    ];
    for (const name of allArt) {
        const png = `${artDir}/${name}.png`;
        assert.ok(existsSync(png), `缺图：${png}`);
        const meta = JSON.parse(readFileSync(`${png}.meta`, 'utf8')) as {
            userData?: { type?: string };
            subMetas?: { f9941?: { userData?: { width?: number; height?: number } } };
        };
        assert.equal(meta.userData?.type, 'sprite-frame', `${name} 的 meta 不是 sprite-frame`);
        assert.ok(meta.subMetas?.f9941?.userData, `${name} 缺 @f9941 子资源`);
    }
});

test('A7 资源条不再有代码常量 —— 格数配置落在 prefab（见 C1b）', () => {
    const tableSrc = readFileSync('assets/script/app/store/StoreTable.ts', 'utf8');
    assert.ok(
        !/export\s+const\s+STORE_RES_KEYS/.test(tableSrc),
        'STORE_RES_KEYS 不该回来：格数配置的真源是 Store.prefab 的 ResBar.resKeys',
    );
});

// ============================================================
// B. 内容表（StoreShopTable）
// ============================================================

test('B1 每段卡片数 = 内容表长度', () => {
    for (const section of STORE_SECTIONS) {
        assert.equal(storeCardCount(section.key), section.cards, `${section.key} 卡片数`);
    }
    assert.equal(storeCardCount('nope'), 0);
});

test('B2 宝箱段两张卡：植物卡通底图 + 金色圆角按钮 + 棕墨文字', () => {
    assert.equal(STORE_CHEST_ROWS.length, 2);
    const [low, high] = STORE_CHEST_ROWS;
    assert.equal(low.quality, 'low');
    assert.equal(low.art, STORE_ART.chestLow);
    assert.equal(low.buttonArt, STORE_ART.btnGold);
    assert.deepEqual([...low.buttonColor], [0x3a, 0x1e, 0x0a]);
    assert.equal(high.quality, 'high');
    assert.equal(high.art, STORE_ART.chestHigh);
    assert.equal(high.buttonArt, STORE_ART.btnGold);
    assert.deepEqual([...high.buttonColor], [0x3a, 0x1e, 0x0a]);
    for (const row of STORE_CHEST_ROWS) {
        assert.match(row.title, /^剩余\d+次必得 .+宝石$/);
        assert.ok(row.own.length > 0 && row.cost1.length > 0 && row.cost10.length > 0);
    }
});

test('B3 关卡礼包段：id=18 / 550% 返利 / 限购 1/1 / 3 个奖励槽', () => {
    assert.equal(STORE_GIFT_ROW.title, STORE_SECTIONS.find((s) => s.key === 'gift')!.title);
    assert.equal(STORE_GIFT_ROW.title, '50关卡礼包');
    assert.equal(STORE_GIFT_ROW.level, 50);
    assert.equal(STORE_GIFT_ROW.rebate, '550%');
    assert.equal(STORE_GIFT_ROW.buyCount, '限购 1/1');
    assert.equal(STORE_GIFT_ROW.price, '1280');
    assert.equal(STORE_GIFT_ROW.priceIcon, ICON_RES_FANTASY_JADE);
    assert.equal(STORE_GIFT_ROW.rewards.length, 3);
    assert.deepEqual(
        STORE_GIFT_ROW.rewards.map((r) => [r.iconPath, r.quality, r.count]),
        [[ICON_KEY, 5, 10], ['icons/item/图标_图纸_问号', 3, 200], [ICON_COPPER, 4, 25000]],
    );
});

test('B4 金币段（金币铺）6 档：金币数递增 / N元 / 图标是蓝湖金币堆', () => {
    assert.equal(STORE_GOLD_ROWS.length, 6);
    assert.deepEqual(STORE_GOLD_ROWS.map((r) => r.name), ['少量钻石', '一堆钻石', '很多钻石', '一袋钻石', '一箱钻石', '海量钻石']);
    assert.deepEqual(STORE_GOLD_ROWS.map((r) => r.coin), [60, 300, 680, 1280, 3280, 6480]);
    assert.deepEqual(STORE_GOLD_ROWS.map((r) => r.rmb), [6, 30, 68, 128, 328, 648]);
    STORE_GOLD_ROWS.forEach((row, i) => {
        assert.equal(row.id, i + 1);
        assert.equal(row.iconPath, `image/store/store_gold_pile_0${i + 1}`);
        assert.equal(row.extraIcon, 'image/store/store_gold_coin');
        assert.ok(row.name.length > 0);
    });
    const stale = ['商店_金币001', '商店_金币002', '商店_金币003'];
    for (const row of STORE_GOLD_ROWS) {
        for (const s of stale) assert.ok(!row.iconPath.includes(s), `金币段又用回旧资源 ${s}`);
    }
});

test('B5 银币段（铜钱铺）4 档：只有第一格看视频免费，4 格都有铜钱图', () => {
    assert.equal(STORE_SILVER_ROWS.length, 4);
    assert.deepEqual(STORE_SILVER_ROWS.map((r) => r.name), ['银币x520', '银币x300', '银币x1000', '银币x5000']);
    assert.equal(STORE_SILVER_ROWS.filter((r) => r.video).length, 1);
    assert.equal(STORE_SILVER_ROWS[0]!.video, true);
    assert.equal(STORE_SILVER_ROWS[0]!.price, '免费');
    assert.deepEqual(STORE_SILVER_ROWS.map((r) => r.iconPath), [
        'icons/resource/图标_货币_几个铜钱',
        'icons/resource/图标_货币_几个铜钱',
        'icons/resource/图标_货币_少量铜钱',
        'icons/resource/图标_货币_大量铜钱',
    ]);
});

test('B6 黑市宝物段 7 格：图标 / 品质 / 件数 / 价格齐备', () => {
    assert.equal(STORE_GOODS_ROWS.length, 7);
    assert.deepEqual(STORE_GOODS_ROWS.map((r) => r.name), [
        '随机装备图纸', '随机卡牌碎片', '天赋石', '城墙升级石', '城墙突破石', '守卫塔芯片', '守卫塔升级图纸',
    ]);
    for (const row of STORE_GOODS_ROWS) {
        assert.ok(row.bought <= row.limit);
        assert.ok(row.limit > 0);
        assert.match(row.price, /^\d+$/);
        if (row.id === 2) assert.equal(row.iconPath, 'image/main/chest/chest_box');
        else if (row.id === 3) assert.equal(row.iconPath, 'icons/common/图标_突破丹');
        else assert.match(row.iconPath, /^icons\//);
        assert.ok(row.quality >= 1 && row.quality <= 4);
        assert.ok(Number(row.number) > 0);
    }
    assert.deepEqual(STORE_GOODS_ROWS.map((r) => r.price), ['100', '100', '10', '100', '30', '30', '10']);
});

test('B7 品质框映射：1..7 全有、越界夹到两端', () => {
    assert.deepEqual({ ...STORE_QUALITY_FRAMES }, {
        1: 'image/frame/common_img_pzk_05',
        2: 'image/frame/common_img_pzk_03',
        3: 'image/frame/common_img_pzk_04',
        4: 'image/frame/common_img_pzk_02',
        5: 'image/frame/common_img_pzk_01',
        6: 'image/frame/common_img_pzk_06',
        7: 'image/frame/common_img_pzk_07',
    });
    assert.equal(storeQualityFrame(0), STORE_QUALITY_FRAMES[1]);
    assert.equal(storeQualityFrame(2), STORE_QUALITY_FRAMES[2]);
    assert.equal(storeQualityFrame(5), STORE_QUALITY_FRAMES[5]);
    assert.equal(storeQualityFrame(9), STORE_QUALITY_FRAMES[7]);
    assert.equal(storeGoodsCardArt(1), 'image/store/store_card_green');
    assert.equal(storeGoodsCardArt(2), 'image/store/store_card_blue');
    assert.equal(storeGoodsCardArt(3), 'image/store/store_card_blue');
    assert.equal(storeGoodsCardArt(4), 'image/store/store_card_purple');
    assert.equal(storeGoodsCardArt(0), 'image/store/store_card_green');
    assert.equal(storeGoodsCardArt(9), 'image/store/store_card_purple');
});

test('B8 段内图标都在磁盘上且 meta 是 sprite-frame', () => {
    const paths = new Set<string>([
        ...STORE_CHEST_ROWS.map((r) => r.keyIcon),
        STORE_GIFT_ROW.priceIcon,
        ...STORE_GIFT_ROW.rewards.map((r) => r.iconPath),
        ...STORE_GOLD_ROWS.flatMap((r) => [r.iconPath, r.extraIcon]),
        ...STORE_SILVER_ROWS.map((r) => r.iconPath),
        ...STORE_GOODS_ROWS.map((r) => r.iconPath),
        ...Object.values(STORE_QUALITY_FRAMES),
    ]);
    for (const rel of paths) {
        const png = assetPath(`${rel}.png`);
        assert.ok(existsSync(png), `缺图：${png}`);
        const meta = JSON.parse(readFileSync(`${png}.meta`, 'utf8')) as {
            userData?: { type?: string }; subMetas?: Record<string, unknown>;
        };
        assert.equal(meta.userData?.type, 'sprite-frame', `${rel} 的 meta 不是 sprite-frame`);
        assert.ok(meta.subMetas?.f9941, `${rel} 缺 @f9941 子资源`);
    }
});

// ============================================================
// C. 6 张 prefab 结构 + 几何
// ============================================================

const PREFAB_DIR = assetPath('ui/Store');
const SHELL_TS = 'assets/script/app/store/StorePage.ts';
const SECTION_TS = 'assets/script/app/store/StoreSectionPage.ts';
const SECTION_CARD_TS = [
    'assets/script/app/store/StoreChestCard.ts',
    'assets/script/app/store/StoreGiftCard.ts',
    'assets/script/app/store/StoreGoldCard.ts',
    'assets/script/app/store/StoreSilverCard.ts',
    'assets/script/app/store/StoreGoodsCard.ts',
];
const RESBAR_TS = 'assets/script/app/common/ResBar.ts';
const RESBAR_SLOT_TS = 'assets/script/app/main/MainResBarSlot.ts';
const RESBAR_PREFAB = assetPath('ui/common/ResBar.prefab');
const UI_2D = 33554432;
const KEYS_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const INSTANCE_SHELL = '(嵌套实例)';

function cidOf(metaPath: string): string {
    const uuid = (JSON.parse(readFileSync(metaPath, 'utf8')) as { uuid: string }).uuid;
    const hex = uuid.replace(/-/g, '');
    let cid = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        cid += KEYS_B64[v >> 6]! + KEYS_B64[v & 63]!;
    }
    return cid;
}

function storeSpriteUuid(name: string): string {
    const meta = JSON.parse(readFileSync(`assets/bundles/main-pages/image/store/${name}.png.meta`, 'utf8')) as {
        subMetas: { f9941: { uuid: string } };
    };
    return meta.subMetas.f9941.uuid;
}

type Entry = Record<string, unknown>;
interface Rect { readonly left: number; readonly top: number; readonly w: number; readonly h: number }
interface InstanceShell {
    readonly uuid: string | null;
    readonly overrides: Readonly<Record<string, unknown>>;
}

const SHELL_NODE_PROPS = new Set(['_name', '_lpos', '_lrot', '_euler', '_lscale', '_layer', '_active']);

function analyze(rel: string, originX: number, originY: number) {
    const disk = `${PREFAB_DIR}/${rel}.prefab`;
    assert.ok(existsSync(disk), `prefab 不存在：${disk}`);
    assert.ok(existsSync(`${disk}.meta`), `缺 ${rel}.prefab.meta`);
    const entries = JSON.parse(readFileSync(disk, 'utf8')) as Entry[];
    const at = (ref: unknown): Entry | null =>
        (ref && typeof ref === 'object' && '__id__' in (ref as Entry))
            ? entries[(ref as { __id__: number }).__id__]!
            : null;

    const shellOf = (node: Entry): InstanceShell | null => {
        const prefabInfo = node._prefab ? at(node._prefab) : null;
        if (!prefabInfo) return null;
        const instance = prefabInfo.instance ? at(prefabInfo.instance) : null;
        const overrides: Record<string, unknown> = {};
        for (const ref of ((instance?.propertyOverrides ?? []) as unknown[])) {
            const entry = at(ref) as { propertyPath?: string[]; value?: unknown; targetInfo?: unknown } | null;
            const path = entry?.propertyPath?.join('.');
            if (!path) continue;
            const target = at(entry!.targetInfo as unknown) as { localID?: string[] } | null;
            const onRoot = (target?.localID?.[0] ?? null) === (prefabInfo.fileId ?? null);
            if (SHELL_NODE_PROPS.has(path) && !onRoot) continue;
            overrides[path] = entry!.value;
        }
        return { uuid: ((prefabInfo.asset as { __uuid__?: string } | undefined)?.__uuid__) ?? null, overrides };
    };

    const nodes = entries.filter((e) => e && e.__type__ === 'cc.Node');
    const root = nodes[0]!;
    const rects = new Map<string, Rect>();
    const shells = new Map<string, InstanceShell>();
    const names = new Map<Entry, string>();
    const compsAt = new Map<string, string[]>();
    const nodeAtPath = new Map<string, Entry>();

    const walk = (node: Entry, parentPath: string, pCx: number, pCy: number, pSx: number, pSy: number): void => {
        const shell = shellOf(node);
        const name = (node._name as string) ?? (shell?.overrides._name as string) ?? INSTANCE_SHELL;
        names.set(node, name);
        const path = parentPath ? `${parentPath}/${name}` : name;
        nodeAtPath.set(path, node);
        if (shell) shells.set(path, shell);
        const pos = (node._lpos ?? shell?.overrides._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
        const cx = pCx + pos.x * pSx;
        const cy = pCy - pos.y * pSy;
        if (!node._components) {
            rects.set(path, { left: cx, top: cy, w: 0, h: 0 });
            return;
        }
        const scale = (node._lscale ?? { x: 1, y: 1 }) as { x: number; y: number };
        const comps = ((node._components ?? []) as unknown[]).map(at);
        compsAt.set(path, comps.map((c) => String(c?.__type__ ?? '?')).filter((t) => t !== 'cc.UITransform'));
        const uit = comps.find((c) => c?.__type__ === 'cc.UITransform');
        const size = (uit?._contentSize ?? { width: 0, height: 0 }) as { width: number; height: number };
        const anchor = (uit?._anchorPoint ?? { x: 0.5, y: 0.5 }) as { x: number; y: number };
        const sx = pSx * (scale.x ?? 1);
        const sy = pSy * (scale.y ?? 1);
        const xa = -anchor.x * size.width * sx;
        const xb = (1 - anchor.x) * size.width * sx;
        const ya = -anchor.y * size.height * sy;
        const yb = (1 - anchor.y) * size.height * sy;
        rects.set(path, {
            left: cx + Math.min(xa, xb),
            top: cy - Math.max(ya, yb),
            w: Math.abs(xb - xa),
            h: Math.abs(yb - ya),
        });
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (!c) continue;
            walk(c, path, cx, cy, sx, sy);
        }
    };
    walk(root, '', originX, originY, 1, 1);
    const rootName = names.get(root) ?? rel;
    const spriteUuidAt = (path: string): string | null => {
        const node = nodeAtPath.get(path);
        assert.ok(node, `找不到节点路径「${path}」`);
        const comps = ((node!._components ?? []) as unknown[]).map(at);
        const spr = comps.find((c) => c?.__type__ === 'cc.Sprite');
        assert.ok(spr, `${path} 缺少 cc.Sprite`);
        return ((spr!._spriteFrame as { __uuid__?: string } | undefined)?.__uuid__) ?? null;
    };
    return {
        disk, entries, nodes, realNodes: nodes.filter((n) => n._components),
        root, rootName, rects, shells, names, compsAt, nodeAtPath, spriteUuidAt, at,
    };
}

const shell = analyze('Store', 360, 640);
const sections = Object.fromEntries(STORE_SECTIONS.map((s) => [s.key, analyze(s.prefab, 666 / 2, 0)])) as
    Record<StoreSectionKey, ReturnType<typeof analyze>>;

function near(actual: number, expect: number): boolean {
    return Math.abs(actual - expect) < 0.01;
}

function expectRect(bundle: ReturnType<typeof analyze>, path: string, left: number, top: number, w: number, h: number, label = ''): void {
    const rect = bundle.rects.get(path);
    assert.ok(rect, `找不到节点路径「${path}」${label}`);
    assert.ok(
        near(rect.left, left) && near(rect.top, top) && near(rect.w, w) && near(rect.h, h),
        `${label}${path} 期望 (${left},${top},${w}×${h})，实得 (${rect.left},${rect.top},${rect.w}×${rect.h})`,
    );
}

function expectAllUi2D(bundle: ReturnType<typeof analyze>, label: string): void {
    assert.ok(bundle.realNodes.length > 0, `${label} 一个真实节点都没有`);
    const layers = [...new Set(bundle.realNodes.map((n) => n._layer))];
    assert.deepEqual(layers, [UI_2D], `${label} 出现非 UI_2D 的 layer：${layers.join(', ')}`);
}

function expectComps(bundle: ReturnType<typeof analyze>, path: string, wanted: string[], label = ''): void {
    const got = bundle.compsAt.get(path);
    assert.ok(got, `找不到节点路径「${path}」${label}`);
    assert.deepEqual([...got].sort(), [...wanted].sort(), `${label}${path} 组件期望 [${wanted.join(', ')}]，实得 [${got.join(', ')}]`);
}

function topOrder(bundle: ReturnType<typeof analyze>): string[] {
    return ((bundle.root._children ?? []) as unknown[]).map((c) => bundle.names.get(bundle.at(c)!)!);
}

function expectRootScript(bundle: ReturnType<typeof analyze>, tsPath: string, label: string): void {
    const cid = cidOf(`${tsPath}.meta`);
    assert.equal(cid.length, 23, 'cid 应为 23 字符');
    const comp = bundle.entries.find((e) => e?.__type__ === cid);
    assert.ok(comp, `${label} 根上必须挂 ${tsPath}（cid ${cid} 反解不到）`);
    const node = comp!.node as { __id__?: number } | undefined;
    assert.equal(node?.__id__, bundle.entries.indexOf(bundle.root), `${label} 脚本必须挂在根节点上`);
    const custom = [...new Set(bundle.entries.map((e) => e?.__type__).filter((t) => t && !String(t).startsWith('cc.')))];
    const known = new Set([
        cidOf(`${SHELL_TS}.meta`),
        cidOf(`${SECTION_TS}.meta`),
        ...SECTION_CARD_TS.map((path) => cidOf(`${path}.meta`)),
        'CCPropertyOverrideInfo',
    ]);
    for (const t of custom) assert.ok(known.has(String(t)), `${label} 出现未知自定义 cid ${String(t)}`);
}

function rootTransform(bundle: ReturnType<typeof analyze>): Rect {
    return bundle.rects.get(bundle.rootName)!;
}

function effectiveResBarLayout(): { width: number; height: number; cells: Map<string, { dx: number; dy: number }> } {
    const common = JSON.parse(readFileSync(RESBAR_PREFAB, 'utf8')) as Entry[];
    const uuid = (JSON.parse(readFileSync(`${RESBAR_PREFAB}.meta`, 'utf8')) as { uuid: string }).uuid;
    const info = shell.entries.find(
        (e) => e?.__type__ === 'cc.PrefabInfo' && (e.asset as { __uuid__?: string } | undefined)?.__uuid__ === uuid,
    )!;
    assert.ok(info, `Store.prefab 里找不到实例化 ${RESBAR_PREFAB} 的 PrefabInfo`);
    const objects = applyInstanceOverrides(common, shell.entries, shell.at(info!.instance)!) as Entry[];
    const at = (ref: unknown): Entry | null =>
        (ref && typeof ref === 'object' && '__id__' in (ref as Entry)) ? objects[(ref as { __id__: number }).__id__]! : null;
    const root = objects.find((e) => e && e.__type__ === 'cc.Node' && e._parent === null)!;
    const uit = ((root._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.UITransform')!;
    const size = uit._contentSize as { width: number; height: number };
    const cells = new Map<string, { dx: number; dy: number }>();
    for (const child of ((root._children ?? []) as unknown[])) {
        const node = at(child)!;
        const pos = node._lpos as { x: number; y: number };
        cells.set(String(node._name), { dx: pos.x, dy: pos.y });
    }
    return { width: size.width, height: size.height, cells };
}

function resBarSkinOf(hostPrefab: string): Map<string, string[]> {
    const entries = JSON.parse(readFileSync(hostPrefab, 'utf8')) as Entry[];
    const uuid = (JSON.parse(readFileSync(`${RESBAR_PREFAB}.meta`, 'utf8')) as { uuid: string }).uuid;
    const info = entries.find(e => e.__type__ === 'cc.PrefabInfo'
        && (e.asset as { __uuid__?: string } | undefined)?.__uuid__ === uuid);
    let effective: Entry[];
    if (info?.instance) {
        const source = JSON.parse(readFileSync(RESBAR_PREFAB, 'utf8')) as Entry[];
        const instance = entries[(info.instance as { __id__: number }).__id__];
        effective = applyInstanceOverrides(source, entries, instance) as Entry[];
    } else {
        // 领地顶栏已把资源栏内联进公共件 HudTopBar.prefab（不再嵌套 ResBar 实例），按子树取组件。
        assert.ok(hostPrefab.endsWith('HudTopBar.prefab'), `${hostPrefab} 里找不到 ResBar 实例`);
        const ids = new Set<number>();
        const walk = (node: Entry | undefined): void => {
            if (!node || node.__type__ !== 'cc.Node') return;
            for (const ref of (node._components ?? []) as { __id__: number }[]) ids.add(ref.__id__);
            for (const ref of (node._children ?? []) as { __id__: number }[]) walk(entries[ref.__id__]);
        };
        walk(entries.find(e => e.__type__ === 'cc.Node' && e._name === 'ResBar'));
        effective = [...ids].map((id) => entries[id]);
    }
    const skin = new Map<string, string[]>();
    for (const item of effective) {
        if (item.__type__ !== 'cc.Label' && item.__type__ !== 'cc.Sprite') continue;
        for (const [key, value] of Object.entries(item)) {
            const bucket = skin.get(key) ?? [];
            bucket.push(JSON.stringify(value));
            skin.set(key, bucket);
        }
    }
    return skin;
}

test('C1 外壳 `Store`：背景 + 深色面板 + 左置资源条 + 滚动区 + 底部三页签栏', () => {
    assert.equal(shell.rootName, 'Store');
    assert.equal(shell.root._parent, null);
    expectAllUi2D(shell, '外壳');
    expectRootScript(shell, SHELL_TS, '外壳');
    assert.deepEqual(topOrder(shell), ['Bg', 'ShopPanel', 'ResBar', 'ScrollView', 'TabBar']);

    expectRect(shell, 'Store', 0, 0, 720, 1280, '外壳根 ');
    expectRect(shell, 'Store/Bg', 0, 0, 720, 756, '背景 ');
    expectRect(shell, 'Store/ShopPanel', 0, 416, 720, 864, '暗色面板 ');
    assert.equal(shell.spriteUuidAt('Store/Bg'), storeSpriteUuid(STORE_ART.bg));
    assert.equal(shell.spriteUuidAt('Store/ShopPanel'), storeSpriteUuid(STORE_ART.panel));

    expectRect(shell, 'Store/ResBar', 204, 78, 0, 0, '资源条实例锚点 ');
    const rb = effectiveResBarLayout();
    assert.equal(rb.width, 392);
    assert.equal(rb.height, 52);
    for (const [name, expectDx] of [['Res0', -130], ['Res1', 0], ['Res2', 130]] as const) {
        const cell = rb.cells.get(name);
        assert.ok(cell, `ResBar 缺少 ${name}`);
        assert.equal(cell!.dx, expectDx, `${name} 横向排布`);
    }

    expectRect(shell, 'Store/ScrollView', 27, 463, 666, 580, '滚动区 ');
    expectRect(shell, 'Store/ScrollView/view', 27, 463, 666, 580, '蒙版 ');
    expectRect(shell, 'Store/ScrollView/view/content', 27, 463, 666, STORE_OFFERS_H + STORE_CONTENT_PADDING_BOTTOM, 'content ');
    expectRect(shell, 'Store/TabBar', 35, 1043, 650, 63, '底部页签栏 ');
    expectRect(shell, 'Store/TabBar/Bg', 35, 1050, 650, 56, '页签底条 ');
    assert.equal(shell.spriteUuidAt('Store/TabBar/Bg'), storeSpriteUuid(STORE_ART.tabBarBg));
    assert.equal(shell.spriteUuidAt('Store/TabBar/OffersTab/Selected'), storeSpriteUuid(STORE_ART.tabOn));
    assert.equal(shell.spriteUuidAt('Store/TabBar/GoldTab/Selected'), storeSpriteUuid(STORE_ART.tabOn));
    assert.equal(shell.spriteUuidAt('Store/TabBar/GoodsTab/Selected'), storeSpriteUuid(STORE_ART.tabOn));
    expectRect(shell, 'Store/TabBar/OffersTab', 35.33, 1043, 216, 63, '特惠礼包页签 ');
    expectRect(shell, 'Store/TabBar/GoldTab', 252, 1043, 216, 63, '钻石直充页签 ');
    expectRect(shell, 'Store/TabBar/GoodsTab', 468.67, 1043, 216, 63, '材料商店页签 ');
    assert.equal(shell.nodeAtPath.get('Store/TabBar/OffersTab/Selected')!._active, true);
    assert.equal(shell.nodeAtPath.get('Store/TabBar/GoldTab/Selected')!._active, false);
    assert.equal(shell.nodeAtPath.get('Store/TabBar/GoodsTab/Selected')!._active, false);
    const tabLabelOf = (path: string): string => {
        const node = shell.nodeAtPath.get(path)!;
        const comp = ((node._components ?? []) as unknown[]).map(shell.at).find((c) => c?.__type__ === 'cc.Label')!;
        return String(comp._string);
    };
    assert.equal(tabLabelOf('Store/TabBar/OffersTab/Label'), '特惠礼包');
    assert.equal(tabLabelOf('Store/TabBar/GoldTab/Label'), '钻石直充');
    assert.equal(tabLabelOf('Store/TabBar/GoodsTab/Label'), '材料商店');

    const pageComp = shell.entries.find((e) => e?.__type__ === cidOf(`${SHELL_TS}.meta`))!;
    for (const prop of [
        'scroll', 'sections', 'offers', 'gold', 'goods',
        'offersTab', 'goldTab', 'goodsTab',
        'offersSelected', 'goldSelected', 'goodsSelected',
        'offersLabel', 'goldLabel', 'goodsLabel',
    ]) {
        const ref = pageComp[prop] as { __id__?: number } | undefined;
        assert.ok(ref && typeof ref.__id__ === 'number', `StorePage.${prop} 未绑定`);
    }
});

test('C1b 资源条 = 公共件 `ResBar` 的嵌套实例：商店只展示银币与金币，不展示体力', () => {
    const commonUuid = (JSON.parse(readFileSync(`${RESBAR_PREFAB}.meta`, 'utf8')) as { uuid: string }).uuid;
    const bar = shell.shells.get('Store/ResBar');
    assert.ok(bar, 'Store/ResBar 必须是嵌套实例壳');
    assert.equal(bar!.uuid, commonUuid);
    assert.equal(bar!.overrides._name, 'ResBar');
    assert.equal(bar!.overrides.resKeys, 'gold,coin');
    assert.deepEqual(String(bar!.overrides.resKeys).split(','), ['gold', 'coin']);
    assert.ok(!String(bar!.overrides.resKeys).split(',').includes('end'), '商城顶栏不应显示体力');
    assert.ok(!('openRefId' in bar!.overrides));

    const COIN_BG = '14bf6f59-1e25-428c-b7be-5c2227e5d5e6@f9941';
    const HUD_ADD = 'd81867c6-e60b-42af-9766-9a9e28a42933@f9941';
    const shopSkin = resBarSkinOf(`${PREFAB_DIR}/Store.prefab`);
    const arenaSkin = resBarSkinOf(assetPath('ui/common/HudTopBar.prefab'));
    const frames = [...(shopSkin.get('_spriteFrame') ?? [])]
        .map((v) => (JSON.parse(v) as { __uuid__?: string } | null)?.__uuid__);
    assert.equal(frames.filter((u) => u === COIN_BG).length, 3, '三格底框必须为 hud_coin_bg');
    assert.equal(frames.filter((u) => u === HUD_ADD).length, 3, '三格加号必须为 hud_add');
    for (const path of [
        '_spriteFrame', '_fontSize', '_lineHeight', '_isBold', '_horizontalAlign',
        '_enableOutline', '_outlineColor', '_fontFamily',
    ]) {
        const theirs = arenaSkin.get(path) ?? [];
        for (const value of shopSkin.get(path) ?? []) {
            assert.ok(theirs.includes(value), `商店资源条的 ${path}=${value} 与领地顶栏外观分叉`);
        }
    }

    for (const tsPath of [RESBAR_TS, RESBAR_SLOT_TS]) {
        assert.ok(!shell.entries.some((e) => e?.__type__ === cidOf(`${tsPath}.meta`)), `禁止内联 ${tsPath}`);
    }
    assert.equal(shell.nodes.filter((n) => /^Res\d+$/.test(String(n._name))).length, 0);
});

test('C2 外壳：5 个分段按特惠礼包/钻石直充/材料商店三组挂载正确 prefab 且顺序与坐标首尾相接', () => {
    const uuidOf = (prefab: string): string =>
        (JSON.parse(readFileSync(`${PREFAB_DIR}/${prefab}.prefab.meta`, 'utf8')) as { uuid: string }).uuid;
    const expectedGroups: readonly {
        readonly group: 'Offers' | 'Gold' | 'Goods';
        readonly active: boolean;
        readonly items: readonly { readonly key: StoreSectionKey; readonly instName: string }[];
    }[] = [
        {
            group: 'Offers',
            active: true,
            items: [
                { key: 'gift', instName: 'Sec1_StoreLevelGift' },
                { key: 'gem', instName: 'Sec0_StoreGemBox' },
            ],
        },
        {
            group: 'Gold',
            active: false,
            items: [
                { key: 'gold', instName: 'Sec2_StoreGold' },
            ],
        },
        {
            group: 'Goods',
            active: false,
            items: [
                { key: 'silver', instName: 'Sec3_StoreSilver' },
                { key: 'goods', instName: 'Sec4_StoreGoods' },
            ],
        },
    ];
    for (const spec of expectedGroups) {
        const groupPath = `Store/ScrollView/view/content/${spec.group}`;
        const groupNode = shell.nodeAtPath.get(groupPath);
        assert.ok(groupNode, `缺少分组节点 ${groupPath}`);
        assert.equal(groupNode!._active, spec.active, `${spec.group} 初始显隐`);
        const gap = STORE_GROUP_GAP[spec.group];
        let expectY = 0;
        for (const item of spec.items) {
            const section = storeSectionOf(item.key);
            const path = `${groupPath}/${item.instName}`;
            const instance = shell.shells.get(path);
            assert.ok(instance, `缺少分段实例 ${path}`);
            assert.equal(instance!.uuid, uuidOf(section.prefab), `${path} 挂错了 prefab`);
            const lpos = instance!.overrides._lpos as { x: number; y: number };
            assert.ok(near(lpos.x, 0), `${path} x 应为 0`);
            assert.ok(near(lpos.y, expectY), `${path} y 应为 ${expectY}，实得 ${lpos.y}`);
            expectY -= STORE_SECTION_H[item.key] + gap;
        }
    }
});

test('C4 段一 `StoreGemBox`：植物卡通宝箱卡 + 普通宝箱三颗宝石徽章 + 奶油/金色圆角按钮', () => {
    const gem = sections.gem;
    assert.equal(gem.rootName, 'StoreGemBox');
    expectAllUi2D(gem, '宝箱段');
    expectRootScript(gem, SECTION_TS, '宝箱段');
    expectComps(gem, 'StoreGemBox/List/Card0', [cidOf(SECTION_CARD_TS[0] + '.meta')], '宝箱卡只挂卡组件 ');
    assert.deepEqual(topOrder(gem), ['TitleBar', 'Title', 'List']);
    expectRect(gem, 'StoreGemBox', 0, 0, 666, STORE_SECTION_H.gem);
    expectRect(gem, 'StoreGemBox/TitleBar', 1, 0, 664, 65);
    expectRect(gem, 'StoreGemBox/Title', 173, 10, 320, 44);
    expectRect(gem, 'StoreGemBox/List', 0, 87, 666, 536);
    expectRect(gem, 'StoreGemBox/List/Card0', 0, 87, 666, 262);
    expectRect(gem, 'StoreGemBox/List/Card1', 0, 87 + 274, 666, 262);
    assert.equal(gem.spriteUuidAt('StoreGemBox/TitleBar'), storeSpriteUuid(STORE_ART.title));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/Bg'), storeSpriteUuid(STORE_ART.chestLow));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card1/Bg'), storeSpriteUuid(STORE_ART.chestHigh));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/AdBtn'), storeSpriteUuid(STORE_ART.btnCream));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/AdBtn/Icon'), storeSpriteUuid(STORE_ART.video));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/Buy1'), storeSpriteUuid(STORE_ART.btnGold));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/Buy10'), storeSpriteUuid(STORE_ART.btnGold));
    assert.equal(gem.spriteUuidAt('StoreGemBox/List/Card0/Help'), storeSpriteUuid(STORE_ART.help));

    // 普通宝箱三颗浮动宝石徽章开启，高级宝箱关闭（与图1一致）
    for (const g of ['Gem0', 'Gem1', 'Gem2']) {
        assert.equal(gem.nodeAtPath.get(`StoreGemBox/List/Card0/${g}`)!._active, true, `Card0/${g} 应开启`);
        assert.equal(gem.nodeAtPath.get(`StoreGemBox/List/Card1/${g}`)!._active, false, `Card1/${g} 应关闭`);
    }
});

test('C5 段二 `StoreLevelGift`：植物卡通礼包卡 + 红色星爆 550% + 薰衣草圆角奖励格 + 金色购买按钮', () => {
    const gift = sections.gift;
    assert.equal(gift.rootName, 'StoreLevelGift');
    expectAllUi2D(gift, '关卡礼包段');
    expectRootScript(gift, SECTION_TS, '关卡礼包段');
    expectComps(gift, 'StoreLevelGift/List/Card', [cidOf(SECTION_CARD_TS[1] + '.meta')], '礼包卡只挂卡组件 ');
    expectRect(gift, 'StoreLevelGift', 0, 0, 666, STORE_SECTION_H.gift);
    expectRect(gift, 'StoreLevelGift/List/Card', 0, 0, 666, 296);
    assert.equal(gift.nodeAtPath.get('StoreLevelGift/TitleBar')!._active, false);
    assert.equal(gift.spriteUuidAt('StoreLevelGift/List/Card/Bg'), storeSpriteUuid(STORE_ART.giftCard));
    assert.equal(gift.spriteUuidAt('StoreLevelGift/List/Card/SaleTag'), storeSpriteUuid(STORE_ART.rebate));
    assert.equal(gift.spriteUuidAt('StoreLevelGift/List/Card/BuyBtn'), storeSpriteUuid(STORE_ART.btnGold));
    for (const r of ['R0', 'R1', 'R2']) {
        assert.equal(gift.spriteUuidAt(`StoreLevelGift/List/Card/Reward/${r}/Frame`), storeSpriteUuid(STORE_ART.slot));
    }
});

test('C6 段三 `StoreGold`：6 张蓝湖金币卡分两行（首次角标 + 再送徽章 + 金币堆）', () => {
    const gold = sections.gold;
    assert.equal(gold.rootName, 'StoreGold');
    expectAllUi2D(gold, '金币段');
    expectRootScript(gold, SECTION_TS, '金币段');
    expectComps(gold, 'StoreGold/List/Card0', ['cc.Button', cidOf(SECTION_CARD_TS[2] + '.meta')]);
    expectRect(gold, 'StoreGold', 0, 0, 666, STORE_SECTION_H.gold);
    expectRect(gold, 'StoreGold/TitleBar', 1, 0, 664, 65);
    expectRect(gold, 'StoreGold/Title', 173, 10, 320, 44);
    expectRect(gold, 'StoreGold/List', 0, 87, 666, 542);
    const pileSizes: readonly [number, number, number, number][] = [
        [50, 77, 104, 80],
        [47, 70, 116, 92],
        [46, 56, 116, 106],
        [38, 55, 128, 116],
        [34, 48, 133, 136],
        [23, 43, 158, 146],
    ];
    for (const [i, col] of [0, 1, 2].entries()) {
        for (const row of [0, 1]) {
            const index = i + row * 3;
            const base = `StoreGold/List/Card${index}`;
            const cardLeft = 333 + STORE_GRID_COL_X[col]! - 98;
            const cardTop = 87 + row * 281;
            expectRect(gold, base, cardLeft, cardTop, 196, 261);
            expectRect(gold, `${base}/Bg`, cardLeft, cardTop, 196, 261);
            expectRect(gold, `${base}/FirstTag`, cardLeft - 2, cardTop + 7, 83, 36);
            expectRect(gold, `${base}/Extra`, cardLeft + 123, cardTop - 11, 83, 83);
            const [px, py, pw, ph] = pileSizes[index]!;
            expectRect(gold, `${base}/Icon`, cardLeft + px, cardTop + py, pw, ph);
            expectRect(gold, `${base}/Price`, cardLeft, cardTop + 204, 196, 57);
            assert.equal(gold.spriteUuidAt(`${base}/Bg`), storeSpriteUuid(STORE_ART.cardBlue));
            assert.equal(gold.spriteUuidAt(`${base}/FirstTag`), storeSpriteUuid('store_gold_first_tag'));
            assert.equal(gold.spriteUuidAt(`${base}/Extra`), storeSpriteUuid('store_gold_bonus_badge'));
            assert.equal(gold.spriteUuidAt(`${base}/Extra/Icon`), storeSpriteUuid('store_gold_coin'));
            assert.equal(gold.spriteUuidAt(`${base}/Icon`), storeSpriteUuid(`store_gold_pile_0${index + 1}`));
            expectComps(gold, `${base}/Price`, ['cc.Button']);
            const labelOf = (path: string): string => {
                const node = gold.nodeAtPath.get(path)!;
                const comp = ((node._components ?? []) as unknown[]).map(gold.at).find((c) => c?.__type__ === 'cc.Label')!;
                return String(comp._string);
            };
            const item = STORE_GOLD_ROWS[index]!;
            assert.equal(labelOf(`${base}/FirstTag/Label`), '首次');
            assert.equal(labelOf(`${base}/Extra/Title`), '再送');
            assert.equal(labelOf(`${base}/Extra/Count`), String(item.coin));
            assert.equal(labelOf(`${base}/CountText`), `x${item.coin}`);
            assert.equal(labelOf(`${base}/Price/Label`), `￥${item.rmb}`);
        }
    }
    assert.equal(gold.spriteUuidAt('StoreGold/TitleBar'), storeSpriteUuid(STORE_ART.title));
});

test('C7 段四 `StoreSilver`：4 张蓝色圆角卡单行排布 + 免费视频与金币价签', () => {
    const silver = sections.silver;
    assert.equal(silver.rootName, 'StoreSilver');
    expectAllUi2D(silver, '银币段');
    expectRootScript(silver, SECTION_TS, '银币段');
    expectComps(silver, 'StoreSilver/List/Card0', ['cc.Button', cidOf(SECTION_CARD_TS[3] + '.meta')]);
    expectRect(silver, 'StoreSilver', 0, 0, 666, STORE_SECTION_H.silver);
    expectRect(silver, 'StoreSilver/TitleBar', 1, 0, 664, 65);
    expectRect(silver, 'StoreSilver/Title', 173, 10, 320, 44);
    expectRect(silver, 'StoreSilver/List', 0, 87, 666, 214);
    for (let i = 0; i < 4; i += 1) {
        expectRect(silver, `StoreSilver/List/Card${i}`, 333 + STORE_SILVER_COL_X[i]! - 79, 87, 158, 214, `银币卡 ${i} `);
        assert.equal(silver.spriteUuidAt(`StoreSilver/List/Card${i}/Bg`), storeSpriteUuid(STORE_ART.oldCardBlue));
        assert.equal(silver.spriteUuidAt(`StoreSilver/List/Card${i}/Price`), storeSpriteUuid(STORE_ART.btnGold));
    }
    assert.equal(silver.spriteUuidAt('StoreSilver/List/Card0/Price/Video'), storeSpriteUuid(STORE_ART.video));
    assert.equal(silver.nodeAtPath.get('StoreSilver/List/Card2/SaleTag')!._active, false);
    assert.equal(silver.nodeAtPath.get('StoreSilver/List/Card3/SaleTag')!._active, false);
});

function iconSpriteUuid(rel: string): string {
    const meta = JSON.parse(readFileSync(`${assetPath(`${rel}.png`)}.meta`, 'utf8')) as {
        subMetas: { f9941: { uuid: string } };
    };
    return meta.subMetas.f9941.uuid;
}

test('C8 段五 `StoreGoods`：黑市宝箱 7 格按蓝湖稿蓝/绿/紫卡 + 新标题栏 + 限购常显', () => {
    const goods = sections.goods;
    assert.equal(goods.rootName, 'StoreGoods');
    expectAllUi2D(goods, '黑市宝箱段');
    expectRootScript(goods, SECTION_TS, '黑市宝箱段');
    expectComps(goods, 'StoreGoods/List/Card0', ['cc.Button', cidOf(SECTION_CARD_TS[4] + '.meta')]);
    assert.deepEqual(topOrder(goods), ['TitleBar', 'List']);
    expectRect(goods, 'StoreGoods', 0, 0, 666, STORE_SECTION_H.goods);
    expectRect(goods, 'StoreGoods/TitleBar', 1, 0, 664, 65);
    expectRect(goods, 'StoreGoods/TitleBar/Title', 173, 10, 320, 44);
    expectRect(goods, 'StoreGoods/List', 0, 87, 666, 823);
    assert.equal(goods.spriteUuidAt('StoreGoods/TitleBar'), storeSpriteUuid(STORE_ART.title));
    const titleNode = goods.nodeAtPath.get('StoreGoods/TitleBar/Title')!;
    const titleComp = ((titleNode._components ?? []) as unknown[]).map(goods.at).find((c) => c?.__type__ === 'cc.Label')!;
    assert.equal(titleComp._string, '黑市宝箱');
    const expectedBg = [
        STORE_ART.cardBlue, STORE_ART.cardBlue, STORE_ART.cardGreen,
        STORE_ART.cardBlue, STORE_ART.cardPurple, STORE_ART.cardPurple,
        STORE_ART.cardBlue,
    ];
    const priceIcon = iconSpriteUuid('icons/resource/图标_钻石');
    for (let i = 0; i < 7; i += 1) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const base = `StoreGoods/List/Card${i}`;
        expectRect(goods, base, 333 + STORE_GOODS_COL_X[col]! - 98, 87 + row * 281, 196, 261);
        expectComps(goods, base, ['cc.Button', cidOf(SECTION_CARD_TS[4] + '.meta')]);
        expectRect(goods, `${base}/Bg`, 333 + STORE_GOODS_COL_X[col]! - 98, 87 + row * 281, 196, 261);
        expectRect(goods, `${base}/Icon`, 333 + STORE_GOODS_COL_X[col]! - 54, 87 + row * 281 + 62, 108, 108);
        expectRect(goods, `${base}/Price`, 333 + STORE_GOODS_COL_X[col]! - 98, 87 + row * 281 + 203.5, 196, 56);
        assert.equal(goods.spriteUuidAt(`${base}/Bg`), storeSpriteUuid(expectedBg[i]!));
        assert.equal(goods.spriteUuidAt(`${base}/Price/Icon`), priceIcon);
        assert.equal(goods.nodeAtPath.get(`${base}/Remain`)!._active, true);
        assert.equal(goods.nodeAtPath.get(`${base}/SaleTag`)!._active, false);
        assert.equal(goods.nodeAtPath.get(`${base}/Price/SoldOut`)!._active, false);
        const remainComp = ((goods.nodeAtPath.get(`${base}/Remain`)!._components ?? []) as unknown[])
            .map(goods.at).find((c) => c?.__type__ === 'cc.Label')!;
        const limitLabel = `限购${STORE_GOODS_ROWS[i]!.limit - STORE_GOODS_ROWS[i]!.bought}/${STORE_GOODS_ROWS[i]!.limit}`;
        assert.equal(remainComp._string, limitLabel);
    }
    assert.ok(!goods.rects.has('StoreGoods/List/Card7'));
});

test('C8b 价格条「图标 + 数字」整组居中：任何位数都对称、间距恒定', () => {
    assert.equal(STORE_COST_ICON_GAP, 2.5);
    const ICON = 44;
    const GAP = STORE_COST_ICON_GAP;
    for (const textWidth of [24, 38, 52, 66]) {
        const x = storeCostRowX(ICON, textWidth)!;
        assert.ok(near(x.iconX - ICON / 2, -(ICON + GAP + textWidth) / 2));
        assert.ok(near(x.textX + textWidth / 2, (ICON + GAP + textWidth) / 2));
        assert.ok(near(x.textX - textWidth / 2 - (x.iconX + ICON / 2), GAP));
    }
    const narrow = storeCostRowX(ICON, 38)!;
    const wide = storeCostRowX(ICON, 66)!;
    assert.ok(near(narrow.textX, wide.textX));
    assert.ok(wide.iconX < narrow.iconX);
    assert.equal(storeCostRowX(0, 80), null);
    assert.equal(storeCostRowX(ICON, 0), null);
    assert.equal(storeCostRowX(Number.NaN, 80), null);
    const leftAligned = storeCostRowX(ICON, 38, 0.5, 0)!;
    assert.ok(near(leftAligned.textX, leftAligned.iconX + ICON / 2 + GAP));
});

test('C9 六张 prefab 的根 UITransform = 真实版心', () => {
    const shellRoot = rootTransform(shell);
    assert.equal(shellRoot.w, 720);
    assert.equal(shellRoot.h, 1280);
    for (const section of STORE_SECTIONS) {
        const root = rootTransform(sections[section.key]);
        assert.equal(root.w, 666, `${section.prefab} 根宽`);
        assert.equal(root.h, STORE_SECTION_H[section.key], `${section.prefab} 根高`);
    }
    assert.equal(shell.rects.get('Store/ScrollView/view/content')?.h, STORE_OFFERS_H + STORE_CONTENT_PADDING_BOTTOM);
});

// ============================================================
// D. 接线
// ============================================================

test('D1 `StorePage.prefabPath` 与磁盘目录大小写一致', () => {
    const src = readFileSync(SHELL_TS, 'utf8');
    assert.match(src, /static\s+prefabPath\s*=\s*'ui\/Store\/Store'/);
    assert.ok(assetExists('ui/Store/Store.prefab'));
});

test('D2 商店导航契约指定 main-pages 分包内的 Store 页面', () => {
    assert.deepEqual(mainTabTarget(MainTab.Shop), {
        kind: 'page', path: 'ui/Store/Store', bundle: 'main-pages',
    });
});

test('D3 所有页面导航目标都能解析到真实 prefab 与引擎元数据', () => {
    for (const tab of [MainTab.Shop, MainTab.Hero, MainTab.Role, MainTab.Territory]) {
        const target = mainTabTarget(tab);
        assert.equal(target?.kind, 'page');
        if (target?.kind !== 'page') throw new Error(`缺少页面目标 ${tab}`);
        const file = assetPath(`${target.path}.prefab`);
        assert.ok(Array.isArray(JSON.parse(readFileSync(file, 'utf8'))));
        const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as { uuid: string };
        assert.ok(meta.uuid);
        if (target.bundle) assert.ok(file.startsWith(`assets/bundles/${target.bundle}/`));
    }
});

test('D4 分段脚本的 `sectionKey` 必须在 prefab 里落值', () => {
    for (const section of STORE_SECTIONS) {
        const bundle = sections[section.key];
        const cid = cidOf(`${SECTION_TS}.meta`);
        const comp = bundle.entries.find((e) => e?.__type__ === cid)!;
        assert.equal(comp.sectionKey, section.key);
    }
});

// ============================================================
// E. 运行期行为回归（StoreIcon 防乱序 + StorePage 页签切换）
// ============================================================

function loadTsModule(tsFile: string, mocks: Record<string, unknown>): Record<string, any> {
    const source = readFileSync(tsFile, 'utf8');
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const mod = { exports: {} as Record<string, any> };
    new Function('require', 'module', 'exports', compiled)((id: string) => {
        if (id in mocks) return mocks[id];
        throw new Error(`未提供 mock 依赖：${id}`);
    }, mod, mod.exports);
    return mod.exports;
}

test('E1 `applyStoreIcon` 防乱序回写：较慢的旧钥匙图不得覆盖后发的金币图', async () => {
    const pending = new Map<string, (frame: unknown) => void>();
    const loadStoreIcon = (artPath: string) => new Promise((resolve) => {
        pending.set(artPath, resolve);
    });
    const { applyStoreIcon } = loadTsModule('assets/script/app/store/StoreIcon.ts', {
        cc: { Sprite: class {} },
        './StoreArt': { loadStoreIcon },
    });

    const sprite = { isValid: true, spriteFrame: null as unknown };
    const requester = { isValid: true };
    const keyFrame = { name: '银钥匙' };
    const coinFrame = { name: '钻石' };

    applyStoreIcon(sprite, 'icons/item/图标_银钥匙', requester);
    applyStoreIcon(sprite, 'icons/resource/图标_钻石', requester);

    // 金币图先命中缓存返回，钥匙图后返回
    pending.get('icons/resource/图标_钻石')!(coinFrame);
    await Promise.resolve();
    assert.equal(sprite.spriteFrame, coinFrame);

    pending.get('icons/item/图标_银钥匙')!(keyFrame);
    await Promise.resolve();
    assert.equal(sprite.spriteFrame, coinFrame, '陈旧的钥匙图标回包不得覆盖最新的金币图标');
});

test('E1b `applyStoreIcon` 传入 fitBox 时按原图比例等比缩放，不变形', async () => {
    class FakeUITransform {
        width = 108;
        height = 108;
        setContentSize(width: number, height: number): void {
            this.width = width;
            this.height = height;
        }
    }
    const ui = new FakeUITransform();
    const sprite = {
        isValid: true,
        spriteFrame: null as unknown,
        getComponent: (cls: unknown) => (cls === FakeUITransform ? ui : null),
    };
    const frame = { originalSize: { width: 113, height: 93 } };
    const { applyStoreIcon } = loadTsModule('assets/script/app/store/StoreIcon.ts', {
        cc: { Sprite: class {}, UITransform: FakeUITransform },
        './StoreArt': { loadStoreIcon: async () => frame },
    });

    applyStoreIcon(sprite, 'image/main/chest/chest_box', { isValid: true }, { width: 108, height: 108 });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(sprite.spriteFrame, frame);
    assert.ok(Math.abs(ui.width - 108) < 0.01, `宽应撑满 108，实际 ${ui.width}`);
    assert.ok(Math.abs(ui.height - (108 * 93) / 113) < 0.01, `高应按 113:93 等比，实际 ${ui.height}`);
});

test('E2 `StorePage` 三页签切换：高亮态、文字配色与布局刷新', () => {
    class FakeColor {
        constructor(public r: number, public g: number, public b: number, public a = 255) {}
    }
    const ccMock = {
        _decorator: {
            ccclass: () => (ctor: unknown) => ctor,
            property: () => () => undefined,
        },
        Button: { EventType: { CLICK: 'click' } },
        Color: FakeColor,
        Component: class {},
        Label: class {},
        Layout: class {},
        Node: class {},
        ScrollView: class {},
    };
    const theme = loadTsModule('assets/script/app/store/StoreTheme.ts', { cc: ccMock });
    const { StorePage } = loadTsModule('assets/script/app/store/StorePage.ts', {
        cc: ccMock,
        './StoreTheme': theme,
    });

    const handlers = new Map<string, () => void>();
    const makeBtn = (name: string) => ({
        on(_ev: string, fn: () => void, ctx: unknown) {
            handlers.set(name, () => fn.call(ctx));
        },
    });
    const page = new StorePage();
    let scrolledTop = 0;
    let layoutUpdates = 0;
    page.scroll = { stopAutoScroll() {}, scrollToTop() { scrolledTop += 1; } };
    page.sections = { updateLayout() { layoutUpdates += 1; } };
    page.offers = { active: true };
    page.gold = { active: false };
    page.goods = { active: false };
    page.offersTab = makeBtn('offers');
    page.goldTab = makeBtn('gold');
    page.goodsTab = makeBtn('goods');
    page.offersSelected = { active: true };
    page.goldSelected = { active: false };
    page.goodsSelected = { active: false };
    page.offersLabel = { color: null };
    page.goldLabel = { color: null };
    page.goodsLabel = { color: null };

    page.onLoad();
    assert.equal(page.offersLabel.color, theme.STORE_THEME_COLORS.tabSelectedLabel);
    assert.equal(page.goldLabel.color, theme.STORE_THEME_COLORS.tabIdleLabel);
    assert.equal(page.goodsLabel.color, theme.STORE_THEME_COLORS.tabIdleLabel);
    assert.equal(theme.STORE_THEME_COLORS.tabSelectedLabel.r, 84);
    assert.equal(theme.STORE_THEME_COLORS.tabIdleLabel.r, 155);

    handlers.get('gold')!();
    assert.equal(page.offers.active, false);
    assert.equal(page.gold.active, true);
    assert.equal(page.goods.active, false);
    assert.equal(page.offersSelected.active, false);
    assert.equal(page.goldSelected.active, true);
    assert.equal(page.goodsSelected.active, false);
    assert.equal(page.offersLabel.color, theme.STORE_THEME_COLORS.tabIdleLabel);
    assert.equal(page.goldLabel.color, theme.STORE_THEME_COLORS.tabSelectedLabel);
    assert.equal(scrolledTop, 1);
    assert.equal(layoutUpdates, 1);

    handlers.get('goods')!();
    assert.equal(page.offers.active, false);
    assert.equal(page.gold.active, false);
    assert.equal(page.goods.active, true);
    assert.equal(page.goodsSelected.active, true);
    assert.equal(page.goodsLabel.color, theme.STORE_THEME_COLORS.tabSelectedLabel);
    assert.equal(scrolledTop, 2);
    assert.equal(layoutUpdates, 2);

    handlers.get('goods')!();
    assert.equal(scrolledTop, 2);
    assert.equal(layoutUpdates, 2);

    handlers.get('offers')!();
    assert.equal(page.offers.active, true);
    assert.equal(page.gold.active, false);
    assert.equal(page.goods.active, false);
    assert.equal(page.offersSelected.active, true);
    assert.equal(page.offersLabel.color, theme.STORE_THEME_COLORS.tabSelectedLabel);
    assert.equal(scrolledTop, 3);
});
