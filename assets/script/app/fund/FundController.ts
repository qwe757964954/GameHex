import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { CommonTips } from '../common/CommonTips';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';
import { BT_TEXTS } from '../battletoken/BattleTokenTexts';
import {
    battleTokenRepository, BattleTokenExtraResult, maxLevelOf,
    type IBattleTokenSnapshot, type BattleTokenRequestResult,
} from '../battletoken/BattleTokenRepository';
import { FundEvent } from './FundEvents';
import * as FundModel from './FundModel';
import { FundPage } from './FundPage';

export class FundController extends ControllerBase {
    private snapshot: IBattleTokenSnapshot | null = null;
    private chapters: readonly FundModel.IFundTab[] = [];
    private stage = 0;
    private session = 0;
    private opening = false;
    private busy = false;

    constructor(context: IControllerContext) {
        super(context, 'fund');
    }

    start(): void {
        this.listen(FundEvent.Open, this.open);
        this.listen(FundEvent.Close, this.close);
        this.listen(FundEvent.Select, this.select);
        this.listen(FundEvent.Buy, this.prompt);
        this.listen(FundEvent.Confirm, this.purchase);
        this.listen(FundEvent.Claim, this.claim);
        this.own(() => this.close());
    }

    private async open(): Promise<void> {
        if (this.opening || this.snapshot) return;
        const session = ++this.session;
        this.opening = true;
        try {
            const [snapshot, preview] = await Promise.all([battleTokenRepository.load(), this.loadPreview()]);
            if (session !== this.session) return;
            // 预览表可以独立下发，缺表或坏表不应影响已经开放的等级基金。
            if (preview) {
                try {
                    this.chapters = FundModel.chapterPreviews(preview.plans, preview.rewards, snapshot);
                } catch (error) {
                    console.warn('[Fund] 章节预览配置无效', error);
                }
            }
            this.stage = 0;
            this.snapshot = snapshot;
            CacheMgr.instance.setEventAdd('CmdBattleToken', this, this.refresh);
            CacheMgr.instance.setEventUpdate('CmdBattleToken', this, this.refresh);
            const page = await FundPage.open({
                scope: this.scope, closeOnBlank: false, userData: this.viewState(),
            });
            if (session !== this.session) return;
            if (!page) throw new Error('基金界面加载失败');
            this.refresh();
        } catch (error) {
            if (session !== this.session) return;
            this.close();
            console.error('[Fund]', error);
            FW.showTip(BT_TEXTS.failedTip);
        } finally {
            if (session === this.session) this.opening = false;
        }
    }

    private async loadPreview() {
        const configs = this.resources.configs;
        try {
            const [plans, rewards] = await Promise.all([configs.getTable('fundPlan'), configs.getTable('fundReward')]);
            return { plans, rewards };
        } catch (error) {
            console.warn('[Fund] 章节预览配置未加载', error);
            return null;
        }
    }

    private close(): void {
        ++this.session;
        if (this.snapshot) {
            CacheMgr.instance.removeEventAdd('CmdBattleToken', this, this.refresh);
            CacheMgr.instance.removeEventUpdate('CmdBattleToken', this, this.refresh);
        }
        GameNet.instance.removeCaller(this);
        this.snapshot = null;
        this.chapters = [];
        this.opening = false;
        this.busy = false;
    }

    private current() {
        const snapshot = this.snapshot;
        if (!snapshot) return null;
        return FundModel.levelFund(snapshot, battleTokenRepository.peekState(FundModel.FUND_TYPE), maxLevelOf(snapshot));
    }

    private viewState(): FundModel.IFundState | null {
        const level = this.current();
        return level ? FundModel.presentFund(level, this.chapters, this.stage, this.busy) : null;
    }

    private refresh(): void {
        const state = this.viewState();
        if (state) EventMgr.instance.emit(FundEvent.Render, state);
    }

    private select(stage: number): void {
        if (!this.snapshot || this.busy || (stage !== 0 && !this.chapters.some(tab => tab.stage === stage))) return;
        if (this.stage === stage) return;
        this.stage = stage;
        this.refresh();
    }

    private async prompt(): Promise<void> {
        const offer = this.current()?.purchase;
        if (this.busy || this.stage || !offer) return;
        const session = this.session;
        try {
            await CommonTips.open({
                scope: this.scope,
                userData: {
                    title: BT_TEXTS.tabLevelFund,
                    content: `是否花费${offer.price}解锁进阶奖励？`,
                    sureText: '确认解锁', sureIntent: FundEvent.Confirm,
                },
            });
        } catch (error) {
            if (session !== this.session) return;
            console.error('[Fund]', error);
            FW.showTip(BT_TEXTS.failedTip);
        }
    }

    private purchase(_payload: undefined, source: CommonTips): void {
        source.closeByButton();
        const offer = this.current()?.purchase;
        if (!offer) return;
        void this.submit(() => battleTokenRepository.openPlan(offer.planId, offer.channel, this));
    }

    private claim(target?: FundModel.IFundCell): void {
        // 老端点格与底部领取同走 takeAll，一次请求只展示一份服务端奖励。
        const level = this.current();
        if (!level) return;
        const row = target && level.tab.rows[target.level - 1];
        const cell = target
            ? [row?.free, row?.reward].find(item => item?.planId === target.planId)
            : level.claim;
        if (!cell?.canTake) return;
        void this.submit(() => battleTokenRepository.takeReward(FundModel.FUND_TYPE, cell.planId, cell.level, this));
    }

    private async submit(send: () => Promise<BattleTokenRequestResult>): Promise<void> {
        if (this.stage || this.busy || this.opening) return;
        const session = this.session;
        this.busy = true;
        this.refresh();
        try {
            const result = await send();
            if (session !== this.session) return;
            if (result === NetRequestStatus.Offline) FW.showTip(BT_TEXTS.offlineTip);
            else if (result === BattleTokenExtraResult.Rejected) FW.showTip(BT_TEXTS.alreadyOpen);
            else if (result !== NetRequestStatus.Ok) FW.showTip(BT_TEXTS.failedTip);
        } catch (error) {
            if (session !== this.session) return;
            console.error('[Fund]', error);
            FW.showTip(BT_TEXTS.failedTip);
        } finally {
            if (session === this.session) {
                this.busy = false;
                this.refresh();
            }
        }
    }
}
