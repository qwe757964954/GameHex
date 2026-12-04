import { CardUpgradePhase, type CardUpgradePresentation, type ICardUpgradeOpenData } from './CardPresentations';
import type { ZCUpgradeStatus } from './CardUpgradeCost';
import type { CardDetailPresentation } from './CardDetailPresenter';

export class CardUpgradeModel {
    private level: number;
    private status: ZCUpgradeStatus | null = null;
    private phase: CardUpgradePhase = CardUpgradePhase.Loading;
    private detail: CardDetailPresentation | null = null;
    constructor(private data: ICardUpgradeOpenData) { this.level = data.level; }
    get snapshot(): CardUpgradePresentation {
        return { data: this.data, cardId: this.data.cardId, level: this.level, status: this.status, phase: this.phase, detail: this.detail };
    }
    get heroId(): number { return Number(this.data.cardId); }
    get canSubmit(): boolean {
        return Number.isSafeInteger(this.heroId) && this.heroId > 0 && !!this.status?.canUpgrade && this.phase !== CardUpgradePhase.Loading && this.phase !== CardUpgradePhase.Submitting;
    }
    setPhase(phase: CardUpgradePhase): void { this.phase = phase; }
    setStatus(status: ZCUpgradeStatus): void { this.status = status; this.phase = CardUpgradePhase.Ready; }
    /** 详情数据到货（成功给值；失败给 null 占位，不影响升级面板）。 */
    setDetail(detail: CardDetailPresentation | null): void { this.detail = detail; }
    selectCard(data: ICardUpgradeOpenData): void {
        this.data = data;
        this.level = data.level;
        this.status = null;
        this.detail = null;
        this.phase = CardUpgradePhase.Loading;
    }
    confirm(level: number): void {
        this.level = level;
        this.status = null;
        this.detail = null;
        this.phase = CardUpgradePhase.Loading;
    }
}
