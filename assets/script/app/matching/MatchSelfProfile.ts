import { sys } from 'cc';
import { applyHeadArt } from '../HeadArtModel';
import type { MatchProfileLookup } from '../battle/BattleStartModel';
import { cardRepository } from '../card/CardRepository';
import { CacheMgr } from '../cache/CacheMgr';
import { toIdString } from '../net/RequestGuard';
import { getPlayerDeck } from '../zcds/model/ZCCombatCatalog';
import { LOCAL_PLAYER, MATCH_CARD_SLOTS, type MatchCardData, type MatchPlayerData } from './MatchTypes';

export interface SelfIdentity {
    readonly roleId: string;
    readonly name: string;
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

export function readSelfIdentity(): SelfIdentity | null {
    return readFromRoleCache() ?? readFromLoginSession();
}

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
            level: 0,
        });
    }
    return cards;
}

export function buildSelfPlayerData(
    identity: SelfIdentity | null = readSelfIdentity(),
    lookup?: MatchProfileLookup | null,
    power = 0,
): MatchPlayerData {
    const next: MatchPlayerData = { ...LOCAL_PLAYER, cards: selfCards(lookup) };
    if (Number.isFinite(power) && power > 0) next.power = Math.floor(power);
    if (!identity) return next;
    if (identity.name) next.name = identity.name;
    applyHeadArt(next, identity.avatarId, lookup?.headArt);
    return next;
}

export async function loadSelfPower(): Promise<number> {
    try {
        const cached = cardRepository.getCachedLineupPower();
        if (cached !== null && Number.isFinite(cached) && cached > 0) return Math.floor(cached);
        const power = await cardRepository.loadLineupPower();
        return Number.isFinite(power) && power > 0 ? Math.floor(power) : 0;
    } catch (error) {
        console.warn('[MatchSelfProfile] 本地阵容战力读取失败，沿用服务端值', error);
        return 0;
    }
}
