/**
 * 关卡预告引导（`guideStep 10-2` / `guideDialog D18`）的取景与接线。
 *
 * 需求（2026-12-08 起、12-09 两次修正后）：
 * *「首次触发时镜头拉高，boss 关卡出现在屏幕内，章节地图和 boss 关卡坐标连线的中点是屏幕的中心点位；
 *   对话结束再回到第一关居中的镜头（推近）」*。
 *
 * 拆成四块验证：
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 取数 | 从 `previewCells` 里按 `stageByCell` 找到 1-5 的承载格（优先有建筑的那格） | 锚点格决定取景框的另一端、光圈画在哪 |
 * | ② 取景 | 落点 = 两格中点、倍率 = 「两格刚好都进画面」并夹在 `[MIN, DEFAULT]` | 拉过头是空镜、不够就有格出画 |
 * | ③ 回位 | 演完推近复位 + 回**第一关**（本章最小 `levelId`，优先有建筑的那格） | 用户 12-09：不要停在远景、也别回章节建筑 |
 * | ④ 接线 | 表里那一步是**旁支**（`event` / `nextStep=end`）、`renderAll` 真的接了触发与取景 | 主链插行会撞 `assertChainCloses`（行序 = 链序） |
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
    PREVIEW_GUIDE_DIALOG,
    PREVIEW_GUIDE_LEVEL_ID,
    previewGuideAnchorCell,
    previewGuideFrame,
    previewGuideHomeCell,
} from '../assets/script/app/main/TerritoryPreviewGuideConfig';
import { buildHexGridLayout } from '../assets/script/core/hex/HexGridLayout';
import {
    territoryMapContentShiftY,
    territoryMapContentSize,
    territoryMapOffsetForPoint,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import {
    TERRITORY_MAP_ZOOM_DEFAULT,
    TERRITORY_MAP_ZOOM_MIN,
} from '../assets/script/app/territory/model/TerritoryMapZoom';
import { isGuideEventStep, parseGuideSteps } from '../assets/script/app/guide/model/GuideStepConfig';

const ROOT = path.resolve(import.meta.dirname, '..');
const STEP_TABLE = path.join(ROOT, 'assets/remoteRef/guideStep.json');
const MAP_SOURCE = path.join(ROOT, 'assets/script/app/main/MainTerritoryMap.ts');
const COMPOSITION_SOURCE = path.join(ROOT, 'assets/script/app/bootstrap/guide/GuideComposition.ts');

// ── ① 取数 ──────────────────────────────────────────────

test('从已披露的格子里找出 1-5 的承载格', () => {
    const stageByCell = new Map([
        [11, { levelId: 10001 }],
        [21, { levelId: 10005 }],
        [31, { levelId: 10010 }],
    ]);
    assert.equal(previewGuideAnchorCell([11, 21, 31], stageByCell, PREVIEW_GUIDE_LEVEL_ID), 21);
});

test('同一关有多格时取 cellId 最小的那颗（锚点不随遍历顺序漂）', () => {
    const stageByCell = new Map([
        [41, { levelId: 10005 }],
        [23, { levelId: 10005 }],
        [35, { levelId: 10005 }],
    ]);
    assert.equal(previewGuideAnchorCell([41, 23, 35], stageByCell, 10005), 23);
});

test('BOSS 是 7 格花：锚点优先取长着建筑的那格（取景与光圈才对得上）', () => {
    const stageByCell = new Map([192, 193, 213, 214].map(cellId => [cellId, { levelId: 10005 }]));
    const sites = [{ cellId: 213, buildingId: '69003' }];
    assert.equal(previewGuideAnchorCell([192, 193, 213, 214], stageByCell, 10005, sites), 213,
        '有建筑的那格才是玩家人眼里的「这一关」');
    assert.equal(previewGuideAnchorCell([192, 193, 213, 214], stageByCell, 10005), 192,
        '没有 site 信息时退回最小 cellId');
});

// ── ② 空 / 脏 ───────────────────────────────────────────

test('这一关还没披露 / 空表 / 缺映射 ⇒ 0，绝不指到别的格子上', () => {
    const stageByCell = new Map([[11, { levelId: 10001 }]]);
    assert.equal(previewGuideAnchorCell([11], stageByCell, 10005), 0, '只披露了 1-1');
    assert.equal(previewGuideAnchorCell([], stageByCell, 10005), 0);
    assert.equal(previewGuideAnchorCell(undefined, stageByCell, 10005), 0);
    assert.equal(previewGuideAnchorCell([11], undefined, 10005), 0);
    assert.equal(previewGuideAnchorCell([99], stageByCell, 10005), 0, '这格不在 stageByCell 里');
});

// ── ③ 取景 / 回位 ───────────────────────────────────────

/** 第 1 章真实几何：起始格（章节建筑）367，1-5 的承载格 213，1-1 的建筑格 328。 */
const CHAPTER_LAYOUT = buildHexGridLayout(20, 20);
const VIEWPORT = { width: 720, height: 1112 };
const PADDING = { paddingBottom: 350, paddingTop: 220 };

test('取景框：落点是「章节建筑 ↔ BOSS 关」连线的中点，不是 BOSS 格本身', () => {
    const frame = previewGuideFrame(CHAPTER_LAYOUT, 367, 213, VIEWPORT);
    assert.ok(frame, '两格都在布局里，必须算出取景框');
    const from = CHAPTER_LAYOUT.points.get(367)!;
    const to = CHAPTER_LAYOUT.points.get(213)!;
    assert.equal(frame.x, (from.x + to.x) / 2);
    assert.equal(frame.y, (from.y + to.y) / 2);
    assert.notEqual(frame.x, to.x, '取景落点不是 BOSS 格 —— 那样章节建筑会被推出屏幕');
});

test('取景框：倍率「刚好装下两格」，夹在 [MIN, DEFAULT] 之间（只许拉高，不许比常规更近）', () => {
    const frame = previewGuideFrame(CHAPTER_LAYOUT, 367, 213, VIEWPORT)!;
    assert.ok(frame.zoom < TERRITORY_MAP_ZOOM_DEFAULT, '预告必须比常规视角更远');
    assert.ok(frame.zoom > TERRITORY_MAP_ZOOM_MIN, '真实相邻的两关不该退到最远档');
    // 两格（含格面）都落在视口正中 ± 半屏之内，且中点**正好**在屏幕中心。
    const content = territoryMapContentSize(CHAPTER_LAYOUT, PADDING.paddingBottom, PADDING.paddingTop);
    const offset = territoryMapOffsetForPoint(CHAPTER_LAYOUT, frame, VIEWPORT, { lift: 0, ...PADDING, zoom: frame.zoom });
    const z = frame.zoom;
    const shift = territoryMapContentShiftY(PADDING.paddingBottom, PADDING.paddingTop) * z;
    // 屏幕坐标：原点在视口中心，**y 向下为正**（与 `territory-map-layout` 那条定心用例同一口径）。
    const screenOf = (p: { x: number; y: number }) => ({
        x: -VIEWPORT.width / 2 + content.width * z / 2 + p.x * z - offset.x,
        y: -VIEWPORT.height / 2 + (content.height * z / 2 - shift - p.y * z) - offset.y,
    });
    for (const cellId of [367, 213]) {
        const screen = screenOf(CHAPTER_LAYOUT.points.get(cellId)!);
        assert.ok(Math.abs(screen.x) <= VIEWPORT.width / 2, `格 ${cellId} 横向出画`);
        assert.ok(Math.abs(screen.y) <= VIEWPORT.height / 2, `格 ${cellId} 纵向出画`);
    }
    // 中点本身必须正好在屏幕中心（用户 12-09 的原话）。
    const center = screenOf(frame);
    assert.ok(Math.abs(center.x) < 1e-6, `中点横向应在屏幕中心，实际 ${center.x.toFixed(2)}`);
    assert.ok(Math.abs(center.y) < 1e-6, `中点纵向应在屏幕中心，实际 ${center.y.toFixed(2)}`);
});

test('取景框：离得太远夹到最远档、同一格不推近、缺格返回 null', () => {
    const far = previewGuideFrame(
        { ...CHAPTER_LAYOUT, points: new Map([[1, { x: -5000, y: 0 }], [2, { x: 5000, y: 0 }]]) } as never,
        1, 2, VIEWPORT,
    )!;
    assert.equal(far.zoom, TERRITORY_MAP_ZOOM_MIN, '装不下时退到 MAp 的最远档，不能算出 < MIN 的倍率');
    const same = previewGuideFrame(CHAPTER_LAYOUT, 213, 213, VIEWPORT)!;
    assert.equal(same.zoom, TERRITORY_MAP_ZOOM_DEFAULT, '同一格不许把镜头推到比常规更近');
    assert.equal(previewGuideFrame(CHAPTER_LAYOUT, 367, 99999, VIEWPORT), null, '缺格就不能瞎指一个点');
    assert.equal(previewGuideFrame(CHAPTER_LAYOUT, 367, 213, { width: 0, height: 0 })?.zoom, TERRITORY_MAP_ZOOM_MIN,
        '视口没量出来时退最远档，交给调用方重试');
});

test('回位格：本章最小 levelId 的那一关，优先它的建筑格；没有关卡信息退起始格', () => {
    const stageByCell = new Map([
        [367, { levelId: 10003 }],
        [327, { levelId: 10001 }],
        [328, { levelId: 10001 }],
        [213, { levelId: 10005 }],
    ]);
    const sites = [{ cellId: 328, buildingId: '69004' }];
    assert.equal(previewGuideHomeCell(stageByCell, sites, 367), 328, '第一关有建筑 ⇒ 回建筑那一格');
    assert.equal(previewGuideHomeCell(stageByCell, [], 367), 327, '没有建筑信息 ⇒ 第一关里 cellId 最小的');
    assert.equal(previewGuideHomeCell(new Map(), [], 367), 367, '没有关卡绑定 ⇒ 退起始格');
});

// ── ④ 表与接线 ──────────────────────────────────────────

test('表里的 10-2 是旁支步：event / nextStep=end / 台词组 D18 / 焦点指到 1-5', () => {
    const raw = JSON.parse(readFileSync(STEP_TABLE, 'utf8')) as { k: string[]; v: unknown[][] };
    const steps = parseGuideSteps(raw.v.map((row) => Object.fromEntries(raw.k.map((key, i) => [key, row[i]]))));
    const step = steps.find((item) => item.stepId === '10-2');
    assert.ok(step, 'guideStep 里没有 10-2');
    assert.equal(isGuideEventStep(step), true, '必须是旁支步：主链插行会撞 assertChainCloses');
    assert.equal(step.nextStep, 'end');
    assert.equal(step.dialogId, PREVIEW_GUIDE_DIALOG);
    assert.equal(step.focusNode, `Map/Level_${PREVIEW_GUIDE_LEVEL_ID}`);
    // 旁支要排在主链收尾之后，`GuideProgress` 才不会把它当成已完成前缀
    // （2026-12-14 起主链收尾是 `8-2 解救完成`：`6-2` 并入它，旧 `7-1` 早先已删）。
    const lastMain = steps.map((item) => item.stepId).lastIndexOf('8-2');
    assert.ok(lastMain >= 0);
    assert.ok(steps.indexOf(step) > lastMain);
});

test('MainTerritoryMap 真的接了触发：每帧渲染后判一次边沿，且只请求一次', () => {
    const source = readFileSync(MAP_SOURCE, 'utf8');
    assert.match(source, /this\.armPreviewGuide\(state\)/, 'renderAll 里没接 armPreviewGuide');
    assert.match(source, /requestGuideEventStep\(PREVIEW_GUIDE_DIALOG\)/);
    assert.match(source, /previewGuideAnchorCell\(\s*previewCells, state\.stageByCell, PREVIEW_GUIDE_LEVEL_ID, state\.map\?\.sites,?\s*\)/);
    // 🔴 推镜不许被「进页面 / 换章第一拍」跳过。曾经有过 `isInitialCellSync` ⇒ 只播不推的口子，
    // 而回城重建页面恰好就是那一拍 ⇒ 台词出来了、镜头还停在首页焦点格上（用户 12-09 第二次反馈）。
    assert.doesNotMatch(source, /state\.isInitialCellSync\) \{[\s\S]{0,160}?requestGuideEventStep/,
        '不许再按 isInitialCellSync 跳过推镜：跨会话只播一次由 playedEventSteps 保证');
    // 推镜必须**排到下一帧**：同一帧 `resetScroll` 会先 `resetMapZoom()` 再用新倍率瞬时落位，
    // 当场滚出去的偏移是按旧倍率算的，紧接着被顶掉 —— 现场就是「镜头根本没动」。
    assert.match(source, /this\.scheduleOnce\(\(\) => this\.startPreviewGuideCamera\(anchor\), 0\)/,
        '推镜要晚一帧：同帧的 resetMapZoom + 首页焦点瞬时落位会把它顶掉');
    // 推镜 = **拉高取景**：先换倍率（`previewGuideFrame` 现算），再按「两格中点」滚 —— 中点加
    // `lift: 0`，因为用户要的是「中点 = 屏幕中心」，而 `TERRITORY_MAP_VIEW_LIFT` 是"中心偏上"。
    assert.match(source,
        /startPreviewGuideCamera\(cellId: number, retry = 0\)[\s\S]{0,2600}?previewGuideFrame\(state\.layout, state\.map\.startCellId, cellId, size\)[\s\S]{0,600}?this\.mapView\?\.setMapZoom\(frame\.zoom\)[\s\S]{0,900}?territoryMapOffsetForPoint\(state\.layout, frame, size, \{[\s\S]{0,200}?lift: 0/,
        '必须「先拉高倍率、再按中点滚」，且中点就是屏幕中心（lift: 0）');
    // 推镜要和「开口」分开：缓动还没滑完就播，看着像没对准。
    assert.match(source,
        /scrollToOffset\(new Vec2\(offset\.x, offset\.y\), TERRITORY_MAP_SCROLL_SECONDS, true\);[\s\S]{0,500}?scheduleOnce\(\(\) => \{[\s\S]{0,200}?requestGuideEventStep\(PREVIEW_GUIDE_DIALOG\)/,
        '必须等镜头滑到位再请求播（用户 12-08：要移到居中了再对话）');
    // 演完要回位（`GuideComposition` 在 `detachedEnded` 时调）：**推近**复位 + 回默认相机格居中
    // （2026-12-17 起默认相机 = 本章最新已解锁未通过关卡，退最近已通过关卡）。
    assert.match(source,
        /restorePreviewGuideCamera\(\): void \{[\s\S]{0,1800}?setMapZoom\(TERRITORY_MAP_ZOOM_DEFAULT\)[\s\S]{0,600}?territoryDefaultCameraCell\(\s*state\.map\.sites, state\.stageByCell, state\.progress, state\.map\.startCellId\)[\s\S]{0,600}?territoryMapOffsetForCell\(state\.layout, cellId, size, \{[\s\S]{0,400}?scrollToOffset\(new Vec2\(offset\.x, offset\.y\), TERRITORY_MAP_SCROLL_SECONDS, true\)/,
        '回位必须「先推近复位、再滚到默认相机格居中」');
    // 旧口径退场：不许再把「玩家点开预告前恰好停在哪」记下来还回去。
    assert.doesNotMatch(source, /previewGuideCameraAt/, '旧的「记旧偏移再还原」已经废弃');
    assert.doesNotMatch(source, /getScrollOffset\(\)/, '不许再记玩家此刻的偏移当回位点');
    assert.match(source,
        /this\.previewGuideCameraPushed = true;[\s\S]{0,900}?this\.scheduleOnce\(\(\) => this\.startPreviewGuideCamera\(anchor\), 0\)/,
        '推镜之前必须记下「这次推过」，否则播完不回位');
    // 演出期间镜头归演出所有：回城（`FocusCell`）与排队中的「下一格」（`stepGuideAdvance`）
    // 都不许抢 —— 抢了就是「台词已经出来，镜头却在 1-1」（用户 12-09 第三次反馈）。
    assert.match(source, /if \(!this\.previewGuideCameraHeld\) this\.scrollToCell\(command\.cellId/,
        '回城的 FocusCell 必须让位给正在演的预告镜头');
    assert.match(source, /if \(this\.previewGuideCameraHeld\) return;/,
        'stepGuideAdvance 必须等预告演出把镜头还回来');
    assert.match(source, /holdPreviewGuideCamera\(\): void \{[\s\S]{0,200}?this\.previewGuideCameraHeld = true;/,
        '旁支步上屏时要占住镜头（组合层 `enterEvent` 成功后调）');
    assert.match(source, /restorePreviewGuideCamera\(\): void \{[\s\S]{0,400}?this\.previewGuideCameraHeld = false;/,
        '演出结束必须把镜头还给常规路径');
    // 同一锚点不重复请求（本会话）。
    assert.match(source, /anchor === this\.previewGuideAnchor\) return/);
    // 锚点必须是**正整数**才滚：`scrollToCell(NaN)` / `(undefined)` 会把镜头扔到原点。
    assert.match(source, /if \(!\(anchor > 0\)/);
    // 🔴 「这句播过没有」必须问在动镜头之前（用户 12-09：每次登录都重播）。
    // 先推镜、再被 `enterEvent`（`playedEventSteps`）挡回来，现场就是镜头被拽到 BOSS 格晃一下。
    const playedGuard = source.indexOf('isGuideEventStepPlayed(PREVIEW_GUIDE_DIALOG)');
    const pushCamera = source.indexOf('this.previewGuideCameraPushed = true');
    assert.ok(playedGuard > 0, 'armPreviewGuide 缺少「播过就别动镜头」的判据');
    assert.ok(pushCamera > 0, '找不到记「推过镜」那一行，守卫失效');
    assert.ok(playedGuard < pushCamera, '判据必须排在「推镜」之前，否则镜头还是会先跑一趟');
});

test('组合层：旁支步真的进入之后才占镜头，播完在收层那条还回去', () => {
    const source = readFileSync(COMPOSITION_SOURCE, 'utf8');
    const enter = source.indexOf('if (!this.controller.enterEvent(step.stepId))');
    const hold = source.indexOf('this.territoryView?.holdPreviewGuideCamera();');
    assert.ok(enter > 0, '找不到旁支步入口');
    assert.ok(hold > enter, '占镜头必须排在 enterEvent 之后（被挡回来的步不该占镜头）');
    // 还镜头：旁支收层（`detachedEnded`）与「已被 playedEventSteps 挡回」两处都要调。
    assert.ok(source.split('this.territoryView?.restorePreviewGuideCamera();').length - 1 >= 2,
        '还镜头必须与占镜头成对：正常收层 + 请求被挡回各一次');
});

// ── ⑤ 待播窗口（用户 12-10：出预告之前先闪了一下卡牌升级的对话）────────

test('待播判据：首帧补画早于 armPreviewGuide，不能只看「推过镜」', () => {
    const source = readFileSync(MAP_SOURCE, 'utf8');
    // 时序事实：`Presented` 在 `renderMap` **之前**发，`armPreviewGuide` 在它**之后** ——
    // 进领地首帧那次补画发生时 `previewGuideCameraPushed` 还是 false。这条断言就是提醒：
    // 一旦哪天把 arm 提到 renderMap 之前，判据可以简化；反过来则必须保留业务事实预判。
    const presented = source.indexOf('EventMgr.instance.emit(TerritoryViewEvent.Presented)');
    const arm = source.indexOf('this.armPreviewGuide(state)');
    assert.ok(presented > 0, '找不到首屏就绪通知');
    assert.ok(arm > presented, 'Presented 早于 armPreviewGuide —— 待播判据必须覆盖「还没 arm」的那一拍');
    assert.match(source,
        /isPreviewGuidePending\(\): boolean \{[\s\S]{0,400}?if \(this\.previewGuideCameraPushed\) return true;[\s\S]{0,400}?if \(this\.previewGuideRequested\) return false;/,
        '判据要「已推镜 ⇒ 待播；本会话已请求过却没上屏 ⇒ 不再压」，后一条缺了会把主链步永久压住');
    assert.match(source,
        /isPreviewGuidePending\(\): boolean \{[\s\S]{0,1400}?return !isGuideEventStepPlayed\(PREVIEW_GUIDE_DIALOG\);/,
        '还没走到 arm 的那一拍要靠业务事实预判：1-5 已披露 + 这句旁支没播过');
});

test('待播窗口的开关：旁支上屏才置「已上屏」，收层 / 换章 / 新演出都要复位', () => {
    const source = readFileSync(MAP_SOURCE, 'utf8');
    assert.match(source,
        /holdPreviewGuideCamera\(\): void \{[\s\S]{0,200}?this\.previewGuideStepShown = true;/,
        '「已上屏」只在旁支步真正上屏时置位（`enterEvent` 成功后）');
    assert.match(source,
        /restorePreviewGuideCamera\(\): void \{[\s\S]{0,300}?this\.previewGuideStepShown = false;/,
        '演完（含被挡回的早退）必须复位，否则下一次进页面永远判「已上屏」');
    assert.match(source,
        /this\.previewGuideCameraPushed = true;[\s\S]{0,300}?this\.previewGuideStepShown = false;/,
        '新一次演出开始（arm）时要清掉上一轮的「已上屏」');
});

test('组合层：待播窗口里只压主链步，并排兜底重画', () => {
    const source = readFileSync(COMPOSITION_SOURCE, 'utf8');
    assert.ok(source.includes('this.territoryView?.isPreviewGuidePending()'), '组合层没接待播判据');
    assert.match(source,
        /state\.stepId === \(this\.controller\?\.mainStepId \?\? ''\)[\s\S]{0,200}?this\.territoryView\?\.isPreviewGuidePending\(\)/,
        '只许压主链步：旁支自己上屏那次渲染必须照常走（`holdPreviewGuideCamera` 排在渲染之后）');
    assert.match(source,
        /isPreviewGuidePending\(\)\) \{[\s\S]{0,320}?this\.armPreviewPendingRelease\(\);/,
        '压住主链的同时要排兜底重画，异常路径（推镜没成 / 旁支被挡回）才不会把引导层留空');
});
