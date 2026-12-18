import { _decorator, Button, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { friendRepository, type FriendRequestResult, type IFriendRepository, type IFriendSnapshot } from './FriendRepository';
import { FriendGetEndRow } from './FriendGetEndRow';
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

    private rowIds: string[] = [];

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.bind(this.getEndOneKeyButton, this.onGetEndOneKeyClick);

        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        await this.reload();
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
        const ids: string[] = [];
        for (let index = 0; index < data.length; index++) {
            const row = data[index];
            ids.push(row.id);
            views.push(buildFriendRowView('take', row, FRIEND_ROW_TEXTS, {
                nowMs: snapshot.now,
                deleteMode: false,
                checked: false,
                applied: false,
                leftSendTimes: snapshot.leftSendTimes,
                chatAvailable: false,
                endNum: snapshot.config.endPerTime,
            }));
        }
        this.rows = views;
        this.rowIds = ids;

        this.rowList.refreshList(views);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(FriendGetEndRow);

        row.onAction = () => this.dispatchRow(this.rowIds[index], (id) => void this.onGetEnd(id));

        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
    }

    private dispatchRow(id: string | undefined, action: (id: string) => void): void {
        if (!id) return;
        action(id);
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

    private bind(node: Node, handler: () => void): void {
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[Friend] ${node.name} 上没有 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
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
