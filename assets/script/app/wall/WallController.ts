import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import * as PvpWallService from '../battle/PvpWallService';
import { readItemCounts } from '../card/ItemBag';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { WallEvent, type WallIntentEvent, type WallOutputEvent, WallOutput, WallIntent } from './WallEvents';
import * as WallRepository from './WallRepository';
import { WallModel, type IWallAction } from './model/WallModel';

const TEXT = {
    loadFailed: '城墙数据加载失败，请重试',
    writeFailed: '操作未确认，已重新查询城墙数据',
    writeRefreshFailed: '操作未确认，请重新加载城墙数据',
    cost: '材料不足',
};

export class WallController extends ControllerBase {
    private model: WallModel | null = null;
    private pending = false;

    constructor(context: IControllerContext, private readonly caller: object) {
        super(context, 'wall');
    }

    start(): void {
        this.listen(WallEvent.Intent, this.onIntent);
        CacheMgr.instance.setEventChange('CmdItem', this, this.render);
        this.own(() => CacheMgr.instance.removeEventChange('CmdItem', this, this.render));
        this.own(() => GameNet.instance.removeCaller(this.caller));
        void this.load();
    }

    private readonly onIntent = (intent: WallIntentEvent): void => {
        if (intent.kind === WallIntent.Item) {
            this.emit({ kind: WallOutput.Item, id: intent.id });
            return;
        }
        if (this.pending) return;
        if (intent.kind === WallIntent.Retry) {
            void this.load();
            return;
        }
        const model = this.model;
        if (!model) return;
        if (intent.kind === WallIntent.SelectSkill) {
            if (model.selectSkill(intent.id)) this.render();
            return;
        }
        const state = model.present(readItemCounts());
        if (intent.kind === WallIntent.Preview) {
            if (state.cards.some(card => card.type === intent.id)) {
                model.previewType = intent.id;
                this.render();
            }
            return;
        }
        const action = intent.kind === WallIntent.Upgrade
            ? state.upgrade
            : intent.kind === WallIntent.UpgradeSkin
                ? state.upgradeSkin
                : intent.kind === WallIntent.Equip
                    ? state.equip
                    : intent.kind === WallIntent.Skill
                        ? state.skillRows.find(row => row.id === intent.id)?.action
                        : undefined;
        if (!action?.enabled) return;
        if (!action.affordable) {
            const cost = action.costs.find(entry => entry.owned < entry.number);
            if (intent.kind === WallIntent.UpgradeSkin && !state.preview.owned && cost) {
                this.emit({ kind: WallOutput.Item, id: cost.id });
            } else {
                this.tip(TEXT.cost);
            }
            return;
        }
        switch (intent.kind) {
            case WallIntent.Upgrade:
                void this.write(action, () => PvpWallService.upgradeWall(this.caller), wall => model.applyWall(wall));
                break;
            case WallIntent.Skill:
                void this.write(action, () => PvpWallService.upgradeWallSkill(intent.id, this.caller),
                    skill => model.applySkill(skill));
                break;
            case WallIntent.UpgradeSkin:
                void this.write(action, () => PvpWallService.upgradeWallSkin(state.preview.type, this.caller),
                    skin => model.applySkin(skin));
                break;
            case WallIntent.Equip:
                void this.write(action, () => PvpWallService.selectWallSkin(state.preview.type, this.caller),
                    wall => model.applyWall(wall));
                break;
        }
    };

    private async load(): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const tables = await WallRepository.loadTables(this.resources.configs);
            if (this.isDisposed) return;
            const info = await PvpWallService.fetchWallInfo(this.caller);
            if (this.isDisposed) return;
            if (!info) throw new Error(TEXT.loadFailed);
            this.model = new WallModel(tables, info);
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[WallController] load', error);
            this.tip(TEXT.loadFailed);
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                this.render();
            }
        }
    }

    private async write<T>(action: IWallAction, request: () => Promise<T | null>, apply: (result: T) => void): Promise<void> {
        this.pending = true;
        this.render();
        try {
            const previousHp = this.model?.present(readItemCounts()).hp;
            const result = await request();
            if (this.isDisposed) return;
            if (result === null) throw new Error(TEXT.writeFailed);
            apply(result);
            const hp = this.model?.present(readItemCounts()).hp;
            if (hp != null && previousHp != null && hp > previousHp) {
                this.tip(`耐久 +${hp - previousHp}`);
            }
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[WallController] write', action.text, error);
            const old = this.model;
            this.model = null;
            await this.load();
            if (this.isDisposed) return;
            if (this.model && old) {
                this.model.previewType = old.previewType;
                this.model.selectedSkillId = old.selectedSkillId;
            }
            this.tip(this.model ? TEXT.writeFailed : TEXT.writeRefreshFailed);
        } finally {
            if (!this.isDisposed) {
                this.pending = false;
                this.render();
            }
        }
    }

    private readonly render = (): void => {
        this.emit({ kind: WallOutput.Render, state: this.model?.present(readItemCounts()) ?? null, pending: this.pending });
    };

    private tip(text: string): void {
        this.emit({ kind: WallOutput.Tip, text });
    }

    private emit(output: WallOutputEvent): void {
        EventMgr.instance.emit(WallEvent.Output, output);
    }
}
