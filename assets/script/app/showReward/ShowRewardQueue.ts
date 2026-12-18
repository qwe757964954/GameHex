export interface IShowRewardRequest {
    readonly goods: readonly unknown[];
    readonly isGold: boolean;
    readonly soundKey?: string;
    readonly onFailed?: (error: unknown) => void;
}

export interface IShowRewardQueueHost {
    open(request: IShowRewardRequest, onDone: () => void): void;
}

export class ShowRewardQueue {
    private readonly pending: IShowRewardRequest[] = [];
    private showing = false;
    private serial = 0;

    constructor(private readonly host: IShowRewardQueueHost) {}

    enqueue(request: IShowRewardRequest): void {
        if (!request.goods || request.goods.length === 0) return;
        this.pending.push({ goods: request.goods, isGold: request.isGold, soundKey: request.soundKey, onFailed: request.onFailed });
        this.flush();
    }

    private flush(): void {
        if (this.showing) return;
        const next = this.pending.shift();
        if (!next) return;
        this.showing = true;
        const token = ++this.serial;
        this.host.open(next, () => {
            if (token !== this.serial || !this.showing) return;
            this.showing = false;
            this.flush();
        });
    }
}