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

test('真表 D01：世界观开场是纯线性三句，一句一拍', () => {
    const beats = buildGuideDialogScript(GROUPS.get('D01') ?? []);
    assert.deepEqual(beats.map(beat => beat.kind), ['line', 'line', 'line']);
    assert.deepEqual(beats.map(beat => beat.kind === 'line' && beat.line.id), [101, 102, 103]);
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
    assert.match(view, /this\.node\.addChild\(layer\);/, '选项层最后加 ⇒ 压在 Blocker / 遮罩之上，按钮才点得到');
});

test('选项期间不自动推进、点空白不推进', () => {
    const view = readFileSync('assets/script/app/guide/ui/GuideDialogView.ts', 'utf8');
    assert.match(view, /private onTap\(\): void \{\n        if \(this\.choicesVisible\) return;/,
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
