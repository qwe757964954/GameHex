import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import {
    type ILeagueRewardChannel,
    type ILeagueRewardIntent,
    type LeagueRewardActionEvent,
    type LeagueRewardOutputEvent,
    LeagueRewardOutput,
    LeagueRewardAction,
} from './LeagueRewardEvents';
import type { ILeagueRepository, ILeagueRewardResult } from './LeagueRepository';
import { NetRequestStatus } from '../net/RequestGuard';

export interface ILeagueRewardControllerOptions {
    readonly channel: ILeagueRewardChannel;
    readonly repository: Pick<ILeagueRepository, 'buyStoreGoods' | 'requestBargain' | 'requestTaskReward' | 'requestTaskProgressReward' | 'requestSweep'>;
}

/** 弹窗会话持有请求与奖励展示；页面只发意图、接收刷新结果。 */
export class LeagueRewardController extends ControllerBase {
    private busy = false;

    constructor(context: IControllerContext, private readonly options: ILeagueRewardControllerOptions) {
        super(context, 'league-reward');
    }

    start(): void {
        this.listen(this.options.channel.intent, this.onIntent);
    }

    private readonly onIntent = (event: ILeagueRewardIntent): void => {
        if (this.busy) return;
        void this.execute(event.action);
    };

    private async execute(action: LeagueRewardActionEvent): Promise<void> {
        this.busy = true;
        let result: ILeagueRewardResult = { status: NetRequestStatus.Failed, rewards: [] };
        try {
            result = await this.request(action);
        } catch (error) {
            if (!this.isDisposed) console.warn('[LeagueRewardController] 请求失败', error);
        } finally {
            this.busy = false;
        }
        if (this.isDisposed) return;
        if (result.status === NetRequestStatus.Ok && result.rewards.length > 0) {
            EventMgr.instance.emit(this.options.channel.output, { kind: LeagueRewardOutput.Reward, rewards: result.rewards } satisfies LeagueRewardOutputEvent);
        }
        EventMgr.instance.emit(this.options.channel.completed, { status: result.status });
    }

    private request(action: LeagueRewardActionEvent): Promise<ILeagueRewardResult> {
        const repository = this.options.repository;
        switch (action.kind) {
            case LeagueRewardAction.Store: return repository.buyStoreGoods(action.id, this);
            case LeagueRewardAction.Bargain: return repository.requestBargain(action.buy, this);
            case LeagueRewardAction.Task: return repository.requestTaskReward(action.resId, this);
            case LeagueRewardAction.Progress: return repository.requestTaskProgressReward(action.subType, this);
            case LeagueRewardAction.Sweep: return repository.requestSweep(this);
        }
    }
}
