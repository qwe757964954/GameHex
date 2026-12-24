/**
 * 联盟帮助弹窗（LeagueHelpPage + ui/League/LeagueHelp.prefab）契约。
 *
 * 锁定效果图 720×1280 的关键几何、公共件复用与内容表；入口 openLeagueHelp 走独立弹窗页，
 * 不再复用 CommonTips。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PREFAB = 'assets/bundles/main-pages/ui/League/LeagueHelp.prefab';
const SCRIPT = 'assets/script/app/league/LeagueHelpPage.ts';
const HELP_TS = 'assets/script/app/league/LeagueHelp.ts';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function compressUuid(uuid: string): string {
    const s = uuid.replace(/-/g, '');
    let out = s.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(s[i], 16);
        const b = parseInt(s[i + 1], 16);
        const c = parseInt(s[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

function scriptCid(tsPath: string): string {
    const meta = JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string };
    return compressUuid(meta.uuid);
}

function frameUuid(pngPath: string): string {
    const meta = JSON.parse(readFileSync(`${pngPath}.meta`, 'utf8')) as {
        uuid: string;
        subMetas: Record<string, { importer?: string; uuid?: string }>;
    };
    for (const sub of Object.values(meta.subMetas)) {
        if (sub.importer === 'sprite-frame' && sub.uuid) return sub.uuid;
    }
    return `${meta.uuid}@f9941`;
}

interface IObj {
    __type__?: string;
    _name?: string;
    _children?: { __id__: number }[];
    _components?: { __id__: number }[];
    _parent?: { __id__: number } | null;
    _lpos?: { x: number; y: number };
    _lscale?: { x: number; y: number };
    _active?: boolean;
    [k: string]: unknown;
}

const OBJS = JSON.parse(readFileSync(PREFAB, 'utf8')) as IObj[];
const PAGE_CID = scriptCid(SCRIPT);

function nodeIndex(name: string, parentName?: string): number {
    const hits: number[] = [];
    for (let i = 0; i < OBJS.length; i += 1) {
        const o = OBJS[i];
        if (o.__type__ !== 'cc.Node' || o._name !== name) continue;
        if (parentName !== undefined) {
            const pid = o._parent?.__id__;
            if (pid === undefined || OBJS[pid]._name !== parentName) continue;
        }
        hits.push(i);
    }
    assert.equal(hits.length, 1, `节点 ${parentName ? `${parentName}/` : ''}${name} 应唯一，实际 ${hits.length}`);
    return hits[0];
}

function compOf<T extends IObj>(nodeIdx: number, type: string): T {
    const node = OBJS[nodeIdx];
    const comp = (node._components ?? []).map(ref => OBJS[ref.__id__]).find(c => c.__type__ === type);
    assert.ok(comp, `${node._name} 缺少 ${type}`);
    return comp as T;
}

function sizeOf(nodeIdx: number): { w: number; h: number } {
    const ui = compOf<IObj & { _contentSize: { width: number; height: number } }>(nodeIdx, 'cc.UITransform');
    return { w: ui._contentSize.width, h: ui._contentSize.height };
}

function anchorOf(nodeIdx: number): { x: number; y: number } {
    const ui = compOf<IObj & { _anchorPoint: { x: number; y: number } }>(nodeIdx, 'cc.UITransform');
    return { x: ui._anchorPoint.x, y: ui._anchorPoint.y };
}

function posOf(nodeIdx: number): { x: number; y: number } {
    const p = OBJS[nodeIdx]._lpos!;
    return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
}

function spriteOf(nodeIdx: number): Record<string, any> {
    return compOf<Record<string, any>>(nodeIdx, 'cc.Sprite');
}

function labelOf(nodeIdx: number): Record<string, any> {
    return compOf<Record<string, any>>(nodeIdx, 'cc.Label');
}

test('LeagueHelp 根节点挂 LeagueHelpPage 脚本并回填全部节点引用', () => {
    const root = OBJS.findIndex(o => o.__type__ === 'cc.Node' && o._name === 'LeagueHelp');
    assert.ok(root > 0, '缺少 LeagueHelp 根节点');
    const page = compOf<Record<string, any>>(root, PAGE_CID);
    assert.equal(page.popupLayer, 0);
    assert.equal(page.closeOnBlank, true);

    const panelHeaderCid = scriptCid('assets/script/app/common/PanelHeader.ts');
    assert.equal(OBJS[page.header.__id__].__type__, panelHeaderCid);
    assert.equal(OBJS[(page.header.__id__ as number)].node?.__id__, nodeIndex('TitleBg'));
    assert.equal(OBJS[page.sectionTitle.__id__].__type__, 'cc.Label');
    assert.equal(OBJS[page.introLabel.__id__].__type__, 'cc.Label');
    assert.equal(OBJS[page.ruleList.__id__]._name, 'RuleList');
    assert.equal((page.ruleRows as { __id__: number }[]).length, 5, '预置 5 条规则行');
    assert.deepEqual(
        (page.ruleRows as { __id__: number }[]).map(r => OBJS[r.__id__]._name),
        ['RuleRow1', 'RuleRow2', 'RuleRow3', 'RuleRow4', 'RuleRow5'],
    );
    assert.equal(OBJS[page.confirmButton.__id__]._name, 'ConfirmBtn');
});

test('LeagueHelp 复用公共件并按效果图几何摆放：背景框 / 木牌 / 关闭钮 / 装饰线 / 内凹容器 / 主按钮', () => {
    const bgFrame = frameUuid('assets/resources/image/common/ui/panel/bg.png');
    const titleFrame = frameUuid('assets/resources/image/common/ui/panel/title.png');
    const closeFrame = frameUuid('assets/resources/image/common/ui/close/btn_close_red.png');
    const yellowFrame = frameUuid('assets/resources/image/common/ui/button/btn_primary_yellow.png');
    const innerFrame = frameUuid('assets/bundles/main-pages/image/league/alliance_help_panel_inner.png');
    const sectionFrame = frameUuid('assets/bundles/main-pages/image/league/alliance_help_section_divider.png');

    const bg = nodeIndex('PopupBg');
    assert.equal(spriteOf(bg)._spriteFrame['__uuid__'], bgFrame);
    assert.equal(spriteOf(bg)._type, 1, '背景框 SLICED');
    assert.deepEqual(posOf(bg), { x: 0, y: -32 });
    assert.deepEqual(sizeOf(bg), { w: 656, h: 938 });

    const titleBg = nodeIndex('TitleBg');
    assert.equal(spriteOf(titleBg)._spriteFrame['__uuid__'], titleFrame);
    assert.deepEqual(posOf(titleBg), { x: 0, y: 430 });
    assert.deepEqual(sizeOf(titleBg), { w: 420, h: 122 });
    const title = nodeIndex('Title', 'TitleBg');
    const titleLabel = labelOf(title);
    assert.equal(titleLabel._string, '联盟帮助');
    assert.equal(titleLabel._fontSize, 44);
    assert.equal(titleLabel._isBold, true);
    assert.deepEqual([titleLabel._color.r, titleLabel._color.g, titleLabel._color.b], [255, 255, 255]);
    assert.equal(titleLabel._enableOutline, true);
    assert.deepEqual(
        [titleLabel._outlineColor.r, titleLabel._outlineColor.g, titleLabel._outlineColor.b, titleLabel._outlineWidth],
        [78, 42, 18, 4],
    );

    const close = nodeIndex('CloseBtn');
    assert.equal(spriteOf(close)._spriteFrame['__uuid__'], closeFrame);
    assert.deepEqual(sizeOf(close), { w: 64, h: 64 });
    assert.deepEqual(posOf(close), { x: 305, y: 421 });
    compOf(close, 'cc.Button');

    const section = nodeIndex('SectionTitle');
    const sectionLabel = labelOf(section);
    assert.equal(sectionLabel._string, '玩法说明');
    assert.equal(sectionLabel._fontSize, 30);
    assert.equal(sectionLabel._isBold, true);
    assert.deepEqual([sectionLabel._color.r, sectionLabel._color.g, sectionLabel._color.b], [77, 42, 21]);
    assert.deepEqual(posOf(section), { x: 0, y: 311 });

    const dividerL = nodeIndex('DividerL');
    const dividerR = nodeIndex('DividerR');
    assert.equal(spriteOf(dividerL)._spriteFrame['__uuid__'], sectionFrame);
    assert.equal(spriteOf(dividerR)._spriteFrame['__uuid__'], sectionFrame);
    assert.deepEqual(sizeOf(dividerL), { w: 180, h: 12 });
    assert.deepEqual(posOf(dividerL), { x: -163, y: 311 });
    assert.deepEqual(posOf(dividerR), { x: 163, y: 311 });
    assert.equal(OBJS[dividerR]._lscale!.x, -1, '右侧装饰线镜像复用');

    const intro = nodeIndex('Intro');
    const introLabel = labelOf(intro);
    assert.equal(
        introLabel._string,
        '联盟是玩家互助组织，加入后可参与联盟任务、捐献、商店与北伐中原等活动。',
    );
    assert.equal(introLabel._fontSize, 25);
    assert.equal(introLabel._lineHeight, 35);
    assert.equal(introLabel._horizontalAlign, 0, '总览正文左对齐');
    assert.equal(introLabel._overflow, 3, 'RESIZE_HEIGHT');
    assert.equal(introLabel._enableWrapText, true);
    assert.deepEqual(anchorOf(intro), { x: 0, y: 1 });
    assert.deepEqual(posOf(intro), { x: -259, y: 243 });
    assert.deepEqual(sizeOf(intro), { w: 528, h: 70 });

    const box = nodeIndex('RuleBox');
    assert.equal(spriteOf(box)._spriteFrame['__uuid__'], innerFrame);
    assert.equal(spriteOf(box)._type, 1, '内凹容器 SLICED');
    assert.deepEqual(posOf(box), { x: 0, y: -86 });
    assert.deepEqual(sizeOf(box), { w: 560, h: 468 });
    const list = nodeIndex('RuleList', 'RuleBox');
    assert.deepEqual(anchorOf(list), { x: 0.5, y: 1 });
    assert.deepEqual(posOf(list), { x: 0, y: 207 });

    const confirm = nodeIndex('ConfirmBtn');
    assert.equal(spriteOf(confirm)._spriteFrame['__uuid__'], yellowFrame);
    assert.equal(spriteOf(confirm)._type, 1, '主按钮 SLICED');
    assert.deepEqual(posOf(confirm), { x: 0, y: -395 });
    assert.deepEqual(sizeOf(confirm), { w: 288, h: 90 });
    compOf(confirm, 'cc.Button');
    const confirmLabel = labelOf(nodeIndex('Label', 'ConfirmBtn'));
    assert.equal(confirmLabel._string, '确定');
    assert.equal(confirmLabel._fontSize, 40);
    assert.equal(confirmLabel._isBold, true);
    assert.deepEqual([confirmLabel._color.r, confirmLabel._color.g, confirmLabel._color.b], [255, 255, 255]);
    assert.deepEqual(
        [confirmLabel._outlineColor.r, confirmLabel._outlineColor.g, confirmLabel._outlineColor.b, confirmLabel._outlineWidth],
        [122, 60, 13, 4],
    );
});

test('规则行模板：菱形符号 / RichText / 细分隔线，公共与增量切图均按约定引用', () => {
    const bulletFrame = frameUuid('assets/bundles/main-pages/image/league/alliance_help_icon_bullet_diamond.png');
    const dividerFrame = frameUuid('assets/bundles/main-pages/image/league/alliance_help_list_row_divider.png');

    for (let i = 1; i <= 5; i += 1) {
        const row = nodeIndex(`RuleRow${i}`, 'RuleList');
        const bullet = nodeIndex('Bullet', `RuleRow${i}`);
        assert.equal(spriteOf(bullet)._spriteFrame['__uuid__'], bulletFrame);
        assert.deepEqual(sizeOf(bullet), { w: 18, h: 18 });
        assert.deepEqual(posOf(bullet), { x: -248.5, y: -12.5 });

        const text = nodeIndex('Text', `RuleRow${i}`);
        const rich = compOf<Record<string, any>>(text, 'cc.RichText');
        assert.equal(rich._lineHeight, 35);
        assert.equal(rich._fontSize, 25);
        assert.equal(rich._maxWidth, 484);
        assert.deepEqual(anchorOf(text), { x: 0, y: 1 });
        assert.deepEqual(posOf(text), { x: -230, y: 0 });
        assert.match(String(rich._string), /^<b><color=#40210C>.+：<\/color><color=#4B2912>.+<\/color><\/b>$/);

        const divider = nodeIndex('Divider', `RuleRow${i}`);
        assert.equal(spriteOf(divider)._spriteFrame['__uuid__'], dividerFrame);
        assert.equal(spriteOf(divider)._type, 1, '行分隔线 SLICED');
        assert.equal(spriteOf(divider)._isTrimmedMode, false);
        assert.deepEqual(sizeOf(divider), { w: 520, h: 4 });
        assert.equal(OBJS[divider]._active, i < 5, '最后一行不画分隔线');
        assert.ok(row > 0);
    }
});

test('帮助内容表：联盟帮助文案与效果图一致，北境远征入口保持可用；openLeagueHelp 改走独立弹窗页', () => {
    const source = readFileSync(HELP_TS, 'utf8');
    assert.ok(source.includes("from './LeagueHelpPage'"), 'LeagueHelp 应引用 LeagueHelpPage');
    assert.ok(!source.includes('CommonTips'), '联盟帮助不再走 CommonTips');
    assert.ok(source.includes('LeagueHelpPage.open('), 'openLeagueHelp 应打开 LeagueHelpPage');

    const expectations = [
        "title: '联盟帮助'",
        "sectionTitle: '玩法说明'",
        "intro: '联盟是玩家互助组织，加入后可参与联盟任务、捐献、商店与北伐中原等活动。'",
        "title: '联盟任务：', body: '完成每日任务积累进度，领取任务奖励与进度宝箱。'",
        "title: '联盟捐献：', body: '捐献钻石可获得个人贡献，贡献用于在联盟商店兑换道具。'",
        "title: '联盟商店：', body: '用贡献兑换各类资源与道具。'",
        "title: '北伐中原：', body: '联盟集体活动，在开放时段内参与擂鼓、扫荡与挑战获取奖励。'",
        "title: '成员管理：', body: '盟主与副盟主可审核申请、管理成员。'",
        "leaguefb01:",
        "title: '北境远征说明'",
        "title: '注意：'",
    ];
    for (const snippet of expectations) assert.ok(source.includes(snippet), `缺少帮助文案：${snippet}`);
    assert.ok(!source.includes('· 联盟'), '不应再保留旧 CommonTips 行首圆点格式');

    const page = readFileSync(SCRIPT, 'utf8');
    assert.ok(page.includes("static prefabPath = 'ui/League/LeagueHelp'"), '页面必须声明独立预制体路径');
    assert.ok(page.includes('extends PopupBase'), 'LeagueHelpPage 必须是 PopupPage');
    assert.ok(page.includes('closeByButton()'), '关闭钮 / 确定按钮走 closeByButton');
    assert.ok(page.includes('RICH_TEXT_BASELINE_RATIO'), '规则行高需扣除 RichText 基线留白');
});