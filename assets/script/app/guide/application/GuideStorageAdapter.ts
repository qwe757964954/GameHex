import { sys } from 'cc';
import { readRoleRow } from '../../main/MainRoleRow';
import { toIdString } from '../../net/RequestGuard';
import { GuideSaveStore, type IGuideSaveOwner, type IGuideStorage } from '../model/GuideSaveStore';
import { GuideSyncOutbox } from '../model/GuideSyncOutbox';

export function readGuideSaveOwner(): IGuideSaveOwner | null {
    const role = readRoleRow();
    return role
        ? { roleId: toIdString(role.id), serverId: toIdString(role.selectServerId) }
        : null;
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
    const ownerKey = owner?.roleId?.trim() && owner?.serverId?.trim()
        ? `${owner.serverId.trim()}:${owner.roleId.trim()}`
        : '';
    return {
        store: new GuideSaveStore(owner, storage),
        outbox: new GuideSyncOutbox(owner, storage),
        ownerKey,
    };
}
