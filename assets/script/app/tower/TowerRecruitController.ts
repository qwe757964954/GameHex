import { SpriteFrame } from 'cc';
import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { readItemCounts } from '../card/ItemBag';
import { CmdShopType } from '../generated/netProto/CmdInterface';
import { readRoleRow } from '../main/MainRoleRow';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../net/ScopedNetSender';
import { toCount, NetRequestStatus } from '../net/RequestGuard';
import { RequestShopBuy } from '../net/RequestShopMsg';
import { WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { roleRepository } from '../role/RoleRepository';
import { parseZCModifierCatalogs, type ZCModifierCatalogs } from '../zcds/model/ZCModifierRuntime';
import {
    buildTowerView, validTowerList, type TowerConfig, type TowerGrade, type TowerLevel, type TowerViewState,
} from './TowerModel';
import {
    type DrawCount, type IRecruitRateItem, type RecruitConfig, type RecruitDialog, type RecruitDrop,
    type RecruitResult, RecruitAction, defaultRecruitTowerId, isRecruitResultUnconfirmed,
    markRecruitResultUnconfirmed, mergeRewards, recruitCost, recruitRateItems, recruitRates,
    recruitResultDialog, recruitView, validRecruitConfig, fragmentGoal,
} from './TowerRecruitModel';
import {
    TowerRecruitEvent, TowerRecruitIntent, TowerRecruitOutput,
    type RecruitArt, type TowerRecruitIntentEvent, type TowerRecruitOutputEvent,
} from './TowerRecruitEvents';

interface TowerTables {
    readonly configs: readonly TowerConfig[];
    readonly levels: readonly TowerLevel[];
    readonly grades: readonly TowerGrade[];
    readonly catalog: ZCModifierCatalogs;
}

export class TowerRecruitController extends ControllerBase {
    private tables: TowerTables | null = null;
    private towers: readonly Readonly<CmdTowerDefence>[] | undefined;
    private selectedId = 0;
    private selectionInitialized = false;
    private pending = false;
    private refreshAfterRequest = false;
    private readonly sender: ScopedNetSender;
    private recruitConfig: RecruitConfig | null = null;
    private rates = '';
    private rateItems: readonly IRecruitRateItem[] = [];
    private art: RecruitArt | null = null;
    private dialog: RecruitDialog | null = null;
    private result: RecruitResult | null = null;

    constructor(context: IControllerContext, private readonly caller: object, initialTowerId = 0) {
        super(context, 'tower-recruit');
        if (Number.isSafeInteger(initialTowerId) && initialTowerId > 0) this.selectedId = initialTowerId;
        this.sender = new ScopedNetSender(() => GameNet.instance, caller, {
            name: 'tower-recruit-net',
            isAlive: () => !this.isDisposed,
        });
        this.own(() => this.sender.dispose());
    }

    start(): void {
        this.listen(TowerRecruitEvent.Intent, this.onIntent);
        const cache = CacheMgr.instance;
        cache.setEventChange('CmdItem', this, this.render);
        cache.setEventChange('CmdRole', this, this.render);
        this.own(() => cache.removeEventChange('CmdItem', this, this.render));
        this.own(() => cache.removeEventChange('CmdRole', this, this.render));
        const net = GameNet.instance;
        net.addEvent('CmdTowerDefenceActiveBroMsg', this.caller, this.onActivated);
        this.own(() => net.removeEvent('CmdTowerDefenceActiveBroMsg', this.caller, this.onActivated));
        void this.refresh();
    }

    private readonly onActivated = (): void => {
        if (this.pending) this.refreshAfterRequest = true;
        else void this.refresh();
    };

    private readonly onIntent = (intent: TowerRecruitIntentEvent): void => {
        if (this.pending) return;
        if (intent.kind === TowerRecruitIntent.Retry) {
            void this.refresh();
            return;
        }
        const state = this.present();
        const config = this.recruitConfig;
        const tables = this.tables;
        if (!state || !config || !tables) return;
        if (intent.kind === TowerRecruitIntent.Tower) {
            if (this.dialog || this.result) return;
            this.emit({ kind: TowerRecruitOutput.OpenTower, towerId: state.selected.id });
            return;
        }
        if (intent.kind === TowerRecruitIntent.Select) {
            if (this.dialog || this.result) return;
            const id = state.cards[intent.index]?.id;
            if (id === undefined) return;
            this.selectedId = id;
            this.render();
            return;
        }
        if (intent.kind !== TowerRecruitIntent.Action) return;
        this.onAction(intent.action, state, config, tables);
    };

    private onAction(action: RecruitAction, state: TowerViewState, config: RecruitConfig,
        tables: TowerTables): void {
        const current = this.result ? recruitResultDialog(this.result, tables.configs, state) : this.dialog;
        if (current && action !== RecruitAction.Dismiss && current.action !== action) return;
        const tower = state.selected;
        this.dialog = null;
        this.result = null;
        switch (action) {
            case RecruitAction.Once:
            case RecruitAction.Ten: {
                const count = action === RecruitAction.Once ? 1 : 10;
                const missing = recruitCost(config, count) - (state.items.get(String(config.priceType)) ?? 0);
                if (missing > 0) this.showSupply(missing);
                else if (!isRecruitResultUnconfirmed()) {
                    void this.buy(config, count, state);
                    return;
                }
                break;
            }
            case RecruitAction.Help:
                this.dialog = {
                    title: '招募说明',
                    body: '单次招募消耗 1 个守卫塔芯片，十连消耗 10 个。\n点击塔卡可查看碎片进度，选择不影响掉落。\n\n集齐碎片后，可在防御塔页激活或升星。',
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
                this.emit({ kind: TowerRecruitOutput.OpenTower, towerId: current.tower.id });
                return;
            default:
                break;
        }
        this.render();
    }

    private showSupply(missing: number): void {
        this.dialog = {
            title: missing ? '守卫塔芯片不足' : '获取守卫塔芯片',
            supply: true,
            body: (missing ? `还差 ${missing} 个守卫塔芯片\n\n` : '') + '可在资源商店兑换，\n也可从部分关卡奖励中获得。',
        };
    }

    private async buy(config: RecruitConfig, count: DrawCount, state: TowerViewState): Promise<void> {
        this.pending = true;
        this.render();
        try {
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
                markRecruitResultUnconfirmed();
                this.tip('招募结果未确认，请核对背包，勿重复消费');
                return;
            }
            this.result = { rewards, count, target: state.selected.id, before: state.selected.pieces };
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[TowerRecruitController] buy', error);
            markRecruitResultUnconfirmed();
            this.tip('招募结果未确认，请核对背包');
        } finally {
            this.finishRequest();
        }
    }

    private async ensureRecruit(tables: TowerTables): Promise<void> {
        if (this.recruitConfig) return;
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
        if (!validRecruitConfig(config) || tables.configs.length !== 4) throw new Error('防御塔招募配置不匹配');
        this.art = { forge, blueprint, gold };
        this.rates = recruitRates(tables.configs, drops, config.rewards[0].resId);
        this.rateItems = recruitRateItems(tables.configs, drops, config.rewards[0].resId);
        this.recruitConfig = config;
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

    private async refresh(): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const tables = this.tables ?? await this.loadTables();
            if (this.isDisposed) return;
            this.refreshAfterRequest = false;
            const [towers] = await Promise.all([
                roleRepository.loadTowers(this.caller),
                this.ensureRecruit(tables),
            ]);
            if (this.isDisposed) return;
            if (!towers || !validTowerList(towers)) throw new Error('防御塔列表请求失败或返回无效数据');
            this.tables = tables;
            this.towers = towers;
            this.initSelection();
        } catch (error) {
            if (this.isDisposed) return;
            this.towers = undefined;
            console.warn('[TowerRecruitController] refresh', error);
            this.tip('招募数据加载失败，请重试');
        } finally {
            this.finishRequest();
        }
    }

    private initSelection(): void {
        if (this.selectionInitialized) return;
        this.selectionInitialized = true;
        if (this.selectedId > 0 && this.towers?.some(tower => tower.id === this.selectedId)) return;
        const state = this.present();
        if (!state) return;
        const preferred = defaultRecruitTowerId(state.cards);
        if (preferred > 0) this.selectedId = preferred;
    }

    private present(): TowerViewState | null {
        const tables = this.tables;
        const role = readRoleRow();
        return tables && this.towers
            ? buildTowerView(tables.configs, tables.levels, tables.grades, tables.catalog, this.towers,
                this.selectedId, readItemCounts(), toCount(role?.gold), toCount(role?.coin))
            : null;
    }

    private readonly render = (): void => {
        const state = this.present();
        const dialog = this.result && this.tables && state
            ? recruitResultDialog(this.result, this.tables.configs, state) : this.dialog;
        const recruit = state && this.recruitConfig
            ? recruitView(state, this.recruitConfig, dialog, isRecruitResultUnconfirmed()) : null;
        this.emit({ kind: TowerRecruitOutput.Render, state, pending: this.pending, recruit, art: this.art });
    };

    private tip(text: string): void {
        this.emit({ kind: TowerRecruitOutput.Tip, text });
    }

    private emit(output: TowerRecruitOutputEvent): void {
        EventMgr.instance.emit(TowerRecruitEvent.Output, output);
    }
}