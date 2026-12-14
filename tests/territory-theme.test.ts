import * as territoryViewStateModule from '../assets/script/app/territory/application/TerritoryViewState';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as territoryLevelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryConditionBubbleModule from '../assets/script/app/territory/model/TerritoryConditionBubble';
import * as territoryTapShakeModule from '../assets/script/app/territory/model/TerritoryTapShake';
import * as territoryNodeUIModule from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryPreviewCinemaModule from '../assets/script/app/territory/view/TerritoryPreviewCinema';
import * as territoryBattleApproachModule from '../assets/script/app/territory/view/TerritoryBattleApproach';
import * as territoryLockShakeModule from '../assets/script/app/territory/model/TerritoryLockShake';
import * as territoryMapBackgroundModule from '../assets/script/app/territory/model/TerritoryMapBackground';
import * as territorySeriesBuildingModule from '../assets/script/app/territory/model/TerritorySeriesBuilding';
// 关卡营地「未通过 / 已通过」两态外观白名单（纯表、零 cc）⇒ 给**真模块**：
// 抄一份 id 会让「白名单换了建筑，用例还绿」。
import * as territoryBuildingVariantModule from '../assets/script/app/territory/model/TerritoryBuildingVariant';
import * as territoryBuildingLiftModule from '../assets/script/app/territory/model/TerritoryBuildingLift';
// 装饰树「格内散落」（69010~69013）：纯模型、零 `cc` ⇒ 给**真模块**（桩里抄一份颗数/倍率等于自证）。
import * as territoryDecorationScatterModule from '../assets/script/app/territory/model/TerritoryDecorationScatter';
// 镜头居中格的「引导抖动」（第 102 批）：`TerritoryMapView` 自己 import 了这个纯模型，
// 沙盒的白名单漏了它 ⇒ 整片 `Unexpected dependency: ../model/TerritoryGuideShake`。
import * as territoryGuideShakeModule from '../assets/script/app/territory/model/TerritoryGuideShake';
import * as territoryMonsterPatrolModule from '../assets/script/app/territory/model/TerritoryMonsterPatrol';

/**
 * 领地配色真源 `view/TerritoryTheme.ts` 的判据。
 *
 *  ⚠️ 它 `import { Color } from 'cc'` ⇒ 不能直接 import 到 node 里跑；
 *  与 `territory-random-resource-render.test.ts` 同一手法：转译后塞进 `runInNewContext`，
 *  只桩一个 `Color`（记录 rgba 即可，不需要引擎行为）。
 */
class FakeColor {
    constructor(
        readonly r: number,
        readonly g: number,
        readonly b: number,
        readonly a: number,
    ) {}
}

interface IThemeExports {
    TERRITORY_COLORS: Record<string, FakeColor>;
    territoryStationTint: (state: string) => FakeColor;
    territoryBossTint: () => FakeColor;
    territoryUnboundTint: (type: string) => FakeColor;
}

function loadTheme(): IThemeExports {
    const source = readFileSync('assets/script/app/territory/view/TerritoryTheme.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        experimentalDecorators: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const exported: Record<string, unknown> = {};
    runInNewContext(code, {
        exports: exported,
        require: (id: string) => {
            if (id === 'cc') return { Color: FakeColor };
            // Theme 按站点类型命名常量判色（2026-10-19 起），需运行时值桩。
            if (id === '../model/TerritoryMapConfig') return {
                TERRITORY_SITE_TYPE: {
                    Stage: 'stage', Boss: 'boss', AsyncPvp: 'asyncPvp',
                    FixedResource: 'fixedResource', Bonus: 'bonus',
                },
            };
            // 宝箱提示气泡 / 前置宝箱跳动（2026-11-02）：本用例关注的分支与它无关 ⇒ 给「不挂气泡、
            // 不跳」的退化桩（三条规则在 `territory-chest-hint` 里按**真模块**测）。
            // 气泡文案真源（2026-11-02 起搬进 model）：直接给**真模块**，别抄一份拼法 ——
            // 抄一遍就等于两边各改一半也能一起绿。
            if (id === '../model/TerritoryLevelBubble') return territoryLevelBubbleModule;
            if (id === '../model/TerritoryTapShake') return territoryTapShakeModule;
            // 「一个节点只在一块地上长 UI」的分组判据（2026-11-09）：给**真模块** ——
            // 退化成空集合会让「兄弟格被隐掉」的断言假绿，抄一份分组规则又会两边各改一半。
            if (id === '../model/TerritoryNodeUI') return territoryNodeUIModule;
            // 「预告首领关」过场的时间轴（2026-11-09）：给**真模块**（纯函数、零 cc）。
            // 退化成空实现会让「什么时候推镜 / 什么时候放开压住格」的断言无从断言。
            if (id === '../view/TerritoryPreviewCinema' || id === './TerritoryPreviewCinema') return territoryPreviewCinemaModule;
            // 战斗过场曲线（2026-11-02）：纯函数、与本文件判据无关 ⇒ 给真模块，别抄一份常量。
            if (id === '../view/TerritoryBattleApproach' || id === './TerritoryBattleApproach') return territoryBattleApproachModule;
            if (id === '../model/TerritoryChestHint') return {
                TERRITORY_CHEST_HINT_SECONDS: 1.5,
                territoryChestHintBounceOffset: () => 0,
                territoryChestHintCell: () => null,
                territoryPrerequisiteChestCell: () => null,
            };
            // 锁住的地块「点一下摇锁」（2026-11-30）与页面级地形底图（2026-12-01）：零 `cc` 纯函数，
            // 给**真模块**；本文件只验主题着色，不在这里断言这两段。
            if (id === '../model/TerritoryLockShake') return territoryLockShakeModule;
            if (id === '../model/TerritoryMapBackground') return territoryMapBackgroundModule;
            // 序列帧建筑清单（木马玩具 69006）：syncStations 按 buildingId 查「点一次播几轮」。
            if (id === '../model/TerritorySeriesBuilding') return territorySeriesBuildingModule;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
            if (id === '../model/TerritoryBuildingLift') return territoryBuildingLiftModule;
            if (id === '../model/TerritoryDecorationScatter') return territoryDecorationScatterModule;
            // 巡逻宝箱的走位（2026-11-20）：零 `cc` 纯函数，给**真模块**；本文件只验状态配色。
            if (id === '../model/TerritoryMonsterPatrol') return territoryMonsterPatrolModule;
            if (id === '../application/TerritoryViewState') return territoryViewStateModule;
        if (id === '../model/TerritoryGuideShake') return territoryGuideShakeModule;
            if (id === '../model/TerritoryConditionBubble') return territoryConditionBubbleModule;
            throw new Error(`Unexpected dependency: ${id}`);
        },
    });
    return exported as unknown as IThemeExports;
}

const rgba = (color: FakeColor): [number, number, number, number] =>
    [color.r, color.g, color.b, color.a];

// ── 山猫 2026-10-15：「关卡的解锁状态 用红色」──────────────────────────

test('不可解锁的站点底条 = 条件红 230,30,24（含关卡 / 首领 / 资源点 / 随机格）', () => {
    const { TERRITORY_COLORS, territoryStationTint } = loadTheme();
    // 口径是**所有站点类型**的不可解锁态，所以钉在 `locked` 常量本身 + 映射函数两处。
    assert.deepEqual(rgba(TERRITORY_COLORS.locked), [230, 30, 24, 255]);
    assert.deepEqual(rgba(territoryStationTint('locked')), [230, 30, 24, 255]);
});

test('底条红与「银币消耗」文字红同值 —— 同一个「条件不满足」语义', () => {
    const { TERRITORY_COLORS } = loadTheme();
    // 🔴 反例：底条改红了、条上的银币数字还是另一个红 ⇒ 看着像两件事。
    // 两处是独立的 `new Color(...)`，改一处忘另一处不会报错 —— 只能靠这条对拍。
    assert.deepEqual(rgba(TERRITORY_COLORS.locked), rgba(TERRITORY_COLORS.randomConditionText));
});

test('「已解锁但没绑关卡」的待配表据点不跟着变红（仍是中性灰棕）', () => {
    const { TERRITORY_COLORS, territoryUnboundTint } = loadTheme();
    // 它不是「没解锁」（格子已经开了），缺的是**配置**；跟着 locked 变红会让
    // 「还差条件」和「待配表」混成一件事 ⇒ 走单独的 `unbound`。
    assert.deepEqual(rgba(territoryUnboundTint('stage')), rgba(TERRITORY_COLORS.unbound));
    assert.deepEqual(rgba(TERRITORY_COLORS.unbound), [107, 93, 79, 255]);
    assert.notDeepEqual(rgba(territoryUnboundTint('stage')), rgba(TERRITORY_COLORS.locked));
});

// ── 回归保护：其余状态色没被顺手改掉 ───────────────────────────────────

test('其余状态色保持原值（可解锁金 / 已占领 / 已通关 / 探索中 / 首领暗红）', () => {
    const { TERRITORY_COLORS, territoryStationTint, territoryBossTint } = loadTheme();
    assert.deepEqual(rgba(TERRITORY_COLORS.gold), [245, 201, 92, 255]);
    assert.deepEqual(rgba(TERRITORY_COLORS.available), [74, 138, 92, 255]);
    assert.deepEqual(rgba(territoryStationTint('owned')), rgba(TERRITORY_COLORS.owned));
    assert.deepEqual(rgba(territoryStationTint('exploring')), rgba(TERRITORY_COLORS.exploring));
    assert.deepEqual(rgba(territoryStationTint('available')), rgba(TERRITORY_COLORS.available));
    assert.deepEqual(rgba(TERRITORY_COLORS.cleared), [43, 160, 110, 255]);
    // 首领色是 `danger` 暗红 —— 与新的 `locked` 正红**不是**一个色（否则首领和锁定看不出区别）。
    assert.deepEqual(rgba(territoryBossTint()), [160, 67, 57, 255]);
    assert.notDeepEqual(rgba(territoryBossTint()), rgba(TERRITORY_COLORS.locked));
});
