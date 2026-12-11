import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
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
const PROGRESS_TRACK_DEFAULT_WIDTH = 496;

@ccclass('RankMatchPage')
export class RankMatchPage extends PopupBase {
    static prefabPath = 'ui/adventure/RankMatch';

    // Shared header & chrome
    @property(Button) closeButton: Button = null!;
    @property(Label) pointValueLabel: Label = null!;
    @property(Label) rankValueLabel: Label = null!;
    @property(Label) previewTagLabel: Label = null!;

    // 4 main tabs
    @property(Button) opponentsTabBtn: Button = null!;
    @property(Button) leaderboardTabBtn: Button = null!;
    @property(Button) reportsTabBtn: Button = null!;
    @property(Button) seasonTabBtn: Button = null!;
    @property([Sprite]) mainTabSprites: Sprite[] = [];
    @property([Label]) mainTabLabels: Label[] = [];
    @property(Node) activeTabStarNode: Node = null!;
    @property(SpriteFrame) tabActiveFrame: SpriteFrame = null!;
    @property(SpriteFrame) tabInactiveFrame: SpriteFrame = null!;

    // 4 tab content roots
    @property(Node) opponentsView: Node = null!;
    @property(Node) leaderboardView: Node = null!;
    @property(Node) reportsView: Node = null!;
    @property(Node) seasonView: Node = null!;

    // Opponents tab
    @property(Label) challengeCountLabel: Label = null!;
    @property(Label) freeRefreshLabel: Label = null!;
    @property([RankMatchOpponentRow]) opponentRows: RankMatchOpponentRow[] = [];
    @property(Button) refreshBatchBtn: Button = null!;
    @property(Sprite) refreshBatchBg: Sprite = null!;
    @property(Label) refreshBatchLabel: Label = null!;
    @property(Button) lockedActionBtn: Button = null!;

    // Leaderboard tab
    @property([RankMatchLeaderboardRow]) leaderboardRows: RankMatchLeaderboardRow[] = [];
    @property([SpriteFrame]) rankMedalFrames: SpriteFrame[] = [];
    @property(Node) myRankBarNode: Node = null!;
    @property(Label) myRankNumLabel: Label = null!;
    @property(Sprite) myRankAvatarSprite: Sprite = null!;
    @property(Label) myRankNameLabel: Label = null!;
    @property(Label) myRankPointLabel: Label = null!;
    @property(Button) leaderboardPrevBtn: Button = null!;
    @property(Sprite) leaderboardPrevBg: Sprite = null!;
    @property(Button) leaderboardNextBtn: Button = null!;
    @property(Sprite) leaderboardNextBg: Sprite = null!;

    // Reports tab
    @property(Button) attackSubTabBtn: Button = null!;
    @property(Button) defenseSubTabBtn: Button = null!;
    @property(Node) attackSubTabActiveBg: Node = null!;
    @property(Node) defenseSubTabActiveBg: Node = null!;
    @property(Label) attackSubTabLabel: Label = null!;
    @property(Label) defenseSubTabLabel: Label = null!;
    @property([RankMatchReportRow]) reportRows: RankMatchReportRow[] = [];
    @property(SpriteFrame) reportWinIconFrame: SpriteFrame = null!;
    @property(SpriteFrame) reportLoseIconFrame: SpriteFrame = null!;
    @property(SpriteFrame) wreathWinFrame: SpriteFrame = null!;
    @property(SpriteFrame) wreathLoseFrame: SpriteFrame = null!;
    @property(Button) reportsPrevBtn: Button = null!;
    @property(Sprite) reportsPrevBg: Sprite = null!;
    @property(Button) reportsNextBtn: Button = null!;
    @property(Sprite) reportsNextBg: Sprite = null!;

    // Season tab
    @property(Label) seasonTitleLabel: Label = null!;
    @property(Label) seasonCountdownLabel: Label = null!;
    @property(Label) currentGradeLabel: Label = null!;
    @property(Label) nextGradeLabel: Label = null!;
    @property(UITransform) progressTrackTransform: UITransform = null!;
    @property(UITransform) progressFillTransform: UITransform = null!;
    @property(Node) progressStarNode: Node = null!;
    @property(Label) progressValueLabel: Label = null!;
    @property([Sprite]) rewardIconSprites: Sprite[] = [];
    @property([Label]) rewardNameLabels: Label[] = [];
    @property(SpriteFrame) rewardChestFrame: SpriteFrame = null!;
    @property(SpriteFrame) rewardGemFrame: SpriteFrame = null!;
    @property(SpriteFrame) rewardShardFrame: SpriteFrame = null!;
    @property(Button) rewardPreviewBtn: Button = null!;
    @property(Button) seasonRulesBtn: Button = null!;
    @property([Label]) seasonTaskLabels: Label[] = [];
    @property(Node) achievedStampNode: Node = null!;

    // Status & Empty & Overlay
    @property(Node) emptyStateNode: Node = null!;
    @property(Label) emptyStateLabel: Label = null!;
    @property(Node) statusBarNode: Node = null!;
    @property(Label) statusLabel: Label = null!;
    @property(Button) reloadBtn: Button = null!;
    @property(Node) overlayNode: Node = null!;
    @property(Label) overlayTitleLabel: Label = null!;
    @property(Label) overlayBodyLabel: Label = null!;
    @property(Button) overlayCloseBtn: Button = null!;

    private readonly buttonIntents = new Map<Button, RankMatchIntent>();
    private readonly challengeBtnRowIndex = new Map<Button, number>();
    private readonly opponentSlots: number[] = [];
    private readonly avatarCache = new Map<string, SpriteFrame>();
    private readonly assignedAvatarArt = new Map<Sprite, string>();
    private avatarRevision = 0;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.bindIntent(this.opponentsTabBtn, RankMatchSection.Opponents);
        this.bindIntent(this.leaderboardTabBtn, RankMatchSection.Leaderboard);
        this.bindIntent(this.reportsTabBtn, RankMatchSection.AttackReports);
        this.bindIntent(this.seasonTabBtn, RankMatchSection.Season);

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

        this.lockedActionBtn.interactable = false;

        for (let i = 0; i < this.opponentRows.length; i += 1) {
            const btn = this.opponentRows[i].challengeButton;
            this.challengeBtnRowIndex.set(btn, i);
            btn.node.on(Button.EventType.CLICK, this.onChallengeClick, this);
        }
    }

    protected onClose(): void {
        this.avatarCache.clear();
        this.assignedAvatarArt.clear();
    }

    render(state: IRankMatchViewState): void {
        this.avatarRevision += 1;
        const revision = this.avatarRevision;

        this.renderHeader(state);
        this.renderTabs(state.activeTab);
        this.renderOpponents(state, revision);
        this.renderLeaderboard(state, revision);
        this.renderReports(state, revision);
        this.renderSeason(state);
        this.renderStatusAndOverlay(state);
    }

    private renderHeader(state: IRankMatchViewState): void {
        this.pointValueLabel.string = state.header.pointText;
        this.rankValueLabel.string = state.header.rankText;
        this.previewTagLabel.node.active = state.header.previewLabel.length > 0;
        this.previewTagLabel.string = state.header.previewLabel;
    }

    private renderTabs(activeTab: RankMatchMainTab): void {
        const order: readonly RankMatchMainTab[] = [
            RankMatchMainTab.Opponents,
            RankMatchMainTab.Leaderboard,
            RankMatchMainTab.Reports,
            RankMatchMainTab.Season,
        ];
        const activeIndex = Math.max(0, order.indexOf(activeTab));

        for (let i = 0; i < this.mainTabSprites.length; i += 1) {
            const active = i === activeIndex;
            this.mainTabSprites[i].spriteFrame = active ? this.tabActiveFrame : this.tabInactiveFrame;
            if (i < this.mainTabLabels.length) {
                this.mainTabLabels[i].color = active
                    ? RANK_MATCH_THEME.tabActiveText
                    : RANK_MATCH_THEME.tabInactiveText;
            }
        }
        if (activeIndex < this.mainTabSprites.length) {
            const tabPos = this.mainTabSprites[activeIndex].node.position;
            const starPos = this.activeTabStarNode.position;
            this.activeTabStarNode.setPosition(tabPos.x, starPos.y, starPos.z);
        }

        this.opponentsView.active = activeTab === RankMatchMainTab.Opponents;
        this.leaderboardView.active = activeTab === RankMatchMainTab.Leaderboard;
        this.reportsView.active = activeTab === RankMatchMainTab.Reports;
        this.seasonView.active = activeTab === RankMatchMainTab.Season;
    }

    private renderOpponents(state: IRankMatchViewState, revision: number): void {
        this.challengeCountLabel.string = state.opponents.challengeLeftText;
        this.freeRefreshLabel.string = state.opponents.refreshInfoText;
        this.refreshBatchLabel.string = state.opponents.refreshButtonText;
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
        for (let i = 0; i < this.leaderboardRows.length; i += 1) {
            const row = this.leaderboardRows[i];
            const data = state.leaderboard.rows[i];
            const visible = Boolean(data);
            row.node.active = visible;
            if (!visible) {
                continue;
            }
            row.render(data, this.rankMedalFrames);
            this.applyAvatar(row.avatarSprite, data.avatarArt, revision);
        }

        const self = state.leaderboard.myRank;
        this.myRankBarNode.active = Boolean(self);
        if (self) {
            this.myRankNumLabel.string = self.rankText;
            this.myRankNameLabel.string = self.nameText;
            this.myRankPointLabel.string = self.pointText;
            this.applyAvatar(this.myRankAvatarSprite, self.avatarArt, revision);
        }

        this.applyButtonState(this.leaderboardPrevBtn, this.leaderboardPrevBg, state.leaderboard.canGoBack);
        this.applyButtonState(this.leaderboardNextBtn, this.leaderboardNextBg, state.leaderboard.canGoNext);
    }

    private renderReports(state: IRankMatchViewState, revision: number): void {
        const isAttack = state.reports.isAttack;
        this.attackSubTabActiveBg.active = isAttack;
        this.defenseSubTabActiveBg.active = !isAttack;
        this.attackSubTabLabel.color = isAttack
            ? RANK_MATCH_THEME.subTabActiveText
            : RANK_MATCH_THEME.subTabInactiveText;
        this.defenseSubTabLabel.color = !isAttack
            ? RANK_MATCH_THEME.subTabActiveText
            : RANK_MATCH_THEME.subTabInactiveText;

        for (let i = 0; i < this.reportRows.length; i += 1) {
            const row = this.reportRows[i];
            const data = state.reports.rows[i];
            const visible = Boolean(data);
            row.node.active = visible;
            if (!visible) {
                continue;
            }
            row.render(
                data,
                this.reportWinIconFrame,
                this.reportLoseIconFrame,
                this.wreathWinFrame,
                this.wreathLoseFrame,
            );
            this.applyAvatar(row.avatarSprite, data.avatarArt, revision);
        }

        this.applyButtonState(this.reportsPrevBtn, this.reportsPrevBg, state.reports.canGoBack);
        this.applyButtonState(this.reportsNextBtn, this.reportsNextBg, state.reports.canGoNext);
    }

    private renderSeason(state: IRankMatchViewState): void {
        const season = state.season;
        this.seasonTitleLabel.string = season.seasonTitle;
        this.seasonCountdownLabel.string = season.countdownText;
        this.currentGradeLabel.string = season.currentGradeText;
        this.nextGradeLabel.string = season.nextGradeText;
        this.progressValueLabel.string = season.progressText;

        const trackWidth = this.progressTrackTransform.width > 0
            ? this.progressTrackTransform.width
            : PROGRESS_TRACK_DEFAULT_WIDTH;
        const clampedRatio = Math.max(0, Math.min(1, season.progressRatio));
        const fillWidth = clampedRatio <= 0
            ? 0
            : Math.max(PROGRESS_FILL_MIN_WIDTH, Math.round(trackWidth * clampedRatio));
        this.progressFillTransform.node.active = fillWidth > 0;
        this.progressFillTransform.width = fillWidth;
        const starPos = this.progressStarNode.position;
        this.progressStarNode.setPosition(-trackWidth / 2 + fillWidth, starPos.y, starPos.z);

        for (let i = 0; i < this.rewardIconSprites.length; i += 1) {
            const reward = season.rewards[i];
            const visible = Boolean(reward);
            this.rewardIconSprites[i].node.parent.active = visible;
            if (!visible) {
                continue;
            }
            this.rewardIconSprites[i].spriteFrame = this.rewardIconFrameOf(reward.iconKind);
            if (i < this.rewardNameLabels.length) {
                this.rewardNameLabels[i].string = reward.label;
            }
        }

        for (let i = 0; i < this.seasonTaskLabels.length; i += 1) {
            const line = season.taskLines[i];
            this.seasonTaskLabels[i].node.active = Boolean(line);
            this.seasonTaskLabels[i].string = line ?? '';
        }
        this.achievedStampNode.active = season.showAchievedStamp;
    }

    private renderStatusAndOverlay(state: IRankMatchViewState): void {
        this.emptyStateNode.active = state.emptyText.length > 0;
        this.emptyStateLabel.string = state.emptyText;

        const hasStatus = state.status.length > 0;
        this.statusBarNode.active = hasStatus;
        this.statusLabel.string = state.status;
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
