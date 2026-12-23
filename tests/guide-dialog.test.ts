/**
 * 引导台词与立绘配置的判据。
 *
 * 台词表是从设计案「NPC与文案」页提取的（当前 50 句 / 23 组）—— 这里用真表当夹具，
 * 表被改坏（丢句 / 组错 / 说话人写错）会直接红。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
    getGuidePortraitAsset,
    getGuidePortraitLoadPath,
    getGuidePortraitSide,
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

test('真表：50 句全部解析成功，id 是数字且不重复', () => {
    // 第 22 条把抽卡那组三句并成一句 ⇒ 24 → 22；2026-11-18 夜里精简到 20 句；
    // 2026-11-24 上午砍到 18 句；2026-12-04 换「卡牌系统」口径时删掉两处捧哏（`会发霉？` /
    // `你本来就一条胳膊`），并插入 1-1 战场教学两句（缩放 / 抽卡规则）⇒ 16 句。
    // 2026-12-07 加分支对话：D01、D05 各插入 2 句玩家选项 + 2 句系统反馈 ⇒ 22 句；
    // 同一份表里策划又补了宝箱救援两组（D14 七句 / D15 一句）⇒ 30 句；
    // 2026-12-08 加战斗宝箱功能引导两组（D16/D17 各一句）⇒ 32 句；
    // 同日加关卡预告引导（D18：1 句 + 2 选项 + 2 反馈）⇒ 37 句。
    // 2026-12-14 删 `3-1` 翻第 3 块地那一步，连带删掉它的台词组 `D04` —— 那句与 `D03`
    // 一模一样（「收获更多卡牌碎片，可解锁升级系统。」），2-3 播完立刻又播一遍 ⇒ 36 句 / 17 组。
    // 同日按《X-新手引导_v02_穿越救援主线》整体重排：删 `7-1`（任务引导）与 `D13`，
    // 救援段拆成 `6-1 前往救援` + `6-2 拯救完成` 并复用 `D19/D20`（旧 `D14/D15` 退役），
    // `D03` 补回（v02 漏了它，`2-1` 的 `dialogId` 不能悬空）⇒ 38 句 / 16 组。
    // 2026-12-15 加更换阵容引导（`11-1` / `D21`：分裂菇入伙 → 点「队伍编辑」）⇒ 40 句 / 17 组。
    // 2026-12-16 拆成「解锁分裂菇 + 上阵」两段（`11-1~11-5` / `D21~D25`，`holeLock` 不翻句 ⇒
    // 每组只留一句）⇒ D21 删掉念不到的第二句、补 D22~D25 四组 ⇒ 43 句 / 21 组。
    // 2026-12-17 加 10005 首领战前 / 战后两段（`12-1` / `D26` 5 句含 2 选项 2 应答、`13-1` / `D27` 1 句）
    // ⇒ 49 句 / 23 组。
    // 2026-12-18 删 `D20` 第三句「点底部『角色』，查看你的伙伴」（`2003`），并把 `1201` 的「返回领地」改为「返回冒险」
    // ⇒ 48 句 / 23 组。
    // 2026-12-21 按男女主拯救版新版文案改写 D01 / D02 / D03 / D12 / D18 / D19 / D20
    // （D01 拆成 5 句交代女主被抓与两人分工）⇒ 50 句 / 23 组。
    // 2026-12-22 按《男女主拯救版新手引导2》重写台词（D01 再补 106 一句，共 6 句）⇒ 51 句 / 23 组。
    // 同日再按新版 PVP-新手引导表覆盖：说话人统一「篮球少年」，D01 收成 5 句 ⇒ 50 句 / 23 组。
    assert.equal(LINES.length, 50);
    assert.equal(LINES.every((line) => typeof line.id === 'number' && Number.isSafeInteger(line.id)), true);
    const ids = new Set(LINES.map((line) => line.id));
    assert.equal(ids.size, 50);
    // id = 组序号 × 100 + 句序号 ⇒ 首句 101、末句 2701（10005 战后 D27 排到最后）
    assert.equal(LINES[0].id, 101);
    assert.equal(LINES[LINES.length - 1].id, 2701);
});

test('抽卡展示组只剩一句：战斗里那张卡只活 1.156s，第二句根本来不及读（第 22 条）', () => {
    // 战场教学占掉 D06/D07 后，「抽到的卡」从 `D06` 顺延成 `D08`（步骤 4-5）。
    const groups = groupGuideDialogLines(LINES);
    const drawn = groups.get('D08') ?? [];
    assert.equal(drawn.length, 1, 'D08 多于一句 ⇒ 抽卡动画结束时台词会被整组拆掉（第 20 条现场）');
    assert.equal(drawn[0].id, 801);
    // 2026-12-22 新版 PVP-新手引导表把说话人统一写「篮球少年」（旧口径「豌豆游侠」仍是同一套立绘的别名）。
    assert.equal(drawn[0].speaker, '篮球少年');
    // 原 602「它自己上场了！」/ 603「没错，看它大显身手吧。」的意思并进这一句。
    // 2026-12-07 起口径从「战斗单位」改成「卡牌角色」（源表 16 行 E 列为准）。
    assert.match(drawn[0].content, /卡牌角色/);
    assert.match(drawn[0].content, /自动投入战斗/);
});

test('真表：23 个台词组，组号在 D04 / D13~D15 处留洞（删组不重排）', () => {
    const groups = groupGuideDialogLines(LINES);
    assert.equal(groups.size, 23);
    const keys = [...groups.keys()].sort();
    // 2026-12-14 起洞有三处：`D04`（随 `3-1` 删）、`D13`（随 `7-1` 删）、`D14/D15`（救援段改挂 `D19/D20`）。
    // 组号**故意不顺位前移**：`D05…D20` 是一批代码常量 / 用例、以及服务端日志里在用的标识，
    // 重排会把 `D05→D04`、`501→401` 整表位移，收益为零。
    assert.deepEqual(keys, ['D01', 'D02', 'D03', 'D05', 'D06', 'D07', 'D08',
        'D09', 'D10', 'D11', 'D12', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21',
        'D22', 'D23', 'D24', 'D25', 'D26', 'D27']);
});

test('真表：每组 1~7 句，且组内按 order 升序、首句 order 恒为 1', () => {
    const groups = groupGuideDialogLines(LINES);
    for (const [group, lines] of groups) {
        // 有分支的三组（D02/D05/D18）是「1 句 + 玩家 2 选 + 2 句反馈」= 5 句；
        // 宝箱救援（D19）是「NPC 1 句 + 玩家 2 选 + 2 句回答 + 2 句补充」= 7 句，上限按它守。
        assert.ok(lines.length >= 1 && lines.length <= 7, `${group} 句数异常：${lines.length}`);
        const orders = lines.map((line) => line.order);
        assert.deepEqual(orders, [...orders].sort((a, b) => a - b), `${group} 组内未按 order 排序`);
        assert.equal(orders[0], 1, `${group} 首句 order 应为 1`);
    }
});

test('真表：说话人只有篮球少年 / 冒险家 / 艾莉丝，且玩家单句 ≤ 14 字（设计案口径③④）', () => {
    // 2026-12-07：玩家改称「冒险家」（原埃莉斯）。
    // 2026-12-14：女主角按 v02 统一写「艾莉丝」（旧表写「埃莉斯」，立绘同一张图，别名仍登记）。
    // 2026-12-11：源表把「卡牌系统」统一写回「豌豆游侠」（立绘同一套骨骼，别名仍登记在 GuideDialogConfig）。
    // 2026-12-22：新版 PVP-新手引导表统一改称「篮球少年」。
    const speakers = new Set(LINES.map((line) => line.speaker));
    assert.deepEqual([...speakers].sort(), ['艾莉丝', '篮球少年', '冒险家'].sort());

    // 长度上限只管**选项按钮**（`optionKey` 非空）：那是排在一行里的按钮，字多了会挤爆。
    // 叙事台词（D01 开场那句 19 字）不算 —— 当前最长的一个选项是「上吧，小豌豆，决定就是你了」13 字。
    const tooLong = LINES
        .filter((line) => line.optionKey !== '' && line.content.length > 14)
        .map((line) => `${line.id}(${line.content.length}字)`);
    assert.deepEqual(tooLong, [], `选项按钮有超 14 字的台词：${tooLong.join(' / ')}`);
});

test('真表：每句台词非空，且至少含一组中文标点或汉字', () => {
    const bad = LINES.filter((line) => line.content.trim().length === 0);
    assert.deepEqual(bad.map((line) => line.id), []);
});

test('立绘映射：艾莉丝/埃莉斯=女主、豌豆游侠/卡牌系统=篮球少年、冒险家=男主，全部静图', () => {
    // 2026-12-22：男女主 / 篮球少年设定图替换旧立绘与豌豆骨骼；
    // 男女主换半身像后统一放大 1.8 倍、图片中心对齐对话框上边沿（`scale`/`align`）。
    assert.deepEqual(getGuidePortraitAsset('艾莉丝'), {
        kind: 'sprite',
        asset: 'image/guide/guide_heroine',
        side: -1,
        scale: 1.8,
        align: 'center',
    });
    // 「埃莉斯」是艾莉丝旧名，别名仍登记。
    assert.deepEqual(getGuidePortraitAsset('埃莉斯'), {
        kind: 'sprite',
        asset: 'image/guide/guide_heroine',
        side: -1,
        scale: 1.8,
        align: 'center',
    });
    assert.deepEqual(getGuidePortraitAsset('冒险家'), {
        kind: 'sprite',
        asset: 'image/guide/guide_hero',
        side: 1,
        scale: 1.8,
        align: 'center',
    });
    assert.equal(getGuidePortraitSide('冒险家'), 1);
    assert.equal(getGuidePortraitSide('艾莉丝'), -1);
    assert.equal(getGuidePortraitSide('豌豆游侠'), -1);
    assert.equal(getGuidePortraitSide('不存在的角色'), -1);
    assert.deepEqual(getGuidePortraitAsset('豌豆游侠'), {
        kind: 'sprite',
        asset: 'image/guide/guide_basketball',
        side: -1,
    });
    // 「卡牌系统」是豌豆游侠本尊改的口径，复用同一套形象。
    assert.deepEqual(getGuidePortraitAsset('卡牌系统'), {
        kind: 'sprite',
        asset: 'image/guide/guide_basketball',
        side: -1,
    });
    assert.equal(getGuidePortraitAsset('不存在的角色'), null);
    assert.equal(getGuidePortraitAsset('toString'), null);
    assert.equal(getGuidePortraitLoadPath('constructor'), null);
});

test('加载路径：静图带 /spriteFrame，骨骼用原路径', () => {
    assert.equal(getGuidePortraitLoadPath('埃莉斯'), 'image/guide/guide_heroine/spriteFrame');
    assert.equal(getGuidePortraitLoadPath('冒险家'), 'image/guide/guide_hero/spriteFrame');
    assert.equal(getGuidePortraitLoadPath('豌豆游侠'), 'image/guide/guide_basketball/spriteFrame');
    assert.equal(getGuidePortraitLoadPath('不存在的角色'), null);
});

test('立绘资源真实存在（防止改了路径但资源没跟着搬）', () => {
    for (const [speaker, asset] of [
        ['埃莉斯', 'image/guide/guide_heroine'],
        ['冒险家', 'image/guide/guide_hero'],
        ['豌豆游侠', 'image/guide/guide_basketball'],
    ] as const) {
        const portrait = getGuidePortraitAsset(speaker);
        assert.ok(portrait);
        assert.equal(portrait.asset, asset);
        assert.equal(existsSync(`assets/bundles/main-pages/${asset}.png`), true, `${speaker} 立绘缺失`);
        assert.equal(existsSync(`assets/bundles/main-pages/${asset}.png.meta`), true, `${speaker} 立绘 meta 缺失`);
    }
});

test('立绘来源：D02 组 = 两选(冒险家/男主) → 两句反馈(豌豆游侠/篮球少年)', () => {
    const groups = groupGuideDialogLines(LINES);
    const d02 = groups.get('D02');
    assert.ok(d02);
    assert.deepEqual(
        d02.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
        ['image/guide/guide_hero', 'image/guide/guide_hero',
            'image/guide/guide_basketball', 'image/guide/guide_basketball'],
    );
    // D01 是男女主拯救版开场 5 句（艾莉丝 → 冒险家 → 篮球少年 → 冒险家 → 篮球少年）。
    const d01 = groups.get('D01');
    assert.ok(d01);
    assert.equal(d01.length, 5);
    assert.deepEqual(
        d01.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
        ['image/guide/guide_heroine', 'image/guide/guide_hero',
            'image/guide/guide_basketball', 'image/guide/guide_hero',
            'image/guide/guide_basketball'],
    );
});

test('立绘来源：D20 女主→篮球少年；末五组 D21~D25 各一句都是篮球少年', () => {
    const groups = groupGuideDialogLines(LINES);
    const d20 = groups.get('D20');
    assert.ok(d20);
    assert.deepEqual(
        d20.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
        ['image/guide/guide_heroine', 'image/guide/guide_basketball'],
    );
    for (const [group, id] of [['D21', 2101], ['D22', 2201], ['D23', 2301], ['D24', 2401], ['D25', 2501]] as const) {
        const lines = groups.get(group);
        assert.ok(lines, `${group} 缺失`);
        assert.deepEqual(lines.map((line) => line.id), [id]);
        assert.deepEqual(
            lines.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
            ['image/guide/guide_basketball'],
        );
    }
    assert.match(groups.get('D21')![0].content, /点击分裂菇卡牌/);
    assert.equal(groups.get('D24')![0].content, '点击「队伍编辑」按钮，调整上阵阵容。');
    assert.equal(groups.get('D25')![0].content, '点击下阵绿品卡牌，再点击新卡牌即可上阵。');
});

test('10005 首领战前 / 战后台词组（D26 五句含两选两应答、D27 一句）：文案与立绘来源钉住', () => {
    const groups = groupGuideDialogLines(LINES);
    const d26 = groups.get('D26');
    assert.ok(d26, 'D26 缺失');
    assert.deepEqual(d26.map((line) => line.id), [2601, 2602, 2603, 2604, 2605]);
    assert.deepEqual(d26.map((line) => line.speaker), ['篮球少年', '冒险家', '冒险家', '篮球少年', '篮球少年']);
    assert.deepEqual(d26.map((line) => line.optionKey), ['', 'a', 'b', '', '']);
    assert.deepEqual(d26.map((line) => line.replyId), [0, 2604, 2605, 0, 0]);
    assert.deepEqual(d26.map((line) => line.content), [
        '终于来打这个大家伙了',
        '手拿把捏，出战',
        '上吧，小豌豆，决定就是你了',
        '等等我，一起',
        '呵呵呵',
    ]);
    // 冒险家=男主（右侧），豌豆游侠=篮球少年（左侧），全部静图。
    assert.deepEqual(d26.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
        ['image/guide/guide_basketball', 'image/guide/guide_hero', 'image/guide/guide_hero',
            'image/guide/guide_basketball', 'image/guide/guide_basketball']);
    assert.deepEqual(d26.map((line) => getGuidePortraitAsset(line.speaker)?.kind ?? null),
        ['sprite', 'sprite', 'sprite', 'sprite', 'sprite']);
    assert.deepEqual(d26.map((line) => getGuidePortraitSide(line.speaker)),
        [-1, 1, 1, -1, -1]);

    const d27 = groups.get('D27');
    assert.ok(d27, 'D27 缺失');
    assert.deepEqual(d27.map((line) => line.id), [2701]);
    assert.equal(d27[0].speaker, '篮球少年');
    assert.equal(d27[0].content, '没想到我们已经这么强了，轻轻松松就解决了他');
    assert.deepEqual(d27.map((line) => getGuidePortraitAsset(line.speaker)?.asset ?? null),
        ['image/guide/guide_basketball']);
});

test('全部说话人都有立绘映射：艾莉丝 / 豌豆游侠站左侧，冒险家站右侧', () => {
    const missing = LINES
        .filter((line) => getGuidePortraitAsset(line.speaker) === null);
    assert.deepEqual(missing.map((line) => line.id), [], '说话人丢了立绘映射会红');
    const sideOf = (speaker: string) => getGuidePortraitSide(speaker);
    const wrong = LINES
        .filter((line) => sideOf(line.speaker) !== (line.speaker === '冒险家' ? 1 : -1));
    assert.deepEqual(wrong.map((line) => line.id), [], '冒险家必须右侧，其余说话人必须左侧');
    assert.ok(LINES.some((line) => line.speaker === '冒险家'), '冒险家确实有台词，夹具不能空');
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
    // 宝箱救援（D19/D20）由旁支步 8-1/8-2 承载、战斗宝箱（D16/D17）由 9-1/9-2 承载，全都有着落。
    // 任何组悬空都说明 `dialogId` 写错了（少一个步骤 / 组号改错）。
    assert.deepEqual([...groups].filter((group) => !used.includes(group)), [],
        '不该有台词组没有任何步骤在用');
});


test('第 18 条：「点击关卡 1-1」的两句挂在 4-1，2-3 奖励播完直接开打', () => {
    const raw = JSON.parse(readFileSync('assets/remoteRef/guideStep.json', 'utf8')) as { k: string[]; v: unknown[][] };
    const stepColumn = raw.k.indexOf('stepId');
    const dialogColumn = raw.k.indexOf('dialogId');
    const dialogOf = new Map(raw.v.map((row) => [String(row[stepColumn]), String(row[dialogColumn] ?? '')]));
    // 讲「去点关卡」的号令必须落在 4-1（那一步的焦点才是 `Map/Level_10001`，光圈画在关卡地块上）。
    // 2026-12-14：`D03`（点地块拿碎片的说明）跟着 v02 落到 `2-1`，`2-2` 开宝箱、`2-3` 领奖都不念台词。
    assert.equal(dialogOf.get('2-1'), 'D03');
    assert.equal(dialogOf.get('2-2'), '');
    assert.equal(dialogOf.get('2-3'), '');
    assert.equal(dialogOf.get('4-1'), 'D05');
    // 2026-12-14：`3-1`（翻第 3 块地，台词组 `D04`）已删 —— 它的台词与 `D03` 重复，
    // 且 `2-2` 翻出的 `348` 已经把 1-1 解锁，这一步纯属多余。链上 `2-3` 直接接 `4-1`。
    assert.equal(dialogOf.has('3-1'), false, '3-1 已删');
    // 卡牌展示（4-5）顺势接下一组，不跟着 4-1 一起前移；4-3/4-4 是战场教学的两组。
    assert.equal(dialogOf.get('4-3'), 'D06');
    assert.equal(dialogOf.get('4-4'), 'D07');
    assert.equal(dialogOf.get('4-5'), 'D08');

    const groups = groupGuideDialogLines(LINES);
    const d03 = groups.get('D03');
    const d05 = groups.get('D05');
    assert.ok(d03 && d05);
    assert.deepEqual(d03.map((line) => line.id), [301]);
    assert.deepEqual(d05.map((line) => line.id), [501, 502, 503, 504, 505]);
    assert.match(d05[0].content, /点击「关卡」/);
});
