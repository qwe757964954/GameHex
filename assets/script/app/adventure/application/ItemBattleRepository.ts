import { RequestMsg } from '../../../framework/net/RequestMsg';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, type ScopedRequestOutcome } from '../../net/ScopedNetSender';
import { READ_TIMEOUT_MS_LONG } from '../../net/Timeouts';

class RequestItemBattleInfo extends RequestMsg<CmdItemBattleInfoReqMsg, CmdItemBattleInfoRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName {
        return 'CmdItemBattleInfoReqMsg';
    }
}

export interface IItemBattleRepository {
    getInfo(): Promise<ScopedRequestOutcome<CmdItemBattleInfoRspMsg>>;
    dispose(): void;
}

export class ItemBattleRepository implements IItemBattleRepository {
    private readonly sender: ScopedNetSender;

    constructor(private readonly caller: object) {
        this.sender = new ScopedNetSender(() => GameNet.instance, caller);
    }

    getInfo(): Promise<ScopedRequestOutcome<CmdItemBattleInfoRspMsg>> {
        return this.sender.send<CmdItemBattleInfoRspMsg>(
            receive => new RequestItemBattleInfo({}, this.caller, receive),
            {
                timeoutMs: READ_TIMEOUT_MS_LONG,
                expiresMs: READ_TIMEOUT_MS_LONG,
                allowRetry: true,
                tag: 'CmdItemBattleInfoReqMsg',
            },
        );
    }

    dispose(): void {
        this.sender.dispose();
    }
}
