import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { formatPowerText } from '../../core/math/CompactNumber';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { CommonTips } from '../common/CommonTips';
import { Toast } from '../common/Toast';
import { HeadArt } from '../HeadArt';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import { ChangeHeadItem } from './ChangeHeadItem';
import { HeadGridList } from './HeadGridList';
import {
    playerInfoRepository,
    type IHeadEntry,
    type IPlayerInfoRepository,
    type IPlayerInfoSnapshot,
    type IRenameCostInfo,
} from './PlayerInfoRepository';
import {
    checkRenameInput,
    expProgressOf,
    formatExpRatio,
    formatFreeRenameTips,
    formatLevel,
    formatRenameCostConfirm,
    formatServerDisplay,
    formatUid,
    isFreeRenamePage,
    PLATFORM_HEAD_ID,
    RenameInputState,
    sanitizePlayerName,
    writeFailText,
} from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { VolumeSlider } from './VolumeSlider';

const { ccclass, property } = _decorator;

/** `PlayerInfoPage.open()` 可选入参。 */
export interface IPlayerInfoParams {
    /** 已拥有的头像 `resId` 集合，不传按全部解锁（供单测 / 探针注入）。 */
    readonly ownedResIds?: ReadonlySet<number> | readonly number[] | null;
}

/**
 * 「个人信息」弹窗（合并玩家信息、直接改名、直接更换头像、系统音量设置、兑换码、切换角色）。
 *
 * 只服务「自己」；他人信息是独立 prefab `PlayerInfoOther`。
 *
 * 合并说明：
 * ① 昵称支持在玩家信息区内直接编辑；有免费次数显示绿色「免费」按钮并直接提交，否则显示金币消耗并弹二次确认。
 * ② 头像区支持 4 列 × 2 行窗口滚动，点击已解锁头像直接发起更换并同步顶部头像与「使用中」角标。
 * ③ 系统设置以 `AudioMgr` 为唯一真源，拖动音量条与点击开关实时写入并双向同步。
 * ④ 「切换角色」走平台 SDK 的选角页，登录链路暂无出口 ⇒ 只提示。
 */
@ccclass('PlayerInfoPage')
export class PlayerInfoPage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/PlayerInfo';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮（挂 cc.Button）' })
    closeButton: Node = null!;

    // ---------- 玩家信息与改名区 ----------
    @property({ type: Sprite, tooltip: 'PlayerCard/AvatarBox/HeadIcon：圆形头像图' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'PlayerCard/AvatarBox/LevelBadge/LevelText：头像左下角等级数字' })
    avatarLevelLabel: Label = null!;

    @property({ type: EditBox, tooltip: 'PlayerCard/NameInputBox/NameEditBox：内联昵称输入框' })
    nameInput: EditBox = null!;

    @property({ type: Node, tooltip: 'PlayerCard/RenameFreeBtn：免费改名按钮（剩余免费次数 > 0 时显示）' })
    renameFreeButton: Node = null!;

    @property({ type: Node, tooltip: 'PlayerCard/RenamePaidBtn：付费改名按钮（剩余免费次数 == 0 时显示）' })
    renamePaidButton: Node = null!;

    @property({ type: Sprite, tooltip: 'PlayerCard/RenamePaidBtn/CostIcon：付费改名消耗图标' })
    renameCostIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'PlayerCard/RenamePaidBtn/CostLabel：付费改名消耗数量' })
    renameCostLabel: Label = null!;

    @property({ type: Label, tooltip: 'PlayerCard/RenameTipsLabel：剩余免费次数文本' })
    renameTipsLabel: Label = null!;

    @property({ type: Label, tooltip: 'PlayerCard/PowerPill/PowerLabel：战力文本' })
    powerLabel: Label = null!;

    @property({ type: Label, tooltip: 'PlayerCard/LevelLabel：等级文本' })
    levelLabel: Label = null!;

    @property({ type: Node, tooltip: 'PlayerCard/ExpBar/ExpBg：经验条底（满宽，用来取宽度上限）' })
    expBg: Node = null!;

    @property({ type: Node, tooltip: 'PlayerCard/ExpBar/ExpFill：经验条填充（锚点 (0,1)，只改宽度）' })
    expFill: Node = null!;

    @property({ type: Label, tooltip: 'PlayerCard/ExpBar/ExpLabel：经验数值（`当前/上限`）' })
    expLabel: Label = null!;

    @property({ type: Label, tooltip: 'PlayerCard/UidLabel：玩家 ID 文本' })
    uidLabel: Label = null!;

    @property({ type: Label, tooltip: 'PlayerCard/ServerLabel：区服文本' })
    serverLabel: Label = null!;

    // ---------- 更换头像区 ----------
    @property({ type: HeadGridList, tooltip: 'AvatarSection/HeadList：4 列 × 2 行头像网格' })
    headGrid: HeadGridList = null!;

    // ---------- 系统设置区 ----------
    @property({ type: VolumeSlider, tooltip: 'SettingSection/MusicRow/MusicSlider：背景音乐滑动条' })
    musicSlider: VolumeSlider = null!;

    @property({ type: Node, tooltip: 'SettingSection/MusicRow/MusicSwitch：背景音乐开关按钮' })
    musicSwitch: Node = null!;

    @property({ type: Node, tooltip: 'MusicSwitch/OnBg：音乐开态绿底' })
    musicSwitchOnBg: Node = null!;

    @property({ type: Node, tooltip: 'MusicSwitch/OffBg：音乐关态灰底' })
    musicSwitchOffBg: Node = null!;

    @property({ type: Node, tooltip: 'MusicSwitch/OnThumb：音乐开态右侧滑块' })
    musicSwitchOnThumb: Node = null!;

    @property({ type: Node, tooltip: 'MusicSwitch/OffThumb：音乐关态左侧滑块' })
    musicSwitchOffThumb: Node = null!;

    @property({ type: VolumeSlider, tooltip: 'SettingSection/SoundRow/SoundSlider：背景音效滑动条' })
    soundSlider: VolumeSlider = null!;

    @property({ type: Node, tooltip: 'SettingSection/SoundRow/SoundSwitch：背景音效开关按钮' })
    soundSwitch: Node = null!;

    @property({ type: Node, tooltip: 'SoundSwitch/OnBg：音效开态绿底' })
    soundSwitchOnBg: Node = null!;

    @property({ type: Node, tooltip: 'SoundSwitch/OffBg：音效关态灰底' })
    soundSwitchOffBg: Node = null!;

    @property({ type: Node, tooltip: 'SoundSwitch/OnThumb：音效开态右侧滑块' })
    soundSwitchOnThumb: Node = null!;

    @property({ type: Node, tooltip: 'SoundSwitch/OffThumb：音效关态左侧滑块' })
    soundSwitchOffThumb: Node = null!;

    // ---------- 兑换码区 ----------
    @property({ type: EditBox, tooltip: 'RedeemSection/RedeemInput/RedeemEditBox：兑换码输入框' })
    redeemInput: EditBox = null!;

    @property({ type: Node, tooltip: 'RedeemSection/RedeemBtn：兑换码「确定」按钮' })
    redeemButton: Node = null!;

    // ---------- 底部 ----------
    @property({ type: Node, tooltip: 'LogoutBtn：「切换角色」按钮' })
    logoutButton: Node = null!;

    /**
     * 敏感词检查器（注入点）。`null` = 暂无内容安全出口 ⇒ 放行；返回 `false` 表示命中敏感词。
     */
    sensitiveChecker: ((name: string) => Promise<boolean>) | null = null;

    /** 数据端口；测试 / 探针可替换。 */
    private repo: IPlayerInfoRepository = playerInfoRepository;
    /** 当前玩家快照。 */
    private snapshot: IPlayerInfoSnapshot | null = null;
    /** 当前服务端昵称（判「是否未改」）。 */
    private currentRoleName = '';
    /** 改名消耗配置。 */
    private renameCost: IRenameCostInfo | null = null;
    /** 改名消耗金币图标（预加载避免闪烁）。 */
    private renameCoinIcon: SpriteFrame | null = null;
    /** 顶部头像图（异步取回，`present` 时写入）。 */
    private headFrame: SpriteFrame | null = null;
    /** 头像列表数据。 */
    private headEntries: readonly IHeadEntry[] = [];
    /** 头像 `resId` → 图缓存（铺界面之前全部 await 完，避免网格闪烁）。 */
    private headFrames = new Map<number, SpriteFrame | null>();
    /** 当前正在使用的头像 `resId`。 */
    private currentHeadId = PLATFORM_HEAD_ID;
    /** 解锁判定用的已拥有头像集合。 */
    private ownedHeadResIds: ReadonlySet<number> | readonly number[] | null = null;
    /** 每次取数递增，丢弃过期异步结果。 */
    private loadRevision = 0;
    /** 改名请求进行中（防连点）。 */
    private renaming = false;
    /** 换头像请求进行中（防连点）。 */
    private changingHead = false;
    /** 兑换码请求进行中（防连点）。 */
    private redeeming = false;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.renameFreeButton.on(Button.EventType.CLICK, this.onRenameFree, this);
        this.renamePaidButton.on(Button.EventType.CLICK, this.onRenamePaid, this);
        this.musicSwitch.on(Button.EventType.CLICK, this.onMusicSwitchClick, this);
        this.soundSwitch.on(Button.EventType.CLICK, this.onSoundSwitchClick, this);
        this.redeemButton.on(Button.EventType.CLICK, this.onRedeem, this);
        this.logoutButton.on(Button.EventType.CLICK, this.onLogout, this);

        this.nameInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onNameEditingEnd, this);

        this.headGrid.renderItem = (node: Node, dataIndex: number) => this.renderHeadItem(node, dataIndex);
        this.headGrid.onItemClick = (dataIndex: number) => {
            void this.onHeadItemClick(dataIndex);
        };

        this.musicSlider.onChanged = (v: number) => this.onVolumeChanged(v, true);
        this.soundSlider.onChanged = (v: number) => this.onVolumeChanged(v, false);
    }

    protected async onOpen(userData?: IPlayerInfoParams): Promise<void> {
        this.snapshot = null;
        this.currentRoleName = '';
        this.renameCost = null;
        this.renameCoinIcon = null;
        this.headFrame = null;
        this.headEntries = [];
        this.headFrames.clear();
        this.ownedHeadResIds = userData?.ownedResIds ?? null;

        AudioMgr.instance.init();
        this.presentAudio();
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        GameNet.instance.removeCaller(this);
        this.snapshot = null;
        this.currentRoleName = '';
        this.renameCost = null;
        this.renameCoinIcon = null;
        this.headFrame = null;
        this.headEntries = [];
        this.headFrames.clear();
        this.ownedHeadResIds = null;
        this.renaming = false;
        this.changingHead = false;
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
        const [snapshot, entries, renameCost] = await Promise.all([
            this.repo.loadSelf(),
            this.repo.loadHeads(this.ownedHeadResIds),
            this.repo.loadRenameCost(),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        // 图必须先 await 完再铺界面：网格、头像与改名消耗图标均为同步写入，避免闪一帧空图。
        const [frames, coinIcon] = await Promise.all([
            this.loadAllHeadFrames(entries),
            this.loadRenameCoinIcon(renameCost.coinIconPath),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        const headFrame = await this.resolveSelfHeadFrame(snapshot, entries, frames);
        if (!this.alive || revision !== this.loadRevision) return;

        this.snapshot = snapshot;
        this.currentRoleName = snapshot.roleName;
        this.renameCost = renameCost;
        this.renameCoinIcon = coinIcon;
        this.headEntries = entries;
        this.headFrames = frames;
        this.currentHeadId = snapshot.img;
        this.headFrame = headFrame;

        this.present(snapshot);
        this.headGrid.refreshList(this.headEntries.length);
        this.presentAudio();
    }

    /** 加载改名消耗金币图标（拿不到则留空，不阻断主流程）。 */
    private async loadRenameCoinIcon(path: string): Promise<SpriteFrame | null> {
        if (!path) return null;
        try {
            return await loadItemIconArt(path);
        } catch (error) {
            console.warn('[PlayerInfo] 改名消耗图标加载失败', path, error);
            return null;
        }
    }

    /** 并行拉取头像网格的所有贴图（失败记 `null`，格子保留底框）。 */
    private async loadAllHeadFrames(entries: readonly IHeadEntry[]): Promise<Map<number, SpriteFrame | null>> {
        const out = new Map<number, SpriteFrame | null>();
        await Promise.all(entries.map(async (entry) => {
            if (entry.id === PLATFORM_HEAD_ID) {
                out.set(entry.id, null);
                return;
            }
            const id = String(entry.id);
            out.set(entry.id, id ? await HeadArt.loadHeadFrame(id) : null);
        }));
        return out;
    }

    /**
     * 解析当前角色顶部头像图：优先复用已加载网格缓存；平台头像（`img == 0`）无远端加载器时落回表内首张头像。
     */
    private async resolveSelfHeadFrame(
        snapshot: IPlayerInfoSnapshot,
        entries: readonly IHeadEntry[],
        frames: ReadonlyMap<number, SpriteFrame | null>,
    ): Promise<SpriteFrame | null> {
        if (frames.has(snapshot.img)) {
            const cached = frames.get(snapshot.img) ?? null;
            if (cached) return cached;
        }
        const directId = String(snapshot.img);
        const direct = directId && snapshot.img > 0 ? await HeadArt.loadHeadFrame(directId) : null;
        if (direct) return direct;

        const first = entries.find((entry) => entry.id > 0);
        if (!first) return null;
        return frames.get(first.id) ?? HeadArt.loadHeadFrame(String(first.id));
    }

    // ---------- 铺界面 ----------

    private present(snapshot: IPlayerInfoSnapshot): void {
        const levelText = formatLevel(snapshot.level);
        const serverText = formatServerDisplay(snapshot.serverName, snapshot.serverId);

        this.headIcon.spriteFrame = this.headFrame;
        this.avatarLevelLabel.string = levelText;
        this.nameInput.string = snapshot.roleName;
        this.presentRename(snapshot.freeRenameCount);

        this.powerLabel.string = `${PLAYER_INFO_TEXTS.powerKey}${formatPowerText(snapshot.power)}`;
        this.levelLabel.string = `${PLAYER_INFO_TEXTS.levelKey}${levelText}`;
        this.uidLabel.string = `${PLAYER_INFO_TEXTS.uidKey}${formatUid(snapshot.roleId)}`;
        this.serverLabel.string = `${PLAYER_INFO_TEXTS.serverKey}${serverText}`;

        this.presentExp(snapshot);
    }

    /** 改名按钮免费 / 付费两态互斥与剩余免费次数提示。 */
    private presentRename(freeRenameCount: number): void {
        const free = isFreeRenamePage(freeRenameCount);
        this.renameFreeButton.active = free;
        this.renamePaidButton.active = !free;
        this.renameTipsLabel.string = formatFreeRenameTips(freeRenameCount);
        this.renameCostIcon.spriteFrame = this.renameCoinIcon;
        this.renameCostLabel.string = `x${this.renameCost?.gemCost ?? 0}`;
    }

    /**
     * 经验条：底槽与填充在 prefab 里同盒同锚点 (0,1)，只改填充宽度。
     *
     * 不用 `cc.ProgressBar`：它会回写 `barSprite.contentSize.width` 并把锚点强制成 (0, 0.5)。
     */
    private presentExp(snapshot: IPlayerInfoSnapshot): void {
        const full = Math.max(0, this.expBg.getComponent(UITransform).contentSize.width - 4);
        const fillUi = this.expFill.getComponent(UITransform);
        const ratio = expProgressOf(snapshot.exp, snapshot.expMax);
        this.expFill.active = ratio > 0;
        if (fillUi && full > 0 && ratio > 0) {
            fillUi.setContentSize(full * ratio, fillUi.contentSize.height);
        }
        this.expLabel.string = formatExpRatio(snapshot.exp, snapshot.expMax);
    }

    /** 铺头像网格一格（槽位复用，所有可见状态无条件全量写入）。 */
    private renderHeadItem(node: Node, dataIndex: number): void {
        const item = node.getComponent(ChangeHeadItem);
        const entry = this.headEntries[dataIndex];
        if (!item || !entry) return;

        item.dataIndex = dataIndex;
        item.setHead(this.headFrames.get(entry.id) ?? null);
        item.setSelected(entry.id === this.currentHeadId);
        item.setLocked(!entry.unlocked);
        item.setNew(false);
    }

    /** 全量铺音乐 / 音效开关与滑动条状态（以 `AudioMgr` 为唯一真源）。 */
    private presentAudio(): void {
        const mgr = AudioMgr.instance;
        const musicOn = mgr.isMusicOn();
        const soundOn = mgr.isSoundOn();

        this.presentSwitch(
            musicOn,
            this.musicSwitchOnBg,
            this.musicSwitchOffBg,
            this.musicSwitchOnThumb,
            this.musicSwitchOffThumb,
        );
        this.presentSwitch(
            soundOn,
            this.soundSwitchOnBg,
            this.soundSwitchOffBg,
            this.soundSwitchOnThumb,
            this.soundSwitchOffThumb,
        );

        // notify = false：外部状态回填，避免触发 onChanged 自激循环。
        this.musicSlider.setValue(mgr.getMusicVolume(), false);
        this.soundSlider.setValue(mgr.getSoundVolume(), false);
    }

    private presentSwitch(
        on: boolean,
        onBg: Node,
        offBg: Node,
        onThumb: Node,
        offThumb: Node,
    ): void {
        onBg.active = on;
        offBg.active = !on;
        onThumb.active = on;
        offThumb.active = !on;
    }

    // ============================================================
    // 交互：内联改名
    // ============================================================

    /** 昵称输入框失焦：过滤非法字符并做敏感词检查。 */
    private async onNameEditingEnd(): Promise<void> {
        if (!this.alive) return;
        const raw = this.nameInput.string ?? '';
        const name = sanitizePlayerName(raw);
        if (name !== raw) this.nameInput.string = name;
        if (!name) return;

        const passed = await this.checkSensitive(name);
        if (!this.alive || (this.nameInput.string ?? '') !== name) return;
        if (!passed) this.showSensitiveNameTip(name);
    }

    /** 「免费」改名按钮：三态校验通过后直接发请求。 */
    private async onRenameFree(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;
        await this.doRename(name);
    }

    /** 付费改名按钮：先弹二次确认再发请求；金币是否够由服务端判。 */
    private async onRenamePaid(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;

        const gemCost = this.renameCost?.gemCost ?? 0;
        await CommonTips.open({
            userData: {
                content: formatRenameCostConfirm(PLAYER_INFO_TEXTS.renameCostConfirm, gemCost),
                onSure: () => {
                    void this.doRename(name);
                },
            },
        });
    }

    /** 三态校验（空 / 未改 / 通过），命中前两态时弹提示并返回 `''`。 */
    private validatedName(): string {
        const raw = this.nameInput.string ?? '';
        const state = checkRenameInput(raw, this.currentRoleName);
        if (state === RenameInputState.Empty) {
            Toast.show(PLAYER_INFO_TEXTS.renameEmpty);
            return '';
        }
        if (state === RenameInputState.Unchanged) {
            Toast.show(PLAYER_INFO_TEXTS.renameSame);
            return '';
        }
        return sanitizePlayerName(raw);
    }

    private async checkSensitive(name: string): Promise<boolean> {
        if (!this.sensitiveChecker) return true;
        try {
            return await this.sensitiveChecker(name);
        } catch (error) {
            console.warn('[PlayerInfo] 敏感词检查失败，按放行处理', error);
            return true;
        }
    }

    private showSensitiveNameTip(checkedName: string): void {
        if (this.alive && this.nameInput.string === checkedName) {
            this.nameInput.string = PLAYER_INFO_TEXTS.renameSensitiveMask;
        }
        Toast.show(PLAYER_INFO_TEXTS.renameSensitive);
    }

    private async doRename(name: string): Promise<void> {
        if (this.renaming) return;
        this.renaming = true;
        try {
            const passed = await this.checkSensitive(name);
            if (!this.alive) return;
            if (!passed) {
                this.showSensitiveNameTip(name);
                return;
            }

            const result = await this.repo.rename(name, this);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) {
                Toast.show(PLAYER_INFO_TEXTS.renameSuccess);
                await this.reload();
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.renameRequestFailed));
            }
        } finally {
            this.renaming = false;
        }
    }

    // ============================================================
    // 交互：头像 / 音频 / 兑换码 / 关闭 / 切换角色
    // ============================================================

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /** 点击头像网格一格：直接更换头像（未解锁提示、同头像忽略、在途防连点）。 */
    private async onHeadItemClick(dataIndex: number): Promise<void> {
        if (this.changingHead) return;
        const entry = this.headEntries[dataIndex];
        if (!entry) return;

        if (!entry.unlocked) {
            Toast.show(PLAYER_INFO_TEXTS.changeHeadLocked);
            return;
        }
        if (entry.id === this.currentHeadId) return;

        this.changingHead = true;
        try {
            const result = await this.repo.changeHead(entry.id, this);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) {
                this.currentHeadId = entry.id;
                const nextFrame = this.headFrames.get(entry.id) ?? null;
                if (nextFrame) {
                    this.headFrame = nextFrame;
                    this.headIcon.spriteFrame = nextFrame;
                }
                this.headGrid.refreshList(this.headEntries.length);
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.changeHeadFailed));
            }
        } finally {
            this.changingHead = false;
        }
    }

    private onMusicSwitchClick(): void {
        const mgr = AudioMgr.instance;
        mgr.setMusicOn(!mgr.isMusicOn());
        this.presentAudio();
    }

    private onSoundSwitchClick(): void {
        const mgr = AudioMgr.instance;
        mgr.setSoundOn(!mgr.isSoundOn());
        this.presentAudio();
    }

    private onVolumeChanged(volume: number, isMusic: boolean): void {
        const mgr = AudioMgr.instance;
        if (isMusic) mgr.setMusicVolume(volume);
        else mgr.setSoundVolume(volume);
        this.presentAudio();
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
            const result = await this.repo.redeem(code, this);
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

    /** 「切换角色」——只提示（登录链路暂无选角页出口）。 */
    private onLogout(): void {
        Toast.show(PLAYER_INFO_TEXTS.logoutNotWired);
    }

    /** 探针用：当前昵称输入框内容。 */
    get nameInputText(): string {
        return this.nameInput.string ?? '';
    }

    /** 探针用：当前输入框里的兑换码。 */
    get redeemCode(): string {
        return this.redeemInput.string ?? '';
    }

    /** 探针用：当前选中的头像 `resId`。 */
    get selectedHeadId(): number {
        return this.currentHeadId;
    }

    /** 探针用：当前音乐 / 音效音量（直接读 `AudioMgr`）。 */
    get volumes(): { music: number; sound: number; musicOn: boolean; soundOn: boolean } {
        const mgr = AudioMgr.instance;
        return {
            music: mgr.getMusicVolume(),
            sound: mgr.getSoundVolume(),
            musicOn: mgr.isMusicOn(),
            soundOn: mgr.isSoundOn(),
        };
    }
}
