import { MainTab, mainTabTarget, isMainTabLocked } from '../assets/script/app/main/MainTabModel';
/**
 * 「联盟」主页（P1 = 主页外壳）的回归网。
 *
 * 分五段，各守一件事：
 *
 *   A. **判定口径**（`LeagueTable`，纯函数）—— 六个入口的「节点名 → 老端入口」映射、
 *      `landed` 开关、信息条节点名与占位文案。老端这些散在 `CtrlLeague` + 五个
 *      `play/LayerLeague*.ts` 里（依赖 DI 容器 + FGUI 控制器 + 网络），没法单测，
 *      移植时收敛成传参纯函数，本段是它们唯一的回归网。
 *   B. **美术口径**（`LeagueArt`）—— 按钮底图按**颜色语义**取（棕被 3 个入口复用）、
 *      旗帜 8 色表（**图名顺序与颜色名顺序不一致**）、越界夹取、SIMPLE/SLICED。
 *   C. **prefab 结构 + 几何**（`ui/League/League.prefab`）—— 脚本组件 `__type__`
 *      必须能从 `.ts.meta` 反解（防 cid 抄错成 `MissingScript`）；每个节点的
 *      `_layer` 必须是 UI_2D（落 DEFAULT 会整棵子树不渲染）；子节点序 = FGUI
 *      `displayList` 序（序错会让 `InfoBg` 底板盖住三行文字）；几何必须与 FGUI
 *      `组件_联盟_主界面.xml` 反解出的画布像素一致。
 *   D. **入口接线**（源码文本 + `MainRoot.prefab`）—— 底部六格第 6 格「联盟」必须
 *      真的绑上 `ui/League/League`，否则点了静默忽略。
 *   E. **文案表**。
 *
 * 口径真源：
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/主界面_联盟/主界面/**`
 *     （`组件_联盟_主界面.xml` + `按钮_联盟_{红,棕,蓝,玩法标题}.xml`）
 *     + `.../主界面_联盟/组件/组件_联盟_旗帜.xml`
 *   - 老端：`client/assets/script/app/game/ctrl/main/league/**`（`CtrlLeague` + `TabLeagueMain`）
 *   - 本项目：`assets/script/app/league/**` + `assets/script/app/main/MainTabHost.ts`
 *
 * ⚠️ 三处**刻意与 FGUI 原稿不同**（理由见 `LeaguePage.ts` 文件头），本文件当契约钉住：
 *   ① 按钮节点尺寸 = **底图原尺寸**（206×54 / 186×44），不是 FGUI 组件框 206×130 / 186×130
 *      ⇒ 点击区 = 可见底图，不留「看得见框、点不到」的空白热区；
 *   ② 两个「全面屏适配」helper（`组件_通用_全面屏适配` / `_延展`）**不移植**
 *      —— 屏幕适配由 Canvas/Widget 统一管；
 *   ③ 旗面 8 色取 FGUI `颜色` controller 的**默认页**（绿 `img_Qizhi_06`）。
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { LEAGUE_ART_ROOT } from '../assets/script/app/ArtPaths';
import { COMMON_SPRITE_TYPE } from '../assets/script/app/common/CommonArt';
import {
    LEAGUE_HALL_ART,
    LEAGUE_HUD_V2_ART,
    LEAGUE_MAIN_ART,
    leagueBannerArt,
    leagueBannerColorName,
    leagueSpriteType,
} from '../assets/script/app/league/LeagueArt';
import {
    LEAGUE_ENTRANCES,
    LEAGUE_ENTRANCE_RED_DOT,
    LEAGUE_ENTRANCE_RED_DOT_SOURCE,
    LEAGUE_INFO_NODES,
    LEAGUE_INFO_PLACEHOLDER,
    LeaguePosition,
    hasLeagueDiscountRedDot,
    hasLeagueDonateRedDot,
    landedLeagueEntrances,
    leagueEntranceByNode,
    pendingLeagueEntrances,
    resolveLeagueLeaderName,
} from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS } from '../assets/script/app/league/LeagueTexts';
import { assetExists, assetPath } from './helpers/asset-paths';

// ============================================================
// A. 判定口径（LeagueTable）
// ============================================================

test('A1 六个入口：节点名 / 老端 key / 文案 唯一且互不重复', () => {
    assert.equal(LEAGUE_ENTRANCES.length, 6, 'FGUI displayList 里就是 6 个入口');
    const nodes = LEAGUE_ENTRANCES.map((e) => e.node);
    const keys = LEAGUE_ENTRANCES.map((e) => e.key);
    assert.equal(new Set(nodes).size, 6, `节点名重复：${nodes.join(',')}`);
    assert.equal(new Set(keys).size, 6, `老端 key 重复：${keys.join(',')}`);
    assert.deepEqual(nodes, ['BtnHall', 'BtnShop', 'BtnSale', 'BtnTask', 'BtnFight', 'BtnDonate']);
});

test('A2 入口文案与新版建筑铭牌一致', () => {
    assert.deepEqual(LEAGUE_ENTRANCES.map((entry) => entry.label), [
        '大厅', '商店', '互助', '任务', '联盟对决', '捐献',
    ]);
});

test('A3 入口颜色：玩法标题 1 + 红 1 + 棕 3（复用）+ 蓝 1', () => {
    const colors = LEAGUE_ENTRANCES.map((e) => e.color);
    assert.deepEqual(colors, ['title', 'red', 'brown', 'brown', 'brown', 'blue']);
    const count = (c: string) => colors.filter((x) => x === c).length;
    assert.equal(count('brown'), 3, '「棕」被每日砍价 / 联盟任务 / 联合战线 三个入口复用');
});

test('A4 P6 后六入口**全部**落地：大厅 + 商店 + 砍价 + 任务 + 联合战线 + 捐献（无残留）', () => {
    assert.equal(landedLeagueEntrances().length, 6);
    assert.equal(pendingLeagueEntrances().length, 0);
    // 顺序 = `LEAGUE_ENTRANCES` 的声明序（= FGUI `displayList` 序），不是视觉位置序
    assert.deepEqual(
        landedLeagueEntrances().map((e) => e.node),
        ['BtnHall', 'BtnShop', 'BtnSale', 'BtnTask', 'BtnFight', 'BtnDonate'],
    );
    // P6 收口后**不再有**未落地入口 —— 六颗按钮点下去都必须开面板（或按来源表亮红点）
    assert.deepEqual(pendingLeagueEntrances().map((e) => e.node), []);
    // ⚠️ `landed:true` 必须在 `LeaguePage.onEntranceClick` 里有对应 `case`，
    //    否则会落到 `default` 的 `console.warn` + 提示「尚未开放」（半接线，界面上很难发现）。
    //    这条联动由 `league-hall.test.ts` 的 D2 按本表的 `landed` 集合**反查**守着。
    assert.deepEqual(
        landedLeagueEntrances().map((e) => e.key),
        [
            'LayerLeagueHall', 'LayerLeagueStore', 'LayerLeagueDiscount',
            'LayerLeagueTask', 'LayerLeagueNorthernExpedition', 'LayerLeagueDonate',
        ],
    );
});

test('A5 leagueEntranceByNode：查得到就返回同一条，查不到返 null（不抛）', () => {
    const hall = leagueEntranceByNode('BtnHall');
    assert.equal(hall, LEAGUE_ENTRANCES[0]);
    assert.equal(leagueEntranceByNode('NoSuchNode'), null);
    assert.equal(leagueEntranceByNode(''), null);
});

test('A6 信息条节点名与 prefab 里实际节点一致（这是页面类按名取节点的唯一契约）', () => {
    assert.deepEqual(LEAGUE_INFO_NODES, {
        banner: 'Banner',
        bannerFrame: 'Frame',
        bannerBase: 'Base',
        bannerColor: 'ColorIcon',
        name: 'LabName',
        level: 'LabLv',
        memberCount: 'LabUserCount',
        infoBg: 'InfoBg',
    });
});

test('A7 信息条使用新版等级文案（真值等 CmdUnion 数据落地）', () => {
    assert.deepEqual(LEAGUE_INFO_PLACEHOLDER, {
        name: '北伐中原',
        level: 'Lv.4',
        memberCount: '成员 26/46',
        leaderName: '盟主',
    });
});

test('A7b resolveLeagueLeaderName：优先取联盟 leaderName，再回退成员列表盟主，最后回退兜底文案', () => {
    assert.equal(
        resolveLeagueLeaderName({ leaderName: '苍穹盟主' }, [{ position: LeaguePosition.LEADER, name: '成员盟主' }], '盟主'),
        '苍穹盟主',
    );
    assert.equal(
        resolveLeagueLeaderName(
            { leaderName: '   ' },
            [
                { position: LeaguePosition.MEMBER, name: '普通成员' },
                { position: LeaguePosition.LEADER, name: '成员盟主' },
            ],
            '盟主',
        ),
        '成员盟主',
    );
    assert.equal(resolveLeagueLeaderName(null, [], '盟主'), '盟主');
});

test('A8 ⚠️ 入口红点来源表：六条全覆盖、四条有真判据（砍价 / 任务 / 联合战线 / 捐献），大厅 / 商店恒关', () => {
    // 节点下那颗红点的名字 = `ui/common/RedDot.prefab` 的根名（`LeaguePage` 靠 `getChildByName` 找）
    assert.equal(LEAGUE_ENTRANCE_RED_DOT, 'RedDot');
    // 表必须**全覆盖**六个 key（漏一个类型就不过；这里再钉一遍键序与值）
    const keys = LEAGUE_ENTRANCES.map((e) => e.key);
    assert.deepEqual(Object.keys(LEAGUE_ENTRANCE_RED_DOT_SOURCE), keys);
    for (const key of keys) {
        const src = LEAGUE_ENTRANCE_RED_DOT_SOURCE[key];
        assert.ok(
            src === 'none' || src === 'discount' || src === 'task' || src === 'north' || src === 'donate',
            `${key} 的红点来源取值非法：${src}`,
        );
    }
    // 大厅无 `com_rd`、商店两处调用点被注释 ⇒ 恒关；其余四条都有真判据。
    assert.equal(LEAGUE_ENTRANCE_RED_DOT_SOURCE.LayerLeagueDiscount, 'discount');
    assert.equal(LEAGUE_ENTRANCE_RED_DOT_SOURCE.LayerLeagueTask, 'task');
    // P6 新增：老端 `TabLeagueMain.updateRD()` 里的 `hasNorthernExpeditionRD()`（`btn_fight.com_rd`）
    assert.equal(LEAGUE_ENTRANCE_RED_DOT_SOURCE.LayerLeagueNorthernExpedition, 'north');
    // 老端 `TabLeagueMain.updateRD()` 的 `btn_jx.com_rd` = hasDonateRD()（广告捐献剩余次数 > 0）
    assert.equal(LEAGUE_ENTRANCE_RED_DOT_SOURCE.LayerLeagueDonate, 'donate');
    assert.deepEqual(
        keys.filter((k) => LEAGUE_ENTRANCE_RED_DOT_SOURCE[k] === 'discount'),
        ['LayerLeagueDiscount'],
    );
    assert.deepEqual(
        keys.filter((k) => LEAGUE_ENTRANCE_RED_DOT_SOURCE[k] === 'task'),
        ['LayerLeagueTask'],
    );
    assert.deepEqual(
        keys.filter((k) => LEAGUE_ENTRANCE_RED_DOT_SOURCE[k] === 'north'),
        ['LayerLeagueNorthernExpedition'],
    );
    assert.deepEqual(
        keys.filter((k) => LEAGUE_ENTRANCE_RED_DOT_SOURCE[k] === 'donate'),
        ['LayerLeagueDonate'],
    );
    // 恒关的两条：大厅 / 商店（`none`）
    assert.deepEqual(
        keys.filter((k) => LEAGUE_ENTRANCE_RED_DOT_SOURCE[k] === 'none'),
        ['LayerLeagueHall', 'LayerLeagueStore'],
    );
});

test('A8b hasLeagueDonateRedDot = 老端 hasDonateRD()（todayDonateAdvTimes < donateAdvCount）', () => {
    assert.equal(hasLeagueDonateRedDot(0, 1), true);
    assert.equal(hasLeagueDonateRedDot(0, 2), true);
    assert.equal(hasLeagueDonateRedDot(1, 2), true);
    assert.equal(hasLeagueDonateRedDot(2, 2), false);
    assert.equal(hasLeagueDonateRedDot(3, 2), false);
    // 未配置上限为 0 ⇒ 恒灭（与 Model.freeAvailable / 弹窗红点同一口径）
    assert.equal(hasLeagueDonateRedDot(0, 0), false);
});

test('A9 hasLeagueDiscountRedDot = 老端 hasDiscountRD()（todayBargainTimes < bargainBuyCount）', () => {
    // 还有次数 ⇒ 亮；用完 / 到顶 ⇒ 灭
    assert.equal(hasLeagueDiscountRedDot(0, 3), true);
    assert.equal(hasLeagueDiscountRedDot(2, 3), true);
    assert.equal(hasLeagueDiscountRedDot(3, 3), false);
    assert.equal(hasLeagueDiscountRedDot(4, 3), false);
    // 上限为 0（未配置 / 未入盟时取到 0）⇒ 恒灭，不会出现「0 < 非零上限」以外的恒亮
    assert.equal(hasLeagueDiscountRedDot(0, 0), false);
});

// ============================================================
// B. 美术口径（LeagueArt）
// ============================================================

test('B1 图目录与主页用图的图名（旧 FGUI 背景/信息板/帮助等已清退）', () => {
    assert.equal(LEAGUE_ART_ROOT, 'image/league');
    assert.equal(LEAGUE_MAIN_ART.bannerFrame, 'img_Qizhi_02');
    assert.equal(LEAGUE_MAIN_ART.bannerBase, 'icon_lm07');
    for (const legacy of ['bg', 'infoBg', 'help', 'btnRed', 'btnBrown', 'btnBlue', 'btnTitle']) {
        assert.equal(legacy in LEAGUE_MAIN_ART, false, `旧主页常量 ${legacy} 已移除`);
    }
    for (const art of [LEAGUE_MAIN_ART.bannerFrame, LEAGUE_MAIN_ART.bannerBase]) {
        assert.ok(existsSync(assetPath(`${LEAGUE_ART_ROOT}/${art}.png`)), `${art}.png 不在磁盘上`);
    }
});

test('B2 主页入口按钮旧底图已清退（禁用 Sprite 组件同步移除）', () => {
    const files = new Set(readdirSync(assetPath(LEAGUE_ART_ROOT)));
    for (const legacy of ['TY_btn17', 'TY_btn18', 'TY_btn19', 'title_btn']) {
        assert.ok(!files.has(`${legacy}.png`), `旧入口按钮图 ${legacy}.png 应已删除`);
        assert.ok(!files.has(`${legacy}.png.meta`), `旧入口按钮 meta ${legacy}.png.meta 应已删除`);
    }
});

test('B3 旗帜 8 色：图名顺序与颜色名顺序**不一致**（照 gearIcon 的 values 回查得到）', () => {
    assert.equal(LEAGUE_MAIN_ART.bannerColorCount, 8);
    assert.deepEqual(
        LEAGUE_MAIN_ART.bannerColors.map((c) => c.name),
        ['绿', '蓝', '紫', '红', '橙', '黄', '金', '青'],
    );
    assert.deepEqual(
        LEAGUE_MAIN_ART.bannerColors.map((c) => c.art),
        ['img_Qizhi_06', 'img_Qizhi_11', 'img_Qizhi_07', 'img_Qizhi_08', 'img_Qizhi_09', 'img_Qizhi_05', 'img_Qizhi_10', 'img_Qizhi_04'],
    );
    // 8 张图名必须互不相同（重复 = 两个颜色长得一样）
    assert.equal(new Set(LEAGUE_MAIN_ART.bannerColors.map((c) => c.art)).size, 8);
    // 绿排第 0、图名是 06（不是 01）—— 「按直觉排」的典型陷阱
    assert.equal(LEAGUE_MAIN_ART.bannerColors[0]!.art, 'img_Qizhi_06');
});

test('B4 默认色 = 第 1 页（绿），与 prefab 里 ColorIcon 的静态图一致', () => {
    assert.equal(LEAGUE_MAIN_ART.bannerDefaultColor, 0);
    assert.equal(leagueBannerArt(LEAGUE_MAIN_ART.bannerDefaultColor), 'img_Qizhi_06');
});

test('B5 leagueBannerArt / leagueBannerColorName 越界**就地夹取**（服务端下发裸数字，别把界面打崩）', () => {
    assert.equal(leagueBannerArt(-999), 'img_Qizhi_06');
    assert.equal(leagueBannerArt(999), 'img_Qizhi_04');
    assert.equal(leagueBannerColorName(-1), '绿');
    assert.equal(leagueBannerColorName(99), '青');
    // 非有限数 / 小数
    assert.equal(leagueBannerArt(Number.NaN), 'img_Qizhi_06');
    // 非有限数（Infinity）**不夹到最大色**，而是回落到第 1 页 —— 那不是「越界的整数」，是垃圾输入
    assert.equal(leagueBannerArt(Number.POSITIVE_INFINITY), 'img_Qizhi_06');
    assert.equal(leagueBannerArt(Number.NEGATIVE_INFINITY), 'img_Qizhi_06');
    assert.equal(leagueBannerArt(3.9), 'img_Qizhi_08');
});

test('B6 主页用到的图**都不是九宫格**（FGUI 里没标 scale="9grid"）', () => {
    // ⚠️ P2 起 `LEAGUE_ART_SLICED` **不再为空**（大厅的 6 张大底板/底框/底栏需要九宫格），
    //    所以这里不能再断言「集合为空」，改成「主页这批图一张都不许进集合」——
    //    守卫的意图（主页的图在 FGUI 里都没标 9grid）原样保留。
    const homeArts = [
        LEAGUE_MAIN_ART.bannerFrame, LEAGUE_MAIN_ART.bannerBase,
        ...LEAGUE_MAIN_ART.bannerColors.map((c) => c.art),
    ];
    for (const art of homeArts) {
        assert.equal(leagueSpriteType(art), COMMON_SPRITE_TYPE.SIMPLE, `${art} 应为 SIMPLE`);
        assert.ok(!LEAGUE_HALL_ART.sliced.has(art), `${art} 是主页用图，不该被加进九宫格集`);
    }
    assert.equal(leagueSpriteType('不存在的图'), COMMON_SPRITE_TYPE.SIMPLE, '认不出的一律 SIMPLE，别猜九宫格');
    assert.equal(COMMON_SPRITE_TYPE.SIMPLE, 0);
    assert.equal(COMMON_SPRITE_TYPE.SLICED, 1);
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

/** 编辑器压缩 uuid：前 5 个 hex 原样 + 其余 27 个 hex 每 3 个编 2 个 base64 字符 = 23 位。 */
function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[value >> 6] + KEYS[value & 63];
    }
    return out;
}

function scriptCid(tsPath: string): string {
    const meta = JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string };
    return compressUuid(meta.uuid);
}

const LEAGUE_PREFAB = assetPath('ui/League/League.prefab');
const LEAGUE_PAGE_TS = 'assets/script/app/league/LeaguePage.ts';
const UI_2D = 33554432;

type Entry = Record<string, unknown>;
const prefab: Entry[] = JSON.parse(readFileSync(LEAGUE_PREFAB, 'utf8')) as Entry[];
const at = (ref: unknown): Entry | null =>
    ref && typeof ref === 'object' && '__id__' in (ref as Entry) ? prefab[(ref as { __id__: number }).__id__]! : null;

const nodes = prefab.filter((e) => e && e.__type__ === 'cc.Node');
const rootNode = nodes[0]!;

/**
 * 嵌套 prefab 实例的**壳节点**。
 *
 * 盘上这种节点只有 `_parent` / `_prefab` 两个字段：`_name` / `_lpos` / `_lscale` / `_layer` / `_active`
 * 全落在 `cc.PrefabInstance.propertyOverrides` 里（或随源 prefab）⇒ 不能按普通节点去查 `_layer`。
 */
const instanceShells = new Set<Entry>(
    prefab
        .filter((e) => e && e.__type__ === 'cc.PrefabInfo'
            && (e.asset as { __uuid__?: string } | undefined)?.__uuid__)
        .map((info) => at(info.root)!),
);

/** 场景、篝火骨骼待机层、建筑入口、HUD v2 信息牌、公共资源栏和聊天条的渲染序。 */
const RENDER_ORDER = [
    'Bg', 'CampfireCrew', 'BtnHall', 'BtnShop', 'BtnSale', 'BtnTask', 'BtnFight', 'BtnDonate',
    'AllianceTopLeftHud', undefined, 'ChatBar',
];

/** 反解每个节点的「画布像素左上角」（画布 720×1280，根中心 = (360,640)，y 向下同 FGUI）。 */
function solveCanvasRects(): Map<string, { left: number; top: number; w: number; h: number }> {
    const out = new Map<string, { left: number; top: number; w: number; h: number }>();
    const walk = (node: Entry, parentCx: number, parentCy: number): void => {
        const pos = (node._lpos ?? { x: 0, y: 0 }) as { x: number; y: number };
        const comps = ((node._components ?? []) as unknown[]).map(at);
        const uit = comps.find((c) => c?.__type__ === 'cc.UITransform');
        const size = (uit?._contentSize ?? { width: 0, height: 0 }) as { width: number; height: number };
        const anchor = (uit?._anchorPoint ?? { x: 0.5, y: 0.5 }) as { x: number; y: number };
        const cx = parentCx + pos.x;
        const cy = parentCy + pos.y;
        out.set(node._name as string, {
            left: 360 + cx - anchor.x * size.width,
            top: 640 - cy - (1 - anchor.y) * size.height,
            w: size.width,
            h: size.height,
        });
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (c) walk(c, cx, cy);
        }
    };
    walk(rootNode, 0, 0);
    return out;
}
const rects = solveCanvasRects();

test('C1 根节点是第一个 cc.Node、cc.Prefab.data 指向它、且 prefab 存在', () => {
    assert.ok(existsSync(LEAGUE_PREFAB), `prefab 不存在：${LEAGUE_PREFAB}`);
    assert.ok(existsSync(`${LEAGUE_PREFAB}.meta`), '缺 League.prefab.meta（不会被编辑器导入）');
    const data = (prefab[0] as { data: { __id__: number } }).data;
    assert.equal(data.__id__, prefab.findIndex((e) => e && e.__type__ === 'cc.Node'));
    assert.equal(rootNode._name, 'League');
    assert.equal(rootNode._parent, null, '根节点没有父节点');
});

test('C2 ⚠️ 所有节点 _layer 都是 UI_2D（落 DEFAULT 会让整棵子树不渲染，且不报错）', () => {
    // 嵌套实例（六个入口红点）的壳节点盘上**没有 `_layer`** —— 层级随源 prefab
    // ⇒ 只查真正序列化在本文件里的节点，否则会把 `undefined` 误判成「层落错」。
    const layers = new Set(nodes.filter((n) => !instanceShells.has(n)).map((n) => n._layer));
    assert.deepEqual([...layers], [UI_2D], `出现非 UI_2D 的 layer：${[...layers].join(', ')}（MCP create-node 默认给 1<<30 = DEFAULT）`);
});

test('C3 场景图与篝火骨骼在底层，HUD 信息牌与聊天在建筑入口之上', () => {
    const order = ((rootNode._children ?? []) as unknown[]).map((c) => at(c)!._name);
    assert.deepEqual(order, RENDER_ORDER);
    assert.ok(order.indexOf('Bg') < order.indexOf('CampfireCrew'));
    assert.ok(order.indexOf('BtnDonate') < order.indexOf('AllianceTopLeftHud'));
    assert.equal(nodes.length, 54, '含篝火待机骨骼、HUD v2、六块铭牌、资源栏和聊天条');
});

test('league › C4 场景铺满导航以上区域，建筑热区对应参考场景位置', () => {
    const rootWidget = ((rootNode._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Widget');
    assert.equal(rootWidget?._alignFlags, 45);
    assert.equal(rootWidget?._bottom, 152);
    assert.deepEqual(rects.get('Bg'), { left: 0, top: 0, w: 720, h: 1128 });
    // 原图尺寸 756 × 1212，各建筑区域分别按场景宽高映射。
    const buildings: readonly [string, number, number, number, number][] = [
        ['BtnHall', 16, 158, 422, 337],
        ['BtnShop', 18, 494, 250, 218],
        ['BtnSale', 8, 784, 284, 250],
        ['BtnTask', 546, 552, 196, 296],
        ['BtnFight', 446, 290, 310, 262],
        ['BtnDonate', 262, 506, 252, 324],
    ];
    for (const [name, left, top, w, h] of buildings) {
        const rect = rects.get(name)!;
        assert.ok(Math.abs(rect.left - left * 720 / 756) < 0.5, name);
        assert.ok(Math.abs(rect.top - top * 1128 / 1212) < 0.5, name);
        assert.ok(Math.abs(rect.w - w * 720 / 756) < 0.5, name);
        assert.ok(Math.abs(rect.h - h * 1128 / 1212) < 0.5, name);
        const node = nodes.find((n) => n._name === name)!;
        const widget = ((node._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Widget');
        assert.equal(widget?._isAbsLeft, false);
        assert.equal(widget?._isAbsTop, false);
    }
    assert.ok(rects.get('LabName')!.top < 100);
    assert.ok(rects.get('ChatBar')!.top + rects.get('ChatBar')!.h <= 1128);
});

test('C4b 每座建筑使用独立铭牌图片，原文案隐藏，热区覆盖铭牌', () => {
    const expected = [
        ['BtnHall', LEAGUE_HALL_ART.labelHq],
        ['BtnShop', LEAGUE_HALL_ART.labelShop],
        ['BtnSale', LEAGUE_HALL_ART.labelHelp],
        ['BtnTask', LEAGUE_HALL_ART.labelQuest],
        ['BtnFight', LEAGUE_HALL_ART.labelDuel],
        ['BtnDonate', LEAGUE_HALL_ART.labelDonate],
    ];
    for (const [name, art] of expected) {
        const button = nodes.find((n) => n._name === name)!;
        const kids = ((button._children ?? []) as unknown[]).map(at);
        const label = kids.find((n) => n?._name === 'Label');
        assert.equal(label?._active, false);
        const sign = kids.find((n) => n?._name === 'Sign')!;
        assert.equal(sign._active, true);
        const sprite = (sign._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Sprite');
        const uuid = JSON.parse(readFileSync(assetPath(`${LEAGUE_ART_ROOT}/${art}.png.meta`), 'utf8')).uuid;
        assert.equal((sprite?._spriteFrame as { __uuid__: string }).__uuid__, `${uuid}@f9941`);
        const size = (sign._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.UITransform')!._contentSize as { width: number; height: number };
        const pos = sign._lpos as { x: number; y: number };
        const hitbox = rects.get(name)!;
        assert.ok(Math.abs(pos.x) + size.width / 2 <= hitbox.w / 2 + 1);
        assert.ok(Math.abs(pos.y) + size.height / 2 <= hitbox.h / 2 + 1);
    }
});

test('C5 顶部 HUD v2 使用增量切图与创建联盟垂挂旗帜', () => {
    const expectFrame = (nodeName: string, art: string, expectedType: number): void => {
        const node = nodes.find((n) => n._name === nodeName)!;
        assert.ok(node, `缺少节点 ${nodeName}`);
        assert.equal(node._active, true, `${nodeName} 应默认显示`);
        const sprite = (node._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Sprite');
        const uuid = JSON.parse(readFileSync(assetPath(`${LEAGUE_ART_ROOT}/${art}.png.meta`), 'utf8')).uuid;
        assert.equal((sprite?._spriteFrame as { __uuid__: string }).__uuid__, `${uuid}@f9941`, nodeName);
        assert.equal(sprite?._type, expectedType, `${nodeName} 的 Sprite._type`);
    };
    expectFrame('InfoBg', LEAGUE_HUD_V2_ART.nameplate, COMMON_SPRITE_TYPE.SLICED);
    expectFrame('LevelBadge', LEAGUE_HUD_V2_ART.levelBadge, COMMON_SPRITE_TYPE.SLICED);
    expectFrame('MemberStrip', LEAGUE_HUD_V2_ART.memberStrip, COMMON_SPRITE_TYPE.SLICED);
    expectFrame('IconMember', LEAGUE_HUD_V2_ART.memberIcon, COMMON_SPRITE_TYPE.SIMPLE);
    expectFrame('Banner', LEAGUE_HUD_V2_ART.defaultFlag, COMMON_SPRITE_TYPE.SIMPLE);
    expectFrame('BtnHelp', LEAGUE_HUD_V2_ART.helpScroll, COMMON_SPRITE_TYPE.SIMPLE);
});

test('C5b 右下角篝火区放置 4 名 Spine 待机骨骼，盟主主角挂名牌', () => {
    const crew = nodes.find((n) => n._name === 'CampfireCrew')!;
    assert.ok(crew, '缺少 CampfireCrew 容器');
    const slotNames = ((crew._children ?? []) as unknown[]).map((c) => at(c)!._name);
    assert.deepEqual(slotNames, ['UnitCactus', 'LeaderHero', 'UnitGuard', 'UnitCorn']);
    for (const slotName of slotNames) {
        const slot = nodes.find((n) => n._name === slotName)!;
        const spineNode = ((slot._children ?? []) as unknown[]).map(at).find((c) => c?._name === 'Spine')!;
        assert.ok(spineNode, `${slotName} 缺少 Spine 子节点`);
        const skel = (spineNode._components as unknown[]).map(at).find((c) => c?.__type__ === 'sp.Skeleton')!;
        assert.ok(skel, `${slotName}/Spine 缺少 sp.Skeleton`);
        assert.equal(skel.defaultAnimation, 'idle', `${slotName} 应播放 idle 待机动画`);
        assert.equal(skel.loop, true, `${slotName} 待机应循环`);
        assert.ok((skel._skeletonData as { __uuid__?: string })?.__uuid__, `${slotName} 缺少 skeletonData`);
    }
});

test('C6 ⚠️ 每个脚本组件的 __type__ 必须能从 .ts.meta 反解（防 cid 抄错成 MissingScript）', () => {
    const expected = new Map<string, string>([
        [scriptCid(LEAGUE_PAGE_TS), 'LeaguePage'],
    ]);
    const used = new Set(
        prefab
            .filter((e) => e && typeof e.__type__ === 'string' && !/^(cc\.|sp\.|CC)/.test(e.__type__ as string))
            .map((e) => e.__type__ as string),
    );
    assert.equal(used.size, 1, `prefab 里应只有 LeaguePage 一个脚本组件，实得：${[...used].join(', ')}`);
    for (const cid of used) {
        assert.equal(cid.length, 23, `cid 长度必须 23 位：${cid}`);
        assert.ok(expected.has(cid), `未知 cid（抄错 / 编辑器没编译）：${cid}`);
    }
});

test('C7 LeaguePage 的必填属性、垂挂旗面、聊天与盟主名牌均连接', () => {
    const cid = scriptCid(LEAGUE_PAGE_TS);
    const comp = prefab.find((e) => e.__type__ === cid);
    assert.ok(comp, 'LeaguePage 组件没挂在 prefab 上');
    assert.equal((comp!.node as { __id__: number }).__id__, prefab.indexOf(rootNode), '脚本必须挂在根节点');

    const EXPECT: readonly [string, string][] = [
        ['banner', 'AllianceTopLeftHud'],
        ['bannerColor', 'Banner'],
        ['nameLabel', 'LabName'],
        ['levelLabel', 'LabLv'],
        ['memberLabel', 'LabUserCount'],
        ['helpButton', 'BtnHelp'],
        ['chatButton', 'ChatBar'],
        ['leaderNameLabel', 'Label'],
    ];
    assert.equal(comp!.bannerFrame, null);
    for (const [prop, hostName] of EXPECT) {
        const target = at(comp![prop]);
        assert.ok(target, `${prop} 没绑`);
        // Sprite / Label 引用指向**组件**，Node 引用指向**节点**
        const host = target!.__type__ === 'cc.Node' ? target! : at(target!.node);
        assert.ok(host, `${prop} 的引用解不出宿主节点`);
        assert.equal(host!._name, hostName, `${prop} 应绑到 ${hostName}`);
    }
});

test('C8 Sprite 口径：全部 sizeMode=CUSTOM(0) / _isTrimmedMode=false，九宫格与 HUD v2 集合一致', () => {
    const slicedUuids = new Set(
        [...LEAGUE_HUD_V2_ART.sliced].map((art) => {
            const uuid = JSON.parse(readFileSync(assetPath(`${LEAGUE_ART_ROOT}/${art}.png.meta`), 'utf8')).uuid;
            return `${uuid}@f9941`;
        }),
    );
    let seen = 0;
    for (const node of nodes) {
        const comps = ((node._components ?? []) as unknown[]).map(at);
        const sprite = comps.find((c) => c?.__type__ === 'cc.Sprite');
        if (!sprite) continue;
        seen += 1;
        assert.equal(sprite._sizeMode, 0, `${node._name} 的 sizeMode 必须是 CUSTOM(0)，否则 contentSize 被回写`);
        assert.equal(sprite._isTrimmedMode, false);
        const sf = sprite._spriteFrame as { __uuid__?: string } | null;
        assert.ok(sf && sf.__uuid__, `${node._name} 没有 spriteFrame`);
        assert.ok(String(sf!.__uuid__).endsWith('@f9941'), `${node._name} 的 spriteFrame 必须带 @f9941 子资源后缀`);
        const expectedType = slicedUuids.has(sf!.__uuid__!) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
        assert.equal(sprite._type, expectedType, `${node._name} 的 _type 与九宫格口径不符`);
    }
    assert.equal(seen, 17, '旧 6 个入口禁用的 Sprite 组件已随旧图清理移除；余下场景、篝火名牌底、建筑铭牌、HUD v2 切图和聊天背景');
});

test('C9 动态信息、篝火名牌和聊天文案可缩字且有描边', () => {
    const visibleLabels = nodes.filter((node) => node._active
        && (node._components as unknown[] | undefined)?.some((r) => at(r)?.__type__ === 'cc.Label'));
    assert.equal(visibleLabels.length, 7);
    for (const node of visibleLabels) {
        const label = (node._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Label')!;
        assert.equal(label._overflow, 2);
        assert.equal(label._enableWrapText, false);
        assert.equal(label._verticalAlign, 1);
        assert.equal(label._enableOutline, true);
    }
});

test('C9b ⚠️ 描边走 Label **内建** `enableOutline`，不用已废弃的 `cc.LabelOutline` 组件', () => {
    // 3.8 的 `cc.LabelOutline` 是空壳：写它属性既不落盘也不生效、且不报错。
    // 项目既有 prefab（Friend / Gift / MainRoot）里该组件计数恒为 0。
    const outlineComps = prefab.filter((e) => e?.__type__ === 'cc.LabelOutline');
    assert.equal(outlineComps.length, 0, 'League.prefab 里不应有 cc.LabelOutline（已废弃）');
    for (const other of [assetPath('ui/Friend/Friend.prefab'), assetPath('ui/Gift/Gift.prefab')]) {
        const raw = readFileSync(other, 'utf8');
        assert.ok(!raw.includes('cc.LabelOutline'), `${other} 也该没有 cc.LabelOutline`);
        assert.ok(raw.includes('"_enableOutline": true'), `${other} 用 Label 内建描边`);
    }
});

test('C10 六个建筑、帮助和聊天均为 Button，使用 NONE 过渡', () => {
    for (const name of ['BtnHall', 'BtnShop', 'BtnSale', 'BtnTask', 'BtnFight', 'BtnDonate', 'BtnHelp', 'ChatBar']) {
        const node = nodes.find((n) => n._name === name)!;
        const button = (node._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Button');
        assert.ok(button, name);
        assert.equal(button!._transition, 0);
        assert.equal(button!._target, null);
    }
});

test('C11 ⚠️ 六个入口按钮下各一颗共用红点实例：名字 / 位置 / 盘上恒 `_active=false`', () => {
    const infos = prefab.filter((e) => e?.__type__ === 'cc.PrefabInfo'
        && (e.asset as { __uuid__?: string } | undefined)?.__uuid__ === '1ac30828-4947-4428-a114-b89c4e7d6494');
    assert.equal(infos.length, 6, '六个入口各一颗红点实例');
    for (const host of LEAGUE_ENTRANCES.map((entry) => entry.node)) {
        const hostNode = nodes.find((n) => n._name === host)!;
        assert.ok(hostNode, `找不到入口按钮 ${host}`);
        const kids = ((hostNode._children ?? []) as unknown[]).map(at);
        const shell = kids.find((c) => {
            const inst = at(at(c!._prefab)?.instance);
            // `propertyOverrides` 是 `{__id__}` 引用数组 ⇒ 必须逐条 `at()`
            const overs = (inst?.propertyOverrides ?? []) as unknown[];
            return overs.map(at).some((ov) => (ov?.propertyPath as unknown[])?.[0] === '_name' && ov!.value === 'RedDot');
        });
        assert.ok(shell, `${host} 下没有名为 RedDot 的嵌套实例`);
        const inst = at(at(shell!._prefab)!.instance)!;
        const ovOf = (k: string): unknown =>
            (inst.propertyOverrides as unknown[])
                .map(at).find((ov) => (ov?.propertyPath as unknown[])?.[0] === k)?.value;
        // ⚠️ `asset` 是**内联对象** `{__uuid__, __expectedType__}`，不是 `{__id__}` 引用
        // ⇒ 不能过 `at()`（会返 null）
        assert.equal((at(shell!._prefab)!.asset as { __uuid__: string }).__uuid__,
            '1ac30828-4947-4428-a114-b89c4e7d6494', `${host}/RedDot 应指向共用 RedDot.prefab`);
        const pos = ovOf('_lpos') as { x: number; y: number };
        const sign = kids.find((n) => n?._name === 'Sign')!;
        const signPos = sign._lpos as { x: number; y: number };
        const signSize = (sign._components as unknown[]).map(at).find((c) => c?.__type__ === 'cc.UITransform')!._contentSize as { width: number; height: number };
        assert.ok(Math.abs(pos.x - (signPos.x + signSize.width / 2 - 7)) < 0.5);
        assert.ok(Math.abs(pos.y - (signPos.y + signSize.height / 2 - 7)) < 0.5);
        // 源 prefab 的根是 `_active: true` ⇒ 不显式写 false 的话六个入口会默认全亮
        assert.equal(ovOf('_active'), false, `${host}/RedDot 盘上必须 _active=false`);
        assert.deepEqual([...(inst.mountedChildren as unknown[])], [], '不许把红点子树内联进来（onLoad 会崩）');
    }
});

// ============================================================
// D. 入口接线
// ============================================================

const leaguePrefabUuid = (JSON.parse(readFileSync(`${LEAGUE_PREFAB}.meta`, 'utf8')) as { uuid: string }).uuid;

/**
 * P3 起 `alliancePage` 指向的是**容器页** `LeagueTab`，不是大厅 `League`。
 *
 * 理由：联盟入口要先按「入没入盟」二选一（未入盟 ⇒ `LeagueJoin`），而 `MainTabHost`
 * 一个 tab 只能吃一个 `Prefab` ⇒ 由 `LeagueTabPage` 当壳、运行时再整页替换。
 * 容器页自己的 `joinedPage` / `joinPage` 两个绑定由 `league-join-create.test.ts` 的 E 段守。
 */
const leagueTabPrefabUuid = (JSON.parse(readFileSync(assetPath('ui/League/LeagueTab.prefab.meta'), 'utf8')) as { uuid: string }).uuid;

test('D1 LeaguePage.prefabPath 大小写正确，且磁盘上有这个 prefab', () => {
    const code = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    assert.ok(code.includes("static prefabPath = 'ui/League/League'"), "prefabPath 必须是 'ui/League/League'");
    assert.ok(code.includes('extends Component'), 'tab 页是 Component，不是 PopupBase');
    // 真机 zip 内路径大小写敏感：目录名是 `League`（L 大写）
    assert.ok(assetExists('ui/League/League.prefab'));
    assert.ok(assetExists('ui/League.meta'), '目录 meta 缺失');
});

test("D2 联盟页签在 MainTabModel 中处于锁定状态", () => {
    assert.equal(isMainTabLocked(MainTab.Alliance), true);
    assert.deepEqual(mainTabTarget(MainTab.Alliance), { kind: 'locked' });
});

test("D3 角色和领地路由资源存在，联盟指向容器而非大厅", () => {
    for (const tab of [MainTab.Role, MainTab.Territory]) {
        const target = mainTabTarget(tab); assert.ok(target && target.kind === 'page');
        assert.ok(assetExists(target.path + '.prefab'), target.path);
    }
    const leaguePath = 'ui/League/LeagueTab';
    assert.ok(assetExists(leaguePath + '.prefab'), leaguePath);
    const uuid = JSON.parse(readFileSync(assetPath(leaguePath + '.prefab.meta'), 'utf8')).uuid;
    assert.equal(uuid, leagueTabPrefabUuid);
    assert.notEqual(uuid, leaguePrefabUuid);
});

test('D4 LeaguePage 的 onLoad 真的接了入口 / 信息条 / 旗面（源码文本层守一遍）', () => {
    const code = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    // ⚠️ P2 起签名是 `applyInfoTexts(union)`（要按快照渲染信息条）⇒ 这里只钉「调过」，
    //    不带括号，免得签名再变时又误报。
    for (const call of ['this.bindEntrances()', 'this.applyInfoTexts(', 'this.applyBannerColor(']) {
        assert.ok(code.includes(call), `onLoad 里应调用 ${call}`);
    }
    // 未落地的入口必须走「提示未开放」，不许静默吞掉
    assert.ok(code.includes('LEAGUE_TEXTS.tip.notOpen'), '未落地入口必须提示，不许静默');
    assert.ok(code.includes('landed'), '必须按 entrance.landed 分流');
});

test('D5 ⚠️ LeaguePage 入口红点接线：收集 / 判据来源表 / setRedDot（源码文本层守一遍）', () => {
    const code = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    // 收集：六个入口按钮下按名取红点节点
    assert.ok(code.includes("getChildByName(LEAGUE_ENTRANCE_RED_DOT)"), '必须在入口按钮下按名找红点节点');
    assert.ok(code.includes('this.entranceRedDots.set('), '必须把找到的红点节点收进 Map');
    // 判据：只认来源表里标了真判据的那几档（别退化成「有判据就全亮」）。
    // P5 起来源多了 `'task'` ⇒ 判定收敛进 `leagueEntranceRedDotOn(source, dots)` 纯函数，
    // 这里改为钉「applyEntranceRedDots 确实过那张表 + 那个映射函数」。
    assert.ok(code.includes('leagueEntranceRedDotOn(LEAGUE_ENTRANCE_RED_DOT_SOURCE[entrance.key]'), '必须按来源表判定');
    assert.ok(/function leagueEntranceRedDotOn\([\s\S]{0,400}case LeagueEntranceRedDotSource\.Task: return dots\.task;/.test(code),
        'leagueEntranceRedDotOn 必须认 task 来源（P5 联盟任务入口红点）');
    assert.ok(/case LeagueEntranceRedDotSource\.Donate: return dots\.donate;/.test(code),
        'leagueEntranceRedDotOn 必须认 donate 来源（联盟捐赠入口红点 = hasDonateRD）');
    // ⚠️ 必须走 `RedDot.setRedDot()`：`RedDot.onLoad` 会把 icon/spine/title 三个子节点压成 inactive，
    //    只写 `node.active` 会得到「根开着、子全关」⇒ 什么都看不见
    // 从**方法定义**（lastIndexOf，避开 refresh() 里的调用点）往后切
    const defAt = code.lastIndexOf('applyEntranceRedDots(');
    const apply = code.slice(defAt, defAt + 900);
    assert.ok(apply.includes('getComponent(RedDot)'), 'applyEntranceRedDots 里要取 RedDot 组件');
    assert.ok(apply.includes('setRedDot('), '必须用 setRedDot 而不是只翻 node.active');
    // refresh 必须一次性把「信息条 + 入口红点」取回来（共用同一个 revision）
    assert.ok(code.includes('this.repository.loadLeagueEntryRedDots()'), 'refresh 必须取入口红点');
    assert.ok(/Promise\.all\(\[[\s\S]{0,200}loadLeagueEntryRedDots\(\)/.test(code), '信息条与红点应 Promise.all 并发取');
});

test('D6 LeaguePage 入口分发：五个已落地面板各开一个 + default 兜底提示', () => {
    const code = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    assert.ok(code.includes('switch (entrance.key)'), '入口分发应是 switch(entrance.key)');
    const PANELS: readonly [string, string][] = [
        ['LayerLeagueHall', 'LeagueHallPage'],
        ['LayerLeagueStore', 'LeagueStorePage'],
        ['LayerLeagueDiscount', 'LeagueDiscountPage'],
        ['LayerLeagueDonate', 'LeagueDonatePage'],
        ['LayerLeagueTask', 'LeagueTaskPage'],
    ];
    for (const [key, cls] of PANELS) {
        assert.ok(code.includes(`case LeagueEntranceKey.${key}:`), `缺 case '${key}':`);
        assert.ok(new RegExp(`case LeagueEntranceKey\\.${key}:[\\s\\S]{0,200}void ${cls}\\.open\\(`).test(code),
            `${key} 应分发到 ${cls}.open(`);
        assert.ok(new RegExp(`import[\\s\\S]{0,80}\\b${cls}\\b`).test(code), `缺 ${cls} 的 import`);
    }
    // 未落地那一条（联合战线 P6）必须落到 default 的「未开放」提示
    // （default 到提示之间隔着两行注释 + 一条 console.warn，故窗口放宽到 600 字）
    assert.ok(/default:[\s\S]{0,600}LEAGUE_TEXTS\.tip\.notOpen/.test(code), 'default 分支必须提示未开放');
});

test('D7 LeagueRepository.loadLeagueEntryRedDots：接口 + 实现都在，且带「已入盟」这道闸', () => {
    const code = readFileSync('assets/script/app/league/LeagueRepository.ts', 'utf8');
    // 接口声明
    assert.ok(code.includes('loadLeagueEntryRedDots(): Promise<ILeagueEntryRedDots>'), '接口缺 loadLeagueEntryRedDots');
    // 实现：只读 gameConfig + CmdRoleUnion，**不**走 loadIconTables（避免白花图帧预载）
    const impl = code.slice(code.indexOf('async loadLeagueEntryRedDots('));
    const body = impl.slice(0, impl.indexOf('\n    }') + 6);
    assert.ok(!body.includes('loadIconTables('), '入口红点不能触发图帧预载（那是列表页的开销）');
    assert.ok(body.includes('parseLeagueP4Config('), '实现没读 gameConfig？');
    assert.ok(body.includes('this.myUnionId()'), '实现没读「我」的 unionId？');
    assert.ok(/const joined = .*unionId.*!==\s*'0'/.test(body), '缺「已入盟」这道闸（老端 RDLeague 第一句就 return 0）');
    assert.ok(body.includes('hasLeagueDiscountRedDot('), '判据应复用 LeagueTable.hasLeagueDiscountRedDot');
    assert.ok(body.includes('hasLeagueDonateRedDot('), '捐献入口红点应复用 LeagueTable.hasLeagueDonateRedDot（老端 hasDonateRD）');
    assert.ok(/donate:\s*joined[\s\S]{0,160}hasLeagueDonateRedDot\(countOf\(roleUnion\?\.todayDonateAdvTimes\),\s*config\.donateAdvCount\)/.test(body),
        '捐献入口红点也要带「已入盟」闸 + 读 todayDonateAdvTimes');
});

// ============================================================
// E. 文案表
// ============================================================

test('E1 文案常量（页面类里不出现中文字面量）', () => {
    assert.equal(LEAGUE_TEXTS.tip.notOpen, '该功能尚未开放，敬请期待');
    assert.equal(LEAGUE_TEXTS.tip.loading, '联盟数据加载中，请稍候');
    const page = readFileSync(LEAGUE_PAGE_TS, 'utf8');
    // 页面类里不允许出现这两条中文（必须从 LeagueTexts 取）
    assert.ok(!page.includes('该功能尚未开放'), '页面类里不要写死提示文案');
    assert.ok(!page.includes('联盟数据加载中'), '页面类里不要写死提示文案');
});
