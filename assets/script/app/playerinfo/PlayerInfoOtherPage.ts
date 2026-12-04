import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { ChatPage } from '../chat/ChatPage';
import { ChatChannel } from '../chat/ChatTable';
import { Toast } from '../common/Toast';
import { friendRepository } from '../friend/FriendRepository';
import type { IFriendRepository, IFriendSnapshot } from '../friend/FriendRepository';
import { HeadArt } from '../HeadArt';
import { buildOtherListData, formatBattleLevel, formatPower, formatServerWithParen, formatUid, formatUnionName, writeFailText } from './PlayerInfoTable';
import type { IOtherEquipEntry } from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { toIdString } from '../net/RequestGuard';
import { playerInfoRepository } from './PlayerInfoRepository';
import type { IPlayerInfoRepository, IPlayerInfoSnapshot } from './PlayerInfoRepository';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/** `PlayerInfoOtherPage.open()` 的 `userData`。 */
export interface IOtherInfoParams {
    /** 目标玩家角色 id（十进制字符串；`uint64` 已在调用方转好）。 */
    roleId: string;
    /** 目标玩家所在服 id。 */
    serverId: number;
}

/**
 * 「玩家信息」（他人信息）弹窗：立绘位 + 身份 + 数值 + 6 件装备 + 底部列表 + 拉黑 / 好友 / 私聊。
 *
 * 版面：弹窗底 + 标题 → 立绘位 + 头像 / 名字 / uid / 区服 → 攻击力 / 关卡进度 / 联盟名
 * → 6 件装备 → 底部列表 → 拉黑 / 好友 / 私聊。
 *
 * 数据来自一次 `CmdRoleInfoViewReqMsg` 请求，与「个人信息」不是同一份数据源。
 *
 * 未接入（保留节点 / 数据口，不造假）：
 * ① 区服名：没有 `server` 表 ⇒ 只显示空括号。
 * ② 装备图标：`equip.icon` 是图标名，`resources` 下没有对应图 ⇒ 只画底框。
 * ③ 立绘 / 骨骼模型：没有渲染路径 ⇒ 只留 `modelHost` 节点。
 * ④ 底部列表：没有 item prefab ⇒ 显示层留空，`buildOtherListData` 可单测。
 */
@ccclass('PlayerInfoOtherPage')
export class PlayerInfoOtherPage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/PlayerInfoOther';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮（没有就留 null）' })
    closeButton: Node = null;

    // ---------- 身份区 ----------
    @property({ type: Sprite, tooltip: 'HeadBox/HeadIcon：头像（80×74）' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'NameLabel：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'UidLabel：玩家 ID' })
    uidLabel: Label = null!;

    @property({ type: Label, tooltip: 'ServerLabel：区服名（恒空，见文件头 ①）' })
    serverLabel: Label = null!;

    // ---------- 数值区 ----------
    @property({ type: Label, tooltip: 'AttackLabel：攻击力' })
    attackLabel: Label = null!;

    @property({ type: Label, tooltip: 'BattleLevelLabel：关卡进度' })
    battleLevelLabel: Label = null!;

    @property({ type: Label, tooltip: 'UnionLabel：联盟名' })
    unionLabel: Label = null!;

    // ---------- 立绘 / 装备 / 列表 ----------
    @property({ type: Node, tooltip: 'ModelHost：骨骼模型位，本工程不渲染（文件头 ③）' })
    modelHost: Node = null;

    @property({ type: [Node], tooltip: 'EquipSlots：6 个装备格（按部位号顺序）' })
    equipSlots: Node[] = [];

    @property({ type: Node, tooltip: 'ListHost：底部列表容器，本工程不铺项（文件头 ④）' })
    listHost: Node = null;

    // ---------- 按钮 ----------
    @property({ type: Node, tooltip: 'BlackBtn：拉黑 / 解除拉黑' })
    blackButton: Node = null;

    @property({ type: Label, tooltip: 'BlackBtn/Label：拉黑按钮文字' })
    blackLabel: Label = null!;

    @property({ type: Node, tooltip: 'FriendBtn：加好友 / 删好友' })
    friendButton: Node = null;

    @property({ type: Label, tooltip: 'FriendBtn/Label：好友按钮文字' })
    friendLabel: Label = null!;

    @property({ type: Node, tooltip: 'ChatBtn：私聊' })
    chatButton: Node = null;

    /** 个人信息的数据端口；测试 / 探针可替换。 */
    private repo: IPlayerInfoRepository = playerInfoRepository;
    /** 好友的数据端口（好友 / 黑名单 / 申请三张表都在它后面）。 */
    private friendRepo: IFriendRepository = friendRepository;

    /** 目标角色 id。 */
    private roleId = '';
    /** 目标所在服。 */
    private serverId = 0;
    /** 自己的角色 id（判「不能私聊自己」）。 */
    private selfId = '';
    /** 最近一次快照（探针可读）。 */
    private snapshot: IPlayerInfoSnapshot | null = null;
    /** 头像图（预加载）。 */
    private headFrame: SpriteFrame | null = null;
    /** 是不是好友 / 是不是已拉黑 / 我有没有申请过。 */
    private isFriend = false;
    private isBlack = false;
    private isApplied = false;
    /** 每次取数递增，丢弃过期结果。 */
    private loadRevision = 0;
    /** 三个按钮共用的请求进行中标记（防连点）。 */
    private acting = false;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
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
        this.snapshot = null;
        this.headFrame = null;
        this.roleId = '';
        this.selfId = '';
        this.isFriend = false;
        this.isBlack = false;
        this.isApplied = false;
        this.acting = false;
    }

    /** 供测试 / 探针注入替身 Repository。 */
    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    /** 供测试 / 探针注入替身好友端口。 */
    setFriendRepository(repository: IFriendRepository): void {
        this.friendRepo = repository;
    }

    /** 弹窗还活着吗（异步回来时页面可能已被关掉）。 */
    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    // ============================================================
    // 取数与渲染
    // ============================================================

    /**
     * 拉数据。拿不到目标资料时给一句提示再关闭 —— 界面自己消失会像崩溃。
     */
    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        if (!this.roleId) {
            Toast.show(PLAYER_INFO_TEXTS.otherLoadFailed);
            this.close(PopupCloseReason.Manual);
            return;
        }

        const [other, self, friends] = await Promise.all([
            this.repo.loadOther(this.roleId, this.serverId),
            this.repo.loadSelf(),
            this.friendRepo.load(),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        if (other.status !== NetRequestStatus.Ok || !other.snapshot) {
            // 断线（`offline`）= 包没发出去，与「发出去了拿不到」分开提示（同 `writeFailText`）。
            Toast.show(writeFailText(other.status, PLAYER_INFO_TEXTS.otherLoadFailed));
            this.close(PopupCloseReason.Manual);
            return;
        }

        this.selfId = toIdString(self.roleId);
        this.snapshot = other.snapshot;
        this.applyFriends(friends);

        // 图先 await 完再铺界面（与 `PlayerInfoPage.reload` 同一口径）。
        const id = String(other.snapshot.img);
        const headFrame = id ? await HeadArt.loadHeadFrame(id) : null;
        if (!this.alive || revision !== this.loadRevision) return;
        this.headFrame = headFrame;

        this.present(other.snapshot);
    }

    // ---------- 铺界面 ----------

    private present(snapshot: IPlayerInfoSnapshot): void {
        this.headIcon.spriteFrame = this.headFrame;

        // 全部无条件写——同一实例会被不同角色复用。
        this.nameLabel.string = snapshot.roleName;
        this.uidLabel.string = formatUid(snapshot.roleId);
        // 缺口 ①：没有 `server` 表 ⇒ `formatServerWithParen('')` 给空串（不是「()」）。
        this.serverLabel.string = formatServerWithParen(snapshot.serverName);
        this.attackLabel.string = formatPower(snapshot.power);
        this.battleLevelLabel.string = formatBattleLevel(snapshot.battleLevel);
        this.unionLabel.string = formatUnionName(snapshot.unionName);

        this.presentEquip();
        this.presentButtons();
    }

    /**
     * 装备格：6 格恒显示（不按有无装备隐藏）。
     *
     * 图标未接入（见文件头 ②）：`snapshot.equip` 照常带 `icon`，美术补齐后按部位号塞图即可。
     */
    private presentEquip(): void {
        for (const node of this.equipSlots) {
            if (node) node.active = true;
        }
    }

    /** 三个按钮的文案：按好友 / 拉黑状态切「加好友 ↔ 删好友」「拉黑 ↔ 解除拉黑」。 */
    private presentButtons(): void {
        const T = PLAYER_INFO_TEXTS;
        this.friendLabel.string = this.isFriend ? T.otherFriendButtonActive : T.otherFriendButton;
        this.blackLabel.string = this.isBlack ? T.otherBlackButtonActive : T.otherBlackButton;
    }

    private applyFriends(snapshot: IFriendSnapshot): void {
        this.isFriend = snapshot.friendRows.some((row) => row.id === this.roleId);
        this.isBlack = snapshot.blackRows.some((row) => row.id === this.roleId);
        this.isApplied = snapshot.appliedIds.has(this.roleId);
    }

    // ============================================================
    // 交互
    // ============================================================

    /** 关闭按钮。 */
    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /**
     * 加 / 删好友：已好友 → 删除；已拉黑 → 提示先移出黑名单；申请过 → 不重复申请；否则发申请。
     */
    private async onFriendClick(): Promise<void> {
        if (this.acting || !this.alive) return;
        this.acting = true;
        try {
            if (this.isFriend) {
                const result = await this.friendRepo.remove([this.roleId]);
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
            if (this.isApplied) return;
            const result = await this.friendRepo.apply(this.roleId);
            if (!this.alive) return;
            if (result !== NetRequestStatus.Ok) Toast.show(PLAYER_INFO_TEXTS.otherActionFailed);
            else await this.reload();
        } finally {
            this.acting = false;
        }
    }

    /** 拉黑 / 解除拉黑：已拉黑 → 解除；否则拉黑。 */
    private async onBlackClick(): Promise<void> {
        if (this.acting || !this.alive) return;
        this.acting = true;
        try {
            const result = this.isBlack
                ? await this.friendRepo.blackRemove(this.roleId)
                : await this.friendRepo.black(this.roleId);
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

    /**
     * 私聊：自己 → 提示；非好友或已拉黑 → 提示；否则关本页并开私聊。
     */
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

    // ============================================================
    // 探针 / 测试
    // ============================================================

    /** 探针：当前展示的装备数据（按部位号）。 */
    equipOf(slot: number): IOtherEquipEntry | undefined {
        return this.snapshot?.equip.find((entry) => entry.slot === slot);
    }

    /** 探针：底部列表的「类型 + 条数」（显示层未铺，见文件头 ④）。 */
    get otherListData(): readonly { type: number; count: number }[] {
        // 快照目前没带这三类数组 ⇒ 恒空；保留调用点是为了让「接数据」只有一个落点。
        return buildOtherListData({});
    }

    /** 探针：三个按钮的当前状态。 */
    get socialState(): { isFriend: boolean; isBlack: boolean; isApplied: boolean } {
        return { isFriend: this.isFriend, isBlack: this.isBlack, isApplied: this.isApplied };
    }
}
