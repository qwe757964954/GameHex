import { _decorator, Button, Label, Node, sp, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { HEAD_ART_ROOT, spriteFramePath } from '../../ArtPaths';
import {
    RANK_MATCH_EVENT,
    RankMatchAction,
    RankMatchMainTab,
    RankMatchRewardIconKind,
    RankMatchSection,
} from '../application/RankMatchEvents';
import type { IRankMatchViewState, RankMatchIntent } from '../application/RankMatchEvents';
import { RankMatchLeaderboardRow } from './RankMatchLeaderboardRow';
import { RankMatchOpponentRow } from './RankMatchOpponentRow';
import { RankMatchReportRow } from './RankMatchReportRow';
import { RANK_MATCH_THEME } from './RankMatchTheme';

const { ccclass, property } = _decorator;

const PROGRESS_FILL_MIN_WIDTH = 28;
const TIER_TRACK_DEFAULT_WIDTH = 280;
const MISSION_TRACK_DEFAULT_WIDTH = 272;
const MISSION_FILL_MIN_WIDTH = 18;
const HERO_PREVIEW_MODEL = 'skel/主角铁拳/tqzj';

@ccclass('RankMatchPage')
export class RankMatchPage extends PopupBase {
    static prefabPath = 'ui/adventure/RankMatch';

    @property(Button) closeButton: Button = null!;
    @property(Button) opponentsTabBtn: Button = null!;
    @property(Button) leaderboardTabBtn: Button = null!;
    @property(Button) seasonTabBtn: Button = null!;
    @property([Sprite]) mainTabSprites: Sprite[] = [];
    @property(SpriteFrame) tabActiveFrame: SpriteFrame = null!;
    @property(SpriteFrame) tabInactiveFrame: SpriteFrame = null!;
    @property([Sprite]) mainTabIconSprites: Sprite[] = [];
    @property([SpriteFrame]) mainTabIconFrames: SpriteFrame[] = [];

    @property(Node) opponentsView: Node = null!;
    @property(Node) leaderboardView: Node = null!;
    @property(Node) seasonView: Node = null!;
    @property(Node) reportLayer: Node = null!;

    @property(Label) pointValueLabel: Label = null!;
    @property(Label) powerValueLabel: Label = null!;
    @property(Label) rankValueLabel: Label = null!;
    @property(Label) previewTagLabel: Label = null!;
    @property(Label) seasonPillLabel: Label = null!;
    @property(Label) gradeBadgeLabel: Label = null!;
    @property(sp.Skeleton) heroPreview: sp.Skeleton = null!;

    @property(Label) challengeCountLabel: Label = null!;
    @property([RankMatchOpponentRow]) opponentRows: RankMatchOpponentRow[] = [];
    @property(Button) refreshBatchBtn: Button = null!;
    @property(Sprite) refreshBatchBg: Sprite = null!;
    @property(Label) refreshBatchLabel: Label = null!;
    @property(Button) lockedActionBtn: Button = null!;
    @property(Button) reportBtn: Button = null!;
    @property(Button) ruleBtn: Button = null!;
    @property(Button) infoBtn: Button = null!;

    @property(Label) leaderboardTitleLabel: Label = null!;
    @property([RankMatchLeaderboardRow]) leaderboardRows: RankMatchLeaderboardRow[] = [];
    @property([Node]) podiumEntries: Node[] = [];
    @property([Sprite]) podiumAvatarSprites: Sprite[] = [];
    @property([Label]) podiumNameLabels: Label[] = [];
    @property([Label]) podiumPointLabels: Label[] = [];
    @property(Node) leaderboardEmptyNode: Node = null!;
    @property(Label) leaderboardEmptyLabel: Label = null!;
    @property(Button) leaderboardPrevBtn: Button = null!;
    @property(Sprite) leaderboardPrevBg: Sprite = null!;
    @property(Label) leaderboardPageLabel: Label = null!;
    @property(Button) leaderboardNextBtn: Button = null!;
    @property(Sprite) leaderboardNextBg: Sprite = null!;
    @property(Node) myRankBarNode: Node = null!;
    @property(Label) myRankNumLabel: Label = null!;
    @property(Sprite) myRankAvatarSprite: Sprite = null!;
    @property(Label) myRankGradeLabel: Label = null!;
    @property(Label) myRankPointLabel: Label = null!;

    @property(Button) reportCloseBtn: Button = null!;
    @property(Label) reportTotalLabel: Label = null!;
    @property(Label) reportTotalValueLabel: Label = null!;
    @property(Label) reportWinRateLabel: Label = null!;
    @property(Label) reportWinRateValueLabel: Label = null!;
    @property(Label) reportStreakLabel: Label = null!;
    @property(Label) reportStreakValueLabel: Label = null!;
    @property(Button) attackSubTabBtn: Button = null!;
    @property(Button) defenseSubTabBtn: Button = null!;
    @property(Node) attackSubTabActiveBg: Node = null!;
    @property(Node) defenseSubTabActiveBg: Node = null!;
    @property(Label) attackSubTabLabel: Label = null!;
    @property(Label) defenseSubTabLabel: Label = null!;
    @property([RankMatchReportRow]) reportRows: RankMatchReportRow[] = [];
    @property(SpriteFrame) reportWinIconFrame: SpriteFrame = null!;
    @property(SpriteFrame) reportLoseIconFrame: SpriteFrame = null!;
    @property(Node) reportsEmptyNode: Node = null!;
    @property(Label) reportsEmptyLabel: Label = null!;
    @property(Button) reportsPrevBtn: Button = null!;
    @property(Sprite) reportsPrevBg: Sprite = null!;
    @property(Label) reportsPageLabel: Label = null!;
    @property(Button) reportsNextBtn: Button = null!;
    @property(Sprite) reportsNextBg: Sprite = null!;

    @property(Label) seasonTitleLabel: Label = null!;
    @property(Label) seasonCountdownLabel: Label = null!;
    @property(Label) currentGradeLabel: Label = null!;
    @property(Label) nextGradeLabel: Label = null!;
    @property(UITransform) progressTrackTransform: UITransform = null!;
    @property(UITransform) progressFillTransform: UITransform = null!;
    @property(Node) progressStarNode: Node = null!;
    @property(Label) progressValueLabel: Label = null!;
    @property(Label) tierCurrentLabel: Label = null!;
    @property(Label) tierNextLabel: Label = null!;
    @property(UITransform) tierProgressTrackTransform: UITransform = null!;
    @property(UITransform) tierProgressFillTransform: UITransform = null!;
    @property(Node) tierProgressStarNode: Node = null!;
    @property(Label) tierProgressValueLabel: Label = null!;
    @property([Sprite]) rewardIconSprites: Sprite[] = [];
    @property([Label]) rewardNameLabels: Label[] = [];
    @property(SpriteFrame) rewardChestFrame: SpriteFrame = null!;
    @property(SpriteFrame) rewardGemFrame: SpriteFrame = null!;
    @property(SpriteFrame) rewardShardFrame: SpriteFrame = null!;
    @property(Button) rewardPreviewBtn: Button = null!;
    @property(Button) seasonRulesBtn: Button = null!;
    @property([Node]) seasonTaskRows: Node[] = [];
    @property([Label]) seasonTaskTitleLabels: Label[] = [];
    @property([Label]) seasonTaskProgressLabels: Label[] = [];
    @property([UITransform]) seasonTaskTrackTransforms: UITransform[] = [];
    @property([UITransform]) seasonTaskFillTransforms: UITransform[] = [];
    @property([Button]) seasonTaskGoButtons: Button[] = [];
    @property([Sprite]) seasonTaskGoBgSprites: Sprite[] = [];
    @property([Label]) seasonTaskGoLabels: Label[] = [];
    @property(Node) achievedStampNode: Node = null!;

    @property(Node) statusBarNode: Node = null!;
    @property(Label) statusLabel: Label = null!;
    @property(Button) reloadBtn: Button = null!;
    @property(Node) overlayNode: Node = null!;
    @property(Label) overlayTitleLabel: Label = null!;
    @property(Label) overlayBodyLabel: Label = null!;
    @property(Button) overlayCloseBtn: Button = null!;
    @property(Button) overlayMaskBtn: Button = null!;

    private readonly buttonIntents = new Map<Button, RankMatchIntent>();
    private readonly challengeBtnRowIndex = new Map<Button, number>();
    private readonly opponentSlots: number[] = [];
    private readonly avatarCache = new Map<string, SpriteFrame>();
    private readonly assignedAvatarArt = new Map<Sprite, string>();
    private avatarRevision = 0;
    private heroPath = '';

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.bindIntent(this.opponentsTabBtn, RankMatchSection.Opponents);
        this.bindIntent(this.leaderboardTabBtn, RankMatchSection.Leaderboard);
        this.bindIntent(this.seasonTabBtn, RankMatchSection.Season);

        this.bindIntent(this.reportBtn, RankMatchSection.AttackReports);
        this.bindIntent(this.reportCloseBtn, RankMatchSection.Opponents);
        this.bindIntent(this.ruleBtn, RankMatchAction.ShowSeasonRules);
        this.bindIntent(this.infoBtn, RankMatchAction.ShowSeasonRules);

        this.bindIntent(this.refreshBatchBtn, RankMatchAction.RefreshOpponents);
        this.bindIntent(this.leaderboardPrevBtn, RankMatchAction.PreviousPage);
        this.bindIntent(this.leaderboardNextBtn, RankMatchAction.NextPage);
        this.bindIntent(this.attackSubTabBtn, RankMatchSection.AttackReports);
        this.bindIntent(this.defenseSubTabBtn, RankMatchSection.DefenseReports);
        this.bindIntent(this.reportsPrevBtn, RankMatchAction.PreviousPage);
        this.bindIntent(this.reportsNextBtn, RankMatchAction.NextPage);
        this.bindIntent(this.rewardPreviewBtn, RankMatchAction.ShowRewardPreview);
        this.bindIntent(this.seasonRulesBtn, RankMatchAction.ShowSeasonRules);
        this.bindIntent(this.reloadBtn, RankMatchAction.Reload);
        this.bindIntent(this.overlayCloseBtn, RankMatchAction.CloseOverlay);
        this.bindIntent(this.overlayMaskBtn, RankMatchAction.CloseOverlay);

        this.lockedActionBtn.interactable = false;

        for (let i = 0; i < this.opponentRows.length; i += 1) {
            const btn = this.opponentRows[i].challengeButton;
            this.challengeBtnRowIndex.set(btn, i);
            btn.node.on(Button.EventType.CLICK, this.onChallengeClick, this);
        }
        for (let i = 0; i < this.seasonTaskGoButtons.length; i += 1) {
            this.bindIntent(this.seasonTaskGoButtons[i], RankMatchSection.Opponents);
        }
    }

    protected onOpen(): void {
        void this.loadHeroPreview();
    }

    protected onClose(): void {
        this.avatarCache.clear();
        this.assignedAvatarArt.clear();
        this.heroPath = '';
    }

    render(state: IRankMatchViewState): void {
        this.avatarRevision += 1;
        const revision = this.avatarRevision;
        const activeTab = state.activeTab;
        const bottomTab = activeTab === RankMatchMainTab.Reports ? RankMatchMainTab.Opponents : activeTab;

        this.renderTabs(bottomTab);
        this.opponentsView.active = bottomTab === RankMatchMainTab.Opponents;
        this.leaderboardView.active = activeTab === RankMatchMainTab.Leaderboard;
        this.seasonView.active = activeTab === RankMatchMainTab.Season;
        this.reportLayer.active = activeTab === RankMatchMainTab.Reports;

        this.renderHeader(state);
        this.renderOpponents(state, revision);
        this.renderLeaderboard(state, revision);
        this.renderReports(state, revision);
        this.renderSeason(state);
        this.renderStatusAndOverlay(state);
    }

    private async loadHeroPreview(): Promise<void> {
        if (this.heroPath === HERO_PREVIEW_MODEL) {
            return;
        }
        const path = HERO_PREVIEW_MODEL;
        this.heroPath = path;
        this.heroPreview.node.active = false;
        try {
            const art = await this.assets.load(path, sp.SkeletonData);
            if (!this.isValid || this.resourceScope.disposed || this.heroPath !== path) {
                return;
            }
            this.heroPreview.skeletonData = art;
            this.heroPreview.node.active = true;
            this.heroPreview.setAnimation(0, 'idle', true);
        } catch (error) {
            if (!this.resourceScope.disposed && this.heroPath === path) {
                this.heroPath = '';
                console.warn('[RankMatchPage] hero preview', path, error);
            }
        }
    }

    private renderHeader(state: IRankMatchViewState): void {
        this.pointValueLabel.string = state.header.pointText;
        this.powerValueLabel.string = state.header.powerText;
        this.rankValueLabel.string = state.header.rankText;
        this.previewTagLabel.node.active = state.header.previewLabel.length > 0;
        this.previewTagLabel.string = state.header.previewLabel;
        this.seasonPillLabel.string = state.season.shortTitleText;
        this.gradeBadgeLabel.string = state.header.gradeName;
    }

    private renderTabs(activeTab: RankMatchMainTab): void {
        const order: readonly RankMatchMainTab[] = [
            RankMatchMainTab.Opponents,
            RankMatchMainTab.Leaderboard,
            RankMatchMainTab.Season,
        ];
        const activeIndex = Math.max(0, order.indexOf(activeTab));
        for (let i = 0; i < this.mainTabSprites.length; i += 1) {
            const active = i === activeIndex;
            this.mainTabSprites[i].spriteFrame = active ? this.tabActiveFrame : this.tabInactiveFrame;
        }
        for (let i = 0; i < this.mainTabIconSprites.length; i += 1) {
            const active = i === activeIndex;
            this.mainTabIconSprites[i].spriteFrame = this.mainTabIconFrames[2 * i + (active ? 0 : 1)];
        }
    }

    private renderOpponents(state: IRankMatchViewState, revision: number): void {
        this.challengeCountLabel.string = state.opponents.challengeLeftText;
        const info = state.opponents.refreshInfoText;
        this.refreshBatchLabel.string = info.startsWith('免费换批')
            ? `换一批(免费${info.replace('免费换批', '').trim()})`
            : state.opponents.refreshButtonText;
        this.applyButtonState(this.refreshBatchBtn, this.refreshBatchBg, state.opponents.canRefresh);

        this.opponentSlots.length = this.opponentRows.length;
        for (let i = 0; i < this.opponentRows.length; i += 1) {
            const row = this.opponentRows[i];
            const data = state.opponents.rows[i];
            const visible = Boolean(data);
            row.node.active = visible;
            if (!visible) {
                this.opponentSlots[i] = 0;
                continue;
            }
            this.opponentSlots[i] = data.slot;
            row.render(data);
            this.applyAvatar(row.avatarSprite, data.avatarArt, revision);
        }
    }

    private renderLeaderboard(state: IRankMatchViewState, revision: number): void {
        this.leaderboardTitleLabel.string = state.season.seasonTitle;

        for (let i = 0; i < this.leaderboardRows.length; i += 1) {
            const row = this.leaderboardRows[i];
            const data = state.leaderboard.rows[i];
            const visible = Boolean(data);
            row.node.active = visible;
            if (!visible) {
                continue;
            }
            row.render(data);
            this.applyAvatar(row.avatarSprite, data.avatarArt, revision);
        }

        for (let i = 0; i < this.podiumEntries.length; i += 1) {
            const data = state.leaderboard.rows[i];
            const visible = Boolean(data);
            this.podiumEntries[i].active = visible;
            if (!visible) {
                continue;
            }
            if (i < this.podiumNameLabels.length) {
                this.podiumNameLabels[i].string = data.name;
            }
            if (i < this.podiumPointLabels.length) {
                this.podiumPointLabels[i].string = data.pointText;
            }
            if (i < this.podiumAvatarSprites.length) {
                this.applyAvatar(this.podiumAvatarSprites[i], data.avatarArt, revision);
            }
        }

        const showEmpty = state.activeTab === RankMatchMainTab.Leaderboard && state.emptyText.length > 0;
        this.leaderboardEmptyNode.active = showEmpty;
        if (showEmpty) {
            this.leaderboardEmptyLabel.string = state.emptyText;
        }

        const self = state.leaderboard.myRank;
        this.myRankBarNode.active = Boolean(self);
        if (self) {
            this.myRankNumLabel.string = self.rankText;
            this.myRankGradeLabel.string = self.nameText;
            this.myRankPointLabel.string = self.pointText;
            this.applyAvatar(this.myRankAvatarSprite, self.avatarArt, revision);
        }

        this.leaderboardPageLabel.string = state.leaderboard.pageText;
        this.applyButtonState(this.leaderboardPrevBtn, this.leaderboardPrevBg, state.leaderboard.canGoBack);
        this.applyButtonState(this.leaderboardNextBtn, this.leaderboardNextBg, state.leaderboard.canGoNext);
    }

    private renderReports(state: IRankMatchViewState, revision: number): void {
        this.applyReportStat(this.reportTotalLabel, this.reportTotalValueLabel, state.reports.totalText);
        this.applyReportStat(this.reportWinRateLabel, this.reportWinRateValueLabel, state.reports.winRateText);
        this.applyReportStat(this.reportStreakLabel, this.reportStreakValueLabel, state.reports.streakText);

        const isAttack = state.reports.isAttack;
        this.applySubTabStyle(this.attackSubTabActiveBg, this.attackSubTabLabel, isAttack);
        this.applySubTabStyle(this.defenseSubTabActiveBg, this.defenseSubTabLabel, !isAttack);

        for (let i = 0; i < this.reportRows.length; i += 1) {
            const row = this.reportRows[i];
            const data = state.reports.rows[i];
            const visible = Boolean(data);
            row.node.active = visible;
            if (!visible) {
                continue;
            }
            row.render(data, this.reportWinIconFrame, this.reportLoseIconFrame);
            this.applyAvatar(row.avatarSprite, data.avatarArt, revision);
        }

        const showEmpty = state.activeTab === RankMatchMainTab.Reports && state.emptyText.length > 0;
        this.reportsEmptyNode.active = showEmpty;
        if (showEmpty) {
            this.reportsEmptyLabel.string = state.emptyText;
        }

        this.reportsPageLabel.string = state.reports.pageText;
        this.applyReportPagerButtonState(this.reportsPrevBtn, this.reportsPrevBg, state.reports.canGoBack);
        this.applyReportPagerButtonState(this.reportsNextBtn, this.reportsNextBg, state.reports.canGoNext);
    }

    private applyReportStat(prefixLabel: Label, valueLabel: Label, text: string): void {
        const spaceIndex = text.indexOf(' ');
        if (spaceIndex > 0) {
            prefixLabel.string = text.slice(0, spaceIndex);
            valueLabel.string = text.slice(spaceIndex + 1);
        } else {
            prefixLabel.string = text;
            valueLabel.string = '';
        }
    }

    private applySubTabStyle(activeBg: Node, label: Label, active: boolean): void {
        activeBg.active = active;
        label.color = active ? RANK_MATCH_THEME.subTabActiveText : RANK_MATCH_THEME.subTabInactiveText;
        label.enableOutline = active;
    }

    private applyReportPagerButtonState(button: Button, bg: Sprite, enabled: boolean): void {
        button.interactable = enabled;
        bg.color = enabled ? RANK_MATCH_THEME.buttonEnabledTint : RANK_MATCH_THEME.reportPagerDisabledTint;
    }

    private renderSeason(state: IRankMatchViewState): void {
        const season = state.season;
        this.seasonTitleLabel.string = season.seasonTitle;
        this.seasonCountdownLabel.string = season.countdownText;
        this.currentGradeLabel.string = season.currentGradeText;
        this.nextGradeLabel.string = season.nextGradeText;
        this.tierCurrentLabel.string = season.currentGradeShort;
        this.tierNextLabel.string = season.nextGradeShort;
        this.applyProgress(
            this.progressTrackTransform,
            this.progressFillTransform,
            this.progressStarNode,
            this.progressValueLabel,
            season.progressRatio,
            season.progressText,
            PROGRESS_FILL_MIN_WIDTH,
            TIER_TRACK_DEFAULT_WIDTH,
        );
        this.applyProgress(
            this.tierProgressTrackTransform,
            this.tierProgressFillTransform,
            this.tierProgressStarNode,
            this.tierProgressValueLabel,
            season.progressRatio,
            season.progressText,
            PROGRESS_FILL_MIN_WIDTH,
            TIER_TRACK_DEFAULT_WIDTH,
        );

        for (let i = 0; i < this.rewardIconSprites.length; i += 1) {
            const reward = season.rewards[i];
            const visible = Boolean(reward);
            const cardNode = this.rewardIconSprites[i].node.parent;
            if (cardNode) {
                cardNode.active = visible;
            }
            if (!visible) {
                continue;
            }
            this.rewardIconSprites[i].spriteFrame = this.rewardIconFrameOf(reward.iconKind);
            if (i < this.rewardNameLabels.length) {
                this.rewardNameLabels[i].string = reward.label;
            }
        }

        for (let i = 0; i < this.seasonTaskRows.length; i += 1) {
            const task = season.tasks[i];
            const visible = Boolean(task);
            this.seasonTaskRows[i].active = visible;
            if (!visible) {
                continue;
            }
            this.seasonTaskTitleLabels[i].string = task.title;
            this.seasonTaskProgressLabels[i].string = task.progressText;
            const taskTrackWidth = this.seasonTaskTrackTransforms[i].width > 0
                ? this.seasonTaskTrackTransforms[i].width
                : MISSION_TRACK_DEFAULT_WIDTH;
            const taskRatio = Math.max(0, Math.min(1, task.ratio));
            const taskFillWidth = taskRatio <= 0
                ? 0
                : Math.max(MISSION_FILL_MIN_WIDTH, Math.round(taskTrackWidth * taskRatio));
            this.seasonTaskFillTransforms[i].node.active = taskFillWidth > 0;
            this.seasonTaskFillTransforms[i].width = taskFillWidth;
            if (i < this.seasonTaskGoButtons.length) {
                const button = this.seasonTaskGoButtons[i];
                button.interactable = !task.achieved;
                if (i < this.seasonTaskGoBgSprites.length) {
                    this.seasonTaskGoBgSprites[i].color = task.achieved
                        ? RANK_MATCH_THEME.buttonDisabledTint
                        : RANK_MATCH_THEME.buttonEnabledTint;
                }
                if (i < this.seasonTaskGoLabels.length) {
                    this.seasonTaskGoLabels[i].string = task.achieved ? '已完成' : '前往';
                }
            }
        }
        this.achievedStampNode.active = season.showAchievedStamp;
    }

    private renderStatusAndOverlay(state: IRankMatchViewState): void {
        const hasStatus = state.status.length > 0;
        const feedback = hasStatus ? state.status : state.notice;
        this.statusBarNode.active = feedback.length > 0;
        this.statusLabel.string = feedback;
        this.reloadBtn.node.active = hasStatus && state.canReload;
        this.reloadBtn.interactable = state.canReload;

        const hasOverlay = Boolean(state.overlay);
        this.overlayNode.active = hasOverlay;
        if (state.overlay) {
            this.overlayTitleLabel.string = state.overlay.title;
            this.overlayBodyLabel.string = state.overlay.body;
        }
    }

    private rewardIconFrameOf(kind: RankMatchRewardIconKind): SpriteFrame {
        switch (kind) {
            case RankMatchRewardIconKind.Chest:
                return this.rewardChestFrame;
            case RankMatchRewardIconKind.Gem:
                return this.rewardGemFrame;
            case RankMatchRewardIconKind.Shard:
                return this.rewardShardFrame;
        }
    }

    private applyProgress(
        track: UITransform,
        fill: UITransform,
        star: Node,
        value: Label,
        ratio: number,
        text: string,
        minFillWidth: number,
        defaultTrackWidth: number,
    ): void {
        const trackWidth = track.width > 0 ? track.width : defaultTrackWidth;
        const clampedRatio = Math.max(0, Math.min(1, ratio));
        const fillWidth = clampedRatio <= 0
            ? 0
            : Math.max(minFillWidth, Math.round(trackWidth * clampedRatio));
        fill.node.active = fillWidth > 0;
        fill.width = fillWidth;
        const starPos = star.position;
        star.setPosition(-trackWidth / 2 + fillWidth, starPos.y, starPos.z);
        value.string = text;
    }

    private applyButtonState(button: Button, bg: Sprite, enabled: boolean): void {
        button.interactable = enabled;
        bg.color = enabled ? RANK_MATCH_THEME.buttonEnabledTint : RANK_MATCH_THEME.buttonDisabledTint;
    }

    private applyAvatar(sprite: Sprite, artName: string, revision: number): void {
        if (!artName) {
            return;
        }
        if (this.assignedAvatarArt.get(sprite) === artName && sprite.spriteFrame) {
            return;
        }
        const cached = this.avatarCache.get(artName);
        if (cached) {
            this.assignedAvatarArt.set(sprite, artName);
            sprite.spriteFrame = cached;
            return;
        }
        void this.loadAvatarFrame(sprite, artName, revision);
    }

    private async loadAvatarFrame(sprite: Sprite, artName: string, revision: number): Promise<void> {
        const scope = this.resourceScope;
        try {
            const frame = await this.assets.load(spriteFramePath(HEAD_ART_ROOT, artName), SpriteFrame);
            if (!this.isValid || scope.disposed || this.avatarRevision !== revision) {
                return;
            }
            this.avatarCache.set(artName, frame);
            this.assignedAvatarArt.set(sprite, artName);
            sprite.spriteFrame = frame;
        } catch (error) {
            if (!this.isValid || scope.disposed) {
                return;
            }
            console.warn(`[RankMatchPage] 头像加载失败: ${artName}`, error);
        }
    }

    private bindIntent(button: Button, intent: RankMatchIntent): void {
        this.buttonIntents.set(button, intent);
        button.node.on(Button.EventType.CLICK, this.onActionClick, this);
    }

    private onActionClick(button: Button): void {
        const intent = this.buttonIntents.get(button);
        if (intent !== undefined) {
            EventMgr.instance.emit(RANK_MATCH_EVENT.intent, intent, this);
        }
    }

    private onChallengeClick(button: Button): void {
        const rowIndex = this.challengeBtnRowIndex.get(button);
        if (rowIndex === undefined) {
            return;
        }
        const slot = this.opponentSlots[rowIndex];
        if (slot > 0) {
            EventMgr.instance.emit(
                RANK_MATCH_EVENT.intent,
                { action: RankMatchAction.Challenge, slot },
                this,
            );
        }
    }
}