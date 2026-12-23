import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteAtlas, SpriteFrame, UITransform } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupManager } from '../../framework/ui/PopupManager';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { CHAT_ART_ROOT } from '../ArtPaths';
import {
    CHAT_ART,
    emojiArtName,
    emojiRichSrc,
} from './ChatArt';
import { ChatAtRow } from './ChatAtRow';
import { ChatBubble, type IChatBubbleMeta } from './ChatBubble';
import { ChatEmojiItem } from './ChatEmojiItem';
import { ChatPrivateHead } from './ChatPrivateHead';
import { ChatRecruitRow } from './ChatRecruitRow';
import { chatRepository, type IChatRepository, type IChatSnapshot, type IRecruitView } from './ChatRepository';
import {
    atTag,
    canSpeak,
    ChatChannel,
    CHAT_DEFAULT_CHANNEL,
    CHAT_THEATER_HEAD_ID,
    channelsFor,
    chatBubbleRowHeight,
    EMOJI_COUNT,
    emojiTags,
    formatChatTime,
    IChatMessage,
    IChatRole,
    isPrivateChannel,
    isReadonlyChannel,
    isSelfMessage,
    isSelfRecruit,
    isSystemRoleId,
    needsAtButton,
    normalizeFriends,
    parseRichText,
    previewText,
    serverLabelOf,
    unreadCountOf,
} from './ChatTable';
import { CHAT_TEXTS, channelTitle, formatText } from './ChatTexts';
import { FriendTabButton } from '../friend/FriendTabButton';
import { FriendPage } from '../friend/FriendPage';
import { friendRepository } from '../friend/FriendRepository';
import { PlayerInfoOtherPage } from '../playerinfo/PlayerInfoOtherPage';
import { NetRequestStatus } from '../net/RequestGuard';
import { RallyRecruitJoinStatus, submitRallyRecruitJoin } from '../rally/application/RallyRecruitJoin';

const { ccclass, property } = _decorator;

const PRIVATE_PREFETCH_LIMIT = 20;
const MENU_LIMIT_X = 185;
const MENU_MIN_Y = -240;
const MENU_MAX_Y = 176;

interface IPrivateSummary {
    readonly lastMsg: string;
    readonly timeText: string;
    readonly unread: number;
}

interface IPlayerTarget {
    readonly roleId: string;
    readonly serverId: number;
}

@ccclass('ChatPage')
export class ChatPage extends PopupBase {
    static prefabPath = 'ui/Chat/Chat';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabBar：频道页签（横向滚动）' })
    tabList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：公共频道消息（页签 1/2/4）' })
    rowList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'ApplyList：招募列表（页签 0）' })
    applyList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'PrivateList：私聊消息（会话态）' })
    privateList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'HeadList：私聊联系人（列表态）' })
    headList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'EmojiPopup/EmojiList：44 格表情' })
    emojiList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'AtPopup/RoleList：好友列表（艾特用）' })
    roleList: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'Empty：「暂无聊天」（数据=空）' })
    emptyLabel: Label = null!;

    @property({ type: Node, tooltip: 'SilentLabel：「该频道不可发言」' })
    silentLabel: Node = null!;

    @property({ type: Node, tooltip: 'InputBar：输入条（公开可发言频道）' })
    inputBar: Node = null!;

    @property({ type: EditBox, tooltip: 'InputBar/Input：公共频道输入框' })
    inputBox: EditBox = null!;

    @property({ type: Node, tooltip: 'InputBar/EmojiBtn：表情' })
    emojiButton: Node = null!;

    @property({ type: Node, tooltip: 'InputBar/SendBtn：发送' })
    sendButton: Node = null!;

    @property({ type: Node, tooltip: 'InputBar/AtBtn：艾特' })
    atButton: Node = null!;

    @property({ type: Node, tooltip: 'PrivateInputBar：私聊会话输入条' })
    privateInputBar: Node = null!;

    @property({ type: EditBox, tooltip: 'PrivateInputBar/Input：私聊输入框' })
    privateInputBox: EditBox = null!;

    @property({ type: Node, tooltip: 'PrivateInputBar/EmojiBtn：表情（私聊）' })
    privateEmojiButton: Node = null!;

    @property({ type: Node, tooltip: 'PrivateInputBar/SendBtn：发送（私聊）' })
    privateSendButton: Node = null!;

    @property({ type: Node, tooltip: 'PrivateFindBar：私聊列表底部找好友输入条' })
    privateFindBar: Node = null!;

    @property({ type: Node, tooltip: 'PrivateFindBar/FindBtn：找好友' })
    privateFindButton: Node = null!;

    @property({ type: Node, tooltip: 'PrivateBackBtn：私聊会话返回联系人' })
    privateBackButton: Node = null!;

    @property({ type: Node, tooltip: 'PlayerMenu：玩家操作气泡菜单' })
    playerMenu: Node = null!;

    @property({ type: Node, tooltip: 'PlayerMenu/PrivateBtn：私聊' })
    playerPrivateButton: Node = null!;

    @property({ type: Node, tooltip: 'PlayerMenu/AddFriendBtn：加好友' })
    playerAddFriendButton: Node = null!;

    @property({ type: Node, tooltip: 'PlayerMenu/ProfileBtn：查看资料' })
    playerProfileButton: Node = null!;

    @property({ type: Node, tooltip: 'Mask：点空白关掉表情 / 艾特 / 玩家菜单' })
    maskButton: Node = null!;

    @property({ type: Node, tooltip: 'EmojiPopup：表情弹窗' })
    emojiPopup: Node = null!;

    @property({ type: Node, tooltip: 'AtPopup：艾特弹窗' })
    atPopup: Node = null!;

    @property({ type: UITransform, tooltip: '消息列表滚动轨道' })
    messageScrollTrack: UITransform = null!;

    @property({ type: UITransform, tooltip: '消息列表滚动滑块' })
    messageScrollThumb: UITransform = null!;

    @property({ type: UITransform, tooltip: '表情列表滚动轨道' })
    emojiScrollTrack: UITransform = null!;

    @property({ type: UITransform, tooltip: '表情列表滚动滑块' })
    emojiScrollThumb: UITransform = null!;

    private repo: IChatRepository = chatRepository;

    private snapshot: IChatSnapshot | null = null;

    private channel: ChatChannel = CHAT_DEFAULT_CHANNEL;

    private privateRoleId = '';

    private privateChatting = false;

    private privateSummaries = new Map<string, IPrivateSummary>();

    private prefetchTried = new Set<string>();

    private prefetchRevision = 0;

    private playerTarget: IPlayerTarget | null = null;

    private channels: ChatChannel[] = [];

    private messageRows: readonly IChatMessage[] = [];
    private recruitRows: readonly IRecruitView[] = [];
    private privateRows: readonly IChatMessage[] = [];

    private readonly measuredBubbleHeights = new WeakMap<IChatMessage, number>();
    private headRows: readonly IChatRole[] = [];
    private atRows: readonly IChatRole[] = [];

    private busy = false;

    private recruitJoining = false;

    private playerApplying = false;

    private revision = 0;

    private presentedKey = '';

    private tabFrames: { readonly on: SpriteFrame | null; readonly off: SpriteFrame | null } | null = null;

    private frameFrames: {
        readonly blue: SpriteFrame | null;
        readonly red: SpriteFrame | null;
        readonly green: SpriteFrame | null;
    } | null = null;

    private dotFrames: {
        readonly online: SpriteFrame | null;
        readonly offline: SpriteFrame | null;
    } | null = null;

    private emojiButtonFrames: {
        readonly off: SpriteFrame | null;
        readonly on: SpriteFrame | null;
    } | null = null;

    private emojiFrames: (SpriteFrame | null)[] = [];

    private emojiAtlas: SpriteAtlas | null = null;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.bind(this.maskButton, this.onMaskClick);
        this.bind(this.atButton, this.onAtClick);
        this.bind(this.emojiButton, this.onEmojiClick);
        this.bind(this.privateEmojiButton, this.onEmojiClick);
        this.bind(this.sendButton, () => void this.onSendClick());
        this.bind(this.privateSendButton, () => void this.onSendClick());
        this.bind(this.privateFindButton, this.onFindFriendClick);
        this.bind(this.privateBackButton, () => void this.onPrivateBackClick());
        this.bind(this.playerPrivateButton, () => void this.onPlayerPrivateClick());
        this.bind(this.playerAddFriendButton, () => void this.onPlayerAddFriendClick());
        this.bind(this.playerProfileButton, this.onPlayerProfileClick);

        this.tabList.useDynamicSize = true;
        this.tabList.getItemHeightFn = () => this.tabItemWidth();
        this.tabList.getItemTypeIndexFn = () => 0;
        this.rowList.useDynamicSize = true;
        this.rowList.getItemTypeIndexFn = () => 0;
        this.rowList.getItemHeightFn = (index: number) => this.bubbleRowHeight(this.messageRows[index]);
        this.privateList.useDynamicSize = true;
        this.privateList.getItemTypeIndexFn = () => 0;
        this.privateList.getItemHeightFn = (index: number) => this.bubbleRowHeight(this.privateRows[index]);

        this.tabList.renderItemFn = (node, index) => this.renderTabNode(node, index);
        this.rowList.renderItemFn = (node, index) => this.renderMessageNode(node, index);
        this.applyList.renderItemFn = (node, index) => this.renderRecruitNode(node, index);
        this.privateList.renderItemFn = (node, index) => this.renderPrivateNode(node, index);
        this.headList.renderItemFn = (node, index) => this.renderHeadNode(node, index);
        this.emojiList.renderItemFn = (node, index) => this.renderEmojiNode(node, index);
        this.roleList.renderItemFn = (node, index) => this.renderAtNode(node, index);
    }

    protected async onOpen(userData?: any): Promise<void> {
        this.busy = false;
        this.recruitJoining = false;
        this.playerApplying = false;
        this.revision += 1;
        this.prefetchRevision += 1;

        const channel = Number(userData?.channel);
        this.channel = Number.isInteger(channel) && channel >= 0 && channel <= ChatChannel.Union
            ? (channel as ChatChannel)
            : CHAT_DEFAULT_CHANNEL;
        this.privateRoleId = isPrivateChannel(this.channel) ? String(userData?.roleId ?? '') : '';
        this.privateChatting = isPrivateChannel(this.channel) && this.privateRoleId !== '';
        this.privateSummaries = new Map();
        this.prefetchTried = new Set();
        this.playerTarget = null;
        this.presentedKey = '';

        this.closeSubPopup();
        this.repo.listen(this, () => void this.onBroadcast());
        await this.reload();
    }

    protected onClose(): void {
        this.prefetchRevision += 1;
        this.repo.unlisten(this);
        this.repo.saveRead();
    }

    onDestroy(): void {
        this.prefetchRevision += 1;
        this.repo.unlisten(this);
        if (this.emojiAtlas) this.emojiAtlas.destroy();
        this.emojiAtlas = null;
        super.onDestroy();
    }

    protected lateUpdate(): void {
        const list = this.privateList.node.active ? this.privateList : this.rowList;
        this.updateScrollIndicator(list, this.messageScrollTrack, this.messageScrollThumb);
        this.updateScrollIndicator(this.emojiList, this.emojiScrollTrack, this.emojiScrollThumb);
    }

    private updateScrollIndicator(list: VirtualScrollView, track: UITransform, thumb: UITransform): void {
        const content = list.content;
        const visible = list.node.activeInHierarchy && content !== null;
        track.node.active = visible;
        if (!visible || !content) return;

        const viewportHeight = list.node.getComponent(UITransform).height;
        const contentHeight = Math.max(viewportHeight, content.getComponent(UITransform).height);
        const range = contentHeight - viewportHeight;
        const thumbHeight = Math.max(24, track.height * viewportHeight / contentHeight);
        const progress = range > 0 ? Math.min(1, Math.max(0, content.position.y / range)) : 0;
        thumb.height = thumbHeight;
        thumb.node.setPosition(0, (track.height - thumbHeight) * (0.5 - progress), 0);
    }

    setRepository(repository: IChatRepository): void {
        this.repo = repository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;

        let snapshot = await this.repo.load(this.channel, this.privateRoleId);
        if (!this.alive || revision !== this.revision) return;

        if (this.shouldInitChannel(snapshot)) {
            const id = isPrivateChannel(this.channel) ? Number(snapshot.selectedRoleId || 0) : 0;
            const result = await this.repo.initChannel(this.channel, id, 1, this);
            if (!this.alive || revision !== this.revision) return;
            if (result === NetRequestStatus.Offline) FW.showTip(CHAT_TEXTS.offline);
            snapshot = await this.repo.load(this.channel, this.privateRoleId);
            if (!this.alive || revision !== this.revision) return;
        }

        if (this.channel === ChatChannel.Recruit && !this.repo.isRecruitsFetched()) {
            const result = await this.repo.initRecruits(this);
            if (!this.alive || revision !== this.revision) return;
            if (result === NetRequestStatus.Offline) FW.showTip(CHAT_TEXTS.offline);
            snapshot = await this.repo.load(this.channel, this.privateRoleId);
            if (!this.alive || revision !== this.revision) return;
        }

        this.privateRoleId = snapshot.selectedRoleId;
        this.snapshot = snapshot;

        if (isPrivateChannel(this.channel) && this.privateChatting && this.privateRoleId) {
            this.repo.markRead(this.privateRoleId);
        }
        this.privateSummaries = this.buildPrivateSummaries(snapshot);

        await this.loadStaticFrames();
        if (!this.alive || revision !== this.revision) return;

        this.present();
    }

    private shouldInitChannel(snapshot: IChatSnapshot): boolean {
        if (isPrivateChannel(this.channel)) {
            if (!this.privateChatting) return false;
            const id = Number(snapshot.selectedRoleId || 0);
            if (id <= 0) return false;
            return !this.repo.isInited(this.channel, id);
        }
        return !this.repo.isInited(this.channel, 0);
    }

    private buildPrivateSummaries(snapshot: IChatSnapshot): Map<string, IPrivateSummary> {
        const summaries = new Map<string, IPrivateSummary>();
        for (const head of snapshot.heads) {
            const id = Number(head.roleId);
            const list = Number.isFinite(id) && id > 0 ? this.repo.messagesOf(ChatChannel.Private, id) : [];
            const last = list.length > 0 ? list[list.length - 1] : null;
            const readTime = this.repo.readTimeOf(head.roleId);
            summaries.set(head.roleId, {
                lastMsg: last ? previewText(last.content) : '',
                timeText: last ? formatChatTime(last.sendTime) : '',
                unread: unreadCountOf(list, readTime, snapshot.selfId),
            });
        }
        return summaries;
    }

    private startPrivatePrefetch(snapshot: IChatSnapshot): void {
        if (!isPrivateChannel(this.channel) || this.privateChatting) return;
        const pending: IChatRole[] = [];
        for (const head of snapshot.heads) {
            const id = Number(head.roleId);
            if (!Number.isFinite(id) || id <= 0) continue;
            if (this.repo.isInited(ChatChannel.Private, id)) continue;
            if (this.prefetchTried.has(head.roleId)) continue;
            pending.push(head);
        }
        const budget = PRIVATE_PREFETCH_LIMIT - this.prefetchTried.size;
        if (pending.length === 0 || budget <= 0) return;

        const generation = ++this.prefetchRevision;
        const targets = pending.slice(0, budget);
        void this.runPrivatePrefetch(targets, generation);
    }

    private async runPrivatePrefetch(targets: readonly IChatRole[], generation: number): Promise<void> {
        let fetched = 0;
        for (const head of targets) {
            if (!this.alive || generation !== this.prefetchRevision) return;
            if (this.channel !== ChatChannel.Private || this.privateChatting) return;
            const id = Number(head.roleId);
            this.prefetchTried.add(head.roleId);
            const result = await this.repo.initChannel(ChatChannel.Private, id, 1, this);
            if (!this.alive || generation !== this.prefetchRevision) return;
            if (result === NetRequestStatus.Ok) fetched += 1;
        }
        if (fetched === 0) return;
        if (!this.alive || generation !== this.prefetchRevision) return;
        if (this.channel !== ChatChannel.Private || this.privateChatting) return;
        await this.reload();
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const mode = this.privateChatting ? 'c' : 'l';
        const key = isPrivateChannel(this.channel)
            ? `${this.channel}_${mode}_${this.privateRoleId}`
            : String(this.channel);
        if (this.presentedKey !== key) {
            this.presentedKey = key;
            this.inputBox.string = '';
            this.privateInputBox.string = '';
        }
        this.presentTabs(snapshot);
        this.presentChannel(snapshot);
        this.presentBodies(snapshot);
        if (isPrivateChannel(this.channel) && !this.privateChatting) this.startPrivatePrefetch(snapshot);
    }

    private presentChannel(snapshot: IChatSnapshot): void {
        const channel = this.channel;
        const hasData = this.hasDataOf(snapshot);

        this.emptyLabel.string = CHAT_TEXTS.empty;
        this.emptyLabel.node.active = !hasData && (!isPrivateChannel(channel) || this.privateChatting || snapshot.heads.length === 0);
        this.silentLabel.active = isReadonlyChannel(channel);

        const publicInput = canSpeak(channel) && !isPrivateChannel(channel);
        this.inputBar.active = publicInput;
        this.atButton.active = publicInput && needsAtButton(channel);
        this.inputBox.placeholder = CHAT_TEXTS.inputPrompt;

        const privateChannel = isPrivateChannel(channel);
        const privateConversation = privateChannel && this.privateChatting && this.privateRoleId !== '';
        const privateListMode = privateChannel && !this.privateChatting;
        this.privateInputBar.active = privateConversation;
        this.privateInputBox.placeholder = CHAT_TEXTS.inputPrompt;
        this.privateFindBar.active = privateListMode;
        this.privateBackButton.active = privateConversation;
        this.applyEmojiButtonArt();
    }

    private hasDataOf(snapshot: IChatSnapshot): boolean {
        if (this.channel === ChatChannel.Recruit) return snapshot.recruits.length > 0;
        if (isPrivateChannel(this.channel)) {
            if (!this.privateChatting) return snapshot.heads.length > 0;
            return this.privateRoleId !== '' && snapshot.page.list.length > 0;
        }
        return snapshot.page.list.length > 0;
    }

    private presentTabs(snapshot: IChatSnapshot): void {
        const channels = channelsFor(snapshot.joinedUnion);
        this.channels = channels;
        const titles = channels.map((channel) => channelTitle(channel));
        this.tabList.refreshList(0);
        this.tabList.refreshList(titles);
    }

    private tabItemWidth(): number {
        const count = Math.max(1, this.channels.length);
        return Math.min(126, Math.floor((540 - 12 * (count - 1)) / count));
    }

    private presentBodies(snapshot: IChatSnapshot): void {
        const channel = this.channel;
        const hasData = this.hasDataOf(snapshot);

        const showMessages = hasData
            && (channel === ChatChannel.Theater || channel === ChatChannel.World || channel === ChatChannel.Union);
        this.rowList.node.active = showMessages;
        if (showMessages) {
            this.messageRows = snapshot.page.list;
            this.refreshBubbleList(this.rowList, this.messageRows as IChatMessage[]);
            this.rowList.scrollToBottom(false);
        }

        const showApply = hasData && channel === ChatChannel.Recruit;
        this.applyList.node.active = showApply;
        if (showApply) {
            this.recruitRows = snapshot.recruits;
            this.applyList.refreshList(this.recruitRows as IRecruitView[]);
            this.applyList.scrollToTop(false);
        }

        const isPrivate = isPrivateChannel(channel);
        const showPrivateChat = isPrivate && this.privateChatting && hasData;
        const showHeads = isPrivate && !this.privateChatting && snapshot.heads.length > 0;
        this.privateList.node.active = showPrivateChat;
        this.headList.node.active = showHeads;
        if (showPrivateChat) {
            this.privateRows = snapshot.page.list;
            this.refreshBubbleList(this.privateList, this.privateRows as IChatMessage[]);
            this.privateList.scrollToBottom(false);
        } else {
            this.privateRows = [];
        }
        if (showHeads) {
            this.headRows = snapshot.heads;
            this.headList.refreshList(this.headRows as IChatRole[]);
            this.headList.scrollToTop(false);
        } else {
            this.headRows = [];
        }
    }

    private refreshBubbleList(view: VirtualScrollView, rows: readonly IChatMessage[]): void {
        view.refreshList(0);
        view.refreshList(rows as IChatMessage[]);
    }

    private bubbleRowHeight(message: IChatMessage | undefined): number {
        if (!message) return chatBubbleRowHeight('');
        return this.measuredBubbleHeights.get(message) ?? chatBubbleRowHeight(message.content);
    }

    private renderTabNode(node: Node, index: number): void {
        const button = node.getComponent(FriendTabButton);
        const channel = this.channels[index];
        if (!button || channel === undefined) {
            node.active = false;
            return;
        }
        node.active = true;
        const width = this.tabItemWidth();
        const nodeUi = node.getComponent(UITransform);
        if (nodeUi) nodeUi.setContentSize(width, 64);
        button.bind(index, (clicked) => void this.onTabClick(clicked));
        button.render(
            channelTitle(channel),
            channel === this.channel,
            this.tabFrames?.off ?? null,
            this.tabFrames?.on ?? null,
            this.tabBadgeText(channel),
        );
        const labelUi = button.label?.node?.getComponent(UITransform);
        if (labelUi) labelUi.setContentSize(Math.max(40, width - 12), 40);
        if (button.badgeRoot) button.badgeRoot.setPosition(width / 2 - 12, 16, button.badgeRoot.position.z);
    }

    private tabBadgeText(channel: ChatChannel): string {
        if (channel !== ChatChannel.Private) return '';
        let total = 0;
        for (const summary of this.privateSummaries.values()) total += summary.unread;
        if (total <= 0) return '';
        return total > 99 ? '99+' : String(total);
    }

    private renderMessageNode(node: Node, index: number): void {
        const bubble = node.getComponent(ChatBubble);
        const message = this.messageRows[index];
        if (!bubble || !message) {
            if (bubble) bubble.hide();
            return;
        }
        node.active = true;
        const isSelf = isSelfMessage(message, this.selfId);
        const speaker = message.speaker;
        const avatarId = speaker.img || (this.channel === ChatChannel.Theater ? CHAT_THEATER_HEAD_ID : '');
        const meta: IChatBubbleMeta = {
            roleId: speaker.roleId,
            serverId: speaker.selectServerId || speaker.serverId,
            serverText: this.channel === ChatChannel.Theater ? serverLabelOf(speaker.selectServerId || speaker.serverId) : '',
            level: speaker.level,
            timeText: formatChatTime(message.sendTime),
            frame: this.frameFor(isSelf, speaker.roleId),
            emojiAtlas: this.emojiAtlas,
        };
        bubble.onPlayer = (roleId, serverId, anchor) => this.openPlayerMenu(roleId, serverId, anchor);
        const height = bubble.render(isSelf, isSelf ? CHAT_TEXTS.self : speaker.name,
            parseRichText(message.content, emojiRichSrc), avatarId, meta);
        this.measuredBubbleHeights.set(message, height);
    }

    private renderPrivateNode(node: Node, index: number): void {
        const bubble = node.getComponent(ChatBubble);
        const message = this.privateRows[index];
        if (!bubble || !message) {
            if (bubble) bubble.hide();
            return;
        }
        node.active = true;
        const isSelf = isSelfMessage(message, this.selfId);
        const speaker = message.speaker;
        const meta: IChatBubbleMeta = {
            roleId: speaker.roleId,
            serverId: speaker.selectServerId || speaker.serverId,
            serverText: '',
            level: speaker.level,
            timeText: formatChatTime(message.sendTime),
            frame: this.frameFor(isSelf, speaker.roleId),
            emojiAtlas: this.emojiAtlas,
        };
        bubble.onPlayer = (roleId, serverId, anchor) => this.openPlayerMenu(roleId, serverId, anchor);
        const height = bubble.render(isSelf, isSelf ? CHAT_TEXTS.self : speaker.name,
            parseRichText(message.content, emojiRichSrc), speaker.img, meta);
        this.measuredBubbleHeights.set(message, height);
    }

    private renderRecruitNode(node: Node, index: number): void {
        const row = node.getComponent(ChatRecruitRow);
        const view = this.recruitRows[index];
        if (!row || !view) {
            if (row) row.hide();
            return;
        }
        node.active = true;
        row.onJoin = () => this.onRecruitJoin(index);
        row.onHead = () => this.openPlayerMenu(view.roleId, view.selectServerId || view.serverId, row.headNode);
        const isSelf = isSelfRecruit(view, this.selfId);
        row.render({
            name: view.name,
            stageName: view.stageName,
            powerText: formatText(CHAT_TEXTS.powerTemplate, view.power),
            avatarId: view.img,
            isSelf,
            buttonText: isSelf ? CHAT_TEXTS.published : CHAT_TEXTS.joinTeam,
            tagText: CHAT_TEXTS.recruitTag,
            timeText: formatChatTime(view.sendTime),
            level: view.level,
            frame: this.frameFor(isSelf, view.roleId),
        });
    }

    private renderHeadNode(node: Node, index: number): void {
        const row = node.getComponent(ChatPrivateHead);
        const view = this.headRows[index];
        if (!row || !view) {
            if (row) row.hide();
            return;
        }
        node.active = true;
        row.onSelect = () => void this.onHeadSelect(index);
        const summary = this.privateSummaries.get(view.roleId) ?? { lastMsg: '', timeText: '', unread: 0 };
        row.render({
            name: view.name,
            avatarId: view.img,
            level: view.level,
            timeText: summary.timeText,
            lastMsg: summary.lastMsg,
            online: view.lastOfflineTime <= 0,
            unread: summary.unread,
            frame: this.frameFor(false, view.roleId),
            onlineFrame: this.dotFrames?.online ?? null,
            offlineFrame: this.dotFrames?.offline ?? null,
        });
    }

    private renderEmojiNode(node: Node, index: number): void {
        const item = node.getComponent(ChatEmojiItem);
        if (!item || index >= this.emojiFrames.length) {
            if (item) item.hide();
            return;
        }
        node.active = true;
        item.onPick = () => this.onEmojiPick(index);
        item.render(this.emojiFrames[index]);
    }

    private renderAtNode(node: Node, index: number): void {
        const row = node.getComponent(ChatAtRow);
        const view = this.atRows[index];
        if (!row || !view) {
            if (row) row.hide();
            return;
        }
        node.active = true;
        row.onPick = () => this.onAtPick(index);
        row.render(view.name, serverLabelOf(view.selectServerId), view.img);
    }

    private async onTabClick(index: number): Promise<void> {
        const channel = this.channels[index];
        if (channel === undefined || channel === this.channel) return;
        this.channel = channel;
        if (isPrivateChannel(channel)) {
            this.privateChatting = false;
            this.privateRoleId = '';
        }
        this.prefetchTried.clear();
        this.prefetchRevision += 1;
        this.closeSubPopup();
        await this.reload();
    }

    private async onSendClick(): Promise<void> {
        if (this.busy) return;

        const channel = this.channel;
        const roleId = this.privateRoleId;
        const isPrivate = isPrivateChannel(channel);
        const input = isPrivate ? this.privateInputBox : this.inputBox;
        const content = input.string.trim();
        if (!content) {
            FW.showTip(CHAT_TEXTS.emptyInput);
            return;
        }

        this.closeSubPopup();
        this.busy = true;
        try {
            const id = isPrivate ? Number(roleId || 0) : 0;
            const result = await this.repo.sendMessage(channel, id, content, this);
            if (!this.alive) return;
            if (result !== NetRequestStatus.Ok) {
                FW.showTip(result === NetRequestStatus.Offline ? CHAT_TEXTS.offline : CHAT_TEXTS.requestFailed);
                return;
            }
            if (this.channel === channel && this.privateRoleId === roleId) input.string = '';
            await this.reload();
        } finally {
            this.busy = false;
        }
    }

    private onEmojiClick(): void {
        if (this.emojiPopup.active) {
            this.closeSubPopup();
            return;
        }
        this.emojiPopup.active = true;
        this.atPopup.active = false;
        this.playerMenu.active = false;
        this.maskButton.active = true;
        this.emojiList.refreshList(emojiTags());
        this.applyEmojiButtonArt();
    }

    private onEmojiPick(index: number): void {
        const tag = `[:${index}]`;
        const input = isPrivateChannel(this.channel) ? this.privateInputBox : this.inputBox;
        input.string += tag;
    }

    private onAtClick(): void {
        if (this.atPopup.active) {
            this.closeSubPopup();
            return;
        }
        this.atRows = normalizeFriends(this.repo.friendRows());
        this.atPopup.active = true;
        this.emojiPopup.active = false;
        this.playerMenu.active = false;
        this.maskButton.active = true;
        this.roleList.refreshList(this.atRows as IChatRole[]);
        this.applyEmojiButtonArt();
    }

    private onAtPick(index: number): void {
        const row = this.atRows[index];
        if (!row) return;
        this.inputBox.string += atTag(row.name);
        this.closeSubPopup();
    }

    private onMaskClick(): void {
        this.closeSubPopup();
    }

    private closeSubPopup(): void {
        this.emojiPopup.active = false;
        this.atPopup.active = false;
        this.playerMenu.active = false;
        this.maskButton.active = false;
        this.playerTarget = null;
        this.applyEmojiButtonArt();
    }

    private applyEmojiButtonArt(): void {
        const frames = this.emojiButtonFrames;
        const frame = this.emojiPopup && this.emojiPopup.active ? frames?.on ?? null : frames?.off ?? null;
        if (!frame) return;
        const publicSprite = this.emojiButton?.getComponent(Sprite);
        if (publicSprite) publicSprite.spriteFrame = frame;
        const privateSprite = this.privateEmojiButton?.getComponent(Sprite);
        if (privateSprite) privateSprite.spriteFrame = frame;
    }

    private async onHeadSelect(index: number): Promise<void> {
        const row = this.headRows[index];
        if (!row) return;
        this.privateChatting = true;
        this.privateRoleId = row.roleId;
        this.prefetchRevision += 1;
        this.closeSubPopup();
        await this.reload();
    }

    private async onPrivateBackClick(): Promise<void> {
        if (!this.privateChatting) return;
        this.privateChatting = false;
        this.prefetchTried.clear();
        this.prefetchRevision += 1;
        this.closeSubPopup();
        await this.reload();
    }

    private onFindFriendClick(): void {
        this.closeSubPopup();
        void PopupManager.inst.openAsync(FriendPage).catch((error) => {
            console.warn('[Chat] 打开好友页失败', error);
        });
    }

    private openPlayerMenu(roleId: string, serverId: number, anchor: Node | null): void {
        if (!roleId) return;
        if (isSystemRoleId(roleId)) {
            FW.showTip(CHAT_TEXTS.noPointAtMe);
            return;
        }
        this.playerTarget = { roleId, serverId };
        this.emojiPopup.active = false;
        this.atPopup.active = false;
        this.maskButton.active = true;
        this.playerMenu.active = true;
        this.positionPlayerMenu(anchor);
        this.applyEmojiButtonArt();
    }

    private positionPlayerMenu(anchor: Node | null): void {
        let x = 0;
        let y = 40;
        const parent = this.playerMenu.parent;
        if (anchor && anchor.isValid && parent) {
            const parentUi = parent.getComponent(UITransform);
            if (parentUi) {
                const local = parentUi.convertToNodeSpaceAR(anchor.getWorldPosition());
                x = local.x;
                y = local.y;
            }
        }
        x = Math.max(-MENU_LIMIT_X, Math.min(MENU_LIMIT_X, x + 120));
        y = Math.max(MENU_MIN_Y, Math.min(MENU_MAX_Y, y - 60));
        this.playerMenu.setPosition(Math.round(x), Math.round(y), this.playerMenu.position.z);
    }

    private async onPlayerPrivateClick(): Promise<void> {
        const target = this.playerTarget;
        if (!target) return;
        this.channel = ChatChannel.Private;
        this.privateRoleId = target.roleId;
        this.privateChatting = true;
        this.prefetchRevision += 1;
        this.closeSubPopup();
        await this.reload();
    }

    private async onPlayerAddFriendClick(): Promise<void> {
        const target = this.playerTarget;
        if (!target || this.playerApplying) return;
        if (target.roleId === this.selfId) {
            FW.showTip(CHAT_TEXTS.friendApplySelf);
            return;
        }
        this.playerApplying = true;
        try {
            const result = await friendRepository.apply(target.roleId, this);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) {
                FW.showTip(CHAT_TEXTS.friendApplyOk);
                this.closeSubPopup();
                return;
            }
            if (result === NetRequestStatus.Offline) {
                FW.showTip(CHAT_TEXTS.offline);
                return;
            }
            FW.showTip(CHAT_TEXTS.friendApplyFailed);
        } finally {
            this.playerApplying = false;
        }
    }

    private onPlayerProfileClick(): void {
        const target = this.playerTarget;
        if (!target) return;
        const userData = { roleId: target.roleId, serverId: target.serverId };
        this.closeSubPopup();
        void PopupManager.inst.openAsync(PlayerInfoOtherPage, { userData }).catch((error) => {
            console.warn('[Chat] 打开玩家资料失败', error);
        });
    }

    private async onRecruitJoin(index: number): Promise<void> {
        const row = this.recruitRows[index];
        if (!row) return;
        if (isSelfRecruit(row, this.selfId)) {
            FW.showTip(CHAT_TEXTS.cannotJoinSelf);
            return;
        }
        if (this.recruitJoining) return;
        this.recruitJoining = true;
        try {
            const result = await submitRallyRecruitJoin(row.roleId);
            if (!this.alive) return;
            if (result === RallyRecruitJoinStatus.Ok) {
                FW.showTip(CHAT_TEXTS.joinOk);
                await this.reload();
                return;
            }
            if (result === RallyRecruitJoinStatus.LineupMissing) {
                FW.showTip(CHAT_TEXTS.lineupMissing);
                return;
            }
            if (result === RallyRecruitJoinStatus.Offline) {
                FW.showTip(CHAT_TEXTS.offline);
                return;
            }
            FW.showTip(CHAT_TEXTS.joinFailed);
        } finally {
            this.recruitJoining = false;
        }
    }

    private async onBroadcast(): Promise<void> {
        if (!this.alive) return;
        await this.reload();
    }

    private async loadStaticFrames(): Promise<void> {
        if (!this.tabFrames) {
            const [on, off] = await Promise.all([
                loadArt(CHAT_ART.tabOn, CHAT_ART_ROOT),
                loadArt(CHAT_ART.tabOff, CHAT_ART_ROOT),
            ]);
            this.tabFrames = { on, off };
            if (!this.alive) return;
        }
        if (this.emojiFrames.length === 0) {
            this.emojiFrames = await Promise.all(
                Array.from({ length: EMOJI_COUNT }, (_, index) => loadArt(emojiArtName(index), CHAT_ART_ROOT)),
            );
        }
        if (!this.alive) return;
        if (!this.emojiAtlas) {
            const atlas = new SpriteAtlas();
            for (let index = 0; index < this.emojiFrames.length; index++) {
                atlas.spriteFrames[emojiRichSrc(index)] = this.emojiFrames[index];
            }
            this.emojiAtlas = atlas;
        }
        if (!this.frameFrames) {
            const [blue, red, green] = await Promise.all([
                loadArt(CHAT_ART.avatarBlue, CHAT_ART_ROOT),
                loadArt(CHAT_ART.avatarRed, CHAT_ART_ROOT),
                loadArt(CHAT_ART.avatarGreen, CHAT_ART_ROOT),
            ]);
            this.frameFrames = { blue, red, green };
            if (!this.alive) return;
        }
        if (!this.dotFrames) {
            const [online, offline] = await Promise.all([
                loadArt(CHAT_ART.dotOnline, CHAT_ART_ROOT),
                loadArt(CHAT_ART.dotOffline, CHAT_ART_ROOT),
            ]);
            this.dotFrames = { online, offline };
            if (!this.alive) return;
        }
        if (!this.emojiButtonFrames) {
            const [off, on] = await Promise.all([
                loadArt(CHAT_ART.emojiBtnOff, CHAT_ART_ROOT),
                loadArt(CHAT_ART.emojiBtnOn, CHAT_ART_ROOT),
            ]);
            this.emojiButtonFrames = { off, on };
        }
    }

    private frameFor(isSelf: boolean, roleId: string): SpriteFrame | null {
        const frames = this.frameFrames;
        if (!frames) return null;
        if (isSelf) return frames.green;
        let hash = 0;
        for (let i = 0; i < roleId.length; i++) hash = (hash * 31 + roleId.charCodeAt(i)) >>> 0;
        switch (hash % 3) {
            case 0: return frames.red;
            case 1: return frames.green;
            default: return frames.blue;
        }
    }

    private get selfId(): string {
        return this.snapshot?.selfId ?? '';
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private bind(node: Node, handler: () => void): void {
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[Chat] ${node.name} 上没有 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
