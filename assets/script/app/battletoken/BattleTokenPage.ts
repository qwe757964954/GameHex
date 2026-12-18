import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { TICK_SECONDS } from '../../core/time/TimeMs';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import { spriteFramePath } from '../ArtPaths';
import { QUALITY_FRAME_NAMES, QUALITY_FRAME_ROOT, qualityFramePath } from '../common/QualityFrameArt';
import { resolveRewardIconRef } from '../common/RewardIcon';
import {
    BT_SHARED_CHECK,
    BT_SHARED_LOCK_MASK,
    btPageArtPath,
    btSharedPath, BTPageArtPart,
} from './BattleTokenArt';
import { BT_DEFAULT_TYPE, BT_EXP_COST_RES_ID, BT_TABS, BT_TYPE_END, BT_TYPE_LEVEL_FUND, artKeyOf, battleTokenTabRdExpr, countdownText, currentClaimLv, expMaxOf, hintBoxOf, isSupportedTab, isThreePlan, pageHintOf, plansOfType, priceOf, qipaoBoxOf, scrollTargetIndex, type ILevelRow, type IPlanRow, PlanPrice } from './BattleTokenTable';
import { battleTokenRepository, goodsOf, levelUpCostOf, maxLevelOf, payRmbOf, rowsOf, stateOf, type IBattleTokenSnapshot, type IPlanState, type ITokenState, type BattleTokenRequestResult, BattleTokenExtraResult } from './BattleTokenRepository';
import { BT_TEXTS, btMoneyText } from './BattleTokenTexts';
import { BattleTokenBuyButton } from './BattleTokenBuyButton';
import { BattleTokenProgressBar } from './BattleTokenProgressBar';
import { BattleTokenRow, type IRowContext } from './BattleTokenRow';
import { TabButton } from '../common/TabButton';
import { EventMgr } from '../../framework/event/EventMgr';
import { OfferAction, OfferEvent, OfferState, submitOffer, type OfferOutput } from '../main/OfferEvents';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('BattleTokenPage')
export class BattleTokenPage extends PopupBase {
    static prefabPath = 'ui/BattleToken/BattleToken';

    @property({ type: Node, tooltip: '返回按钮（FGUI 按钮_返回）' })
    backButton: Node = null!;

    @property({ type: Node, tooltip: '内容页根（长屏时贴顶）' })
    pageRoot: Node = null!;

    @property({ type: Node, tooltip: '中间面板底（长屏时随列表向下拉伸）' })
    panelBg: Node = null!;

    @property({ type: Node, tooltip: '底栏底图（长屏时贴底）' })
    bottomBar: Node = null!;

    @property({ type: Node, tooltip: '底部页签容器（长屏时贴底）' })
    tabBar: Node = null!;

    @property({ type: Sprite, tooltip: '页头背景（720×484，按页签换帧）' })
    headBg: Sprite = null!;

    @property({ type: Sprite, tooltip: '角色立绘（显示尺寸恒 353×357）' })
    hero: Sprite = null!;

    @property({ type: Sprite, tooltip: '标题 logo（406×167）' })
    titleIcon: Sprite = null!;

    @property({ type: Node, tooltip: '标题条底板（FGUI n127，`pages="1,3,0"` ⇒ 等级基金不显示）' })
    titleBg: Node = null!;

    @property({ type: Node, tooltip: '页头说明气泡（FGUI n141，七日登录比其他页宽 48）' })
    qipao: Node = null!;

    @property({ type: Label, tooltip: '页头说明（FGUI n13，按页签换文案 + 换框尺寸）' })
    hintLabel: Label = null!;

    @property({ type: Label, tooltip: '倒计时（FGUI 文本_倒计时）' })
    countdownLabel: Label = null!;

    @property({ type: Node, tooltip: '整块「经验条 + 已消耗」容器（只在通行证页显示）' })
    expGroup: Node = null!;

    @property({ type: BattleTokenProgressBar, tooltip: '经验条（FGUI progress）' })
    expBar: BattleTokenProgressBar = null!;

    @property({ type: Label, tooltip: '「已消耗：」（FGUI n138）' })
    consumedLabel: Label = null!;

    @property({ type: Label, tooltip: '已消耗数值（FGUI 文本_消耗）' })
    consumedValue: Label = null!;

    @property({ type: Sprite, tooltip: '消耗的道具图标（FGUI costIcon）' })
    costIcon: Sprite = null!;

    @property({ type: BattleTokenBuyButton, tooltip: '方案 1（免费 / 基础）' })
    plan1Btn: BattleTokenBuyButton = null!;

    @property({ type: BattleTokenBuyButton, tooltip: '方案 2（只有通行证有第 3 个方案时才会出现）' })
    plan2Btn: BattleTokenBuyButton = null!;

    @property({ type: BattleTokenBuyButton, tooltip: '方案 3（仅通行证）' })
    plan3Btn: BattleTokenBuyButton = null!;

    @property({ type: VirtualScrollView, tooltip: '三方案列表（通行证用）' })
    list3: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: '两方案列表（其余 3 个页签用）' })
    list2: VirtualScrollView = null!;

    private _snapshot: IBattleTokenSnapshot | null = null;
    private _type = BT_DEFAULT_TYPE;
    private _pendingType = BT_DEFAULT_TYPE;
    private _revision = 0;
    private _rowContext: IRowContext | null = null;
    private _frames = new Map<string, SpriteFrame>();
    private _pendingFrames = new Map<string, Promise<SpriteFrame | null>>();
    private _tick = 0;
    private _closed = false;
    private plansThree: Node | null = null;
    private plansTwo: Node | null = null;

    private _tabButtons: readonly TabButton[] = [];

    protected onInit(): void {
        EventMgr.instance.on(OfferEvent.Output, this.onOfferOutput, this);
        this.plansThree = this.plan1Btn.node.parent;
        this.plansTwo = this.plansThree?.parent?.getChildByName('PlansTwo') ?? null;
        this._wireStatic();
    }

    protected async onOpen(): Promise<void> {
        this._closed = false;
        this._snapshot = null;
        this._type = BT_DEFAULT_TYPE;
        this._pendingType = BT_DEFAULT_TYPE;
        this._frames.clear();
        this._pendingFrames.clear();
        await this._loadAndShow(BT_DEFAULT_TYPE);
    }

    onDestroy(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    protected update(deltaTime: number): void {
        if (!this._snapshot) return;
        this._tick += deltaTime;
        if (this._tick < TICK_SECONDS) return;
        this._tick = 0;
        this._applyCountdown();
    }

    protected onClose(): void {
        EventMgr.instance.emit(OfferEvent.Close, this);
        this._closed = true;
        this._revision++;
        this._snapshot = null;
        this._rowContext = null;
        this._tick = 0;
        this._frames.clear();
        this._pendingFrames.clear();
    }

    private _wireStatic(): void {
        this.backButton.on(Button.EventType.CLICK, this._onBack, this);
        this._tabButtons = collectTabButtons(this.tabBar);
        for (const btn of this._tabButtons) {
            const type = btn.tabType;
            btn.bindSelect(() => { void this._loadAndShow(type); });
            btn.bindRedDotExpr(battleTokenTabRdExpr(type));
        }
        this.consumedLabel.string = BT_TEXTS.consumedLabel;
    }

    private _onBack = (): void => {
        this.closeByButton();
    };

    private async _loadAndShow(type: number): Promise<void> {
        if (!isSupportedTab(type)) return;
        this._pendingType = type;
        const revision = ++this._revision;
        for (const btn of [this.plan1Btn, this.plan2Btn, this.plan3Btn]) {
            if (!btn) continue;
            btn.bindBuy(null);
            btn.button.interactable = false;
        }
        let snapshot = this._snapshot;
        try {
            if (!snapshot) {
                snapshot = await battleTokenRepository.load();
                if (revision !== this._revision) return;
                await this._preloadCommonFrames(snapshot);
                if (revision !== this._revision) return;
            }
            const rows = rowsOf(snapshot, type);
            await this._preloadRowFrames(snapshot, rows, type);
            if (revision !== this._revision) return;

            this._snapshot = snapshot;
            this._type = type;
            this._applyTabSelection(type);
            this._applyHead(type);
            this._rebuildList(snapshot, type, rows, revision);
            this._applyBuyRow(snapshot, type, revision);
            this._applyCountdown();
        } catch (error) {
            if (revision !== this._revision) return;
            console.warn('[BattleToken] 加载失败', error);
            FW.showTip(BT_TEXTS.failedTip);
            this._recoverAfterLoadFailure(revision);
        }
    }

    private _recoverAfterLoadFailure(revision: number): void {
        this._pendingType = this._type;
        const snapshot = this._snapshot;
        if (!snapshot) return;
        const type = this._type;
        const rows = rowsOf(snapshot, type);
        this._applyTabSelection(type);
        this._applyHead(type);
        this._rebuildList(snapshot, type, rows, revision);
        this._applyBuyRow(snapshot, type, revision);
        this._applyCountdown();
    }

    private _applyTabSelection(type: number): void {
        for (const btn of this._tabButtons) {
            btn.setSelected(btn.tabType === type);
        }
    }

    private _applyHead(type: number): void {
        const artKey = artKeyOf(type);
        this._setFrame(this.headBg, btPageArtPath(artKey, BTPageArtPart.HeadBg));
        this._setFrame(this.hero, btPageArtPath(artKey, BTPageArtPart.Hero));
        this._setFrame(this.titleIcon, btPageArtPath(artKey, BTPageArtPart.Title));

        this.hintLabel.string = pageHintOf(type);
        const hintBox = hintBoxOf(type);
        this.hintLabel.node.getComponent(UITransform).setContentSize(hintBox.w, hintBox.h);
        const qipaoBox = qipaoBoxOf(type);
        this.qipao.getComponent(UITransform).setContentSize(qipaoBox.w, qipaoBox.h);

        const showTitleBar = type !== BT_TYPE_LEVEL_FUND;
        this.titleBg.active = showTitleBar;
        this.countdownLabel.node.active = showTitleBar;

        this.expGroup.active = type === BT_TYPE_END;
    }

    private _applyHeadExp(state: ITokenState, maxLevel: number, levelUpCost: number): void {
        if (this._type !== BT_TYPE_END || !this._snapshot) return;
        const level = state.level;
        const exp = state.exp;
        const expMax = expMaxOf(level, maxLevel, levelUpCost);
        this.expBar.setProgress(exp, expMax, `${exp}/${expMax}`);
        this.consumedValue.string = `${exp}`;
        this._setFrame(this.costIcon, this._iconPathOf(BT_EXP_COST_RES_ID));
    }

    private _rebuildList(snapshot: IBattleTokenSnapshot, type: number, rows: readonly ILevelRow[], revision: number): void {
        const three = isThreePlan(type);
        const state = stateOf(snapshot, type);
        const maxLevel = maxLevelOf(snapshot);
        const level = state.level;

        const plans = plansOfType(snapshot.plans, type);
        const opened: boolean[] = [];
        const taken: (readonly number[] | null)[] = [];
        for (const plan of plans) {
            const ps: IPlanState | null = state.planStates.get(plan.resId) ?? null;
            opened.push(!!ps?.open);
            taken.push(ps ? ps.takenLevels : null);
        }

        this._rowContext = {
            rows,
            plans,
            level,
            opened,
            takenLevels: taken,
            qualityOf: (resId) => goodsOf(snapshot, resId)?.quality ?? 1,
            iconOf: (resId) => this._rewardIcon(resId),
            frameOf: (quality) => this._frameOrNull(qualityFramePath(quality)),
            onTake: (_order, index, resId) => {
                if (this._revision === revision) submitOffer(this, {
                    kind: OfferAction.BattleClaim, type: this._type, resId, level: index + 1,
                });
            },
        };

        this.list3.node.active = three;
        this.list3.renderItemFn = (node, index) => this._renderRow(node, index);
        if (three) this.list3.refreshList(rows as unknown[]);
        this.list2.node.active = !three;
        this.list2.renderItemFn = (node, index) => this._renderRow(node, index);
        if (!three) this.list2.refreshList(rows as unknown[]);

        this._applyHeadExp(state, maxLevel, levelUpCostOf(snapshot));
        this._scrollToClaim(rows, level, opened, taken, maxLevel);
    }

    private _renderRow(node: Node, index: number): void {
        const view = node.getComponent(BattleTokenRow);
        if (!view || !this._rowContext) {
            node.active = false;
            return;
        }
        view.render(index, this._rowContext);
    }

    private _scrollToClaim(
        rows: readonly ILevelRow[],
        level: number,
        opened: readonly boolean[],
        taken: readonly (readonly number[] | null)[],
        maxLevel: number,
    ): void {
        const list = isThreePlan(this._type) ? this.list3 : this.list2;
        if (!list || !rows.length) return;
        const claimLv = currentClaimLv(rows, level, opened, taken);
        const target = scrollTargetIndex(claimLv, Math.min(maxLevel, rows.length));
        list.scrollToIndex(target, false);
    }

    private _applyBuyRow(snapshot: IBattleTokenSnapshot, type: number, revision: number): void {
        const plans = plansOfType(snapshot.plans, type);
        const state = stateOf(snapshot, type);
        const three = isThreePlan(type);
        const btns = [this.plan1Btn, this.plan2Btn, this.plan3Btn];

        for (let i = 0; i < btns.length; i++) {
            const btn = btns[i];
            if (!btn) continue;
            const plan: IPlanRow | undefined = plans[i];
            const show = !!plan && (i < 2 || three);
            btn.node.active = show;
            if (!show || !plan) continue;

            const parent = three ? this.plansThree : this.plansTwo;
            if (parent && btn.node.parent !== parent) btn.node.setParent(parent);
            btn.node.setSiblingIndex(i);

            const ps = state.planStates.get(plan.resId) ?? null;
            const unlocked = !!ps?.open;
            const price = priceOf(plan);
            const red = i === 2;
            const iconFrame = price.kind === PlanPrice.Item
                ? this._frameOrNull(this._iconPathOf(price.resId))
                : null;
            const text = price.kind === PlanPrice.Rmb
                ? btMoneyText(payRmbOf(snapshot, price.rmb))
                : (price.kind === PlanPrice.Item ? `${price.num}` : BT_TEXTS.freeTitle);

            btn.render(price.kind, text, iconFrame, unlocked, red);
            if (price.kind === PlanPrice.Free || unlocked) {
                btn.bindBuy(null);
                btn.button.interactable = false;
            } else {
                const payChannelId = price.kind === PlanPrice.Rmb ? price.rmb : 0;
                btn.button.interactable = true;
                btn.bindBuy(() => {
                    if (this._revision === revision) submitOffer(this, {
                        kind: OfferAction.BattleBuy, resId: plan.resId, payChannelId,
                    });
                });
            }
        }
    }

    private onOfferOutput({ owner, status }: OfferOutput): void {
        if (owner !== this || this._closed || status === OfferState.Started
            || status === OfferState.Taken || status === OfferState.TakeDailyFirst) return;
        this._showResultTip(status);
        this._snapshot = null;
        void this._loadAndShow(this._pendingType);
    }

    private _showResultTip(result: BattleTokenRequestResult | OfferState.Invalid): void {
        if (result === NetRequestStatus.Ok) return;
        if (result === NetRequestStatus.Offline) {
            FW.showTip(BT_TEXTS.offlineTip);
            return;
        }
        if (result === BattleTokenExtraResult.Rejected) {
            FW.showTip(BT_TEXTS.alreadyOpen);
            return;
        }
        FW.showTip(BT_TEXTS.failedTip);
    }

    private _applyCountdown(): void {
        if (!this._snapshot) return;
        const state = stateOf(this._snapshot, this._type);
        const nowSec = Math.floor(Date.now() / 1000);
        this.countdownLabel.string = countdownText(state.endSeconds, nowSec);
    }

    private async _preloadCommonFrames(snapshot: IBattleTokenSnapshot): Promise<void> {
        const paths: string[] = [];
        for (const tab of BT_TABS) {
            paths.push(btPageArtPath(tab.artKey, BTPageArtPart.Title), btPageArtPath(tab.artKey, BTPageArtPart.HeadBg), btPageArtPath(tab.artKey, BTPageArtPart.Hero));
        }
        for (const name of QUALITY_FRAME_NAMES) paths.push(spriteFramePath(QUALITY_FRAME_ROOT, name));
        paths.push(btSharedPath(BT_SHARED_CHECK), btSharedPath(BT_SHARED_LOCK_MASK));
        const costPath = this._iconPathOf(BT_EXP_COST_RES_ID, snapshot);
        if (costPath) paths.push(costPath);
        await Promise.all(paths.map((p) => this._loadFrame(p)));
    }

    private async _preloadRowFrames(
        snapshot: IBattleTokenSnapshot,
        rows: readonly ILevelRow[],
        type: number,
    ): Promise<void> {
        const paths = new Set<string>();
        for (const row of rows) {
            for (const resId of row.resIds) {
                const p = this._iconPathOf(resId, snapshot);
                if (p) paths.add(p);
            }
        }
        for (const plan of plansOfType(snapshot.plans, type)) {
            const price = priceOf(plan);
            if (price.kind === PlanPrice.Item) {
                const p = this._iconPathOf(price.resId, snapshot);
                if (p) paths.add(p);
            }
        }
        await Promise.all(Array.from(paths).map((p) => this._loadFrame(p)));
    }

    private _loadFrame(path: string): Promise<SpriteFrame | null> {
        const cached = this._frames.get(path);
        if (cached) return Promise.resolve(cached);
        const pending = this._pendingFrames.get(path);
        if (pending) return pending;
        const scope = this.resourceScope;
        const request: Promise<SpriteFrame | null> = this.assets.load(path, SpriteFrame).then((frame) => {
            if (scope.disposed || scope !== this.resourceScope) return null;
            this._frames.set(path, frame);
            return frame;
        }, (error: unknown) => {
            if (!isResourceLoadCancelled(error) && scope === this.resourceScope) console.warn('[BattleToken] 加载图失败', path, error);
            return null;
        });
        this._pendingFrames.set(path, request);
        const clear = (): void => {
            if (this._pendingFrames.get(path) === request) this._pendingFrames.delete(path);
        };
        void request.then(clear, clear);
        return request;
    }

    private _iconPathOf(resId: number, snapshot = this._snapshot): string | null {
        if (!snapshot || resId <= 0) return null;
        const goods = goodsOf(snapshot, resId);
        if (!goods || !goods.icon) return null;
        const ref = resolveRewardIconRef(goods);
        return ref ? spriteFramePath(ref.root, ref.name) : null;
    }

    private _rewardIcon(resId: number): SpriteFrame | null {
        const path = this._iconPathOf(resId);
        return path ? this._frames.get(path) ?? null : null;
    }

    private _frameOrNull(path: string | null): SpriteFrame | null {
        return path ? this._frames.get(path) ?? null : null;
    }

    private _setFrame(sprite: Sprite, path: string | null): void {
        sprite.spriteFrame = this._frameOrNull(path);
    }
}

function collectTabButtons(tabBar: Node | null): readonly TabButton[] {
    if (!tabBar || !tabBar.isValid) {
        console.warn('[BattleToken] tabBar 未装配，底栏页签不可点 —— 检查 BattleToken.prefab 的 `tabBar` 绑定');
        return [];
    }
    const buttons = tabBar.getComponentsInChildren(TabButton);
    if (buttons.length === 0) {
        console.warn('[BattleToken] tabBar 下没有 TabButton，底栏页签不可点 —— 检查四个页签是否用了 ui/common/TabButton');
    }
    return buttons;
}
