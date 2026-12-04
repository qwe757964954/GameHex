import type { ConfigService } from '../../core/config/ConfigService';
import { NetRequestStatus } from '../../core/types/NetResult';
import { RequestMsg } from '../../framework/net/RequestMsg';
import { GameNet } from '../net/GameNet';
import { TreasureModel, type ITreasureDefinition, type ITreasureLevel, type ITreasureStar } from './TreasureModel';

export async function loadTreasure(configs: ConfigService) {
    const [definitions, levels, stars, items] = await Promise.all([
        configs.getTable<ITreasureDefinition>('pvpTreasure'),
        configs.getTable<ITreasureLevel>('pvpTreasureLevel'),
        configs.getTable<ITreasureStar>('pvpTreasureStar'),
        configs.getTable<{ resId: number; name: string }>('item'),
    ]);
    return { model: new TreasureModel(definitions, levels, stars), names: new Map(items.map(item => [item.resId, item.name])) };
}

type WriteResponse = { readonly ret?: boolean | null };
type WriteRequestName = 'CmdArtifactAddLevelReqMsg' | 'CmdArtifactAddStarReqMsg';

class TreasureRequest extends RequestMsg<{ artifactId: number }, WriteResponse> {
    constructor(
        private readonly name: WriteRequestName, artifactId: number, caller: object,
        receive: (response: WriteResponse) => void,
    ) {
        super({ artifactId }, caller, receive);
        this.allowRetry = false;
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return this.name;
    }
}

export async function writeTreasure(artifactId: number, level: boolean, caller: object) {
    let ret: boolean | null = null;
    const status = await GameNet.instance.request(() => new TreasureRequest(
        level ? 'CmdArtifactAddLevelReqMsg' : 'CmdArtifactAddStarReqMsg', artifactId, caller,
        response => { ret = response.ret === true; },
    ), { tag: 'Treasure' });
    if (status === NetRequestStatus.Offline) return false;
    return status === NetRequestStatus.Ok ? ret : null;
}
