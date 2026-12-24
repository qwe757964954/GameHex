/**
 * 「联盟 · 大厅」母面板（2026-12-23 改版：新效果图 UI）的回归网。
 *
 * 分四段，各守一件事：
 *
 *   A. **文案口径**（`LeagueTexts` 的大厅段）—— 三个页签名、详情表头三列、
 *      占位串、`ID:`/`微信号：`/`Lv.`/`公告：` 等前缀。
 *   B. **美术口径**（`LeagueArt` 的大厅段）—— 老 `LEAGUE_HALL_ART` 兼容常量仍在；
 *      新 `LEAGUE_HALL_V2_ART` 的 `alliance_hall_*` 切片全部落盘；
 *      九宫格集合（老集合 18 张）不变；新切片全部 SIMPLE。
 *   C. **prefab 结构 + 几何**（`ui/League/LeagueHall.prefab`）—— 脚本 cid 必须能从
 *      `.ts.meta` 反解；所有节点 `_layer` 必须 UI_2D；顶层序 = 渲染序；
 *      **面板只画面板本体（透明外层）**：背景 / 顶部 HUD / 底部七格由底层 League 页透出；
 *      信息卡只在「详情」页签内（`TabDetail/InfoCard`）；旗帜 `Banner/ColorIcon` 不写死帧，
 *      由 `applyBannerColor` 按创建联盟 8 面旗运行时加载。
 *   D. **入口接线 + 页面逻辑**（源码文本）。
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

import { LEAGUE_ART_ROOT } from '../assets/script/app/ArtPaths';
import { COMMON_SPRITE_TYPE } from '../assets/script/app/common/CommonArt';
import { LEAGUE_HALL_ART, LEAGUE_HALL_V2_ART, leagueSpriteType } from '../assets/script/app/league/LeagueArt';
import { LEAGUE_ENTRANCES, landedLeagueEntrances, leagueEntranceByNode } from '../assets/script/app/league/LeagueTable';
import { LEAGUE_TEXTS } from '../assets/script/app/league/LeagueTexts';
import { BUNDLE_ROOTS, assetPath } from './helpers/asset-paths';

// ============================================================
// A. 文案口径（LeagueTexts 大厅段）
// ============================================================

test('A1 三个页签文案 = 详情 / 动态 / 全服联盟', () => {
    assert.deepEqual([...LEAGUE_TEXTS.hall.tabs], ['详情', '动态', '全服联盟']);
    assert.equal(LEAGUE_TEXTS.hall.tabs.length, 3, '页签数 = 3');
    assert.equal(new Set(LEAGUE_TEXTS.hall.tabs).size, 3);
});

test('A2 文案常量（页面类里不出现中文字面量）', () => {
    assert.equal(LEAGUE_TEXTS.hall.defaultNotice, '暂无公告');
    assert.equal(LEAGUE_TEXTS.hall.lvSuffix, '级');
    assert.equal(LEAGUE_TEXTS.hall.lvPrefix, 'Lv.');
    assert.equal(LEAGUE_TEXTS.hall.idPrefix, 'ID:');
    // ⚠️ 冒号必须是**全角** U+FF1A
    assert.equal(LEAGUE_TEXTS.hall.wxPrefix, '微信号：');
    assert.equal(LEAGUE_TEXTS.hall.wxPrefix.codePointAt(3), 0xff1a, '第 4 个字符必须是全角冒号 U+FF1A');
    assert.equal(LEAGUE_TEXTS.hall.noticePrefix, '公告：');
    assert.equal(LEAGUE_TEXTS.hall.powerPrefix, '战力 ');
    assert.equal(LEAGUE_TEXTS.hall.mgrLabel, '管理');
    assert.equal(LEAGUE_TEXTS.hall.searchPrompt, '点击输入ID');
    assert.deepEqual({ ...LEAGUE_TEXTS.hall.logTags }, { join: '加入', leave: '离开' });
    assert.deepEqual({ ...LEAGUE_TEXTS.hall.logDate }, { today: '今天', yesterday: '昨天' });
    assert.equal(LEAGUE_TEXTS.hall.myRank.title, '我的联盟');
    assert.equal(LEAGUE_TEXTS.hall.myRank.rankTemplate, '第{0}名');
    assert.equal(LEAGUE_TEXTS.hall.myRank.unranked, '未上榜');
    const page = readFileSync(HALL_PAGE_TS, 'utf8');
    for (const literal of ['暂无公告', '点击输入ID', '全服联盟', '我的联盟', '第{0}名', '未上榜']) {
        assert.ok(!page.includes(`'${literal}'`), `页面类里不要写死文案「${literal}」`);
    }
    assert.ok(page.includes('LEAGUE_TEXTS.hall.placeholder'), '头部占位必须来自 LeagueTexts');
});

test('A3 详情页签表头三列逐字（新效果图：上次登录）', () => {
    assert.deepEqual(LEAGUE_TEXTS.hall.detailHeaders, {
        memberCount: '联盟成员',
        lastLogin: '上次登录',
        contribution: '今日/历史贡献',
    });
});

test('A4 头部占位串：数值域自洽', () => {
    const p = LEAGUE_TEXTS.hall.placeholder;
    assert.equal(p.name, '北伐中原');
    assert.equal(p.notice, LEAGUE_TEXTS.hall.defaultNotice);
    assert.equal(p.id, 2115228);
    assert.equal(p.wxChat, 'lianmeng_888');
    assert.ok(p.level >= 1, '等级至少 1');
    assert.ok(p.exp >= 0 && p.exp <= p.maxExp, '经验必须落在 [0, maxExp]（否则进度条会溢出）');
    assert.ok(p.memberCount >= 0 && p.memberCount <= p.maxMemberCount, '成员数不得超过上限');
});

// ============================================================
// B. 美术口径（LeagueArt 大厅段）
// ============================================================

test('B1 老 LEAGUE_HALL_ART 兼容常量保留（进度条等仍在用）', () => {
    assert.equal(LEAGUE_ART_ROOT, 'image/league');
    assert.equal(LEAGUE_HALL_ART.progressBg, 'bar_bg_01');
    assert.equal(LEAGUE_HALL_ART.progressFill, 'bar_bg_01_hong');
});

test('B2 ⚠️ 大厅兼容图必须真的在磁盘上', () => {
    for (const art of [
        LEAGUE_HALL_ART.back,
        LEAGUE_HALL_ART.progressBg,
        LEAGUE_HALL_ART.progressFill,
    ]) {
        const rel = art.startsWith('common/') ? `image/${art}.png` : `${LEAGUE_ART_ROOT}/${art}.png`;
        const png = assetPath(rel);
        assert.ok(existsSync(png), `缺图：${png}`);
        assert.ok(existsSync(`${png}.meta`), `缺 meta：${png}.meta（编辑器不会导入）`);
    }
});

test('B3 新 LEAGUE_HALL_V2_ART：44 张 alliance_hall_* 切片全部落盘（png + meta）', () => {
    const dir = assetPath(LEAGUE_ART_ROOT);
    const pngs = readdirSync(dir).filter((n) => n.startsWith('alliance_hall_') && n.endsWith('.png'));
    // 42 张（首版）+ tab_rank_active + info_lv_bg
    assert.equal(pngs.length, 44, `alliance_hall_* 切片应为 44 张，实得 ${pngs.length}`);
    for (const n of pngs) {
        const meta = `${dir}/${n}.meta`;
        assert.ok(existsSync(meta), `缺 meta：${meta}`);
        const m = JSON.parse(readFileSync(meta, 'utf8')) as { subMetas?: Record<string, { uuid?: string }> };
        const frame = m.subMetas?.f9941?.uuid ?? '';
        assert.ok(frame.endsWith('@f9941'), `${n} 的 f9941 帧 uuid 异常`);
    }
    const names = Object.values(LEAGUE_HALL_V2_ART).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? [...v] : []));
    for (const name of names) {
        if (!name.startsWith('alliance_hall_')) continue;
        assert.ok(existsSync(`${dir}/${name}.png`), `V2 常量引用了不存在的图：${name}`);
    }
    assert.equal(LEAGUE_HALL_V2_ART.defaultFlagIndex, 4, '默认占位旗帜 = 创建联盟第 5 面（翡翠叶）');
});

test('B4 新切片全部 SIMPLE（固定像素尺寸直出，无九宫格）', () => {
    const dir = assetPath(LEAGUE_ART_ROOT);
    const pngs = readdirSync(dir).filter((n) => n.startsWith('alliance_hall_') && n.endsWith('.png'));
    for (const n of pngs) {
        const name = n.replace(/\.png$/, '');
        assert.equal(leagueSpriteType(name), COMMON_SPRITE_TYPE.SIMPLE, `${name} 应为 SIMPLE`);
    }
});

test('B5 九宫格集合为 8 张（旧图换公共面板/按钮后 7→8，新切片不扩集合）', () => {
    assert.equal(COMMON_SPRITE_TYPE.SIMPLE, 0);
    assert.equal(COMMON_SPRITE_TYPE.SLICED, 1);
    assert.equal(LEAGUE_HALL_ART.sliced.size, 8, '九宫格集合现为 8 张');
    for (const art of [LEAGUE_HALL_ART.progressBg, 'frame_tan']) {
        assert.ok(LEAGUE_HALL_ART.sliced.has(art), `${art} 应为九宫格`);
    }
    for (const art of ['alliance_hall_panel_bg', 'alliance_hall_info_card_bg', 'alliance_hall_rank_card_1', '不存在的图']) {
        assert.equal(leagueSpriteType(art), COMMON_SPRITE_TYPE.SIMPLE, `${art} 应为 SIMPLE`);
    }
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

const HALL_PREFAB = assetPath('ui/League/LeagueHall.prefab');
const HALL_PAGE_TS = 'assets/script/app/league/LeagueHallPage.ts';
const UI_2D = 33554432;

type Entry = Record<string, unknown>;
const prefab: Entry[] = JSON.parse(readFileSync(HALL_PREFAB, 'utf8')) as Entry[];
const at = (ref: unknown): Entry | null =>
    ref && typeof ref === 'object' && '__id__' in (ref as Entry) ? prefab[(ref as { __id__: number }).__id__]! : null;

const nodes = prefab.filter((e) => e && e.__type__ === 'cc.Node');
const rootNode = nodes[0]!;

/** 顶层渲染序：面板 → 返回 / 页签 → 三个页签容器。 */
const HALL_ORDER = ['Panel', 'BtnBack', 'BtnDetail', 'BtnLog', 'BtnAllServer', 'TabDetail', 'TabLog', 'TabAllServer'];

function solveCanvasRects(): Map<string, { node: Entry; left: number; top: number; w: number; h: number }> {
    const out = new Map<string, { node: Entry; left: number; top: number; w: number; h: number }>();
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
        out.set(path, { node, left: cx - anchor.x * vw, top: cy - (1 - anchor.y) * vh, w: vw, h: vh });
        for (const child of ((node._children ?? []) as unknown[])) {
            const c = at(child);
            if (c) walk(c, `${path}/${c._name}`, cx, cy, sx, sy);
        }
    };
    walk(rootNode, 'LeagueHall', 360, 640, 1, 1);
    return out;
}
const rects = solveCanvasRects();

function hallCidOfTs(relTs: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const uuid = (JSON.parse(readFileSync(`${relTs}.meta`, 'utf8')) as { uuid: string }).uuid;
    const hex = uuid.replace(/-/g, '');
    let cid = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        cid += KEYS[v >> 6] + KEYS[v & 63];
    }
    return cid;
}

test('C1 根节点 = 第一个 cc.Node、无父、且 `.meta` 在', () => {
    assert.ok(existsSync(HALL_PREFAB), `prefab 不存在：${HALL_PREFAB}`);
    assert.ok(existsSync(`${HALL_PREFAB}.meta`), '缺 LeagueHall.prefab.meta');
    const data = (prefab[0] as { data: { __id__: number } }).data;
    assert.equal(data.__id__, prefab.findIndex((e) => e && e.__type__ === 'cc.Node'));
    assert.equal(rootNode._name, 'LeagueHall');
    assert.equal(rootNode._parent, null, '根节点没有父节点');
});

test('C2 节点总数 = 111（含根；重建版：仅画面板本体）', () => {
    assert.equal(nodes.length, 111, `节点数应为 111（含根），实得 ${nodes.length}`);
});

test('C3 ⚠️ 所有节点 `_layer` 都是 UI_2D', () => {
    const layers = new Set(nodes.map((n) => n._layer));
    assert.deepEqual([...layers], [UI_2D], `出现非 UI_2D 的 layer：${[...layers].join(', ')}`);
});

test('C4 顶层渲染序：面板 → 返回/页签 → 页签内容', () => {
    const order = ((rootNode._children ?? []) as unknown[]).map((c) => at(c)!._name);
    assert.deepEqual(order, HALL_ORDER);
    assert.ok(order.indexOf('BtnDetail') < order.indexOf('TabDetail'));
    assert.ok(order.indexOf('Panel') < order.indexOf('BtnBack'));
});

test('C5 每个自定义组件的 cid 都能从对应 `.ts.meta` 反解', () => {
    const cids = [...new Set(prefab.map((e) => e?.__type__).filter((t) => t && !String(t).startsWith('cc.')))].map(String);
    assert.equal(cids.length, 6, `实得 ${cids.length} 个自定义 cid：${cids.join(',')}`);
    const known = new Map<string, string>();
    for (const rel of [
        'app/league/LeagueHallPage', 'app/league/LeagueMemberRow', 'app/league/LeagueLogRow',
        'app/league/LeagueUnionRow', 'app/league/LeagueOpsBar', 'vscrollview/VScrollView',
    ]) {
        known.set(hallCidOfTs(`assets/script/${rel}.ts`), rel);
    }
    for (const cid of cids) {
        assert.ok(known.has(cid), `cid ${cid} 反解不到任何 .ts.meta（抄错 / 漏 meta ⇒ MissingScript）`);
        assert.equal(cid.length, 23, `cid 应为 23 字符，实得 ${cid.length}`);
    }
    const comp = prefab.find((e) => e?.__type__ === hallCidOfTs(HALL_PAGE_TS));
    assert.ok(comp, '根节点上必须挂着 LeagueHallPage');
    assert.equal((comp!.node as { __id__?: number })?.__id__, prefab.indexOf(rootNode), '脚本必须挂在根节点上');
});

test('C6 31 个 @property 全部绑到正确的宿主节点', () => {
    const comp = prefab.find((e) => e?.__type__ === hallCidOfTs(HALL_PAGE_TS))!;
    const pathOf = new Map<number, string>();
    for (const [p, v] of rects) pathOf.set(prefab.indexOf(v.node), p);

    const BIND: Record<string, string> = {
        banner: 'LeagueHall/TabDetail/InfoCard/Banner',
        bannerColor: 'LeagueHall/TabDetail/InfoCard/Banner/ColorIcon',
        nameLabel: 'LeagueHall/TabDetail/InfoCard/LabName',
        levelLabel: 'LeagueHall/TabDetail/InfoCard/LabLvBg/LabLv',
        noticeLabel: 'LeagueHall/TabDetail/InfoCard/NoticeBg/LabNotice',
        idLabel: 'LeagueHall/TabDetail/InfoCard/LabId',
        wxLabel: 'LeagueHall/TabDetail/InfoCard/LabWx',
        progressFill: 'LeagueHall/TabDetail/InfoCard/Progress/ProgressFill',
        progressLabel: 'LeagueHall/TabDetail/InfoCard/Progress/ProgressLabel',
        backButton: 'LeagueHall/BtnBack',
        mgrButton: 'LeagueHall/TabDetail/InfoCard/BtnMgr',
        helpButton: 'LeagueHall/TabDetail/InfoCard/BtnHelp',
        copyIdButton: 'LeagueHall/TabDetail/InfoCard/BtnCopyId',
        setButton: 'LeagueHall/TabDetail/InfoCard/BtnSet',
        searchButton: 'LeagueHall/TabAllServer/Search/BtnSearch',
        tabDetailButton: 'LeagueHall/BtnDetail',
        tabLogButton: 'LeagueHall/BtnLog',
        tabAllServerButton: 'LeagueHall/BtnAllServer',
        tabDetailPage: 'LeagueHall/TabDetail',
        tabLogPage: 'LeagueHall/TabLog',
        tabAllServerPage: 'LeagueHall/TabAllServer',
        memberCountLabel: 'LeagueHall/TabDetail/MemberHeader/LabUserCount',
        memberList: 'LeagueHall/TabDetail/DetailList',
        logList: 'LeagueHall/TabLog/LogList',
        serverList: 'LeagueHall/TabAllServer/ServerList',
        searchInput: 'LeagueHall/TabAllServer/Search/Input',
        opsBar: 'LeagueHall/TabDetail/OpsBar',
        myRankLabel: 'LeagueHall/TabAllServer/MyBar/MyRank',
        myNameLabel: 'LeagueHall/TabAllServer/MyBar/MyName',
        myPowerLabel: 'LeagueHall/TabAllServer/MyBar/MyPower',
        myMemberLabel: 'LeagueHall/TabAllServer/MyBar/MyMember',
    };
    const keys = Object.keys(BIND);
    assert.equal(keys.length, 31, '本版 31 个 @property');
    for (const [prop, wantPath] of Object.entries(BIND)) {
        const ref = comp[prop] as unknown;
        assert.ok(ref, `@property ${prop} 没绑（漏绑不报错，只是运行时 null）`);
        const target = at(ref)!;
        const hostIdx = target.__type__ === 'cc.Node' ? prefab.indexOf(target) : (target.node as { __id__: number }).__id__;
        assert.equal(pathOf.get(hostIdx), wantPath, `@property ${prop} 绑错`);
    }
});

test('C6b ⚠️ prefab 里每个 `cc.Button` 都必须被某个 `@property` 覆盖', () => {
    const pathOfIdx = new Map<number, string>();
    for (const [p, v] of rects) pathOfIdx.set(prefab.indexOf(v.node), p);
    const boundPaths = new Set<string>();
    for (const e of prefab) {
        if (!e || !e.__type__ || String(e.__type__).startsWith('cc.')) continue;
        for (const prop of Object.keys(e)) {
            const ref = e[prop] as unknown;
            if (!ref) continue;
            const target = Array.isArray(ref) ? null : at(ref);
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
    // 9（母面板：返回 / 管理 / 帮助 / 复制 / 设置 / 页签×3 / 查询）+ 6（操作浮层：5 按钮 + 点击遮罩）
    assert.equal(buttonPaths.length, 15, `prefab 里有 15 个按钮节点，实得 ${buttonPaths.length}`);
    const dead = buttonPaths.filter((p) => !boundPaths.has(p));
    assert.deepEqual(dead, [], `这些按钮没被任何 @property 接上（点了没反应）：${dead.join(', ')}`);
});

test('C7 Sprite 口径：sizeMode=CUSTOM(0)，仅操作浮层 6 张走九宫格', () => {
    const SLICED = new Set([
        '7c02e8a5-d329-46a7-a830-27cce84b9a70@f9941', // common/ui/panel/frame_tan（OpsBar/Bg）
        'bbd10c07-c4c1-470d-b2cc-fac4a8d4e21f@f9941', // common/ui/button/btn_cancel_blue（OpsBar 5 按钮）
    ]);
    const sprites: { name: string; sp: Entry }[] = [];
    for (const n of nodes) {
        const sp = ((n._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Sprite');
        if (sp) sprites.push({ name: n._name as string, sp: sp! });
    }
    assert.equal(sprites.length, 47, `实得 ${sprites.length} 个 Sprite`);
    let sliced = 0;
    const noFrame: string[] = [];
    for (const { name, sp } of sprites) {
        const frame = (sp._spriteFrame ?? null) as { __uuid__?: string } | null;
        if (!frame?.__uuid__) {
            noFrame.push(name);
            assert.ok(name === 'ColorIcon' || name === 'Avatar', `只有 ColorIcon / Avatar 允许没帧，实得 ${name}`);
        }
        assert.equal(sp._sizeMode, 0, `${name} 的 sizeMode 应为 CUSTOM(0)`);
        if (!frame?.__uuid__) continue;
        const want = SLICED.has(frame.__uuid__) ? 1 : 0;
        assert.equal(sp._type, want, `${name}(${frame.__uuid__}) 的 type 与九宫格口径不符`);
        if (want === 1) sliced += 1;
    }
    assert.equal(sliced, 6, '仅 OpsBar 的 Bg + 5 按钮为 SLICED');
    assert.equal(noFrame.length, 3, '3 个运行时赋帧 Sprite：两处 ColorIcon + Avatar');
});

test('C8 Label 口径：36 个、overflow ∈ {NONE,SHRINK}、wrap=false、名字齐', () => {
    const labels: { name: string; lb: Entry }[] = [];
    for (const n of nodes) {
        const lb = ((n._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Label');
        if (lb) labels.push({ name: n._name as string, lb: lb! });
    }
    // 21（详情：信息卡 8 + 表头 3 + 成员行 6 + 管理按钮 1 + …）+ 4（动态：筛选条无字，行内 Ctx/Time/DividerLabel）+ 10（排行 + 我的联盟 + 搜索框 2）
    assert.equal(labels.length, 36, `实得 ${labels.length} 个 Label`);
    for (const { name, lb } of labels) {
        assert.ok(lb._overflow === 0 || lb._overflow === 2, `${name} 的 overflow=${lb._overflow}，应为 NONE(0) 或 SHRINK(2)`);
        assert.equal(lb._enableWrapText, false, `${name} 必须关掉自动换行`);
    }
    const names = labels.map((x) => x.name);
    for (const must of [
        'LabName', 'LabLv', 'LabNotice', 'LabId', 'LabWx', 'ProgressLabel', 'Label',
        'LabUserCount', 'LabLastLogin', 'LabContribution', 'Placeholder', 'Text',
        'LevelLabel', 'PowerLabel', 'Time', 'Contribute', 'PositionLabel',
        'Ctx', 'DividerLabel', 'RankLabel', 'MyRank', 'MyName', 'MyPower', 'MyMember',
    ]) {
        assert.ok(names.includes(must), `缺 Label：${must}`);
    }
    assert.equal(prefab.filter((e) => e?.__type__ === 'cc.LabelOutline').length, 0, '不应有 cc.LabelOutline');
    assert.ok(!names.includes('PLACEHOLDER_LABEL') && !names.includes('TEXT_LABEL'), 'EditBox 自带节点必须已删除');
});

test('C9 默认显隐：TabDetail 显示，另两个隐藏；详情页签默认「选中」态（只切 BgUp/BgDown）', () => {
    assert.equal(rects.get('LeagueHall/TabDetail')!.node._active, true, '详情容器默认显示');
    assert.equal(rects.get('LeagueHall/TabLog')!.node._active, false, '动态容器默认隐藏');
    assert.equal(rects.get('LeagueHall/TabAllServer')!.node._active, false, '全服容器默认隐藏');
    const state = (parent: string) => {
        const p = nodes.find((n) => n._name === parent)!;
        const kids = ((p._children ?? []) as unknown[]).map(at);
        const on = (nm: string) => {
            const c = kids.find((k) => k!._name === nm);
            assert.ok(c, `${parent} 缺子节点 ${nm}`);
            return c!._active as boolean;
        };
        assert.deepEqual(kids.map((k) => k!._name), ['BgUp', 'BgDown'], `${parent} 只应有 BgUp / BgDown（字已烘焙进切片）`);
        return { up: on('BgUp'), down: on('BgDown') };
    };
    assert.deepEqual(state('BtnDetail'), { up: false, down: true }, '详情页签 = 选中态');
    assert.deepEqual(state('BtnLog'), { up: true, down: false }, '动态页签 = 未选中态');
    assert.deepEqual(state('BtnAllServer'), { up: true, down: false }, '全服页签 = 未选中态');
    // 信息卡只在详情页签内
    assert.ok(rects.get('LeagueHall/TabDetail/InfoCard'), 'InfoCard 必须在 TabDetail 下');
    assert.ok(!rects.get('LeagueHall/InfoCard'), '根节点下不应再有常驻 InfoCard（否则动态/排行页会叠卡）');
    // OpsBar 默认隐藏
    assert.equal(rects.get('LeagueHall/TabDetail/OpsBar')!.node._active, false);
});

// ============================================================
// C11 ⚠️ 每一张引用的图都必须**真的解析得到 `@f9941` 帧子资源**
// ============================================================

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

test('C11 ⚠️ prefab 里 46 个 spriteFrame 引用全部能解析到「sprite-frame」子资源', () => {
    const metas = new Map<string, { file: string; type: string; hasFrame: boolean }>();
    for (const root of BUNDLE_ROOTS) indexImageMetas(root, metas);

    const raw = readFileSync(HALL_PREFAB, 'utf8');
    const refs = [...new Set([...raw.matchAll(/"([0-9a-f-]{36}@f9941)"/g)].map((m) => m[1]))];
    assert.equal(refs.length, 46, `prefab 里应有 46 个不同的 spriteFrame 引用，实得 ${refs.length}`);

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

// ============================================================
// C* 几何（720 基准，左上原点）
// ============================================================
const INFO = 'LeagueHall/TabDetail/InfoCard';
const ROW = 'LeagueHall/TabDetail/DetailList/content/MemberRow';
const LROW = 'LeagueHall/TabLog/LogList/content/LogRow';
const SROW = 'LeagueHall/TabAllServer/ServerList/content/ServerRow';
const GEOMETRY: [string, number, number, number, number][] = [
    ['LeagueHall/Panel', 19, 182, 682, 944],
    ['LeagueHall/BtnBack', 44, 210, 76, 54],
    ['LeagueHall/BtnDetail', 188.6, 207.7, 160, 76],
    ['LeagueHall/BtnDetail/BgUp', 188.6, 214, 160, 60],
    ['LeagueHall/BtnDetail/BgDown', 188.6, 207.7, 160, 76],
    ['LeagueHall/BtnLog', 346.5, 207.4, 166, 69],
    ['LeagueHall/BtnLog/BgUp', 348.5, 212.9, 162, 58],
    ['LeagueHall/BtnLog/BgDown', 346.5, 215, 166, 69],
    ['LeagueHall/BtnAllServer', 508.9, 211.9, 165, 60],
    ['LeagueHall/BtnAllServer/BgUp', 510.4, 211.9, 162, 58],
    ['LeagueHall/BtnAllServer/BgDown', 508.9, 224, 165, 60],
    ['LeagueHall/TabDetail', 0, 0, 720, 1280],
    [`${INFO}`, 42, 290, 636, 333],
    [`${INFO}/Banner`, 99, 323, 96, 112],
    [`${INFO}/Banner/ColorIcon`, 99, 323, 96, 112],
    [`${INFO}/LabName`, 256, 325, 180, 40],
    [`${INFO}/LabLvBg`, 381, 330, 74, 32],
    [`${INFO}/LabLvBg/LabLv`, 381, 330, 74, 32],
    [`${INFO}/BtnHelp`, 602, 323.5, 42, 45],
    [`${INFO}/Progress`, 249.8, 372.1, 391, 31],
    [`${INFO}/Progress/ProgressFill`, 257.8, 372.1, 383, 31],
    [`${INFO}/Progress/ProgressLabel`, 249.8, 372.1, 391, 31],
    [`${INFO}/LabId`, 256, 422, 180, 34],
    [`${INFO}/BtnCopyId`, 377.5, 409, 41, 44],
    [`${INFO}/LabWx`, 256, 473, 300, 34],
    [`${INFO}/BtnSet`, 550.5, 451.5, 93, 45],
    [`${INFO}/BtnMgr`, 84, 440.5, 130, 63],
    [`${INFO}/BtnMgr/Label`, 84, 440.5, 130, 63],
    [`${INFO}/NoticeBg`, 74.3, 514.3, 571, 80],
    [`${INFO}/NoticeBg/LabNotice`, 96.3, 534.3, 480, 40],
    ['LeagueHall/TabDetail/MemberHeader', 45.5, 634, 629, 48],
    ['LeagueHall/TabDetail/MemberHeader/LabUserCount', 63, 638, 240, 40],
    ['LeagueHall/TabDetail/MemberHeader/LabLastLogin', 295, 638, 130, 40],
    ['LeagueHall/TabDetail/MemberHeader/LabContribution', 441, 638, 210, 40],
    ['LeagueHall/TabDetail/DetailList', 42, 684, 636, 412],
    [`${ROW}`, 42, 684, 636, 114],
    [`${ROW}/Bg`, 42, 684, 636, 114],
    [`${ROW}/Avatar`, 81, 713, 72, 72],
    [`${ROW}/AvatarFrame`, 77, 709, 80, 80],
    [`${ROW}/LevelBadge`, 46, 689, 50, 50],
    [`${ROW}/LevelBadge/LevelLabel`, 46, 694, 50, 40],
    [`${ROW}/Name`, 155, 714, 180, 36],
    [`${ROW}/PowerBar`, 153, 762.5, 122, 21],
    [`${ROW}/PowerBar/PowerLabel`, 230, 763, 70, 20],
    [`${ROW}/Time`, 337, 729, 110, 32],
    [`${ROW}/Contribute`, 488, 728, 150, 34],
    [`${ROW}/PositionTag`, 569, 685, 98, 48],
    ['LeagueHall/TabLog/FilterBar', 55, 326, 610, 55],
    ['LeagueHall/TabLog/LogList', 57, 396, 606, 700],
    [`${LROW}`, 57, 396, 606, 87],
    [`${LROW}/Card/CardBg`, 57, 396, 606, 87],
    [`${LROW}/Card/Tag`, 77, 415, 80, 42],
    [`${LROW}/Card/Ctx`, 164, 419.5, 420, 40],
    [`${LROW}/Card/Time`, 547, 426.5, 90, 30],
    [`${LROW}/Divider/DividerBg`, 171.5, 420.5, 377, 38],
    [`${LROW}/Divider/DividerLabel`, 260, 421.5, 200, 36],
    ['LeagueHall/TabAllServer/Search', 45, 344, 630, 80],
    ['LeagueHall/TabAllServer/Search/InputBg', 84, 360, 459, 48],
    ['LeagueHall/TabAllServer/Search/Input', 84, 360, 459, 48],
    ['LeagueHall/TabAllServer/Search/BtnSearch', 554, 358, 82, 56],
    ['LeagueHall/TabAllServer/ServerList', 45, 430, 630, 574],
    [`${SROW}`, 45, 430, 630, 118],
    [`${SROW}/CardBg`, 45, 430, 630, 118],
    [`${SROW}/RankMedal`, 60.5, 459, 73, 72],
    [`${SROW}/RankNumber`, 72, 470, 50, 50],
    [`${SROW}/RankNumber/RankLabel`, 72, 475, 50, 40],
    [`${SROW}/Banner`, 146, 440, 84, 98],
    [`${SROW}/Banner/ColorIcon`, 146, 440, 84, 98],
    [`${SROW}/LevelPill`, 140.5, 520, 105, 22],
    [`${SROW}/LevelPill/LabLv`, 140.5, 520, 105, 22],
    [`${SROW}/Name`, 247, 449, 200, 38],
    [`${SROW}/PowerRibbon`, 243, 476, 112, 34],
    [`${SROW}/PowerRibbon/PowerLabel`, 291, 481, 62, 24],
    [`${SROW}/Leader`, 243, 519, 220, 30],
    [`${SROW}/MemberIcon`, 559, 460, 32, 28],
    [`${SROW}/MemberLabel`, 594, 459, 80, 30],
    [`${SROW}/BtnView`, 542, 482.5, 112, 55],
    ['LeagueHall/TabAllServer/MyBar', 32, 1010, 656, 97],
    ['LeagueHall/TabAllServer/MyBar/MyRank', 57, 1059, 100, 32],
    ['LeagueHall/TabAllServer/MyBar/MyName', 161, 1059, 200, 32],
    ['LeagueHall/TabAllServer/MyBar/MyPower', 378, 1059, 150, 32],
    ['LeagueHall/TabAllServer/MyBar/MyMemberIcon', 551, 1057, 38, 36],
    ['LeagueHall/TabAllServer/MyBar/MyMember', 582, 1059, 80, 32],
];

test(`C10 ⚠️ ${GEOMETRY.length} 个节点的画布视觉框全部对上（720 基准）`, () => {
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

test('C10b `LabName` 左对齐锚点 (0,0.5)（框左 256、垂直中心 345）', () => {
    const g = rects.get(`${INFO}/LabName`)!;
    const lb = ((g.node._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.Label');
    assert.ok(lb, 'LabName 上没有 cc.Label');
    const uit = ((g.node._components ?? []) as unknown[]).map(at).find((c) => c?.__type__ === 'cc.UITransform');
    assert.equal((uit!._anchorPoint as { x: number }).x, 0, 'LabName 锚点 x 应为 0（左对齐）');
    assert.ok(Math.abs(g.top + g.h / 2 - 345) <= 0.6, `中心 y 应为 345，实得 ${(g.top + g.h / 2).toFixed(1)}`);
});

// ============================================================
// D. 入口接线 + 页面逻辑（源码文本）
// ============================================================

test('D1 `BtnHall` 在入口表里已落（`landed: true`）', () => {
    const hall = leagueEntranceByNode('BtnHall');
    assert.ok(hall, '入口表里没有 BtnHall');
    assert.equal(hall!.landed, true, '联盟大厅已落地');
    assert.equal(hall!.key, 'LayerLeagueHall', 'key 必须对上老端 LayerLeagueHall');
});

test('D2 `LeaguePage.onEntranceClick` 按 key 分发到**所有**已落地面板', () => {
    const code = readFileSync('assets/script/app/league/LeaguePage.ts', 'utf8');
    const PAGE_OF: Readonly<Record<string, string>> = {
        LayerLeagueHall: 'LeagueHallPage',
        LayerLeagueStore: 'LeagueStorePage',
        LayerLeagueDiscount: 'LeagueDiscountPage',
        LayerLeagueTask: 'LeagueTaskPage',
        LayerLeagueNorthernExpedition: 'LeagueNorthExpeditionPage',
        LayerLeagueDonate: 'LeagueDonatePage',
    };
    const landed = landedLeagueEntrances();
    assert.equal(landed.length, 6, 'P6 收口后六入口应全部落地');
    for (const entrance of landed) {
        const page = PAGE_OF[entrance.key];
        assert.ok(page, `${entrance.key} 没在 PAGE_OF 里登记页面类`);
        assert.ok(code.includes(`import { ${page} } from './${page}'`), `没 import ${page}`);
        assert.ok(code.includes(`void ${page}.open(`), `onEntranceClick 里没 open ${page}`);
        assert.ok(code.includes(`case LeagueEntranceKey.${entrance.key}:`), `分发里没有 ${entrance.key} 分支`);
    }
    assert.equal(LEAGUE_ENTRANCES.length, 6, '入口表 6 条');
    assert.ok(code.includes('default:'), 'switch 必须有 default 兜底');
    assert.ok(code.includes('FW.showTip(LEAGUE_TEXTS.tip.notOpen)'), '未落地的子面板必须提示，不许静默');
});

test('D3 `prefabPath` 大小写与磁盘一致', () => {
    const page = readFileSync(HALL_PAGE_TS, 'utf8');
    assert.ok(page.includes("static prefabPath = 'ui/League/LeagueHall'"), "prefabPath 必须是 'ui/League/LeagueHall'");
    assert.ok(page.includes('extends PopupBase'), '大厅是子弹窗 ⇒ 继承 PopupBase');
    assert.ok(existsSync(`${HALL_PREFAB}`), '磁盘上要有 LeagueHall.prefab');
});

test('D4 页面逻辑守点：页签夹取 / 进度条满宽 / 按钮走 Button.CLICK / 旗帜走创建联盟旗', () => {
    const page = readFileSync(HALL_PAGE_TS, 'utf8');
    assert.ok(/selectTab\(index: number\)/.test(page), 'selectTab 签名应带 number');
    assert.ok(page.includes('Math.min(Math.max(Math.trunc(index), 0), LEAGUE_TEXTS.hall.tabs.length - 1)'), 'selectTab 应按下标夹取');
    assert.ok(page.includes('PROGRESS_FULL_WIDTH = 383'), '进度条满宽常量应为 383（= prefab 里 ProgressFill 宽）');
    assert.ok(page.includes('Button.EventType.CLICK'), '应优先用 Button.EventType.CLICK');
    assert.ok(page.includes('this.close()'), '返回键应 close()');
    assert.ok(page.includes("@property({ type: Node, tooltip: 'TabAllServer/Search/BtnSearch"), '缺 searchButton @property');
    assert.ok(/this\.onClick\(this\.searchButton,/.test(page), 'searchButton 没接点击 ⇒ 点了没反应');
    for (const prop of ['tabDetailPage', 'tabLogPage', 'tabAllServerPage']) {
        assert.ok(page.includes(prop), `缺 @property ${prop}`);
    }
    // 旗帜：创建联盟 8 面旗（不再用旧 img_Qizhi_*）
    assert.ok(page.includes('loadLeagueCreateFlagFrames'), '旗帜必须走 loadLeagueCreateFlagFrames（创建联盟的 8 面旗）');
    assert.ok(page.includes('leagueCreateBannerIndexOf'), 'union.icon 必须经 leagueCreateBannerIndexOf 夹取');
    assert.ok(!page.includes('loadLeagueBannerFrames'), '不应再引用旧旗 loadLeagueBannerFrames');
    assert.ok(!page.includes('leagueBannerArt('), '不应再引用旧旗 leagueBannerArt');
    // 设置按钮 → 编辑微信号
    assert.ok(page.includes('LeagueEditPage.open'), '设置按钮必须打开编辑页');
    assert.ok(page.includes('LeagueEditType.WX'), '设置按钮编辑的是微信号（LeagueEditType.WX）');
    // 日志：日期分组 + 类型标签
    assert.ok(page.includes('withLeagueLogDateDividers'), '动态流必须按天插入日期分隔条');
    // 排行：buildLeagueRankViews + 我的联盟条
    assert.ok(page.includes('buildLeagueRankViews'), '全服榜必须走 buildLeagueRankViews');
    assert.ok(page.includes('buildLeagueMyRankView'), '底部「我的联盟」条必须走 buildLeagueMyRankView');
});