import { GameRoute } from '../../core/runtime/GameRoute';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import { requestBattleStart } from '../battle/BattleStartService';
import { ZC_BATTLE_TYPE_RANK_MATCH } from '../battle/BattleStartModel';
import { readRoleRow } from '../main/MainRoleRow';
import { loadSelfPower } from '../matching/MatchSelfProfile';
import { toIdString } from '../net/RequestGuard';
import type { ZCGameEntryParams } from '../zcds/application/ZCGameEntry';
import type { IRankMatchBattlePort } from '../rankMatch/application/RankMatchController';
import type { IControllerContext } from '../../framework/controller/ControllerBase';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession } from '../../framework/ui/PopupCompositionHost';
import type { IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { GameNet } from '../net/GameNet';
import { RankMatchController } from '../rankMatch/application/RankMatchController';
import { RANK_MATCH_EVENT } from '../rankMatch/application/RankMatchEvents';
import type { IRankMatchViewState } from '../rankMatch/application/RankMatchEvents';
import { RankMatchRepository } from '../rankMatch/application/RankMatchRepository';
import type { RankMatchReader } from '../rankMatch/application/RankMatchRepository';
import { RankMatchPage } from '../rankMatch/view/RankMatchPage';

const rankMatchBattle: IRankMatchBattlePort = {
    get isConnected() {
        return GameNet.instance.isConnected;
    },
    start(params, caller) {
        return requestBattleStart(ZC_BATTLE_TYPE_RANK_MATCH, params, caller);
    },
    enter(battle, settled) {
        const stop = ProcedureManager.onSwitchSettled(entered => {
            stop();
            settled(entered);
        });
        ProcedureManager.navigate(GameRoute.Battle, {
            battle,
            battleType: ZC_BATTLE_TYPE_RANK_MATCH,
            selfRoleId: toIdString(readRoleRow()?.id),
        } satisfies ZCGameEntryParams);
        return stop;
    },
};

class RankMatchPopupComposition extends PopupSession<RankMatchPage, RankMatchController, IRankMatchViewState> {
    constructor(
        context: IControllerContext,
        view: RankMatchPage,
        private readonly reader?: RankMatchReader,
        private readonly previewLabel = '',
        private readonly powerLoader: (() => Promise<number>) | null = null,
    ) {
        super(context, view, RANK_MATCH_EVENT.render);
    }

    protected createController(): RankMatchController {
        const repository = this.reader ?? new RankMatchRepository(this);
        const pushPort = this.reader ? null : GameNet.instance;
        const powerLoader = this.powerLoader ?? (this.reader ? null : loadSelfPower);
        return new RankMatchController(
            this.view, this.context.configs, repository, this.previewLabel, pushPort, this.reader ? null : rankMatchBattle,
            powerLoader,
        );
    }

    protected handleOutput(state: IRankMatchViewState, source?: object): void {
        if (source === this.view) {
            this.view.render(state);
        }
    }
}

export function createRankMatchPopupComposition(
    context: IControllerContext,
    view: PopupBase,
    reader?: RankMatchReader,
    previewLabel = '',
    powerLoader: (() => Promise<number>) | null = null,
): IPopupComposition | null {
    return view instanceof RankMatchPage
        ? new RankMatchPopupComposition(context, view, reader, previewLabel, powerLoader) : null;
}
