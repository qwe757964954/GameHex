import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { CARD_LEVEL_UP_TABLE } from '../../../core/config/TableNames';
import type { IControllerContext, IControllerResources } from '../../../framework/controller/ControllerBase';
import { buildCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ICmdGoodsLike } from '../../common/RewardEntries';
import { createTerritorySaveStore } from '../../territory/application/TerritorySaveStoreAdapter';
import { ZCDC_LOG_DIAGNOSTICS } from '../ZCDCLogSwitch';
import type { ZCGame } from '../ZCGame';
import { MAP_DIRECTORY } from '../ZCGame';
import {
    ZCBattleController,
    type IZCBattleSessionInput,
} from './ZCBattleController';
import { buildZCBattleEntry, resolveZCBattlePlayerCount } from './ZCBattleEntryBuilder';
import type { ZCGameEntryParams } from './ZCGameEntry';
import { ZCGameLoader } from './ZCGameLoader';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';

async function prepareBattleResources(
    scope: ResourceScope,
    entry: ZCGameEntryParams | undefined,
    resources: IControllerResources,
    _caller: object,
): Promise<IZCGamePreparedResources> {
    const battle = entry ? entry.battle : undefined;
    const extraCards = entry && entry.pve ? entry.pve.waves.map(wave => wave.pvpCardId) : undefined;
    // 会话允许不带入口参数启动（`IZCBattleSessionInput.params` 可缺省），缺省时沿用本地人数口径。
    const playerCount = entry ? resolveZCBattlePlayerCount(entry) : undefined;
    const loader = new ZCGameLoader(resources, MAP_DIRECTORY, Math.random, playerCount);
    const [prepared, cardLevels] = await Promise.all([
        loader.prepare(scope, battle, extraCards),
        resources.configs.getTable(CARD_LEVEL_UP_TABLE).then(buildCardLevelUpTable).catch((error: unknown) => {
            console.warn('[BattleLoading] 兵营面板卡牌等级属性加载失败', error);
            return undefined;
        }),
    ]);
    return { ...prepared, cardLevels };
}

/**
 * 把 PVE 结果写回领地存档。
 *
 * `goods` 必须一起带进去：巡逻宝箱的奖励只在战斗结束那一刻（`CmdBattleResultBroMsg`）
 * 看得到，而「回主页播开箱 + 读条」发生在下一个场景 —— 所以它得跟着结算一起落盘
 * （见 `TerritoryBattleRecord.goods` / `TerritoryModel.presentPatrolBoxSettle`）。
 */
function resolveBattlePveResult(
    pve: NonNullable<ZCGameEntryParams['pve']>,
    victory: boolean,
    _caller: object,
    goods?: readonly ICmdGoodsLike[],
): void {
    createTerritorySaveStore(pve.territorySaveOwner).resolveBattle(
        pve.chapterId,
        pve.territoryCellId,
        pve.levelId,
        victory,
        goods,
    );
}

/** 所有入口都从这里建单局会话；资源服务由组合层注入，节点等战斗流程起来再挂。*/
export function createZCBattleSession(context: IControllerContext, input: IZCBattleSessionInput): ZCBattleController<ZCGame> {
    const startedAt = Date.now();
    const session = new ZCBattleController<ZCGame>(context, {
        prepare: prepareBattleResources,
        resolvePveResult: resolveBattlePveResult,
        buildEntry: buildZCBattleEntry,
    }, input);

    void session.ready.then(
        (resources) => {
            if (!ZCDC_LOG_DIAGNOSTICS) return;
            const phase = resources.loadDeferredArt ? '首帧资源准备完成' : '资源准备完成';
            console.info(`[BattleLoading] ${phase} ${Math.max(0, Date.now() - startedAt)}ms`);
        },
        () => {},
    );
    return session;
}
