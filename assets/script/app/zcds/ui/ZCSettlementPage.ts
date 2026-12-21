import { _decorator, Button, Label, Node, Prefab, Sprite, SpriteFrame, UITransform } from 'cc';
import { PopupBase, type PopupOpenContext } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { RewardItemView, type IRewardItemData } from '../../common/RewardItemView';
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';
import type { IZCSettlementMvp } from '../model/ZCSettlementMvp';
import { ZCSettlementMvpActor } from '../view/ZCSettlementMvpActor';
import { EventMgr } from '../../../framework/event/EventMgr';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';

const { ccclass, property } = _decorator;

const RANK_REWARD_GAP = 2;

const RANK_ROW_HEIGHT = 91;

const RANK_SCORE_DURATION_MS = 560;
const RANK_FILL_DELAY_MS = 60;
const RANK_FILL_DURATION_MS = 700;
const RANK_ADD_DELAY_MS = 180;
const RANK_ADD_DURATION_MS = 380;
const RANK_MOTION_TOTAL_MS = 900;

function clampUnit(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

export function settlementEaseOutCubic(progress: number): number {
    const value = clampUnit(progress);
    const inverse = 1 - value;
    return 1 - inverse * inverse * inverse;
}

export enum ZCSettlementOutcome {
    Victory = 'victory',
    Defeat = 'defeat',
}

export type IZCSettlementReward = IRewardItemData;

export interface IZCSettlementOptions {

    readonly victory: boolean;
    readonly resultPending?: boolean;

    readonly rankName?: string;

    readonly scoreText?: string;

    readonly addScoreText?: string;

    readonly rankScoreFrom?: number;

    readonly rankScoreTo?: number;

    readonly rankProgress?: number;

    readonly rankProgressFrom?: number;

    readonly rankHint?: string;

    readonly rewards?: readonly IZCSettlementReward[];

    readonly hasDoubleReward?: boolean;

    readonly mvp?: IZCSettlementMvp | null;

}

@ccclass('ZCSettlementPage')
export class ZCSettlementPage extends PopupBase {

    static prefabPath = 'ui/ZCSettlement';

    motionEnabled = false;

    @property({ type: Sprite, group: '标题', tooltip: 'Panel/TitlePlate：胜利/失败的标题底板' })
    titlePlate: Sprite = null!;

    @property({ type: Sprite, group: '标题', tooltip: 'Panel/TitlePlate/TitleText：胜利/失败的标题字' })
    titleText: Sprite = null!;

    @property({ type: SpriteFrame, group: '标题', tooltip: 'image/settlement/JS_title_bg_01：胜利标题底板' })
    victoryPlate: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '标题', tooltip: 'image/settlement/title_text_01：胜利标题字' })
    victoryText: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '标题', tooltip: 'image/settlement/JS_title_02：失败标题底板' })
    defeatPlate: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '标题', tooltip: 'image/settlement/title_text：失败标题字' })
    defeatText: SpriteFrame = null!;

    @property({ type: Node, group: 'MVP', tooltip: 'Panel/MvpBlock：MVP 整组（无数据时收起）' })
    mvpGroup: Node = null!;

    @property({ type: Node, group: 'MVP', tooltip: 'MvpBlock/MvpActor：MVP 骨骼立绘位（本局赢家输出最高卡，播 idle）' })
    mvpActor: Node = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpLevel：Lv.x（非本机时收起）' })
    mvpLevel: Label = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpName：MVP 名字' })
    mvpName: Label = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpDealtRate：总输出百分比' })
    mvpDealtRate: Label = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpDealtBar/MvpDealtValue：总输出数值' })
    mvpDealtValue: Label = null!;

    @property({ type: Sprite, group: 'MVP', tooltip: 'MvpBlock/MvpDealtBar/MvpDealtFill：总输出进度（FILLED）' })
    mvpDealtFill: Sprite = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpTakenRate：总承伤百分比' })
    mvpTakenRate: Label = null!;

    @property({ type: Label, group: 'MVP', tooltip: 'MvpBlock/MvpTakenBar/MvpTakenValue：总承伤数值' })
    mvpTakenValue: Label = null!;

    @property({ type: Sprite, group: 'MVP', tooltip: 'MvpBlock/MvpTakenBar/MvpTakenFill：总承伤进度（FILLED）' })
    mvpTakenFill: Sprite = null!;

    @property({ type: Button, group: 'MVP', tooltip: 'MvpBlock/TeamButton：查看完整队伍' })
    teamButton: Button = null!;

    @property({ type: Node, group: '段位', tooltip: 'Panel/RankRow：段位行整组（无数据时收起）' })
    rankRow: Node = null!;

    @property({ type: Sprite, group: '段位', tooltip: 'RankRow/RankIcon' })
    rankIcon: Sprite = null!;

    @property({ type: Label, group: '段位', tooltip: 'RankRow/RankName：段位名' })
    rankName: Label = null!;

    @property({ type: Sprite, group: '段位', tooltip: 'RankRow/RankBar/RankFill：段位进度（FILLED）' })
    rankFill: Sprite = null!;

    @property({ type: Label, group: '段位', tooltip: 'RankRow/RankScore：12/100' })
    rankScore: Label = null!;

    @property({ type: Label, group: '段位', tooltip: 'RankRow/RankAdd：+100' })
    rankAdd: Label = null!;

    @property({ type: Label, group: '段位', tooltip: 'RankRow/RankHint：本次战斗段位获得100积分' })
    rankHint: Label = null!;

    @property({ type: Node, group: '奖励', tooltip: 'Panel/RewardSection：通关奖励区整组（段位行收起时按行高补位）' })
    rewardSection: Node = null!;

    @property({ type: VirtualScrollView, group: '奖励', tooltip: 'Panel/RewardSection/RewardScroll：通关奖励虚拟列表（模板 = content/Slot）' })
    rewardList: VirtualScrollView = null!;

    @property({ type: Button, group: '底部', tooltip: 'BtnDouble：双倍奖励' })
    doubleButton: Button = null!;

    @property({ type: Button, group: '底部', tooltip: 'BtnConfirm：确定' })
    confirmButton: Button = null!;

    private rewardBaseY: number | null = null;

    private rankHeight: number = RANK_ROW_HEIGHT;

    private rewards: readonly IZCSettlementReward[] = [];

    private mvpPreview: ZCSettlementMvpActor | null = null;

    private confirming = false;

    private rankMotionStartedAt: number | null = null;

    private rankMotionHasScore = false;

    private rankMotionHasProgress = false;

    private rankMotionHasAdd = false;

    private rankMotionAddValue = 0;

    private rankMotionFromScore = 0;

    private rankMotionToScore = 0;

    private rankMotionFromProgress = 0;

    private rankMotionToProgress = 0;

    protected onInit(): void {

        this.rewardList.renderItemFn = this.renderReward.bind(this);
        this.doubleButton.node.on(Button.EventType.CLICK, this.onDoubleRewardClicked, this);
        this.confirmButton.node.on(Button.EventType.CLICK, this.onConfirmClicked, this);
        this.teamButton.node.on(Button.EventType.CLICK, this.onViewTeamClicked, this);
    }

    protected onOpen(userData: IZCSettlementOptions | undefined, context: PopupOpenContext): void {
        if (!userData) return;
        this.confirming = false;
        this.renderMvp(userData.mvp ?? null, context);
        this.renderRank(userData);
        this.renderRewards(userData.rewards ?? []);
        this.renderEntryGroups(userData);
        this.titlePlate.node.active = !userData.resultPending;
        this.applyTitle(userData.victory ? ZCSettlementOutcome.Victory : ZCSettlementOutcome.Defeat);
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.mvpPreview?.clear();
        this.resetRankMotion();
        this.resetRankLayout();
    }

    protected canCloseOnBlank(): boolean {
        return false;
    }

    private onDoubleRewardClicked(): void {
        EventMgr.instance.emit(ZCGameUiEvent.SettlementDoubleReward);
    }

    private onViewTeamClicked(): void {
        EventMgr.instance.emit(ZCGameUiEvent.SettlementViewTeam);
    }

    private onConfirmClicked(): void {
        if (this.confirming) return;
        this.confirming = true;
        EventMgr.instance.emit(ZCGameUiEvent.SettlementConfirm);
    }

    private applyTitle(outcome: ZCSettlementOutcome): void {
        const victory = outcome === ZCSettlementOutcome.Victory;
        const plate = victory ? this.victoryPlate : this.defeatPlate;
        const text = victory ? this.victoryText : this.defeatText;
        if (plate) this.titlePlate.spriteFrame = plate;
        if (text) this.titleText.spriteFrame = text;
    }

    private renderMvp(mvp: IZCSettlementMvp | null, context: PopupOpenContext): void {
        this.mvpGroup.active = Boolean(mvp);
        this.mvpPreview?.clear();
        if (!mvp) return;

        this.mvpLevel.node.active = Boolean(mvp.levelText);
        this.mvpLevel.string = mvp.levelText;
        this.mvpName.string = mvp.name;
        this.mvpDealtRate.string = mvp.dealtRateText;
        this.mvpDealtValue.string = mvp.dealtText;
        this.mvpDealtFill.fillRange = mvp.dealtRate;
        this.mvpTakenRate.string = mvp.takenRateText;
        this.mvpTakenValue.string = mvp.takenText;
        this.mvpTakenFill.fillRange = mvp.takenRate;
        this.mvpActor.active = Boolean(mvp.prefabPath);
        if (mvp.prefabPath) void this.applyMvpActor(mvp, context);
    }

    private async applyMvpActor(mvp: IZCSettlementMvp, context: PopupOpenContext): Promise<void> {
        const scope = this.resourceScope;
        let prefab: Prefab | null = null;
        try {
            prefab = await this.assets.load(mvp.prefabPath, Prefab, {
                scope, bundle: bundleForPath(mvp.prefabPath),
            });
        } catch (error) {

            if (ZCDC_LOG_WARNINGS) console.warn('[ZCSettlementPage] MVP 骨骼资源加载失败', mvp.prefabPath, error);
            return;
        }
        if (!this.isValid || context.cancelled || scope.disposed) return;
        try {
            this.mvpPreview ??= new ZCSettlementMvpActor(this.mvpActor);
            this.mvpPreview.show(prefab, mvp.prefabSize);
        } catch (error) {
            if (this.mvpPreview) this.mvpPreview.clear();
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCSettlementPage] MVP 骨骼模型不可用', error);
        }
    }

    public update(): void {
        if (this.rankMotionStartedAt === null) return;
        const elapsed = Date.now() - this.rankMotionStartedAt;
        if (elapsed >= RANK_MOTION_TOTAL_MS) {
            this.applyRankMotion(RANK_MOTION_TOTAL_MS);
            this.rankMotionStartedAt = null;
            return;
        }
        this.applyRankMotion(elapsed);
    }

    private renderRank(data: IZCSettlementOptions): void {
        const hasRank = Boolean(data.rankName) || data.resultPending === true;
        this.resetRankMotion();
        this.rankRow.active = hasRank;
        this.applyRankLayout(hasRank);
        if (!hasRank) return;
        this.rankName.string = data.resultPending ? '结算待确认' : data.rankName;
        this.rankAdd.string = data.addScoreText ?? '';
        this.rankHint.string = data.resultPending ? '奖励与进度以服务器同步结果为准' : data.rankHint ?? '';
        const finalProgress = clampUnit(data.rankProgress ?? 0);
        const scoreFrom = data.rankScoreFrom;
        const scoreTo = data.rankScoreTo;
        const progressFrom = data.rankProgressFrom;
        if (!data.resultPending && typeof scoreFrom === 'number' && typeof scoreTo === 'number') {
            this.rankMotionHasScore = true;
            this.rankMotionFromScore = scoreFrom;
            this.rankMotionToScore = scoreTo;
        } else {
            this.rankScore.string = data.scoreText ?? '';
        }
        if (!data.resultPending && typeof progressFrom === 'number') {
            this.rankMotionHasProgress = true;
            this.rankMotionFromProgress = clampUnit(progressFrom);
            this.rankMotionToProgress = finalProgress;
        } else {
            this.rankFill.fillRange = finalProgress;
        }
        if (!this.rankMotionHasScore && !this.rankMotionHasProgress) return;
        const addMatch = /^([+-]?)(\d+)$/.exec(this.rankAdd.string);
        if (addMatch) {
            this.rankMotionHasAdd = true;
            this.rankMotionAddValue = (addMatch[1] === '-' ? -1 : 1) * Number(addMatch[2]);
        }
        this.rankMotionStartedAt = Date.now();
        this.applyRankMotion(0);
    }

    private applyRankMotion(elapsedMs: number): void {
        const elapsed = Math.max(0, elapsedMs);
        if (this.rankMotionHasScore) {
            const scoreProgress = settlementEaseOutCubic(elapsed / RANK_SCORE_DURATION_MS);
            const score = Math.round(this.rankMotionFromScore + (this.rankMotionToScore - this.rankMotionFromScore) * scoreProgress);
            this.rankScore.string = String(score);
        }
        if (this.rankMotionHasProgress) {
            const fillProgress = settlementEaseOutCubic((elapsed - RANK_FILL_DELAY_MS) / RANK_FILL_DURATION_MS);
            const fill = this.rankMotionFromProgress + (this.rankMotionToProgress - this.rankMotionFromProgress) * fillProgress;
            this.rankFill.fillRange = clampUnit(fill);
        }
        if (this.rankMotionHasAdd) {
            const addProgress = settlementEaseOutCubic((elapsed - RANK_ADD_DELAY_MS) / RANK_ADD_DURATION_MS);
            if (addProgress <= 0) {
                this.rankAdd.string = '';
            } else {
                const value = Math.round(this.rankMotionAddValue * addProgress);
                this.rankAdd.string = value > 0 ? `+${value}` : String(value);
            }
        }
    }

    private resetRankMotion(): void {
        this.rankMotionStartedAt = null;
        this.rankMotionHasScore = false;
        this.rankMotionHasProgress = false;
        this.rankMotionHasAdd = false;
        this.rankMotionAddValue = 0;
    }

    private applyRankLayout(hasRank: boolean): void {
        const baseY = this.measureRewardBaseY();
        if (baseY === null) return;
        const targetY = hasRank ? baseY : baseY + this.rankHeight + RANK_REWARD_GAP;
        const position = this.rewardSection.position;
        if (position.y === targetY) return;
        this.rewardSection.setPosition(position.x, targetY, position.z);
    }

    private resetRankLayout(): void {
        if (this.rewardBaseY === null) return;
        const position = this.rewardSection.position;
        if (position.y === this.rewardBaseY) return;
        this.rewardSection.setPosition(position.x, this.rewardBaseY, position.z);
    }

    private measureRewardBaseY(): number | null {
        if (!this.rewardSection) return null;
        if (this.rewardBaseY === null) {
            this.rewardBaseY = this.rewardSection.position.y;
            const transform = this.rankRow ? this.rankRow.getComponent(UITransform) : null;
            this.rankHeight = transform ? transform.height : RANK_ROW_HEIGHT;
        }
        return this.rewardBaseY;
    }

    private renderRewards(rewards: readonly IZCSettlementReward[]): void {
        this.rewards = rewards;
        this.rewardList.setTotalCount(rewards.length);

        this.rewardList.scrollToTop(false);
    }

    private renderReward(node: Node, index: number): void {

        node.getComponent(RewardItemView).render(this.rewards[index]);
    }

    private renderEntryGroups(data: IZCSettlementOptions): void {
        this.doubleButton.node.active = true;
        this.doubleButton.interactable = Boolean(data.hasDoubleReward);
    }
}
