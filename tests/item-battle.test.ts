import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    buildItemBattleStageSpec,
    featureUrlForItemBattleType,
    findItemBattleStaminaCost,
    ItemBattleType,
    itemBattleTypeForFeatureUrl,
    mergeItemBattleSyncInfo,
    parseItemBattleConfigRows,
    parseItemBattleInfos,
    resolveItemBattleProgress,
    stepItemBattleOrder,
} from '../assets/script/app/adventure/model/ItemBattleModel';
import {
    ITEM_BATTLE_TEXTS,
    ItemBattleEvent,
    ItemBattleOutput,
    ItemBattleTipTone,
    type ItemBattleOutputEvent,
} from '../assets/script/app/adventure/application/ItemBattleEvents';
import {
    ItemBattleController,
    type IItemBattleBattlePort,
    type IItemBattlePushPort,
} from '../assets/script/app/adventure/application/ItemBattleController';
import type { IItemBattleRepository } from '../assets/script/app/adventure/application/ItemBattleRepository';
import {
    battleResultMessageName,
    battleResultOf,
    isChapterBattleResult,
} from '../assets/script/app/battle/BattleResultTable';
import {
    itemBattleParams,
    ZC_BATTLE_TYPE_ITEM_BATTLE,
    type ZCBattleStart,
} from '../assets/script/app/battle/BattleStartModel';
import type { IBattleStartRequest } from '../assets/script/app/battle/BattleStartService';
import { FEATURE_URL } from '../assets/script/app/main/MainFeatureKeys';
import { MainTab } from '../assets/script/app/main/MainTabModel';
import { ScopedRequestStatus } from '../assets/script/app/net/ScopedNetSender';
import { buildZCBattleReturnParams } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import { ZCGameEntryMode, type ZCGameEntryParams } from '../assets/script/app/zcds/application/ZCGameEntry';
import type { ConfigService } from '../assets/script/core/config/ConfigService';
import { NetFailureReason } from '../assets/script/core/types/NetResult';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import type { IControllerContext } from '../assets/script/framework/controller/ControllerBase';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { assetUrl } from './helpers/asset-paths';

const cmd = (protobufRoot as any).com.xkhy.tafang.cmd;

function loadKvTable(path: string): Record<string, unknown>[] {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { k?: string[]; v?: unknown[][] } | Record<string, unknown>[];
    if (Array.isArray(raw)) return raw;
    const keys = raw.k ?? [];
    return (raw.v ?? []).map(values => {
        const row: Record<string, unknown> = {};
        keys.forEach((key, index) => { row[key] = values[index]; });
        return row;
    });
}

const ITEM_BATTLE_ROWS = loadKvTable('assets/remoteRef/itemBattleConfig.json');
const LEVEL_ROWS = loadKvTable('assets/remoteRef/levelInfo.json');
const NPC_TEAM_ROWS = loadKvTable('assets/remoteRef/npcTeam.json');
const DEFENCE_WAVE_ROWS = loadKvTable('assets/remoteRef/defenceModWave.json');
const PVP_CARD_ROWS = loadKvTable('assets/remoteRef/pvpCard.json');
const MONSTER_CARD_ROWS = loadKvTable('assets/remoteRef/monsterCard.json');

test('配表解析：兼容 itemBattleConfig.json 零宽字符列名，四种类型各有 100 关并按 dungeonOrder 升序', () => {
    const byType = parseItemBattleConfigRows(ITEM_BATTLE_ROWS);
    assert.equal(byType.get(ItemBattleType.Wall)?.length, 100);
    assert.equal(byType.get(ItemBattleType.Equip)?.length, 100);
    assert.equal(byType.get(ItemBattleType.Gold)?.length, 100);
    assert.equal(byType.get(ItemBattleType.Treasure)?.length, 100);
    assert.equal(byType.get(ItemBattleType.Equip)?.[0]?.battleId, 70001);
    assert.equal(byType.get(ItemBattleType.Wall)?.[0]?.battleId, 80001);
    assert.equal(byType.get(ItemBattleType.Gold)?.[0]?.battleId, 90001);
    assert.equal(byType.get(ItemBattleType.Treasure)?.[0]?.battleId, 110001);
    assert.deepEqual(byType.get(ItemBattleType.Equip)?.[0]?.condition, { chapter: 2, cellId: 270 });
});

test('入口映射：装备 / 城墙 / 金矿卡片 url 与副本类型互转', () => {
    assert.equal(itemBattleTypeForFeatureUrl(FEATURE_URL.DungeonWall), ItemBattleType.Wall);
    assert.equal(itemBattleTypeForFeatureUrl(FEATURE_URL.DungeonEquip), ItemBattleType.Equip);
    assert.equal(itemBattleTypeForFeatureUrl(FEATURE_URL.DungeonGold), ItemBattleType.Gold);
    assert.equal(itemBattleTypeForFeatureUrl(FEATURE_URL.Ranked), null);
    assert.equal(featureUrlForItemBattleType(ItemBattleType.Wall), FEATURE_URL.DungeonWall);
    assert.equal(featureUrlForItemBattleType(ItemBattleType.Equip), FEATURE_URL.DungeonEquip);
    assert.equal(featureUrlForItemBattleType(ItemBattleType.Gold), FEATURE_URL.DungeonGold);
});

test('真 protobuf 编解码：CmdItemBattleInfoRspMsg 与 CmdItemBattleSyncBroMsg 归一化与合并', () => {
    const rspBytes = cmd.CmdItemBattleInfoRspMsg.encode(cmd.CmdItemBattleInfoRspMsg.create({
        items: [
            cmd.CmdItemBattleInfo.create({ type: 2, level: 4 }),
            cmd.CmdItemBattleInfo.create({ type: 1, level: 2 }),
        ],
    })).finish();
    const decodedRsp = cmd.CmdItemBattleInfoRspMsg.decode(rspBytes) as CmdItemBattleInfoRspMsg;
    const progress = parseItemBattleInfos(decodedRsp.items);
    assert.equal(progress.get(ItemBattleType.Equip), 4);
    assert.equal(progress.get(ItemBattleType.Wall), 2);

    const broBytes = cmd.CmdItemBattleSyncBroMsg.encode(cmd.CmdItemBattleSyncBroMsg.create({
        info: cmd.CmdItemBattleInfo.create({ type: 2, level: 5 }),
    })).finish();
    const decodedBro = cmd.CmdItemBattleSyncBroMsg.decode(broBytes) as CmdItemBattleSyncBroMsg;
    const merged = mergeItemBattleSyncInfo(progress, decodedBro.info);
    assert.equal(merged.get(ItemBattleType.Equip), 5);
    assert.equal(merged.get(ItemBattleType.Wall), 2);
});

test('进度与切关边界：默认第 1 关、只能在已解锁范围内切换、全通时封顶 100 关', () => {
    const stages = parseItemBattleConfigRows(ITEM_BATTLE_ROWS).get(ItemBattleType.Equip) ?? [];

    const fresh = resolveItemBattleProgress(stages, undefined);
    assert.equal(fresh.unlockedOrder, 1);
    assert.equal(fresh.selectedOrder, 1);
    assert.equal(fresh.clearedCount, 0);
    assert.equal(fresh.canPrev, false);
    assert.equal(fresh.canNext, false);

    const mid = resolveItemBattleProgress(stages, 5, 3);
    assert.equal(mid.unlockedOrder, 5);
    assert.equal(mid.selectedOrder, 3);
    assert.equal(mid.clearedCount, 4);
    assert.equal(mid.canPrev, true);
    assert.equal(mid.canNext, true);
    assert.equal(stepItemBattleOrder(stages, 3, 5, -1), 2);
    assert.equal(stepItemBattleOrder(stages, 3, 5, 1), 4);
    assert.equal(stepItemBattleOrder(stages, 5, 5, 1), 5);

    const allCleared = resolveItemBattleProgress(stages, 101);
    assert.equal(allCleared.isAllCleared, true);
    assert.equal(allCleared.unlockedOrder, 100);
    assert.equal(allCleared.selectedOrder, 100);
    assert.equal(allCleared.clearedCount, 100);
});

test('真实配表构造塔防对局数据：装备 / 城墙 / 金矿首关均生成 10 波含首领与 5 点体力消耗', () => {
    const byType = parseItemBattleConfigRows(ITEM_BATTLE_ROWS);
    const tables = {
        levels: LEVEL_ROWS,
        npcTeams: NPC_TEAM_ROWS,
        defenceWaves: DEFENCE_WAVE_ROWS,
        pvpCards: PVP_CARD_ROWS,
        monsterCards: MONSTER_CARD_ROWS,
    };
    for (const type of [ItemBattleType.Equip, ItemBattleType.Wall, ItemBattleType.Gold]) {
        const firstStage = byType.get(type)?.[0];
        assert.ok(firstStage);
        assert.equal(findItemBattleStaminaCost(LEVEL_ROWS, firstStage.battleId), 5);
        const spec = buildItemBattleStageSpec(firstStage, tables);
        assert.ok(spec, `type=${type} 必须构造出塔防对局规格`);
        assert.equal(spec.staminaCost, 5);
        assert.equal(spec.pve.mode, ZCGameEntryMode.Defence);
        assert.equal(spec.pve.waves.length, 10);
        assert.equal(spec.pve.waves[9].isBoss, true);
        assert.ok(spec.pve.enemyCardIds.length > 0);
    }
});

test('战斗类型 1007 协议契约：开战参数、结算广播解 CmdChapterBattleResultInfo、战后返回挑战页并重开副本', () => {
    assert.equal(ZC_BATTLE_TYPE_ITEM_BATTLE, 1007);
    assert.deepEqual(itemBattleParams(ItemBattleType.Equip, 7), ['2', '7']);
    assert.equal(isChapterBattleResult(ZC_BATTLE_TYPE_ITEM_BATTLE), false);
    assert.equal(battleResultMessageName(ZC_BATTLE_TYPE_ITEM_BATTLE), 'CmdChapterBattleResultInfo');

    const resultBytes = cmd.CmdChapterBattleResultInfo.encode(cmd.CmdChapterBattleResultInfo.create({
        cmdGoods: [cmd.CmdGoods.create({ resId: 10011, number: '3' }), cmd.CmdGoods.create({ resId: 7, number: '840' })],
        treasureId: 0,
    })).finish();
    const parsed = battleResultOf(ZC_BATTLE_TYPE_ITEM_BATTLE, cmd.CmdChapterBattleResultInfo.decode(resultBytes));
    assert.equal(parsed.goods.length, 2);
    assert.equal(parsed.goods[0].resId, 10011);
    assert.equal(parsed.goods[0].number, 3);

    const ret = buildZCBattleReturnParams({
        battleType: ZC_BATTLE_TYPE_ITEM_BATTLE,
        itemBattleType: ItemBattleType.Gold,
        pveContext: { chapterId: 0, territoryCellId: 0, levelId: 90001 },
        slgBattleType: null,
    });
    assert.deepEqual(ret, { initialTab: MainTab.Challenge, reopenItemBattleType: ItemBattleType.Gold });

    const battleCompositionSrc = readFileSync('assets/script/app/bootstrap/battle/BattleComposition.ts', 'utf8');
    assert.match(battleCompositionSrc, /hasPveContext:\s*!!entry\.pveContext\s*&&\s*entry\.battleType\s*!==\s*ZC_BATTLE_TYPE_ITEM_BATTLE/);
});

test('控制器端到端行为：拉取进度、接收推送推进关卡、切关、1007 开战、服务端错误不重复提示与释放取消', async t => {
    const outputs: ItemBattleOutputEvent[] = [];
    const listener = {};
    EventMgr.instance.on(ItemBattleEvent.Output, (out: ItemBattleOutputEvent) => outputs.push(out), listener);
    t.after(() => EventMgr.instance.offTarget(listener));

    const tables: Record<string, readonly unknown[]> = {
        itemBattleConfig: ITEM_BATTLE_ROWS,
        levelInfo: LEVEL_ROWS,
        npcTeam: NPC_TEAM_ROWS,
        defenceModWave: DEFENCE_WAVE_ROWS,
        pvpCard: PVP_CARD_ROWS,
        monsterCard: MONSTER_CARD_ROWS,
    };
    const configs: ConfigService = {
        initialize: async () => {},
        getTable: async <T>(name: string) => (tables[name] ?? []) as readonly T[],
    };
    const context = { configs, assets: {} as never, sessionAssets: {} as never } as IControllerContext;

    let pushHandler: ((msg: unknown) => void) | null = null;
    let removedCaller = false;
    const pushPort: IItemBattlePushPort = {
        addEvent(name, caller, cb) {
            if (name === 'CmdItemBattleSyncBroMsg') pushHandler = cb.bind(caller);
        },
        removeCaller() {
            removedCaller = true;
            pushHandler = null;
        },
    };

    let repoDisposed = false;
    let infoCalls = 0;
    let failNextInfo = true;
    const repository: IItemBattleRepository = {
        getInfo: async () => {
            infoCalls += 1;
            if (failNextInfo) {
                failNextInfo = false;
                return { status: ScopedRequestStatus.Unconfirmed };
            }
            return {
                status: ScopedRequestStatus.Ok,
                response: { items: [{ type: ItemBattleType.Equip, level: 3 }] } as CmdItemBattleInfoRspMsg,
            };
        },
        dispose() { repoDisposed = true; },
    };

    const startedCalls: Array<readonly string[]> = [];
    const enteredParams: ZCGameEntryParams[] = [];
    let nextStartResult: ZCBattleStart | null = null;
    let nextStartFailure: NetFailureReason | null = null;
    let cancelledRequests = 0;

    const battlePort: IItemBattleBattlePort = {
        isConnected: true,
        start(params) {
            startedCalls.push(params);
            const failure = nextStartFailure;
            const value = nextStartResult;
            const promise = Promise.resolve(value) as IBattleStartRequest;
            promise.cancel = () => { cancelledRequests += 1; };
            Object.defineProperty(promise, 'failure', { get: () => failure });
            return promise;
        },
        enter(params, settled) {
            enteredParams.push(params);
            settled(true);
            return () => {};
        },
    };

    const controller = new ItemBattleController(context, ItemBattleType.Equip, repository, pushPort, battlePort);
    controller.start();
    await new Promise(resolve => setTimeout(resolve, 10));

    const lastRender = () => {
        for (let i = outputs.length - 1; i >= 0; i -= 1) {
            if (outputs[i].kind === ItemBattleOutput.Render) return outputs[i];
        }
        return null;
    };

    const failed = lastRender();
    assert.ok(failed && failed.kind === ItemBattleOutput.Render);
    assert.equal(failed.state.canRetry, true);
    assert.equal(failed.state.canFight, false);
    assert.equal(failed.state.fightCaption, ITEM_BATTLE_TEXTS.retryButton);
    assert.equal(failed.state.tipTone, ItemBattleTipTone.Error);
    assert.equal(failed.state.staminaCost, 0);
    assert.equal(failed.state.showLevelStepper, false);

    // 点击「重新加载」恢复拉取
    EventMgr.instance.emit(ItemBattleEvent.Retry);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(infoCalls, 2);

    const loaded = lastRender();
    assert.ok(loaded && loaded.kind === ItemBattleOutput.Render);
    assert.equal(loaded.state.canRetry, false);
    assert.equal(loaded.state.canFight, true);
    assert.equal(loaded.state.showLevelStepper, true);
    assert.equal(loaded.state.stageCaption, '第 3 关');
    assert.equal(loaded.state.staminaCost, 5);
    assert.equal(loaded.state.canPrev, true);
    assert.equal(loaded.state.canNext, false);

    // 推送同步到第 4 关：自动切到第 4 关
    assert.ok(pushHandler);
    pushHandler({ info: { type: ItemBattleType.Equip, level: 4 } });
    const synced = lastRender();
    assert.ok(synced && synced.kind === ItemBattleOutput.Render);
    assert.equal(synced.state.stageCaption, '第 4 关');

    // 切回第 3 关并尝试开战（服务端已弹 CmdTips 时不再重复弹通用失败提示）
    EventMgr.instance.emit(ItemBattleEvent.StepLevel, -1);
    nextStartResult = null;
    nextStartFailure = NetFailureReason.ServerError;
    EventMgr.instance.emit(ItemBattleEvent.Challenge);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(startedCalls[0], ['2', '3']);
    assert.equal(outputs.some(out => out.kind === ItemBattleOutput.Tip && out.text === ITEM_BATTLE_TEXTS.battleStartFailedTip), false);

    // 正常开战：透传 battleType=1007、itemBattleType=2、pve 10 波并关闭弹窗
    nextStartFailure = null;
    nextStartResult = { battleId: 'ib-1', seed: '123', version: '1.0.1', units: [] };
    EventMgr.instance.emit(ItemBattleEvent.Challenge);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(enteredParams.length, 1);
    assert.equal(enteredParams[0].battleType, ZC_BATTLE_TYPE_ITEM_BATTLE);
    assert.equal(enteredParams[0].itemBattleType, ItemBattleType.Equip);
    assert.equal(enteredParams[0].pve?.levelId, 70003);
    assert.equal(enteredParams[0].pve?.waves.length, 10);
    assert.equal(outputs.some(out => out.kind === ItemBattleOutput.Close), true);

    controller.dispose();
    assert.equal(removedCaller, true);
    assert.equal(repoDisposed, true);
    assert.equal(cancelledRequests, 0);
});

test('MaterialDungeon.prefab 绑定完整、DropSlots 左锚不裁切且按钮为 NONE + target=null', () => {
    const records = JSON.parse(readFileSync(assetUrl('ui/adventure/MaterialDungeon.prefab'), 'utf8')) as Array<Record<string, any>>;
    const root = records[1];
    const script = (root._components as Array<{ __id__: number }>)
        .map(ref => records[ref.__id__])
        .find(comp => comp.__type__ === 'cb1f7tNG0VOyJRvKXV8ebIv');
    assert.ok(script, '根节点必须挂载 ItemBattlePage 组件');
    const requiredFields = [
        'titleLabel', 'stageLabel', 'objectiveLabel', 'progressLabel',
        'dropList', 'tipLabel', 'prevButton', 'prevSprite', 'nextButton', 'nextSprite',
        'fightButton', 'fightSprite', 'fightLabel', 'fightCostRoot', 'fightCostIcon', 'fightCostLabel', 'closeButton',
    ];
    for (const field of requiredFields) {
        const ref = script[field];
        assert.ok(ref && typeof ref.__id__ === 'number' && records[ref.__id__], `缺少绑定：${field}`);
    }
    const dropSlots = records.find(obj => obj && obj.__type__ === 'cc.Node' && obj._name === 'DropSlots');
    const dropUt = (dropSlots._components as Array<{ __id__: number }>)
        .map(ref => records[ref.__id__])
        .find(comp => comp.__type__ === 'cc.UITransform');
    assert.equal(dropUt._anchorPoint.x, 0, 'DropSlots 必须左锚点对齐 content，避免向右偏移裁切');
    assert.equal(dropSlots._lpos.x, -264);
    assert.equal(dropUt._contentSize.width, 528);

    const buttons = records.filter(obj => obj && obj.__type__ === 'cc.Button');
    assert.equal(buttons.length, 4);
    for (const btn of buttons) {
        assert.equal(btn._transition, 0, '按钮 transition 必须为 NONE');
        assert.equal(btn._target, null, '按钮 target 必须为 null');
    }
});
