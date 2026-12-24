import { sys } from 'cc';
import { readRoleRow } from '../../main/MainRoleRow';
import { toIdString } from '../../net/RequestGuard';
import { GuideSaveStore, type IGuideSaveOwner, type IGuideStorage } from '../model/GuideSaveStore';
import { GuideSyncOutbox } from '../model/GuideSyncOutbox';

export function readGuideSaveOwner(): IGuideSaveOwner | null {
    const role = readRoleRow();
    if (!role) return null;
    const roleId = toIdString(role.id).trim();
    const serverId = toIdString(role.selectServerId).trim();
    return roleId && serverId ? { roleId, serverId } : null;
}

export interface IGuidePersistence {
    readonly store: GuideSaveStore;
    readonly outbox: GuideSyncOutbox;
    readonly ownerKey: string;
}

export function createGuidePersistence(owner: IGuideSaveOwner | null = readGuideSaveOwner()): IGuidePersistence {
    const storage: IGuideStorage = {
        getItem: (key) => sys.localStorage.getItem(key),
        setItem: (key, value) => sys.localStorage.setItem(key, value),
    };
    const roleId = owner?.roleId?.trim() ?? '';
    const serverId = owner?.serverId?.trim() ?? '';
    const validOwner = roleId && serverId ? { roleId, serverId } : null;
    const ownerKey = validOwner ? `${validOwner.serverId}:${validOwner.roleId}` : '';
    return {
        store: new GuideSaveStore(validOwner, storage),
        outbox: new GuideSyncOutbox(validOwner, storage),
        ownerKey,
    };
}
