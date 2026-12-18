import { Button } from 'cc';
import type { EditBox, Node } from 'cc';
import { Toast } from '../common/Toast';
import { NetRequestStatus } from '../net/RequestGuard';
import type { IPlayerInfoRepository } from './PlayerInfoRepository';
import { writeFailText } from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';

export interface IPlayerInfoRedeemHost {
    isAlive(): boolean;
    getRepo(): IPlayerInfoRepository;
    getCaller(): object;
}

export class PlayerInfoRedeemSection {
    private readonly input: EditBox;
    private readonly button: Node;
    private readonly host: IPlayerInfoRedeemHost;
    private redeeming = false;

    constructor(input: EditBox, button: Node, host: IPlayerInfoRedeemHost) {
        this.input = input;
        this.button = button;
        this.host = host;
    }

    bind(): void {
        this.button.on(Button.EventType.CLICK, this.onRedeemClick, this);
    }

    reset(): void {
        this.redeeming = false;
    }

    private async onRedeemClick(): Promise<void> {
        if (this.redeeming) return;
        const raw = this.input.string ?? '';
        if (!raw || raw.trim().length === 0) {
            Toast.show(PLAYER_INFO_TEXTS.redeemEmpty);
            return;
        }
        this.redeeming = true;
        try {
            const result = await this.host.getRepo().redeem(raw.trim(), this.host.getCaller());
            if (!this.host.isAlive()) return;
            if (result === NetRequestStatus.Ok) {
                this.input.string = '';
                Toast.show(PLAYER_INFO_TEXTS.redeemSuccess);
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.redeemFailed));
            }
        } finally {
            this.redeeming = false;
        }
    }
}