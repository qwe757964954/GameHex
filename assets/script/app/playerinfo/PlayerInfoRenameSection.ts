import { Button, EditBox } from 'cc';
import type { Label, Node, Sprite, SpriteFrame } from 'cc';
import { CommonTips } from '../common/CommonTips';
import { Toast } from '../common/Toast';
import { NetRequestStatus } from '../net/RequestGuard';
import type { IPlayerInfoRepository, IRenameCostInfo } from './PlayerInfoRepository';
import {
    checkRenameInput,
    formatFreeRenameTips,
    formatRenameCostConfirm,
    isFreeRenamePage,
    RenameInputState,
    sanitizePlayerName,
    writeFailText,
} from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';

export interface IPlayerInfoRenameView {
    readonly editBox: EditBox;
    readonly freeButton: Node;
    readonly paidButton: Node;
    readonly costLabel: Label;
    readonly costIcon: Sprite;
    readonly tipsLabel: Label;
}

export interface IPlayerInfoRenameHost {
    isAlive(): boolean;
    getRepo(): IPlayerInfoRepository;
    getCaller(): object;
    getCurrentName(): string;
    getCost(): IRenameCostInfo | null;
    onRenamed(): Promise<void>;
}

export class PlayerInfoRenameSection {
    private readonly view: IPlayerInfoRenameView;
    private readonly host: IPlayerInfoRenameHost;
    private renaming = false;
    private coinIcon: SpriteFrame | null = null;

    constructor(view: IPlayerInfoRenameView, host: IPlayerInfoRenameHost) {
        this.view = view;
        this.host = host;
    }

    bind(): void {
        this.view.editBox.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onEditingEnd, this);
        this.view.freeButton.on(Button.EventType.CLICK, this.onFreeClick, this);
        this.view.paidButton.on(Button.EventType.CLICK, this.onPaidClick, this);
    }

    reset(): void {
        this.renaming = false;
        this.coinIcon = null;
    }

    setCoinIcon(icon: SpriteFrame | null): void {
        this.coinIcon = icon;
    }

    present(roleName: string, freeRenameCount: number, cost: IRenameCostInfo | null): void {
        this.view.editBox.string = roleName;
        const free = isFreeRenamePage(freeRenameCount);
        this.view.freeButton.active = free;
        this.view.paidButton.active = !free;
        this.view.tipsLabel.string = formatFreeRenameTips(freeRenameCount);
        this.view.costIcon.spriteFrame = this.coinIcon;
        this.view.costLabel.string = `x${cost?.gemCost ?? 0}`;
    }

    private onEditingEnd(): void {
        if (!this.host.isAlive()) return;
        this.view.editBox.string = sanitizePlayerName(this.view.editBox.string ?? '');
    }

    private async onFreeClick(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;
        await this.doRename(name);
    }

    private async onPaidClick(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;
        const gemCost = this.host.getCost()?.gemCost ?? 0;
        await CommonTips.open({
            userData: {
                content: formatRenameCostConfirm(PLAYER_INFO_TEXTS.renameCostConfirm, gemCost),
                onSure: () => {
                    void this.doRename(name);
                },
            },
        });
    }

    private validatedName(): string {
        const raw = this.view.editBox.string ?? '';
        const state = checkRenameInput(raw, this.host.getCurrentName());
        if (state === RenameInputState.Empty) {
            Toast.show(PLAYER_INFO_TEXTS.renameEmpty);
            return '';
        }
        if (state === RenameInputState.Unchanged) {
            Toast.show(PLAYER_INFO_TEXTS.renameSame);
            return '';
        }
        return sanitizePlayerName(raw);
    }

    private async doRename(name: string): Promise<void> {
        if (this.renaming) return;
        this.renaming = true;
        try {
            if (!this.host.isAlive()) return;
            const result = await this.host.getRepo().rename(name, this.host.getCaller());
            if (!this.host.isAlive()) return;
            if (result === NetRequestStatus.Ok) {
                Toast.show(PLAYER_INFO_TEXTS.renameSuccess);
                await this.host.onRenamed();
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.renameRequestFailed));
            }
        } finally {
            this.renaming = false;
        }
    }
}