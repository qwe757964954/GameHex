import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { RedDot } from '../common/RedDot';
import { RED_DOT_TYPE_NUMBER } from '../common/RedDotState';
import { PanelHeader } from '../common/PanelHeader';
import { FRIEND_ART_ROOT } from '../ArtPaths';
import { FRIEND_ART } from './FriendArt';
import { friendRepository, type FriendRequestResult, type IFriendRepository, type IFriendSnapshot } from './FriendRepository';
import { FriendApplyPage } from './FriendApplyPage';
import { FriendGetEndPage } from './FriendGetEndPage';
import { FriendRow, type IFriendRowArt } from './FriendRow';
import { FriendTabButton } from './FriendTabButton';
import { buildFriendRowView, canSendMore, FRIEND_TAB_KEYS, FriendTab, IFriendRowView, parseSearch, resolveFriendLayout, rowsOfTab, SearchParse } from './FriendTable';
import {
    formatText,
    FRIEND_ROW_TEXTS,
    FRIEND_TEXTS,
} from './FriendTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const FRIEND_CHAT_AVAILABLE = false;

@ccclass('FriendPage')
export class FriendPage extends PopupBase {
    static prefabPath = 'ui/Friend/Friend';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：好友列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null;

    @property({ type: Node, tooltip: 'BatchRemoveBtn：右上「批量删除 / 返回」（页签 0）' })
    batchRemoveButton: Node = null;

    @property({ type: Sprite, tooltip: 'BatchRemoveBtn：底图（删除模式切深色，否则金色）' })
    batchRemoveBackground: Sprite = null;

    @property({ type: Label, tooltip: 'BatchRemoveBtn/Label：文案（批量删除 / 返回）' })
    batchRemoveLabel: Label = null;

    @property({ type: Node, tooltip: 'SendOneKeyBtn：一键赠送（页签 0 且非删除模式）' })
    sendOneKeyButton: Node = null;

    @property({ type: Label, tooltip: 'SendOneKeyBtn/Label：文案' })
    sendOneKeyLabel: Label = null;

    @property({ type: Node, tooltip: 'GetEndBtn：领取体力（页签 0 且非删除模式）' })
    getEndButton: Node = null;

    @property({ type: Label, tooltip: 'GetEndBtn/Label：文案' })
    getEndLabel: Label = null;

    @property({ type: Node, tooltip: 'RemoveOneKeyBtn：一键删除（页签 0 且删除模式）' })
    removeOneKeyButton: Node = null;

    @property({ type: Label, tooltip: 'RemoveOneKeyBtn/Label：文案' })
    removeOneKeyLabel: Label = null;

    @property({ type: Node, tooltip: 'RefreshBtn：换一批（页签 1）' })
    refreshButton: Node = null;

    @property({ type: Label, tooltip: 'RefreshBtn/Label：文案' })
    refreshLabel: Label = null;

    @property({ type: Node, tooltip: 'ApplyListBtn：好友申请（页签 1）' })
    applyListButton: Node = null;

    @property({ type: Label, tooltip: 'ApplyListBtn/Label：文案' })
    applyListLabel: Label = null;

    @property({ type: Node, tooltip: 'SearchBtn：搜索（页签 1）' })
    searchButton: Node = null;

    @property({ type: EditBox, tooltip: 'SearchInput：玩家名 / ID 输入框（页签 1）' })
    searchInput: EditBox = null;

    @property({ type: Node, tooltip: 'TabBar：底部三个页签的容器' })
    tabBar: Node = null;

    @property({ type: Label, tooltip: 'FriendCountLabel：好友数：n/max（页签 0）' })
    friendCountLabel: Label = null;

    @property({ type: Label, tooltip: 'BlackCountLabel：黑名单：n/max（页签 2）' })
    blackCountLabel: Label = null;

    @property({ type: Label, tooltip: 'SendTimesLabel：今日还可赠送 N 次（页签 0 且非删除模式）' })
    sendTimesLabel: Label = null;

    @property({ type: Label, tooltip: 'RemoveCountLabel：已选择 N 人（页签 0 且删除模式）' })
    removeCountLabel: Label = null;

    @property({ type: Node, tooltip: 'StatBar：好友数 + 今日赠送次数（页签 0）' })
    statBar: Node = null;

    @property({ type: Node, tooltip: 'BlackStatBar：黑名单单独统计卡（页签 2）' })
    blackStatBar: Node = null;

    @property({ type: Label, tooltip: 'TagRow/TagTitle：好友列表 / 推荐好友 / 黑名单 / 批量删除' })
    tagTitleLabel: Label = null;

    @property({ type: Label, tooltip: 'TagRow/TagCount：标签后人数（删除模式隐藏）' })
    tagCountLabel: Label = null;

    @property({ type: Node, tooltip: 'TagRow/RemoveCountPill：删除模式「已选择 N 人」药丸' })
    removeCountPill: Node = null;

    private repo: IFriendRepository = friendRepository;

    private snapshot: IFriendSnapshot | null = null;

    private tab: FriendTab = FriendTab.List;

    private deleteMode = false;

    private readonly checked = new Set<string>();

    private rows: IFriendRowView[] = [];

    private rowIds: string[] = [];

    private busy = false;

    private revision = 0;

    private tabFrames: { readonly on: SpriteFrame | null } | null = null;

    private rowButtonFrames: IFriendRowArt | null = null;

    private applyListRedDot: RedDot | null = null;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        const tabs = this.tabButtons;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].bind(index, (clicked) => void this.onTabClick(clicked));
        }

        this.bind(this.batchRemoveButton, this.onBatchRemoveClick);
        this.bind(this.sendOneKeyButton, this.onSendOneKeyClick);
        this.bind(this.getEndButton, this.onGetEndClick);
        this.bind(this.removeOneKeyButton, this.onRemoveOneKeyClick);
        this.bind(this.refreshButton, this.onRefreshClick);
        this.bind(this.applyListButton, this.onApplyListClick);
        this.bind(this.searchButton, this.onSearchClick);

        this.applyListRedDot = this.node.getChildByName('ApplyRedDot')?.getComponent(RedDot) ?? null;

        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        this.tab = FriendTab.List;
        this.deleteMode = false;
        this.checked.clear();
        this.searchInput.string = '';
        await this.reload();
    }

    protected onReveal(): void {
        void this.reload(true);
    }

    setRepository(repository: IFriendRepository): void {
        this.repo = repository;
    }

    private async reload(autoSuggest = false): Promise<void> {
        const revision = ++this.revision;
        let snapshot = await this.repo.load();
        if (!this.alive || revision !== this.revision) return;

        if (autoSuggest && this.tab === FriendTab.Add && snapshot.suggestRows.length === 0) {
            const result = await this.repo.refreshSuggest(this);
            if (!this.alive || revision !== this.revision) return;
            if (result === NetRequestStatus.Ok) {
                snapshot = await this.repo.load();
                if (!this.alive || revision !== this.revision) return;
            }
        }

        await this.loadStaticFrames();
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.present();
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;

        const layout = resolveFriendLayout({
            tab: this.tab,
            deleteMode: this.deleteMode,
            friendCount: snapshot.friendRows.length,
            friendMax: snapshot.config.maxFriends,
            blackCount: snapshot.blackRows.length,
            blackMax: snapshot.config.maxBlacks,
            removeCount: this.checked.size,
            leftSendTimes: snapshot.leftSendTimes,
            leftGetTimes: snapshot.leftGetTimes,
            texts: {
                friendCount: FRIEND_TEXTS.templates.friendCount,
                blackCount: FRIEND_TEXTS.templates.blackCount,
                sendTimes: FRIEND_TEXTS.templates.sendTimes,
                removeSelect: FRIEND_TEXTS.templates.removeSelect,
                batchRemove: FRIEND_TEXTS.buttons.removeMode,
                batchRemoveBack: FRIEND_TEXTS.buttons.removeModeBack,
            },
        });

        this.presentTabs();

        this.batchRemoveButton.active = layout.showBatchRemove;
        this.batchRemoveLabel.string = layout.batchRemoveText;
        const frames = this.rowButtonFrames;
        const batchFrame = frames ? (layout.batchRemoveGold ? frames.gold : frames.blue) : null;
        if (batchFrame) this.batchRemoveBackground.spriteFrame = batchFrame;

        this.sendOneKeyButton.active = layout.showSendOneKey;
        this.sendOneKeyLabel.string = FRIEND_TEXTS.buttons.sendOneKey;
        this.getEndButton.active = layout.showGetEnd;
        this.getEndLabel.string = FRIEND_TEXTS.buttons.getEnd;
        this.removeOneKeyButton.active = layout.showRemoveOneKey;
        this.removeOneKeyLabel.string = FRIEND_TEXTS.buttons.removeOneKey;
        this.refreshButton.active = layout.showRefresh;
        this.refreshLabel.string = FRIEND_TEXTS.buttons.refresh;
        this.applyListButton.active = layout.showApplyList;
        this.applyListLabel.string = FRIEND_TEXTS.buttons.applyList;
        this.applyListRedDot?.setRedDot(layout.showApplyList ? snapshot.applyRows.length : 0, RED_DOT_TYPE_NUMBER);
        this.searchButton.active = layout.showSearch;
        this.searchInput.node.active = layout.showSearch;

        this.friendCountLabel.string = layout.friendCountText;
        this.friendCountLabel.node.active = layout.showFriendCount;
        this.blackCountLabel.string = layout.blackCountText;
        this.blackCountLabel.node.active = layout.showBlackCount;
        this.sendTimesLabel.string = layout.sendTimesText;
        this.sendTimesLabel.node.active = layout.showSendTimes;
        this.removeCountLabel.string = layout.removeCountText;
        this.removeCountLabel.node.active = layout.showRemoveCount;

        this.statBar.active = layout.showFriendCount || layout.showSendTimes;
        this.blackStatBar.active = layout.showBlackCount;

        this.tagTitleLabel.string = this.tagTitle();
        this.tagCountLabel.string = formatText(FRIEND_TEXTS.templates.tagCount, this.tagCount(snapshot));
        this.tagCountLabel.node.active = !this.deleteMode;
        this.removeCountPill.active = layout.showRemoveCount;

        this.presentRows(snapshot);
    }

    private tagTitle(): string {
        if (this.deleteMode && this.tab === FriendTab.List) return FRIEND_TEXTS.tags.remove;
        if (this.tab === FriendTab.Add) return FRIEND_TEXTS.tags.add;
        if (this.tab === FriendTab.Black) return FRIEND_TEXTS.tags.black;
        return FRIEND_TEXTS.tags.list;
    }

    private tagCount(snapshot: IFriendSnapshot): number {
        if (this.tab === FriendTab.Add) return snapshot.suggestRows.length;
        if (this.tab === FriendTab.Black) return snapshot.blackRows.length;
        return snapshot.friendRows.length;
    }

    private presentTabs(): void {
        const tabs = this.tabButtons;
        const frames = this.tabFrames;
        for (let index = 0; index < tabs.length; index++) {
            const def = FRIEND_TAB_KEYS[index];
            if (!def) {
                tabs[index].node.active = false;
                continue;
            }
            tabs[index].node.active = true;
            tabs[index].render(FRIEND_TEXTS.tabLabels[index], index === this.tab, null, frames?.on ?? null);
        }
    }

    private presentRows(snapshot: IFriendSnapshot): void {
        const source = {
            friendRows: snapshot.friendRows,
            suggestRows: snapshot.suggestRows,
            blackRows: snapshot.blackRows,
        };
        const data = rowsOfTab(this.tab, source);

        const views: IFriendRowView[] = [];
        const ids: string[] = [];
        for (let index = 0; index < data.length; index++) {
            const row = data[index];
            ids.push(row.id);
            views.push(buildFriendRowView(this.tab, row, FRIEND_ROW_TEXTS, {
                nowMs: snapshot.now,
                deleteMode: this.deleteMode,
                checked: this.checked.has(row.id),
                applied: snapshot.appliedIds.has(row.id),
                leftSendTimes: snapshot.leftSendTimes,
                chatAvailable: FRIEND_CHAT_AVAILABLE,
            }));
        }
        this.rows = views;
        this.rowIds = ids;

        this.rowList.refreshList(views);
        this.rowList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(FriendRow);

        row.onAction = () => this.dispatchRow(this.rowIds[index], (id) => void this.onRowAction(id));
        row.onChat = () => this.dispatchRow(this.rowIds[index], (id) => this.onRowChat(id));
        row.onCheck = () => this.dispatchRow(this.rowIds[index], (id) => this.onRowCheck(id));

        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view, this.rowButtonFrames);
    }

    private dispatchRow(id: string | undefined, action: (id: string) => void): void {
        if (!id) return;
        action(id);
    }

    private async onRowAction(id: string): Promise<void> {
        if (this.busy) return;
        if (this.tab === FriendTab.Black) {
            await this.runRequest(() => this.repo.blackRemove(id, this), FRIEND_TEXTS.tips.removeBlackOk);
            return;
        }
        if (this.tab === FriendTab.Add) {
            await this.runRequest(() => this.repo.apply(id, this), FRIEND_TEXTS.tips.applyOk);
            return;
        }
        const left = this.snapshot?.leftSendTimes ?? 0;
        if (!canSendMore(left)) {
            FW.showTip(FRIEND_TEXTS.tips.sendMax);
            return;
        }
        await this.runRequest(() => this.repo.sendEnd(id, this), FRIEND_TEXTS.tips.sendOk);
    }

    private onRowChat(id: string): void {
        const snapshot = this.snapshot;
        const isFriend = !!snapshot && snapshot.friendRows.some((row) => row.id === id);
        FW.showTip(isFriend ? FRIEND_TEXTS.tips.chatMissing : FRIEND_TEXTS.tips.notFriend);
    }

    private onRowCheck(id: string): void {
        if (!this.deleteMode) return;
        if (this.checked.has(id)) this.checked.delete(id);
        else this.checked.add(id);
        this.refreshCheckedRow(id);

        if (this.snapshot) {
            this.removeCountLabel.string = formatText(FRIEND_TEXTS.templates.removeSelect, this.checked.size);
        }
    }

    private refreshCheckedRow(id: string): void {
        const snapshot = this.snapshot;
        const index = this.rowIds.indexOf(id);
        if (!snapshot || index < 0) return;
        const row = snapshot.friendRows.find((item) => item.id === id);
        if (!row) return;

        const view = buildFriendRowView(this.tab, row, FRIEND_ROW_TEXTS, {
            nowMs: snapshot.now,
            deleteMode: this.deleteMode,
            checked: this.checked.has(id),
            applied: snapshot.appliedIds.has(id),
            leftSendTimes: snapshot.leftSendTimes,
            chatAvailable: FRIEND_CHAT_AVAILABLE,
        });
        this.rows[index] = view;

        const node = this.rowList.getItemByIndex(index);
        if (!node) return;
        const item = node.getComponent(FriendRow);
        item.render(view, this.rowButtonFrames);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onBatchRemoveClick(): void {
        this.deleteMode = !this.deleteMode;
        this.checked.clear();
        this.present();
    }

    private async onSendOneKeyClick(): Promise<void> {
        const left = this.snapshot?.leftSendTimes ?? 0;
        if (!canSendMore(left)) {
            FW.showTip(FRIEND_TEXTS.tips.sendMax);
            return;
        }
        await this.runRequest(() => this.repo.sendEndOneKey(this), FRIEND_TEXTS.tips.sendOk);
    }

    private async onGetEndClick(): Promise<void> {
        const left = this.snapshot?.leftGetTimes ?? 0;
        if (left <= 0) {
            FW.showTip(FRIEND_TEXTS.tips.getMax);
            return;
        }
        await FriendGetEndPage.open({});
    }

    private async onRemoveOneKeyClick(): Promise<void> {
        const ids = Array.from(this.checked);
        if (ids.length === 0) {
            FW.showTip(formatText(FRIEND_TEXTS.templates.removeSelect, 0));
            return;
        }
        await this.runRequest(
            () => this.repo.remove(ids, this),
            FRIEND_TEXTS.tips.deleteOk,
            () => {
                for (const id of ids) this.checked.delete(id);
            },
        );
    }

    private async onRefreshClick(): Promise<void> {
        await this.requestSuggestList(() => this.repo.refreshSuggest(this));
    }

    private async onApplyListClick(): Promise<void> {
        await FriendApplyPage.open({});
    }

    private async onSearchClick(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const parsed = parseSearch(this.searchInput.string, snapshot.selfId, snapshot.selfName);
        if (parsed.kind === SearchParse.Empty) {
            FW.showTip(FRIEND_TEXTS.tips.searchEmpty);
            return;
        }
        if (parsed.kind === SearchParse.Self) {
            FW.showTip(FRIEND_TEXTS.tips.cantSearchSelf);
            return;
        }
        await this.requestSuggestList(() => this.repo.search(parsed, this));
    }

    private async requestSuggestList(make: () => Promise<FriendRequestResult>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        const tab = this.tab;
        try {
            const result = await make();
            if (!this.alive || this.tab !== tab) return;
            if (result !== NetRequestStatus.Ok) {
                FW.showTip(result === NetRequestStatus.Offline ? FRIEND_TEXTS.tips.offline : FRIEND_TEXTS.tips.requestFailed);
                return;
            }
            await this.reload();
            if (!this.alive || this.tab !== tab) return;
            if ((this.snapshot?.suggestRows.length ?? 0) === 0) FW.showTip(FRIEND_TEXTS.tips.refreshEmpty);
        } finally {
            this.busy = false;
        }
    }

    private async onTabClick(index: number): Promise<void> {
        if (!FRIEND_TAB_KEYS[index]) return;
        if (index === this.tab) return;
        this.tab = index as FriendTab;
        this.deleteMode = false;
        this.checked.clear();
        await this.reload(true);
    }

    private async loadStaticFrames(): Promise<void> {
        if (!this.tabFrames) {
            const on = await loadArt(FRIEND_ART.tabOn, FRIEND_ART.tabOnRoot);
            this.tabFrames = { on };
        }
        if (!this.rowButtonFrames) {
            const [gold, blue, mute] = await Promise.all([
                loadArt(FRIEND_ART.btnGold, FRIEND_ART.btnGoldRoot),
                loadArt(FRIEND_ART.btnBlue, FRIEND_ART.btnBlueRoot),
                loadArt(FRIEND_ART.btnDark, FRIEND_ART_ROOT),
            ]);
            this.rowButtonFrames = { gold, blue, mute };
        }
    }

    private get tabButtons(): FriendTabButton[] {
        return this.tabBar.getComponentsInChildren(FriendTabButton)
            .sort((a, b) => a.node.position.x - b.node.position.x);
    }

    private bind(node: Node, handler: () => void): void {
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[Friend] ${node.name} 上没有 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private async runRequest(
        make: () => Promise<FriendRequestResult>,
        okTip: string,
        onSuccess?: () => void,
    ): Promise<void> {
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
            onSuccess?.();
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
