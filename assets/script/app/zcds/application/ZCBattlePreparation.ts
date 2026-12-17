import { CARD_LEVEL_UP_TABLE } from '../../../core/config/TableNames';
import type { IControllerContext, IControllerResources } from '../../../framework/controller/ControllerBase';
import { buildCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ICmdGoodsLike } from '../../common/RewardEntries';
import { createTerritorySaveStore } from '../../territory/application/TerritorySaveStoreAdapter';
import { ZCDC_LOG_DIAGNOSTICS, ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { type ZCGame, MAP_DIRECTORY } from '../ZCGame';
import {
    ZCBattleController,
    type IZCBattleSessionInput,
} from './ZCBattleController';
import { buildZCBattleEntry, resolveZCBattlePlayerCount } from './ZCBattleEntryBuilder';
import type { ZCGameEntryParams } from './ZCGameEntry';
import { ZCGameLoader } from './ZCGameLoader';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';

async function prepareBattleResources(
    resources: IControllerResources,
    entry?: ZCGameEntryParams,
): Promise<IZCGamePreparedResources> {
    const battle = entry ? entry.battle : undefined;
    const extraCards = entry && entry.pve ? entry.pve.waves.map(wave => wave.pvpCardId) : undefined;

    const playerCount = entry ? resolveZCBattlePlayerCount(entry) : undefined;
    const loader = new ZCGameLoader(resources, MAP_DIRECTORY, Math.random, playerCount);
    const [prepared, cardLevels] = await Promise.all([
        loader.prepare(resources.scope, battle, extraCards),
        resources.configs.getTable(CARD_LEVEL_UP_TABLE).then(buildCardLevelUpTable).catch((error: unknown) => {
            if (ZCDC_LOG_WARNINGS) console.warn('[BattleLoading] 兵营面板卡牌等级属性加载失败', error);
            return undefined;
        }),
    ]);
    return { ...prepared, cardLevels };
}

function resolveBattlePveResult(
    pve: NonNullable<ZCGameEntryParams['pve']>,
    victory: boolean,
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
