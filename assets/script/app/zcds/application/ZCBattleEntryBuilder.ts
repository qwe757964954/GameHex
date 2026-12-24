import { ownersForPlayerCount, ZCOwner } from '../model/ZCMapConfig';
import type { ZCPveDefenceWave } from '../model/ZCMatchConfig';
import { findCatalogCard, type ZCDeckCard } from '../model/ZCCombatCatalog';
import { buildSeatHeroLevels, buildSeatProfiles, buildSeatUnitIds } from '../model/ZCRankBoard';
import { buildZCClientCombatConfig } from './ZCClientCombatConfig';
import { type IZCGameEntry, type ZCGameEntryParams, ZCGameEntryMode } from './ZCGameEntry';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';
import { findBattleSelfUnit, ZC_BATTLE_TYPE_ITEM_BATTLE, ZC_BATTLE_TYPE_RANK_MATCH, ZC_BATTLE_UNIT_TYPE } from '../../battle/BattleStartModel';
import { MainTab } from '../../main/MainTabModel';
import { ZCDC_LOG_DIAGNOSTICS } from '../ZCDCLogSwitch';

export function buildZCBattleReturnParams(entry: Pick<IZCGameEntry, 'slgBattleType' | 'slgReturnHexId' | 'pveContext' | 'battleType' | 'itemBattleType'>) {
    if (entry.battleType === ZC_BATTLE_TYPE_RANK_MATCH) {
        return { initialTab: MainTab.Challenge, reopenRankMatch: true };
    }
    if (entry.battleType === ZC_BATTLE_TYPE_ITEM_BATTLE) {
        return {
            initialTab: MainTab.Challenge,
            ...(entry.itemBattleType !== undefined ? { reopenItemBattleType: entry.itemBattleType } : {}),
        };
    }
    const pve = entry.pveContext;
    return entry.slgBattleType ? {
        initialTab: 'world',
        ...(entry.slgReturnHexId !== undefined ? { slgReturnHexId: entry.slgReturnHexId } : {}),
    }
        : pve ? {
            initialTab: 'territory', focusChapterId: pve.chapterId, focusCellId: pve.territoryCellId,
            ...(pve.territoryCamera ? { territoryCamera: pve.territoryCamera } : {}),
        } : undefined;
}

export function resolveZCBattlePlayerCount(params: ZCGameEntryParams): 2 | 3 | 4 | undefined {
    if (!params.slgBattleType) {
        return params.pve ? params.pve.playerCount : undefined;
    }
    const count = params.battle ? params.battle.units.length : undefined;
    if (count !== 2 && count !== 3 && count !== 4) throw new Error('SLG 开战数据缺少有效参战人数');
    return count;
}

export function projectDefenceWave(
    wave: NonNullable<ZCGameEntryParams['pve']>['waves'][number],
): ZCPveDefenceWave {
    const result: ZCPveDefenceWave = {
        waveId: wave.waveId,
        showAtSeconds: wave.showAtSeconds,
        cardId: String(wave.pvpCardId),
        monsterId: wave.monsterId,
        monsterCount: wave.monsterCount,
        tier: 1,
    };

    if (wave.isBoss) result.isBoss = true;

    if (wave.monsterSize && wave.monsterSize > 1) result.monsterSize = wave.monsterSize;
    const hpRate = Number(wave.hpRate);
    if (Number.isFinite(hpRate) && hpRate > 0 && hpRate !== 1) result.hpRate = hpRate;
    const attackRate = Number(wave.attackRate);
    if (Number.isFinite(attackRate) && attackRate > 0 && attackRate !== 1) result.attackRate = attackRate;
    const restMonsterNum = Number(wave.restMonsterNum);
    if (Number.isFinite(restMonsterNum) && restMonsterNum > 0) result.restMonsterNum = Math.floor(restMonsterNum);
    return result;
}

/**
 * 塔防波次卡：敌方可出卡默认来自 `enemyDeck`（pvpCard 体系）；精英/领主怪行只在
 * monsterCard 卡表目录里（没有同名 pvpCard），按 id 从运行时卡表目录补入波次卡池。
 */
function collectDefenceCards(
    enemyDeck: readonly ZCDeckCard[],
    waveCardIds: ReadonlySet<string>,
): readonly ZCDeckCard[] {
    const cards: ZCDeckCard[] = enemyDeck.filter((card) => waveCardIds.has(card.id));
    const known = new Set(cards.map((card) => card.id));
    for (const cardId of waveCardIds) {
        if (known.has(cardId)) continue;
        const card = findCatalogCard(cardId);
        if (!card) continue;
        cards.push(card);
        known.add(cardId);
    }
    return cards;
}

export function buildZCBattleEntry(prepared: IZCGamePreparedResources, entry?: ZCGameEntryParams): IZCGameEntry {
    const battle = (entry && entry.battle) || null;
    const pve = entry ? entry.pve : undefined;
    const selfRoleId = entry ? entry.selfRoleId : undefined;
    const captureOptions = {
        allowUnresolvedSelect: true, rallyBattle: entry?.rallyBattle === true, rallyAutoJoin: entry?.rallyAutoJoin,
    } as const;
    const baseConfig = prepared.baseMatchConfig;
    const requestedEnemyCards = new Set((pve && pve.enemyCardIds ? pve.enemyCardIds : []).map(String));

    const clipToLevelCards = requestedEnemyCards.size > 0 && (!battle || (pve && pve.mode === ZCGameEntryMode.Defence));

    const defenceTeamCards = new Set((pve?.enemyTeamCardIds ?? []).flat().map(String));
    const poolCardIds = defenceTeamCards.size > 0 ? defenceTeamCards : requestedEnemyCards;
    const pveEnemyDeck = clipToLevelCards
        ? baseConfig.enemyDeck.filter((card) => poolCardIds.has(card.id))
        : baseConfig.enemyDeck;
    const defenceWaveCardIds = new Set(
        pve && pve.mode === ZCGameEntryMode.Defence ? pve.waves.map((wave) => String(wave.pvpCardId)) : [],
    );
    const pveDefence = pve && pve.mode === ZCGameEntryMode.Defence && pve.waves.length > 0 ? {
        cards: collectDefenceCards(baseConfig.enemyDeck, defenceWaveCardIds),
        waves: pve.waves
            .filter((wave) => wave.monsterCount > 0 && wave.showAtSeconds >= 0)
            .sort((a, b) => a.showAtSeconds - b.showAtSeconds || a.waveId - b.waveId)
            .map(projectDefenceWave),
        ...(prepared.chapterBossHpShow !== undefined ? { bossHpShow: prepared.chapterBossHpShow } : {}),
    } : undefined;
    const matchConfig = pve ? { ...baseConfig } : baseConfig;
    if (pve) {
        if (pve.mode === ZCGameEntryMode.Defence) matchConfig.captainSpawnSeconds = 0;

        matchConfig.npcOwners = ownersForPlayerCount(pve.playerCount)
            .filter((owner) => owner !== ZCOwner.Player);

        const openGrideTime = Number(pve.openGrideTime);
        if (Number.isFinite(openGrideTime) && openGrideTime > 0) {
            matchConfig.openGrideTime = openGrideTime;
        }

        if (pve.gradeProModifier) matchConfig.gradeProModifier = pve.gradeProModifier;
        if (pveEnemyDeck.length > 0) matchConfig.enemyDeck = pveEnemyDeck;

        if (pve.mode === ZCGameEntryMode.Defence && defenceTeamCards.size > 0 && pveEnemyDeck.length > 0) {
            matchConfig.npcDeckFromTeam = true;
        }
        if (pveDefence && pveDefence.waves.length > 0) matchConfig.pveDefence = pveDefence;
    }
    const clientCombat = buildZCClientCombatConfig(
        matchConfig,
        battle,
        selfRoleId,
        captureOptions,
    );
    let playerAvatars: IZCGameEntry['playerAvatars'] = null;
    let seatProfiles: IZCGameEntry['seatProfiles'] = [];
    let seatUnitIds: IZCGameEntry['seatUnitIds'] = [];
    let heroLevels: IZCGameEntry['heroLevels'] = [];
    if (battle && battle.units && battle.units.length > 0) {
        const sorted = battle.units.slice().sort((a, b) => a.campId - b.campId);
        const self = findBattleSelfUnit(sorted, selfRoleId) ?? sorted[0];
        const boss = clientCombat.config.map.rallyBossOwner;
        const foe = boss
            ? sorted.find(u => u.unitType === ZC_BATTLE_UNIT_TYPE.Monster)
            : sorted.find((u) => u !== self);
        playerAvatars = {
            player: (self && self.avatarId) || '',
            enemy: (foe && foe.avatarId) || '',
        };

        const managed = clientCombat.config.map.rallyAutoJoin;
        seatProfiles = Array.from(buildSeatProfiles(battle.units, selfRoleId ?? null), ([owner, profile]) => {
            if (!boss || owner === ZCOwner.Player) return [owner, profile] as const;
            const label = owner === boss ? 'BOSS' : managed && managed.owners.includes(owner) ? '托管' : '友军';
            return [owner, { ...profile, name: `[${label}]${profile.name}` }] as const;
        });

        seatUnitIds = Array.from(buildSeatUnitIds(battle.units, selfRoleId ?? null));

        heroLevels = Array.from(buildSeatHeroLevels(battle.units, selfRoleId ?? null));
        for (const unit of sorted) {
            if (unit.heroAttrs && unit.heroAttrs.length > 0 && ZCDC_LOG_DIAGNOSTICS) {
                console.info('[对局卡牌属性·服务端]', unit.campId, JSON.stringify(unit.heroAttrs));
            }
        }
    }
    return {
        resources: prepared,
        battleSeed: (battle && battle.seed) ?? null,
        matchConfig: clientCombat.config,
        playerAvatars, seatProfiles, seatUnitIds, heroLevels,
        pveContext: pve ? {
            chapterId: pve.chapterId, territoryCellId: pve.territoryCellId, levelId: pve.levelId,
            ...(pve.territoryCamera ? { territoryCamera: pve.territoryCamera } : {}),
        } : null,
        slgReturnHexId: entry?.slgReturnHexId,
        slgBattleType: entry ? (entry.slgBattleType ?? null) : null,
        rallyBattle: !!(entry && entry.rallyBattle),

        battleType: entry ? (entry.battleType ?? entry.slgBattleType ?? null) : null,
        ...(entry?.itemBattleType !== undefined ? { itemBattleType: entry.itemBattleType } : {}),
    };
}
