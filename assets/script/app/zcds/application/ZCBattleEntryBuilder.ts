import type { IZCGamePreparedResources } from './ZCGamePreparedResources';
import type { IZCGameEntry } from './ZCGameEntry';
import type { ZCGameEntryParams } from './ZCGameEntry';
import { buildZCClientCombatConfig } from './ZCClientCombatConfig';
import type { ZCPveDefenceWave } from '../model/ZCMatchConfig';
import { ownersForPlayerCount, ZCOwner } from '../model/ZCMapConfig';
import { buildSeatHeroLevels, buildSeatProfiles, buildSeatUnitIds } from '../model/ZCRankBoard';

/** 单次返回参数随导航传递，领地页按章节与格子恢复焦点。*/
export function buildZCBattleReturnParams(entry: Pick<IZCGameEntry, 'slgBattleType' | 'pveContext'>) {
    const pve = entry.pveContext;
    return entry.slgBattleType ? { initialTab: 'world' }
        : pve ? { initialTab: 'territory', focusChapterId: pve.chapterId, focusCellId: pve.territoryCellId } : undefined;
}

export function resolveZCBattlePlayerCount(params?: ZCGameEntryParams): 2 | 3 | 4 | undefined {
    if (!params) return undefined;
    if (!params.slgBattleType) {
        return params.pve ? params.pve.playerCount : undefined;
    }
    const count = params.battle ? params.battle.units.length : undefined;
    if (count !== 2 && count !== 3 && count !== 4) throw new Error('SLG 开战数据缺少有效参战人数');
    return count;
}

/** 纯构筑：不修改预加载配置，不捕获存档服务或控制器回调。*/
export function buildZCBattleEntry(prepared: IZCGamePreparedResources, entry?: ZCGameEntryParams): IZCGameEntry {
    const battle = (entry && entry.battle) || null;
    const pve = entry ? entry.pve : undefined;
    const selfRoleId = entry ? entry.selfRoleId : undefined;
    const captureOptions = { allowUnresolvedSelect: true } as const;
    const baseConfig = prepared.baseMatchConfig;
    const requestedEnemyCards = new Set((pve && pve.enemyCardIds ? pve.enemyCardIds : []).map(String));
    // 本地关卡名单仅供离线使用；提前裁剪会让正式回包中的英雄在构筑前就被丢掉。
    //
    //  例外是塔防（首领）关：它拿到 `battle` 也必须裁，否则「触发 npcCard 卡组」形同虚设 ——
    //    整份敌方卡池（36 张）全上，羁绊 / 卡组加成按整池算，`extraCards.enemy → npcTeam.npcCard`
    //    那套配置根本读不到（用户 2026-11-07）。塔防的敌人只有出怪表里的怪 + 首领，不靠玩家式英雄，
    //    裁掉不会丢服务端阵容：出怪卡由 `pveDefence.cards` 兜底查表，见 `ZCMatchRuntimeCompiler`。
    const clipToLevelCards = requestedEnemyCards.size > 0 && (!battle || (pve && pve.mode === 'defence'));
    //  塔防关的抽卡池只认**卡牌组**（`enemyTeamCardIds` = `npcTeam.npcCard` 的投影），不认
    //  `enemyCardIds`：后者把出怪表的波次怪也并进来了，pool 里混进波次怪 ⇒ NPC 会把它们当兵种建出来。
    //  卡牌组为空时退回 `enemyCardIds`（旧口径），保证没有队伍配置的关卡行为不变。
    const defenceTeamCards = new Set((pve?.enemyTeamCardIds ?? []).flat().map(String));
    const poolCardIds = defenceTeamCards.size > 0 ? defenceTeamCards : requestedEnemyCards;
    const pveEnemyDeck = clipToLevelCards
        ? baseConfig.enemyDeck.filter((card) => poolCardIds.has(card.id))
        : baseConfig.enemyDeck;
    const pveDefence = pve && pve.mode === 'defence' && pve.waves.length > 0 ? {
        cards: baseConfig.enemyDeck.filter(card => pve.waves.some(wave => String(wave.pvpCardId) === card.id)),
        waves: pve.waves
            .filter((wave) => wave.monsterCount > 0 && wave.showAtSeconds >= 0)
            .sort((a, b) => a.showAtSeconds - b.showAtSeconds || a.waveId - b.waveId)
            .map((wave): ZCPveDefenceWave => {
                const result: ZCPveDefenceWave = {
                    waveId: wave.waveId,
                    showAtSeconds: wave.showAtSeconds,
                    cardId: String(wave.pvpCardId),
                    monsterId: wave.monsterId,
                    monsterCount: wave.monsterCount,
                    // 波次只决定出怪计划；战斗倍率来自服务端回包。
                    tier: 1,
                };
                // BOSS 波决定 HUD 大血条与「击败首领才算赢」。
                if (wave.isBoss) result.isBoss = true;
                // 体型只在 >1 时写；1 是普通体型。
                if (wave.monsterSize && wave.monsterSize > 1) result.monsterSize = wave.monsterSize;
                return result;
            }),
    } : undefined;
    const matchConfig = pve ? { ...baseConfig } : baseConfig;
    if (pve) {
        if (pve.mode === 'defence') matchConfig.captainSpawnSeconds = 0;
        // 关卡 PVE：除本机席位外的都是 NPC 队伍 ⇒ 伤害飘字按「玩家 / 非玩家」分流
        //（见 `ZCMatchConfig.npcOwners`）。PVP 匹配不写这一格，4 个席位都按真人算。
        matchConfig.npcOwners = ownersForPlayerCount(pve.playerCount)
            .filter((owner) => owner !== ZCOwner.Player);
        // 关卡「翻地块频率」：只压 NPC 的翻地块速度（对局内 `runEnemyAI` 的最小间隔）。
        const openGrideTime = Number(pve.openGrideTime);
        if (Number.isFinite(openGrideTime) && openGrideTime > 0) {
            matchConfig.openGrideTime = openGrideTime;
        }
        // 关卡「NPC 抽卡品质乘数」：有配置就带上，缺省不写（对局内按原表权重抽）。
        if (pve.gradeProModifier) matchConfig.gradeProModifier = pve.gradeProModifier;
        if (pveEnemyDeck.length > 0) matchConfig.enemyDeck = pveEnemyDeck;
        //  塔防关的敌方阵容是本地卡牌组，服务端回包里 NPC 席位没有 heroIds ⇒
        //  必须显式声明「别再按花名册重建」，否则抽卡池会被削成只剩系统卡（金矿）。
        //  见 `ZCMatchConfig.npcDeckFromTeam`。
        if (pve.mode === 'defence' && defenceTeamCards.size > 0 && pveEnemyDeck.length > 0) {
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
        // 结算等广播认这个字段：匹配入口的 battleType（宝箱栏「开始战斗」= 1002）必须一路带到这里，
        // 否则运行时 `battleType` 落到 null ⇒ 不等 `CmdBattleResultBroMsg` ⇒ 结算页奖励区空着。
        battleType: entry ? (entry.battleType ?? entry.slgBattleType ?? null) : null,
    };
}
