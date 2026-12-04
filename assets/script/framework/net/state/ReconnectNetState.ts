import { BaseNetState } from './BaseNetState';
import { NetStateType } from '../NetSocketBase';

export class ReconnectNetState extends BaseNetState {
    public static __cname = 'ReconnectNetState';
    private static readonly ATTEMPT_TIMEOUT_MS = 4000;
    private static readonly RETRY_DELAY_MS = 400;
    private static readonly MAX_ATTEMPTS = 3;

    private attempts = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private connecting = false;

    constructor() {
        super(NetStateType.Reconnect);
    }

    async work(): Promise<void> {
        this.isSwitchFinish = true;
        this.startAttempt();
    }

    private startAttempt(): void {
        this.attempts += 1;
        this.connecting = true;
        this.timer = setTimeout(() => this.failAttempt(), ReconnectNetState.ATTEMPT_TIMEOUT_MS);
        try {
            this.socket.connectByUrl(this.socket.connectUrl);
        } catch (error) {
            this.warn('WebSocket 创建失败', error);
            this.failAttempt();
        }
    }

    private failAttempt(): void {
        if (!this.connecting) return;
        this.connecting = false;
        this.clearTimer();
        this.socket.closeSocket(true);
        if (this.attempts >= ReconnectNetState.MAX_ATTEMPTS) {
            void this.socket.switchTo(NetStateType.Idle);
            return;
        }
        this.timer = setTimeout(() => this.startAttempt(), ReconnectNetState.RETRY_DELAY_MS * this.attempts);
    }

    async onConnect(): Promise<void> {
        if (this.connecting) await this.socket.switchTo(NetStateType.Connected);
    }

    async onError(): Promise<void> {
        this.failAttempt();
    }

    async onClose(): Promise<void> {
        this.failAttempt();
    }

    enter(): void {
        super.enter();
        this.socket.closeSocket(true);
    }

    exit(): void {
        this.connecting = false;
        this.attempts = 0;
        this.clearTimer();
    }

    destroy(): void {
        this.exit();
        super.destroy();
    }

    private clearTimer(): void {
        if (this.timer != null) clearTimeout(this.timer);
        this.timer = null;
    }
}
