import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { ChatPage } from '../chat/ChatPage';
import { ChatChannel } from '../chat/ChatTable';
import { Toast } from '../common/Toast';
import { PanelHeader } from '../common/PanelHeader';
import { friendRepository, type IFriendRepository, type IFriendSnapshot } from '../friend/FriendRepository';
import { HeadArt } from '../HeadArt';
import { GameNet } from '../net/GameNet';
import { buildOtherListData, formatBattleLevel, formatPower, formatServerWithParen, formatUid, formatUnionName, writeFailText, type IOtherEquipEntry } from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import { playerInfoRepository, type IPlayerInfoRepository, type IPlayerInfoSnapshot } from './PlayerInfoRepository';

const { ccclass, property } = _decorator;

export interface IOtherInfoParams {
    roleId: string;
    serverId: number;
}

@ccclass('PlayerInfoOtherPage')
export class PlayerInfoOtherPage extends PopupBase {
    static prefabPath = 'ui/PlayerInfo/PlayerInfoOther';

    @property({ type: PanelHeader, tooltip: 'TitleRibbon：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Sprite, tooltip: 'HeadBox/HeadIcon：头像（80×74）' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'NameLabel：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'UidLabel：玩家 ID' })
    uidLabel: Label = null!;

    @property({ type: Label, tooltip: 'ServerLabel：区服名（暂无区服表，恒为空）' })
    serverLabel: Label = null!;

    @property({ type: Label, tooltip: 'AttackLabel：攻击力' })
    attackLabel: Label = null!;

    @property({ type: Label, tooltip: 'BattleLevelLabel：关卡进度' })
    battleLevelLabel: Label = null!;

    @property({ type: Label, tooltip: 'UnionLabel：联盟名' })
    unionLabel: Label = null!;

    @property({ type: Node, tooltip: 'ModelHost：骨骼模型占位容器（暂不渲染）' })
    modelHost: Node | null = null;

    @property({ type: [Node], tooltip: 'EquipSlots：6 个装备格（按部位号顺序）' })
    equipSlots: Node[] = [];

    @property({ type: Node, tooltip: 'ListHost：底部列表容器' })
    listHost: Node | null = null;

    @property({ type: Node, tooltip: 'BlackBtn：拉黑 / 解除拉黑' })
    blackButton: Node = null!;

    @property({ type: Label, tooltip: 'BlackBtn/Label：拉黑按钮文字' })
    blackLabel: Label = null!;

    @property({ type: Node, tooltip: 'FriendBtn：加好友 / 删好友' })
    friendButton: Node = null!;

    @property({ type: Label, tooltip: 'FriendBtn/Label：好友按钮文字' })
    friendLabel: Label = null!;

    @property({ type: Node, tooltip: 'ChatBtn：私聊' })
    chatButton: Node = null!;

    private repo: IPlayerInfoRepository = playerInfoRepository;
    private friendRepo: IFriendRepository = friendRepository;

    private roleId = '';
    private serverId = 0;
    private selfId = '';
    private snapshot: IPlayerInfoSnapshot | null = null;
    private headFrame: SpriteFrame | null = null;
    private isFriend = false;
    private isBlack = false;
    private isApplied = false;
    private loadRevision = 0;
    private acting = false;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.friendButton.on(Button.EventType.CLICK, this.onFriendClick, this);
        this.blackButton.on(Button.EventType.CLICK, this.onBlackClick, this);
        this.chatButton.on(Button.EventType.CLICK, this.onChatClick, this);
    }

    protected async onOpen(userData?: IOtherInfoParams): Promise<void> {
        this.roleId = toIdString(userData?.roleId);
        this.serverId = Number(userData?.serverId) || 0;
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        GameNet.instance.removeCaller(this);
        this.snapshot = null;
        this.headFrame = null;
        this.roleId = '';
        this.selfId = '';
        this.isFriend = false;
        this.isBlack = false;
        this.isApplied = false;
        this.acting = false;
    }

    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    setFriendRepository(repository: IFriendRepository): void {
        this.friendRepo = repository;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        if (!this.roleId) {
            Toast.show(PLAYER_INFO_TEXTS.otherLoadFailed);
            this.close(PopupCloseReason.Manual);
            return;
        }

        const [other, self, friends] = await Promise.all([
            this.repo.loadOther(this.roleId, this.serverId, this),
            this.repo.loadSelf(),
            this.friendRepo.load(),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        if (other.status !== NetRequestStatus.Ok || !other.snapshot) {
            Toast.show(writeFailText(other.status, PLAYER_INFO_TEXTS.otherLoadFailed));
            this.close(PopupCloseReason.Manual);
            return;
        }

        this.selfId = toIdString(self.roleId);
        this.snapshot = other.snapshot;
        this.applyFriends(friends);

        const img = other.snapshot.img;
        const headFrame = img > 0 ? await HeadArt.loadHeadFrame(String(img)) : null;
        if (!this.alive || revision !== this.loadRevision) return;
        this.headFrame = headFrame;

        this.present(other.snapshot);
    }

    private present(snapshot: IPlayerInfoSnapshot): void {
        this.headIcon.spriteFrame = this.headFrame;

        this.nameLabel.string = snapshot.roleName;
        this.uidLabel.string = formatUid(snapshot.roleId);
        this.serverLabel.string = formatServerWithParen(snapshot.serverName);
        this.attackLabel.string = formatPower(snapshot.power);
        this.battleLevelLabel.string = formatBattleLevel(snapshot.battleLevel);
        this.unionLabel.string = formatUnionName(snapshot.unionName);

        this.presentEquip();
        this.presentButtons();
    }

    private presentEquip(): void {
        for (const node of this.equipSlots) {
            if (node) node.active = true;
        }
    }

    private presentButtons(): void {
        const T = PLAYER_INFO_TEXTS;
        this.friendLabel.string = this.isFriend
            ? T.otherFriendButtonActive
            : this.isApplied ? T.otherFriendButtonApplied : T.otherFriendButton;
        this.blackLabel.string = this.isBlack ? T.otherBlackButtonActive : T.otherBlackButton;
    }

    private applyFriends(snapshot: IFriendSnapshot): void {
        this.isFriend = snapshot.friendRows.some((row) => row.id === this.roleId);
        this.isBlack = snapshot.blackRows.some((row) => row.id === this.roleId);
        this.isApplied = snapshot.appliedIds.has(this.roleId);
    }

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    private async onFriendClick(): Promise<void> {
        if (this.acting || !this.alive) return;
        this.acting = true;
        try {
            if (this.isFriend) {
                const result = await this.friendRepo.remove([this.roleId], this);
                if (!this.alive) return;
                if (result !== NetRequestStatus.Ok) {
                    Toast.show(PLAYER_INFO_TEXTS.otherActionFailed);
                    return;
                }
                await this.reload();
                return;
            }
            if (this.isBlack) {
                Toast.show(PLAYER_INFO_TEXTS.otherBlackTargetFriend);
                return;
            }
            if (this.isApplied) {
                Toast.show(PLAYER_INFO_TEXTS.otherFriendButtonApplied);
                return;
            }
            const result = await this.friendRepo.apply(this.roleId, this);
            if (!this.alive) return;
            if (result !== NetRequestStatus.Ok) Toast.show(PLAYER_INFO_TEXTS.otherActionFailed);
            else await this.reload();
        } finally {
            this.acting = false;
        }
    }

    private async onBlackClick(): Promise<void> {
        if (this.acting || !this.alive) return;
        this.acting = true;
        try {
            const result = this.isBlack
                ? await this.friendRepo.blackRemove(this.roleId, this)
                : await this.friendRepo.black(this.roleId, this);
            if (!this.alive) return;
            if (result !== NetRequestStatus.Ok) {
                Toast.show(PLAYER_INFO_TEXTS.otherActionFailed);
                return;
            }
            await this.reload();
        } finally {
            this.acting = false;
        }
    }

    private async onChatClick(): Promise<void> {
        if (!this.alive) return;
        if (this.selfId && this.roleId === this.selfId) {
            Toast.show(PLAYER_INFO_TEXTS.otherNotChatSelf);
            return;
        }
        if (!this.isFriend || this.isBlack) {
            Toast.show(PLAYER_INFO_TEXTS.otherNotPrivateChat);
            return;
        }
        const roleId = this.roleId;
        this.close(PopupCloseReason.Manual);
        await ChatPage.open({ userData: { channel: ChatChannel.Private, roleId } });
    }

    equipOf(slot: number): IOtherEquipEntry | undefined {
        return this.snapshot?.equip.find((entry) => entry.slot === slot);
    }

    get otherListData(): readonly { type: number; count: number }[] {
        return buildOtherListData({});
    }

    get socialState(): { isFriend: boolean; isBlack: boolean; isApplied: boolean } {
        return { isFriend: this.isFriend, isBlack: this.isBlack, isApplied: this.isApplied };
    }
}
