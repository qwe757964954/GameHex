import { ownersForPlayerCount, ZCOwner } from '../model/ZCMapConfig';
import type { ZCPveDefenceWave } from '../model/ZCMatchConfig';
import { buildSeatHeroLevels, buildSeatProfiles, buildSeatUnitIds } from '../model/ZCRankBoard';
import { buildZCClientCombatConfig } from './ZCClientCombatConfig';
import { type IZCGameEntry, type ZCGameEntryParams, ZCGameEntryMode } from './ZCGameEntry';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';
import { ZC_BATTLE_TYPE_RANK_MATCH } from '../../battle/BattleStartModel';
import { MainTab } from '../../main/MainTabModel';

/** 单次返回参数随导航传递，领地页按章节与格子恢复焦点。*/
export function buildZCBattleReturnParams(entry: Pick<IZCGameEntry, 'slgBattleType' | 'pveContext' | 'battleType'>) {
    if (entry.battleType === ZC_BATTLE_TYPE_RANK_MATCH) {
        return { initialTab: MainTab.Challenge, reopenRankMatch: true };
    }
    const pve = entry.pveContext;
    return entry.slgBattleType ? { initialTab: 'world' }
        : pve ? { initialTab: 'territory', focusChapterId: pve.chapterId, focusCellId: pve.territoryCellId } : undefined;
}

export function resolveZCBattlePlayerCount(params: ZCGameEntryParams): 2 | 3 | 4 | undefined {
    if (!params.slgBattleType) {
        return params.pve ? params.pve.playerCount : undefined;
    }
    const count = params.battle ? params.battle.units.length : undefined;
    if (count !== 2 && count !== 3 && count !== 4) throw new Error('SLG 开战数据缺少有效参战人数');
    return count;
}

/**
 * 出怪表波次（`ITerritoryBattleNavParams.waves`）→ 战斗波次。
 *
 * 生命 / 攻击系数只带「相对关卡基准的差」，等于 1 时不写键，保证旧表与旧快照同形。
 * 关卡级倍率由服务端回包下发，本函数不参与（见 `ZCPveDefenceWave.hpRate`）。
 */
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
    // BOSS 波决定 HUD 大血条与「击败首领才算赢」。
    if (wave.isBoss) result.isBoss = true;
    // 体型只在 >1 时写；1 是普通体型。
    if (wave.monsterSize && wave.monsterSize > 1) result.monsterSize = wave.monsterSize;
    const hpRate = Number(wave.hpRate);
    if (Number.isFinite(hpRate) && hpRate > 0 && hpRate !== 1) result.hpRate = hpRate;
    const attackRate = Number(wave.attackRate);
    if (Number.isFinite(attackRate) && attackRate > 0 && attackRate !== 1) result.attackRate = attackRate;
    return result;
}

/** 纯构筑：不修改预加载配置，不捕获存档服务或控制器回调。*/
export function buildZCBattleEntry(prepared: IZCGamePreparedResources, entry?: ZCGameEntryParams): IZCGameEntry {
    const battle = (entry && entry.battle) || null;
    const pve = entry ? entry.pve : undefined;
    const selfRoleId = entry ? entry.selfRoleId : undefined;
    const captureOptions = { allowUnresolvedSelect: true } as const;
    const baseConfig = prepared.baseMatchConfig;
    const requestedEnemyCards = new Set((pve && pve.enemyCardIds ? pve.enemyCardIds : []).map(String));
    // 本地关卡名单只在离线时使用；提前裁剪会把正式回包里的英雄在构筑前丢掉。
    // 塔防（首领）关是例外：拿到 `battle` 也要裁，否则整份敌方卡池全上，`npcTeam.npcCard`
    // 配的卡组读不到；出怪卡由 `pveDefence.cards` 兜底，裁掉不丢服务端阵容。
    const clipToLevelCards = requestedEnemyCards.size > 0 && (!battle || (pve && pve.mode === ZCGameEntryMode.Defence));
    // 塔防关的抽卡池只认卡牌组（`npcTeam.npcCard` 的投影）；`enemyCardIds` 混着出怪表的波次怪，
    // NPC 会把它们当兵种建出来。卡牌组为空时退回 `enemyCardIds`，无队伍配置的关卡行为不变。
    const defenceTeamCards = new Set((pve?.enemyTeamCardIds ?? []).flat().map(String));
    const poolCardIds = defenceTeamCards.size > 0 ? defenceTeamCards : requestedEnemyCards;
    const pveEnemyDeck = clipToLevelCards
        ? baseConfig.enemyDeck.filter((card) => poolCardIds.has(card.id))
        : baseConfig.enemyDeck;
    const pveDefence = pve && pve.mode === ZCGameEntryMode.Defence && pve.waves.length > 0 ? {
        cards: baseConfig.enemyDeck.filter(card => pve.waves.some(wave => String(wave.pvpCardId) === card.id)),
        waves: pve.waves
            .filter((wave) => wave.monsterCount > 0 && wave.showAtSeconds >= 0)
            .sort((a, b) => a.showAtSeconds - b.showAtSeconds || a.waveId - b.waveId)
            .map(projectDefenceWave),
    } : undefined;
    const matchConfig = pve ? { ...baseConfig } : baseConfig;
    if (pve) {
        if (pve.mode === ZCGameEntryMode.Defence) matchConfig.captainSpawnSeconds = 0;
        // 关卡 PVE 除本机席位外都是 NPC 队伍，伤害飘字按「玩家 / 非玩家」分流
        //（见 `ZCMatchConfig.npcOwners`）；PVP 匹配不写这一格。
        matchConfig.npcOwners = ownersForPlayerCount(pve.playerCount)
            .filter((owner) => owner !== ZCOwner.Player);
        // 关卡翻地块频率：只压 NPC 翻地块的最小间隔（对局内 `runEnemyAI`）。
        const openGrideTime = Number(pve.openGrideTime);
        if (Number.isFinite(openGrideTime) && openGrideTime > 0) {
            matchConfig.openGrideTime = openGrideTime;
        }
        // 关卡「NPC 抽卡品质乘数」：有配置就带上，缺省不写（对局内按原表权重抽）。
        if (pve.gradeProModifier) matchConfig.gradeProModifier = pve.gradeProModifier;
        if (pveEnemyDeck.length > 0) matchConfig.enemyDeck = pveEnemyDeck;
        // 塔防关的敌方阵容来自本地卡牌组，服务端回包里 NPC 席位没有 heroIds，
        // 必须声明不再按花名册重建，否则抽卡池只剩系统卡（金矿）。见 `ZCMatchConfig.npcDeckFromTeam`。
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
        const self = (selfRoleId ? sorted.find((u) => u.roleId === selfRoleId) : undefined) ?? sorted[0];
        const foe = sorted.find((u) => u !== self) ?? sorted[1];
        playerAvatars = {
            player: (self && self.avatarId) || '',
            enemy: (foe && foe.avatarId) || '',
        };
        // 对局内排行榜按 2~4 席逐行渲染，必须把全量档案随 entry 一起交接。
        seatProfiles = Array.from(buildSeatProfiles(battle.units, selfRoleId ?? null));
        // 战斗统计要按服务端单元 id 归属，同一份席位分配逻辑派生（见 buildSeatUnitIds）。
        seatUnitIds = Array.from(buildSeatUnitIds(battle.units, selfRoleId ?? null));
        // 结算 MVP 的 `Lv.x`：英雄等级只随 startBattle 回包下发，本地局没有。
        heroLevels = Array.from(buildSeatHeroLevels(battle.units, selfRoleId ?? null));
        for (const unit of sorted) {
            if (unit.heroAttrs && unit.heroAttrs.length > 0) {
                console.info('[对局卡牌属性·服务端]', unit.campId, JSON.stringify(unit.heroAttrs));
            }
        }
    }
    return {
        resources: prepared,
        battleSeed: (battle && battle.seed) ?? null,
        matchConfig: clientCombat.config,
        playerAvatars, seatProfiles, seatUnitIds, heroLevels,
        pveContext: pve ? { chapterId: pve.chapterId, territoryCellId: pve.territoryCellId, levelId: pve.levelId } : null,
        slgBattleType: entry ? (entry.slgBattleType ?? null) : null,
        // 结算广播认这个字段：入口的 battleType（如宝箱栏「开始战斗」= 1002）必须带到这里，
        // 否则运行时落到 null，不等 `CmdBattleResultBroMsg`，结算页奖励区为空。
        battleType: entry ? (entry.battleType ?? entry.slgBattleType ?? null) : null,
    };
}
