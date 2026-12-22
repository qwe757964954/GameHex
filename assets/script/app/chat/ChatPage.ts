import { _decorator, Button, EditBox, Label, Node, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { CHAT_ART_ROOT } from '../ArtPaths';
import {
    CHAT_ART,
    emojiArtName,
    emojiRichSrc,
} from './ChatArt';
import { ChatAtRow } from './ChatAtRow';
import { ChatBubble } from './ChatBubble';
import { ChatEmojiItem } from './ChatEmojiItem';
import { ChatPrivateBubble } from './ChatPrivateBubble';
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
    EMOJI_COUNT,
    emojiTags,
    IChatMessage,
    IChatRole,
    isPrivateChannel,
    isReadonlyChannel,
    isSelfMessage,
    isSelfRecruit,
    isSystemRoleId,
    normalizeFriends,
    parseRichText,
} from './ChatTable';
import { CHAT_TEXTS, channelTitle, formatText } from './ChatTexts';
import { FriendTabButton } from '../friend/FriendTabButton';
import { NetRequestStatus } from '../net/RequestGuard';
import { RallyRecruitJoinStatus, submitRallyRecruitJoin } from '../rally/application/RallyRecruitJoin';

const { ccclass, property } = _decorator;

@ccclass('ChatPage')
export class ChatPage extends PopupBase {
    static prefabPath = 'ui/Chat/Chat';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabBar：5 个频道页签（横向滚动）' })
    tabList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'RowView：公共频道消息（页签 1/2/4）' })
    rowList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'ApplyList：招募列表（页签 0）' })
    applyList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'PrivateList：私聊消息（页签 3）' })
    privateList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'HeadList：私聊联系人（页签 3）' })
    headList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'EmojiPopup/EmojiList：44 格表情' })
    emojiList: VirtualScrollView = null;

    @property({ type: VirtualScrollView, tooltip: 'AtPopup/RoleList：好友列表（艾特用）' })
    roleList: VirtualScrollView = null;

    @property({ type: Node, tooltip: 'BottomBg：底部黑色九宫底（页签 0/2/4）' })
    bottomBg: Node = null;

    @property({ type: Label, tooltip: 'Empty：「暂无聊天」（数据=空）' })
    emptyLabel: Label = null;

    @property({ type: Node, tooltip: 'SilentLabel：「该频道不可发言」（页签 0）' })
    silentLabel: Node = null;

    @property({ type: Node, tooltip: 'InputBar：输入条（页签 2/4）' })
    inputBar: Node = null;

    @property({ type: EditBox, tooltip: 'InputBar/Input：公共频道输入框' })
    inputBox: EditBox = null;

    @property({ type: Node, tooltip: 'InputBar/EmojiBtn：表情（页签 2/4）' })
    emojiButton: Node = null;

    @property({ type: Node, tooltip: 'InputBar/SendBtn：发送（页签 2/4）' })
    sendButton: Node = null;

    @property({ type: Node, tooltip: 'InputBar/AtBtn：艾特（页签 2/4）' })
    atButton: Node = null;

    @property({ type: Node, tooltip: 'PrivateBottomBg：底部黑色九宫底（页签 3 且有数据）' })
    privateBottomBg: Node = null;

    @property({ type: Node, tooltip: 'PrivateInputBar：输入条（页签 3 且有数据）' })
    privateInputBar: Node = null;

    @property({ type: EditBox, tooltip: 'PrivateInputBar/Input：私聊输入框' })
    privateInputBox: EditBox = null;

    @property({ type: Node, tooltip: 'PrivateInputBar/EmojiBtn：表情（私聊）' })
    privateEmojiButton: Node = null;

    @property({ type: Node, tooltip: 'PrivateInputBar/SendBtn：发送（私聊）' })
    privateSendButton: Node = null;

    @property({ type: Node, tooltip: 'Mask：点空白关掉表情 / 艾特弹窗（两个之一打开时）' })
    maskButton: Node = null;

    @property({ type: Node, tooltip: 'EmojiPopup：表情弹窗' })
    emojiPopup: Node = null;

    @property({ type: Node, tooltip: 'AtPopup：艾特弹窗' })
    atPopup: Node = null;

    private repo: IChatRepository = chatRepository;

    private snapshot: IChatSnapshot | null = null;

    private channel: ChatChannel = CHAT_DEFAULT_CHANNEL;

    private privateRoleId = '';

    private channels: ChatChannel[] = [];

    private messageRows: readonly IChatMessage[] = [];
    private recruitRows: readonly IRecruitView[] = [];
    private privateRows: readonly IChatMessage[] = [];
    private headRows: readonly IChatRole[] = [];
    private atRows: readonly IChatRole[] = [];

    private busy = false;

    private recruitJoining = false;

    private revision = 0;

    private presentedKey = '';

    private tabFrames: { readonly on: SpriteFrame | null; readonly off: SpriteFrame | null } | null = null;

    private emojiFrames: (SpriteFrame | null)[] = [];

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.bind(this.maskButton, this.onMaskClick);
        this.bind(this.atButton, this.onAtClick);
        this.bind(this.emojiButton, this.onEmojiClick);
        this.bind(this.privateEmojiButton, this.onEmojiClick);
        this.bind(this.sendButton, () => void this.onSendClick());
        this.bind(this.privateSendButton, () => void this.onSendClick());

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
        this.revision += 1;

        const channel = Number(userData?.channel);
        this.channel = Number.isInteger(channel) && channel >= 0 && channel <= ChatChannel.Union
            ? (channel as ChatChannel)
            : CHAT_DEFAULT_CHANNEL;
        this.privateRoleId = String(userData?.roleId ?? '');
        this.presentedKey = '';

        this.closeSubPopup();
        this.repo.listen(this, () => void this.onBroadcast());
        await this.reload();
    }

    protected onClose(): void {
        this.repo.unlisten(this);
        this.repo.saveRead();
    }

    onDestroy(): void {
        this.repo.unlisten(this);
        super.onDestroy();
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

        await this.loadStaticFrames();
        if (!this.alive || revision !== this.revision) return;

        this.present();
    }

    private shouldInitChannel(snapshot: IChatSnapshot): boolean {
        if (isPrivateChannel(this.channel)) {
            const id = Number(snapshot.selectedRoleId || 0);
            if (id <= 0) return false;
            return !this.repo.isInited(this.channel, id);
        }
        return !this.repo.isInited(this.channel, 0);
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const key = isPrivateChannel(this.channel) ? `${this.channel}_${this.privateRoleId}` : String(this.channel);
        if (this.presentedKey !== key) {
            this.presentedKey = key;
            this.inputBox.string = '';
            this.privateInputBox.string = '';
        }
        this.presentTabs(snapshot);
        this.presentChannel(snapshot);
        this.presentBodies(snapshot);
    }

    private presentChannel(snapshot: IChatSnapshot): void {
        const channel = this.channel;
        const hasData = this.hasDataOf(snapshot);

        this.bottomBg.active = channel === ChatChannel.Recruit
            || channel === ChatChannel.World
            || channel === ChatChannel.Union;
        this.emptyLabel.string = CHAT_TEXTS.empty;
        this.emptyLabel.node.active = !hasData;
        this.silentLabel.active = isReadonlyChannel(channel);

        const publicInput = canSpeak(channel) && !isPrivateChannel(channel);
        this.inputBar.active = publicInput;
        this.atButton.active = publicInput;
        this.inputBox.placeholder = CHAT_TEXTS.inputPrompt;

        const privateReady = isPrivateChannel(channel) && hasData;
        this.privateBottomBg.active = privateReady;
        this.privateInputBar.active = privateReady;
        this.privateInputBox.placeholder = CHAT_TEXTS.inputPrompt;
    }

    private hasDataOf(snapshot: IChatSnapshot): boolean {
        if (this.channel === ChatChannel.Recruit) return snapshot.recruits.length > 0;
        if (isPrivateChannel(this.channel)) return snapshot.selectedRoleId !== '';
        return snapshot.page.list.length > 0;
    }

    private presentTabs(snapshot: IChatSnapshot): void {
        const channels = channelsFor(snapshot.joinedUnion);
        this.channels = channels;
        this.tabList.refreshList(channels.map((channel) => channelTitle(channel)));
    }

    private presentBodies(snapshot: IChatSnapshot): void {
        const channel = this.channel;
        const hasData = this.hasDataOf(snapshot);

        const showMessages = hasData
            && (channel === ChatChannel.Theater || channel === ChatChannel.World || channel === ChatChannel.Union);
        this.rowList.node.active = showMessages;
        if (showMessages) {
            this.messageRows = snapshot.page.list;
            this.rowList.refreshList(this.messageRows as IChatMessage[]);
            this.rowList.scrollToBottom(false);
        }

        const showApply = hasData && channel === ChatChannel.Recruit;
        this.applyList.node.active = showApply;
        if (showApply) {
            this.recruitRows = snapshot.recruits;
            this.applyList.refreshList(this.recruitRows as IRecruitView[]);
            this.applyList.scrollToTop(false);
        }

        const showPrivate = hasData && isPrivateChannel(channel);
        this.privateList.node.active = showPrivate;
        this.headList.node.active = showPrivate;
        if (showPrivate) {
            this.headRows = snapshot.heads;
            this.privateRows = snapshot.page.list;
            this.headList.refreshList(this.headRows as IChatRole[]);
            this.headList.scrollToTop(false);
            this.privateList.refreshList(this.privateRows as IChatMessage[]);
            this.privateList.scrollToBottom(false);
        }
    }

    private renderTabNode(node: Node, index: number): void {
        const button = node.getComponent(FriendTabButton);
        const channel = this.channels[index];
        if (channel === undefined) {
            node.active = false;
            return;
        }
        node.active = true;
        button.bind(index, (clicked) => void this.onTabClick(clicked));
        button.render(
            channelTitle(channel),
            channel === this.channel,
            this.tabFrames?.off ?? null,
            this.tabFrames?.on ?? null,
        );
    }

    private renderMessageNode(node: Node, index: number): void {
        const bubble = node.getComponent(ChatBubble);
        const message = this.messageRows[index];
        if (!message) {
            bubble.hide();
            return;
        }
        node.active = true;
        const avatarId = this.channel === ChatChannel.Theater
            ? CHAT_THEATER_HEAD_ID
            : message.speaker.img;
        bubble.render(
            isSelfMessage(message, this.selfId),
            message.speaker.name,
            parseRichText(message.content, emojiRichSrc),
            avatarId,
        );
    }

    private renderPrivateNode(node: Node, index: number): void {
        const bubble = node.getComponent(ChatPrivateBubble);
        const message = this.privateRows[index];
        if (!message) {
            bubble.hide();
            return;
        }
        node.active = true;
        bubble.render(
            isSelfMessage(message, this.selfId),
            message.speaker.name,
            parseRichText(message.content, emojiRichSrc),
            message.speaker.img,
        );
    }

    private renderRecruitNode(node: Node, index: number): void {
        const row = node.getComponent(ChatRecruitRow);
        const view = this.recruitRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.onJoin = () => this.onRecruitJoin(index);
        row.onHead = () => this.onPlayerInfo(view.roleId);
        row.render(
            view.name,
            view.stageName,
            formatText(CHAT_TEXTS.powerTemplate, view.power),
            view.img,
            isSelfRecruit(view, this.selfId),
            CHAT_TEXTS.joinTeam,
        );
    }

    private renderHeadNode(node: Node, index: number): void {
        const row = node.getComponent(ChatPrivateHead);
        const view = this.headRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.onSelect = () => void this.onHeadSelect(index);
        row.onRemove = () => void this.onHeadRemove(index);
        row.render(view.name, view.img);
    }

    private renderEmojiNode(node: Node, index: number): void {
        const item = node.getComponent(ChatEmojiItem);
        if (index >= this.emojiFrames.length) {
            item.hide();
            return;
        }
        node.active = true;
        item.onPick = () => this.onEmojiPick(index);
        item.render(this.emojiFrames[index]);
    }

    private renderAtNode(node: Node, index: number): void {
        const row = node.getComponent(ChatAtRow);
        const view = this.atRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.onPick = () => this.onAtPick(index);
        row.render(view.name, String(view.selectServerId), view.img);
    }

    private async onTabClick(index: number): Promise<void> {
        const channel = this.channels[index];
        if (channel === undefined || channel === this.channel) return;
        this.channel = channel;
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
        this.emojiPopup.active = true;
        this.maskButton.active = true;
        this.atPopup.active = false;
        this.emojiList.refreshList(emojiTags());
    }

    private onEmojiPick(index: number): void {
        const tag = `[:${index}]`;
        const input = isPrivateChannel(this.channel) ? this.privateInputBox : this.inputBox;
        input.string += tag;
    }

    private onAtClick(): void {
        this.atRows = normalizeFriends(this.repo.friendRows());
        this.atPopup.active = true;
        this.maskButton.active = true;
        this.emojiPopup.active = false;
        this.roleList.refreshList(this.atRows as IChatRole[]);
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
        this.maskButton.active = false;
    }

    private async onHeadSelect(index: number): Promise<void> {
        const row = this.headRows[index];
        if (!row || row.roleId === this.privateRoleId) return;
        this.privateRoleId = row.roleId;
        await this.reload();
    }

    private async onHeadRemove(index: number): Promise<void> {
        const row = this.headRows[index];
        if (!row) return;
        const result = await this.repo.delTarget(row.roleId, this);
        if (!this.alive) return;
        if (result !== NetRequestStatus.Ok) {
            FW.showTip(result === NetRequestStatus.Offline ? CHAT_TEXTS.offline : CHAT_TEXTS.requestFailed);
            return;
        }
        if (this.privateRoleId === row.roleId) this.privateRoleId = '';
        await this.reload();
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

    private onPlayerInfo(roleId: string): void {
        if (!roleId) return;
        if (isSystemRoleId(roleId)) {
            FW.showTip(CHAT_TEXTS.noPointAtMe);
            return;
        }
        FW.showTip(CHAT_TEXTS.playerInfoUnavailable);
    }

    private async onBroadcast(): Promise<void> {
        if (!this.alive) return;
        await this.reload();
    }

    private async loadStaticFrames(): Promise<void> {
        if (!this.tabFrames) {
            const [on, off] = await Promise.all([
                loadArt(CHAT_ART.tabOn, CHAT_ART.tabRoot),
                loadArt(CHAT_ART.tabOff, CHAT_ART.tabOffRoot),
            ]);
            this.tabFrames = { on, off };
        }
        if (this.emojiFrames.length === 0) {
            this.emojiFrames = await Promise.all(
                Array.from({ length: EMOJI_COUNT }, (_, index) => loadArt(emojiArtName(index), CHAT_ART_ROOT)),
            );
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
