import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { loadLeagueBannerFrames } from './LeagueBannerArt';
import { LeagueApplyListPage } from './LeagueApplyListPage';
import { openLeagueExitConfirm } from './LeagueExitConfirm';
import { LeagueEditPage } from './LeagueEditPage';
import {
    leagueRepository,
    LeagueEditType,
    type ILeagueRepository,
    type LeagueRequestResult,
} from './LeagueRepository';
import {
    buildLeagueMgrView,
    canApproveJoin,
    canEditUnion,
    leagueMgrPage,
    type ILeagueMgrTexts,
    type ILeagueMgrView,
} from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { copyLeagueText } from './LeagueClipboard';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const MGR_TEXTS: ILeagueMgrTexts = {
    idPrefix: LEAGUE_TEXTS.hall.idPrefix,
    contactPrefix: LEAGUE_TEXTS.hall.wxPrefix,
};

@ccclass('LeagueMgrPage')
export class LeagueMgrPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueMgr';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Sprite, tooltip: 'Banner/ColorIcon：旗面（按 icon 换图）' })
    bannerColor: Sprite = null!;

    @property({ type: Label, tooltip: 'LeagueName：联盟名（可点，改名字）' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueId：联盟 ID' })
    idLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueWx：联系微信号（可点，改微信号）' })
    wxLabel: Label = null!;

    @property({ type: Node, tooltip: 'CopyId：复制联盟 ID' })
    copyIdButton: Node = null;

    @property({ type: Node, tooltip: 'NameHot：联盟名的点击热区（无图）' })
    nameButton: Node = null;

    @property({ type: Node, tooltip: 'WxHot：微信号的点击热区（无图）' })
    wxButton: Node = null;

    @property({ type: Node, tooltip: 'DecBox：联盟宣言块（点它改宣言）' })
    declarationButton: Node = null;

    @property({ type: Node, tooltip: 'NoticeBox：联盟公告块（点它改公告）' })
    noticeButton: Node = null;

    @property({ type: Label, tooltip: 'DecBox/Content：宣言正文' })
    declarationLabel: Label = null!;

    @property({ type: Label, tooltip: 'NoticeBox/Content：公告正文' })
    noticeLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnMgr：申请管理（仅「是」页可见）' })
    mgrButton: Node = null;

    @property({ type: Node, tooltip: 'BtnQuit：退出联盟（仅「是」页可见，居左）' })
    quitButton: Node = null;

    @property({ type: Node, tooltip: 'BtnQuitOnly：退出联盟（仅「否」页可见，居中）' })
    quitOnlyButton: Node = null;

    @property({ type: Node, tooltip: 'QuickJoinBox：允许快速加入勾选框（仅「是」页可见）' })
    quickJoinButton: Node = null;

    @property({ type: Node, tooltip: 'QuickJoinBox/Check：勾（选中才显示）' })
    quickJoinCheck: Node = null;

    @property({ type: Node, tooltip: 'QuickJoinLabel：勾选框右侧的说明文字（仅「是」页可见）' })
    quickJoinLabel: Node = null!;

    private view: ILeagueMgrView | null = null;

    private actualJoin = false;

    private canApprove = false;

    private canEdit = false;

    private bannerFrames: (SpriteFrame | null)[] | null = null;
    private bannerRevision = 0;

    private revision = 0;
    private quitting = false;

    protected onInit(): void {

        this.header.bindClose(() => this.onCloseClick());

        this.bindClick(this.nameButton, () => this.openEditor(LeagueEditType.NAME, this.view?.name));
        this.bindClick(this.wxButton, () => this.openEditor(LeagueEditType.WX, this.view?.wxChat));
        this.bindClick(this.declarationButton,
            () => this.openEditor(LeagueEditType.DECLARATION, this.view?.declaration));
        this.bindClick(this.noticeButton,
            () => this.openEditor(LeagueEditType.NOTICE, this.view?.notice));

        this.bindClick(this.copyIdButton, () => this.onCopyId());
        this.bindClick(this.mgrButton, () => void LeagueApplyListPage.open());
        this.bindClick(this.quitButton, () => this.onQuitClick());
        this.bindClick(this.quitOnlyButton, () => this.onQuitClick());
        this.bindClick(this.quickJoinButton, () => this.toggleQuickJoin());
    }

    private onCopyId(): void {
        const id = this.view?.id ?? '';
        if (!id) {
            FW.showTip(fillLeagueText(LEAGUE_TEXTS.hall.copy.emptyTemplate, LEAGUE_TEXTS.hall.copy.unionId));
            return;
        }
        copyLeagueText(id);
    }

    protected async onOpen(): Promise<void> {
        this.quitting = false;
        await this.reload();
    }

    protected onReveal(): void {
        void this.reload();
    }

    protected onClose(): void {
        this.flushQuickJoin();
    }

    onDestroy(): void {
        super.onDestroy();
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.mgr.title;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;

        const snapshot = await this.repository.load();
        if (!this.alive || revision !== this.revision) return;

        this.canApprove = canApproveJoin(snapshot.myPosition, snapshot.officialPowers);
        this.canEdit = canEditUnion(snapshot.myPosition, snapshot.officialPowers);

        const view = buildLeagueMgrView(snapshot.myUnion, MGR_TEXTS);
        if (!view) {
            console.warn('[LeagueMgr] 未入盟 / 联盟数据未就绪，按老端口径直接关闭');
            this.close();
            return;
        }

        this.view = view;
        this.actualJoin = view.autoJoin;
        this.present(view);
    }

    private present(view: ILeagueMgrView): void {
        this.nameLabel.string = view.name;
        this.idLabel.string = view.idText;
        this.wxLabel.string = view.wxText;
        this.declarationLabel.string = view.declaration;
        this.noticeLabel.string = view.notice;
        void this.applyBannerColor(view.icon);
        this.applyPage(leagueMgrPage(this.canApprove));
        this.applyQuickJoin(this.actualJoin);
    }

    private applyPage(page: 0 | 1): void {
        const show = page === 1;
        this.setActive(this.mgrButton, show);
        this.setActive(this.quitButton, show);
        this.setActive(this.quickJoinButton, show);
        this.setActive(this.quickJoinLabel, show);
        this.setActive(this.quitOnlyButton, !show);
    }

    private applyQuickJoin(checked: boolean): void {
        this.setActive(this.quickJoinCheck, checked);
    }

    private async applyBannerColor(colorIndex: number): Promise<void> {
        const revision = ++this.bannerRevision;
        if (!this.bannerFrames) {
            const frames = await loadLeagueBannerFrames();
            if (!this.alive || revision !== this.bannerRevision) return;
            this.bannerFrames = frames;
        }
        const frame = this.bannerFrames[colorIndex] ?? null;
        this.bannerColor.spriteFrame = frame;
    }

    private openEditor(type: number, content: string | undefined): void {
        if (!this.canEdit) {
            console.warn('[LeagueMgr] 当前职位不能编辑联盟信息（老端此处静默）');
            return;
        }
        void LeagueEditPage.open({ userData: { type, content: content ?? '' } });
    }

    private onQuitClick(): void {
        openLeagueExitConfirm(() => {
            void this.quitUnion();
        });
    }

    private async quitUnion(): Promise<void> {
        if (this.quitting) return;
        this.quitting = true;
        this.close();
        try {
            const result = await this.repository.quit(this);
            if (result === NetRequestStatus.Ok) return;
            FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
        } catch (error) {
            console.warn('[LeagueMgr] 退出联盟失败', error);
            FW.showTip(LEAGUE_TEXTS.tip.failed);
        }
    }

    private toggleQuickJoin(): void {
        this.actualJoin = !this.actualJoin;
        this.applyQuickJoin(this.actualJoin);
    }

    private flushQuickJoin(): void {
        if (this.quitting) return;
        if (!this.canEdit) return;
        const saved = this.view?.autoJoin;
        if (saved === undefined) return;
        if (this.actualJoin === saved) return;
        void this.sendQuickJoin(this.actualJoin);
    }

    private async sendQuickJoin(quick: boolean): Promise<void> {
        const result: LeagueRequestResult = await this.repository.setQuickJoin(quick, this);
        if (result === NetRequestStatus.Ok) return;
        FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
    }

    private bindClick(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueMgr] 按钮节点缺失，点击不会生效');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueMgr] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private setActive(node: Node | null, active: boolean): void {
        if (node && node.isValid) node.active = active;
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
