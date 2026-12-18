import { GAME_CONFIG_TABLE } from '../../../core/config/TableNames';
import { MS_PER_SECOND } from '../../../core/time/TimeMs';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ScopedRequestStatus } from '../../net/ScopedNetSender';
import { buildStaminaHarvestState, readStaminaHarvestConfig, type IStaminaHarvestConfig, type IStaminaHarvestConfigRow } from '../model/StaminaHarvest';
import { STAMINA_HARVEST_TEXT, StaminaHarvestEvent, StaminaHarvestOutput, type StaminaHarvestOutputEvent, type StaminaHarvestClaim } from './StaminaHarvestEvents';

export interface IStaminaHarvestClaimResult {
    readonly status: ScopedRequestStatus;
    readonly count: number;
}

export interface IStaminaHarvestRepository {
    getBatches(): readonly CmdGranary[];
    subscribe(listener: () => void): () => void;
    claim(id: string | null): Promise<IStaminaHarvestClaimResult>;
    dispose(): void;
}

export class StaminaHarvestController extends ControllerBase {
    private config: IStaminaHarvestConfig | null = null;
    private pending = false;

    constructor(
        private readonly context: IControllerContext,
        private readonly repository: IStaminaHarvestRepository,
    ) {
        super(context, 'stamina-harvest');
        this.own(() => this.repository.dispose());
    }

    async start(): Promise<void> {
        try {
            const rows = await this.context.configs.getTable<IStaminaHarvestConfigRow>(GAME_CONFIG_TABLE);
            if (this.isDisposed) return;
            this.config = readStaminaHarvestConfig(rows);
        } catch (error) {
            if (this.isDisposed) return;
            console.error('[StaminaHarvest] 粮仓配置加载失败', error);
            this.tip(STAMINA_HARVEST_TEXT.loadFailed);
            this.render();
            return;
        }
        this.listen(StaminaHarvestEvent.Claim, this.onClaim);
        this.own(this.repository.subscribe(this.onRepositoryChange));
        const timer = setInterval(this.render, MS_PER_SECOND);
        this.own(() => clearInterval(timer));
        this.render();
    }

    private readonly onRepositoryChange = (): void => {
        // 批量领取 deleteMany 会按条触发 OnRemove，在途期间跳过中间态，由 finally 统一刷新一次。
        if (!this.pending) this.render();
    };

    private readonly render = (): void => {
        this.publish({
            kind: StaminaHarvestOutput.Render,
            state: this.config ? buildStaminaHarvestState(this.config, this.repository.getBatches(), Date.now(), this.pending) : null,
        });
    };

    private async onClaim(id: StaminaHarvestClaim): Promise<void> {
        if (this.pending) return;
        const config = this.config;
        const { readyCount, slots } = buildStaminaHarvestState(config, this.repository.getBatches(), Date.now(), false);
        if (!readyCount || (id !== null && !slots.some(slot => slot.id === id))) {
            this.tip(STAMINA_HARVEST_TEXT.noReward);
            this.render();
            return;
        }
        this.pending = true;
        this.render();
        try {
            const result = await this.repository.claim(id);
            if (this.isDisposed) return;
            if (result.count > 0) {
                this.publish({ kind: StaminaHarvestOutput.Reward, amount: result.count * config.amount });
            } else if (result.status === ScopedRequestStatus.Offline) {
                this.tip(STAMINA_HARVEST_TEXT.offline);
            } else if (result.status === ScopedRequestStatus.Unconfirmed) {
                this.tip(STAMINA_HARVEST_TEXT.unconfirmed);
            } else if (result.status === ScopedRequestStatus.Ok) {
                this.tip(STAMINA_HARVEST_TEXT.noReward);
            }
        } catch (error) {
            if (this.isDisposed) return;
            console.error('[StaminaHarvest] 领取异常', error);
            this.tip(STAMINA_HARVEST_TEXT.unconfirmed);
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                this.render();
            }
        }
    }

    private tip(text: string): void {
        this.publish({ kind: StaminaHarvestOutput.Tip, text });
    }

    private publish(output: StaminaHarvestOutputEvent): void {
        EventMgr.instance.emit(StaminaHarvestEvent.Output, output);
    }
}
