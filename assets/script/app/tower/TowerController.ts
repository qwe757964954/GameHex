import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { readItemCounts } from '../card/ItemBag';
import { readRoleRow } from '../main/MainRoleRow';
import { CacheMgr } from '../net/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount, type GameRequestStatus, NetRequestStatus } from '../net/RequestGuard';
import { roleRepository } from '../role/RoleRepository';
import { parseZCModifierCatalogs, type ZCModifierCatalogs } from '../zcds/model/ZCModifierRuntime';
import {
    buildTowerView, canPerformTowerAction, TOWER_SLOTS, TowerAction, type TowerConfig, type TowerGrade,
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
    private pending = false;
    private refreshAfterRequest = false;

    constructor(context: IControllerContext, private readonly caller: object) {
        super(context, 'tower');
    }

    start(): void {
        this.listen(TowerEvent.Intent, this.onIntent);
        const cache = CacheMgr.instance;
        cache.setEventChange('CmdItem', this, this.render);
        cache.setEventChange('CmdRole', this, this.render);
        this.own(() => cache.removeEventChange('CmdItem', this, this.render));
        this.own(() => cache.removeEventChange('CmdRole', this, this.render));
        GameNet.instance.addEvent('CmdTowerDefenceActiveBroMsg', this.caller, this.onActivated);
        this.own(() => GameNet.instance.removeCaller(this.caller));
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
            case TowerIntent.Select:
                this.select(state.cards[intent.index]?.id);
                return;
            case TowerIntent.Slot: {
                const occupant = state.slots[intent.index];
                if (occupant) this.select(occupant.id);
                else this.perform(state, TowerAction.Deploy, TOWER_SLOTS[intent.index]);
                return;
            }
            case TowerIntent.Level:
                this.perform(state, TowerAction.Level);
                return;
            case TowerIntent.Grade:
                this.perform(state, state.selected.level ? TowerAction.Grade : TowerAction.Activate);
                return;
            case TowerIntent.Deployment:
                if (state.selected.slot) this.perform(state, TowerAction.Remove);
                else this.perform(state, TowerAction.Deploy, TOWER_SLOTS.find((_, index) => !state.slots[index]));
                return;
        }
    };

    private select(id: number | undefined): void {
        if (id === undefined) return;
        this.selectedId = id;
        this.render();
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
            console.warn('[TowerController] refresh', error);
            this.tip('防御塔数据加载失败，请重试');
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                if (this.refreshAfterRequest) {
                    this.refreshAfterRequest = false;
                    void this.refresh();
                } else {
                    this.render();
                }
            }
        }
    }

    private present(): TowerViewState | null {
        const tables = this.tables;
        return tables && this.towers
            ? buildTowerView(tables.configs, tables.levels, tables.grades, tables.catalog, this.towers,
                this.selectedId, readItemCounts(), toCount(readRoleRow()?.gold))
            : null;
    }

    private readonly render = (): void => {
        this.emit({ kind: TowerOutput.Render, state: this.present(), pending: this.pending });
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
