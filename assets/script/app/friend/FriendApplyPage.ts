import { _decorator, Button, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { PlayerInfoOtherPage } from '../playerinfo/PlayerInfoOtherPage';
import { friendRepository, type FriendRequestResult, type IFriendRepository, type IFriendSnapshot } from './FriendRepository';
import { FriendApplyRow } from './FriendApplyRow';
import { FriendRowEvent } from './FriendEvents';
import { buildFriendRowView, FriendTab, IFriendRowView } from './FriendTable';
import {
    formatText,
    FRIEND_ROW_TEXTS,
    FRIEND_TEXTS,
} from './FriendTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('FriendApplyPage')
export class FriendApplyPage extends PopupBase {
    static prefabPath = 'ui/Friend/FriendApply';

    @property({ type: PanelHeader, tooltip: 'Popup/TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'Popup/RowView：申请列表（虚拟列表 + Mask）' })
    applyList: VirtualScrollView = null;

    @property({ type: Node, tooltip: 'Popup/RefuseOneKeyBtn：一键拒绝（有申请时才显示）' })
    refuseOneKeyButton: Node = null;

    @property({ type: Label, tooltip: 'RefuseOneKeyBtn/Label：文案' })
    refuseOneKeyLabel: Label = null;

    @property({ type: Node, tooltip: 'Popup/AgreeOneKeyBtn：一键同意（有申请时才显示）' })
    agreeOneKeyButton: Node = null;

    @property({ type: Label, tooltip: 'AgreeOneKeyBtn/Label：文案' })
    agreeOneKeyLabel: Label = null;

    @property({ type: Label, tooltip: 'Popup/EmptyLabel：「暂无申请」（没有申请时才显示）' })
    emptyLabel: Label = null;

    @property(Label)
    pendingLabel: Label = null!;

    @property(Label)
    capacityLabel: Label = null!;

    private repo: IFriendRepository = friendRepository;

    private snapshot: IFriendSnapshot | null = null;

    private rows: IFriendRowView[] = [];

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.refuseOneKeyButton.on(Button.EventType.CLICK, this.onRefuseOneKeyClick, this);
        this.agreeOneKeyButton.on(Button.EventType.CLICK, this.onAgreeOneKeyClick, this);

        EventMgr.instance.on(FriendRowEvent.ApplyAgree, this.onAgree, this);
        EventMgr.instance.on(FriendRowEvent.ApplyReject, this.onReject, this);

        this.applyList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.applyList.onItemClickFn = (_node, index) => void this.onRowClick(index);
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        await this.reload();
    }

    protected onReveal(): void {
        void this.reload();
    }

    setRepository(repository: IFriendRepository): void {
        this.repo = repository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.load();
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.present();
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;

        const data = snapshot.applyRows;
        const hasData = data.length > 0;

        this.pendingLabel.string = formatText(FRIEND_TEXTS.templates.pendingApplications, data.length);
        this.capacityLabel.string = formatText(FRIEND_TEXTS.templates.friendCapacity, snapshot.friendRows.length, snapshot.config.maxFriends);
        this.refuseOneKeyButton.active = hasData;
        this.agreeOneKeyButton.active = hasData;
        this.refuseOneKeyLabel.string = FRIEND_TEXTS.buttons.refuseOneKey;
        this.agreeOneKeyLabel.string = FRIEND_TEXTS.buttons.agreeOneKey;
        this.emptyLabel.string = FRIEND_TEXTS.applyEmpty;
        this.emptyLabel.node.active = !hasData;

        const views: IFriendRowView[] = [];
        for (let index = 0; index < data.length; index++) {
            const row = data[index];
            views.push(buildFriendRowView(FriendTab.Add, row, FRIEND_ROW_TEXTS, {
                nowMs: snapshot.now,
                deleteMode: false,
                checked: false,
                applied: snapshot.appliedIds.has(row.id),
                leftSendTimes: snapshot.leftSendTimes,
                leftGetTimes: snapshot.leftGetTimes,
                chatAvailable: false,
            }));
        }
        this.rows = views;

        this.applyList.refreshList(views);
        this.applyList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(FriendApplyRow);

        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
    }

    private async onRowClick(index: number): Promise<void> {
        if (this.busy) return;
        const view = this.rows[index];
        if (!view || !view.id) return;
        await PlayerInfoOtherPage.open({
            userData: { roleId: view.id, serverId: view.serverId },
        });
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private async onAgree(id: string): Promise<void> {
        await this.runRequest(() => this.repo.agree(id, this), FRIEND_TEXTS.tips.agreeOk);
    }

    private async onReject(id: string): Promise<void> {
        await this.runRequest(() => this.repo.refuse(id, this), FRIEND_TEXTS.tips.refuseOk);
    }

    private async onAgreeOneKeyClick(): Promise<void> {
        await this.runRequest(() => this.repo.agreeOneKey(this), FRIEND_TEXTS.tips.agreeOneKeyOk);
    }

    private async onRefuseOneKeyClick(): Promise<void> {
        await this.runRequest(() => this.repo.refuseOneKey(this), FRIEND_TEXTS.tips.refuseOneKeyOk);
    }

    private async runRequest(make: () => Promise<FriendRequestResult>, okTip: string): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            const result = await make();
            if (!this.alive) return;

            if (result === NetRequestStatus.Offline) {
                FW.showTip(FRIEND_TEXTS.tips.offline);
                return;
            }
            if (result === NetRequestStatus.Failed) {
                FW.showTip(FRIEND_TEXTS.tips.requestFailed);
                return;
            }
            FW.showTip(okTip);
            await this.reload();
        } finally {
            this.busy = false;
        }
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
