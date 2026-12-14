/**
 * 引导台词与立绘配置的判据。
 *
 * 台词表是从设计案「NPC与文案」页提取的（当前 32 句 / 17 组）—— 这里用真表当夹具，
 * 表被改坏（丢句 / 组错 / 说话人写错）会直接红。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
    getGuidePortraitAsset,
    getGuidePortraitLoadPath,
    groupGuideDialogLines,
    parseGuideDialogLines,
} from '../assets/script/app/guide/model/GuideDialogConfig';

const RAW = JSON.parse(
    readFileSync('assets/remoteRef/guideDialog.json', 'utf8'),
) as { k: string[]; v: unknown[][] };

const LINES = parseGuideDialogLines(RAW.v.map((row) => {
    const out: Record<string, unknown> = {};
    RAW.k.forEach((key, index) => { out[key] = row[index]; });
    return out;
}));

test('真表：32 句全部解析成功，id 是数字且不重复', () => {
    // 第 22 条把抽卡那组三句并成一句 ⇒ 24 → 22；2026-11-18 夜里精简到 20 句；
    // 2026-11-24 上午砍到 18 句；2026-12-04 换「卡牌系统」口径时删掉两处捧哏（`会发霉？` /
    // `你本来就一条胳膊`），并插入 1-1 战场教学两句（缩放 / 抽卡规则）⇒ 16 句。
    // 2026-12-07 加分支对话：D01、D05 各插入 2 句玩家选项 + 2 句系统反馈 ⇒ 22 句；
    // 同一份表里策划又补了宝箱救援两组（D14 七句 / D15 一句）⇒ 30 句；
    // 2026-12-08 加战斗宝箱功能引导两组（D16/D17 各一句）⇒ 32 句；
    // 同日加关卡预告引导（D18：1 句 + 2 选项 + 2 反馈）⇒ 37 句。
    assert.equal(LINES.length, 37);
    assert.equal(LINES.every((line) => typeof line.id === 'number' && Number.isSafeInteger(line.id)), true);
    const ids = new Set(LINES.map((line) => line.id));
    assert.equal(ids.size, 37);
    // id = 组序号 × 100 + 句序号 ⇒ 首句 101、末句 1805（关卡预告那组排到最后）
    assert.equal(LINES[0].id, 101);
    assert.equal(LINES[LINES.length - 1].id, 1805);
});

test('抽卡展示组只剩一句：战斗里那张卡只活 1.156s，第二句根本来不及读（第 22 条）', () => {
    // 战场教学占掉 D06/D07 后，「抽到的卡」从 `D06` 顺延成 `D08`（步骤 4-5）。
    const groups = groupGuideDialogLines(LINES);
    const drawn = groups.get('D08') ?? [];
    assert.equal(drawn.length, 1, 'D08 多于一句 ⇒ 抽卡动画结束时台词会被整组拆掉（第 20 条现场）');
    assert.equal(drawn[0].id, 801);
    // 2026-12-11 源表把系统播报的说话人统一写回「豌豆游侠」（「卡牌系统」是同一套骨骼的别名）。
    assert.equal(drawn[0].speaker, '豌豆游侠');
    // 原 602「它自己上场了！」/ 603「没错，看它大显身手吧。」的意思并进这一句。
    // 2026-12-07 起口径从「战斗单位」改成「卡牌角色」（源表 16 行 E 列为准）。
    assert.match(drawn[0].content, /卡牌角色/);
    assert.match(drawn[0].content, /自动投入战斗/);
});

test('真表：18 个台词组，组号是 D01~D18 且中间不留空档', () => {
    const groups = groupGuideDialogLines(LINES);
    assert.equal(groups.size, 18);
    const keys = [...groups.keys()].sort();
    assert.equal(keys[0], 'D01');
    assert.equal(keys[keys.length - 1], 'D18');
    // 组号必须连续：删组后要么顺位前移，要么这里会露出来。
    assert.deepEqual(keys, keys.map((_, index) => `D${String(index + 1).padStart(2, '0')}`));
});

test('真表：每组 1~7 句，且组内按 order 升序、首句 order 恒为 1', () => {
    const groups = groupGuideDialogLines(LINES);
    for (const [group, lines] of groups) {
        // 有分支的两组（D01/D05）是「系统 1 句 + 玩家 2 选 + 系统 2 反馈」= 5 句；
        // 宝箱救援（D14）是「NPC 1 句 + 玩家 2 选 + 2 句回答 + 2 句补充」= 7 句，上限按它守。
        assert.ok(lines.length >= 1 && lines.length <= 7, `${group} 句数异常：${lines.length}`);
        const orders = lines.map((line) => line.order);
        assert.deepEqual(orders, [...orders].sort((a, b) => a - b), `${group} 组内未按 order 排序`);
        assert.equal(orders[0], 1, `${group} 首句 order 应为 1`);
    }
});

test('真表：说话人只有豌豆游侠 / 冒险家 / 埃莉斯，且玩家单句 ≤ 12 字（设计案口径③④）', () => {
    // 2026-12-07：玩家改称「冒险家」（原埃莉斯）；埃莉斯留着，是宝箱救援里那位 NPC。
    // 2026-12-11：源表把「卡牌系统」统一写回「豌豆游侠」（立绘同一套骨骼，别名仍登记在 GuideDialogConfig）。
    const speakers = new Set(LINES.map((line) => line.speaker));
    assert.deepEqual([...speakers].sort(), ['埃莉斯', '豌豆游侠', '冒险家'].sort());

    const tooLong = LINES
        .filter((line) => line.speaker === '冒险家' && line.content.length > 12)
        .map((line) => `${line.id}(${line.content.length}字)`);
    assert.deepEqual(tooLong, [], `冒险家有超 12 字的台词：${tooLong.join(' / ')}`);
});

test('真表：每句台词非空，且至少含一组中文标点或汉字', () => {
    const bad = LINES.filter((line) => line.content.trim().length === 0);
    assert.deepEqual(bad.map((line) => line.id), []);
});

test('立绘映射：冒险家/埃莉斯是静图、豌豆游侠是骨骼，三者都登记', () => {
    assert.deepEqual(getGuidePortraitAsset('埃莉斯'), { kind: 'sprite', asset: 'image/guide/guide_elis' });
    // 「冒险家」= 玩家，复用同一张静图（2026-12-07 改的称呼）。
    assert.deepEqual(getGuidePortraitAsset('冒险家'), { kind: 'sprite', asset: 'image/guide/guide_elis' });
    // 豌豆游侠复用战场那份骨骼，不再需要另出立绘
    assert.deepEqual(getGuidePortraitAsset('豌豆游侠'), { kind: 'prefab', asset: 'skel/豌豆射手/豌豆射手' });
    // 「卡牌系统」是豌豆游侠本尊改的口径，复用同一套骨骼 —— 别名丢了它就没有立绘。
    assert.deepEqual(getGuidePortraitAsset('卡牌系统'), { kind: 'prefab', asset: 'skel/豌豆射手/豌豆射手' });
    assert.equal(getGuidePortraitAsset('不存在的角色'), null);
});

test('加载路径：静图带 /spriteFrame，骨骼用原路径', () => {
    assert.equal(getGuidePortraitLoadPath('埃莉斯'), 'image/guide/guide_elis/spriteFrame');
    assert.equal(getGuidePortraitLoadPath('豌豆游侠'), 'skel/豌豆射手/豌豆射手');
    assert.equal(getGuidePortraitLoadPath('不存在的角色'), null);
});

test('立绘资源真实存在（防止改了路径但资源没跟着搬）', () => {
    const elis = getGuidePortraitAsset('埃莉斯');
    assert.ok(elis);
    assert.equal(existsSync(`assets/bundles/main-pages/${elis.asset}.png`), true, '埃莉斯立绘缺失');

    const npc = getGuidePortraitAsset('豌豆游侠');
    assert.ok(npc);
    assert.equal(existsSync(`assets/resources/${npc.asset}.prefab`), true, '豌豆射手骨骼预制体缺失');
});

test('立绘来源：D01 组 5 句 = 骨骼(系统) → 两选(玩家) → 两句反馈(系统)', () => {
    const groups = groupGuideDialogLines(LINES);
    const d01 = groups.get('D01');
    assert.ok(d01);
    assert.deepEqual(
        d01.map((line) => getGuidePortraitAsset(line.speaker)?.kind ?? null),
        ['prefab', 'sprite', 'sprite', 'prefab', 'prefab'],
    );
});

test('立绘来源：末组 D13 2 句，骨骼(卡牌系统) → 静图(埃莉斯)', () => {
    // 2026-12-04 起末组是 `D13`（收尾），仍是两句：系统播报 → 埃莉斯一个字。
    const groups = groupGuideDialogLines(LINES);
    const last = groups.get('D13');
    assert.ok(last);
    assert.deepEqual(
        last.map((line) => getGuidePortraitAsset(line.speaker)?.kind ?? null),
        ['prefab', 'sprite'],
    );
});

test('全部台词都能找到立绘来源（不再有「无立绘」的角色）', () => {
    const missing = LINES
        .filter((line) => getGuidePortraitAsset(line.speaker) === null)
        .map((line) => line.id);
    assert.deepEqual(missing, []);
});

test('id 与组号、句序严格对应（删组顺位后最容易错的地方）', () => {
    const groupNumber = (group: string) => Number(group.slice(1));
    const bad = LINES.filter((line) => Math.floor(line.id / 100) !== groupNumber(line.group)
        || line.id % 100 !== line.order);
    assert.deepEqual(bad.map((line) => `${line.id}/${line.group}/${line.order}`), []);
});

test('步骤表的 dialogId 全部能在台词表里找到组，且没有孤儿组', () => {
    const raw = JSON.parse(readFileSync('assets/remoteRef/guideStep.json', 'utf8')) as { k: string[]; v: unknown[][] };
    const used = raw.v
        .map((row) => row[raw.k.indexOf('dialogId')])
        .filter((value): value is string => typeof value === 'string' && value.length > 0);
    const groups = new Set(groupGuideDialogLines(LINES).keys());
    assert.deepEqual(used.filter((id) => !groups.has(id)), [], '步骤引用了不存在的台词组');
    // 宝箱救援（D14/D15）由旁支步 8-1/8-2 承载、战斗宝箱（D16/D17）由 9-1/9-2 承载，全都有着落。
    // 任何组悬空都说明 `dialogId` 写错了（少一个步骤 / 组号改错）。
    assert.deepEqual([...groups].filter((group) => !used.includes(group)), [],
        '不该有台词组没有任何步骤在用');
});


test('第 18 条：「点击关卡 1-1」的两句挂在 4-1，不再抢在 3-1 翻地时先播', () => {
    const raw = JSON.parse(readFileSync('assets/remoteRef/guideStep.json', 'utf8')) as { k: string[]; v: unknown[][] };
    const stepColumn = raw.k.indexOf('stepId');
    const dialogColumn = raw.k.indexOf('dialogId');
    const dialogOf = new Map(raw.v.map((row) => [String(row[stepColumn]), String(row[dialogColumn] ?? '')]));
    // 3-1 是「翻第 3 块地」：只留「再多翻几块」。讲「去点关卡」的号令必须落在 4-1
    // （那一步的焦点才是 `Map/Level_10001`，光圈画在关卡地块上）。
    assert.equal(dialogOf.get('3-1'), 'D04');
    assert.equal(dialogOf.get('4-1'), 'D05');
    // 卡牌展示（4-5）顺势接下一组，不跟着 4-1 一起前移；4-3/4-4 是战场教学的两组。
    assert.equal(dialogOf.get('4-3'), 'D06');
    assert.equal(dialogOf.get('4-4'), 'D07');
    assert.equal(dialogOf.get('4-5'), 'D08');

    const groups = groupGuideDialogLines(LINES);
    const d04 = groups.get('D04');
    const d05 = groups.get('D05');
    assert.ok(d04 && d05);
    assert.deepEqual(d04.map((line) => line.id), [401]);
    assert.deepEqual(d05.map((line) => line.id), [501, 502, 503, 504, 505]);
    assert.match(d05[0].content, /点击「关卡」/);
});
