import { friendRepository } from '../../friend/FriendRepository';
import type { IRallyInviteTarget } from '../model/RallyTypes';

const INVITE_TARGET_LIMIT = 15;

export async function loadRallyInviteTargets(selfRoleId: string): Promise<readonly IRallyInviteTarget[]> {
    try {
        const snapshot = await friendRepository.load();
        return snapshot.friendRows
            .filter((row) => row.id && row.id !== selfRoleId)
            .sort((left, right) => Number(right.online) - Number(left.online) || right.level - left.level)
            .slice(0, INVITE_TARGET_LIMIT)
            .map((row) => ({
                roleId: row.id,
                name: row.name,
                level: row.level,
                power: row.power,
                online: row.online,
                avatarId: typeof row.avatarId === 'string' ? row.avatarId : '',
            }));
    } catch {
        return [];
    }
}