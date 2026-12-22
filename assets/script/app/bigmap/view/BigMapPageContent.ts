import type { IBigMapArt } from '../application/BigMapArtLoader';
import { type IBigMapCityView, type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import { BIGMAP_CAMP_MOVE_TEXT } from '../model/BigMapCampMove';
import { BigMapCityState } from '../model/BigMapTypes';
import type { IBigMapCityPopupContent } from './BigMapCityPopup';
import type { IBigMapInfoPopupContent } from './BigMapInfoPopup';
import type { IBigMapPlotCardContent } from './BigMapPlotCard';
import {
    BIGMAP_PRESENTATION_TEXT,
    formatBigMapCityOpening,
    formatBigMapMonsterDetail,
    formatBigMapPlotDetail,
} from './BigMapPresentationText';

export function buildBigMapCityPopupContent(city: IBigMapCityView): IBigMapCityPopupContent {
    const desc = city.campConfig?.desc ?? city.desc;
    const lordId = city.campInfo?.occupyRoleId;
    const lordRank = lordId ? city.rankEntries.find((row) => row.roleId === lordId) : undefined;
    const lordRole = lordId ? city.campRoles.find((role) => role.roleId === lordId) : undefined;
    return {
        hasPlayerActions: city.isServerCamp,
        openingText: city.state === BigMapCityState.Unavailable || city.state === BigMapCityState.Locked
            ? formatBigMapCityOpening(city.campConfig?.openDay ?? 0) : '',
        buffs: desc ? [{ title: BIGMAP_PRESENTATION_TEXT.buffTitle, desc }] : [],
        ranks: city.rankEntries.filter((row) => !lordId || row.roleId !== lordId).map((row) => ({ rank: row.rank, name: row.name ?? '',
            score: String(row.warScore), avatarId: row.avatarId ?? '' })),
        warScore: city.warScore,
        minOccupyScore: city.minWarScore,
        lordName: city.campInfo?.occupyRoleName ?? '',
        lordScore: lordRank ? String(lordRank.warScore) : '',
        lordAvatarId: lordRole?.avatarId || lordRank?.avatarId || '',
        staminaCost: city.staminaCost,
        fightCaption: city.canAttack ? BIGMAP_PRESENTATION_TEXT.attack : BIGMAP_PRESENTATION_TEXT.cannotAttack,
        fightEnabled: city.canAttack,
    };
}

export function buildBigMapPlotCardContent(
    data: IBigMapViewState,
    mode: BigMapMode,
    selectedPlotHexId: number,
    pendingMoveInstanceId: number,
    art: IBigMapArt | null,
): IBigMapPlotCardContent | null {
    if (mode !== BigMapMode.Base || selectedPlotHexId < 0) return null;
    const detail = data.plotDetails.get(selectedPlotHexId);
    if (!detail) return null;
    const busy = detail.queueSlotIndex >= 0;
    const moving = pendingMoveInstanceId > 0 && pendingMoveInstanceId === detail.instanceId;
    const canHarvest = detail.instanceId > 0
        && (detail.stored > 0 || data.collectableBuildings.has(detail.buildingId));
    return {
        hexId: selectedPlotHexId,
        name: detail.name,
        level: detail.level,
        targetLevel: detail.targetLevel,
        body: formatBigMapPlotDetail(detail) + (moving ? `\n${BIGMAP_PRESENTATION_TEXT.moveHint}` : ''),
        icon: art?.buildings.get(detail.buildingId) ?? null,
        busy,
        remainSeconds: detail.remainSeconds,
        primary: {
            text: busy ? BIGMAP_PRESENTATION_TEXT.cancelBuild : BIGMAP_PRESENTATION_TEXT.upgrade,
            enabled: !data.ui.baseActionPending && (busy || detail.canUpgrade),
        },
        secondary: canHarvest || !busy ? {
            text: canHarvest ? data.isServerBase ? BIGMAP_PRESENTATION_TEXT.harvest
                : `${BIGMAP_PRESENTATION_TEXT.harvest} ${detail.stored}`
                : moving ? BIGMAP_PRESENTATION_TEXT.moveCancel : BIGMAP_PRESENTATION_TEXT.move,
            enabled: !data.ui.baseActionPending,
        } : null,
    };
}

export function buildBigMapInfoPopupContent(
    data: IBigMapViewState,
    mode: BigMapMode,
    selectedMonsterId: number,
    baseActionPending: boolean,
    art: IBigMapArt | null,
): IBigMapInfoPopupContent | null {
    if (data.ui.pendingCampMoveId > 0 && data.ui.selectedBaseHexId >= 0) {
        const city = data.cities.get(data.ui.pendingCampMoveId);
        return {
            title: BIGMAP_CAMP_MOVE_TEXT.confirm, body: `目标据点：${city?.name ?? data.ui.pendingCampMoveId}\n目标格：${data.ui.selectedBaseHexId}`,
            icon: null, primary: { text: BIGMAP_CAMP_MOVE_TEXT.confirm, enabled: !baseActionPending },
            secondary: { text: BIGMAP_CAMP_MOVE_TEXT.cancel, enabled: !baseActionPending },
        };
    }
    if (mode === BigMapMode.Base) return null;
    const monster = selectedMonsterId !== 0 ? data.monsters.get(selectedMonsterId) : null;
    if (!monster) return null;
    return {
        title: `${monster.name}（${monster.level} 级）`, body: formatBigMapMonsterDetail(monster),
        icon: art?.monster ?? null,
        primary: { text: monster.canAttack ? (monster.rallyOpen ? '集结' : '攻打') : monster.respawnInSeconds > 0 ? '等待刷新' : '暂不可挑战',
            enabled: monster.canAttack }, secondary: { text: '定位', enabled: true },
    };
}
