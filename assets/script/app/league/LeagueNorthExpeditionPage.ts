import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { _decorator, Button, Label, Node } from 'cc';
import { FW } from '../../framework/FW';
import { StringUtil } from '../../framework/utils/StringUtil';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RedDot } from '../common/RedDot';
import { LeagueNorthRankPage } from './LeagueNorthRankPage';
import { LeagueNorthRewardPage } from './LeagueNorthRewardPage';
import {
    leagueRepository,
    LeagueACT_TYPE,
    type ILeagueNorthSnapshot,
    type ILeagueRepository,
    type LeagueRequestResult,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import { settleLeagueWrite } from './LeagueWriteFlow';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import { openLeagueHelp } from './LeagueHelp';
import {
    isLeagueNorthOpen,
    leagueNorthBuffLayerText,
    leagueNorthBuffRemainSec,
    leagueNorthHms,
    leagueNorthOpenHourText,
    leagueNorthResetRemainSec,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

const NORTH_DAILY_SLOTS = 2;

const CHALLENGE_RED_DOT_PATH = 'ChallengeBtn/RedDot';

@ccclass('LeagueNorthExpeditionPage')
export class LeagueNorthExpeditionPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueNorthExpedition';

    @property({ type: Node, tooltip: 'BackBtn：左下返回（挂 cc.Button）' })
    backButton: Node = null;

    @property({ type: Node, tooltip: 'HelpBtn：「英雄共鸣」右侧帮助按钮' })
    helpButton: Node = null;

    @property({ type: Node, tooltip: 'RewardBtn：左侧「奖励」入口（开奖励子页）' })
    rewardButton: Node = null;

    @property({ type: Node, tooltip: 'RankBtn：左侧「排行」入口（开排行子页）' })
    rankButton: Node = null;

    @property({ type: Node, tooltip: 'RewardRedDot：奖励入口上的红点' })
    rewardRedDot: Node = null!;

    @property({ type: Node, tooltip: 'DrumBtn：「擂鼓」' })
    drumButton: Node = null;

    @property({ type: Node, tooltip: 'ChallengeBtn：「挑战」' })
    challengeButton: Node = null;

    @property({ type: Node, tooltip: 'ChallengeBtn/RedDot：「挑战」按钮上的红点（还有挑战次数）' })
    challengeRedDot: Node = null;

    private fallbackChallengeRedDot: Node | null = null;

    @property({ type: Node, tooltip: 'SweepBtn：「扫荡」' })
    sweepButton: Node = null;

    @property({ type: Label, tooltip: 'MonsterLabel：boss 名（`guankaReward` → `monster`）' })
    monsterLabel: Label = null!;

    @property({ type: Label, tooltip: 'EndTimeLabel：活动剩余时间' })
    endTimeLabel: Label = null!;

    @property({ type: Label, tooltip: 'TimesLabel：挑战次数' })
    timesLabel: Label = null!;

    @property({ type: Label, tooltip: 'AttrLeaguePower/Value：今日联盟累计伤害' })
    attrLeaguePower: Label = null!;

    @property({ type: Label, tooltip: 'AttrPower/Value：今日累计伤害（我）' })
    attrPower: Label = null!;

    @property({ type: Label, tooltip: 'AttrTime/Value：Buff 剩余时间' })
    attrTime: Label = null!;

    @property({ type: Label, tooltip: 'AttrAdd/Value：叠加层数' })
    attrAdd: Label = null!;

    @property({ type: Label, tooltip: 'AttrBuff/Value：属性加成' })
    attrBuff: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'DailySlot0：今日挑战奖励第 1 个物品框' })
    dailySlot0: LeagueRewardSlot = null;

    @property({ type: LeagueRewardSlot, tooltip: 'DailySlot1：今日挑战奖励第 2 个物品框' })
    dailySlot1: LeagueRewardSlot = null;

    @property({ type: [Node], tooltip: 'EnergyBar/Cells：共鸣能量格（按叠加层数点亮）' })
    energyCells: Node[] = [];

    @property({ type: Node, tooltip: 'EnergyBar/Cells/Glow：当前最高层的黄色高亮格' })
    energyGlow: Node = null!;

    private snapshot: ILeagueNorthSnapshot | null = null;

    private art: ILeagueRewardArt | null = null;

    private busy = false;

    private revision = 0;

    private ticking = false;

    protected onInit(): void {
        EventMgr.instance.on(LeagueRewardEvent.NorthExpedition.completed, this.onRewardCompleted, this);
        this.bind(this.backButton, this.onBackClick);
        this.bind(this.helpButton, () => openLeagueHelp(LEAGUE_TEXTS.north.helpId));
        this.bind(this.rankButton, () => void LeagueNorthRankPage.open({}));
        this.bind(this.rewardButton, () => void LeagueNorthRewardPage.open({}));
        this.bind(this.drumButton, () => void this.onDrumClick());
        this.bind(this.sweepButton, () => void this.onSweepClick());
        this.bind(this.challengeButton, () => void this.onChallengeClick());
    }

    protected async onOpen(): Promise<void> {
        await this.repository.requestActList(LeagueACT_TYPE.NORTHERN_EXPEDITION, this);
        if (!this.alive) return;
        await this.reload();
    }

    protected onClose(): void {
        this.busy = false;
        this.stopTick();
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        this.stopTick();
        super.onDestroy();
    }

    static get titleText(): string {
        return '北伐中原';
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repository.loadNorthExpedition();
        if (!this.alive || revision !== this.revision) return;

        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.art = art;
        this.present();
        this.startTick();
    }

    private async loadArtFrames(snapshot: ILeagueNorthSnapshot): Promise<ILeagueRewardArt> {
        const resIds = new Set<number>();
        for (const reward of snapshot.dailyRewards) resIds.add(reward.resId);
        return loadLeagueRewardArt(resIds, snapshot.items, snapshot.resources);
    }

    private challengeRedDotNode(): Node | null {
        if (this.challengeRedDot) return this.challengeRedDot;
        if (!this.fallbackChallengeRedDot) {
            this.fallbackChallengeRedDot = this.node.getChildByPath(CHALLENGE_RED_DOT_PATH);
        }
        return this.fallbackChallengeRedDot;
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;

        this.monsterLabel.string = snapshot.boss ? snapshot.boss.name : '';
        this.timesLabel.string = snapshot.timesText;
        this.attrLeaguePower.string = StringUtil.formatNumberToZH(snapshot.leagueValue);
        this.attrPower.string = StringUtil.formatNumberToZH(snapshot.selfValue);
        const addTimes = Math.max(0, snapshot.buffAddTimes);
        this.attrAdd.string = leagueNorthBuffLayerText(addTimes);
        this.attrBuff.string = snapshot.buffText;
        this.renderEnergy(addTimes);

        const dot = this.rewardRedDot ? this.rewardRedDot.getComponent(RedDot) : null;
        if (dot) dot.setRedDot(snapshot.rewardRedDot ? 1 : 0);
        else this.rewardRedDot.active = snapshot.rewardRedDot;

        const challengeNode = this.challengeRedDotNode();
        const challengeDot = challengeNode ? challengeNode.getComponent(RedDot) : null;
        if (challengeDot) challengeDot.setRedDot(snapshot.challengeRedDot ? 1 : 0);
        else if (challengeNode) challengeNode.active = snapshot.challengeRedDot;

        this.renderDaily(snapshot);
        this.tick();
    }

    private renderEnergy(addTimes: number): void {
        const cells = this.energyCells;
        const count = cells.length;
        const lit = Math.min(Math.max(0, Math.floor(addTimes)), count);
        for (let i = 0; i < count; i += 1) {
            const cell = cells[i];
            if (cell) cell.active = i < lit;
        }
        const glow = this.energyGlow;
        if (!glow) return;
        glow.active = lit > 0;
        const top = lit > 0 ? cells[lit - 1] : null;
        if (top) glow.setPosition(top.position);
    }

    private renderDaily(snapshot: ILeagueNorthSnapshot): void {
        const slots: readonly (LeagueRewardSlot | null)[] = [this.dailySlot0, this.dailySlot1];
        for (let i = 0; i < NORTH_DAILY_SLOTS; i += 1) {
            const slot = slots[i];
            if (!slot) continue;
            const reward = snapshot.dailyRewards[i];
            if (!reward) {
                slot.node.active = false;
                continue;
            }
            const frames = this.art ? this.art.framesOf(reward.resId) : { frame: null, icon: null };
            slot.node.active = true;
            slot.render(frames.frame, frames.icon, reward.number, true);
        }
    }

    private startTick(): void {
        if (this.ticking) return;
        this.ticking = true;
        this.schedule(this.tick, 1);
    }

    private stopTick(): void {
        if (!this.ticking) return;
        this.ticking = false;
        this.unschedule(this.tick);
    }

    private readonly tick = (): void => {
        const snapshot = this.snapshot;
        if (!snapshot?.act) {
            this.attrTime.string = leagueNorthHms(0);
            this.endTimeLabel.string = leagueNorthHms(0);
            return;
        }
        const now = Date.now();
        const buffSec = leagueNorthBuffRemainSec(snapshot.config, snapshot.act.addBuffTimeMs, now);
        this.attrTime.string = leagueNorthHms(buffSec);
        this.endTimeLabel.string = leagueNorthHms(leagueNorthResetRemainSec(snapshot.act.resetTimeSec, now));
    };

    private async onDrumClick(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        if (snapshot.todayDrumTimes >= snapshot.config.drumMaxCount) {
            FW.showTip(LEAGUE_TEXTS.north.drumLimit);
            return;
        }
        if (!this.beginWrite()) return;
        try {
            await this.afterWrite(await this.repository.requestDrum(this));
        } finally {
            this.busy = false;
        }
    }

    private async onSweepClick(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        if (!this.ensureOpen()) return;
        if (!this.beginWrite()) return;
        EventMgr.instance.emit(LeagueRewardEvent.NorthExpedition.intent, { action: { kind: LeagueRewardAction.Sweep } } satisfies ILeagueRewardIntent);
    }

    private async onChallengeClick(): Promise<void> {
        if (!this.snapshot) return;
        if (!this.ensureOpen()) return;
        openLeagueHelp(LEAGUE_TEXTS.north.helpId);
    }

    private ensureOpen(): boolean {
        const snapshot = this.snapshot;
        if (!snapshot) return false;
        if (isLeagueNorthOpen(new Date().getHours(), snapshot.config)) return true;
        FW.showTip(leagueNorthOpenHourText(snapshot.config));
        return false;
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
    }

    private readonly onRewardCompleted = async (event: ILeagueRewardCompletion): Promise<void> => {
        try {
            await this.afterWrite(event.status);
        } finally {
            this.busy = false;
        }
    };

    private async afterWrite(result: LeagueRequestResult): Promise<void> {
        await settleLeagueWrite(result, this.alive, () => this.reload());
    }

    private onBackClick(): void {
        this.closeByButton();
    }

    private bind(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueNorthExpedition] 有一个按钮节点没绑上（inspector 里补）');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueNorthExpedition] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
