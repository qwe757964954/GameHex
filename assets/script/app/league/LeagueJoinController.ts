import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueJoinEvent, type LeagueJoinIntentEvent, type LeagueJoinOutputEvent, LeagueJoinOutput, LeagueJoinIntent } from './LeagueJoinEvents';
import type { ILeagueRepository } from './LeagueRepository';
import {
    buildLeagueUnionViews,
    pickQuickJoinIdsFor,
    pickUnionListForSearch,
    type ILeagueUnionRow,
    type ILeagueUnionView,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';
import type { INetRequestStatus } from '../../core/types/NetResult';

export type ILeagueJoinRepository = Pick<
    ILeagueRepository,
    'requestList' | 'load' | 'search' | 'cachedSearch' | 'join'
>;

export interface ILeagueJoinControllerOptions {
    readonly repository: ILeagueJoinRepository;
}

const JOIN_ROW_TEXTS = {
    levelSuffix: LEAGUE_TEXTS.hall.lvSuffix,
    leaderPrefix: LEAGUE_TEXTS.union.leaderPrefix,
    memberPrefix: LEAGUE_TEXTS.union.memberPrefix,
} as const;

export class LeagueJoinController extends ControllerBase {
    private busy = false;
    private revision = 0;
    private searchRevision = 0;
    private searchKey = '';

    constructor(context: IControllerContext, private readonly options: ILeagueJoinControllerOptions) {
        super(context, 'league-join');
    }

    start(): void {
        this.listen(LeagueJoinEvent.Intent, this.onIntent);
        void this.reload();
    }

    private readonly onIntent = (event: LeagueJoinIntentEvent): void => {
        switch (event.kind) {
            case LeagueJoinIntent.Input:
                if (event.text !== this.searchKey) {
                    this.searchKey = event.text;
                    this.searchRevision += 1;
                }
                return;
            case LeagueJoinIntent.Search:
                void this.search();
                return;
            case LeagueJoinIntent.QuickJoin:
                void this.quickJoin();
                return;
            case LeagueJoinIntent.Create:
                this.emitOutput({ kind: LeagueJoinOutput.OpenCreate });
                return;
            case LeagueJoinIntent.OpenUnion:
                this.emitOutput({ kind: LeagueJoinOutput.OpenUnion, union: event.union });
                return;
            case LeagueJoinIntent.Join:
                void this.joinSingle(event.union.id);
                return;
        }
    };

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const key = this.searchKey;
        try {
            const result = await this.options.repository.requestList(this);
            if (this.isDisposed || revision !== this.revision) return;

            const snapshot = await this.options.repository.load();
            if (this.isDisposed || revision !== this.revision) return;

            this.present(snapshot.unions, key);
            this.report(result);
        } catch (error) {
            if (this.isDisposed || revision !== this.revision) return;
            console.warn('[LeagueJoinController] 读联盟列表失败', error);
            this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
        }
    }

    private present(rows: readonly ILeagueUnionRow[], key: string): void {
        const views = buildLeagueUnionViews(
            pickUnionListForSearch(rows, this.options.repository.cachedSearch(key)),
            JOIN_ROW_TEXTS,
        );
        this.emitOutput({ kind: LeagueJoinOutput.Render, rows: views });
    }

    private async search(): Promise<void> {
        const key = this.searchKey;
        if (!key) {
            this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.tip.inputUnionId });
            return;
        }
        const revision = ++this.revision;
        const searchRevision = ++this.searchRevision;
        try {
            const result = await this.options.repository.search(key, this);
            if (this.isDisposed || revision !== this.revision || searchRevision !== this.searchRevision || key !== this.searchKey) return;
            this.report(result);
            if (result !== NetRequestStatus.Ok) return;

            const snapshot = await this.options.repository.load();
            if (this.isDisposed || revision !== this.revision || searchRevision !== this.searchRevision || key !== this.searchKey) return;
            this.present(snapshot.unions, key);
        } catch (error) {
            if (this.isDisposed || revision !== this.revision || searchRevision !== this.searchRevision || key !== this.searchKey) return;
            console.warn('[LeagueJoinController] 搜索联盟失败', error);
            this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
        }
    }

    private async quickJoin(): Promise<void> {
        if (!this.beginWrite()) return;
        try {
            const snapshot = await this.options.repository.load();
            if (this.isDisposed) return;

            const key = this.searchKey;
            const ids = pickQuickJoinIdsFor(snapshot.unions, this.options.repository.cachedSearch(key));
            if (!ids.length) {
                this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.join.noJoinable });
                return;
            }
            const result = await this.options.repository.join(ids, this);
            if (this.isDisposed) return;
            this.report(result);
            if (result !== NetRequestStatus.Ok) return;

            await this.reload();
            if (this.isDisposed) return;
            this.emitOutput({ kind: LeagueJoinOutput.Joined });
        } catch (error) {
            if (!this.isDisposed) {
                console.warn('[LeagueJoinController] 快速加入失败', error);
                this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
            }
        } finally {
            this.busy = false;
        }
    }

    private async joinSingle(unionId: string): Promise<void> {
        if (!unionId || !this.beginWrite()) return;
        try {
            const result = await this.options.repository.join([unionId], this);
            if (this.isDisposed) return;
            this.report(result);
            if (result !== NetRequestStatus.Ok) return;

            await this.reload();
            if (this.isDisposed) return;
            this.emitOutput({ kind: LeagueJoinOutput.Joined });
        } catch (error) {
            if (!this.isDisposed) {
                console.warn('[LeagueJoinController] 加入联盟失败', error);
                this.emitOutput({ kind: LeagueJoinOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
            }
        } finally {
            this.busy = false;
        }
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
    }

    private report(result: INetRequestStatus): void {
        if (result === NetRequestStatus.Ok) return;
        this.emitOutput({ kind: LeagueJoinOutput.Tip, text: result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed });
    }

    private emitOutput(output: LeagueJoinOutputEvent): void {
        EventMgr.instance.emit(LeagueJoinEvent.Output, output);
    }
}
