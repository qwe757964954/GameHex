import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { ChatPage } from '../chat/ChatPage';
import { ChatChannel } from '../chat/ChatTable';
import { PlayerInfoOtherPage } from '../playerinfo/PlayerInfoOtherPage';
import { RedDot } from '../common/RedDot';
import { RED_DOT_TYPE_NUMBER } from '../common/RedDotState';
import { PanelHeader } from '../common/PanelHeader';
import { FRIEND_ART } from './FriendArt';
import { friendRepository, type FriendRequestResult, type IFriendRepository, type IFriendSnapshot } from './FriendRepository';
import { FriendApplyPage } from './FriendApplyPage';
import { FriendGetEndPage } from './FriendGetEndPage';
import { FriendRowEvent } from './FriendEvents';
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

const FRIEND_CHAT_AVAILABLE = true;

const LIST_BG_WIDTH = 542;
const LIST_BG_LIST_HEIGHT = 497;
const LIST_BG_LIST_Y = -73.5;
const LIST_VIEW_WIDTH = 506;
const LIST_VIEW_WIDTH_SCROLL = 493;
const LIST_VIEW_X_SCROLL = -6.5;
const LIST_VIEW_LIST_HEIGHT = 464;
const LIST_VIEW_LIST_Y = 158;
const LIST_BG_ADD_HEIGHT = 375;
const LIST_BG_ADD_Y = -124.5;
const LIST_VIEW_ADD_HEIGHT = 343;
const LIST_VIEW_ADD_Y = 47;
const LIST_BG_BLACK_HEIGHT = 598;
const LIST_BG_BLACK_Y = -143;
const LIST_VIEW_BLACK_HEIGHT = 570;
const LIST_VIEW_BLACK_Y = 140;
const ROW_SPACING = 9;
const SCROLL_BAR_X = 256;
const SCROLL_TRACK_WIDTH = 11;
const SCROLL_THUMB_WIDTH = 7;
const SCROLL_LIST_Y = -1.5;
const SCROLL_LIST_TRACK_HEIGHT = 464;
const SCROLL_BLACK_Y = -2;
const SCROLL_BLACK_TRACK_HEIGHT = 570;
const SCROLL_THUMB_MIN_HEIGHT = 28;
const SCROLL_THUMB_INSET = 2;

@ccclass('FriendPage')
export class FriendPage extends PopupBase {
    static prefabPath = 'ui/Friend/Friend';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：好友列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    @property({ type: Sprite, tooltip: 'ListBg：列表凹槽底图' })
    listBackground: Sprite = null!;

    @property({ type: Node, tooltip: 'ListBg/ScrollBar：列表滚动条容器（列表 / 黑名单页显示）' })
    scrollBar: Node = null!;

    @property({ type: Sprite, tooltip: 'ScrollBar/Track：滚动条轨道' })
    scrollTrack: Sprite = null!;

    @property({ type: Sprite, tooltip: 'ScrollBar/Thumb：滚动条滑块' })
    scrollThumb: Sprite = null!;

    @property({ type: Node, tooltip: 'StatBar/BatchRemoveBtn：管理 / 返回' })
    batchRemoveButton: Node = null!;

    @property({ type: Label, tooltip: 'BatchRemoveBtn/Label：文案（管理 / 返回）' })
    batchRemoveLabel: Label = null!;

    @property({ type: Node, tooltip: 'SendOneKeyBtn：一键赠送（页签 0 且非删除模式）' })
    sendOneKeyButton: Node = null!;

    @property({ type: Label, tooltip: 'SendOneKeyBtn/Label：文案' })
    sendOneKeyLabel: Label = null!;

    @property({ type: Node, tooltip: 'GetEndBtn：一键领取（页签 0 且非删除模式）' })
    getEndButton: Node = null!;

    @property({ type: Label, tooltip: 'GetEndBtn/Label：文案' })
    getEndLabel: Label = null!;

    @property({ type: Node, tooltip: 'RemoveOneKeyBtn：一键删除（页签 0 且删除模式）' })
    removeOneKeyButton: Node = null!;

    @property({ type: Label, tooltip: 'RemoveOneKeyBtn/Label：文案' })
    removeOneKeyLabel: Label = null!;

    @property({ type: Node, tooltip: 'RefreshBtn：换一批（页签 1）' })
    refreshButton: Node = null!;

    @property({ type: Label, tooltip: 'RefreshBtn/Label：文案' })
    refreshLabel: Label = null!;

    @property({ type: Node, tooltip: 'ApplyListBtn：好友申请（页签 1）' })
    applyListButton: Node = null!;

    @property({ type: Label, tooltip: 'ApplyListBtn/Label：文案' })
    applyListLabel: Label = null!;

    @property({ type: Node, tooltip: 'SearchBtn：搜索（页签 1）' })
    searchButton: Node = null!;

    @property({ type: Node, tooltip: 'SearchInput：搜索输入框容器（底图 + 放大镜 + EditBox）' })
    searchField: Node = null!;

    @property({ type: EditBox, tooltip: 'SearchInput/Input：玩家名 / ID 输入框' })
    searchInput: EditBox = null!;

    @property({ type: Node, tooltip: 'TabBar：顶部三个页签的容器' })
    tabBar: Node = null!;

    @property({ type: Label, tooltip: 'StatBar/FriendStatCell/FriendCountLabel：好友数 n/max' })
    friendCountLabel: Label = null!;

    @property({ type: Label, tooltip: 'BlackStatBar/BlackCountLabel：黑名单 n/max' })
    blackCountLabel: Label = null!;

    @property({ type: Label, tooltip: 'StatBar/SendStatCell/SendTimesLabel：今日可赠 N 次' })
    sendTimesLabel: Label = null!;

    @property({ type: Label, tooltip: 'StatBar/RemoveCountPill/RemoveCountLabel：已选择 N 人' })
    removeCountLabel: Label = null!;

    @property({ type: Node, tooltip: 'StatBar：好友数 + 今日可赠 + 管理（页签 0）' })
    statBar: Node = null!;

    @property({ type: Node, tooltip: 'StatBar/SendStatCell：今日可赠分区' })
    sendStatCell: Node = null!;

    @property({ type: Node, tooltip: 'StatBar/Sep：好友数与右侧分区之间的分隔线' })
    statSep: Node = null!;

    @property({ type: Node, tooltip: 'BlackStatBar：黑名单统计条（页签 2）' })
    blackStatBar: Node = null!;

    @property({ type: Node, tooltip: 'TagRow：推荐好友标题行（页签 1）' })
    tagRow: Node = null!;

    @property({ type: Label, tooltip: 'TagRow/TagTitle：推荐好友' })
    tagTitleLabel: Label = null!;

    @property({ type: Label, tooltip: 'TagRow/TagCount：人数' })
    tagCountLabel: Label = null!;

    @property({ type: Node, tooltip: 'StatBar/RemoveCountPill：删除模式「已选择 N 人」' })
    removeCountPill: Node = null!;

    private repo: IFriendRepository = friendRepository;

    private snapshot: IFriendSnapshot | null = null;

    private tab: FriendTab = FriendTab.List;

    private deleteMode = false;

    private readonly checked = new Set<string>();

    private rows: IFriendRowView[] = [];

    private busy = false;

    private revision = 0;

    private tabFrames: {
        readonly on: SpriteFrame | null;
        readonly off: SpriteFrame | null;
    } | null = null;

    private rowArt: IFriendRowArt | null = null;

    private applyListRedDot: RedDot | null = null;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        EventMgr.instance.on(FriendRowEvent.Action, this.onRowAction, this);
        EventMgr.instance.on(FriendRowEvent.Chat, this.onRowChat, this);
        EventMgr.instance.on(FriendRowEvent.Check, this.onRowCheck, this);
        EventMgr.instance.on(FriendRowEvent.Remove, this.onRowRemove, this);

        const tabs = this.tabButtons;
        for (let index = 0; index < tabs.length; index++) {
            tabs[index].bind(index, (clicked) => void this.onTabClick(clicked));
        }

        this.batchRemoveButton.on(Button.EventType.CLICK, this.onBatchRemoveClick, this);
        this.sendOneKeyButton.on(Button.EventType.CLICK, this.onSendOneKeyClick, this);
        this.getEndButton.on(Button.EventType.CLICK, this.onGetEndClick, this);
        this.removeOneKeyButton.on(Button.EventType.CLICK, this.onRemoveOneKeyClick, this);
        this.refreshButton.on(Button.EventType.CLICK, this.onRefreshClick, this);
        this.applyListButton.on(Button.EventType.CLICK, this.onApplyListClick, this);
        this.searchButton.on(Button.EventType.CLICK, this.onSearchClick, this);

        this.applyListRedDot = this.node.getChildByName('ApplyRedDot')?.getComponent(RedDot) ?? null;

        this.rowList.spacing = ROW_SPACING;
        this.rowList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.rowList.onItemClickFn = (_node, index) => void this.onRowClick(index);
        const content = this.rowList.content;
        if (content) {
            content.on(Node.EventType.TRANSFORM_CHANGED, this.updateScrollThumb, this);
            content.on(Node.EventType.SIZE_CHANGED, this.updateScrollThumb, this);
        }
    }

    onDestroy(): void {
        const content = this.rowList.content;
        if (content) {
            content.off(Node.EventType.TRANSFORM_CHANGED, this.updateScrollThumb, this);
            content.off(Node.EventType.SIZE_CHANGED, this.updateScrollThumb, this);
        }
        EventMgr.instance.offTarget(this);
        super.onDestroy();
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

        this.presentTabs(snapshot);

        this.statBar.active = layout.showFriendCount;
        this.batchRemoveButton.active = layout.showBatchRemove;
        this.batchRemoveLabel.string = layout.batchRemoveText;

        this.sendStatCell.active = layout.showSendTimes;
        this.statSep.active = layout.showFriendCount;
        this.removeCountPill.active = layout.showRemoveCount;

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
        this.searchField.active = layout.showSearch;

        this.friendCountLabel.string = layout.friendCountText;
        this.friendCountLabel.node.active = layout.showFriendCount;
        this.blackCountLabel.string = layout.blackCountText;
        this.blackCountLabel.node.active = layout.showBlackCount;
        this.sendTimesLabel.string = layout.sendTimesText;
        this.sendTimesLabel.node.active = layout.showSendTimes;
        this.removeCountLabel.string = layout.removeCountText;
        this.removeCountLabel.node.active = layout.showRemoveCount;

        this.blackStatBar.active = layout.showBlackCount;

        this.tagRow.active = layout.showTagRow;
        this.tagTitleLabel.string = FRIEND_TEXTS.tags.add;
        this.tagCountLabel.string = formatText(FRIEND_TEXTS.templates.tagCount, snapshot.suggestRows.length);

        this.applyListGeometry();
        this.presentRows(snapshot);
    }

    private applyListGeometry(): void {
        const add = this.tab === FriendTab.Add;
        const black = this.tab === FriendTab.Black;
        const bgHeight = add ? LIST_BG_ADD_HEIGHT : black ? LIST_BG_BLACK_HEIGHT : LIST_BG_LIST_HEIGHT;
        const bgY = add ? LIST_BG_ADD_Y : black ? LIST_BG_BLACK_Y : LIST_BG_LIST_Y;
        const viewWidth = add ? LIST_VIEW_WIDTH : LIST_VIEW_WIDTH_SCROLL;
        const viewX = add ? 0 : LIST_VIEW_X_SCROLL;
        const viewHeight = add ? LIST_VIEW_ADD_HEIGHT : black ? LIST_VIEW_BLACK_HEIGHT : LIST_VIEW_LIST_HEIGHT;
        const viewY = add ? LIST_VIEW_ADD_Y : black ? LIST_VIEW_BLACK_Y : LIST_VIEW_LIST_Y;

        const bgTransform = this.listBackground.node.getComponent(UITransform);
        if (bgTransform) bgTransform.setContentSize(LIST_BG_WIDTH, bgHeight);
        this.listBackground.node.setPosition(0, bgY, 0);

        const viewTransform = this.rowList.node.getComponent(UITransform);
        if (viewTransform) viewTransform.setContentSize(viewWidth, viewHeight);
        this.rowList.node.setPosition(viewX, viewY, 0);
        this.rowList.refreshViewportSize();
        this.applyScrollBar(add, black);
    }

    private applyScrollBar(add: boolean, black: boolean): void {
        this.scrollBar.active = !add;
        if (add) return;

        const trackHeight = black ? SCROLL_BLACK_TRACK_HEIGHT : SCROLL_LIST_TRACK_HEIGHT;
        const barY = black ? SCROLL_BLACK_Y : SCROLL_LIST_Y;
        this.scrollBar.setPosition(SCROLL_BAR_X, barY, 0);

        const barTransform = this.scrollBar.getComponent(UITransform);
        if (barTransform) barTransform.setContentSize(SCROLL_TRACK_WIDTH, trackHeight);
        const trackTransform = this.scrollTrack.node.getComponent(UITransform);
        if (trackTransform) trackTransform.setContentSize(SCROLL_TRACK_WIDTH, trackHeight);
        this.updateScrollThumb();
    }

    private updateScrollThumb(): void {
        if (!this.scrollBar.active) return;
        const content = this.rowList.content;
        if (!content) return;

        const viewportHeight = this.rowList.node.getComponent(UITransform).height;
        const contentHeight = content.getComponent(UITransform).height;
        const trackHeight = this.scrollTrack.node.getComponent(UITransform).height - SCROLL_THUMB_INSET * 2;
        const range = Math.max(0, contentHeight - viewportHeight);
        const progress = range > 0 ? Math.min(1, Math.max(0, content.position.y / range)) : 0;
        const ratio = contentHeight > 0 ? Math.min(1, viewportHeight / contentHeight) : 1;
        const thumbHeight = Math.min(trackHeight, Math.max(SCROLL_THUMB_MIN_HEIGHT, trackHeight * ratio));

        this.scrollThumb.node.getComponent(UITransform).setContentSize(SCROLL_THUMB_WIDTH, thumbHeight);
        this.scrollThumb.node.setPosition(0, (trackHeight - thumbHeight) * (0.5 - progress), 0);
    }

    private presentTabs(snapshot: IFriendSnapshot): void {
        const tabs = this.tabButtons;
        const frames = this.tabFrames;
        const applyCount = snapshot.applyRows.length;
        const badge = applyCount > 0 ? (applyCount > 99 ? '99+' : String(applyCount)) : '';
        for (let index = 0; index < tabs.length; index++) {
            const def = FRIEND_TAB_KEYS[index];
            if (!def) {
                tabs[index].node.active = false;
                continue;
            }
            tabs[index].node.active = true;
            tabs[index].render(
                FRIEND_TEXTS.tabLabels[index],
                index === this.tab,
                frames?.off ?? null,
                frames?.on ?? null,
                index === FriendTab.Add && this.tab !== FriendTab.Add ? badge : '',
            );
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
        for (let index = 0; index < data.length; index++) {
            const row = data[index];
            views.push(buildFriendRowView(this.tab, row, FRIEND_ROW_TEXTS, {
                nowMs: snapshot.now,
                deleteMode: this.deleteMode,
                checked: this.checked.has(row.id),
                applied: snapshot.appliedIds.has(row.id),
                leftSendTimes: snapshot.leftSendTimes,
                leftGetTimes: snapshot.leftGetTimes,
                chatAvailable: FRIEND_CHAT_AVAILABLE,
            }));
        }
        this.rows = views;

        this.rowList.refreshList(views);
        this.rowList.scrollToTop(false);
        this.updateScrollThumb();
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(FriendRow);

        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view, this.rowArt, this.tab);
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
        const row = this.snapshot?.friendRows.find((item) => item.id === id);
        if (!row) return;
        if (row.todayReceive && !row.todayTake) {
            const leftGet = this.snapshot?.leftGetTimes ?? 0;
            if (leftGet <= 0) {
                FW.showTip(FRIEND_TEXTS.tips.getMax);
                return;
            }
            await this.runRequest(() => this.repo.getEnd(id, this), FRIEND_TEXTS.tips.getOk);
            return;
        }
        const left = this.snapshot?.leftSendTimes ?? 0;
        if (!canSendMore(left)) {
            FW.showTip(FRIEND_TEXTS.tips.sendMax);
            return;
        }
        await this.runRequest(() => this.repo.sendEnd(id, this), FRIEND_TEXTS.tips.sendOk);
    }

    private async onRowChat(id: string): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || !snapshot.friendRows.some((row) => row.id === id)) {
            FW.showTip(FRIEND_TEXTS.tips.notFriend);
            return;
        }
        await ChatPage.open({ userData: { channel: ChatChannel.Private, roleId: id } });
    }

    private async onRowClick(index: number): Promise<void> {
        if (this.busy || this.deleteMode) return;
        const view = this.rows[index];
        if (!view || !view.id) return;
        await PlayerInfoOtherPage.open({
            userData: { roleId: view.id, serverId: view.serverId },
        });
    }

    private async onRowRemove(id: string): Promise<void> {
        if (this.tab !== FriendTab.List || !this.deleteMode) return;
        await this.runRequest(
            () => this.repo.remove([id], this),
            FRIEND_TEXTS.tips.deleteOk,
            () => {
                this.checked.delete(id);
            },
        );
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
        const index = this.rows.findIndex((view) => view.id === id);
        if (!snapshot || index < 0) return;
        const row = snapshot.friendRows.find((item) => item.id === id);
        if (!row) return;

        const view = buildFriendRowView(this.tab, row, FRIEND_ROW_TEXTS, {
            nowMs: snapshot.now,
            deleteMode: this.deleteMode,
            checked: this.checked.has(id),
            applied: snapshot.appliedIds.has(id),
            leftSendTimes: snapshot.leftSendTimes,
            leftGetTimes: snapshot.leftGetTimes,
            chatAvailable: FRIEND_CHAT_AVAILABLE,
        });
        this.rows[index] = view;

        const node = this.rowList.getItemByIndex(index);
        if (!node) return;
        const item = node.getComponent(FriendRow);
        item.render(view, this.rowArt, this.tab);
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
            const [on, off] = await Promise.all([
                loadArt(FRIEND_ART.tabOn, FRIEND_ART.tabRoot),
                loadArt(FRIEND_ART.tabOff, FRIEND_ART.tabRoot),
            ]);
            this.tabFrames = { on, off };
        }
        if (!this.rowArt) {
            const [actionGreen, actionYellow, actionTan, frameBlue, frameRed, frameGreen, frameMuted, dotOnline, dotOffline] = await Promise.all([
                loadArt(FRIEND_ART.btnGreenPrimary, FRIEND_ART.primaryRoot),
                loadArt(FRIEND_ART.btnYellowPrimary, FRIEND_ART.primaryRoot),
                loadArt(FRIEND_ART.btnTanSecondary, FRIEND_ART.primaryRoot),
                loadArt(FRIEND_ART.frameBlue, FRIEND_ART.frameRoot),
                loadArt(FRIEND_ART.frameRed, FRIEND_ART.frameRoot),
                loadArt(FRIEND_ART.frameGreen, FRIEND_ART.frameRoot),
                loadArt(FRIEND_ART.frameMuted, FRIEND_ART.frameMutedRoot),
                loadArt(FRIEND_ART.dotOnline, FRIEND_ART.badgeRoot),
                loadArt(FRIEND_ART.dotOffline, FRIEND_ART.badgeRoot),
            ]);
            this.rowArt = { actionGreen, actionYellow, actionTan, frameBlue, frameRed, frameGreen, frameMuted, dotOnline, dotOffline };
        }
    }

    private get tabButtons(): FriendTabButton[] {
        return this.tabBar.getComponentsInChildren(FriendTabButton)
            .sort((a, b) => a.node.position.x - b.node.position.x);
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
