import type { ProtoInput } from '../../framework/net/RequestMsg';
import type { GameRequestStatus } from '../net/RequestGuard';
import { roleRepository } from './RoleRepository';
import {
    confirmEquipWash,
    requestEquipLevel,
    requestEquipLevelAll,
    requestEquipQuality,
    requestEquipWashPreview,
    requestGemLock,
    type IRoleGrowthRequester,
} from './RoleActions';
import type { IRoleUiPort } from './RoleUiPort';
import type { IRoleGrowthProtocol } from './RoleTypes';

type RoleRepositoryLike = Pick<
    typeof roleRepository,
    | 'findGem'
    | 'findBagEntry'
    | 'bagEntries'
    | 'equipParts'
    | 'equipRedDots'
    | 'roleLevel'
    | 'equipmentGrowth'
    | 'equipmentWashAttributes'
    | 'gemGrowth'
    | 'gemFilters'
    | 'gemSkillName'
    | 'decomposeCandidates'
    | 'decomposeSummary'
    | 'requestGrowth'
    | 'changeGem'
    | 'load'
>;

export function createRoleRepositoryPort(repository: RoleRepositoryLike = roleRepository): IRoleUiPort {
    const growth: IRoleGrowthRequester = {
        request<K extends keyof IRoleGrowthProtocol>(
            proto: K,
            payload: ProtoInput<IRoleGrowthProtocol[K][0]>,
            caller: object,
            apply?: (response: IRoleGrowthProtocol[K][1]) => void,
        ): Promise<GameRequestStatus> {
            return repository.requestGrowth(proto, payload, caller, apply);
        },
    };
    return {
        findGem: id => repository.findGem(id),
        findBagEntry: (kind, id) => repository.findBagEntry(kind, id),
        bagEntries: tab => repository.bagEntries(tab),
        equipParts: () => repository.equipParts(),
        equipRedDots: () => repository.equipRedDots(),
        roleLevel: () => repository.roleLevel(),
        equipmentGrowth: (bagId, partId) => repository.equipmentGrowth(bagId, partId),
        equipmentWashAttributes: (ids, values) => repository.equipmentWashAttributes(ids, values),
        gemGrowth: id => repository.gemGrowth(id),
        gemFilters: () => repository.gemFilters(),
        gemSkillName: skillId => repository.gemSkillName(skillId),
        decomposeCandidates: () => repository.decomposeCandidates(),
        decomposeSummary: ids => repository.decomposeSummary(ids),
        requestGemLock: (gemId, lock, caller) => requestGemLock(growth, gemId, lock, caller),
        changeGem: (change, caller) => repository.changeGem(change, caller),
        requestEquipLevel: (baseId, caller) => requestEquipLevel(growth, baseId, caller),
        requestEquipLevelAll: caller => requestEquipLevelAll(growth, caller),
        requestEquipQuality: (baseId, caller) => requestEquipQuality(growth, baseId, caller),
        requestEquipWashPreview: (baseId, caller, apply) => requestEquipWashPreview(growth, baseId, caller, apply),
        confirmEquipWash: (equipId, change, caller) => confirmEquipWash(growth, equipId, change, caller),
        load: caller => repository.load(caller),
    };
}