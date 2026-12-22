import type { IBigMapBattleProgress } from '../model/BigMapBattle';
import { BIGMAP_BATTLE_TEXT, bigMapCityAttackPreview, bigMapCityHpRatio, bigMapMonsterHpRatio } from '../model/BigMapBattle';
import { BIGMAP_CAMP_QUERY_TEXT, type IBigMapCampInfo } from '../model/BigMapCampInfo';
import { BIGMAP_CAMP_ROLE_TEXT, BigMapCampRoleStatus, type IBigMapCampRoleInfo } from '../model/BigMapCampRoleInfo';
import { bigMapCityAttackGate, bigMapCityTimeline, type IBigMapCityTimeline } from '../model/BigMapCitySchedule';
import {
    buildSoloRankBoard,
    type IBigMapCityRankBoard
} from '../model/BigMapRank';
import { bigMapTerritoryOwnerOf } from '../model/BigMapTerritoryColor';
import {
    BigMapCityState,
    type IBigMapBaseState,
    type IBigMapConfig,
    type IBigMapWorld,
} from '../model/BigMapTypes';
import { bigMapCityState, bigMapCityUnlock, bigMapMonsterUnlock, type IBigMapUnlockContext } from '../model/BigMapUnlock';
import { bigMapHexDistance } from '../model/BigMapWorld';
import { rallyEntryOpen, rallyStaminaCost } from '../../rally/model/RallyRules';
import type { IRallyConfig } from '../../rally/model/RallyTypes';
import type { BigMapCampRepository } from './BigMapCampRepository';
import type { IBigMapCityView, IBigMapMonsterView } from './BigMapModel';

export interface IBigMapCampPresenterDeps {
    readonly config: IBigMapConfig;
    readonly world: IBigMapWorld;
    readonly rallyConfig?: IRallyConfig;
    readonly battle: () => IBigMapBattleProgress;
    readonly base: () => IBigMapBaseState;
    readonly now: () => number;
    readonly campRepository: () => BigMapCampRepository | undefined;
    readonly canRequestBattle?: boolean;
    readonly selfRoleId: () => string;
    readonly playerCampId: () => number;
    readonly playerBaseHexId: () => number;
    readonly unlockContext: () => IBigMapUnlockContext;
    readonly rankBoards: ReadonlyMap<number, IBigMapCityRankBoard>;
    readonly campDetailStatuses: ReadonlyMap<number, BigMapCampDetailStatus>;
    readonly campRoleStatuses: ReadonlyMap<number, BigMapCampRoleStatus>;
    readonly isStartingBattle: () => boolean;
    readonly disposed: () => boolean;
}

export class BigMapCampPresenter {
    constructor(private readonly deps: IBigMapCampPresenterDeps) {}

    cityTimeline(): IBigMapCityTimeline {
        return bigMapCityTimeline(this.deps.config.schedule, this.deps.now());
    }

    cityRankBoard(cityId: number): IBigMapCityRankBoard {
        const cached = this.deps.rankBoards.get(cityId);
        if (cached) return cached;
        if (this.deps.campRepository()) {
            return { cityId, entries: [], playerRank: 0, playerWarScore: 0, attackerCount: 0, topWarScore: 0 };
        }
        return buildSoloRankBoard(cityId, this.deps.battle().cityWarScore[cityId] ?? 0);
    }

    cityView(cityId: number): IBigMapCityView | null {
        const config = this.deps.config;
        const world = this.deps.world;
        const city = config.cities.get(cityId);
        const site = world.cities.get(cityId);
        if (!city || !site) return null;
        const repository = this.deps.campRepository();
        const context = this.deps.unlockContext();
        const playerCampId = this.deps.playerCampId();
        const campInfo = repository?.get(cityId) ?? null;
        const camp = config.camps.get(cityId);
        const timeline = this.cityTimeline();
        const campAttackReason = this.resolveCampAttackReason(cityId, campInfo, timeline);

        const state = campInfo
            ? (campInfo.opType === 1 ? BigMapCityState.Occupied : BigMapCityState.Open)
            : bigMapCityState(city, context);
        const reason = bigMapCityUnlock(city, context).reason;
        const unplayable = reason !== '' || state === BigMapCityState.Unavailable || state === BigMapCityState.Locked;
        const gate = bigMapCityAttackGate(state, timeline);
        const board = this.cityRankBoard(cityId);
        const distance = bigMapHexDistance(world.rows, world.cols, this.deps.playerBaseHexId(), site.anchorHexId);
        const preview = !repository && state === BigMapCityState.Open
            ? bigMapCityAttackPreview(
                config, this.deps.base(), city, distance,
                board.attackerCount, board.playerRank, playerCampId,
            )
            : null;
        const isPlayerCamp = playerCampId > 0 && cityId === playerCampId;
        const territoryOwner = bigMapTerritoryOwnerOf(
            isPlayerCamp || (!repository && state === BigMapCityState.Occupied),
            state === BigMapCityState.Occupied,
        );
        return {
            cityId: city.cityId,
            campConfig: camp ?? null,
            name: camp ? camp.name : city.name,
            layer: camp ? camp.occupyType : city.layer,
            level: city.cityLevel,
            state,
            unplayable,
            reason,
            hpRatio: bigMapCityHpRatio(this.deps.battle(), city),
            warScore: repository ? board.playerWarScore ?? 0
                : Math.round(this.deps.battle().cityWarScore[city.cityId] ?? 0),
            minWarScore: repository && camp ? camp.minOccupyScore
                : config.cityLevels.get(city.cityLevel)?.minOccupyWarScore ?? 0,
            staminaCost: repository && camp ? camp.staminaCost : city.staminaCost,
            rewardCoin: city.rewardCoin,
            desc: camp ? camp.desc : city.desc,
            hexId: site.anchorHexId,
            distance,
            previewDamage: preview?.damage ?? 0,
            previewWarScore: preview?.warScore ?? 0,
            inRange: preview?.inRange ?? false,
            damageCutPct: preview?.damageCutPct ?? 0,
            isPlayerCamp,
            territoryOwner,
            phase: timeline.phase,
            canAttack: repository ? campAttackReason === '' : gate.canAttack,
            attackReason: repository ? campAttackReason : gate.reason,
            playerRank: board.playerRank,
            attackerCount: board.attackerCount,
            topWarScore: board.topWarScore,
            rankEntries: board.entries,
            isServerCamp: !!repository,
            campInfo,
            campDetailStatus: this.deps.campDetailStatuses.get(cityId) ?? BigMapCampDetailStatus.Idle,
            campRoles: repository?.rolesOf(cityId) ?? [],
            campRolesStatus: this.deps.campRoleStatuses.get(cityId) ?? BigMapCampRoleStatus.Idle,
        };
    }

    allCityViews(): readonly IBigMapCityView[] {
        return Array.from(this.deps.config.cities.values())
            .map((city) => this.cityView(city.cityId))
            .filter((view): view is IBigMapCityView => view !== null);
    }

    monsterView(instanceId: number): IBigMapMonsterView | null {
        const world = this.deps.world;
        const site = world.monsters.find((item) => item.instanceId === instanceId);
        if (!site) return null;
        const monster = this.deps.config.monsters.get(site.monsterId);
        if (!monster) return null;
        const target = this.deps.rallyConfig?.targets.get(site.monsterId);
        const rallyOpen = !!monster.battle && rallyEntryOpen(monster.battle.rallyOpen, target);
        const unlock = bigMapMonsterUnlock(monster, this.deps.unlockContext());
        const battle = this.deps.battle();
        const respawnAt = monster.offlineBattle ? battle.monsterRespawnAt[instanceId] ?? 0 : 0;
        const respawnInSeconds = Math.max(0, Math.ceil(respawnAt - this.deps.now()));
        const starting = this.deps.isStartingBattle();
        return {
            instanceId,
            monsterId: site.monsterId,
            name: monster.name,
            level: monster.level,
            clearedLevel: this.deps.unlockContext().maxClearedMonsterLevel,
            hexId: site.anchorHexId,
            unlocked: unlock.unlocked,
            reason: unlock.reason,
            hpRatio: bigMapMonsterHpRatio(this.deps.config, battle, site),
            staminaCost: rallyOpen ? rallyStaminaCost(monster.staminaCost, target) : monster.staminaCost,
            respawnInSeconds,
            battle: monster.battle,
            rallyOpen,
            canAttack: (!!monster.offlineBattle || !!this.deps.canRequestBattle && !!monster.battle)
                && unlock.unlocked && respawnInSeconds === 0 && !starting && !this.deps.disposed(),
            attackReason: !unlock.unlocked ? unlock.reason : starting ? BIGMAP_BATTLE_TEXT.pending
                : monster.battle && !this.deps.canRequestBattle ? BIGMAP_BATTLE_TEXT.monsterBattleUnavailable : '',
        };
    }

    playerAttackReason(role: IBigMapCampRoleInfo | undefined): string {
        if (this.deps.disposed()) return BIGMAP_BATTLE_TEXT.closed;
        if (this.deps.isStartingBattle()) return BIGMAP_BATTLE_TEXT.pending;
        if (!role) return BIGMAP_CAMP_ROLE_TEXT.missing;
        if (role.roleId === this.deps.selfRoleId()) return BIGMAP_CAMP_ROLE_TEXT.self;
        if (role.defenseHp === 0) return BIGMAP_CAMP_ROLE_TEXT.defeated;
        if (!this.deps.canRequestBattle || !this.deps.selfRoleId() || !this.deps.world.tileById.has(role.pos)
            || !/^[1-9]\d{0,19}$/.test(role.roleId)
            || (role.roleId.length === 20 && role.roleId > '18446744073709551615')) {
            return BIGMAP_CAMP_ROLE_TEXT.unavailable;
        }
        return '';
    }

    private resolveCampAttackReason(
        campId: number,
        info: IBigMapCampInfo | null,
        timeline: IBigMapCityTimeline,
    ): string {
        if (this.deps.disposed()) return BIGMAP_BATTLE_TEXT.closed;
        if (this.deps.isStartingBattle()) return BIGMAP_BATTLE_TEXT.pending;
        if (!this.deps.config.camps.has(campId)) return BIGMAP_BATTLE_TEXT.campMissing;
        if (!this.deps.canRequestBattle) return BIGMAP_CAMP_QUERY_TEXT.attackUnavailable;
        if (!info) {
            return this.deps.campDetailStatuses.get(campId) === BigMapCampDetailStatus.Failed ? '' : BIGMAP_CAMP_QUERY_TEXT.pending;
        }
        if (info.opType === 1) return BIGMAP_BATTLE_TEXT.campOccupied;
        return bigMapCityAttackGate(BigMapCityState.Open, timeline).reason;
    }
}

export enum BigMapCampDetailStatus {
    Idle = 'idle',
    Loading = 'loading',
    Ready = 'ready',
    Failed = 'failed',
}
