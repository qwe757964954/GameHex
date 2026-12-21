import { readTerritorySource } from './helpers/territory-source';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import {
    territoryPrerequisiteFocus,
    territoryPrerequisiteText,
} from '../assets/script/app/territory/model/TerritoryPrerequisite';
import { assetPath } from './helpers/asset-paths';

/**
 * 需求（2026-12-07）：
 *
 * > 点击地块提示前置地块未解锁时，镜头移动到对应的地块，并将其居中；
 * > 播放对应的宝箱抖动动画或地块抖动动画
 *
 * 三件事必须由**同一次选择**给出，否则会出现「提示说 1-1、镜头飞到宝箱」：
 * ① 哪一格（`cellId`）→ 页面 `scrollToCell`；② 是不是宝箱 → 视图选抖动形态；
 * ③ 那句提示文案 → 模型 `showTip`。
 *
 * 判据分四层：拼装（纯函数）、与文案同源（真表全扫）、接线（模型 → 控制器 → 页面 → 视图）。
 */

// ---------------------------------------------------------------------------
// ① 纯函数：选法与文案完全同步
// ---------------------------------------------------------------------------

const stageLocked = (cellId: number, label: string) => ({ cellId, isChest: false, label });

test('★★★一个前置都没有 ⇒ 没有焦点格（不发命令、不挪镜头）', () => {
    assert.equal(territoryPrerequisiteFocus([], [], new Map()), null);
});

test('★★★宝箱前置 ⇒ 焦点是那只宝箱，抖动形态是「宝箱跳」', () => {
    const sites = [
        { id: 'fixedResource_1', cellId: 40, footprint: [40], type: 'fixedResource' },
        { id: 'stage_1', cellId: 11, footprint: [11], type: 'stage' },
    ] as never;
    const focus = territoryPrerequisiteFocus([40], sites, new Map());
    assert.ok(focus);
    assert.equal(focus.cellId, 40);
    assert.equal(focus.isChest, true, '宝箱格要抖宝箱（原地跳），不是整块抖');
    assert.equal(focus.text, '前置宝箱未打开');
});

test('★★★关卡前置 ⇒ 焦点是那一格，抖动形态是「地块抖」', () => {
    const sites = [{ id: 'stage_1', cellId: 11, footprint: [11], type: 'stage' }] as never;
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [11, { chapterId: 1, stage: 1 } as unknown as TerritoryCampaignStage],
    ]);
    const focus = territoryPrerequisiteFocus([11], sites, stageByCell);
    assert.ok(focus);
    assert.equal(focus.cellId, 11);
    assert.equal(focus.isChest, false);
    assert.equal(focus.text, '1-1 关卡通关后解锁');
});

test('★★前置格是同站点的兄弟格 ⇒ 仍按站点命名（footprint 命中）', () => {
    const sites = [{ id: 'stage_1', cellId: 11, footprint: [11, 12, 13], type: 'stage' }] as never;
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [11, { chapterId: 2, stage: 3 } as unknown as TerritoryCampaignStage],
    ]);
    const focus = territoryPrerequisiteFocus([13], sites, stageByCell);
    assert.ok(focus);
    assert.equal(focus.cellId, 13, '指的就是玩家点不动的那个前置格，不是承载格');
    assert.equal(focus.text, '2-3 关卡通关后解锁');
});

test('★★叫不出名字的前置格 ⇒ 仍给一个方向（文案空串，调用方退回通用那句）', () => {
    const focus = territoryPrerequisiteFocus([7], [], new Map());
    assert.ok(focus);
    assert.equal(focus.cellId, 7);
    assert.equal(focus.isChest, false);
    assert.equal(focus.text, '', '空串 ⇒ 模型退回「前置领地尚未占领」');
});

test('★★多个前置：取第一个能命名的，顺序与提示文案逐条一致', () => {
    const sites = [
        { id: 'fixedResource_1', cellId: 40, footprint: [40], type: 'fixedResource' },
    ] as never;
    const stageByCell = new Map<number, TerritoryCampaignStage>([
        [11, { chapterId: 1, stage: 1 } as unknown as TerritoryCampaignStage],
    ]);
    const unnamedThenStage = territoryPrerequisiteFocus([7, 11], sites, stageByCell);
    assert.equal(unnamedThenStage?.cellId, 11, '跳过叫不出名字的 7，指到 1-1');
    const stageThenChest = territoryPrerequisiteFocus([11, 40], sites, stageByCell);
    assert.equal(stageThenChest?.cellId, 11, '顺序优先：先遇到 1-1 就指它，不因为宝箱而改口径');
    assert.equal(territoryPrerequisiteText([11, 40], sites, stageByCell), stageThenChest?.text,
        '文案与焦点必须是同一次选择');
});

// ---------------------------------------------------------------------------
// ② 真表：焦点格必须在 blocker 里，文案与焦点同源
// ---------------------------------------------------------------------------

const raw = JSON.parse(readFileSync(assetPath('config/territory-maps/chapter_01.json'), 'utf8'));
const map = configureTerritoryMap(raw);

function fakeStageByCell(): Map<number, TerritoryCampaignStage> {
    const stages = new Map<number, TerritoryCampaignStage>();
    let index = 0;
    for (const site of map.sites) {
        if (site.type !== 'stage' && site.type !== 'boss' && site.type !== 'asyncPvp') continue;
        index += 1;
        stages.set(site.cellId, { chapterId: 1, stage: index } as unknown as TerritoryCampaignStage);
    }
    return stages;
}

test('★★★真表扫一遍：焦点格一定是被拦住的那几格之一，且文案就是 focus.text', () => {
    const progress = new TerritoryProgress(map);
    const stageByCell = fakeStageByCell();
    let blocked = 0;
    for (const site of map.sites) {
        const blockers = progress.prerequisiteBlockers(site.cellId);
        if (!blockers.length) continue;
        blocked += 1;
        const focus = territoryPrerequisiteFocus(blockers, map.sites, stageByCell);
        assert.ok(focus, `${site.id} 有前置却没选出焦点格`);
        assert.ok(blockers.includes(focus.cellId),
            `${site.id} 的焦点格 ${focus.cellId} 不在前置清单 [${blockers.join(',')}] 里`);
        assert.equal(territoryPrerequisiteText(blockers, map.sites, stageByCell), focus.text,
            `${site.id} 文案与焦点不是同一次选择`);
    }
    assert.ok(blocked > 0, '真表里必须存在被前置拦住的格子，否则这套判据没被验证');
});

// ---------------------------------------------------------------------------
// ③ 巡逻宝箱前置：用表里的标题点名（2026-12-09 第 162 批）
// ---------------------------------------------------------------------------

/** `battleId → 标题`（= 模型从 `monsterBox.monsterBoxName` 拼出来的那份 map）。 */
const PATROL_NAMES = new Map<number, string>([[1001, '怪物宝箱1-1']]);
const PATROL_CHEST = {
    id: 'patrolChest_155', cellId: 331, footprint: [331], type: 'patrolChest', battleId: 1001,
} as never;

test('★★★巡逻宝箱前置 + 表里有标题 ⇒ 「通过 怪物宝箱1-1 解锁」，抖动形态仍是宝箱跳', () => {
    const sites = [PATROL_CHEST, { id: 'stage_1', cellId: 340, footprint: [340], type: 'stage' }] as never;
    const focus = territoryPrerequisiteFocus([331], sites, new Map(), PATROL_NAMES);
    assert.ok(focus);
    assert.equal(focus.cellId, 331);
    assert.equal(focus.isChest, true, '仍然是宝箱 ⇒ 抖宝箱（原地跳）');
    assert.equal(focus.text, '通过 怪物宝箱1-1 解锁',
        '需求原话：「在解锁提示上使用该标题名字【通过 怪物宝箱1-1 解锁】」');
});

test('★★巡逻宝箱没配标题 / 固定资源宝箱 ⇒ 退回「前置宝箱未打开」（不拼空名）', () => {
    const sites = [PATROL_CHEST] as never;
    assert.equal(territoryPrerequisiteFocus([331], sites, new Map(), new Map())?.text, '前置宝箱未打开',
        '表里没填名 ⇒ 宁可笼统，不许出现「通过  解锁」');

    // 固定资源宝箱在表里没有标题列：即便 map 里塞了同一个 battleId 也不采纳。
    const fixed = [{ id: 'fixedResource_9', cellId: 40, footprint: [40], type: 'fixedResource', battleId: 1001 }] as never;
    assert.equal(territoryPrerequisiteFocus([40], fixed, new Map(), PATROL_NAMES)?.text, '前置宝箱未打开',
        '标题只给巡逻宝箱：固定资源宝箱混用会点名点错');
});

test('★★★真表：被巡逻宝箱挡住的那一格，文案点名到具体标题（表没导出来就会红）', () => {
    // 直接读客户端压缩表，等价于模型 `readTerritoryMonsterBoxGroups` 的输入。
    const table = JSON.parse(readFileSync('assets/remoteRef/monsterBox.json', 'utf8')) as {
        readonly k: readonly string[];
        readonly v: readonly (readonly unknown[])[];
    };
    const nameIndex = table.k.indexOf('monsterBoxName');
    assert.ok(nameIndex >= 0, '`monsterBox` 必须带 `monsterBoxName`（flag=3 仅客户端，漏导就是这条红）');
    const names = new Map<number, string>();
    for (const row of table.v) {
        const id = Number(row[0]);
        const name = String(row[nameIndex] ?? '').trim();
        if (id > 0 && name) names.set(id, name);
    }
    assert.equal(names.get(1001), '怪物宝箱1-1');
    assert.equal(names.get(1006), '怪物宝箱2-1', '按章节重置：第 2 章第 1 只不许再叫 1-6');
    assert.equal(names.get(1035), '怪物宝箱7-5');

    const progress = new TerritoryProgress(map);
    let named = 0;
    for (const site of map.sites) {
        const blockers = progress.prerequisiteBlockers(site.cellId);
        if (!blockers.length) continue;
        for (const cell of blockers) {
            const blocker = map.sites.find((item) => item.footprint.includes(cell));
            if (!blocker || blocker.type !== 'patrolChest') continue;
            const focus = territoryPrerequisiteFocus(blockers, map.sites, new Map(), names);
            assert.equal(focus?.text, `通过 ${names.get(Number(blocker.battleId))} 解锁`,
                `${site.id} 被 ${blocker.id} 挡住，提示必须点名`);
            named += 1;
        }
    }
    assert.ok(named > 0, 'chapter_01 里必须存在「前置是巡逻宝箱」的格子，否则这条判据没被验证');
});

// ---------------------------------------------------------------------------
// ④ 接线：模型 → 控制器 → 页面 → 视图
// ---------------------------------------------------------------------------

const MODEL = readTerritorySource('assets/script/app/territory/application/TerritoryModel.ts');
const CONTROLLER = readFileSync('assets/script/app/territory/application/TerritoryController.ts', 'utf8');
const PAGE = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const VIEW = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

test('★★★模型：把巡逻宝箱标题喂进同一条纯函数（否则提示永远停在「前置宝箱未打开」）', () => {
    assert.match(MODEL, /this\.patrolChestNames\(\)/,
        '`prerequisiteFocus` 必须把标题 map 一起传进去');
    assert.match(MODEL, /private patrolChestNames\(\)/);
    assert.match(MODEL, /this\.chapter\?\.monsterBoxGroups/, '标题来自已加载的 monsterBox 组，不另读表');
    assert.match(MODEL, /if \(group\.name\) names\.set\(id, group\.name\)/,
        '空标题不收：留空会让纯函数退回通用那句');
});

test('★★★模型：前置没满足 ⇒ 同时发提示与焦点格（带 notice）', () => {
    assert.match(MODEL, /territoryPrerequisiteFocus\(/,
        '焦点格必须走 model 纯函数（与文案同源），不能自己再扫一遍 requiredCells');
    assert.match(MODEL, /progress\.prerequisiteBlockers\(target\.cellId\)/,
        '未满足的前置格问进度（与拦截判据同源）');
    assert.match(MODEL, /this\.publish\(\{ kind: TerritoryModelOutput\.FocusCell, cellId: focus\.cellId, notice: true \}\)/,
        '前置挡住时要发 FocusCell，否则镜头根本不会挪');
    // `silent` 的调用方是 `buildState`（每秒判可解锁）⇒ 那里绝不能发命令，否则镜头被状态刷新一直拽走。
    const canAfford = MODEL.slice(MODEL.indexOf('private canAffordUnlock'));
    const body = canAfford.slice(0, canAfford.indexOf('\n    private ', 10));
    assert.ok(body.indexOf("if ('reason' in check && !silent)") >= 0, '仍在 silent 闸内');
    const gate = body.indexOf("if ('reason' in check && !silent)");
    const publishAt = body.indexOf('TerritoryModelOutput.FocusCell');
    assert.ok(publishAt > gate, '发焦点格的语句必须在 !silent 分支内');
    assert.match(MODEL, /check\.reason === TERRITORY_TEXTS\.prerequisiteNotOwned/,
        '只有「前置未满足」这一种 reason 有对应的格（战力不足 / 缺钱都指不出目标）');
});

test('★★★控制器：FocusCell 输出翻成视图命令，notice 原样带过去', () => {
    assert.match(CONTROLLER, /output\.kind === TerritoryModelOutput\.FocusCell/);
    assert.match(CONTROLLER, /kind: TerritoryViewCommand\.FocusCell, cellId: output\.cellId, notice: output\.notice/);
});

test('★★★页面：先挪镜头、再抖那一格（顺序不能反）', () => {
    const at = PAGE.indexOf('case TerritoryViewCommand.FocusCell:');
    assert.ok(at >= 0, '页面必须消费 FocusCell');
    const body = PAGE.slice(at, at + 900);
    const scrollAt = body.indexOf('this.scrollToCell(command.cellId');
    const noticeAt = body.indexOf('this.mapView.playCellNotice(command.cellId)');
    assert.ok(scrollAt >= 0 && noticeAt > scrollAt,
        '`playCellNotice` 必须在 `scrollToCell` 之后：那一下已经按七档挂过引导抖，视图据此让位');
    assert.match(body, /if \(command\.notice && this\.mapView\)/, '回城 / 快速寻敌那种指路不该抖');
});

test('★★★视图：三种落法与让位规则都写死', () => {
    assert.match(VIEW, /playCellNotice\(cellId: number\)/, '页面要调的入口');
    // ① 引导抖已接管就不叠；② 宝箱走原地跳；③ 其余整块抖。
    assert.match(VIEW, /if \(this\.guideShakeCellId === cellId\) return;/,
        '引导抖（气泡 / 宝箱 / 整块）已经接管时不许再叠一层');
    assert.match(VIEW, /if \(site && isTerritoryChestSite\(site\)\) \{\s*this\.startChestHint\(site\.cellId\);/,
        '宝箱格走「宝箱还没点我」那条原地跳（与点击前置宝箱挡路同一支）');
    assert.match(VIEW, /this\.noticeShake = \{ cellId, elapsed: 0 \}/, '其余格整块抖一次');
    // 一次性通道被引导抖接管就收；到点也收（不留残留偏移）。
    assert.match(VIEW, /if \(this\.guideShakeCellId === notice\.cellId\) \{ this\.clearNoticeShake\(\); return; \}/,
        '同一格被引导抖接管时立刻让位（两组曲线写同一批通道）');
    assert.match(VIEW, /notice\.elapsed >= TERRITORY_GUIDE_SHAKE_SECONDS/, '1.5s 到点自动收');
    // 两条抖动共用同一段整块位移公式，避免一个抖 X 一个抖 Y。
    assert.match(VIEW, /private applyTileShake\(cellId: number, offsetX: number, offsetY: number\)/);
    const guide = VIEW.slice(VIEW.indexOf('private stepGuideShake'));
    assert.ok(guide.indexOf('this.applyTileShake(') >= 0, '引导抖的整块支路必须复用 applyTileShake');
});
