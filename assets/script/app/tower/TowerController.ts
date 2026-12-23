import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { readItemCounts } from '../card/ItemBag';
import { readRoleRow } from '../main/MainRoleRow';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { ScopedNetSender } from '../net/ScopedNetSender';
import { toCount, type GameRequestStatus, NetRequestStatus } from '../net/RequestGuard';
import { roleRepository } from '../role/RoleRepository';
import { parseZCModifierCatalogs, type ZCModifierCatalogs } from '../zcds/model/ZCModifierRuntime';
import {
    applyFormationDraftSlot, buildTowerGrowthView, buildTowerView, canPerformTowerAction, currentFormationSlotIds,
    planFormationSaveOps, toggleFormationDraftCard, validTowerList,
    TowerAction, TowerGrowthTab, type FormationSlotIds, type TowerConfig, type TowerGrade,
    type TowerLevel, type TowerSlot, type TowerViewState,
} from './TowerModel';
import { TowerEvent, TowerIntent, TowerOutput, type TowerIntentEvent, type TowerOutputEvent } from './TowerEvents';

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
        switch (intent.kind) {
            case TowerIntent.OpenRecruit:
                this.draftSlots = null;
                this.growthTab = null;
                this.render();
                this.emit({
                    kind: TowerOutput.OpenRecruit,
                    towerId: intent.towerId > 0 ? intent.towerId : state.selected.id,
                });
                return;
            case TowerIntent.FocusTower:
                this.growthTab = null;
                if (state.cards.some(card => card.id === intent.towerId)) this.selectedId = intent.towerId;
                this.render();
                return;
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
        const growth = state && this.growthTab ? buildTowerGrowthView(state, this.growthTab) : null;
        this.emit({ kind: TowerOutput.Render, state, pending: this.pending, growth });
    };

    private tip(text: string): void {
        this.emit({ kind: TowerOutput.Tip, text });
    }

    private emit(output: TowerOutputEvent): void {
        EventMgr.instance.emit(TowerEvent.Output, output);
    }
}