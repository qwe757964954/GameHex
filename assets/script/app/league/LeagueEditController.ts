import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueEditEvent, type ILeagueEditIntent, type LeagueEditOutputEvent, LeagueEditOutput, LeagueEditIntent } from './LeagueEditEvents';
import type { LeagueEditModel } from './LeagueEditModel';
import type { ILeagueRepository } from './LeagueRepository';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { NetRequestStatus } from '../../core/types/NetResult';

export interface ILeagueEditControllerOptions {
    readonly model: LeagueEditModel;
    readonly repository: Pick<ILeagueRepository, 'edit'>;
}

export class LeagueEditController extends ControllerBase {
    private submitting = false;

    constructor(context: IControllerContext, private readonly options: ILeagueEditControllerOptions) {
        super(context, 'league-edit');
    }

    start(): void {
        this.listen(LeagueEditEvent.Intent, this.onIntent);
        this.publish();
    }

    private emitOutput(output: LeagueEditOutputEvent): void {
        if (this.isDisposed) {
            return;
        }
        EventMgr.instance.emit(LeagueEditEvent.Output, output, this);
    }

    private readonly onIntent = (event: ILeagueEditIntent): void => {
        if (event.kind === LeagueEditIntent.Change) {
            this.options.model.setContent(event.content);
        } else if (event.kind === LeagueEditIntent.Submit) {
            void this.submit(event.content);
        }
    };

    private async submit(content: string): Promise<void> {
        if (this.submitting) return;
        const { model, repository } = this.options;
        model.setContent(content);
        if (!model.canSubmit) return;
        this.submitting = true;
        this.publish();
        try {
            const result = await repository.edit(model.type, content, this);
            if (this.isDisposed || model.content !== content) return;
            if (result === NetRequestStatus.Ok) this.emitOutput({ kind: LeagueEditOutput.Close });
            else this.emitOutput({ kind: LeagueEditOutput.Tip, text: result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed });
        } catch (error) {
            if (this.isDisposed || model.content !== content) return;
            console.warn('[LeagueEditController] 编辑请求失败', error);
            this.emitOutput({ kind: LeagueEditOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
        } finally {
            this.submitting = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private publish(): void {
        this.emitOutput({
            kind: LeagueEditOutput.Render,
            state: { content: this.options.model.content, submitting: this.submitting },
        });
    }
}
