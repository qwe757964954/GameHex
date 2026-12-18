import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { formatPowerText } from '../../core/math/CompactNumber';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { PanelHeader } from '../common/PanelHeader';
import { Toast } from '../common/Toast';
import { HeadArt } from '../HeadArt';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import { ChangeHeadItem } from './ChangeHeadItem';
import { HeadGridList } from './HeadGridList';
import { PlayerInfoAudioSection } from './PlayerInfoAudioSection';
import {
    playerInfoRepository,
    type IHeadEntry,
    type IPlayerInfoRepository,
    type IPlayerInfoSnapshot,
    type IRenameCostInfo,
} from './PlayerInfoRepository';
import { PlayerInfoRedeemSection } from './PlayerInfoRedeemSection';
import { PlayerInfoRenameSection } from './PlayerInfoRenameSection';
import {
    expProgressOf,
    formatExpRatio,
    formatLevel,
    formatServerDisplay,
    formatUid,
    PLATFORM_HEAD_ID,
    writeFailText,
} from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { VolumeSlider } from './VolumeSlider';

const { ccclass, property } = _decorator;

export interface IPlayerInfoParams {
    readonly ownedResIds?: ReadonlySet<number> | readonly number[] | null;
}

@ccclass('PlayerInfoPage')
export class PlayerInfoPage extends PopupBase {
    static prefabPath = 'ui/PlayerInfo/PlayerInfo';

    @property({ type: PanelHeader, tooltip: 'TitlePlaque：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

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

    @property({ type: HeadGridList, tooltip: 'AvatarSection/HeadList：4 列 × 2 行头像网格' })
    headGrid: HeadGridList = null!;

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

    @property({ type: EditBox, tooltip: 'RedeemSection/RedeemInput/RedeemEditBox：兑换码输入框' })
    redeemInput: EditBox = null!;

    @property({ type: Node, tooltip: 'RedeemSection/RedeemBtn：兑换码「确定」按钮' })
    redeemButton: Node = null!;

    @property({ type: Node, tooltip: 'LogoutBtn：「切换角色」按钮' })
    logoutButton: Node = null!;

    private repo: IPlayerInfoRepository = playerInfoRepository;
    private audioSection: PlayerInfoAudioSection = null!;
    private renameSection: PlayerInfoRenameSection = null!;
    private redeemSection: PlayerInfoRedeemSection = null!;
    private currentRoleName = '';
    private renameCost: IRenameCostInfo | null = null;
    private headFrame: SpriteFrame | null = null;
    private headEntries: readonly IHeadEntry[] = [];
    private headFrames = new Map<number, SpriteFrame | null>();
    private currentHeadId = PLATFORM_HEAD_ID;
    private ownedHeadResIds: ReadonlySet<number> | readonly number[] | null = null;
    private loadRevision = 0;
    private changingHead = false;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());
        this.logoutButton.on(Button.EventType.CLICK, this.onLogout, this);

        this.headGrid.renderItem = (node: Node, dataIndex: number) => this.renderHeadItem(node, dataIndex);
        this.headGrid.onItemClick = (dataIndex: number) => {
            void this.onHeadItemClick(dataIndex);
        };

        this.audioSection = new PlayerInfoAudioSection({
            musicSlider: this.musicSlider,
            musicSwitch: this.musicSwitch,
            musicSwitchOnBg: this.musicSwitchOnBg,
            musicSwitchOffBg: this.musicSwitchOffBg,
            musicSwitchOnThumb: this.musicSwitchOnThumb,
            musicSwitchOffThumb: this.musicSwitchOffThumb,
            soundSlider: this.soundSlider,
            soundSwitch: this.soundSwitch,
            soundSwitchOnBg: this.soundSwitchOnBg,
            soundSwitchOffBg: this.soundSwitchOffBg,
            soundSwitchOnThumb: this.soundSwitchOnThumb,
            soundSwitchOffThumb: this.soundSwitchOffThumb,
        });
        this.audioSection.bind();

        this.renameSection = new PlayerInfoRenameSection(
            {
                editBox: this.nameInput,
                freeButton: this.renameFreeButton,
                paidButton: this.renamePaidButton,
                costLabel: this.renameCostLabel,
                costIcon: this.renameCostIcon,
                tipsLabel: this.renameTipsLabel,
            },
            {
                isAlive: () => this.alive,
                getRepo: () => this.repo,
                getCaller: () => this,
                getCurrentName: () => this.currentRoleName,
                getCost: () => this.renameCost,
                onRenamed: () => this.reload(),
            },
        );
        this.renameSection.bind();

        this.redeemSection = new PlayerInfoRedeemSection(this.redeemInput, this.redeemButton, {
            isAlive: () => this.alive,
            getRepo: () => this.repo,
            getCaller: () => this,
        });
        this.redeemSection.bind();
    }

    protected async onOpen(userData?: IPlayerInfoParams): Promise<void> {
        this.currentRoleName = '';
        this.renameCost = null;
        this.headFrame = null;
        this.headEntries = [];
        this.headFrames.clear();
        this.ownedHeadResIds = userData?.ownedResIds ?? null;
        this.currentHeadId = PLATFORM_HEAD_ID;
        this.changingHead = false;
        this.renameSection.reset();
        this.redeemSection.reset();

        this.audioSection.present();
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        GameNet.instance.removeCaller(this);
        this.currentRoleName = '';
        this.renameCost = null;
        this.headFrame = null;
        this.headEntries = [];
        this.headFrames.clear();
        this.ownedHeadResIds = null;
        this.currentHeadId = PLATFORM_HEAD_ID;
        this.changingHead = false;
        this.renameSection.reset();
        this.redeemSection.reset();
    }

    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    async refresh(): Promise<void> {
        await this.reload();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        const [snapshot, entries, renameCost] = await Promise.all([
            this.repo.loadSelf(),
            this.repo.loadHeads(this.ownedHeadResIds),
            this.repo.loadRenameCost(),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        const [frames, coinIcon] = await Promise.all([
            this.loadAllHeadFrames(entries),
            this.loadRenameCoinIcon(renameCost.coinIconPath),
        ]);
        if (!this.alive || revision !== this.loadRevision) return;

        const headFrame = await this.resolveSelfHeadFrame(snapshot, entries, frames);
        if (!this.alive || revision !== this.loadRevision) return;

        this.currentRoleName = snapshot.roleName;
        this.renameCost = renameCost;
        this.renameSection.setCoinIcon(coinIcon);
        this.headEntries = entries;
        this.headFrames = frames;
        this.currentHeadId = snapshot.img;
        this.headFrame = headFrame;

        this.present(snapshot);
        this.headGrid.refreshList(this.headEntries.length);
        this.audioSection.present();
    }

    private async loadRenameCoinIcon(path: string): Promise<SpriteFrame | null> {
        if (!path) return null;
        try {
            return await loadItemIconArt(path);
        } catch (error) {
            console.warn('[PlayerInfo] 改名消耗图标加载失败', path, error);
            return null;
        }
    }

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

    private present(snapshot: IPlayerInfoSnapshot): void {
        const levelText = formatLevel(snapshot.level);
        const serverText = formatServerDisplay(snapshot.serverName, snapshot.serverId);

        this.headIcon.spriteFrame = this.headFrame;
        this.avatarLevelLabel.string = levelText;
        this.renameSection.present(snapshot.roleName, snapshot.freeRenameCount, this.renameCost);

        this.powerLabel.string = `${PLAYER_INFO_TEXTS.powerKey}${formatPowerText(snapshot.power)}`;
        this.levelLabel.string = `${PLAYER_INFO_TEXTS.levelKey}${levelText}`;
        this.uidLabel.string = `${PLAYER_INFO_TEXTS.uidKey}${formatUid(snapshot.roleId)}`;
        this.serverLabel.string = `${PLAYER_INFO_TEXTS.serverKey}${serverText}`;

        this.presentExp(snapshot);
    }

    private presentExp(snapshot: IPlayerInfoSnapshot): void {
        const bgWidth = this.expBg.getComponent(UITransform).contentSize.width;
        const inset = Math.abs(this.expFill.position.x) * 2;
        const full = Math.max(0, bgWidth - inset);
        const fillUi = this.expFill.getComponent(UITransform);
        const ratio = expProgressOf(snapshot.exp, snapshot.expMax);
        this.expFill.active = ratio > 0;
        if (full > 0 && ratio > 0) {
            fillUi.setContentSize(full * ratio, fillUi.contentSize.height);
        }
        this.expLabel.string = formatExpRatio(snapshot.exp, snapshot.expMax);
    }

    private renderHeadItem(node: Node, dataIndex: number): void {
        const item = node.getComponent(ChangeHeadItem);
        const entry = this.headEntries[dataIndex];
        if (!entry) return;

        item.setHead(this.headFrames.get(entry.id) ?? null);
        item.setSelected(entry.id === this.currentHeadId);
        item.setLocked(!entry.unlocked);
        item.setNew(false);
    }

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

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
                this.headFrame = nextFrame;
                this.headIcon.spriteFrame = nextFrame;
                this.headGrid.refreshList(this.headEntries.length);
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.changeHeadFailed));
            }
        } finally {
            this.changingHead = false;
        }
    }

    private onLogout(): void {
        Toast.show(PLAYER_INFO_TEXTS.logoutNotWired);
    }

    get nameInputText(): string {
        return this.nameInput.string ?? '';
    }

    get redeemCode(): string {
        return this.redeemInput.string ?? '';
    }

    get selectedHeadId(): number {
        return this.currentHeadId;
    }

    get volumes(): { music: number; sound: number; musicOn: boolean; soundOn: boolean } {
        return this.audioSection.volumes;
    }
}
