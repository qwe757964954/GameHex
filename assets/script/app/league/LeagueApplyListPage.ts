import { _decorator, Button, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { LeagueApplyRow, LeagueApplyAction } from './LeagueApplyRow';
import { settleLeagueWrite } from './LeagueWriteFlow';
import { leagueRepository, type ILeagueRepository, type LeagueRequestResult } from './LeagueRepository';
import {
    buildLeagueApplyViews,
    canApproveAll,
    type ILeagueApplyView,
} from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { CommonTips } from '../common/CommonTips';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('LeagueApplyListPage')
export class LeagueApplyListPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueApplyList';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'ApplyListView：申请列表（虚拟列表 + Mask）' })
    applyList: VirtualScrollView = null;

    @property({ type: Node, tooltip: 'BtnAllAgree：全部同意' })
    allAgreeButton: Node = null;

    @property({ type: Node, tooltip: 'BtnAllReject：全部拒绝' })
    allRejectButton: Node = null;

    private rows: ILeagueApplyView[] = [];

    private pendingCount = 0;

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.allAgreeButton.on(Button.EventType.CLICK, this.handleAgreeAll, this);
        this.allRejectButton.on(Button.EventType.CLICK, this.handleRejectAll, this);
        this.applyList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
        await this.reload();
    }

    protected onClose(): void {
        this.busy = false;
    }

    onDestroy(): void {
        super.onDestroy();
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.apply.title;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;

        const result = await this.repository.requestApplyList(this);
        if (!this.alive || revision !== this.revision) return;

        const snapshot = await this.repository.load();
        if (!this.alive || revision !== this.revision) return;

        this.pendingCount = snapshot.applys.length;
        this.rows = buildLeagueApplyViews(snapshot.applys);

        this.present();

        if (result !== NetRequestStatus.Ok) FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
    }

    private present(): void {
        this.applyList.refreshList(this.rows);
        this.applyList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueApplyRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
        row.onAction = (action, current) => void this.approveOne(action, current);
        row.onAvatar = (current) => this.openApplicant(current);
    }

    private async approveOne(action: LeagueApplyAction, view: ILeagueApplyView): Promise<void> {
        if (!this.beginWrite()) return;
        try {
            const result = await this.repository.approveApply(view.applyId, action === LeagueApplyAction.Agree, this);
            await this.afterWrite(result);
        } finally {
            this.busy = false;
        }
    }

    private async approveAll(agree: boolean): Promise<void> {
        if (!canApproveAll(this.rows) || this.pendingCount <= 0) return;
        if (!this.beginWrite()) return;
        try {
            const result = await this.repository.approveApplyOneKey(agree, this);
            await this.afterWrite(result);
        } finally {
            this.busy = false;
        }
    }

    private openApplicant(view: ILeagueApplyView): void {
        this.showApplicantCard(view);
    }

    private showApplicantCard(view: ILeagueApplyView): void {
        const card = LEAGUE_TEXTS.apply;
        const lines = [
            fillLeagueText(card.applicantNameLine, view.name),
            fillLeagueText(card.applicantLevelLine, view.levelText),
            fillLeagueText(card.applicantPowerLine, view.powerText),
        ];
        void CommonTips.open({
            userData: { title: card.applicantTitle, content: lines.join('\n'), showCancel: false },
        });
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
    }

    private async afterWrite(result: LeagueRequestResult): Promise<void> {
        await settleLeagueWrite(result, this.alive, () => this.reload());
    }

    private readonly handleAgreeAll = (): void => {
        void this.approveAll(true);
    };

    private readonly handleRejectAll = (): void => {
        void this.approveAll(false);
    };

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
