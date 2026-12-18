import { ShowRewardPage } from './ShowRewardPage';
import { ShowRewardQueue } from './ShowRewardQueue';

export interface IShowRewardQueuedOptions {
    readonly isGold?: boolean;
    readonly soundKey?: string;
    readonly onFailed?: (error: unknown) => void;
}

const queue = new ShowRewardQueue({
    open(request, onDone) {
        let finished = false;
        const finish = (): void => {
            if (finished) return;
            finished = true;
            onDone();
        };
        void ShowRewardPage.open({
            allowMultiple: true,
            userData: { goods: request.goods, isGold: request.isGold, soundKey: request.soundKey },
            onClose: finish,
        }).then((popup) => {
            if (!popup) finish();
        }, (error) => {
            if (request.onFailed) request.onFailed(error);
            else console.error('[ShowRewardLauncher] 获得奖励弹窗打开失败', error);
            finish();
        });
    },
});

export function showRewardQueued(goods: readonly unknown[], options?: IShowRewardQueuedOptions): void {
    queue.enqueue({
        goods,
        isGold: options?.isGold === true,
        soundKey: options?.soundKey,
        onFailed: options?.onFailed,
    });
}