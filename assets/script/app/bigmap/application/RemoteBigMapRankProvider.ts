import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { CmdRankType } from '../../generated/netProto/CmdInterface';
import { RequestGetRank } from '../../generated/requestMsg/RequestRankMsg';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../../net/ScopedNetSender';
import { toCount, toIdString } from '../../net/RequestGuard';
import type { IBigMapCityRankBoard, IBigMapCityRankEntry, IBigMapRankProvider } from '../model/BigMapRank';

export class RemoteBigMapRankProvider implements IBigMapRankProvider {
    private readonly sender: ScopedNetSender;
    private readonly pending = new Map<number, Promise<IBigMapCityRankBoard | null>>();
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly roleId: string,
        isOwnerCurrent: () => boolean,
        private readonly timeoutMs = 5000,
        scope?: ResourceScope,
    ) {
        this.sender = new ScopedNetSender(() => GameNet.instance, this, {
            name: 'bigmap-rank-provider',
            scope,
            isAlive: isOwnerCurrent,
        });
        this.sender.scope.defer(() => {
            this.pending.clear();
        });
    }

    dispose(): void {
        this.sender.dispose();
    }

    fetchCityRank(cityId: number): Promise<IBigMapCityRankBoard | null> {
        if (!this.sender.alive) return Promise.resolve(null);
        const pending = this.pending.get(cityId);
        if (pending) return pending;
        const task = this.queue.then(() => this.load(cityId)).finally(() => {
            this.pending.delete(cityId);
        });
        this.pending.set(cityId, task);
        this.queue = task.catch(() => null);
        return task;
    }

    private async load(cityId: number): Promise<IBigMapCityRankBoard | null> {
        const outcome = await this.sender.send<CmdGetRankRspMsg>(
            (receive) => new RequestGetRank(

                { rankType: CmdRankType.SLG_CAMP_ROLE_HARM_RANK, showNum: 50, type: cityId },
                this,
                receive,
            ),
            {
                timeoutMs: this.timeoutMs,
                expiresMs: this.timeoutMs,
                tag: 'BigMapRank',
                allowRetry: false,
                releaseCallerOnSettled: true,
            },
        );
        const info = outcome.status === ScopedRequestStatus.Ok ? (outcome.response?.rankInfo ?? null) : null;
        if (!info) return null;
        const entry = (role: CmdRankRole): IBigMapCityRankEntry => {
            const roleId = toIdString(role.roleId);
            const roleName = typeof role.roleName === 'string' ? role.roleName.trim() : '';
            return {
                roleId,
                name: roleName || (roleId ? `指挥官:${roleId}` : ''),
                avatarId: toIdString(role.roleImg),
                rank: role.rank, warScore: toCount(role.value), isPlayer: roleId === this.roleId,
            };
        };
        const entries = (info.rankList ?? []).filter((role) => role.rank > 0).map(entry);
        const mine = info.myRank ? entry(info.myRank) : entries.find((row) => row.isPlayer);
        return {
            cityId, entries, playerRank: mine && mine.rank > 0 ? mine.rank : 0,
            playerWarScore: mine?.warScore ?? 0,
            attackerCount: entries.length, topWarScore: entries[0]?.warScore ?? 0,
        };
    }
}
