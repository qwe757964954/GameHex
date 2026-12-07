
import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { GameNet } from '../net/GameNet';
import { roleRepository } from './RoleRepository';
import { RoleSkinEvent, RoleSkinIntent, RoleSkinOutput, type RoleSkinIntentEvent, type RoleSkinOutputEvent } from './RoleSkinEvents';
import { RoleSkinModel, type RoleSkinTables } from './RoleSkinModel';
import { NetRequestStatus } from '../net/RequestGuard';

export class RoleSkinController extends ControllerBase {
    private model: RoleSkinModel | null = null;
    private pending = false;

    constructor(context: IControllerContext, private readonly caller: object) {
        super(context, 'role-skin');
    }

    start(): void {
        this.listen(RoleSkinEvent.Intent, this.onIntent);
        this.own(() => GameNet.instance.removeCaller(this.caller));
        void this.load();
    }

    private onIntent(intent: RoleSkinIntentEvent): void {
        if (intent.kind === RoleSkinIntent.Talent) {
            this.emit({ kind: RoleSkinOutput.Talent });
            return;
        }
        if (this.pending) return;
        switch (intent.kind) {
            case RoleSkinIntent.Retry:
                void this.load();
                break;
            case RoleSkinIntent.Preview:
                this.model?.select(intent.id);
                this.render();
                break;
            case RoleSkinIntent.Equip:
                void this.equip();
                break;
        }
    }

    private async load(): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const configs = this.resources.configs;
            const [skins, collect, attacks, info] = await Promise.all([
                configs.getTable<RoleSkinTables['skins'][number]>('leadSkin'),
                configs.getTable<RoleSkinTables['collect'][number]>('leadSkinCollect'),
                configs.getTable<RoleSkinTables['attacks'][number]>('pvpSkill'),
                roleRepository.loadLeadInfo(this.caller),
            ]);
            if (this.isDisposed) return;
            if (!info) throw new Error('缺少主角信息回包');
            this.model = new RoleSkinModel({ skins, collect, attacks }, info);
        } catch (error) {
            if (!this.isDisposed) console.warn('[RoleSkinController] load', error);
        } finally {
            this.finish();
        }
    }

    private async equip(): Promise<void> {
        const model = this.model;
        const request = model?.equipRequest();
        if (!request) return;
        this.pending = true;
        this.render();
        try {
            let usage: CmdLeadSkinSelect | undefined;
            const status = await roleRepository.requestGrowth('CmdLeadSelectSkinReqMsg', request, this.caller, response => {
                usage = response.leadSkinSelect;
            });
            if (this.isDisposed) return;
            if (status === NetRequestStatus.Ok && usage?.skinId === request.skinId && usage.leadId === request.leadId) {
                model.applyEquipment(usage);
                EventMgr.instance.emit(RoleSkinEvent.Equipped, usage.skinId);
                this.emit({ kind: RoleSkinOutput.Tip, text: '皮肤已切换' });
                return;
            }
            const info = await roleRepository.loadLeadInfo(this.caller);
            if (this.isDisposed) return;
            if (info) {
                model.applyInfo(info);
                EventMgr.instance.emit(RoleSkinEvent.Equipped, info.leadSkinSelect?.skinId);
            }
            const confirmed = info?.leadSkinSelect?.skinId === request.skinId
                && info.leadSkinSelect.leadId === request.leadId;
            this.emit({ kind: RoleSkinOutput.Tip, text: confirmed ? '皮肤已切换' : '皮肤使用未确认，请重试' });
        } catch (error) {
            if (!this.isDisposed) {
                console.warn('[RoleSkinController] equip', error);
                this.emit({ kind: RoleSkinOutput.Tip, text: '皮肤使用未确认，请重试' });
            }
        } finally {
            this.finish();
        }
    }

    private finish(): void {
        if (this.isDisposed) return;
        this.pending = false;
        this.render();
    }

    private render(): void {
        this.emit({ kind: RoleSkinOutput.Render, state: this.model?.present() ?? null, pending: this.pending });
    }

    private emit(output: RoleSkinOutputEvent): void {
        EventMgr.instance.emit(RoleSkinEvent.Output, output);
    }
}
