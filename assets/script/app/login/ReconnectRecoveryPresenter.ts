import { director, Director, game, Game, sys } from 'cc';
import { GameRoute } from '../../core/runtime/GameRoute';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import { PopupLayer } from '../../framework/ui/PopupDef';
import { CommonTips, type ICommonTipsOptions } from '../common/CommonTips';
import { COMMON_TEXTS } from '../common/CommonTexts';
import type { GameNet, IReconnectRecoveryPresenter, ReconnectRecoveryState } from '../net/GameNet';

const RECOVERY_RETRY_INTENT = 'game-net:retry';
const RECOVERY_RETURN_INTENT = 'game-net:return-to-login';
const LOGIN_SESSION_KEY = 'login_session';
const OPEN_RETRY_INTERVAL_MS = 5000;

type RecoveryNet = Pick<GameNet, 'recovery' | 'retryReconnect' | 'abandonSessionForLogin'>;

export class ReconnectRecoveryPresenter implements IReconnectRecoveryPresenter {
    private popup: CommonTips | null = null;
    private opening = false;
    private disposed = false;
    private recovery: ReconnectRecoveryState | null = null;
    private generation = 0;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly net: RecoveryNet) {
        EventMgr.instance.on(RECOVERY_RETRY_INTENT, this.onRetry, this);
        EventMgr.instance.on(RECOVERY_RETURN_INTENT, this.onReturn, this);
        game.on(Game.EVENT_SHOW, this.onForeground, this);
        director.on(Director.EVENT_AFTER_SCENE_LAUNCH, this.syncFromNet, this);
    }

    present(state: ReconnectRecoveryState | null): void {
        if (this.disposed) return;
        if (state == null) this.generation += 1;
        this.recovery = state;
        this.clearRetry();
        this.render();
    }

    notifyRecovered(hasUnconfirmedRequests: boolean): void {
        if (this.disposed || !hasUnconfirmedRequests) return;
        FW.showTip(COMMON_TEXTS.unconfirmedRequest);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.generation += 1;
        this.clearRetry();
        EventMgr.instance.off(RECOVERY_RETRY_INTENT, this.onRetry, this);
        EventMgr.instance.off(RECOVERY_RETURN_INTENT, this.onReturn, this);
        game.off(Game.EVENT_SHOW, this.onForeground, this);
        director.off(Director.EVENT_AFTER_SCENE_LAUNCH, this.syncFromNet, this);
        this.recovery = null;
        this.closePopup();
    }

    private onForeground(): void {
        this.syncFromNet();
    }

    private syncFromNet(): void {
        if (this.disposed) return;
        this.recovery = this.net.recovery;
        this.render();
    }

    private onRetry(_payload?: unknown, source?: object): void {
        if (this.disposed || source !== this.popup) return;
        this.net.retryReconnect();
    }

    private onReturn(_payload?: unknown, source?: object): void {
        if (this.disposed || source !== this.popup) return;
        void this.returnToLogin();
    }

    private async returnToLogin(): Promise<void> {
        const ok = await this.net.abandonSessionForLogin();
        if (!ok || this.disposed) return;
        sys.localStorage.removeItem(LOGIN_SESSION_KEY);
        ProcedureManager.navigate(GameRoute.Login);
    }

    private render(): void {
        const recovery = this.recovery;
        if (recovery == null) {
            this.clearRetry();
            this.closePopup();
            return;
        }
        const reconnecting = recovery === 'reconnecting';
        const options: ICommonTipsOptions = {
            content: reconnecting ? COMMON_TEXTS.reconnecting : recovery.reason ?? COMMON_TEXTS.connectionFailed,
            showSure: !reconnecting && !recovery.requiresLogin,
            showCancel: !reconnecting,
            showClose: false,
            sureText: COMMON_TEXTS.retryConnection,
            cancelText: COMMON_TEXTS.returnToLogin,
            sureIntent: RECOVERY_RETRY_INTENT,
            cancelIntent: RECOVERY_RETURN_INTENT,
        };
        const popup = this.popup;
        if (popup != null && popup.isValid && popup.isPopupOpen) {
            popup.render(options);
            return;
        }
        if (!this.opening) void this.openRecoveryPopup(options);
    }

    private async openRecoveryPopup(options: ICommonTipsOptions): Promise<void> {
        const generation = this.generation;
        this.opening = true;
        let reopen = false;
        try {
            const popup = await CommonTips.open({
                layer: PopupLayer.Top,
                closeOnBlank: false,
                allowMultiple: true,
                userData: options,
            });
            if (popup == null || !popup.isValid || !popup.isPopupOpen) {
                reopen = !this.disposed && this.recovery != null;
                return;
            }
            if (this.disposed || this.recovery == null || generation !== this.generation) {
                popup.close();
                reopen = !this.disposed && this.recovery != null;
                return;
            }
            this.popup = popup;
            this.render();
        } catch (error) {
            console.warn('[ReconnectRecovery] 重连提示暂不可用', error);
            reopen = !this.disposed && this.recovery != null;
        } finally {
            this.opening = false;
            if (reopen) this.scheduleRetry();
        }
    }

    private closePopup(): void {
        const popup = this.popup;
        this.popup = null;
        if (popup != null && popup.isValid && popup.isPopupOpen) popup.close();
    }

    private scheduleRetry(): void {
        if (this.retryTimer != null || this.disposed || this.recovery == null) return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.render();
        }, OPEN_RETRY_INTERVAL_MS);
    }

    private clearRetry(): void {
        if (this.retryTimer == null) return;
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
    }
}