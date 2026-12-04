/**
 * 「卡牌详情」属性条刷光的单测。
 *
 * ## 盯住什么
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | A | 分层按尺寸**分轴**摊、节奏与升级成功页同一份曲线、六条错峰 | 静默 —— 光带压成一根针 / 六条同时亮成一块白 |
 * | B | 页面接线：同 key 不重播、光带插在行内部 0 位（文字之下）、update 有门闩、关窗拆条 | 静默 —— 每帧重放刷光 / 数字被白光糊掉 / 二次打开点到已销毁的帧 |
 *
 * `CardStatShine` 零 `cc`，可以直接 import 跑真函数。
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
    statShineLayersOf,
    statShineProgressOf,
    statShineSecondsOf,
    statShineVisualOf,
    STAT_SHINE_SECONDS,
    STAT_SHINE_STAGGER,
} from '../assets/script/app/card/CardStatShine';
import { shineOpacityAt, shineSweepAt, SLOT_BEAM_LAYERS } from '../assets/script/app/card/CardUpgradedTimeline';

const PAGE_TS = 'assets/script/app/card/CardUpgradePage.ts';
const PAGE_SRC = readFileSync(PAGE_TS, 'utf8');

/** 源码文本断言先剥注释：注释里写「不许出现第二处」是解释，不是实现。 */
const stripComments = (src: string): string => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

// ============================================================
// A. 纯口径
// ============================================================

test('A1｜分层：尺寸分轴摊（宽按 327/271、高按 42/65），色相与相对亮度不重定义', () => {
    const layers = statShineLayersOf(327, 42);
    assert.equal(layers.length, SLOT_BEAM_LAYERS.length, '三层同轴：外晕 / 白带 / 白热芯');
    assert.deepEqual(layers.map((layer) => layer.frame), SLOT_BEAM_LAYERS.map((layer) => layer.frame));
    assert.deepEqual(layers.map((layer) => layer.rgb), SLOT_BEAM_LAYERS.map((layer) => layer.rgb),
        '颜色照抄属性框那套中性白 —— 底框按品质换色，只有白光在四种底色上都读作「被照亮」');
    assert.deepEqual(layers.map((layer) => layer.alpha), SLOT_BEAM_LAYERS.map((layer) => layer.alpha));

    const ratioX = 327 / 271;
    assert.equal(layers[0].width, Math.round(150 * ratioX));
    assert.equal(layers[0].height, Math.round(96 * (42 / 65)));
    assert.equal(layers[1].width, Math.round(120 * ratioX));
    assert.equal(layers[1].height, 'area', '主带贴行高，分轴摊之后仍是 area');
    assert.equal(layers[2].width, Math.round(74 * ratioX));
    assert.equal(layers[2].height, Math.round(46 * (42 / 65)));

    // 反向判据：如果按「等比缩」（min(宽比, 高比) = 0.646）来摊，主带只剩 78 宽 —— 那是一条针。
    assert.ok(layers[1].width as number > 120, '主带必须比属性框那条更宽，不能缩成一根针');

    // 尺寸取不到时按基准走，不炸。
    const fallback = statShineLayersOf(0, 0);
    assert.deepEqual(fallback.map((layer) => layer.width), [150, 120, 74]);
});

test('A2｜进度：六条逐条起手、扫完即 -1（不许留一条永远在扫）', () => {
    assert.equal(statShineProgressOf(0, 0), 0, '第一条立刻起手');
    assert.equal(statShineProgressOf(0, 3), -1, '第四条此刻还没轮到');
    assert.ok(Math.abs(statShineProgressOf(3 * STAT_SHINE_STAGGER, 3)) < 1e-9, '第 n 条在 n×间隔处起手');
    assert.equal(statShineProgressOf(STAT_SHINE_SECONDS, 0), -1, '第一条扫完返回 -1');
    assert.equal(statShineProgressOf(STAT_SHINE_SECONDS * 0.5, 0), 0.5);
    assert.equal(statShineProgressOf(-1, 0), -1, '时钟没起也不算');
    assert.equal(statShineSecondsOf(0), 0);
    assert.ok(Math.abs(statShineSecondsOf(6) - (5 * STAT_SHINE_STAGGER + STAT_SHINE_SECONDS)) < 1e-9);
});

test('A3｜视觉量：位移与亮度都用升级成功页那两条曲线，不另写', () => {
    const mid = statShineVisualOf(STAT_SHINE_SECONDS * 0.5, 0);
    assert.ok(Math.abs(mid.sweep - shineSweepAt(0.5)) < 1e-9, '位移走缓进快出');
    assert.ok(Math.abs(mid.opacity - shineOpacityAt(0.5)) < 1e-9, '亮度走两端淡的梯形包络');
    assert.equal(mid.done, false);

    const head = statShineVisualOf(0, 0);
    assert.equal(head.opacity, 0, '0 进度必须全暗 —— 两端不淡会看到光带「凭空出现在边界」');
    assert.equal(head.sweep, 0);

    const tail = statShineVisualOf(STAT_SHINE_SECONDS, 0);
    assert.deepEqual(tail, { sweep: 1, opacity: 0, done: true });

    // 六条在同一时刻亮度不同 ⇒ 才读得出「一条条扫过去」。
    const at = STAT_SHINE_SECONDS * 0.4;
    const opacities = [0, 1, 2, 3, 4, 5].map((index) => statShineVisualOf(at, index).opacity);
    assert.ok(new Set(opacities.map((value) => Math.round(value * 100))).size >= 3, '至少三个不同的亮度');
    assert.equal(opacities[0] > opacities[5], true, '前面的先亮，后面的还暗着');
});

// ============================================================
// B. 页面接线（读源码文本，不 import 带 cc 的页面）
// ============================================================

test('B1｜同一个「卡 + 等级」只扫一次，换卡换档才重扫', () => {
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private startStatShine('), PAGE_SRC.indexOf('private beginStatShine('));
    assert.match(body, /if \(key === this\.statShineKey\) return;/, '同 key 直接返回 —— 每次状态刷新都重放会变成频闪');
    assert.match(body, /this\.statShineKey = key;/);
    const code = stripComments(PAGE_SRC);
    assert.match(code, /const key = `\$\{data\.cardId\}:\$\{data\.level\}`;/,
        'key 必须同时带卡 id 与等级：只带卡 id 时「升级成功回到本页」不会重扫');
    assert.match(code, /this\.startStatShine\(key\);/, '起扫用的是这一对 key');
});

test('B2｜光带插在属性行内部的下标 0：压着底色、又被数值文字盖住', () => {
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private createStatShine('), PAGE_SRC.indexOf('private startStatShine('));
    assert.match(body, /row\.insertChild\(node, 0\);/,
        '插在行节点内部 0 位 —— 插成行的兄弟会盖住数值文字（刷光是「扫过」，不是「糊一层白」）');
    assert.ok(!/insertChild\(node, [1-9]/.test(body));
    assert.match(body, /sprite\.sizeMode = Sprite\.SizeMode\.CUSTOM;/, 'CUSTOM 才能锁定光带尺寸');
});

test('B3｜贴图晚到要补扫：首帧 render 早于资源到位', () => {
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private async prepareStatShine('), PAGE_SRC.indexOf('private ensureStatShines('));
    assert.match(body, /if \(scope\.disposed \|\| !this\.alive\) return;/, 'await 之后要判失效');
    assert.match(body, /this\.ensureStatShines\(\);/);
    assert.match(body, /if \(this\.statShineKey && !this\.unlockHeld\) this\.beginStatShine\(\);/, '已经 render 过就补一次（且要守成功弹窗那道闸门）');
    assert.match(body, /\.catch\(\(\) => null\)/, '柔光拿不到要降级成纯白带，不能整段没有刷光');
});

test('B4｜update 有门闩：只在那 0.9 秒里跑，跑完停更', () => {
    const start = PAGE_SRC.indexOf('protected update()');
    const body = PAGE_SRC.slice(start, PAGE_SRC.indexOf('private renderDetail(', start));
    assert.match(body, /if \(!this\.statShinePlaying\) return;/, '常态不许每帧算');
    assert.match(body, /statShineSecondsOf\(this\.statShines\.length\)/, '总时长按条数算，不写死');
    // 换数字也压在同一个时间点上：扫完才写，不能和起扫同拍。
    const sweepEnd = body.indexOf('statShineSecondsOf(this.statShines.length)');
    assert.ok(body.indexOf('this.applyPendingStatSwap();') > sweepEnd,
        '`applyPendingStatSwap` 必须排在「扫完」那个判断之后 —— 否则又变回「先换数再扫光」');
    assert.match(stripComments(PAGE_SRC), /protected update\(\): void/, '不能收窄成 private（基类同签名）');
});

test('B6｜升级回场：数值先夹住，扫完再换（口径见 card-detail-layout 的行为用例）', () => {
    const render = PAGE_SRC.slice(PAGE_SRC.indexOf('render(data: ICardUpgradeViewState)'),
        PAGE_SRC.indexOf('private get alive'));
    assert.match(render, /if \(data\.level > this\.renderedLevel\) this\.statSwapArmed = true;/,
        '只有「同一张卡、等级涨了」才夹数值 —— 换卡 / 常态刷新都照写');
    assert.match(render, /this\.renderDetail\(data\.detail, holdStats\);/,
        '夹住的开关要传进 renderDetail，否则数字照样立刻换新');
    assert.match(render, /if \(holdStats && data\.detail\) this\.pendingStatSwap = data\.detail\.stats;/);

    const detail = PAGE_SRC.slice(PAGE_SRC.indexOf('private renderDetail('),
        PAGE_SRC.indexOf('private renderChain('));
    assert.match(detail, /private renderDetail\(detail: CardDetailPresentation \| null, deferStats = false\): void/);
    assert.match(detail, /if \(!deferStats\) \{\n\s+const values = this\.statValueLabels\(\);/,
        '六个框的写入必须整块受 deferStats 管');
    assert.match(detail, /if \(!deferStats\) \{\n\s+for \(const label of this\.statValueLabels\(\)\.values\(\)\) label\.string = '--';/,
        '详情没到时也不许先写 `--`：那一拍正是「升级确认、旧值该留着」的时候');

    const reset = PAGE_SRC.slice(PAGE_SRC.indexOf('private resetStatShine('),
        PAGE_SRC.indexOf('private async prepareStatShine('));
    assert.match(reset, /this\.pendingStatSwap = null;/, '关窗 / 重开要把上一轮夹着的数值一起丢掉');

    // 成功弹窗盖着时不许起扫，否则光连数字一起换在弹窗底下。
    const prepare = PAGE_SRC.slice(PAGE_SRC.indexOf('private async prepareStatShine('),
        PAGE_SRC.indexOf('private ensureStatShines('));
    assert.match(prepare, /if \(this\.statShineKey && !this\.unlockHeld\) this\.beginStatShine\(\);/,
        '贴图晚到的补扫也要守闸门');
    assert.match(prepare, /this\.applyPendingStatSwap\(\);/, '贴图彻底失败时不能把数字永久压在旧值上');
});

test('B5｜关窗拆条：贴图随资源作用域释放，留着就是「帧已销毁」的僵尸', () => {
    const body = PAGE_SRC.slice(PAGE_SRC.indexOf('private resetStatShine('), PAGE_SRC.indexOf('private async prepareStatShine('));
    assert.match(body, /streak\.node\.destroy\(\)/);
    assert.match(body, /this\.statShines\.length = 0;/);
    assert.match(body, /this\.statShineFrames = null;/);
    assert.match(stripComments(PAGE_SRC), /onOpen\(\): void[\s\S]*?this\.resetStatShine\(\);/,
        'onOpen 必须先拆上一轮的条（弹窗实例复用时会拿到已释放的帧）');
});
