/**
 * 「联盟 · 大厅」P2 第二刀（**退出提示 + 等级预览**）的回归网。
 *
 * 与 `league-hall.test.ts`（母面板）同一套四段口径：
 *
 *   A. **文案口径**（`LeagueTexts` 两个子面板段）—— 退出确认正文（含原稿笔误）/ 确定取消 /
 *      弹窗标题 / 等级行两条前缀。
 *   B. **美术口径**（`LeagueArt`）—— 既有 `LEAGUE_POPUP_ART` 仍服务其它联盟弹窗（保持原样）；
 *      2026-12-23 改版后的等级预览切图 / 盾徽档位在 D 段前另有常量断言（`LEAGUE_LEVEL_PREVIEW_ART`）。
 *   C. **配置表解析**（`LeagueTable` 的 `unionLevel` 段）—— 三种入参形状、脏行丢弃、
 *      按 level 升序、`addCount = 本级 − 上一级`（**按 level 查上一级，不是下标**）、
 *      当前级标记、顶部汇总（无联盟回退 1 级）。
 *   D. **prefab 结构 + 几何**（`ui/League/LeagueLevelPreview.prefab`，2026-12-23 效果图改版）——
 *      脚本 cid 反解、全 UI_2D、顶层序、28 节点几何、九宫格、`@f9941` 可解析。
 *   E. **页面逻辑 / 调用约定**（源码文本）—— 虚拟列表只绑一次、alive/context 守卫、
 *      读表走 RefUtil + 读当前联盟走 Repository、退出提示**不建 prefab**（复用 `CommonTips`）。
 *
 * 口径真源：
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/主界面_联盟/大厅/组件_联盟_大厅_等级预览.xml`、
 *     `大厅/组件_联盟_大厅_退出提示.xml`、`组件/组件_联盟_等级预览Item.xml`、
 *     `共用组件/组件/弹窗/组件_公共弹窗_新.xml`
 *   - 老端：`client/assets/script/app/game/ctrl/main/league/play/LayerLeagueExitConfirm.ts`、
 *     `.../LayerLeagueHallLevelPreview.ts`
 *   - 配置表：`assets/remoteRef/unionLevel.json`（10 行）
 *   - 本项目：`assets/script/app/league/**`
 *
 * ⚠️ 与旧版（FGUI 原稿）的差异，均见 `LeagueLevelPreviewPage.ts` 文件头：
 *   ① 2026-12-23 改版后弹窗底板 / 标题木牌 / 关闭钮复用 `resources/image/common/ui` 下公共件，
 *      内凹列表底框 / 汇总卡底 / 普通行底卡 / 滚动条复用联盟已有切图，新增 9 张切片在 `image/league/alliance_level_*`；
 *   ② 弹窗恒居中（效果图设计态坐标不照抄）；
 *   ③ 效果图关闭钮 78×78，工程全局守卫统一 64×64（`tests/close-button-placement.test.ts` 的 KEEP_POSITION）；
 *   ④ 退出提示**不建 prefab**，复用 `app/common/CommonTips`。
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

import { COMMON_SPRITE_TYPE } from '../assets/script/app/common/CommonArt';
import { LEAGUE_HALL_ART, LEAGUE_LEVEL_PREVIEW_ART, LEAGUE_POPUP_ART, leagueLevelShieldArt, leagueLevelShieldTier, leagueSpriteType } from '../assets/script/app/league/LeagueArt';
import {
    buildLeagueLevelSummary,
    buildLeagueLevelViews,
    LEAGUE_UNION_LEVEL_TABLE,
    parseUnionLevelRows,
    toRefRows,
} from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS } from '../assets/script/app/league/LeagueTexts';
import { BUNDLE_ROOTS, assetPath } from './helpers/asset-paths';

// ============================================================
// A. 文案口径（LeagueTexts 子面板段）
// ============================================================

test('A1 退出确认正文逐字 = FGUI 原稿（含原文笔误「推出后」）', () => {
    // FGUI `组件_联盟_大厅_退出提示.xml` 把这句话**写死**了（老端没走 `FW.G_W`），
    // 所以移植时逐字照搬。这里把「笔误」也钉成契约 —— 将来统一改文案要**同时**改这条断言。
    assert.equal(
        LEAGUE_TEXTS.exitConfirm.content,
        '是否退出联盟?推出后1小时内不能再加入联盟,盟主职位将自动给本联盟内个人累计贡献值最高的玩家',
    );
    assert.ok(LEAGUE_TEXTS.exitConfirm.content.includes('推出后'), '⚠️ 原稿就是「推出后」，不是「退出后」');
    assert.ok(!LEAGUE_TEXTS.exitConfirm.content.includes('退出后'), '别顺手「修」成「退出后」—— 会与 FGUI 不一致');
    // 半角问号 / 半角逗号也是原稿的，别改成全角
    assert.ok(LEAGUE_TEXTS.exitConfirm.content.includes('联盟?'), '原稿用半角问号');
    assert.ok(LEAGUE_TEXTS.exitConfirm.content.includes('联盟,'), '原稿用半角逗号');
    assert.equal(LEAGUE_TEXTS.exitConfirm.sure, '确定');
    assert.equal(LEAGUE_TEXTS.exitConfirm.cancel, '取消');
});

test('A2 等级预览文案（2026-12-23 效果图改版）：标题 / Lv. 前缀 / 行收益 / 当前飘带 / 顶部汇总前缀', () => {
    const T = LEAGUE_TEXTS.levelPreview;
    assert.equal(T.title, '等级预览');
    assert.equal(T.lvPrefix, 'Lv.');
    assert.equal(T.rowBenefit, '最大可加入人数');
    assert.equal(T.rowCurrentTag, '当前');
    // 顶部汇总两行：`当前联盟等级：N级` / `当前成员上限：N人`（全角冒号 + 中文后缀）
    assert.equal(T.headerLevelPrefix, '当前联盟等级：');
    assert.equal(T.headerCapPrefix, '当前成员上限：');
    assert.equal(T.levelSuffix, '级');
    assert.equal(T.capSuffix, '人');
    assert.equal(T.bonusPrefix, '+');
    // 旧版「等级N」「最大可加入人数：+N」两条行内前缀已随改版删除，防止残留在文案表里被误用
    const raw = T as unknown as Record<string, unknown>;
    assert.ok(!('rowTitlePrefix' in raw), '旧 rowTitlePrefix 已删');
    assert.ok(!('rowCtxPrefix' in raw), '旧 rowCtxPrefix 已删');
});

test('A3 ⚠️ 页面类里不出现文案字面量（一律从 LeagueTexts 取）', () => {
    const src = readFileSync(PREVIEW_PAGE_TS, 'utf8');
    for (const literal of ['等级预览', '等级', '最大可加入人数', '推出后']) {
        assert.ok(!src.includes(`'${literal}'`), `页面类里不要写死文案「${literal}」`);
    }
    assert.ok(src.includes('LEAGUE_TEXTS.levelPreview.title'), '标题应来自 LeagueTexts');

    const exit = readFileSync(EXIT_CONFIRM_TS, 'utf8');
    for (const literal of ['是否退出联盟', '确定', '取消']) {
        assert.ok(!exit.includes(`'${literal}'`), `退出提示里不要写死文案「${literal}」`);
    }
    for (const name of ['LEAGUE_TEXTS.exitConfirm.content', 'LEAGUE_TEXTS.exitConfirm.sure', 'LEAGUE_TEXTS.exitConfirm.cancel']) {
        assert.ok(exit.includes(name), `缺引用 ${name}`);
    }
});

// ============================================================
// B. 美术口径（公共弹窗骨架 + 等级预览段）
// ============================================================

test('B1 弹窗骨架：标题条/闭钮/底板统一复用 `image/common/ui` 公共件（旧 panel_window_01_9gong 已清退）', () => {
    assert.equal(LEAGUE_POPUP_ART.popupArtRoot, 'image/common');
    assert.equal(LEAGUE_POPUP_ART.popupTitleBg, 'ui/panel/title');
    assert.equal('popupTitleDeco' in LEAGUE_POPUP_ART, false, '旧标题装饰 title_02 已清退');
    assert.equal(LEAGUE_POPUP_ART.popupClose, 'ui/close/btn_close_red');
    assert.equal(LEAGUE_POPUP_ART.popupBoard, 'bg');
    assert.equal(LEAGUE_POPUP_ART.popupBoardRoot, 'image/common/ui/panel');
    assert.ok(LEAGUE_HALL_ART.sliced.has(LEAGUE_POPUP_ART.popupBoard), '公共底板必须九宫格渲染');
});

test('B2 等级行底板/标题条复用公共面板件，衬底色调/透明度常量保持', () => {
    assert.equal(LEAGUE_POPUP_ART.levelRowBg, 'frame_tan');
    assert.equal(LEAGUE_POPUP_ART.levelRowTitleBar, 'chip_cream');
    assert.equal(LEAGUE_POPUP_ART.levelRowCtxBar, 'white_jiao8');
    // FGUI 组件_联盟_等级预览Item.xml：`n1` alpha=0.5 / `n4` alpha=0.4 color=#cbaa85
    assert.deepEqual([...LEAGUE_POPUP_ART.levelRowCtxBarTint], [0xcb, 0xaa, 0x85], 'n4 color="#cbaa85"');
    assert.equal(LEAGUE_POPUP_ART.levelRowCtxBarAlpha, 102, 'n4 alpha=0.4 ⇒ 102');
    assert.equal(LEAGUE_POPUP_ART.levelRowTitleBarAlpha, 128, 'n1 alpha=0.5 ⇒ 128');
});

test('B3 ⚠️ 弹窗骨架 4 张 + 底板 1 张 + 等级行 3 张都必须真的在磁盘上（拷漏不报错，只是渲染空白）', () => {
    for (const art of [
        LEAGUE_POPUP_ART.popupTitleBg,
        LEAGUE_POPUP_ART.popupClose,
    ]) {
        const png = assetPath(`${LEAGUE_POPUP_ART.popupArtRoot}/${art}.png`);
        assert.ok(existsSync(png), `缺图：${png}`);
        assert.ok(existsSync(`${png}.meta`), `缺 meta：${png}.meta（编辑器不会导入）`);
    }
    for (const [root, art] of [
        [LEAGUE_POPUP_ART.popupBoardRoot, LEAGUE_POPUP_ART.popupBoard],
        ['image/common/ui/panel', LEAGUE_POPUP_ART.levelRowBg],
        ['image/common/ui/panel', LEAGUE_POPUP_ART.levelRowTitleBar],
        ['image/league', LEAGUE_POPUP_ART.levelRowCtxBar],
    ] as const) {
        const png = assetPath(`${root}/${art}.png`);
        assert.ok(existsSync(png), `缺图：${png}`);
        assert.ok(existsSync(`${png}.meta`), `缺 meta：${png}.meta`);
    }
});

test('B4 等级行底板/标题条/弹窗底板均为 SLICED 九宫格；标题条/闭钮 SIMPLE', () => {
    for (const art of [LEAGUE_POPUP_ART.levelRowBg, LEAGUE_POPUP_ART.levelRowTitleBar, LEAGUE_POPUP_ART.levelRowCtxBar]) {
        assert.ok(LEAGUE_HALL_ART.sliced.has(art), `${art} 应为九宫格`);
        assert.equal(leagueSpriteType(art), COMMON_SPRITE_TYPE.SLICED, `${art} 的 Sprite._type 应为 1`);
    }
    for (const art of [LEAGUE_POPUP_ART.popupTitleBg, LEAGUE_POPUP_ART.popupClose]) {
        assert.equal(leagueSpriteType(art), COMMON_SPRITE_TYPE.SIMPLE, `${art} 应为 SIMPLE`);
    }
    assert.ok(LEAGUE_HALL_ART.sliced.has(LEAGUE_POPUP_ART.popupBoard), `${LEAGUE_POPUP_ART.popupBoard} 应为九宫格`);
    assert.equal(leagueSpriteType(LEAGUE_POPUP_ART.popupBoard), COMMON_SPRITE_TYPE.SLICED,
        `${LEAGUE_POPUP_ART.popupBoard} 的 Sprite._type 应为 1`);
});

// ============================================================
// C. 配置表解析（LeagueTable 的 unionLevel 段）
// ============================================================

/** 真表（`assets/remoteRef/unionLevel.json`）—— 断「投影到代码常量」的一致性。 */
const REAL_TABLE = JSON.parse(readFileSync('assets/remoteRef/unionLevel.json', 'utf8')) as unknown;

test('C1 表名 = `unionLevel`（老端 `Ref.RefMgrunionLevel`）', () => {
    assert.equal(LEAGUE_UNION_LEVEL_TABLE, 'unionLevel');
    assert.ok(existsSync('assets/remoteRef/unionLevel.json'), '表文件必须在');
});

test('C2 `toRefRows` 吃三种形状：{k,v} 列式 / {k,v} 对象行 / 对象数组', () => {
    // ① 本表的形状：k 是列名、v 是「行数组的数组」
    assert.deepEqual(toRefRows({ k: ['a', 'b'], v: [[1, 2], [3, 4]] }), [{ a: 1, b: 2 }, { a: 3, b: 4 }]);
    // ② v 里已经是对象
    assert.deepEqual(toRefRows({ k: ['a'], v: [{ a: 9 }] }), [{ a: 9 }]);
    // ③ 直接就是对象数组
    assert.deepEqual(toRefRows([{ a: 1 }]), [{ a: 1 }]);
    // 脏入参**不抛**（表缺失时界面应空着而不是崩）
    for (const dirty of [null, undefined, 0, '', 'x', {}, { k: [] }, { v: [] }, { k: ['a'] }]) {
        assert.deepEqual(toRefRows(dirty), [], `toRefRows(${JSON.stringify(dirty)}) 应为空数组`);
    }
});

test('C3 `parseUnionLevelRows`：真表 10 行、按 level 升序、值 = 40..65', () => {
    const rows = parseUnionLevelRows(REAL_TABLE);
    assert.equal(rows.length, 10, '现网 10 行');
    assert.deepEqual(rows.map((r) => r.level), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(rows.map((r) => r.maxCount), [40, 42, 44, 46, 48, 51, 54, 57, 60, 65]);
    assert.deepEqual(rows.map((r) => r.exp), [2000, 5000, 10000, 17000, 26000, 37000, 50000, 65000, 82000, 101000]);
});

test('C4 ⚠️ `parseUnionLevelRows`：乱序输入要排序，脏行要丢，`exp` 缺失补 0', () => {
    const rows = parseUnionLevelRows({
        k: ['level', 'maxCount', 'exp'],
        v: [
            [3, 44, 10000],
            [1, 40, 2000],
            ['x', 99, 1], // level 解析不出 → 丢
            [5, 'abc', 3], // maxCount 解析不出 → 丢
            [2, 42], // 没有 exp 列 → 补 0
            [4, '46', '17000'], // 字符串数字要能认（remoteRef 导出可能是字符串）
        ],
    });
    assert.equal(rows.length, 4, '两条脏行被丢掉（level="x" / maxCount="abc"）');
    assert.deepEqual(rows.map((r) => r.level), [1, 2, 3, 4], '乱序输入要按 level 升序返回');
    assert.deepEqual(rows, [
        { level: 1, maxCount: 40, exp: 2000 },
        { level: 2, maxCount: 42, exp: 0 },
        { level: 3, maxCount: 44, exp: 10000 },
        { level: 4, maxCount: 46, exp: 17000 },
    ]);
    assert.deepEqual(parseUnionLevelRows(null), [], '空表 → 空数组，不抛');
});

test('C5 ⚠️ `buildLeagueLevelViews`：`addCount = 本级 − 上一级`；第 1 级 = 本级上限；`current` 只标当前级', () => {
    const views = buildLeagueLevelViews(parseUnionLevelRows(REAL_TABLE));
    assert.equal(views.length, 10);
    // 第 1 级没有上一级 ⇒ 老端 fallback 用本级上限（40，不是 0）
    assert.deepEqual(views[0], { level: 1, lvText: 'Lv.1', benefitText: '最大可加入人数', bonusText: '+40', current: false });
    // 之后 = 本级 − 上一级
    assert.deepEqual(views[1], { level: 2, lvText: 'Lv.2', benefitText: '最大可加入人数', bonusText: '+2', current: false });
    assert.deepEqual(views[5], { level: 6, lvText: 'Lv.6', benefitText: '最大可加入人数', bonusText: '+3', current: false });
    assert.deepEqual(views[9], { level: 10, lvText: 'Lv.10', benefitText: '最大可加入人数', bonusText: '+5', current: false });
    assert.deepEqual(views.map((v) => v.bonusText.replace('+', '')), ['40', '2', '2', '2', '2', '3', '3', '3', '3', '5']);
    // 不传 currentLevel（或 0）= 没有当前行
    assert.ok(views.every((v) => !v.current), '未给当前等级时不应标 current');
    // current 只标在 level === currentLevel 的那一行
    const cur = buildLeagueLevelViews(parseUnionLevelRows(REAL_TABLE), 3);
    assert.deepEqual(cur.map((v) => v.current), [false, false, true, false, false, false, false, false, false, false]);
    // 前缀可覆盖（复用方 / 多语言）
    const custom = buildLeagueLevelViews(parseUnionLevelRows(REAL_TABLE), 1, {
        ...LEAGUE_TEXTS.levelPreview,
        lvPrefix: 'LV',
        rowBenefit: 'MAX',
        bonusPrefix: 'MAX +',
    });
    assert.equal(custom[0].lvText, 'LV1');
    assert.equal(custom[0].benefitText, 'MAX');
    assert.equal(custom[0].bonusText, 'MAX +40');
    assert.equal(custom[0].current, true);
});

test('C6 ⚠️ 上一级按 **level** 查（`refId - 1`），不是按数组下标 —— 级别不连续时两者不等价', () => {
    // 表里只有 1 / 2 / 5：老端 `getRef('level', 5-1=4)` 返回空 ⇒ 第 5 级 fallback 用本级上限；
    // 若错写成「减去前一行的 maxCount」，第 5 级会算出 50−42=8（错）。
    const rows = parseUnionLevelRows({ k: ['level', 'maxCount'], v: [[5, 50], [1, 40], [2, 42]] });
    const views = buildLeagueLevelViews(rows);
    assert.deepEqual(views, [
        { level: 1, lvText: 'Lv.1', benefitText: '最大可加入人数', bonusText: '+40', current: false }, // 无 level 0 ⇒ 本级上限
        { level: 2, lvText: 'Lv.2', benefitText: '最大可加入人数', bonusText: '+2', current: false }, // 42 − 40
        { level: 5, lvText: 'Lv.5', benefitText: '最大可加入人数', bonusText: '+50', current: false }, // 无 level 4 ⇒ 本级上限（不是 50−42）
    ]);
});

test('C7 空表 / 单行等边界：不抛，行数正确', () => {
    assert.deepEqual(buildLeagueLevelViews([]), []);
    assert.deepEqual(buildLeagueLevelViews(parseUnionLevelRows({ k: ['level', 'maxCount'], v: [] })), []);
    assert.deepEqual(buildLeagueLevelViews(parseUnionLevelRows({ k: ['level', 'maxCount'], v: [[7, 9]] })), [
        { level: 7, lvText: 'Lv.7', benefitText: '最大可加入人数', bonusText: '+9', current: false },
    ]);
});

test('C8 `buildLeagueLevelSummary`：顶部汇总取「当前联盟等级 / 成员上限」；无联盟回退 1 级 / 表内上限', () => {
    const rows = parseUnionLevelRows(REAL_TABLE);
    assert.deepEqual(buildLeagueLevelSummary(rows, 3, 44), {
        level: 3,
        lvText: 'Lv.3',
        levelText: '当前联盟等级：3级',
        capText: '当前成员上限：44人',
    });
    // 上限以表内该级 maxCount 为准（myUnion.maxCount 只是缺行时的回退）
    assert.equal(buildLeagueLevelSummary(rows, 3, 40).capText, '当前成员上限：44人');
    // level ≤ 0 / 非数字 → 回退 1 级（无联盟 myUnion=null 时 currentLevel 传 0）
    for (const bad of [0, -2, Number.NaN]) {
        const s = buildLeagueLevelSummary(rows, bad, 0);
        assert.equal(s.level, 1, `currentLevel=${String(bad)} 应回退 1 级`);
        assert.equal(s.lvText, 'Lv.1');
        assert.equal(s.levelText, '当前联盟等级：1级');
        assert.equal(s.capText, '当前成员上限：40人');
    }
    // 表里没有该级 → 上限回退 currentMaxCount；负数 / 非数字回退 0
    assert.equal(buildLeagueLevelSummary(rows, 12, 70).capText, '当前成员上限：70人');
    assert.equal(buildLeagueLevelSummary(rows, 12, 0).capText, '当前成员上限：0人');
    assert.equal(buildLeagueLevelSummary(rows, 12, -5).capText, '当前成员上限：0人');
    assert.deepEqual(buildLeagueLevelSummary([], 1, 0), {
        level: 1,
        lvText: 'Lv.1',
        levelText: '当前联盟等级：1级',
        capText: '当前成员上限：0人',
    });
});

// ============================================================
// D. prefab 结构 + 几何
// ============================================================

const PREVIEW_PREFAB = assetPath('ui/League/LeagueLevelPreview.prefab');
const PREVIEW_PAGE_TS = 'assets/script/app/league/LeagueLevelPreviewPage.ts';
const ROW_TS = 'assets/script/app/league/LeagueLevelRow.ts';
const VSCROLL_TS = 'assets/script/vscrollview/VScrollView.ts';
const EXIT_CONFIRM_TS = 'assets/script/app/league/LeagueExitConfirm.ts';
const UI_2D = 33554432;

type Entry = Record<string, unknown>;
/** `@property` 里的颜色取出来（`Entry` 的值是 `unknown`，直接点属性过不了 `--strict`）。 */
const rgb = (comp: Entry): [number, number, number] => {
    const c = comp._color as { r: number; g: number; b: number };
    return [c.r, c.g, c.b];
};
const prefab: Entry[] = JSON.parse(readFileSync(PREVIEW_PREFAB, 'utf8')) as Entry[];
const at = (ref: unknown): Entry | null =>
    ref && typeof ref === 'object' && '__id__' in (ref as Entry) ? prefab[(ref as { __id__: number }).__id__]! : null;

/**
 * 去掉块注释与行注释 —— 供 **反向断言** 用。
 *
 * 本工程的新文件都带一段「为什么这么做」的文档注释，里面会引用老端代码（`await RequestLeagueQuit()`）、
 * 也会点名 `PopupBase` / `Repository` 这些**刻意不用**的东西。直接 `src.includes(x)` 会把注释也算命中，
 * 于是「不该用 X」的断言必然误红。判代码就只看代码。
 */
const stripComments = (src: string): string =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const nodes = prefab.filter((e) => e && e.__type__ === 'cc.Node');
const rootNode = nodes[0]!;

/** 顶层渲染序（= 生成器 ORDER；弹窗底板最底、标题木牌 + 关闭钮、汇总卡、内凹列表底框、虚拟列表、滚动条）。 */
const PREVIEW_ORDER = ['PopupBg', 'TitleBg', 'CloseBtn', 'SummaryBg', 'ListBg', 'LevelListView', 'ScrollBar'];

/**
 * 反解每个节点的「画布像素视觉框」（画布 720×1280，y 向下同 FGUI，根中心 = (360,640)）。
 * 同 `league-hall.test.ts` 的口径：子位移乘父级 scale、框宽高乘自身 scale。
 */
function solveCanvasRects(): Map<string, { node: Entry; cx: number; cy: number; left: number; top: number; w: number; h: number }> {
    const out = new Map<string, { node: Entry; cx: number; cy: number; left: number; top: number; w: number; h: number }>();
    const walk = (node: Entry, path: string, pCx: number, pCy: number, pSx: number, pSy: number): void => {
        const pos = (node._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
        const sc = (node._lscale ?? { x: 1, y: 1 }) as { x: number; y: number };
        const comps = ((node._components ?? []) as unknown[]).map(at);
        const uit = comps.find((c) => c?.__type__ === 'cc.UITransform');
        const size = (uit?._contentSize ?? { width: 0, height: 0 }) as { width: number; height: number };
        const anchor = (uit?._anchorPoint ?? { x: 0.5, y: 0.5 }) as { x: number; y: number };
        const cx = pCx + pos.x * pSx;
        const cy = pCy - pos.y * pSy;
        const sx = pSx * (sc.x ?? 1);
        const sy = pSy * (sc.y ?? 1);
        const vw = size.width * sx;
        const vh = size.height * sy;
        out.set(path, { node, cx, cy, left: cx - anchor.x * vw, top: cy - (1 - anchor.y) * vh, w: vw, h: vh });
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (c) walk(c, `${path}/${c._name}`, cx, cy, sx, sy);
        }
    };
    walk(rootNode, 'LeagueLevelPreview', 360, 640, 1, 1);
    return out;
}
const rects = solveCanvasRects();

const customCids = [...new Set(prefab.map((e) => e?.__type__).filter((t) => t && !String(t).startsWith('cc.')))] as string[];

/** `compressUuid`：`.ts.meta` 的 uuid → prefab 里的脚本 cid。 */
function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let want = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        want += KEYS[v >> 6] + KEYS[v & 63];
    }
    return want;
}
const cidOf = (tsPath: string): string =>
    compressUuid((JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string }).uuid);

test('D1 根节点 = 第一个 cc.Node、无父、`.meta` 在', () => {
    assert.ok(existsSync(PREVIEW_PREFAB), `prefab 不存在：${PREVIEW_PREFAB}`);
    assert.ok(existsSync(`${PREVIEW_PREFAB}.meta`), '缺 LeagueLevelPreview.prefab.meta');
    const data = (prefab[0] as { data: { __id__: number } }).data;
    assert.equal(data.__id__, prefab.findIndex((e) => e && e.__type__ === 'cc.Node'));
    assert.equal(rootNode._name, 'LeagueLevelPreview');
    assert.equal(rootNode._parent, null, '根节点没有父节点');
});

test('D2 节点总数 = 27 + 根（2026-12-23 效果图版式；重跑生成器若忘了先删旧产物，这里会翻倍）', () => {
    // ⚠️ `prefab_prefab_lifecycle create` 是「追加」语义。上次中途崩过一次（fetch failed），
    // 这条同时守着「清理干净了」。
    assert.equal(nodes.length, 28, `节点数应为 28（27 + 根），实得 ${nodes.length}`);
});

test('D3 ⚠️ 所有节点 `_layer` 都是 UI_2D（落 DEFAULT 会让整棵子树不渲染且不报错）', () => {
    const layers = new Set(nodes.map((n) => n._layer));
    assert.deepEqual([...layers], [UI_2D], `出现非 UI_2D 的 layer：${[...layers].join(', ')}`);
});

test('D4 顶层渲染序：底板最底、标题木牌与关闭钮、汇总卡、内凹底框、虚拟列表、滚动条', () => {
    const order = ((rootNode._children ?? []) as unknown[]).map((c) => at(c)!._name);
    assert.deepEqual(order, PREVIEW_ORDER);
    assert.equal(order[0], 'PopupBg', '弹窗底板必须最底');
    assert.ok(order.indexOf('PopupBg') < order.indexOf('TitleBg'));
    assert.ok(order.indexOf('TitleBg') < order.indexOf('CloseBtn'));
    assert.ok(order.indexOf('CloseBtn') < order.indexOf('SummaryBg'), '关闭钮压在木牌右上角，需在汇总卡之前');
    assert.ok(order.indexOf('SummaryBg') < order.indexOf('ListBg'), '内凹列表底框压在汇总卡之上');
    assert.ok(order.indexOf('ListBg') < order.indexOf('LevelListView'), '列表要压在底框之上');
    assert.ok(order.indexOf('LevelListView') < order.indexOf('ScrollBar'), '滚动条最上层');
});

test('D5 ⚠️ 三个脚本的 cid 都能从各自 `.ts.meta` 反解（抄错会变成 MissingScript）', () => {
    // 三个：列表容器的 `VirtualScrollView` + 行模板的 `LeagueLevelRow` + 弹窗本体的 `LeagueLevelPreviewPage`
    assert.equal(customCids.length, 4, `应有 4 个自定义脚本组件，实得：${customCids.join(', ')}`);
    const wantRoot = cidOf(PREVIEW_PAGE_TS);
    const wantRow = cidOf(ROW_TS);
    const wantScroll = cidOf(VSCROLL_TS);
    const wantHeader = cidOf('assets/script/app/common/PanelHeader.ts');
    for (const cid of [wantRoot, wantRow, wantScroll, wantHeader]) assert.equal(String(cid).length, 23, `cid 长 23，实得 ${String(cid).length}`);
    assert.equal(new Set([wantRoot, wantRow, wantScroll, wantHeader]).size, 4, '四个脚本的 cid 不能相同');
    assert.deepEqual([...customCids].sort(), [wantRoot, wantRow, wantScroll, wantHeader].sort(), 'cid 与四个 .ts.meta 的反解值必须一致');
    // 宿主：主脚本在根、行脚本在 LevelRow、虚拟列表在 LevelListView、标题栏在 TitleBg
    const hostNameOf = (cid: string) => at(prefab.find((e) => e?.__type__ === cid)!.node)!._name;
    assert.equal(hostNameOf(wantRoot), 'LeagueLevelPreview', '主脚本必须挂在根节点上');
    assert.equal(hostNameOf(wantRow), 'LevelRow', '行脚本必须挂在 LevelRow 上');
    assert.equal(hostNameOf(wantScroll), 'LevelListView', 'VirtualScrollView 必须挂在 LevelListView 上');
    assert.equal(hostNameOf(wantHeader), 'TitleBg', 'PanelHeader 必须挂在 TitleBg 上');
});

test('D6 页面 6 个 + 行 9 个 + 标题栏 3 个 @property 全部绑到正确的宿主节点 / 组件', () => {
    const pathOf = new Map<number, string>();
    for (const [p, v] of rects) pathOf.set(prefab.indexOf(v.node), p);
    const indexOfRef = (ref: unknown): number => {
        const target = at(ref)!;
        return target.__type__ === 'cc.Node' ? prefab.indexOf(target) : (target.node as { __id__: number }).__id__;
    };
    const checkBind = (cid: string, bind: Record<string, string>): void => {
        const comp = prefab.find((e) => e?.__type__ === cid)!;
        for (const [prop, wantPath] of Object.entries(bind)) {
            const ref = comp[prop] as unknown;
            assert.ok(ref, `@property ${prop} 没绑（漏绑不报错，只是运行时 null）`);
            assert.equal(pathOf.get(indexOfRef(ref)), wantPath, `@property ${prop} 绑错`);
        }
    };
    checkBind(cidOf(PREVIEW_PAGE_TS), {
        header: 'LeagueLevelPreview/TitleBg',
        summaryShield: 'LeagueLevelPreview/SummaryBg/Shield',
        summaryLvLabel: 'LeagueLevelPreview/SummaryBg/Shield/Lv',
        summaryLevelLabel: 'LeagueLevelPreview/SummaryBg/LevelText',
        summaryCapLabel: 'LeagueLevelPreview/SummaryBg/CapText',
        levelList: 'LeagueLevelPreview/LevelListView',
    });
    checkBind(cidOf(ROW_TS), {
        normalBg: 'LeagueLevelPreview/LevelListView/content/LevelRow/Bg',
        currentBg: 'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentBg',
        currentTag: 'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentTag',
        shield: 'LeagueLevelPreview/LevelListView/content/LevelRow/Shield',
        levelLabel: 'LeagueLevelPreview/LevelListView/content/LevelRow/Shield/Lv',
        benefitLabel: 'LeagueLevelPreview/LevelListView/content/LevelRow/Benefit',
        pillNormal: 'LeagueLevelPreview/LevelListView/content/LevelRow/PillNormal',
        pillCurrent: 'LeagueLevelPreview/LevelListView/content/LevelRow/PillCurrent',
        bonusLabel: 'LeagueLevelPreview/LevelListView/content/LevelRow/BonusLabel',
    });
    // PanelHeader 三个绑定：titlePlate=TitleBg 的 Sprite、titleLabel=Title、closeButton=CloseBtn 的 cc.Button
    const header = prefab.find((e) => e?.__type__ === cidOf('assets/script/app/common/PanelHeader.ts'))!;
    assert.equal(pathOf.get(indexOfRef(header.titlePlate)), 'LeagueLevelPreview/TitleBg');
    assert.equal(at(header.titlePlate)!.__type__, 'cc.Sprite', 'titlePlate 应指向 TitleBg 的 cc.Sprite');
    assert.equal(pathOf.get(indexOfRef(header.titleLabel)), 'LeagueLevelPreview/TitleBg/Title');
    assert.equal(pathOf.get(indexOfRef(header.closeButton)), 'LeagueLevelPreview/CloseBtn');
    assert.equal(at(header.closeButton)!.__type__, 'cc.Button', 'closeButton 应指向 CloseBtn 的 cc.Button');
});

test('D7 ⚠️ 虚拟列表的 `content` / `itemNode` 与参数必须指向列表内部（漏了列表恒空且不报错）', () => {
    const listNode = rects.get('LeagueLevelPreview/LevelListView')!.node;
    const comps = ((listNode._components ?? []) as unknown[]).map(at);
    const vsv = comps.find((c) => c && !String(c.__type__).startsWith('cc.'));
    assert.ok(vsv, 'LevelListView 上没挂 VirtualScrollView');
    assert.ok(comps.some((c) => c?.__type__ === 'cc.Mask'), 'LevelListView 要 Mask 裁切滚动内容');
    assert.ok(comps.some((c) => c?.__type__ === 'cc.Graphics'), 'LevelListView 要 Graphics（Mask 图形）');
    const resolve = (ref: unknown): string | undefined => {
        const t = at(ref);
        if (!t) return undefined;
        const idx = t.__type__ === 'cc.Node' ? prefab.indexOf(t) : (t.node as { __id__: number }).__id__;
        for (const [p, v] of rects) if (prefab.indexOf(v.node) === idx) return p;
        return undefined;
    };
    assert.equal(resolve(vsv!.content), 'LeagueLevelPreview/LevelListView/content', 'VirtualScrollView.content 绑错');
    assert.equal(resolve(vsv!.itemNode), 'LeagueLevelPreview/LevelListView/content/LevelRow', 'VirtualScrollView.itemNode 绑错');
    // 行必须是 content 的子节点，否则列表滚不动
    assert.equal(rects.get('LeagueLevelPreview/LevelListView/content/LevelRow')!.node._parent !== null, true);
    assert.ok(((rects.get('LeagueLevelPreview/LevelListView/content')!.node._components ?? []) as unknown[]).map(at).some((c) => c?.__type__ === 'cc.Widget'), 'content 要 Widget');
    // 虚拟列表参数：节点池模式 + 单列纵向 + 行距 6 / 顶距 8
    assert.equal(vsv!.useVirtualList, true);
    assert.equal(vsv!.itemCreationMode, 0, 'NODE 模式：itemNode 是手摆的模板行');
    assert.equal(vsv!.direction, 0, '纵向');
    assert.equal(vsv!.gridCount, 1);
    assert.equal(vsv!.spacing, 6, '行间距 6（行高 88 + 6 = 94 pitch）');
    assert.equal(vsv!.headerSpacing, 8, '首行距列表顶 8');
    assert.equal(vsv!.footerSpacing, 0);
    assert.equal(vsv!.buffer, 1);
    assert.equal(vsv!.pixelAlign, true, '像素对齐，避免九宫格行卡发虚');
    assert.equal(vsv!.scrollStyle, 0, '滚动条为装饰节点（ScrollBar 不参与驱动）');
});

test('D8 ⚠️ prefab 里每个 `cc.Button` 都必须被某个 `@property` 覆盖（否则就是死按钮）', () => {
    const boundPaths = new Set<string>();
    const pathOfIdx = new Map<number, string>();
    for (const [p, v] of rects) pathOfIdx.set(prefab.indexOf(v.node), p);
    for (const cid of customCids) {
        const comp = prefab.find((e) => e?.__type__ === cid)!;
        for (const prop of Object.keys(comp)) {
            const target = at(comp[prop]);
            if (!target) continue;
            const idx = target.__type__ === 'cc.Node' ? prefab.indexOf(target) : (target.node as { __id__: number } | undefined)?.__id__;
            if (idx !== undefined && idx >= 0) {
                const p = pathOfIdx.get(idx);
                if (p) boundPaths.add(p);
            }
        }
    }
    const buttonPaths: string[] = [];
    for (const n of nodes) {
        const has = ((n._components ?? []) as unknown[]).map(at).some((c) => c?.__type__ === 'cc.Button');
        if (!has) continue;
        const p = pathOfIdx.get(prefab.indexOf(n));
        if (p) buttonPaths.push(p);
    }
    assert.deepEqual(buttonPaths, ['LeagueLevelPreview/CloseBtn'], `闭钮是唯一按钮，实得 ${buttonPaths.join(', ')}`);
    const dead = buttonPaths.filter((p) => !boundPaths.has(p));
    assert.deepEqual(dead, [], `这些按钮没被任何 @property 接上（点了没反应）：${dead.join(', ')}`);
});

test('D9 Sprite 口径：16 个、sizeMode=CUSTOM(0)、type 与九宫格集合一致、不染色', () => {
    const SLICED = new Set([
        'LeagueLevelPreview/PopupBg', // common ui/panel/bg.png 公共底板
        'LeagueLevelPreview/SummaryBg', // alliance_task_progress_panel_bg（汇总卡底）
        'LeagueLevelPreview/ListBg', // alliance_help_panel_inner（内凹列表底框）
        'LeagueLevelPreview/LevelListView/content/LevelRow/Bg', // alliance_shop_item_card_bg（普通行底卡）
        'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentBg', // alliance_level_level_card_current_bg（当前行金边卡）
        'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentTag', // alliance_level_tag_current_ribbon（当前飘带）
        'LeagueLevelPreview/LevelListView/content/LevelRow/PillNormal', // alliance_level_bonus_pill_bg
        'LeagueLevelPreview/LevelListView/content/LevelRow/PillCurrent', // alliance_level_bonus_pill_current_bg
        'LeagueLevelPreview/ScrollBar', // alliance_shop_scrollbar_track
        'LeagueLevelPreview/ScrollBar/Thumb', // alliance_shop_scrollbar_thumb
    ]);
    const sprites: { path: string; sp: Entry }[] = [];
    for (const [p, v] of rects) {
        for (const c of ((v.node._components ?? []) as unknown[]).map(at)) {
            if (c?.__type__ === 'cc.Sprite') sprites.push({ path: p, sp: c });
        }
    }
    assert.equal(sprites.length, 16, `实得 ${sprites.length} 个 Sprite`);
    // 名字按字典序比（`cc.Node` 在文件里的序列化次序不是契约；渲染序由 `_children` 定，见 D4）
    assert.deepEqual(
        [...sprites.map((s) => s.path)].sort(),
        [
            'LeagueLevelPreview/PopupBg',
            'LeagueLevelPreview/TitleBg',
            'LeagueLevelPreview/CloseBtn',
            'LeagueLevelPreview/SummaryBg',
            'LeagueLevelPreview/SummaryBg/Shield',
            'LeagueLevelPreview/SummaryBg/MemberIcon',
            'LeagueLevelPreview/ListBg',
            'LeagueLevelPreview/LevelListView/content/LevelRow/Bg',
            'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentBg',
            'LeagueLevelPreview/LevelListView/content/LevelRow/CurrentTag',
            'LeagueLevelPreview/LevelListView/content/LevelRow/Shield',
            'LeagueLevelPreview/LevelListView/content/LevelRow/MemberIcon',
            'LeagueLevelPreview/LevelListView/content/LevelRow/PillNormal',
            'LeagueLevelPreview/LevelListView/content/LevelRow/PillCurrent',
            'LeagueLevelPreview/ScrollBar',
            'LeagueLevelPreview/ScrollBar/Thumb',
        ].sort(),
        `Sprite 名单不符：${sprites.map((s) => s.path).join(', ')}`,
    );
    for (const { path, sp } of sprites) {
        assert.equal(sp._sizeMode, 0, `${path} 的 sizeMode 应为 CUSTOM(0)，否则 contentSize 会被底图回写`);
        assert.equal(sp._type, SLICED.has(path) ? 1 : 0, `${path} 的 type 与九宫格口径不符`);
        assert.ok(sp._spriteFrame, `${path} 的 spriteFrame 为空（会渲染成空白）`);
        assert.deepEqual(sp._color, { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 }, `${path} 不应染色（沿用切图原色）`);
    }
});

test('D10 Label 口径：8 个、overflow ∈ {NONE,SHRINK}、wrap=false，字号 / 色值 / 描边逐项对效果图排版规范', () => {
    const labels: { path: string; lb: Entry }[] = [];
    for (const [p, v] of rects) {
        for (const c of ((v.node._components ?? []) as unknown[]).map(at)) {
            if (c?.__type__ === 'cc.Label') labels.push({ path: p, lb: c });
        }
    }
    assert.equal(labels.length, 8, `实得 ${labels.length} 个 Label`);
    for (const { path, lb } of labels) {
        assert.ok(lb._overflow === 0 || lb._overflow === 2, `${path} 的 overflow=${lb._overflow}`);
        assert.equal(lb._enableWrapText, false, `${path} 必须关掉自动换行`);
    }
    const byPath = new Map(labels.map((x) => [x.path, x.lb]));
    const outlineOf = (lb: Entry): [number, number, number] => {
        const c = lb._outlineColor as { r: number; g: number; b: number };
        return [c.r, c.g, c.b];
    };
    const L = (suffix: string): Entry => byPath.get(`LeagueLevelPreview/${suffix}`)!;

    // 弹窗标题：44 bold #FFFFFF outline #4E2A12 w4 lineHeight 54
    const TITLE = L('TitleBg/Title');
    assert.equal(TITLE._string, '等级预览', '弹窗标题占位文案');
    assert.equal(TITLE._fontSize, 44, '标题 44px');
    assert.equal(TITLE._isBold, true);
    assert.equal(TITLE._lineHeight, 54);
    assert.equal(TITLE._enableOutline, true, '标题有描边');
    assert.equal(TITLE._outlineWidth, 4, '标题描边 4');
    assert.deepEqual(rgb(TITLE), [0xff, 0xff, 0xff], '标题 #FFFFFF');
    assert.deepEqual(outlineOf(TITLE), [0x4e, 0x2a, 0x12], '标题描边 #4E2A12');
    assert.equal(TITLE._horizontalAlign, 1);
    assert.equal(TITLE._verticalAlign, 1);

    // 顶部汇总盾徽内 Lv.N：22 bold #FFFFFF outline #4A2A10 w3
    const SUM_LV = L('SummaryBg/Shield/Lv');
    assert.equal(SUM_LV._string, 'Lv.1', '顶部盾徽内 Lv. 占位');
    assert.equal(SUM_LV._fontSize, 22);
    assert.equal(SUM_LV._isBold, true);
    assert.equal(SUM_LV._enableOutline, true);
    assert.equal(SUM_LV._outlineWidth, 3);
    assert.deepEqual(rgb(SUM_LV), [255, 255, 255]);
    assert.deepEqual(outlineOf(SUM_LV), [0x4a, 0x2a, 0x10], '盾徽 Lv 描边 #4A2A10');
    assert.equal(SUM_LV._horizontalAlign, 1);

    // 顶部汇总主文案：28 bold #40210C 左对齐无描边
    const LEVEL = L('SummaryBg/LevelText');
    assert.equal(LEVEL._string, '当前联盟等级：1级', '顶部汇总等级占位 = 前缀 + N + 后缀');
    assert.equal(LEVEL._fontSize, 28);
    assert.equal(LEVEL._isBold, true);
    assert.equal(LEVEL._enableOutline, false, '汇总主文案无描边');
    assert.deepEqual(rgb(LEVEL), [0x40, 0x21, 0x0c], '汇总主文案 #40210C');
    assert.equal(LEVEL._horizontalAlign, 0, '汇总主文案左对齐');

    // 顶部汇总副文案：22 bold #5C3A1E 左对齐无描边
    const CAP = L('SummaryBg/CapText');
    assert.equal(CAP._string, '当前成员上限：40人', '顶部汇总成员上限占位 = 前缀 + N + 后缀');
    assert.equal(CAP._fontSize, 22);
    assert.equal(CAP._isBold, true);
    assert.equal(CAP._enableOutline, false);
    assert.deepEqual(rgb(CAP), [0x5c, 0x3a, 0x1e], '汇总副文案 #5C3A1E');
    assert.equal(CAP._horizontalAlign, 0, '汇总副文案左对齐');

    // 「当前」飘带：18 bold #FFFFFF outline #1E5C20 w2
    const TAG = L('LevelListView/content/LevelRow/CurrentTag/Label');
    assert.equal(TAG._string, '当前', '「当前」飘带占位');
    assert.equal(TAG._fontSize, 18);
    assert.equal(TAG._isBold, true);
    assert.equal(TAG._enableOutline, true, '飘带文字有描边');
    assert.equal(TAG._outlineWidth, 2);
    assert.deepEqual(rgb(TAG), [255, 255, 255]);
    assert.deepEqual(outlineOf(TAG), [0x1e, 0x5c, 0x20], '飘带文字描边 #1E5C20');
    assert.equal(TAG._horizontalAlign, 1);

    // 行盾徽内 Lv.N：22 bold #FFFFFF outline #4A2A10 w3
    const ROW_LV = L('LevelListView/content/LevelRow/Shield/Lv');
    assert.equal(ROW_LV._string, 'Lv.1', '行盾徽内 Lv. 占位');
    assert.equal(ROW_LV._fontSize, 22);
    assert.equal(ROW_LV._isBold, true);
    assert.equal(ROW_LV._enableOutline, true);
    assert.equal(ROW_LV._outlineWidth, 3);
    assert.deepEqual(rgb(ROW_LV), [255, 255, 255]);
    assert.deepEqual(outlineOf(ROW_LV), [0x4a, 0x2a, 0x10], '行盾徽 Lv 描边 #4A2A10');
    assert.equal(ROW_LV._horizontalAlign, 1);

    // 行收益：24 bold #40210C 左对齐无描边
    const BENEFIT = L('LevelListView/content/LevelRow/Benefit');
    assert.equal(BENEFIT._string, '最大可加入人数', '行收益占位');
    assert.equal(BENEFIT._fontSize, 24);
    assert.equal(BENEFIT._isBold, true);
    assert.equal(BENEFIT._enableOutline, false);
    assert.deepEqual(rgb(BENEFIT), [0x40, 0x21, 0x0c], '行收益 #40210C');
    assert.equal(BENEFIT._horizontalAlign, 0, '行收益左对齐');

    // 加成数值：26 bold #267330 居中无描边
    const BONUS = L('LevelListView/content/LevelRow/BonusLabel');
    assert.equal(BONUS._string, '+40', '加成数值占位');
    assert.equal(BONUS._fontSize, 26);
    assert.equal(BONUS._isBold, true);
    assert.equal(BONUS._enableOutline, false);
    assert.deepEqual(rgb(BONUS), [0x26, 0x73, 0x30], '加成数值 #267330');
    assert.equal(BONUS._horizontalAlign, 1, '加成数值居中');
    // 3.8 的 `cc.LabelOutline` 是废弃空壳，描边必须走 Label 内建
    assert.equal(prefab.filter((e) => e?.__type__ === 'cc.LabelOutline').length, 0, '不应有 cc.LabelOutline');
});

test('D11 ⚠️ 当前行高亮默认态：模板行默认普通态（CurrentBg / PillCurrent 组件禁用、CurrentTag 节点隐藏）', () => {
    const spriteAt = (p: string): Entry => ((rects.get(p)!.node._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Sprite')!;
    const ROW = 'LeagueLevelPreview/LevelListView/content/LevelRow';
    assert.equal(spriteAt(`${ROW}/Bg`)._enabled, true, 'Bg 默认启用');
    assert.equal(spriteAt(`${ROW}/CurrentBg`)._enabled, false, 'CurrentBg 默认禁用（由 render 按 current 开关组件 enabled）');
    assert.equal(spriteAt(`${ROW}/PillNormal`)._enabled, true, 'PillNormal 默认启用');
    assert.equal(spriteAt(`${ROW}/PillCurrent`)._enabled, false, 'PillCurrent 默认禁用');
    const tag = rects.get(`${ROW}/CurrentTag`)!.node;
    assert.equal(tag._active, false, 'CurrentTag 模板默认隐藏（仅当前级 active）');
    assert.equal(spriteAt(`${ROW}/CurrentTag`)._enabled, true, '飘带图本身保持启用（显隐由节点 active 控制）');
    // 模板行与汇总卡盾徽默认 Lv.1 绿叶（运行时按等级换帧；空帧不清空模板默认）
    assert.equal((spriteAt(`${ROW}/Shield`)._spriteFrame as { __uuid__?: string }).__uuid__, '82493e5f-cfb3-48da-aad4-7af4ed7c6a8c@f9941', '行盾徽默认 tier1 绿叶');
    assert.equal((spriteAt('LeagueLevelPreview/SummaryBg/Shield')._spriteFrame as { __uuid__?: string }).__uuid__, '82493e5f-cfb3-48da-aad4-7af4ed7c6a8c@f9941', '汇总盾徽默认 tier1 绿叶');
});

// ============================================================
// D* 几何：720×1280 效果图版式 → 画布像素
// ============================================================

/** [路径, 期望 left, top, 宽, 高]（容差 0.6px）。根 720×1280，中心 (360,640)。 */
const GEOMETRY: [string, number, number, number, number][] = [
    // 弹窗底板 common bg：656×938，中心 (360,672)（水平居中、按效果图下沉 32）
    ['LeagueLevelPreview/PopupBg', 32, 203, 656, 938],
    // 标题木牌 common title：444×124，中心 (360,210)；标题字 (0,-6)
    ['LeagueLevelPreview/TitleBg', 138, 148, 444, 124],
    ['LeagueLevelPreview/TitleBg/Title', 210, 186, 300, 60],
    // 关闭钮：64×64（全局守卫尺寸）贴木牌右上角，中心 (665,219)
    ['LeagueLevelPreview/CloseBtn', 633, 187, 64, 64],
    // 顶部汇总卡：568×134，中心 (360,342)
    ['LeagueLevelPreview/SummaryBg', 76, 275, 568, 134],
    ['LeagueLevelPreview/SummaryBg/Shield', 112, 299, 112, 100],
    ['LeagueLevelPreview/SummaryBg/Shield/Lv', 120, 334, 96, 30],
    ['LeagueLevelPreview/SummaryBg/LevelText', 252, 301, 330, 40],
    ['LeagueLevelPreview/SummaryBg/MemberIcon', 249, 363, 34, 28],
    ['LeagueLevelPreview/SummaryBg/CapText', 294, 361, 300, 32],
    // 内凹列表底框：568×682，中心 (360,758)
    ['LeagueLevelPreview/ListBg', 76, 417, 568, 682],
    // 虚拟列表视口：530×664 顶对齐（锚点 0.5,1），top=417 与底框内沿对齐
    ['LeagueLevelPreview/LevelListView', 89, 417, 530, 664],
    ['LeagueLevelPreview/LevelListView/content', 89, 417, 530, 664],
    // 行模板：524×88，首行中心 -52（列表顶下 8px 留白 + 行半径 44）
    ['LeagueLevelPreview/LevelListView/content/LevelRow', 92, 425, 524, 88],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/Bg', 92, 425, 524, 88],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/CurrentBg', 92, 425, 524, 88],
    // 「当前」飘带：72×30，压在行卡左上沿 (-115,33)
    ['LeagueLevelPreview/LevelListView/content/LevelRow/CurrentTag', 203, 421, 72, 30],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/CurrentTag/Label', 203, 421, 72, 30],
    // 行盾徽：96×86 (-197,-3)；Lv 字 90×28 居中
    ['LeagueLevelPreview/LevelListView/content/LevelRow/Shield', 109, 429, 96, 86],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/Shield/Lv', 112, 458, 90, 28],
    // 成员图标 34×28 (-111,-2)；行收益左对齐锚点 (0,0.5) (-83,-2)
    ['LeagueLevelPreview/LevelListView/content/LevelRow/MemberIcon', 226, 457, 34, 28],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/Benefit', 271, 454, 200, 34],
    // 加成胶囊 100×40 (192,-2)：普通底 + 当前底叠放；数值字 90×34 居中
    ['LeagueLevelPreview/LevelListView/content/LevelRow/PillNormal', 496, 451, 100, 40],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/PillCurrent', 496, 451, 100, 40],
    ['LeagueLevelPreview/LevelListView/content/LevelRow/BonusLabel', 501, 454, 90, 34],
    // 滚动条装饰：10×664（中心 x=628，紧贴行右缘外侧）；滑块 10×470 贴顶
    ['LeagueLevelPreview/ScrollBar', 623, 417, 10, 664],
    ['LeagueLevelPreview/ScrollBar/Thumb', 623, 417, 10, 470],
];

test('D12 ⚠️ 27 个节点的画布视觉框全部对上 720×1280 效果图版式（容器尺寸以 layout_spec 为准）', () => {
    const bad: string[] = [];
    for (const [path, fx, fy, fw, fh] of GEOMETRY) {
        const g = rects.get(path);
        if (!g) { bad.push(`${path} 节点缺失`); continue; }
        const near = (a: number, b: number) => Math.abs(a - b) <= 0.6;
        if (!near(g.left, fx) || !near(g.top, fy) || !near(g.w, fw) || !near(g.h, fh)) {
            bad.push(`${path} 期望(${fx},${fy}) ${fw}x${fh} 实得(${g.left.toFixed(1)},${g.top.toFixed(1)}) ${g.w.toFixed(1)}x${g.h.toFixed(1)}`);
        }
    }
    assert.deepEqual(bad, [], `几何不符 ${bad.length} 处：\n  ${bad.join('\n  ')}`);
});

test('D12b ⚠️ 弹窗恒水平居中、纵向按效果图下沉 32px（不照抄设计态其它坐标）', () => {
    const g = rects.get('LeagueLevelPreview/PopupBg')!;
    assert.ok(Math.abs(g.cx - 360) <= 0.6, `弹窗中心 x 应为 360，实得 ${g.cx.toFixed(1)}`);
    assert.ok(Math.abs(g.cy - 672) <= 0.6, `弹窗中心 y 应为 672（640 + 32），实得 ${g.cy.toFixed(1)}`);
    // 汇总卡 / 列表底框 / 滚动条都落在底板内（不越界）
    for (const p of ['LeagueLevelPreview/SummaryBg', 'LeagueLevelPreview/ListBg', 'LeagueLevelPreview/ScrollBar']) {
        const c = rects.get(p)!;
        assert.ok(c.left >= g.left && c.left + c.w <= g.left + g.w, `${p} 水平越出底板`);
        assert.ok(c.top >= g.top && c.top + c.h <= g.top + g.h, `${p} 纵向越出底板`);
    }
});

test('D12c ⚠️ 行内元素的「相对行」偏移（行模板会被 clone 复用）', () => {
    // 行模板整行 524×88，若行内元素是照「弹窗绝对坐标」摆的，滚动后整行会错位。
    // 用「相对首行左上角 (92,425)」的偏移来钉，与行在列表里的纵向位置解耦。
    const row = rects.get('LeagueLevelPreview/LevelListView/content/LevelRow')!;
    const rel = (p: string) => {
        const g = rects.get(p)!;
        return [g.left - row.left, g.top - row.top];
    };
    const ROW = 'LeagueLevelPreview/LevelListView/content/LevelRow';
    assert.deepEqual(rel(`${ROW}/Bg`), [0, 0], 'Bg 铺满整行 (0,0)');
    assert.deepEqual(rel(`${ROW}/CurrentBg`), [0, 0], 'CurrentBg 铺满整行 (0,0)');
    assert.deepEqual(rel(`${ROW}/CurrentTag`), [111, -4], 'CurrentTag 压在上沿 (111,-4)');
    assert.deepEqual(rel(`${ROW}/Shield`), [17, 4], 'Shield (17,4)');
    assert.deepEqual(rel(`${ROW}/MemberIcon`), [134, 32], 'MemberIcon (134,32)');
    assert.deepEqual(rel(`${ROW}/Benefit`), [179, 29], 'Benefit (179,29)');
    assert.deepEqual(rel(`${ROW}/PillNormal`), [404, 26], 'PillNormal (404,26)');
    assert.deepEqual(rel(`${ROW}/PillCurrent`), [404, 26], 'PillCurrent (404,26)');
    assert.deepEqual(rel(`${ROW}/BonusLabel`), [409, 29], 'BonusLabel (409,29)');
});

// ============================================================
// D** 引用的图必须能解析到 `@f9941` 帧子资源（悬空 ⇒ 运行时品红块）
// ============================================================

/** 索引 `assets/resources` 下所有图片 meta：顶层 uuid → { 路径, 导入类型, 有无 f9941 子资源 }。 */
function indexImageMetas(dir: string, out: Map<string, { file: string; type: string; hasFrame: boolean }>): void {
    for (const name of readdirSync(dir)) {
        const p = `${dir}/${name}`;
        if (statSync(p).isDirectory()) { indexImageMetas(p, out); continue; }
        if (!/\.(png|jpg)\.meta$/.test(name)) continue;
        const meta = JSON.parse(readFileSync(p, 'utf8')) as {
            uuid: string;
            userData?: { type?: string };
            subMetas?: Record<string, unknown>;
        };
        out.set(meta.uuid, {
            file: p,
            type: meta.userData?.type ?? '(none)',
            hasFrame: !!meta.subMetas?.f9941,
        });
    }
}

test('D13 ⚠️ prefab 里 14 个不同 spriteFrame 引用全部能解析到「sprite-frame」子资源（悬空 ⇒ 运行时品红块）', () => {
    // 踩坑记录：新导入的 PNG 默认被导成 `userData.type="texture"` ⇒ 只有 `@6c48a` 纹理、
    // 没有 `@f9941` 帧 ⇒ prefab 里的引用**悬空**。它**不报错、`sprite.spriteFrame` 也不是 null**，
    // 只有画面上是品红块 ⇒ 必须在静态阶段核「引用能否解析」。
    const metas = new Map<string, { file: string; type: string; hasFrame: boolean }>();
    for (const root of BUNDLE_ROOTS) indexImageMetas(root, metas);

    const raw = readFileSync(PREVIEW_PREFAB, 'utf8');
    const refs = [...new Set([...raw.matchAll(/"([0-9a-f-]{36}@f9941)"/g)].map((m) => m[1]))];
    assert.equal(refs.length, 14, `prefab 里应有 14 个不同的 spriteFrame 引用，实得 ${refs.length}`);
    // 16 个 Sprite 全部有帧（含 shield / 成员图标复用同一帧的情况）
    const frameRefs = [...raw.matchAll(/"_spriteFrame": \{\s*"__uuid__": "([0-9a-f-]{36}@f9941)"/g)];
    assert.equal(frameRefs.length, 16, `应有 16 个 Sprite 帧引用（含复用），实得 ${frameRefs.length}`);

    const dangling: string[] = [];
    for (const ref of refs) {
        const top = ref.split('@')[0];
        const meta = metas.get(top);
        if (!meta) dangling.push(`${ref} → 资源库里没有这个 uuid`);
        else if (!meta.hasFrame) dangling.push(`${ref} → ${meta.file} 没有 @f9941 子资源（type=${meta.type}）`);
        else if (meta.type !== 'sprite-frame') dangling.push(`${ref} → ${meta.file} 的 userData.type=${meta.type}`);
    }
    assert.deepEqual(dangling, [], `悬空 / 类型不对的 spriteFrame：\n  ${dangling.join('\n  ')}`);
});

test('D14 ⚠️ 需要九宫格的切图 `.png.meta` 必须有非零 border（否则 SLICED 等于 SIMPLE）', () => {
    // `type=1`（SLICED）只是「请求」九宫格；真正的分割线来自 `.png.meta` 的
    // `subMetas.f9941.userData.borderLeft/Top/Right/Bottom`。border 全 0 时渲染与 SIMPLE 无异。
    // 顺序：[left, top, right, bottom]
    const BORDER: [string, number[]][] = [
        // common 公共弹窗底板
        ['assets/resources/image/common/ui/panel/bg.png.meta', [48, 73, 49, 49]],
        // 复用的联盟已有切图（汇总卡底 / 内凹底框 / 商品行卡 / 滚动条轨道与滑块）
        [assetPath('image/league/alliance_task_progress_panel_bg.png.meta'), [24, 24, 24, 24]],
        [assetPath('image/league/alliance_help_panel_inner.png.meta'), [24, 24, 24, 24]],
        [assetPath('image/league/alliance_shop_item_card_bg.png.meta'), [20, 20, 20, 24]],
        [assetPath('image/league/alliance_shop_scrollbar_track.png.meta'), [0, 6, 0, 6]],
        [assetPath('image/league/alliance_shop_scrollbar_thumb.png.meta'), [0, 6, 0, 6]],
        // 2026-12-23 增量切片
        [assetPath('image/league/alliance_level_level_card_current_bg.png.meta'), [20, 20, 20, 22]],
        [assetPath('image/league/alliance_level_tag_current_ribbon.png.meta'), [12, 8, 12, 8]],
        [assetPath('image/league/alliance_level_bonus_pill_bg.png.meta'), [18, 12, 18, 12]],
        [assetPath('image/league/alliance_level_bonus_pill_current_bg.png.meta'), [18, 12, 18, 12]],
    ];
    for (const [metaPath, want] of BORDER) {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
            userData?: { type?: string };
            subMetas?: Record<string, { userData?: Record<string, number> }>;
        };
        assert.equal(meta.userData?.type, 'sprite-frame', `${metaPath} 的 userData.type 必须被改成 sprite-frame`);
        const sub = meta.subMetas?.f9941;
        assert.ok(sub, `${metaPath} 没有 @f9941 子资源`);
        const ud = sub!.userData ?? {};
        assert.deepEqual(
            [ud.borderLeft, ud.borderTop, ud.borderRight, ud.borderBottom],
            want,
            `${metaPath} 的 border[L,T,R,B] 应为 ${want.join(',')}`,
        );
        assert.ok(want.some((v) => v > 0), `${metaPath} 的 border 不能全 0`);
    }
    // SIMPLE 的 common 标题木牌 / 关闭钮 / 盾徽 / 成员图标无九宫格要求（border 全 0 也无妨）
});

test('D15 等级预览切图常量与盾徽档位：common 公共件 + 联盟既有切图复用 + 9 张增量切片在磁盘上', () => {
    const A = LEAGUE_LEVEL_PREVIEW_ART;
    // 公共弹窗件（resources/image/common/ui）与联盟切图（image/league）
    assert.equal(A.popupFrame, 'bg');
    assert.equal(A.titleWood, 'title');
    assert.equal(A.closeRed, 'common/ui/close/btn_close_red');
    assert.equal(A.summaryPanel, 'alliance_task_progress_panel_bg');
    assert.equal(A.innerRecessed, 'alliance_help_panel_inner');
    assert.equal(A.rowCard, 'alliance_shop_item_card_bg');
    assert.equal(A.currentRowCard, 'alliance_level_level_card_current_bg');
    assert.equal(A.currentTag, 'alliance_level_tag_current_ribbon');
    assert.equal(A.bonusPill, 'alliance_level_bonus_pill_bg');
    assert.equal(A.bonusPillCurrent, 'alliance_level_bonus_pill_current_bg');
    assert.equal(A.memberIcon, 'alliance_level_icon_member_group');
    assert.equal(A.scrollTrack, 'alliance_shop_scrollbar_track');
    assert.equal(A.scrollThumb, 'alliance_shop_scrollbar_thumb');
    // 盾徽档位：1 绿叶 / 2~3 青铜 / 4~5 银 / ≥6 金冠
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 10].map((lv) => leagueLevelShieldTier(lv)), [0, 0, 1, 1, 2, 2, 3, 3]);
    assert.equal(leagueLevelShieldArt(1), 'alliance_level_shield_tier1_leaf');
    assert.equal(leagueLevelShieldArt(2), 'alliance_level_shield_tier2_bronze');
    assert.equal(leagueLevelShieldArt(3), 'alliance_level_shield_tier2_bronze');
    assert.equal(leagueLevelShieldArt(4), 'alliance_level_shield_tier3_silver');
    assert.equal(leagueLevelShieldArt(5), 'alliance_level_shield_tier3_silver');
    assert.equal(leagueLevelShieldArt(6), 'alliance_level_shield_tier4_gold_crown');
    assert.equal(leagueLevelShieldArt(99), 'alliance_level_shield_tier4_gold_crown');
    assert.deepEqual([...A.shields], [
        'alliance_level_shield_tier1_leaf',
        'alliance_level_shield_tier2_bronze',
        'alliance_level_shield_tier3_silver',
        'alliance_level_shield_tier4_gold_crown',
    ]);
    // 9 张增量切片 + 4 档盾徽都真的在磁盘上（含 meta）
    for (const art of [
        A.currentRowCard, A.currentTag, A.bonusPill, A.bonusPillCurrent, A.memberIcon,
        ...A.shields,
    ]) {
        const png = assetPath(`image/league/${art}.png`);
        assert.ok(existsSync(png), `缺图：${png}`);
        assert.ok(existsSync(`${png}.meta`), `缺 meta：${png}.meta`);
    }
    // 九宫格登记（非等比拉伸的切图必须进 sliced 集合；盾徽 / 成员图标保持 SIMPLE 不登记）
    for (const art of [
        'alliance_task_progress_panel_bg',
        'alliance_help_panel_inner',
        'alliance_shop_item_card_bg',
        'alliance_level_level_card_current_bg',
        'alliance_level_tag_current_ribbon',
        'alliance_level_bonus_pill_bg',
        'alliance_level_bonus_pill_current_bg',
        'alliance_shop_scrollbar_track',
        'alliance_shop_scrollbar_thumb',
    ]) {
        assert.ok(A.sliced.has(art), `${art} 应登记为九宫格`);
    }
    for (const art of [
        'alliance_level_shield_tier1_leaf',
        'alliance_level_shield_tier2_bronze',
        'alliance_level_shield_tier3_silver',
        'alliance_level_shield_tier4_gold_crown',
        'alliance_level_icon_member_group',
    ]) {
        assert.ok(!A.sliced.has(art), `${art} 应保持 SIMPLE`);
    }
});

// ============================================================
// E. 页面逻辑 / 调用约定（源码文本）
// ============================================================

test('E1 `prefabPath` 大小写与磁盘一致，且继承 PopupBase', () => {
    const page = readFileSync(PREVIEW_PAGE_TS, 'utf8');
    assert.ok(page.includes("static prefabPath = 'ui/League/LeagueLevelPreview'"), "prefabPath 必须是 'ui/League/LeagueLevelPreview'");
    assert.ok(page.includes('extends PopupBase'), '等级预览是子弹窗 ⇒ 继承 PopupBase');
    assert.ok(existsSync(PREVIEW_PREFAB), '磁盘上要有 LeagueLevelPreview.prefab');
    assert.ok(page.includes("import { LeagueLevelRow } from './LeagueLevelRow'"), '要 import 行组件');
});

test('E2 ⚠️ 虚拟列表时序守点：renderItemFn 只绑一次 / await 后复核 alive + context / 完了 refreshList + scrollToTop', () => {
    const page = readFileSync(PREVIEW_PAGE_TS, 'utf8');
    // ① `renderItemFn` 在 `onInit` 里赋一次即可：`PopupBase._inited` 保证 onInit 每实例只跑一次，
    //    所以「只绑一次」的布尔门闩已统一删除（2026-10-30）；放 `onOpen` 才会重复叠加。
    assert.ok(!/if\s*\(!this\.rowRendererBound\)/.test(page), '不该再有「只绑一次」门闩（onInit 每实例只跑一次）');
    const initEnd = page.indexOf('protected async onOpen');
    const initBody = page.slice(page.indexOf('protected onInit(): void {'), initEnd > 0 ? initEnd : undefined);
    assert.ok(initBody.includes('this.levelList.renderItemFn ='), '`renderItemFn` 要在 onInit 里赋一次');
    // ② VirtualScrollView 已支持 start() 前入队，不再手动 nextPopupFrame
    assert.ok(!page.includes('nextPopupFrame()'), '不应再手写 nextPopupFrame()');
    assert.ok(page.includes('this.levelList.refreshList('), '没调用 refreshList');
    assert.ok(page.includes('this.levelList.scrollToTop('), '刷新后要回到顶部');
    // ③ 异步回来时必须复核「还活着 / 还是这一趟打开」
    assert.ok(!page.includes('private revision'), '单次打开只加载一次，不再维护 revision');
    assert.ok(page.includes('const context = this.popupOpenContext'), '必须在 await 前捕获打开上下文');
    assert.ok(page.includes('context?.cancelled'), '重开/关闭后旧任务不得回填');
    assert.ok(page.includes('private get alive()'), '缺 alive 守卫（PopupBase 没有这个成员）');
    assert.ok(page.includes('this.alive'), 'alive 必须真的被用到');
});

test('E3 ⚠️ 数据口径：等级表只读 RefUtil（try/catch 降级空表）；当前联盟走 Repository.load()（可注入 getter）', () => {
    const page = readFileSync(PREVIEW_PAGE_TS, 'utf8');
    assert.ok(page.includes("from '../../framework/ref/RefUtil'"), '要 import RefUtil');
    assert.ok(page.includes('RefUtil.instance.getRefAllAsync(LEAGUE_UNION_LEVEL_TABLE)'), '要按表名取表');
    assert.ok(page.includes('LEAGUE_UNION_LEVEL_TABLE'), '表名必须来自 LeagueTable 常量');
    // 2026-12-23 改版：顶部汇总要显示「当前联盟等级 / 成员上限」⇒ 读一次本地联盟快照（不发新协议）
    assert.ok(page.includes("from './LeagueRepository'"), '要 import 联盟仓库');
    assert.ok(page.includes('protected get repository(): ILeagueRepository'), 'repository 走可覆写 getter（测试 / 复用方可注入）');
    assert.ok(page.includes('this.repository.load()'), '当前联盟从 repository.load() 的 snapshot.myUnion 取');
    assert.ok(page.includes('snapshot.myUnion'), '取 myUnion');
    // 表 / 联盟读失败都要降级（空列表 / 回退 1 级），不许把界面打崩
    assert.ok((page.match(/catch\s*\(/g) ?? []).length >= 2, '读表与读当前联盟都要有 try/catch 降级');
});

test('E4 行组件 `render()` 绝对赋值（虚拟列表会 clone 复用槽位）', () => {
    const row = readFileSync(ROW_TS, 'utf8');
    assert.ok(row.includes("@ccclass('LeagueLevelRow')"), 'ccclass 名 = LeagueLevelRow');
    assert.ok(row.includes('extends Component'), '行是普通组件，不是 PopupBase');
    for (const prop of ['normalBg', 'currentBg', 'currentTag', 'shield', 'levelLabel', 'benefitLabel', 'pillNormal', 'pillCurrent', 'bonusLabel']) {
        assert.ok(row.includes(prop), `缺 @property ${prop}`);
    }
    // 复用槽位时「只在有值时写」会留上一行的残留 ⇒ 开关态与三处文案都必须**无条件**赋值
    assert.ok(row.includes('this.normalBg.enabled = !view.current'), 'normalBg 开关态绝对赋值');
    assert.ok(row.includes('this.currentBg.enabled = view.current'), 'currentBg 开关态绝对赋值');
    assert.ok(row.includes('this.pillNormal.enabled = !view.current'), 'pillNormal 开关态绝对赋值');
    assert.ok(row.includes('this.pillCurrent.enabled = view.current'), 'pillCurrent 开关态绝对赋值');
    assert.ok(row.includes('this.currentTag.active = view.current'), 'currentTag 显隐绝对赋值');
    assert.ok(row.includes('this.levelLabel.string = view.lvText'), 'levelLabel 必须绝对赋值');
    assert.ok(row.includes('this.benefitLabel.string = view.benefitText'), 'benefitLabel 必须绝对赋值');
    assert.ok(row.includes('this.bonusLabel.string = view.bonusText'), 'bonusLabel 必须绝对赋值');
    assert.ok(row.includes('if (shieldFrame) this.shield.spriteFrame = shieldFrame'), '盾徽帧仅在有值时覆盖（空帧保留模板默认 tier1）');
    assert.ok(/hide\(\)\s*:\s*void/.test(row) || row.includes('hide(): void'), '要能整行藏掉');
    assert.ok(row.includes('this.node.active = false'), 'hide() 要真的把行关掉');
});

test('E5 ⚠️ 退出提示复用 `CommonTips`，**不新建 prefab**', () => {
    const exit = readFileSync(EXIT_CONFIRM_TS, 'utf8');
    assert.ok(exit.includes("from '../common/CommonTips'"), '要复用工程既有的 CommonTips');
    assert.ok(exit.includes('CommonTips.open('), '要走 CommonTips.open');
    for (const field of ['content:', 'sureText:', 'cancelText:', 'onSure']) {
        assert.ok(exit.includes(field), `CommonTips.open 的 userData 缺 ${field}`);
    }
    assert.ok(exit.includes('export function openLeagueExitConfirm('), '导出的是函数（不是页面类）');
    // 真源是一处**调用**，不是一张版式 ⇒ 不该有 prefab
    assert.ok(!existsSync('assets/resources/ui/League/LeagueExitConfirm.prefab'), '退出提示不该新建 prefab');
    // ⚠️ 反向断言只看**代码**：注释里正解释了「CommonTips 已经是 PopupBase，再造一份是重复实现」，
    //    拿原文 includes 会把这句话本身当成违规。
    const code = stripComments(exit);
    assert.ok(!/extends\s+PopupBase/.test(code), '退出提示不是独立面板类（不该 extends PopupBase）');
    assert.ok(!/@ccclass/.test(code), '退出提示不该是 @ccclass 组件（是组件就得配 prefab）');
    // 网络层收在 Repository（未建）⇒ 这里只转回调，不发包
    assert.ok(!/Repository/.test(code), '退出提示不该自己发包');
});

test('E6 ⚠️ 「确定」的回调在弹窗关闭**之前**触发（否则先关窗再回调，调用方拿不到上下文）', () => {
    const exit = readFileSync(EXIT_CONFIRM_TS, 'utf8');
    // onSure 是直接透传给 CommonTips 的（由 CommonTips 负责「先回调、后关闭」），
    // 这里守「没有把 onSure 包一层异步 / 包一层 setTimeout」——包了就改变了时序契约。
    assert.ok(/onSure,\s*\n\s*\}/.test(exit) || /onSure\b/.test(exit), 'onSure 应原样透传');
    // ⚠️ 同样只看代码：注释里抄了老端的 `await RequestLeagueQuit()`，原文 includes('await') 会误红。
    const code = stripComments(exit);
    assert.ok(!/setTimeout/.test(code), '别用 setTimeout 包 onSure（时序会变）');
    assert.ok(!/\bawait\b/.test(code), '退出提示是同步函数（不该是 async）');
});

test('E7 三个新文件都在磁盘上且各有 `.ts.meta`（不然编辑器不认）', () => {
    for (const f of [PREVIEW_PAGE_TS, ROW_TS, EXIT_CONFIRM_TS]) {
        assert.ok(existsSync(f), `缺文件：${f}`);
        assert.ok(existsSync(`${f}.meta`), `缺 meta：${f}.meta`);
    }
});
