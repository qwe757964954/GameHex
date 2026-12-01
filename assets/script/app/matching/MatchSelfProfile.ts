/** 身份优先读 CmdRole，登录会话仅兜底 roleId；战斗数值等待服务端回包。 */
import { sys } from 'cc';
import { CacheMgr } from '../net/CacheMgr';
import { toIdString } from '../net/RequestGuard';
import { applyHeadArt } from '../HeadArtModel';
import type { MatchProfileLookup } from '../battle/BattleStartModel';
import { cardRepository } from '../card/CardRepository';
import { getPlayerDeck } from '../zcds/model/ZCCombatCatalog';
import { LOCAL_PLAYER, MATCH_CARD_SLOTS, type MatchCardData, type MatchPlayerData } from './MatchTypes';

export interface SelfIdentity {
    readonly roleId: string;
    readonly name: string;
    /** head 表中的头像 id，非资源名。 */
    readonly avatarId: string;
}

const LOGIN_SESSION_KEY = 'login_session';

function readFromRoleCache(): SelfIdentity | null {
    let rows: readonly CmdRole[] = [];
    try {
        rows = CacheMgr.instance.getTlCmdRole() ?? [];
    } catch (error) {
        console.warn('[MatchSelfProfile] CmdRole 缓存不可用，退回登录会话', error);
        return null;
    }
    for (const row of rows) {
        if (!row) continue;
        const roleId = row.id == null ? '' : String(row.id);
        if (!roleId) continue;
        return {
            roleId,
            name: typeof row.name === 'string' ? row.name : '',
            avatarId: toIdString(row.img),
        };
    }
    return null;
}

function readFromLoginSession(): SelfIdentity | null {
    try {
        const raw = sys.localStorage.getItem(LOGIN_SESSION_KEY);
        if (!raw) return null;
        const session = JSON.parse(raw) as { roleId?: unknown };
        const roleId = session && session.roleId != null ? String(session.roleId) : '';
        return roleId ? { roleId, name: '', avatarId: '' } : null;
    } catch (error) {
        console.warn('[MatchSelfProfile] 登录会话解析失败', error);
        return null;
    }
}

/** 不缓存空身份，避免登录数据稍后到达时仍读不到。 */
export function readSelfIdentity(): SelfIdentity | null {
    return readFromRoleCache() ?? readFromLoginSession();
}

/**
 * 我方卡牌：优先用「卡牌阵容」页写下的本地快照（首帧也能有真实阵容），
 * 没有快照再用运行时注入的玩家卡组；保持阵容顺序。
 */
function selfCards(lookup?: MatchProfileLookup | null): readonly MatchCardData[] {
    if (!lookup) return [];
    const deck = cardRepository.getCachedLineupSnapshot()?.cards ?? getPlayerDeck();
    const cards: MatchCardData[] = [];
    for (const card of deck) {
        if (cards.length >= MATCH_CARD_SLOTS) break;
        const info = lookup.cardInfo(Number(card.id));
        if (!info) continue;
        cards.push({
            id: card.id,
            rarity: info.rarity,
            roleIcon: info.roleIcon,
            headIcon: info.headIcon,
            headRoot: info.headRoot,
            // 等级只认服务端开战快照（`unit.heroes[].level`）。这里先给 0，
            // 卡面不显示等级，等服务端回包由 `applyUnitToPlayerView` 整批换掉。
            level: 0,
        });
    }
    return cards;
}

/** 返回独立展示副本，昵称与头像分别覆盖。 */
export function buildSelfPlayerData(
    identity: SelfIdentity | null = readSelfIdentity(),
    lookup?: MatchProfileLookup | null,
): MatchPlayerData {
    const next: MatchPlayerData = { ...LOCAL_PLAYER, stats: [], cards: selfCards(lookup) };
    if (!identity) return next;
    if (identity.name) next.name = identity.name;
    applyHeadArt(next, identity.avatarId, lookup?.headArt);
    return next;
}
