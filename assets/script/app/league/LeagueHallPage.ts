import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { HeadArt } from '../HeadArt';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { LEAGUE_HALL_ART, LEAGUE_MAIN_ART, leagueBannerArt } from './LeagueArt';
import { loadLeagueBannerFrames } from './LeagueBannerArt';
import {
    buildLeagueLogViews,
    buildLeagueMemberViews,
    buildLeagueUnionViews,
    buildMemberCountText,
    isLeagueSearchId,
    pickUnionListForSearch,
    resolveLeagueMemberActions,
    LeaguePosition,
    type ILeagueLogView,
    type ILeagueMemberView,
    type ILeagueOfficialRow,
    type ILeagueUnionView,
} from './LeagueTable';
import { leagueRepository, type ILeagueRepository, type ILeagueSnapshot, type LeagueRequestResult } from './LeagueRepository';
import { LeagueInfoPage } from './LeagueInfoPage';
import { LeagueLevelPreviewPage } from './LeagueLevelPreviewPage';
import { LeagueLogRow } from './LeagueLogRow';
import { LeagueMemberRow } from './LeagueMemberRow';
import { LeagueMgrPage } from './LeagueMgrPage';
import { LeagueOpsBar, LeagueOpsAction } from './LeagueOpsBar';
import { LeagueUnionRow } from './LeagueUnionRow';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { copyLeagueText } from './LeagueClipboard';
import { CommonTips } from '../common/CommonTips';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const TAB_UP_NODES = ['BgUp', 'IconUp'] as const;
const TAB_DOWN_NODES = ['BgDown', 'IconDown'] as const;

const PROGRESS_FULL_WIDTH = 383;

const TAB_DETAIL = 0;
const TAB_LOG = 1;
const OPS_BAR_CENTER_OFFSET = 50;

const OPS_BAR_FALLBACK_Y = 35;

const _rowWorld = new Vec3();
const _pageLocal = new Vec3();

@ccclass('LeagueHallPage')
export class LeagueHallPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueHall';

    @property({ type: Node, tooltip: 'Banner：联盟旗帜容器' })
    banner: Node = null;

    @property({ type: Sprite, tooltip: 'Banner/ColorIcon：旗面' })
    bannerColor: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Banner/Frame：选中态外框' })
    bannerFrame: Sprite = null;

    @property({ type: Label, tooltip: 'LabName：联盟名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabLv：等级' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabNotice：公告' })
    noticeLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabId：联盟 ID' })
    idLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabWx：联系微信号' })
    wxLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Progress/ProgressFill：经验进度填充' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'Progress/ProgressLabel：经验数值' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnBack：返回（关面板）' })
    backButton: Node = null;

    @property({ type: Node, tooltip: 'BtnMgr：管理（子面板未落地 ⇒ 提示）' })
    mgrButton: Node = null;

    @property({ type: Node, tooltip: 'BtnHelp：帮助 ⇒ 打开等级预览' })
    helpButton: Node = null;

    @property({ type: Node, tooltip: 'BtnCopyId：复制联盟 ID（老端未接线 ⇒ 提示）' })
    copyIdButton: Node = null;

    @property({ type: Node, tooltip: 'BtnCopyWx：复制联系微信（老端未接线 ⇒ 提示）' })
    copyWxButton: Node = null;

    @property({ type: Node, tooltip: 'TabAllServer/Search/BtnSearch：全服联盟查询' })
    searchButton: Node = null;

    @property({ type: Node, tooltip: 'BtnDetail：页签「详情」' })
    tabDetailButton: Node = null;

    @property({ type: Node, tooltip: 'BtnLog：页签「动态」' })
    tabLogButton: Node = null;

    @property({ type: Node, tooltip: 'BtnAllServer：页签「全服联盟」' })
    tabAllServerButton: Node = null;

    @property({ type: Node, tooltip: 'TabDetail：详情内容容器' })
    tabDetailPage: Node = null!;

    @property({ type: Node, tooltip: 'TabLog：动态内容容器' })
    tabLogPage: Node = null;

    @property({ type: Node, tooltip: 'TabAllServer：全服联盟内容容器' })
    tabAllServerPage: Node = null;

    @property({ type: Label, tooltip: 'TabDetail/LabUserCount：联盟成员(N/M)' })
    memberCountLabel: Label = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabDetail/DetailList：成员列表' })
    memberList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabLog/LogList：动态列表' })
    logList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabAllServer/ServerList：全服联盟列表' })
    serverList: VirtualScrollView = null!;

    @property({ type: EditBox, tooltip: 'TabAllServer/Search/Input：联盟 ID 查询框（数字键盘）' })
    searchInput: EditBox = null!;

    @property({ type: LeagueOpsBar, tooltip: 'TabDetail/OpsBar：角色操作浮层' })
    opsBar: LeagueOpsBar = null!;

    selectedTab = 0;

    private tabButtons: Node[] = [];

    private tabPages: Node[] = [];

    private bannerFrames: (SpriteFrame | null)[] | null = null;
    private bannerRevision = 0;

    protected repository: ILeagueRepository = leagueRepository;

    private snapshot: ILeagueSnapshot | null = null;

    private memberRows: ILeagueMemberView[] = [];
    private logRows: ILeagueLogView[] = [];
    private serverRows: ILeagueUnionView[] = [];

    private officialPowers: ReadonlyMap<number, ILeagueOfficialRow> = new Map();

    private selectedMember: ILeagueMemberView | null = null;

    private tabRequested: boolean[] = [false, false, false];

    private revision = 0;

    private bound = false;
    private listsBound = false;

    onLoad(): void {
        this.ensureBound();
        this.applyHeaderPlaceholder();
        this.applyTabState(this.selectedTab);
        void this.applyBannerColor(LEAGUE_MAIN_ART.bannerDefaultColor);
        void this.applyTabIconArt();
    }

    protected onOpen(): void {
        this.ensureBound();
        void this.activateTab(this.selectedTab);
    }

    protected onClose(): void {
        this.opsBar.hide();
    }

    onDestroy(): void {
        super.onDestroy();
    }

    private ensureBound(): void {
        if (!this.tabButtons.length) {
            this.tabButtons = [this.tabDetailButton, this.tabLogButton, this.tabAllServerButton];
            this.tabPages = [this.tabDetailPage, this.tabLogPage, this.tabAllServerPage];
        }
        this.bindButtons();
        this.bindLists();
    }

    private bindButtons(): void {
        if (this.bound) return;
        this.bound = true;

        this.onClick(this.backButton, () => this.close());
        this.onClick(this.mgrButton, () => void LeagueMgrPage.open());
        this.onClick(this.helpButton, () => this.openLevelPreview());
        this.onClick(this.copyIdButton, () => this.onCopyId());
        this.onClick(this.copyWxButton, () => this.onCopyWx());
        this.onClick(this.searchButton, () => void this.onSearchClick());

        for (let index = 0; index < this.tabButtons.length; index += 1) {
            const button = this.tabButtons[index];
            const target = index;
            this.onClick(button, () => this.selectTab(target));
        }
    }

    private bindLists(): void {
        if (!this.listsBound) {
            this.listsBound = true;

            this.memberList.renderItemFn = (node, index) => this.renderMemberRow(node, index);
            this.memberList.onItemClickFn = (node, index) => this.onMemberClick(node, index);
            this.logList.renderItemFn = (node, index) => this.renderLogRow(node, index);
            this.serverList.renderItemFn = (node, index) => this.renderServerRow(node, index);
            this.serverList.onItemClickFn = (node, index) => this.onUnionClick(node, index);

            const input = this.searchInput;
            if (input) {
                input.node.on('text-changed', this.onSearchTextChanged, this);
            }
        }

        this.opsBar.onSelect = (action) => this.onOpsAction(action);
    }

    private onClick(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueHall] 按钮节点缺失，点击不会生效');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueHall] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    selectTab(index: number): void {
        this.applyTabState(index);
        void this.activateTab(this.selectedTab);
    }

    private applyTabState(index: number): void {
        const clamped = Math.min(Math.max(Math.trunc(index), 0), LEAGUE_TEXTS.hall.tabs.length - 1);
        this.selectedTab = clamped;
        for (let i = 0; i < this.tabPages.length; i += 1) {
            const page = this.tabPages[i];
            if (page) page.active = i === clamped;
        }
        for (let i = 0; i < this.tabButtons.length; i += 1) {
            this.applyTabButtonState(this.tabButtons[i], i === clamped);
        }
        this.opsBar.hide();
        this.selectedMember = null;
    }

    private applyTabButtonState(button: Node | null, selected: boolean): void {
        if (!button) return;
        for (const name of TAB_UP_NODES) {
            const node = button.getChildByName(name);
            if (node) node.active = !selected;
        }
        for (const name of TAB_DOWN_NODES) {
            const node = button.getChildByName(name);
            if (node) node.active = selected;
        }
    }

    private async activateTab(index: number): Promise<void> {
        const revision = ++this.revision;

        if (!this.tabRequested[index]) {
            const result = await this.requestTab(index);
            if (!this.alive || revision !== this.revision) return;
            if (result !== NetRequestStatus.Ok) {
                this.reportResult(result);
                return;
            }
            this.tabRequested[index] = true;
        }

        const snapshot = await this.repository.load();
        if (!this.alive || revision !== this.revision) return;
        this.applySnapshot(snapshot, index);
    }

    private requestTab(index: number): Promise<LeagueRequestResult> {
        if (index === TAB_DETAIL) return this.repository.requestDetail(this);
        if (index === TAB_LOG) return this.repository.requestLog(this);
        return this.repository.requestList(this);
    }

    private applySnapshot(snapshot: ILeagueSnapshot, index: number): void {
        this.snapshot = snapshot;
        this.officialPowers = snapshot.officialPowers;
        this.applyHeader(snapshot);
        this.presentTab(index);
    }

    private async reloadCurrentTab(): Promise<void> {
        const revision = ++this.revision;
        const index = this.selectedTab;
        const snapshot = await this.repository.load();
        if (!this.alive || revision !== this.revision) return;
        this.applySnapshot(snapshot, index);
    }

    private presentTab(index: number): void {
        if (index === TAB_DETAIL) this.presentMembers();
        else if (index === TAB_LOG) this.presentLogs();
        else this.presentUnions();
    }

    private applyHeaderPlaceholder(): void {
        const p = LEAGUE_TEXTS.hall.placeholder;
        this.nameLabel.string = p.name;
        this.levelLabel.string = `${p.level}${LEAGUE_TEXTS.hall.lvSuffix}`;
        this.noticeLabel.string = p.notice;
        this.idLabel.string = `${LEAGUE_TEXTS.hall.idPrefix}${p.id}`;
        this.wxLabel.string = `${LEAGUE_TEXTS.hall.wxPrefix}${p.wxChat}`;
        this.applyProgress(p.exp, p.maxExp);
        this.memberCountLabel.string = buildMemberCountText(
            LEAGUE_TEXTS.member.countPrefix, p.memberCount, p.maxMemberCount,
        );
    }

    private applyHeader(snapshot: ILeagueSnapshot): void {
        const union = snapshot.myUnion;
        if (!union) {
            return;
        }
        this.nameLabel.string = union.name;
        this.levelLabel.string = `${union.level}${LEAGUE_TEXTS.hall.lvSuffix}`;
        this.noticeLabel.string = union.notice;
        this.idLabel.string = `${LEAGUE_TEXTS.hall.idPrefix}${union.id}`;
        this.wxLabel.string = `${LEAGUE_TEXTS.hall.wxPrefix}${union.wxChat}`;
        this.memberCountLabel.string = buildMemberCountText(
            LEAGUE_TEXTS.member.countPrefix, union.count, union.maxCount,
        );
        this.applyProgress(union.exp, snapshot.myMaxExp);
        void this.applyBannerColor(union.icon);
    }

    applyProgress(exp: number, maxExp: number): void {
        const safeMax = maxExp > 0 ? maxExp : 1;
        const ratio = Math.min(Math.max(exp / safeMax, 0), 1);
        const uit = this.progressFill.node.getComponent(UITransform);
        uit.setContentSize(Math.max(PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
        this.progressLabel.string = `${exp}/${maxExp}`;
    }

    async applyBannerColor(colorIndex: number): Promise<void> {
        const revision = ++this.bannerRevision;
        if (!this.bannerFrames) {
            const frames = await loadLeagueBannerFrames();
            if (!this.alive || revision !== this.bannerRevision) return;
            this.bannerFrames = frames;
        }
        const frame = this.bannerFrames[colorIndex] ?? null;
        this.bannerColor.spriteFrame = frame;
    }

    private async applyTabIconArt(): Promise<void> {
        const upBg = await loadArt(LEAGUE_HALL_ART.tabUp, LEAGUE_ART_ROOT);
        const downBg = await loadArt(LEAGUE_HALL_ART.tabDown, LEAGUE_ART_ROOT);
        if (!this.alive) return;

        for (let index = 0; index < this.tabButtons.length; index += 1) {
            const button = this.tabButtons[index];
            if (!button) continue;
            const arts = LEAGUE_HALL_ART.tabArts[index];
            const [upIcon, downIcon] = await Promise.all([
                loadArt(arts.up, LEAGUE_HALL_ART.tabIconRoot),
                loadArt(arts.down, LEAGUE_HALL_ART.tabIconRoot),
            ]);
            if (!this.alive) return;
            setSprite(button.getChildByName('BgUp'), upBg);
            setSprite(button.getChildByName('BgDown'), downBg);
            setSprite(button.getChildByName('IconUp'), upIcon);
            setSprite(button.getChildByName('IconDown'), downIcon);
        }
    }

    private presentMembers(): void {
        const snapshot = this.snapshot;
        this.memberRows = snapshot
            ? buildLeagueMemberViews(snapshot.members, snapshot.now, LEAGUE_OFFLINE_TEXTS)
            : [];
        this.refreshList(this.memberList, this.memberRows.length);
    }

    private renderMemberRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueMemberRow);
        const view = this.memberRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
        void this.loadMemberAvatar(row, view);
    }

    private async loadMemberAvatar(row: LeagueMemberRow, view: ILeagueMemberView): Promise<void> {
        const token = row.avatarToken;
        const frame = await HeadArt.loadHeadFrame(view.img);
        if (!row.isValid) return;
        row.applyAvatar(frame, token);
    }

    private onMemberClick(node: Node, index: number): void {
        if (this.opsBar.isOpen) {
            this.opsBar.hide();
            return;
        }
        const view = this.memberRows[index];
        if (!view) return;
        const myPosition = this.snapshot?.myPosition ?? 0;
        const actions = resolveLeagueMemberActions(myPosition, view.position, this.officialPowers);
        this.selectedMember = view;
        this.opsBar.show(actions, this.placeOpsBar(node));
    }

    private placeOpsBar(rowNode: Node): number {
        const rowTransform = rowNode.getComponent(UITransform);
        const pageTransform = this.tabDetailPage.getComponent(UITransform);
        if (!rowTransform || !pageTransform) return OPS_BAR_FALLBACK_Y;
        rowTransform.convertToWorldSpaceAR(Vec3.ZERO, _rowWorld);
        pageTransform.convertToNodeSpaceAR(_rowWorld, _pageLocal);
        return _pageLocal.y - OPS_BAR_CENTER_OFFSET;
    }

    private presentLogs(): void {
        const snapshot = this.snapshot;
        this.logRows = snapshot ? buildLeagueLogViews(snapshot.logs, LEAGUE_LOG_TEXTS) : [];
        this.refreshList(this.logList, this.logRows.length);
    }

    private renderLogRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueLogRow);
        const view = this.logRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
    }

    private presentUnions(): void {
        const snapshot = this.snapshot;
        const key = this.searchInput.string ?? '';
        const rows = snapshot
            ? pickUnionListForSearch(snapshot.unions, this.repository.cachedSearch(key))
            : [];
        this.serverRows = buildLeagueUnionViews(rows, LEAGUE_UNION_TEXTS);
        this.refreshList(this.serverList, this.serverRows.length);
    }

    private renderServerRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueUnionRow);
        const view = this.serverRows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
        void this.loadUnionBanner(row, view);
    }

    private async loadUnionBanner(row: LeagueUnionRow, view: ILeagueUnionView): Promise<void> {
        const token = row.bannerToken;
        const frame = await loadArt(leagueBannerArt(view.icon), LEAGUE_ART_ROOT);
        if (!row.isValid) return;
        row.applyBanner(frame, token);
    }

    private onSearchTextChanged(): void {
        const input = this.searchInput;
        if (!isLeagueSearchId(input.string)) input.string = '';
    }

    private async onSearchClick(): Promise<void> {
        if (this.opsBar.isOpen) {
            this.opsBar.hide();
            return;
        }
        const key = this.searchInput.string ?? '';
        if (!key) {
            FW.showTip(LEAGUE_TEXTS.tip.inputUnionId);
            return;
        }
        const revision = ++this.revision;
        const result = await this.repository.search(key, this);
        if (!this.alive || revision !== this.revision) return;
        this.reportResult(result);
        this.presentUnions();
    }

    private onUnionClick(_node: Node, index: number): void {
        if (this.opsBar.isOpen) {
            this.opsBar.hide();
            return;
        }
        const view = this.serverRows[index];
        if (!view) return;
        void LeagueInfoPage.open({ userData: { union: view } });
    }

    private onOpsAction(action: LeagueOpsAction): void {
        const view = this.selectedMember;
        this.selectedMember = null;
        if (!view) return;
        switch (action) {
            case LeagueOpsAction.Show:
                this.onShowMember(view);
                return;
            case LeagueOpsAction.ToLeader:
                void this.runMemberOp((id) => this.repository.appointLeader(id, this), view);
                return;
            case LeagueOpsAction.ToAdmin:
                void this.runMemberOp((id) => this.repository.appointAdmin(id, this), view);
                return;
            case LeagueOpsAction.UnAdmin:
                void this.runMemberOp((id) => this.repository.dismissAdmin(id, this), view);
                return;
            case LeagueOpsAction.Kick:
                void this.runMemberOp((id) => this.repository.kick(id, this), view);
                return;
            default:
                return;
        }
    }

    private onCopyId(): void {
        this.copyField(this.snapshot?.myUnion?.id ?? '', LEAGUE_TEXTS.hall.copy.unionId);
    }

    private onCopyWx(): void {
        this.copyField(this.snapshot?.myUnion?.wxChat ?? '', LEAGUE_TEXTS.hall.copy.wxChat);
    }

    private copyField(value: string, label: string): void {
        if (!value) {
            FW.showTip(fillLeagueText(LEAGUE_TEXTS.hall.copy.emptyTemplate, label));
            return;
        }
        copyLeagueText(value);
    }

    private onShowMember(view: ILeagueMemberView): void {
        if (view.roleId === this.snapshot?.selfRoleId) {
            FW.showTip(LEAGUE_TEXTS.tip.viewSelf);
            return;
        }
        this.showMemberCard(view);
    }

    private showMemberCard(view: ILeagueMemberView): void {
        const card = LEAGUE_TEXTS.hall.memberCard;
        const positionText = view.position === LeaguePosition.LEADER
            ? LEAGUE_TEXTS.position.leader
            : view.position === LeaguePosition.ADMIN
                ? LEAGUE_TEXTS.position.admin
                : card.member;
        const lines = [
            fillLeagueText(card.nameLine, view.name),
            fillLeagueText(card.levelLine, view.levelText),
            fillLeagueText(card.powerLine, view.powerText),
            fillLeagueText(card.positionLine, positionText),
            fillLeagueText(card.contributeLine, view.contributeText),
            fillLeagueText(card.statusLine, view.timeText),
        ];
        void CommonTips.open({
            userData: { title: card.title, content: lines.join('\n'), showCancel: false },
        });
    }

    private async runMemberOp(
        send: (memberId: string) => Promise<LeagueRequestResult>,
        view: ILeagueMemberView,
    ): Promise<void> {
        const revision = ++this.revision;
        const result = await send(view.roleId);
        if (!this.alive || revision !== this.revision) return;
        this.reportResult(result);
        if (result === NetRequestStatus.Ok) await this.reloadCurrentTab();
    }

    private reportResult(result: LeagueRequestResult): void {
        if (result === NetRequestStatus.Ok) return;
        FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
    }

    private openLevelPreview(): void {
        void LeagueLevelPreviewPage.open({});
    }

    private refreshList(list: VirtualScrollView | null, count: number): void {
        if (!list || !list.isValid) return;
        list.refreshList(count);
        list.scrollToTop(false);
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    static bannerBaseArt(): string {
        return LEAGUE_MAIN_ART.bannerBase;
    }
    static bannerFrameArt(): string {
        return LEAGUE_MAIN_ART.bannerFrame;
    }
}

const LEAGUE_OFFLINE_TEXTS = {
    onlineText: LEAGUE_TEXTS.member.online,
    days: LEAGUE_TEXTS.offline.days,
    hours: LEAGUE_TEXTS.offline.hours,
    minutes: LEAGUE_TEXTS.offline.minutes,
} as const;

const LEAGUE_LOG_TEXTS = {
    join: LEAGUE_TEXTS.log.join,
    kick: LEAGUE_TEXTS.log.kick,
    quit: LEAGUE_TEXTS.log.quit,
} as const;

const LEAGUE_UNION_TEXTS = {
    levelSuffix: LEAGUE_TEXTS.hall.lvSuffix,
    leaderPrefix: LEAGUE_TEXTS.union.leaderPrefix,
    memberPrefix: LEAGUE_TEXTS.union.memberPrefix,
} as const;

function setSprite(node: Node | null, frame: SpriteFrame | null): void {
    if (!node || !frame) return;
    const sprite = node.getComponent(Sprite);
    if (sprite) sprite.spriteFrame = frame;
}
