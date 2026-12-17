import { isTerritoryModelBuildingId, isTerritoryModelRewardId } from './TerritoryMapConfig';
import {
    TERRITORY_PREVIEW_TYPE,
    type ITerritoryPreviewRule,
} from './TerritoryPreviewConfig';

/**
 * 预告格上「站的卡牌形象」（2026-12-10 第 185 批）。
 *
 * 需求：*「新增 bonus 类型地块 332 / 249，展示的地块上放置对应的卡牌形象（2026-12-17 对换后
 * 332 = 分裂菇 68014 / 249 = 水手菇 68011），播放对应的待机动作」*。
 *
 * 三条口径（改之前先读）：
 * ① **数据只认预告表的 `previewCardId`**：地图站点只表达「这一格是什么、怎么解锁」，
 *    「格上站谁」是表现层的事 —— 挂在地图上就得改编辑器 schema + 把章节 json 重发一遍给服务端；
 * ② **只认地块类型**（`previewType = 2`）：整关披露没有「每格站谁」的语义（解析层已经把
 *    非地块类型的 `cardId` 归零，这里再判一次是给手搓夹具兜底）；
 * ③ **跟着揭示走**：还没散云 / 还没被提前披露的格不站人（否则云外面站着一只 —— 与
 *    `buildTerritoryBossGuards` 的揭示闸同源）。传进来的必须是**预告披露集合**
 *    （`viewState.previewCells`），不能是 `revealedCells`：格子号跨章复用（第 4 / 6 章也有 332、
 *    第 7 章也有 249），用 `revealedCells` 会让卡牌在别的章凭空站到同名格上；`previewCells`
 *    由本章能算通的规则产出，天然按章收口。
 *
 * 激活之后**照旧站**（用户 2026-12-10 定案「保留」）：这一格本身就是「给某张卡的碎片」，
 * 卡牌站在上面就是它的身份牌；激活只摘锁、收进度，不换外观。
 */
export interface ITerritoryBonusCard {
    readonly cellId: number;
    /** `pvpCard.id`，由加载器换成 `unitPrefabPath` 的 prefab。 */
    readonly cardId: number;
}

/**
 * 这一拍该站哪几张卡。
 *
 * @param rules 本章的预告规则（`TerritoryCampaignRepository` 解析出来的那份）
 * @param revealedCells 本章**已披露**的格（`viewState.previewCells`，不是 `revealedCells`）；不传 = 按「都露出」处理
 */
export function buildTerritoryBonusCards(
    rules: readonly ITerritoryPreviewRule[] | undefined,
    revealedCells?: readonly number[],
): readonly ITerritoryBonusCard[] {
    if (!rules || rules.length === 0) return [];
    const revealed = revealedCells ? new Set<number>(revealedCells) : null;
    const out: ITerritoryBonusCard[] = [];
    for (const rule of rules) {
        if (rule.type !== TERRITORY_PREVIEW_TYPE.Cell) continue;
        if (!(rule.cardId > 0)) continue;
        if (revealed && !revealed.has(rule.target)) continue;
        out.push(Object.freeze({ cellId: rule.target, cardId: rule.cardId }));
    }
    // 同一格被两行预告指向（脏配置）⇒ 只留第一条，别在同一格叠两只骨架。
    out.sort((a, b) => a.cellId - b.cellId);
    const unique: ITerritoryBonusCard[] = [];
    for (const item of out) {
        if (unique.length > 0 && unique[unique.length - 1].cellId === item.cellId) continue;
        unique.push(item);
    }
    return unique;
}

/**
 * 这一格是不是「**站模型**的装饰格」—— 表现层两处共用的唯一判据：
 *
 * ① 建筑 id 以 `3` 开头（{@link isTerritoryModelBuildingId}，2026-12-14 起的号段）；
 * ② 固定资源点的 `rewardId` 以 `3` 开头（{@link isTerritoryModelRewardId}，2026-12-15 第 232 批：
 *    第 1 章 332 / 249 = 3002 / 3001（2026-12-17 奖励与模型对换），模型站在格上时不再画宝箱，
 *    点击直接播奖励）；
 * ③ 预告表给这一格配了卡牌形象（332 = 分裂菇 68014 / 249 = 水手菇 68011）——
 *    这两格现在仍是 `buildingId = ""`，靠这条兜住「模型已经站在格上」的事实。
 *
 * 两处消费（口径必须一致，别再各写一份）：
 * - `view/TerritoryStationPresentation`：命中 ⇒ **不画宝箱**（可激活小图标 + 解锁态大图都让位）；
 * - `application/TerritoryModel`：命中 ⇒ 领奖时**跳过开箱表演**，只飞卡牌碎片粒子
 *   （同一天第 199 批：「银币足够，点击就直接跳过宝箱动画，播放卡牌碎片粒子动画即可」）。
 */
export function territoryCellHostsModel(
    buildingId: string | null | undefined,
    bonusCards: readonly ITerritoryBonusCard[] | undefined,
    cellId: number,
    rewardId?: number | null,
): boolean {
    if (isTerritoryModelBuildingId(buildingId)) return true;
    if (isTerritoryModelRewardId(rewardId)) return true;
    if (!bonusCards?.length) return false;
    for (let i = 0; i < bonusCards.length; i += 1) {
        if (bonusCards[i].cellId === cellId) return true;
    }
    return false;
}
