/**
 * 分支对话（用户 2026-12-07）：系统说完一句 → 玩家从几个选项里挑一句 → 系统按选项给反馈。
 *
 * 表结构是「线性行 + 两条引用列」（`optionKey` / `replyId`，见
 * `tools/config/patches/apply_guide_dialog_choices.py`），播出前由 `buildGuideDialogScript`
 * 编成「台词拍 / 选项拍」两种。这里守三件事：
 * ① 被引用的反馈行不许混进主序列（否则玩家还没选，系统就把两条反馈都念完了）；
 * ② 选项按钮的位置与宽度（叠在对话条上沿往上，第一颗在最上面）；
 * ③ 视图层的三条口径（九宫格拉伸、选项期间不自动推进、点空白不推进）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    buildGuideDialogScript,
    groupGuideDialogLines,
    GUIDE_OPTION_BUTTON_FRAME,
    parseGuideDialogLines,
    type GuideDialogLine,
} from '../assets/script/app/guide/model/GuideDialogConfig';
import {
    GUIDE_OPTION_BUTTON_HEIGHT,
    GUIDE_OPTION_BUTTON_MAX_WIDTH,
    GUIDE_OPTION_BUTTON_MIN_WIDTH,
    GUIDE_OPTION_GAP,
    guideOptionButtonWidth,
    guideOptionButtonX,
    guideOptionButtonY,
} from '../assets/script/app/guide/model/GuidePresentation';

const RAW = JSON.parse(readFileSync('assets/remoteRef/guideDialog.json', 'utf8')) as { k: string[]; v: unknown[][] };
const LINES = parseGuideDialogLines(RAW.v.map((row) => {
    const out: Record<string, unknown> = {};
    RAW.k.forEach((key, index) => { out[key] = row[index]; });
    return out;
}));
const GROUPS = groupGuideDialogLines(LINES);

function line(id: number, content: string, optionKey = '', replyId = 0): GuideDialogLine {
    return { id, group: 'D99', order: id % 100, speaker: optionKey ? '冒险家' : '卡牌系统', content, optionKey, replyId };
}

test('真表 D02：一屏两选起手，两条反馈不进主序列', () => {
    // 2026-12-14 按 v02 重排：分支对话从旧 `D01` 挪到 `D02`（世界观开场那句系统播报进 `D01`）。
    const beats = buildGuideDialogScript(GROUPS.get('D02') ?? []);
    assert.equal(beats.length, 1, 'D02 只有一拍：一屏两选（v02 把选项前面那句开场删了）');
    assert.equal(beats[0].kind, 'choice');
    if (beats[0].kind !== 'choice') return;
    assert.deepEqual(beats[0].options.map(option => option.key), ['a', 'b']);
    assert.deepEqual(beats[0].options.map(option => option.line.id), [201, 202]);
    // 两条反馈各自挂在自己的选项上，且都没出现在主序列里。
    assert.deepEqual(beats[0].options.map(option => option.reply?.id), [203, 204]);
    const ids = beats.flatMap(beat => beat.kind === 'line' ? [beat.line.id] : beat.options.map(option => option.line.id));
    assert.deepEqual(ids, [201, 202], '203/204 是反馈，不该被当普通台词播出来');
});

test('真表 D01：男女主拯救版开场是纯线性五句，一句一拍', () => {
    const beats = buildGuideDialogScript(GROUPS.get('D01') ?? []);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'line', 'line', 'line', 'line']);
    assert.deepEqual(beats.map(beat => beat.kind === 'line' && beat.line.id), [101, 102, 103, 104, 105]);
});

test('真表 D05：同样一屏两选，反馈各自独立', () => {
    const beats = buildGuideDialogScript(GROUPS.get('D05') ?? []);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'choice']);
    if (beats[1].kind !== 'choice') return;
    assert.deepEqual(beats[1].options.map(option => option.line.content), ['开干！', '你确定我打得赢吗？']);
    assert.deepEqual(beats[1].options.map(option => option.reply?.id), [504, 505]);
});

test('真表 D19（巡逻宝箱救援）：一屏两问，回答各自挂，选完汇合到守箱怪物', () => {
    const beats = buildGuideDialogScript(GROUPS.get('D19') ?? []);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'choice', 'line', 'line']);
    if (beats[1].kind !== 'choice') return;
    // 两个追问是玩家二选一，不是依次追问。
    assert.deepEqual(beats[1].options.map(option => option.key), ['a', 'b']);
    assert.deepEqual(beats[1].options.map(option => option.line.id), [1902, 1903]);
    assert.deepEqual(beats[1].options.map(option => option.reply?.id), [1904, 1905]);
    // 两句回答都是反馈，不许先于玩家选择播出来（主序列里只剩开场 + 两个选项 + 后两句）。
    const ids = beats.flatMap(beat => beat.kind === 'line' ? [beat.line.id] : beat.options.map(option => option.line.id));
    assert.deepEqual(ids, [1901, 1902, 1903, 1906, 1907]);
    // 选完任一分支，点一下继续 ⇒ 汇合到 1906（理由：`index` 停在选项这一拍，下一拍就是它）。
    assert.equal(beats[2].kind === 'line' && beats[2].line.id, 1906);
    // 只有「击败守箱怪物」那句挪进宝箱面板挖孔（旧 D14 的奖励栏那句随 v02 重写退役）；
    // 收尾的号召句不挖孔，沿用步骤焦点。
    assert.equal(beats[2].kind === 'line' && beats[2].line.focusNode, 'ChestPanel/Guards');
    assert.equal(beats[3].kind === 'line' && beats[3].line.focusNode, '');
});

test('真表：没有选项的组仍是纯线性，一句一拍', () => {
    // 旧 `D13`（点任务入口）随 `7-1` 一起删了，换成救出艾莉丝那组 `D20`（2026-12-18 删第三句后为 2 句，无分支）。
    const beats = buildGuideDialogScript(GROUPS.get('D20') ?? []);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'line']);
    assert.deepEqual(beats.map(beat => beat.kind === 'line' && beat.line.id), [2001, 2002]);
});

test('选项块之后的句子照样接在后面（反馈播完不会把后文吞掉）', () => {
    const beats = buildGuideDialogScript([
        line(101, '系统开场'),
        line(102, '选项一', 'a', 104),
        line(103, '选项二', 'b', 104),
        line(104, '共用反馈'),
        line(105, '收尾一句'),
    ]);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'choice', 'line']);
    if (beats[1].kind !== 'choice') return;
    // 两条选项指向同一句 ⇒ 共用同一段反馈；反馈句仍从主序列摘掉。
    assert.equal(beats[1].options[0].reply?.id, 104);
    assert.equal(beats[1].options[1].reply?.id, 104);
    assert.equal(beats[2].kind === 'line' && beats[2].line.id, 105);
});

test('回复ID 悬空（指向不存在的句子）时选项照样能点，只是没有反馈', () => {
    const beats = buildGuideDialogScript([
        line(101, '系统开场'),
        line(102, '选项一', 'a', 999),
    ]);
    assert.equal(beats[1].kind, 'choice');
    if (beats[1].kind !== 'choice') return;
    assert.equal(beats[1].options[0].reply, null);
});

test('选项按钮宽度：跟着字数长、夹在最小/最大之间', () => {
    const short = guideOptionButtonWidth('开干！');
    const medium = guideOptionButtonWidth('系统也能被埋进土里？');
    const long = guideOptionButtonWidth('这是一句特别特别长的玩家台词用来把按钮撑到上限为止');
    assert.equal(short, GUIDE_OPTION_BUTTON_MIN_WIDTH, '短句按最小宽度（不能被九宫格边角吃掉）');
    assert.ok(medium > short && medium < GUIDE_OPTION_BUTTON_MAX_WIDTH);
    assert.equal(long, GUIDE_OPTION_BUTTON_MAX_WIDTH, '长句封顶，别撑出屏幕');
});

test('选项按钮纵向叠放：第一颗在最上面，最下面那颗离对话条上沿一个 gap', () => {
    const dialogTop = -400;
    const count = 3;
    const ys = [0, 1, 2].map(index => guideOptionButtonY(index, count, dialogTop));
    assert.ok(ys[0] > ys[1] && ys[1] > ys[2], '表里第一个选项在最上面');
    assert.equal(ys[2], dialogTop + GUIDE_OPTION_GAP + GUIDE_OPTION_BUTTON_HEIGHT / 2);
    assert.equal(ys[0] - ys[1], GUIDE_OPTION_BUTTON_HEIGHT + GUIDE_OPTION_GAP);
});

test('按钮底图用现有主按钮做九宫格（Sliced），并把选项层排在 Blocker 之上', () => {
    assert.equal(GUIDE_OPTION_BUTTON_FRAME, 'image/common/ui/button/btn_primary_yellow');
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    assert.match(view, /sprite\.type = Sprite\.Type\.SLICED;/, '九宫格拉伸，别把圆角一起拉长');
    assert.match(view, /sprite\.sizeMode = Sprite\.SizeMode\.CUSTOM;/, '尺寸由我们给，图不按原尺寸');
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Guide/GuideDialog.prefab', 'utf8')) as {
        __type__?: string; _name?: string; _parent?: { __id__?: number }; _children?: { __id__?: number }[];
        _active?: boolean; _components?: { __id__?: number }[]; _type?: number; _sizeMode?: number;
        _spriteFrame?: { __uuid__?: string }; [key: string]: unknown;
    }[];
    const node = (name: string) => prefab.find(item => item.__type__ === 'cc.Node' && item._name === name);
    const components = (owner: { _components?: { __id__?: number }[] }) =>
        (owner._components ?? []).map(ref => prefab[ref.__id__ ?? -1]);
    const root = node('GuideDialog');
    const siblings = (root?._children ?? []).map(ref => prefab[ref.__id__ ?? -1]._name);
    assert.equal(siblings[siblings.length - 1], 'OptionLayer', '选项层放最末 ⇒ 压在 Blocker / 遮罩之上，按钮才点得到');
    const layer = node('OptionLayer');
    assert.equal(layer?._active, false, '选项层默认隐藏');
    const template = node('OptionTemplate');
    assert.ok(template && layer && template._parent?.__id__ === prefab.indexOf(layer), '选项模板挂在选项层下');
    assert.equal(template?._active, false, '选项模板默认隐藏，点开选项时再实例化');
    const sprite = components(template ?? {}).find(item => item.__type__ === 'cc.Sprite');
    assert.equal(sprite?._type, 1, '选项模板底图用 Sliced');
    assert.equal(sprite?._sizeMode, 0, '选项模板底图尺寸由代码给（CUSTOM）');
    assert.equal(sprite?._spriteFrame?.__uuid__, '02870320-caf5-4d54-986c-fc8248fb9d3d@f9941', '底图指向主按钮切图');
    assert.ok(components(template ?? {}).some(item => item.__type__ === 'cc.Button'), '选项模板带 Button');
    assert.ok(components(node('Label') ?? {}).some(item => item.__type__ === 'cc.Label'), '选项模板子节点 Label 带 Label 组件');
});

test('选项期间不自动推进、点空白不推进', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    assert.match(view, /private onTap\(\): void \{\r?\n        if \(this\.choicesVisible\) return;/,
        '点空白/点遮罩不许把选项跳过去（等于替玩家选剧情）');
    const showChoices = view.slice(view.indexOf('private showChoices('), view.indexOf('private hideChoices('));
    assert.doesNotMatch(showChoices, /this\.armIdleTimer\(\)/, '选项屏不等 8s 自动推进');
    assert.match(showChoices, /this\.tapHint\.active = false;/, '「点击继续」小标要藏（这里该点的是按钮）');
});

test('选项按钮右对齐到对话条右边框，左半边整块留给立绘', () => {
    const dialogWidth = 660;
    for (const text of ['开干！', '系统也能被埋进土里？', '这是一句特别特别长的玩家台词用来把按钮撑到上限为止']) {
        const width = guideOptionButtonWidth(text);
        const x = guideOptionButtonX(width, dialogWidth);
        assert.equal(x + width / 2, dialogWidth / 2, '右缘贴对话框右边框');
        assert.ok(x - width / 2 > -dialogWidth / 2, '不许越出左边框');
    }
    // 最宽也才 620 ⇒ 左缘仍留 20px；再宽的句子也不会盖到左侧立绘那一块。
    assert.equal(guideOptionButtonX(GUIDE_OPTION_BUTTON_MAX_WIDTH, dialogWidth), 20);
});

test('showChoices 用右对齐 + 名字底板立足线，不再按框体上沿居中排', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    const showChoices = view.slice(view.indexOf('private showChoices('), view.indexOf('private hideChoices('));
    assert.match(showChoices, /const anchor = this\.choiceAnchorY\(\);/, '立足线要算上名字底板');
    assert.match(showChoices, /guideOptionButtonX\(width, dialogWidth\)/, '按钮右对齐');
    assert.match(showChoices, /guideOptionButtonY\(at, options\.length, anchor\)/);
    // 旧写法：`setPosition(0, guideOptionButtonY(..., dialogTop), 0)` —— 居中且压住「卡牌系统」那行名字。
    assert.doesNotMatch(showChoices, /guideOptionButtonY\(at, options\.length, dialogTop\)/);
    // 2026-12-08：一叠按钮取**同一个宽度**（各按自己字数撑宽 ⇒ 左右都参差，用户「回答按钮没对齐」）。
    assert.match(showChoices, /width = Math\.max\(width, guideOptionButtonWidth\(choice\.line\.content\)\)/,
        '按钮宽度要按最长那句统一');
    assert.doesNotMatch(showChoices, /const width = guideOptionButtonWidth\(choice\.line\.content\);/,
        '单颗按自己文字撑宽的老写法必须退场');
});

test('对话条台词与选项都在同一组里：选项不出现在对话条正文', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    // 选项拍只摆按钮，不写 `contentText`；写进去的话玩家会先在字幕里读到自己的台词。
    const playLine = view.slice(view.indexOf('private playLine(index: number): void {'),
        view.indexOf('private showLine(line: GuideDialogLine): void {'));
    assert.doesNotMatch(playLine, /this\.contentText\.string/, '选项拍不许改台词正文');
});

test('玩家点选项后：先播所选那句（冒险家），再点继续播应答，之后接后续句 / 推进', () => {
    // 用户 2026-12-21：选项按钮只摆按钮，点完后用所选项的说话人（冒险家）把选择内容当台词播一遍，
    // 玩家点继续再播 `replyId` 指向的应答句，再点继续才回主序列 / 推进。
    const path = 'assets/script/app/guide/ui/GuideDialogView.ts';
    const view = readFileSync(path, 'utf8');
    const source = ts.createSourceFile('GuideDialogView.ts', view, ts.ScriptTarget.Latest, true);
    const klass = source.statements.find(
        node => ts.isClassDeclaration(node) && node.name?.text === 'GuideDialogView',
    ) as ts.ClassDeclaration;
    const pick = (name: string): string => {
        const found = klass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === name);
        assert.ok(found, `GuideDialogView 缺少 ${name}`);
        return found.getText(source);
    };
    const exported: { View?: new () => Record<string, unknown> } = {};
    runInNewContext(ts.transpileModule(
        `exports.View = class { chosenReply = null; choicesVisible = false; forcedGuide = false;`
        + ` dialogClosed = false; canAdvance = false; index = 0;`
        + ` isClickProbeActive() { return false; }`
        + ` ${pick('onTap')} ${pick('chooseOption')} };`,
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
    ).outputText, {
        exports: exported,
        console,
        devLog: () => {},
        EventMgr: { instance: { emit: () => {} } },
        GuideEvent: { Advance: 'advance' },
    });
    const createView = (beatCount: number) => {
        const host = {
            index: 0, beats: new Array(beatCount).fill({ kind: 'line' }), canAdvance: false,
            dialogClosed: false, forcedGuide: false, clickProbeOn: false, choicesVisible: false,
            shown: [] as string[], played: [] as number[], hidden: 0, dismissed: 0,
            hideChoices() { this.hidden += 1; },
            showLine(line: { content: string }) { this.shown.push(line.content); },
            playLine(next: number) { this.played.push(next); this.index = next; },
            dismissDialog() { this.dismissed += 1; },
            unschedule() {},
        };
        return Object.assign(new exported.View!(), host) as Record<string, any> & {
            shown: string[]; played: number[]; hidden: number; dismissed: number;
        };
    };
    const option = { key: 'a', line: { id: 201, content: '翻地块会得到什么', speaker: '冒险家' }, reply: { id: 203, content: '点击地块，集齐碎片。', speaker: '豌豆游侠' } };

    // 选项在首拍、后面还有主序列句：点选项 → 播 201 → 点继续播 203 → 点继续播下一拍。
    const first = createView(2);
    first.chooseOption(option);
    assert.deepEqual(first.shown, ['翻地块会得到什么'], '先播所选选项那句，不直接跳到应答');
    assert.equal(first.hidden, 1, '点选项先收按钮层');
    first.onTap();
    assert.deepEqual(first.shown, ['翻地块会得到什么', '点击地块，集齐碎片。'], '点继续播 replyId 应答');
    assert.deepEqual(first.played, [], '应答还没播完不许跳下一拍');
    first.onTap();
    assert.deepEqual(first.played, [1], '应答播完再点继续才进下一拍');

    // 只有选项这一拍 + click 步：播所选 → 播应答 → 报推进。
    const single = createView(1);
    single.canAdvance = true;
    single.chooseOption(option);
    single.onTap();
    assert.deepEqual(single.shown, ['翻地块会得到什么', '点击地块，集齐碎片。']);
    single.onTap();
    assert.deepEqual(single.played, [], '不存在的下一拍不跳');
    assert.equal(single.canAdvance, false, '最后一句点完报推进');

    // 没有应答的选项：播所选 → 下一拍。
    const noReply = createView(2);
    noReply.chooseOption({ ...option, reply: null });
    assert.deepEqual(noReply.shown, ['翻地块会得到什么']);
    noReply.onTap();
    assert.deepEqual(noReply.played, [1]);

    // 非 click 步末句（如 D19 这类不填 completeCond 的步）：应答播完点继续收层。
    const dismiss = createView(1);
    dismiss.chooseOption(option);
    dismiss.onTap();
    dismiss.onTap();
    assert.equal(dismiss.dismissed, 1);

    // 换步 / 播放新拍清掉暂存的应答，不能把上一步的选择带到下一拍。
    assert.match(view, /this\.chosenReply = null;/, '换步 / hide / dismiss 要清掉暂存应答');
    assert.match(view, /\n    hide\(\): void \{[\s\S]{0,1400}?this\.chosenReply = null;/);
    const playLine = view.slice(view.indexOf('private playLine(index: number): void {'),
        view.indexOf('private showLine(line: GuideDialogLine): void {'));
    assert.match(playLine, /this\.chosenReply = null;/, '新拍开始先清暂存应答');
});
