import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { HeadArt } from '../HeadArt';
import { ChangeHeadPage } from './ChangeHeadPage';
import { expProgressOf, formatExpRatio, formatLevel, formatServer, formatUid, writeFailText } from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { playerInfoRepository } from './PlayerInfoRepository';
import type { IPlayerInfoRepository, IPlayerInfoSnapshot } from './PlayerInfoRepository';
import { RenamePage } from './RenamePage';
import { SettingPage } from './SettingPage';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/**
 * 「个人信息」弹窗：头像 + 更换头像 / 设置 / 改名、等级 / 经验条 / uid / 区服、兑换码、切换角色。
 *
 * 只服务「自己」；他人信息是独立 prefab `PlayerInfoOther`。
 *
 * 未接入：
 * ① 头像红点没有对应的红点变量类 ⇒ 恒隐藏（留了 `changeHeadDot` 接线口）。
 * ② 「切换角色」走平台 SDK 的选角页，登录链路暂无出口 ⇒ 只提示。
 *
 * 数据：每次打开现读 `repo.loadSelf()`（读缓存，不发请求，离线可用）。
 */
@ccclass('PlayerInfoPage')
export class PlayerInfoPage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/PlayerInfo';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮（挂 cc.Button）' })
    closeButton: Node = null;

    // ---------- 头像区 ----------
    @property({ type: Sprite, tooltip: 'HeadBox/HeadIcon：头像图（90×90）' })
    headIcon: Sprite = null!;

    @property({ type: Node, tooltip: 'ChangeHeadBtn：「更换头像」按钮' })
    changeHeadButton: Node = null;

    @property({ type: RedDot, tooltip: 'ChangeHeadBtn/RedDot：新头像红点（恒隐藏，见文件头 ①）' })
    changeHeadDot: RedDot = null!;

    @property({ type: Node, tooltip: 'SettingBtn：「设置」按钮' })
    settingButton: Node = null;

    // ---------- 名字区 ----------
    @property({ type: Label, tooltip: 'NameLabel：玩家名' })
    nameLabel: Label = null!;

    @property({ type: Node, tooltip: 'RenameBtn：改名铅笔' })
    renameButton: Node = null;

    // ---------- 数值区 ----------
    @property({ type: Label, tooltip: 'LevelLabel：等级' })
    levelLabel: Label = null!;

    @property({ type: Node, tooltip: 'ExpBar/ExpBg：经验条底（满宽，用来取宽度上限）' })
    expBg: Node = null!;

    @property({ type: Node, tooltip: 'ExpBar/ExpFill：经验条填充（锚点 (0,1)，只改宽度）' })
    expFill: Node = null!;

    @property({ type: Label, tooltip: 'ExpBar/ExpLabel：经验数值（`当前/上限`）' })
    expLabel: Label = null!;

    @property({ type: Label, tooltip: 'UidLabel：玩家 ID' })
    uidLabel: Label = null!;

    @property({ type: Label, tooltip: 'ServerLabel：区服名' })
    serverLabel: Label = null!;

    // ---------- 兑换码 ----------
    @property({ type: EditBox, tooltip: 'RedeemInput/RedeemEditBox：兑换码输入框' })
    redeemInput: EditBox = null!;

    @property({ type: Node, tooltip: 'RedeemBtn：兑换码「确定」' })
    redeemButton: Node = null;

    // ---------- 底部 ----------
    @property({ type: Node, tooltip: 'LogoutBtn：「切换角色」（只提示，见文件头 ②）' })
    logoutButton: Node = null;

    /** 数据端口；测试 / 探针可替换。 */
    private repo: IPlayerInfoRepository = playerInfoRepository;
    /** 当前快照。 */
    private snapshot: IPlayerInfoSnapshot | null = null;
    /** 头像图（异步取回，`present` 时用）。 */
    private headFrame: SpriteFrame | null = null;
    /** 每次取数递增，丢弃过期结果。 */
    private loadRevision = 0;
    /** 兑换码请求进行中（防连点）。 */
    private redeeming = false;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.changeHeadButton.on(Button.EventType.CLICK, this.onChangeHead, this);
        this.settingButton.on(Button.EventType.CLICK, this.onSetting, this);
        this.renameButton.on(Button.EventType.CLICK, this.onRename, this);
        this.redeemButton.on(Button.EventType.CLICK, this.onRedeem, this);
        this.logoutButton.on(Button.EventType.CLICK, this.onLogout, this);
    }

    protected async onOpen(): Promise<void> {
        this.snapshot = null;
        this.headFrame = null;
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.snapshot = null;
        this.headFrame = null;
        this.redeeming = false;
    }

    /** 供测试 / 探针注入替身 Repository。 */
    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    /** 重跑一遍「取数 → 铺界面」。 */
    async refresh(): Promise<void> {
        await this.reload();
    }

    /** 弹窗还活着吗（异步回来时页面可能已被关掉）。 */
    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    // ============================================================
    // 取数与渲染
    // ============================================================

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        const snapshot = await this.repo.loadSelf();
        if (!this.alive || revision !== this.loadRevision) return;
        this.snapshot = snapshot;

        // 图必须先 await 完再铺界面：铺界面是同步的，里面现加载会先闪一帧空图。
        const headFrame = await this.loadHeadFrameOf(snapshot);
        if (!this.alive || revision !== this.loadRevision) return;
        this.headFrame = headFrame;

        this.present(snapshot);
    }

    /**
     * 按 `img` 取头像图；平台头像（`img == 0` 且 `platformImg` 非空）没有远端贴图加载器，
     * 落回表里第一张头像占位，避免空白。接平台头像加载器时只改这里。
     */
    private async loadHeadFrameOf(snapshot: IPlayerInfoSnapshot): Promise<SpriteFrame | null> {
        const directId = String(snapshot.img);
        const direct = directId ? await HeadArt.loadHeadFrame(directId) : null;
        if (direct || !snapshot.platformImg) return direct;

        const heads = await this.repo.loadHeads();
        const first = heads.find((entry) => entry.id > 0);
        if (!first) return null;
        const firstId = String(first.id);
        return firstId ? HeadArt.loadHeadFrame(firstId) : null;
    }

    // ---------- 铺界面 ----------

    private present(snapshot: IPlayerInfoSnapshot): void {
        this.headIcon.spriteFrame = this.headFrame;

        // 全部无条件写——同一实例会被不同角色复用。
        this.nameLabel.string = snapshot.roleName;
        this.levelLabel.string = formatLevel(snapshot.level);
        this.uidLabel.string = formatUid(snapshot.roleId);
        this.serverLabel.string = formatServer(snapshot.serverName);

        this.presentExp(snapshot);
        this.presentRedDots();
    }

    /**
     * 经验条：底槽与填充在 prefab 里同盒同锚点 (0,1)，只改填充宽度。
     *
     * 不用 `cc.ProgressBar`：它会回写 `barSprite.contentSize.width` 并把锚点强制成 (0, 0.5)。
     */
    private presentExp(snapshot: IPlayerInfoSnapshot): void {
        // ExpBg 节点在 prefab 上带 UITransform + Sprite。
        const full = this.expBg.getComponent(UITransform).contentSize.width;
        const fillUi = this.expFill.getComponent(UITransform);
        if (fillUi && full > 0) {
            const ratio = expProgressOf(snapshot.exp, snapshot.expMax);
            fillUi.setContentSize(full * ratio, fillUi.contentSize.height);
        }
        // 经验数值文案（`当前/上限`），不影响几何。
        this.expLabel.string = formatExpRatio(snapshot.exp, snapshot.expMax);
    }

    /** 头像红点没有变量类，恒隐藏（见文件头 ①）。 */
    private presentRedDots(): void {
        this.changeHeadDot.setRedDot(false);
    }

    // ============================================================
    // 交互
    // ============================================================

    /** 关闭按钮。 */
    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /** 更换头像 → 换头像弹窗，回来静默重刷。 */
    private async onChangeHead(): Promise<void> {
        await ChangeHeadPage.open();
        // 换完头像可能已改了 `img`，重刷一次。
        if (this.alive) await this.reload();
    }

    /** 设置 → 设置面板，回来静默重刷。 */
    private async onSetting(): Promise<void> {
        await SettingPage.open();
        if (this.alive) await this.reload();
    }

    /** 改名铅笔 → 改名弹窗，回来静默重刷。 */
    private async onRename(): Promise<void> {
        const current = this.snapshot?.roleName ?? '';
        await RenamePage.open({ userData: { currentName: current } });
        if (this.alive) await this.reload();
    }

    /**
     * 兑换码「确定」：空输入 → 提示；成功 → 清空输入并提示；失败按 offline / failed 分开。
     */
    private async onRedeem(): Promise<void> {
        if (this.redeeming) return;
        const raw = this.redeemInput.string ?? '';
        if (!raw || raw.trim().length === 0) {
            Toast.show(PLAYER_INFO_TEXTS.redeemEmpty);
            return;
        }
        this.redeeming = true;
        try {
            const code = raw.trim();
            const result = await this.repo.redeem(code);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) {
                this.redeemInput.string = '';
                Toast.show(PLAYER_INFO_TEXTS.redeemSuccess);
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.redeemFailed));
            }
        } finally {
            this.redeeming = false;
        }
    }

    /** 「切换角色」——只提示（见文件头 ②）。 */
    private onLogout(): void {
        Toast.show(PLAYER_INFO_TEXTS.logoutNotWired);
    }

    /** 探针用：当前输入框里的兑换码。 */
    get redeemCode(): string {
        return this.redeemInput.string ?? '';
    }
}
