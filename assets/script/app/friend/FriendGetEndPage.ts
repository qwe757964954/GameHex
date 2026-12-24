import { _decorator, Button, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { PlayerInfoOtherPage } from '../playerinfo/PlayerInfoOtherPage';
import { friendRepository, type FriendRequestResult, type IFriendRepository, type IFriendSnapshot } from './FriendRepository';
import { FriendGetEndRow } from './FriendGetEndRow';
import { FriendRowEvent } from './FriendEvents';
import { buildFriendRowView, IFriendRowView, pickGetEndRows } from './FriendTable';
import {
    FRIEND_ROW_TEXTS,
    FRIEND_TEXTS,
    formatText,
} from './FriendTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('FriendGetEndPage')
export class FriendGetEndPage extends PopupBase {
    static prefabPath = 'ui/Friend/FriendGetEnd';

    @property({ type: PanelHeader, tooltip: 'Popup/TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'Popup/RowView：可领取列表（虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null;

    @property({ type: Node, tooltip: 'Popup/GetEndOneKeyBtn：一键领取' })
    getEndOneKeyButton: Node = null;

    @property({ type: Label, tooltip: 'GetEndOneKeyBtn/Label：文案' })
    getEndOneKeyLabel: Label = null;

    @property({ type: Label, tooltip: 'Popup/TimesLabel：「今日还可领取N次」' })
    timesLabel: Label = null;

    private repo: IFriendRepository = friendRepository;

    private snapshot: IFriendSnapshot | null = null;

    private rows: IFriendRowView[] = [];

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.getEndOneKeyButton.on(Button.EventType.CLICK, this.onGetEndOneKeyClick, this);

        EventMgr.instance.on(FriendRowEvent.GetEnd, this.onGetEnd, this);

        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.rowList.onItemClickFn = (_node, index) => void this.onRowClick(index);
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

        this.getEndOneKeyLabel.string = FRIEND_TEXTS.buttons.getEndOneKey;
        this.timesLabel.string = formatText(FRIEND_TEXTS.templates.getEndTimes, snapshot.leftGetTimes);

        const data = pickGetEndRows(snapshot.friendRows);
        const views: IFriendRowView[] = [];
        for (let index = 0; index < data.length; index++) {
            const row = data[index];
            views.push(buildFriendRowView('take', row, FRIEND_ROW_TEXTS, {
                nowMs: snapshot.now,
                deleteMode: false,
                checked: false,
                applied: false,
                leftSendTimes: snapshot.leftSendTimes,
                leftGetTimes: snapshot.leftGetTimes,
                chatAvailable: false,
                endNum: snapshot.config.endPerTime,
            }));
        }
        this.rows = views;

        this.rowList.refreshList(views);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(FriendGetEndRow);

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

    private async onGetEnd(id: string): Promise<void> {
        if (!this.hasLeftGetTimes()) {
            FW.showTip(FRIEND_TEXTS.tips.getMax);
            return;
        }
        await this.runRequest(() => this.repo.getEnd(id, this), FRIEND_TEXTS.tips.getOk);
    }

    private async onGetEndOneKeyClick(): Promise<void> {
        if (!this.hasLeftGetTimes()) {
            FW.showTip(FRIEND_TEXTS.tips.getMax);
            return;
        }
        const snapshot = this.snapshot;
        if (!snapshot || pickGetEndRows(snapshot.friendRows).length === 0) return;
        await this.runRequest(() => this.repo.getEndOneKey(this), FRIEND_TEXTS.tips.getOk);
    }

    private hasLeftGetTimes(): boolean {
        return (this.snapshot?.leftGetTimes ?? 0) > 0;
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
