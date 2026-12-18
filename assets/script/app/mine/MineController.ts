import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { CardLineupEvent, type IHeroUpgradedPayload } from '../card/CardLineupEvents';
import { UpgradeHeroResult } from '../card/CardUpgradeResults';
import { readItemCounts } from '../card/ItemBag';
import { readRoleRow } from '../main/MainRoleRow';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { MineEvent, MineIntent, MineOutput, type MineIntentEvent, type MineOutputEvent } from './MineEvents';
import { mineRepository, type IMineRepository } from './MineRepository';
import { MineModel } from './model/MineModel';

const TEXT = {
    loadFailed: '金矿数据加载失败，请重试',
    upgradeSuccess: '升级成功',
    upgradeOffline: '未连接服务器，先登录才能升级',
    upgradeFailed: '升级失败，请稍后再试',
} as const;

export class MineController extends ControllerBase {
    private model: MineModel | null = null;
    private pending = false;

    constructor(
        context: IControllerContext,
        private readonly caller: object,
        private readonly repository: IMineRepository = mineRepository,
    ) {
        super(context, 'mine');
    }

    start(): void {
        this.listen(MineEvent.Intent, this.onIntent);
        this.listen(CardLineupEvent.HeroUpgraded, this.onHeroUpgraded);
        const cache = CacheMgr.instance;
        for (const table of ['CmdItem', 'CmdRole'] as const) {
            cache.setEventChange(table, this, this.render);
            this.own(() => cache.removeEventChange(table, this, this.render));
        }
        this.own(() => GameNet.instance.removeCaller(this.caller));
        void this.load();
    }

    private readonly onIntent = (intent: MineIntentEvent): void => {
        if (this.pending) return;
        if (intent.kind === MineIntent.Retry) {
            if (!this.model) void this.load();
            return;
        }
        const model = this.model;
        if (!model) return;
        if (intent.kind === MineIntent.Submit) {
            const state = model.present(readItemCounts(), this.roleFields());
            if (!state.configured || state.maxed) return;
            if (!state.canUpgrade) {
                if (state.blockedReason) this.tip(state.blockedReason);
                return;
            }
            void this.submit(model, state.heroId);
        }
    };

    private readonly onHeroUpgraded = (payload: IHeroUpgradedPayload): void => {
        if (!this.model || payload.heroId !== this.model.heroId || payload.level === this.model.level) return;
        this.model.applyLevel(payload.level);
        this.render();
    };

    private async load(): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const tables = await this.repository.loadTables(this.resources.configs);
            if (this.isDisposed) return;
            const level = await this.repository.loadLevel(tables.heroId);
            if (this.isDisposed) return;
            if (level === null || !Number.isSafeInteger(level) || level < 0) {
                throw new Error(TEXT.loadFailed);
            }
            this.model = new MineModel(tables, level);
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[MineController] load', error);
            this.tip(TEXT.loadFailed);
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                this.render();
            }
        }
    }

    private async submit(model: MineModel, heroId: number): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const result = await this.repository.upgrade(heroId, this.caller);
            if (this.isDisposed) return;
            if (result.kind === UpgradeHeroResult.Success) {
                model.applyLevel(result.level);
                this.repository.applyLevel(result.heroId, result.level);
                EventMgr.instance.emit(CardLineupEvent.HeroUpgraded, { heroId: result.heroId, level: result.level });
                this.tip(TEXT.upgradeSuccess);
            } else if (result.kind === UpgradeHeroResult.Offline) {
                this.tip(TEXT.upgradeOffline);
            } else {
                this.tip(TEXT.upgradeFailed);
            }
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[MineController] submit', error);
            this.tip(TEXT.upgradeFailed);
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                this.render();
            }
        }
    }

    private readonly render = (): void => {
        this.emit({
            kind: MineOutput.Render,
            state: this.model?.present(readItemCounts(), this.roleFields()) ?? null,
            pending: this.pending,
        });
    };

    /** CmdRole 是生成类，没有 string 索引签名；模型按 roleProperty.key 动态取值，这里在边界摊平成字段表。 */
    private roleFields(): Readonly<Record<string, unknown>> | null {
        const row = readRoleRow();
        return row ? { ...row } : null;
    }

    private tip(text: string): void {
        this.emit({ kind: MineOutput.Tip, text });
    }

    private emit(output: MineOutputEvent): void {
        EventMgr.instance.emit(MineEvent.Output, output);
    }
}
