import type { TerritoryCampaignStage, TerritoryCampaignWave } from './TerritoryCampaignConfig';
import { TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';

/**
 * BOSS 关承载格的「待机守护形象」。
 *
 * 需求（2026-12-07）：「每个章节的 BOSS 关卡塔防模式，在未通过前都使用关卡表内对应关卡的
 * boss 形象，并且播放 spine 待机动画（在建筑 id 的地块上播放），等到通关后再切回建筑样式」。
 *
 * 四条口径（改之前先读，任一条放宽都会在别处露馅）：
 * ① **只认承载格**（配了 `buildingId` 的那格）：与 `stationRenderOf`「一个节点只在一块地上长 UI」
 *    同源 —— 一关 footprint 五到十格，每格站一只 BOSS 就是满屏 BOSS；
 * ② **未解锁也站**（2026-12-08 用户：「未通过、待解锁状态都是 boss 的 idle 呼吸，只是模型放大
 *    对应的尺寸，现在用的还是建筑」）：BOSS 是「**建筑替换**」，只要这一关还没打穿，
 *    承载格上就该是它 —— 锁 / 价格仍照常画在它身上（它们住在 `StationCaptionLayer` 之上，
 *    本来就不抢同一层）。唯一例外是**还没披露**的格：`syncStations` 都不画那些格，
 *    BOSS 抢先露头就是「云外面站着一只怪」（同 `buildTerritoryChestRescueBubbles` 的揭示闸）；
 * ③ **通关按片区口径**（`isAreaPassed`）：与编号气泡 / 绿块 / 红框同一份判据，
 *    否则会出现「气泡已经变蓝、BOSS 还站着」；
 * ④ **只认塔防关**：`stage.isBoss`（= `levelMod === 2`）就是 BOSS 关的唯一定义，
 *    别再拿站点 type 或 `monsterType` 另判一遍。
 */
export interface ITerritoryBossGuard {
    readonly cellId: number;
    readonly levelId: number;
    readonly monsterId: number;
    /**
     * `defenceModWave.monsterSize`（1 = 普通 / 2 = BOSS 体型）。
     *
     * 地图侧只拿它「再放大一档」（见 `TERRITORY_BOSS_GUARD_SCALE_MAX`），
     * 与战斗内 `defenceMonsterScale` 同一列、同一个含义，但**不互相 import**（领地页不拖 zcds）。
     */
    readonly monsterSize: number;
}

/**
 * 这一关的 BOSS 波：优先 `isBoss`（`monsterType === 3`），
 * 老表没标 `monsterType` 时按最后一波 —— 与 `projectDefenceWaves` 的兜底逐字相同。
 */
export function territoryBossWaveOf(stage: TerritoryCampaignStage): TerritoryCampaignWave | null {
    const waves = stage.waves;
    if (waves.length === 0) return null;
    for (let i = 0; i < waves.length; i++) {
        if (waves[i].isBoss) return waves[i];
    }
    return waves[waves.length - 1];
}

/**
 * 当前这一拍该站在地图上的 BOSS（每章 0~2 只：第 5 关 / 第 10 关）。
 *
 * 纯函数：只读站点、关卡绑定与进度查询，不碰节点 / 资源 —— 资源是否存在由视图侧再判一次
 * （`input.art.monsterPrefabs`），两处用同一个「有没有这只 prefab」的判据，
 * 避免「建筑被摘掉了、BOSS 却没建出来」的空格。
 */
export function buildTerritoryBossGuards(
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    progress: {
        isCellUnlocked(cellId: number): boolean;
        isAreaPassed(cellId: number): boolean;
    },
    /**
     * 已经披露（云散 / 提前披露）的格。给了 ⇒ 未解锁且不在其中的格不站（口径 ② 的揭示闸）；
     * 不给 ⇒ 按「都披露了」处理（老夹具 / 只关心选谁的单测不必再造一份列表）。
     */
    revealedCells?: readonly number[],
): readonly ITerritoryBossGuard[] {
    if (stageByCell.size === 0) return [];
    const revealed = revealedCells ? new Set<number>(revealedCells) : null;
    const guards: ITerritoryBossGuard[] = [];
    for (const site of sites) {
        // 巡逻宝箱格不是「关卡建筑」：那一格站的是宝箱模型（+ 通过后的救援主角），
        // 把 BOSS 替上去 = 每个宝箱旁边都多一只静止的怪（用户 12-07 反馈的错象）。
        // BOSS 只给真正的关卡承载格（`stage` / `boss`）替建筑。
        if (site.type === TERRITORY_SITE_TYPE.PatrolChest) continue;
        // 没有 `buildingId` 就没有「被替换的建筑」：BOSS 也就没有登场的地块（口径 ①）。
        if (!site.buildingId) continue;
        const stage = stageByCell.get(site.cellId);
        if (!stage || !stage.isBoss) continue;
        // 口径 ②：未通过就站，跟「买没买下这一格」无关；只有还没披露的格要压住。
        if (!progress.isCellUnlocked(site.cellId) && revealed && !revealed.has(site.cellId)) continue;
        if (progress.isAreaPassed(site.cellId)) continue;
        const wave = territoryBossWaveOf(stage);
        if (!wave || !(wave.monsterId > 0)) continue;
        guards.push(Object.freeze({
            cellId: site.cellId,
            levelId: stage.levelId,
            monsterId: wave.monsterId,
            monsterSize: wave.monsterSize,
        }));
    }
    return guards;
}
