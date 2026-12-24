import { CenterPaymentService } from '../../platform/payment/CenterPaymentService';
import { ProcedureBase, type ProcedurePreloadContext } from '../../framework/procedure/ProcedureBase';
import { LoginComposition } from '../bootstrap/login/LoginComposition';
import { resetGuideSessionSync } from '../guide/application/GuideGateway';
import { friendRepository } from '../friend/FriendRepository';
import { chatRepository } from '../chat/ChatRepository';
import { mailRepository } from '../mail/MailRepository';
import { limitTimeActRepository } from '../limitTimeAct/LimitTimeActRepository';
import { BattleResultService } from '../battle/BattleResultService';
import { clearLastBattleStart } from '../battle/BattleStartService';
import { clearLastPvpInfo } from '../battle/PvpInfoService';
import { resetGameViewClickSession } from '../main/GameViewClickService';
import { newTreasureRepository } from '../main/NewTreasureSession';

export class ProcedureLogin extends ProcedureBase {
    public static __cname = 'ProcedureLogin';
    private composition: LoginComposition | null = null;
    async onPreload(_params?: unknown, context?: ProcedurePreloadContext): Promise<void> {
        if (!context) throw new Error('登录流程缺少 ProcedurePreloadContext');
        this.disposeComposition();
        const composition = new LoginComposition({ assets: this.assets, configs: this.configs, sessionAssets: this.sessionAssets }, this.network, this.host);
        this.composition = composition;
        await composition.preload(context);
    }
    onEnter(): void {
        if (!this.composition) throw new Error('登录流程尚未预加载');
        const payment = CenterPaymentService.current;
        if (payment) payment.clear();
        this.sessionAssets.clear();
        friendRepository.resetSession();
        newTreasureRepository.resetSession();
        chatRepository.reset();
        mailRepository.resetSession();
        limitTimeActRepository.reset();
        resetGuideSessionSync();
        resetGameViewClickSession();
        clearLastPvpInfo();
        clearLastBattleStart();
        BattleResultService.reset();
        this.composition.mount();
    }
    onPreloadCancelled(): void { this.disposeComposition(); }
    onLeave(): void { this.disposeComposition(); this.releaseResourceScope(); }
    protected onDestroy(): void { this.disposeComposition(); super.onDestroy(); }
    private disposeComposition(): void { this.composition?.dispose(); this.composition = null; }
}
