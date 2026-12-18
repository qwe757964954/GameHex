import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { GameRoute } from '../../core/runtime/GameRoute';
import { MAIN_LOADING_EVENTS, type IMainLoadingProgress } from '../main/MainLoadingEvents';
import { normalizedProgress, postLoginProgress, POST_LOGIN_ERROR_MESSAGE } from './PostLoginContract';
import { PostLoginEvent, type PostLoginOutputEvent, PostLoginOutput } from './PostLoginEvents';

export interface IPostLoginControllerOptions {
    readonly startRatio: number;
    readonly session: {
        readonly prepare: (report: (progress: { readonly ratio: number }) => void) => Promise<void>;
        readonly bootstrapIdentity: (params: unknown) => void;
        readonly refreshAudioSettings: () => void;
    };
}
export class PostLoginController extends ControllerBase {
    private started = false;
    private navigating = false;
    private ready = false;

    get mainReady(): boolean {
        return this.ready;
    }

    constructor(context: IControllerContext, private readonly options: IPostLoginControllerOptions) {
        super(context, 'post-login');
    }

    async start(params?: unknown): Promise<void> {
        if (this.started || this.isDisposed) return;
        this.started = true;
        this.listen(MAIN_LOADING_EVENTS.PROGRESS, this.onMainProgress);
        this.listen(MAIN_LOADING_EVENTS.FAILED, this.onMainFailed);
        this.emitOutput({ kind: PostLoginOutput.Status, message: '正在加载游戏资源…' });
        this.emitOutput({ kind: PostLoginOutput.Progress, ratio: normalizedProgress(this.options.startRatio) });
        try {
            this.options.session.bootstrapIdentity(params);
            this.options.session.refreshAudioSettings();
            await this.options.session.prepare(progress => {
                if (this.isDisposed) return;
                this.emitOutput({ kind: PostLoginOutput.Progress, ratio: postLoginProgress(this.options.startRatio, 'session', progress.ratio) });
            });
            if (this.isDisposed) return;
            this.navigating = true;
            this.navigate(GameRoute.Main);
        } catch (error) {
            if (this.isDisposed) return;
            this.emitOutput({ kind: PostLoginOutput.Failed, error });
            this.emitOutput({ kind: PostLoginOutput.Status, message: POST_LOGIN_ERROR_MESSAGE });
        }
    }

    private onMainProgress({ ratio }: IMainLoadingProgress): void {
        if (!this.navigating) return;
        if (normalizedProgress(ratio) === 1) this.ready = true;
        this.emitOutput({ kind: PostLoginOutput.Progress, ratio: postLoginProgress(this.options.startRatio, 'main', ratio) });
    }

    private onMainFailed(): void {
        if (!this.navigating) return;
        this.ready = false;
        this.emitOutput({ kind: PostLoginOutput.Status, message: POST_LOGIN_ERROR_MESSAGE });
    }

    private navigate(route: string): void {
        this.emitOutput({ kind: PostLoginOutput.Navigate, route });
    }

    private emitOutput(output: PostLoginOutputEvent): void {
        EventMgr.instance.emit(PostLoginEvent.Output, output);
    }
}