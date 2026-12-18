import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type { RequestMsg } from '../../../framework/net/RequestMsg';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, type ScopedRequestOutcome, ScopedRequestStatus } from '../../net/ScopedNetSender';
import type { IBigMapCampMoveRequest } from '../model/BigMapCampMove';
import type { IBigMapCampGateway } from './BigMapCampRepository';
import {
    RequestSlgCampInfo,
    RequestSlgCampMove,
    RequestSlgCampRoleInfos,
    RequestSlgCampSimpleInfo,
} from './RequestBigMapCampMsg';

export class GameNetBigMapCampGateway implements IBigMapCampGateway {
    private readonly sender: ScopedNetSender;

    constructor(isOwnerCurrent: () => boolean = () => true, scope?: ResourceScope) {
        this.sender = new ScopedNetSender(() => GameNet.instance, this, {
            name: 'bigmap-camp-gateway',
            scope,
            isAlive: isOwnerCurrent,
        });
    }

    dispose(): void {
        this.sender.dispose();
    }

    fetchSimple(campIds: readonly number[]): Promise<unknown> {
        return this.fetch((receive) => new RequestSlgCampSimpleInfo({ campIds: [...campIds] }, this, receive));
    }

    fetchDetail(campIds: readonly number[]): Promise<unknown> {
        return this.fetch((receive) => new RequestSlgCampInfo({ campIds: [...campIds] }, this, receive));
    }

    fetchRoles(campId: number): Promise<unknown> {
        return this.fetch((receive) => new RequestSlgCampRoleInfos({ campId }, this, receive));
    }

    requestMove(body: IBigMapCampMoveRequest): Promise<ScopedRequestOutcome> {

        return this.sender.send(
            (receive) => new RequestSlgCampMove(
                { campId: body.campId, pos: body.pos, moveType: body.moveType },
                this,
                receive,
            ),
            { expiresMs: 5000, tag: 'BigMapCamp', allowRetry: false },
        );
    }

    private async fetch<CmdReqMsg, CmdRspMsg>(
        make: (receive: (rsp: unknown) => void) => RequestMsg<CmdReqMsg, CmdRspMsg>,
    ): Promise<unknown> {
        const outcome = await this.sender.send(make, { tag: 'BigMapCamp' });
        return outcome.status === ScopedRequestStatus.Ok ? outcome.response : null;
    }
}
