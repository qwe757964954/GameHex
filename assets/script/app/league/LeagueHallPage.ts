import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { HeadArt } from '../HeadArt';
import { LEAGUE_HALL_V2_ART, LEAGUE_MAIN_ART } from './LeagueArt';
import { loadLeagueCreateFlagFrames } from './LeagueBannerArt';
import {
    buildLeagueLogViews,
    buildLeagueMemberViews,
    buildLeagueMyRankView,
    buildLeagueRankViews,
    buildMemberCountText,
    isLeagueSearchId,
    leagueCreateBannerIndexOf,
    pickUnionListForSearch,
    resolveLeagueMemberActions,
    withLeagueLogDateDividers,
    LeaguePosition,
    type ILeagueLogDisplay,
    type ILeagueMemberView,
    type ILeagueMyRankTexts,
    type ILeagueMyRankView,
    type ILeagueOfficialRow,
    type ILeagueRankView,
    type ILeagueUnionView,
} from './LeagueTable';
import {
    leagueRepository,
    LeagueEditType,
    type ILeagueRepository,
    type ILeagueSnapshot,
    type LeagueRequestResult,
} from './LeagueRepository';
import { LeagueEditPage } from './LeagueEditPage';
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

/** 页签选中态只切底图（`alliance_hall_tab_*` 已烘焙文字与箭头）。 */
const TAB_UP_NODES = ['BgUp'] as const;
const TAB_DOWN_NODES = ['BgDown'] as const;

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

    @property({ type: Node, tooltip: 'InfoCard/Banner：创建联盟旗帜容器' })
    banner: Node = null;

    @property({ type: Sprite, tooltip: 'InfoCard/Banner/ColorIcon：旗面（按创建联盟 8 面旗）' })
    bannerColor: Sprite = null!;

    @property({ type: Label, tooltip: 'InfoCard/LabName：联盟名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'InfoCard/LabLvBg/LabLv：等级（Lv.N）' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'InfoCard/NoticeBg/LabNotice：公告（公告：...）' })
    noticeLabel: Label = null!;

    @property({ type: Label, tooltip: 'InfoCard/LabId：联盟 ID' })
    idLabel: Label = null!;

    @property({ type: Label, tooltip: 'InfoCard/LabWx：联系微信号' })
    wxLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'InfoCard/Progress/ProgressFill：经验进度填充' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'InfoCard/Progress/ProgressLabel：经验数值' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnBack：返回（关面板）' })
    backButton: Node = null;

    @property({ type: Node, tooltip: 'InfoCard/BtnMgr：管理（打开联盟管理页）' })
    mgrButton: Node = null;

    @property({ type: Node, tooltip: 'InfoCard/BtnHelp：帮助 ⇒ 打开等级预览' })
    helpButton: Node = null;

    @property({ type: Node, tooltip: 'InfoCard/BtnCopyId：复制联盟 ID' })
    copyIdButton: Node = null;

    @property({ type: Node, tooltip: 'InfoCard/BtnSet：编辑微信号（打开编辑信息）' })
    setButton: Node = null;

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

    @property({ type: Label, tooltip: 'TabDetail/MemberHeader/LabUserCount：联盟成员(N/M)' })
    memberCountLabel: Label = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabDetail/DetailList：成员列表' })
    memberList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabLog/LogList：动态列表' })
    logList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'TabAllServer/ServerList：全服联盟排行列表' })
    serverList: VirtualScrollView = null!;

    @property({ type: EditBox, tooltip: 'TabAllServer/Search/Input：联盟 ID 查询框（数字键盘）' })
    searchInput: EditBox = null!;

    @property({ type: LeagueOpsBar, tooltip: 'TabDetail/OpsBar：角色操作浮层' })
    opsBar: LeagueOpsBar = null!;

    @property({ type: Label, tooltip: 'TabAllServer/MyBar/MyRank：我的名次（第N名 / 未上榜）' })
    myRankLabel: Label = null!;

    @property({ type: Label, tooltip: 'TabAllServer/MyBar/MyName：我的联盟名 + Lv.N' })
    myNameLabel: Label = null!;

    @property({ type: Label, tooltip: 'TabAllServer/MyBar/MyPower：我的战力' })
    myPowerLabel: Label = null!;

    @property({ type: Label, tooltip: 'TabAllServer/MyBar/MyMember：我的成员数 N/M' })
    myMemberLabel: Label = null!;

    selectedTab = 0;

    private tabButtons: Node[] = [];

    private tabPages: Node[] = [];

    private flagFrames: (SpriteFrame | null)[] | null = null;
    private bannerRevision = 0;

    protected repository: ILeagueRepository = leagueRepository;

    private snapshot: ILeagueSnapshot | null = null;

    private memberRows: ILeagueMemberView[] = [];
    private logRows: ILeagueLogDisplay[] = [];
    private serverRows: ILeagueRankView[] = [];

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
        void this.applyBannerColor(LEAGUE_HALL_V2_ART.defaultFlagIndex);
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
        this.onClick(this.setButton, () => this.onEditWx());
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
        this.levelLabel.string = `${LEAGUE_TEXTS.hall.lvPrefix}${p.level}`;
        this.noticeLabel.string = `${LEAGUE_TEXTS.hall.noticePrefix}${p.notice}`;
        this.idLabel.string = `${LEAGUE_TEXTS.hall.idPrefix}${p.id}`;
        this.wxLabel.string = `${LEAGUE_TEXTS.hall.wxPrefix}${p.wxChat}`;
        this.applyProgress(p.exp, p.maxExp);
        this.memberCountLabel.string = buildMemberCountText(
            LEAGUE_TEXTS.member.countPrefix, p.memberCount, p.maxMemberCount,
        );
        this.myRankLabel.string = LEAGUE_TEXTS.hall.myRank.unranked;
        this.myNameLabel.string = `${p.name} ${LEAGUE_TEXTS.hall.lvPrefix}${p.level}`;
        this.myPowerLabel.string = `${LEAGUE_TEXTS.hall.powerPrefix}${p.exp}`;
        this.myMemberLabel.string = fillLeagueText(
            LEAGUE_TEXTS.hall.memberCountTemplate, p.memberCount, p.maxMemberCount,
        );
    }

    private applyHeader(snapshot: ILeagueSnapshot): void {
        const union = snapshot.myUnion;
        if (!union) {
            return;
        }
        this.nameLabel.string = union.name;
        this.levelLabel.string = `${LEAGUE_TEXTS.hall.lvPrefix}${union.level}`;
        const notice = union.notice || LEAGUE_TEXTS.hall.defaultNotice;
        this.noticeLabel.string = `${LEAGUE_TEXTS.hall.noticePrefix}${notice}`;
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

    /** 旗帜 = 创建联盟的 8 面旗（`league_create_flag_01..08`），按 `union.icon` 夹取。 */
    async applyBannerColor(iconIndex: number): Promise<void> {
        const revision = ++this.bannerRevision;
        let frames = this.flagFrames;
        if (!frames) {
            const loaded = await loadLeagueCreateFlagFrames();
            if (revision !== this.bannerRevision) return;
            frames = loaded;
            this.flagFrames = frames;
        }
        if (!this.node || !this.node.isValid) return;
        const index = leagueCreateBannerIndexOf(iconIndex);
        this.bannerColor.spriteFrame = frames[index] ?? null;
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
        this.logRows = snapshot
            ? withLeagueLogDateDividers(
                buildLeagueLogViews(snapshot.logs, LEAGUE_LOG_TEXTS),
                LEAGUE_TEXTS.hall.logDate,
                snapshot.now,
            )
            : [];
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
        this.serverRows = buildLeagueRankViews(rows, LEAGUE_RANK_TEXTS);
        this.refreshList(this.serverList, this.serverRows.length);
        this.applyMyRank(snapshot
            ? buildLeagueMyRankView(snapshot.unions, snapshot.myUnion, LEAGUE_MY_RANK_TEXTS)
            : null);
    }

    private applyMyRank(view: ILeagueMyRankView | null): void {
        this.myRankLabel.string = view ? view.rankText : LEAGUE_TEXTS.hall.myRank.unranked;
        this.myNameLabel.string = view && view.name
            ? `${view.name} ${view.levelText}`
            : '';
        this.myPowerLabel.string = view?.powerText ?? '';
        this.myMemberLabel.string = view?.memberText ?? '';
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

    /** 全服榜每行旗面同样走创建联盟旗帜。 */
    private async loadUnionBanner(row: LeagueUnionRow, view: ILeagueUnionView): Promise<void> {
        const token = row.bannerToken;
        if (!this.flagFrames) {
            const frames = await loadLeagueCreateFlagFrames();
            if (!row.isValid) return;
            this.flagFrames = frames;
        }
        const index = leagueCreateBannerIndexOf(view.icon);
        if (!row.isValid || token !== row.bannerToken) return;
        row.applyBanner(this.flagFrames[index] ?? null, token);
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

    private onEditWx(): void {
        if (this.opsBar.isOpen) {
            this.opsBar.hide();
            return;
        }
        const content = this.snapshot?.myUnion?.wxChat ?? '';
        void LeagueEditPage.open({ userData: { type: LeagueEditType.WX, content } });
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
    joinTag: LEAGUE_TEXTS.hall.logTags.join,
    leaveTag: LEAGUE_TEXTS.hall.logTags.leave,
} as const;

const LEAGUE_RANK_TEXTS = {
    levelSuffix: LEAGUE_TEXTS.hall.lvSuffix,
    leaderPrefix: LEAGUE_TEXTS.hall.rankLeaderPrefix,
    memberPrefix: '',
} as const;

const LEAGUE_MY_RANK_TEXTS: ILeagueMyRankTexts = {
    rankTemplate: LEAGUE_TEXTS.hall.myRank.rankTemplate,
    unranked: LEAGUE_TEXTS.hall.myRank.unranked,
    levelPrefix: LEAGUE_TEXTS.hall.lvPrefix,
    powerPrefix: LEAGUE_TEXTS.hall.powerPrefix,
    memberTemplate: LEAGUE_TEXTS.hall.memberCountTemplate,
};