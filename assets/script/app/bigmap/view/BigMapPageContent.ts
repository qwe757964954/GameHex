import type { IBigMapArt } from '../application/BigMapArtLoader';
import { type IBigMapCityView, type IBigMapViewState, BigMapMode } from '../application/BigMapViewState';
import { BIGMAP_CAMP_MOVE_TEXT } from '../model/BigMapCampMove';
import { BigMapCityState, BigMapResType } from '../model/BigMapTypes';
import type { IBigMapCityPopupContent } from './BigMapCityPopup';
import type { IBigMapInfoPopupContent } from './BigMapInfoPopup';
import type { IBigMapMonsterDropView, IBigMapMonsterPopupContent } from './BigMapMonsterPopup';
import type { IBigMapPlotCardContent } from './BigMapPlotCard';
import {
    BIGMAP_PRESENTATION_TEXT,
    formatBigMapCityOpening,
    formatBigMapMonsterDetail,
    formatBigMapPlotDetail,
} from './BigMapPresentationText';

const BIGMAP_MONSTER_POPUP_TEXT = Object.freeze({
    title: '精英野怪',
    levelPrefix: 'Lv.',
    fogHint: '迷雾笼罩 · 需发起集结协作挑战',
    stamina: '行动力',
    power: '推荐战力',
    rally: '发起集结',
    waiting: '等待刷新',
    unavailable: '暂不可挑战',
});

function buildMonsterDrops(drops: readonly { readonly resId: number; readonly number: number }[] | undefined): IBigMapMonsterDropView[] {
    return (drops ?? []).map(drop => ({ resId: drop.resId, count: String(drop.number) }));
}

export function buildBigMapMonsterPopupContent(
    data: IBigMapViewState,
    mode: BigMapMode,
    selectedMonsterId: number,
    baseActionPending: boolean,
    art: IBigMapArt | null,
): IBigMapMonsterPopupContent | null {
    if (mode === BigMapMode.Base) return null;
    const monster = selectedMonsterId !== 0 ? data.monsters.get(selectedMonsterId) : null;
    if (!monster || !monster.rallyOpen) return null;
    const stamina = data.resources.find((row) => row.type === BigMapResType.Stamina)?.amount ?? 0;
    const tile = data.world.tileById.get(monster.hexId);
    return {
        title: BIGMAP_MONSTER_POPUP_TEXT.title,
        name: `${BIGMAP_MONSTER_POPUP_TEXT.levelPrefix}${monster.level} ${monster.name}`,
        coordText: tile ? `X:${tile.column}  Y:${tile.row}` : '',
        portrait: art?.monster ?? null,
        modelPath: monster.battle?.modelPath ?? '',
        fogHint: monster.canAttack ? BIGMAP_MONSTER_POPUP_TEXT.fogHint : monster.attackReason || BIGMAP_MONSTER_POPUP_TEXT.fogHint,
        firstKillDrops: buildMonsterDrops(monster.battle?.firstKillDrops),
        normalDrops: buildMonsterDrops(monster.battle?.normalDrops),
        staminaText: `${BIGMAP_MONSTER_POPUP_TEXT.stamina} ${stamina}/${monster.staminaCost}`,
        staminaShort: stamina < monster.staminaCost,
        powerText: `${BIGMAP_MONSTER_POPUP_TEXT.power} ${monster.battle?.recommendAttack ?? 0}`,
        action: {
            text: monster.canAttack ? BIGMAP_MONSTER_POPUP_TEXT.rally
                : monster.respawnInSeconds > 0 ? BIGMAP_MONSTER_POPUP_TEXT.waiting : BIGMAP_MONSTER_POPUP_TEXT.unavailable,
            enabled: monster.canAttack && stamina >= monster.staminaCost && !baseActionPending,
        },
    };
}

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
        ranks: city.rankEntries.map((row) => ({
            rank: row.rank,
            name: (row.name ?? '').trim() || (row.roleId ? `指挥官:${row.roleId}` : ''),
            score: String(row.warScore),
            avatarId: row.avatarId ?? '',
        })),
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

export function buildBigMapOtherBaseDefenseContent(data: IBigMapViewState): IBigMapInfoPopupContent | null {
    const hexId = data.ui.selectedOtherBaseHexId;
    if (hexId < 0) return null;
    const base = data.world.baseByHex.get(hexId);
    if (!base || base.isPlayer) return null;
    return {
        title: `${base.name} · 防御信息`,
        body: `战力：${base.power}\n所在格：${hexId}`,
        icon: null,
        primary: null,
        secondary: null,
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
    if (!monster || monster.rallyOpen) return null;
    return {
        title: `${monster.name}（${monster.level} 级）`, body: formatBigMapMonsterDetail(monster),
        icon: art?.monster ?? null,
        primary: { text: monster.canAttack ? '攻打' : monster.respawnInSeconds > 0 ? '等待刷新' : '暂不可挑战',
            enabled: monster.canAttack }, secondary: { text: '定位', enabled: true },
    };
}
