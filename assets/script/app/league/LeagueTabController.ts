import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueTabEvent, type LeagueTabOutputEvent, LeagueTabOutput } from './LeagueTabEvents';

export interface ILeagueTabControllerOptions {
    readonly repository: {
        readonly load: () => Promise<{ readonly joined: boolean }>;
    };
}
export class LeagueTabController extends ControllerBase {
    private revision = 0;
    private joined: boolean | null = null;
    constructor(context: IControllerContext | (() => IControllerContext), private readonly options: ILeagueTabControllerOptions) {
        super(context, 'league-tab');
    }
    start(): void {
        this.listen(LeagueTabEvent.Joined, this.onJoined);
        this.listen(LeagueTabEvent.Refresh, this.onRefresh);
        void this.refresh();
    }
    private onRefresh(event: { readonly force?: boolean }): void {
        void this.refresh(event.force);
    }
    private onJoined(): void {
        void this.refresh();
    }
    async refresh(force = false): Promise<void> {
        if (this.isDisposed) return;
        const revision = ++this.revision;
        try {
            const snapshot = await this.options.repository.load();
            if (this.isDisposed || revision !== this.revision) return;
            if (!force && snapshot.joined === this.joined) return;
            this.joined = snapshot.joined;
            EventMgr.instance.emit(LeagueTabEvent.Output, { kind: LeagueTabOutput.Page, joined: snapshot.joined } satisfies LeagueTabOutputEvent);
        } catch (error) {
            if (!this.isDisposed && revision === this.revision) {
                EventMgr.instance.emit(LeagueTabEvent.Output, { kind: LeagueTabOutput.Failed, error } satisfies LeagueTabOutputEvent);
            }
        }
    }
    get currentJoined(): boolean | null { return this.joined; }
}
