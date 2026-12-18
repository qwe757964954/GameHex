import { SpriteFrame } from 'cc';
import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { readItemCounts } from '../card/ItemBag';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { toCount } from '../net/RequestGuard';
import { TreasureEvent, TreasureIntent, TreasureOutput, type TreasureIntentEvent, type TreasureOutputEvent } from './TreasureEvents';
import { TreasureTab, type ITreasureCard } from './TreasureModel';
import * as TreasureRepository from './TreasureRepository';

export class TreasureController extends ControllerBase {
    private data: Awaited<ReturnType<typeof TreasureRepository.loadTreasure>> | null = null;
    private icons: ReadonlyMap<string, SpriteFrame> = new Map();
    private selected = 0;
    private tab = TreasureTab.Level;
    private pending = false;
    private loading = false;
    private error = '';
    private waiting: { readonly card: ITreasureCard; readonly level: boolean } | null = null;

    constructor(context: IControllerContext, private readonly caller: object) {
        super(context, 'treasure');
    }

    start(): void {
        this.listen(TreasureEvent.Intent, this.onIntent);
        const cache = CacheMgr.instance;
        for (const table of ['CmdArtifact', 'CmdItem', 'CmdRole'] as const) {
            cache.setEventChange(table, this, this.render);
            this.own(() => cache.removeEventChange(table, this, this.render));
        }
        this.own(() => GameNet.instance.removeCaller(this.caller));
        void this.load();
    }

    private async load(): Promise<void> {
        this.loading = true;
        this.error = '';
        this.render();
        try {
            const data = await TreasureRepository.loadTreasure(this.resources.configs);
            if (this.isDisposed) return;
            this.data = data;
        } catch (error) {
            if (this.isDisposed) return;
            console.warn('[Treasure] 加载失败', error);
            this.error = '藏品数据加载失败';
        } finally {
            if (!this.isDisposed) {
                this.loading = false;
                this.render();
            }
        }
        if (this.isDisposed || !this.data) return;
        const names = this.data.model.definitions.map(row => row.advisorName);
        const icons = await Promise.allSettled(names.map(name =>
            this.resources.assets.load(`image/artifact/${name}/spriteFrame`, SpriteFrame)));
        if (this.isDisposed) return;
        const available = new Map<string, SpriteFrame>();
        for (const [index, icon] of icons.entries()) {
            if (icon.status === 'fulfilled') available.set(names[index], icon.value);
            else console.warn('[Treasure] 藏品图标加载失败', names[index], icon.reason);
        }
        this.icons = available;
        this.render();
    }

    private readonly onIntent = (intent: TreasureIntentEvent): void => {
        if (this.pending) return;
        switch (intent.kind) {
            case TreasureIntent.Retry:
                if (!this.loading && !this.data) void this.load();
                return;
            case TreasureIntent.Back:
                if (!this.selected) {
                    this.emit({ kind: TreasureOutput.Close });
                    return;
                }
                this.selected = 0;
                break;
            case TreasureIntent.Select:
                this.selected = intent.id;
                this.tab = TreasureTab.Level;
                break;
            case TreasureIntent.Tab:
                this.tab = intent.tab;
                break;
            case TreasureIntent.Submit:
                void this.submit();
                return;
        }
        this.render();
    };

    private detail(card: ITreasureCard) {
        const gold = CacheMgr.instance.getTlCmdRole()[0]?.gold;
        return this.data?.model.detail(card, this.tab, readItemCounts(), toCount(gold));
    }

    private async submit(): Promise<void> {
        if (this.waiting) return;
        const card = this.data?.model.cards(CacheMgr.instance.getTlCmdArtifact())
            .find(entry => entry.definition.id === this.selected);
        const detail = card && this.detail(card);
        if (!card || !detail?.hasNext || !detail.affordable) return;
        const level = detail.action === 'level';
        this.waiting = { card, level };
        this.pending = true;
        this.render();
        let result: boolean | null;
        try {
            result = await TreasureRepository.writeTreasure(card.definition.id, level, this.caller);
        } catch (error) {
            console.warn('[Treasure] 操作状态未确认', error);
            result = null;
        }
        if (this.isDisposed) return;
        this.pending = false;
        if (result === false) {
            this.waiting = null;
            this.emit({ kind: TreasureOutput.Tip, text: '藏品操作未成功' });
        } else if (result === null) {
            this.emit({ kind: TreasureOutput.Tip, text: '操作状态未确认，请等待同步' });
        }
        this.render();
    }

    private readonly render = (): void => {
        const cards = this.data?.model.cards(CacheMgr.instance.getTlCmdArtifact()) ?? [];
        const waiting = this.waiting;
        if (waiting) {
            const current = cards.find(card => card.definition.id === waiting.card.definition.id);
            if (current && (waiting.level ? current.level > waiting.card.level : current.star > waiting.card.star)) {
                this.waiting = null;
            }
        }
        const card = cards.find(entry => entry.definition.id === this.selected);
        this.emit({
            kind: TreasureOutput.Render,
            icons: this.icons,
            state: {
                cards, detail: card ? this.detail(card) ?? null : null, names: this.data?.names ?? new Map(),
                pending: this.pending, loading: this.loading, awaitingSync: !!this.waiting, error: this.error,
            },
        });
    };

    private emit(output: TreasureOutputEvent): void {
        EventMgr.instance.emit(TreasureEvent.Output, output);
    }
}
