import type { ExprVarBase } from '../../framework/expr/ExprVarBase';
import { activityRepository } from '../activity/LayerActivityRepository';
import { taskHasRedDot } from '../activity/LayerActivityTable';
import { battleTokenRepository, maxLevelOf } from '../battletoken/BattleTokenRepository';
import { battleTokenRdType } from '../battletoken/BattleTokenTable';
import { friendRepository } from '../friend/FriendRepository';
import { rechargeActivityRepository } from '../gift/RechargeActivityRepository';
import { leagueRepository } from '../league/LeagueRepository';
import { roleRepository } from '../role/RoleRepository';
import { STORE_AD_TYPE_COMMON_BOX, STORE_AD_TYPE_GOLD_SHOP, STORE_AD_TYPE_SUPER_BOX } from '../store/StoreAd';
import { storeRepository } from '../store/StoreRepository';
import { battleTokenRedDot, friendRedDot, leagueRedDot } from './RdJudgements';
import { RdAsyncClientVar } from './RdClientVar';

function createSharedSnapshotLoader<T>(load: () => Promise<T>): () => Promise<T> {
    let inflight: Promise<T> | null = null;
    return () => {
        if (inflight) return inflight;
        let request: Promise<T>;
        try {
            request = load();
        } catch (error) {
            return Promise.reject(error);
        }
        inflight = request;
        const clear = (): void => {
            if (inflight === request) inflight = null;
        };
        request.then(clear, clear);
        return request;
    };
}

const loadRechargeActivitySnapshot = createSharedSnapshotLoader(() => rechargeActivityRepository.load());
const loadActivitySnapshot = createSharedSnapshotLoader(() => activityRepository.load());
const loadBattleTokenSnapshot = createSharedSnapshotLoader(() => battleTokenRepository.load());
const loadFriendSnapshot = createSharedSnapshotLoader(() => friendRepository.load());
const loadLeagueEntryRedDots = createSharedSnapshotLoader(() => leagueRepository.loadLeagueEntryRedDots());
const loadEquipRedDots = createSharedSnapshotLoader(() => roleRepository.equipRedDots());

abstract class RdRechargeGiftVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdActivity'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const snapshot = await loadRechargeActivitySnapshot();
        if (this.destroyed) return false;
        this.hasRedDot = snapshot.hasRedDot;
        return true;
    }
}

export class RDGift extends RdRechargeGiftVar {
    static __cname: string = 'RDGift';
}

export class RDGiftOnce extends RdRechargeGiftVar {
    static __cname: string = 'RDGiftOnce';
}

export class RDGiftWeek extends RdRechargeGiftVar {
    static __cname: string = 'RDGiftWeek';
}

export class RDGiftDaily extends RdRechargeGiftVar {
    static __cname: string = 'RDGiftDaily';
}

export class RDGiftMonth extends RdRechargeGiftVar {
    static __cname: string = 'RDGiftMonth';
}

class RdActivityVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdActivity'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const snapshot = await loadActivitySnapshot();
        if (this.destroyed) return false;
        this.hasRedDot = snapshot.tasks.some((task) => taskHasRedDot(task, snapshot.state));
        return true;
    }
}

export class RDActivity extends RdActivityVar {
    static __cname: string = 'RDActivity';
}

export class RDActivityEvenyDayTask extends RdActivityVar {
    static __cname: string = 'RDActivityEvenyDayTask';
}

class RDBattleTokenVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdBattleToken'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const type = battleTokenRdType(this.GetP1());
        const snapshot = await loadBattleTokenSnapshot();
        if (this.destroyed) return false;
        this.hasRedDot = battleTokenRedDot(
            {
                plans: snapshot.plans,
                rewards: snapshot.rewards,
                states: snapshot.states,
                maxLevel: maxLevelOf(snapshot),
            },
            type,
        );
        return true;
    }
}

export class RDBattleToken extends RDBattleTokenVar {
    static __cname: string = 'RDBattleToken';
}

class RDFriendVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdFriendApply', 'CmdFriend'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const snapshot = await loadFriendSnapshot();
        if (this.destroyed) return false;
        this.hasRedDot = friendRedDot(
            snapshot.applyRows.length,
            snapshot.friendRows,
            snapshot.config.takeEndTimes,
        );
        return true;
    }
}

export class RDFriend extends RDFriendVar {
    static __cname: string = 'RDFriend';
}

abstract class RDLeagueVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdRoleUnion', 'CmdTask', 'CmdUnionActivity', 'CmdRole'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const dots = await loadLeagueEntryRedDots();
        if (this.destroyed) return false;
        this.hasRedDot = leagueRedDot(dots);
        return true;
    }
}

export class RDLeague extends RDLeagueVar {
    static __cname: string = 'RDLeague';
}

class RDEquipLevelUpVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdEquipPart', 'CmdEquipPage', 'CmdItem', 'CmdRole'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const dots = await loadEquipRedDots();
        if (this.destroyed) return false;
        this.hasRedDot = dots.any;
        return true;
    }
}

export class RDEquipLevelUp extends RDEquipLevelUpVar {
    static __cname: string = 'RDEquipLevelUp';
}

class RDStoreFreeVar extends RdAsyncClientVar {
    protected GetWatchCacheNames(): readonly string[] {
        return ['CmdRole'];
    }

    protected async loadSnapshot(): Promise<boolean> {
        const remaining = await Promise.all([
            storeRepository.adRemaining(STORE_AD_TYPE_COMMON_BOX),
            storeRepository.adRemaining(STORE_AD_TYPE_SUPER_BOX),
            storeRepository.adRemaining(STORE_AD_TYPE_GOLD_SHOP),
        ]);
        if (this.destroyed) return false;
        this.hasRedDot = remaining.some(count => count > 0);
        return true;
    }
}

export class RDStoreFree extends RDStoreFreeVar {
    static __cname: string = 'RDStoreFree';
}

export const RD_CLIENT_VAR_CLASSES: Readonly<Record<string, new () => ExprVarBase>> = Object.freeze({
    RDActivity,
    RDActivityEvenyDayTask,
    RDBattleToken,
    RDFriend,
    RDLeague,
    RDEquipLevelUp,
    RDStoreFree,
    RDGift,
    RDGiftDaily,
    RDGiftMonth,
    RDGiftOnce,
    RDGiftWeek,
});