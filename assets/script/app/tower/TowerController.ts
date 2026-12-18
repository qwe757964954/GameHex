import { SpriteFrame } from 'cc';
import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { readItemCounts } from '../card/ItemBag';
import { CmdShopType } from '../generated/netProto/CmdInterface';
import { readRoleRow } from '../main/MainRoleRow';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../net/ScopedNetSender';
import { toCount, type GameRequestStatus, NetRequestStatus } from '../net/RequestGuard';
import { RequestShopBuy } from '../net/RequestShopMsg';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
import {
    type DrawCount, type IRecruitRateItem, type RecruitConfig, type RecruitDialog, type RecruitDrop,
    type RecruitResult, RecruitAction, mergeRewards, recruitCost, recruitRateItems, recruitRates,
    recruitResultDialog, recruitView, validRecruitConfig, fragmentGoal,
} from './TowerRecruitModel';
import { roleRepository } from '../role/RoleRepository';
import { parseZCModifierCatalogs, type ZCModifierCatalogs } from '../zcds/model/ZCModifierRuntime';
import {
    applyFormationDraftSlot, buildTowerGrowthView, buildTowerView, canPerformTowerAction, currentFormationSlotIds,
    planFormationSaveOps, toggleFormationDraftCard,
    TowerAction, TowerGrowthTab, type FormationSlotIds, type TowerConfig, type TowerGrade,
    type TowerLevel, type TowerSlot, type TowerViewState,
} from './TowerModel';
import { TowerEvent, TowerIntent, TowerOutput, type RecruitArt, type TowerIntentEvent, type TowerOutputEvent } from './TowerEvents';

interface TowerTables {
    readonly configs: readonly TowerConfig[];
    readonly levels: readonly TowerLevel[];
    readonly grades: readonly TowerGrade[];
    readonly catalog: ZCModifierCatalogs;
}

export class TowerController extends ControllerBase {
    private tables: TowerTables | null = null;
    private towers: readonly Readonly<CmdTowerDefence>[] | undefined;
    private selectedId = 0;
    private draftSlots: FormationSlotIds | null = null;
    private growthTab: TowerGrowthTab | null = null;
    private pending = false;
    private refreshAfterRequest = false;
    private readonly sender: ScopedNetSender;
    private recruitConfig: RecruitConfig | null = null;
    private rates = '';
    private rateItems: readonly IRecruitRateItem[] = [];
    private art: RecruitArt | null = null;
    private recruiting = false;
    private dialog: RecruitDialog | null = null;
    private result: RecruitResult | null = null;
    private unconfirmed = false;

    constructor(context: IControllerContext, private readonly caller: object) {
        super(context, 'tower');
        this.sender = new ScopedNetSender(() => GameNet.instance, caller, {
            name: 'tower-net',
            isAlive: () => !this.isDisposed,
        });
        this.own(() => this.sender.dispose());
    }

    start(): void {
        this.listen(TowerEvent.Intent, this.onIntent);
        const cache = CacheMgr.instance;
        cache.setEventChange('CmdItem', this, this.render);
        cache.setEventChange('CmdRole', this, this.render);
        this.own(() => cache.removeEventChange('CmdItem', this, this.render));
        this.own(() => cache.removeEventChange('CmdRole', this, this.render));
        GameNet.instance.addEvent('CmdTowerDefenceActiveBroMsg', this.caller, this.onActivated);
        void this.refresh();
    }

    private readonly onActivated = (): void => {
        if (this.pending) this.refreshAfterRequest = true;
        else void this.refresh();
    };

    private readonly onIntent = (intent: TowerIntentEvent): void => {
        if (this.pending) return;
        if (intent.kind === TowerIntent.Retry) {
            void this.refresh();
            return;
        }
        const state = this.present();
        if (!state) return;
        if (intent.kind === TowerIntent.Recruit) {
            this.onRecruit(intent.action, state);
            return;
        }
        if (this.recruiting && (intent.kind !== TowerIntent.Select || this.dialog || this.result)) return;
        switch (intent.kind) {
            case TowerIntent.Select:
                this.growthTab = null;
                this.select(state.cards[intent.index]?.id);
                return;
            case TowerIntent.FormationCard:
                this.growthTab = null;
                this.onFormationCard(state, intent.index);
                return;
            case TowerIntent.Slot:
                this.onFormationSlot(state, intent.index);
                return;
            case TowerIntent.SaveFormation:
                void this.saveFormation(state);
                return;
            case TowerIntent.DiscardFormation:
                if (this.draftSlots !== null) {
                    this.draftSlots = null;
                    this.render();
                }
                return;
            case TowerIntent.Level:
                if (!state.selected.level) return;
                this.growthTab = TowerGrowthTab.Level;
                this.render();
                return;
            case TowerIntent.Grade:
                this.growthTab = TowerGrowthTab.Grade;
                this.render();
                return;
            case TowerIntent.GrowthTab:
                if (intent.tab === TowerGrowthTab.Level && !state.selected.level) return;
                this.growthTab = intent.tab;
                this.render();
                return;
            case TowerIntent.CloseGrowth:
                this.growthTab = null;
                this.render();
                return;
            case TowerIntent.ConfirmGrowth:
                if (!this.growthTab) return;
                if (this.growthTab === TowerGrowthTab.Level) this.perform(state, TowerAction.Level);
                else this.perform(state, state.selected.level ? TowerAction.Grade : TowerAction.Activate);
                return;
        }
    };

    private async openRecruit(): Promise<void> {
        this.pending = true;
        this.render();
        try {
            if (!this.recruitConfig) {
                const { configs, assets } = this.resources;
                const [rows, drops, forge, blueprint, gold] = await Promise.all([
                    configs.getTable<RecruitConfig>('qingShen'),
                    configs.getTable<RecruitDrop>('itemBoxPro'),
                    assets.load('image/role_forge/rl_forge_bg/spriteFrame', SpriteFrame, { bundle: 'main-pages' }),
                    assets.load('image/adventure/reward-blueprint/spriteFrame', SpriteFrame, { bundle: 'main-pages' }),
                    assets.load('image/adventure/reward-coins/spriteFrame', SpriteFrame, { bundle: 'main-pages' }),
                ]);
                if (this.isDisposed) return;
                const config = rows.find(row => row.id === 1);
                if (!validRecruitConfig(config) || !this.tables || this.tables.configs.length !== 4) {
                    throw new Error('防御塔招募配置不匹配');
                }
                this.art = { forge, blueprint, gold };
                this.rates = recruitRates(this.tables.configs, drops, config.rewards[0].resId);
                this.rateItems = recruitRateItems(this.tables.configs, drops, config.rewards[0].resId);
                this.recruitConfig = config;
            }
            this.recruiting = true;
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[TowerController] recruit', error);
            this.tip('招募资源加载失败，请重试');
        } finally {
            this.finishRequest();
        }
    }

    private finishRequest(): void {
        if (this.isDisposed) return;
        this.pending = false;
        if (this.refreshAfterRequest) {
            this.refreshAfterRequest = false;
            void this.refresh();
        } else {
            this.render();
        }
    }

    private onRecruit(action: RecruitAction, state: TowerViewState): void {
        if (!this.recruiting) {
            if (action === RecruitAction.Open) {
                this.draftSlots = null;
                this.growthTab = null;
                void this.openRecruit();
            }
            return;
        }
        const config = this.recruitConfig;
        const tables = this.tables;
        if (!config || !tables) return;
        const current = this.result ? recruitResultDialog(this.result, tables.configs, state) : this.dialog;
        if (current && action !== RecruitAction.Dismiss && current.action !== action) return;
        const tower = state.selected;
        this.dialog = null;
        this.result = null;
        switch (action) {
            case RecruitAction.Back:
                this.recruiting = false;
                break;
            case RecruitAction.Once:
            case RecruitAction.Ten: {
                const count = action === RecruitAction.Once ? 1 : 10;
                const missing = recruitCost(config, count) - (state.items.get(String(config.priceType)) ?? 0);
                if (missing > 0) this.showSupply(missing);
                else if (!this.unconfirmed) {
                    void this.buy(config, count, state);
                    return;
                }
                break;
            }
            case RecruitAction.Help:
                this.dialog = {
                    title: '招募说明',
                    body: '单次招募消耗 1 杯啤酒，十连消耗 10 杯。\n点击塔卡可查看碎片进度，选择不影响掉落。\n\n集齐碎片后，可在防御塔页激活或升星。',
                };
                break;
            case RecruitAction.Detail:
                this.dialog = { title: tower.name, tower, body: `${tower.skill}　${tower.effect}\n\n持有碎片 ${tower.pieces}\n`
                    + (fragmentGoal(tower) === undefined ? '已满星' : `${tower.level ? '升星' : '激活'}需要 ${fragmentGoal(tower)} 片`) };
                break;
            case RecruitAction.Rates:
                this.dialog = {
                    title: '普通池概率',
                    body: this.rates,
                    rateItems: this.rateItems,
                    rateFootnote: '按普通池权重折算，不含保底。',
                };
                break;
            case RecruitAction.Supply:
                this.showSupply(0);
                break;
            case RecruitAction.Grow:
                if (!current?.tower || current.action !== action) break;
                this.selectedId = current.tower.id;
                this.recruiting = false;
                break;
        }
        this.render();
    }

    private showSupply(missing: number): void {
        this.dialog = {
            title: missing ? '啤酒不足' : '获取啤酒',
            supply: true,
            body: (missing ? `还差 ${missing} 杯啤酒\n\n` : '') + '可在资源商店兑换，\n也可从部分关卡奖励中获得。',
        };
    }

    private async buy(config: RecruitConfig, count: DrawCount, state: TowerViewState): Promise<void> {
        this.pending = true;
        this.render();
        try {
            // 老端请神商城按购买次数结算，塔卡选择只用于预览。
            const request: CmdShopBuyReqMsg = { id: config.id, cmdShopType: CmdShopType.god, buyTimes: count };
            const outcome = await this.sender.send<CmdShopBuyRspMsg>(
                receive => new RequestShopBuy(request, this.caller, receive),
                { tag: 'TowerRecruit', allowRetry: false, expiresMs: WRITE_TIMEOUT_MS },
            );
            if (this.isDisposed) return;
            if (outcome.status === ScopedRequestStatus.Rejected) return;
            if (outcome.status === ScopedRequestStatus.Offline) {
                this.tip('网络未连接，请稍后重试');
                return;
            }
            const rewards = outcome.status === ScopedRequestStatus.Ok ? mergeRewards(outcome.response?.tlCmdGoods ?? []) : [];
            if (!rewards.length) {
                this.unconfirmed = true;
                this.tip('招募结果未确认，请核对背包，勿重复消费');
                return;
            }
            this.result = { rewards, count, target: state.selected.id, before: state.selected.pieces };
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[TowerController] buy', error);
            this.unconfirmed = true;
            this.tip('招募结果未确认，请核对背包');
        } finally {
            this.finishRequest();
        }
    }

    private select(id: number | undefined): void {
        if (id === undefined) return;
        this.selectedId = id;
        this.render();
    }

    private onFormationCard(state: TowerViewState, index: number): void {
        const update = toggleFormationDraftCard(state, index);
        this.selectedId = update.selectedId;
        if (update.status === 'deployed' || update.status === 'removed') {
            this.draftSlots = update.slotIds;
            this.render();
            return;
        }
        this.render();
        if (update.status === 'locked') this.tip('请先在防御塔页面激活该防御塔');
        else if (update.status === 'full') this.tip('上阵位已满，请先下阵');
    }

    private onFormationSlot(state: TowerViewState, index: number): void {
        const update = applyFormationDraftSlot(state, index);
        this.selectedId = update.selectedId;
        if (update.status === 'removed' || update.status === 'deployed') {
            this.draftSlots = update.slotIds;
            this.render();
            return;
        }
        if (update.status === 'empty') this.tip('请点击下方已解锁防御塔上阵');
    }

    private async saveFormation(state: TowerViewState): Promise<void> {
        const ops = planFormationSaveOps(state.slots, currentFormationSlotIds(state));
        if (!ops.length) {
            this.draftSlots = null;
            this.render();
            this.tip('编队已保存');
            return;
        }
        let allOk = true;
        await this.refresh(async () => {
            for (const op of ops) {
                const status = await roleRepository.requestGrowth('CmdTowerDefenceUpReqMsg', op, this.caller);
                if (this.isDisposed) return NetRequestStatus.Failed;
                if (status !== NetRequestStatus.Ok) {
                    allOk = false;
                    return status;
                }
            }
            return NetRequestStatus.Ok;
        });
        if (this.isDisposed) return;
        this.draftSlots = null;
        this.render();
        if (allOk) this.tip('编队已保存');
    }

    private perform(state: TowerViewState, action: TowerAction, slot?: TowerSlot): void {
        if (!canPerformTowerAction(state, action, slot)) return;
        void this.refresh(() => this.requestAction(action, state.selected.id, slot));
    }

    private requestAction(action: TowerAction, id: number, slot?: TowerSlot) {
        switch (action) {
            case TowerAction.Activate: return roleRepository.requestGrowth('CmdTowerDefenceActiveReqMsg', { id }, this.caller);
            case TowerAction.Level: return roleRepository.requestGrowth('CmdTowerDefenceLevelUpReqMsg', { id }, this.caller);
            case TowerAction.Grade: return roleRepository.requestGrowth('CmdTowerDefenceGradeUpReqMsg', { id }, this.caller);
            case TowerAction.Remove: return roleRepository.requestGrowth('CmdTowerDefenceUpReqMsg', { id, index: 0 }, this.caller);
            case TowerAction.Deploy: return roleRepository.requestGrowth('CmdTowerDefenceUpReqMsg', { id, index: slot }, this.caller);
        }
    }

    private async loadTables(): Promise<TowerTables> {
        const configs = this.resources.configs;
        const [towers, levels, grades, skills] = await Promise.all([
            configs.getTable<TowerConfig>('towerDefence'),
            configs.getTable<TowerLevel>('towerLevel'),
            configs.getTable<TowerGrade>('towerGrade'),
            configs.getTable<Record<string, unknown>>('pvpSkillPlan'),
        ]);
        if (!towers.length || !levels.length || !grades.length || !skills.length) throw new Error('防御塔配置不完整');
        return {
            configs: [...towers].sort((a, b) => a.sortId - b.sortId),
            levels, grades, catalog: parseZCModifierCatalogs([], [], { pvpSkillPlan: skills }),
        };
    }

    private async refresh(write?: () => Promise<GameRequestStatus>): Promise<void> {
        this.pending = true;
        this.render();
        try {
            if (write) {
                const status = await write().catch(error => {
                    console.warn('[TowerController] write', error);
                    return NetRequestStatus.Failed;
                });
                if (this.isDisposed) return;
                if (status !== NetRequestStatus.Ok) this.tip('操作未确认，正在刷新防御塔数据');
            }
            const tables = this.tables ?? await this.loadTables();
            if (this.isDisposed) return;
            this.refreshAfterRequest = false;
            const towers = await roleRepository.loadTowers(this.caller);
            if (this.isDisposed) return;
            if (!towers || !validTowerList(towers)) throw new Error('防御塔列表请求失败或返回无效数据');
            this.tables = tables;
            this.towers = towers;
        } catch (error) {
            if (this.isDisposed) return;
            this.towers = undefined;
            this.growthTab = null;
            console.warn('[TowerController] refresh', error);
            this.tip('防御塔数据加载失败，请重试');
        } finally {
            this.finishRequest();
        }
    }

    private present(): TowerViewState | null {
        const tables = this.tables;
        const role = readRoleRow();
        return tables && this.towers
            ? buildTowerView(tables.configs, tables.levels, tables.grades, tables.catalog, this.towers,
                this.selectedId, readItemCounts(), toCount(role?.gold), toCount(role?.coin),
                this.draftSlots ?? undefined)
            : null;
    }

    private readonly render = (): void => {
        const state = this.present();
        const dialog = this.result && this.tables && state
            ? recruitResultDialog(this.result, this.tables.configs, state) : this.dialog;
        const recruit = state && this.recruiting && this.recruitConfig
            ? recruitView(state, this.recruitConfig, dialog, this.unconfirmed) : null;
        const growth = state && this.growthTab ? buildTowerGrowthView(state, this.growthTab) : null;
        this.emit({ kind: TowerOutput.Render, state, pending: this.pending, recruit, art: this.art, growth });
    };

    private tip(text: string): void {
        this.emit({ kind: TowerOutput.Tip, text });
    }

    private emit(output: TowerOutputEvent): void {
        EventMgr.instance.emit(TowerEvent.Output, output);
    }
}

function validTowerList(towers: readonly Readonly<CmdTowerDefence>[]): boolean {
    const ids = new Set<number>();
    const occupied = new Set<number>();
    for (const tower of towers) {
        if (!tower || !Number.isSafeInteger(tower.id) || tower.id < 1 || ids.has(tower.id)
            || !Number.isSafeInteger(tower.level) || tower.level < 0
            || !Number.isSafeInteger(tower.curQuality) || tower.curQuality < 0
            || (tower.level === 0 && (tower.curQuality !== 0 || tower.battle !== 0))
            || (tower.level > 0 && tower.curQuality === 0)
            || (tower.battle !== 0 && tower.battle !== 1 && tower.battle !== 2)
            || occupied.has(tower.battle)) return false;
        ids.add(tower.id);
        if (tower.battle) occupied.add(tower.battle);
    }
    return true;
}
