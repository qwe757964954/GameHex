import { CARD_LEVEL_UP_TABLE, CHAPTER_NAME_TABLE } from '../../../core/config/TableNames';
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

interface IChapterBossHpShowRow {
    readonly chapterId: number;
    readonly chapterBossHpShow?: number;
}

async function loadChapterBossHpShow(
    resources: IControllerResources,
    chapterId: number | undefined,
): Promise<number | undefined> {
    if (!Number.isFinite(chapterId)) return undefined;
    try {
        const rows = await resources.configs.getTable<IChapterBossHpShowRow>(CHAPTER_NAME_TABLE);
        const row = rows.find((entry) => entry.chapterId === chapterId);
        const value = Number(row?.chapterBossHpShow);
        return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch (error) {
        if (ZCDC_LOG_WARNINGS) console.warn('[BattleLoading] 章节首领血量显示配置加载失败', error);
        return undefined;
    }
}

async function prepareBattleResources(
    resources: IControllerResources,
    entry?: ZCGameEntryParams,
): Promise<IZCGamePreparedResources> {
    const battle = entry ? entry.battle : undefined;
    const extraCards = entry && entry.pve ? entry.pve.waves.map(wave => wave.pvpCardId) : undefined;

    const playerCount = entry ? resolveZCBattlePlayerCount(entry) : undefined;
    const loader = new ZCGameLoader(resources, MAP_DIRECTORY, Math.random, playerCount);
    const [prepared, cardLevels, chapterBossHpShow] = await Promise.all([
        loader.prepare(resources.scope, battle, extraCards),
        resources.configs.getTable(CARD_LEVEL_UP_TABLE).then(buildCardLevelUpTable).catch((error: unknown) => {
            if (ZCDC_LOG_WARNINGS) console.warn('[BattleLoading] 兵营面板卡牌等级属性加载失败', error);
            return undefined;
        }),
        loadChapterBossHpShow(resources, entry?.pve?.chapterId),
    ]);
    return { ...prepared, cardLevels, ...(chapterBossHpShow !== undefined ? { chapterBossHpShow } : {}) };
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
