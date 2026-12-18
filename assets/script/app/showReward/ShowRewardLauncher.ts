import type { ResourceScope } from '../../core/asset/ResourceScope';
import type { PopupCloseReason } from '../../framework/ui/PopupDef';
import { ShowRewardPage } from './ShowRewardPage';
import { ShowRewardQueue } from './ShowRewardQueue';

export interface IShowRewardQueuedOptions {
    readonly isGold?: boolean;
    readonly soundKey?: string;
    readonly onFailed?: (error: unknown) => void;
}

export interface IShowRewardOpenOptions {
    readonly goods: readonly unknown[];
    readonly isGold?: boolean;
    readonly soundKey?: string;
    readonly scope?: ResourceScope;
    readonly onClose?: (reason: PopupCloseReason) => void;
}

export async function openShowRewardWindow(options: IShowRewardOpenOptions): Promise<boolean> {
    const popup = await ShowRewardPage.open({
        allowMultiple: true,
        scope: options.scope,
        userData: { goods: options.goods, isGold: options.isGold === true, soundKey: options.soundKey },
        onClose: options.onClose,
    });
    return popup !== null;
}

const queue = new ShowRewardQueue({
    open(request, onDone) {
        let finished = false;
        const finish = (): void => {
            if (finished) return;
            finished = true;
            onDone();
        };
        void openShowRewardWindow({
            goods: request.goods,
            isGold: request.isGold,
            soundKey: request.soundKey,
            onClose: finish,
        }).then((opened) => {
            if (!opened) finish();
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