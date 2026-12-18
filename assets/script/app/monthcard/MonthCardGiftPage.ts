import { _decorator, Label, Node, Prefab, SpriteFrame, instantiate } from 'cc';
import { isResourceLoadCancelled } from '../../core/asset/ResourceLoadQueue';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import type { PopupCloseReason } from '../../framework/ui/PopupDef';
import { spriteFramePathOf } from '../ArtPaths';
import {
    currencyRewardFramePath,
    MONTHCARD_ENTRY_PREFAB_PATH,
    MONTHCARD_FRAME_NAMES,
    monthCardArtRef,
} from './MonthCardGiftArt';
import { MonthCardGiftEntry, type IMonthCardGiftEntryArt } from './MonthCardGiftEntry';
import {
    MonthCardGiftEvent,
    MonthCardGiftIntentKind,
    type IMonthCardGiftViewState,
    type MonthCardGiftIntentEvent,
} from './MonthCardGiftEvents';
import { entryPosition } from './MonthCardGiftLayout';
import type { IMonthCardGiftView } from './MonthCardGiftTable';
import { MONTHCARD_TEXTS } from './MonthCardGiftTexts';

const { ccclass, property } = _decorator;

const MONTHCARD_TICK_SECONDS = 1;

@ccclass('MonthCardGiftPage')
export class MonthCardGiftPage extends PopupBase {
    static prefabPath = 'ui/MonthCardGift/MonthCardGift';

    @property({
        type: Node,
        tooltip: 'List：月卡条目容器',
    })
    list: Node = null!;

    @property({ type: Label, tooltip: 'Hint：空列表提示（可选）' })
    hintLabel: Label | null = null;

    private entries: MonthCardGiftEntry[] = [];
    private readonly frames = new Map<string, SpriteFrame>();
    private readonly rewardIcons = new Map<number, SpriteFrame>();
    private entryPrefab: Prefab | null = null;
    private revision = 0;

    protected onOpen(): void {
        this.setHint('');
        this.startCountdown();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.stopCountdown();
        ++this.revision;
        this.frames.clear();
        this.rewardIcons.clear();
        this.entryPrefab = null;
    }

    protected onCover(): void {
        this.stopCountdown();
    }

    protected onReveal(): void {
        this.startCountdown();
    }

    render(state: IMonthCardGiftViewState): void {
        this.setHint(state.hint);
        void this.present(state);
    }

    private async present(state: IMonthCardGiftViewState): Promise<void> {
        const revision = ++this.revision;
        if (state.views.length === 0) {
            for (const entry of this.entries) entry.node.active = false;
            return;
        }

        await this.loadArt(state.views);
        if (!this.alive || revision !== this.revision) return;

        const ready = await this.ensureEntries(state.views.length);
        if (!this.alive || revision !== this.revision || !ready) return;

        for (let index = 0; index < state.views.length; index++) {
            const entry = this.entries[index];
            entry.node.active = true;
            const pos = entryPosition(index);
            entry.node.setPosition(pos.x, pos.y, 0);
            entry.applyView(state.views[index], this.art, state.busy);
        }
    }

    private get art(): IMonthCardGiftEntryArt {
        return { frames: this.frames, rewardIcons: this.rewardIcons };
    }

    private async loadFrame(path: string): Promise<SpriteFrame | null> {
        try {
            return await this.assets.load(path, SpriteFrame);
        } catch (error) {
            if (!isResourceLoadCancelled(error)) console.warn('[MonthCardGift] 资源加载失败', path, error);
            return null;
        }
    }

    private loadSprite(path: string): Promise<SpriteFrame | null> {
        return this.loadFrame(spriteFramePathOf(path));
    }

    private async loadArt(views: readonly IMonthCardGiftView[]): Promise<void> {
        const missingFrames = MONTHCARD_FRAME_NAMES.filter((name) => !this.frames.has(name));
        await Promise.all(missingFrames.map(async (name) => {
            const ref = monthCardArtRef(name);
            const frame = await this.loadSprite(`${ref.root}/${ref.name}`);
            if (frame) this.frames.set(name, frame);
        }));

        const wanted = new Map<number, string>();
        for (const view of views) {
            const gift = view.gift;
            const buyReward = gift.buyReward;
            if (buyReward && buyReward.iconArt.length > 0 && !this.rewardIcons.has(buyReward.resId)) {
                wanted.set(buyReward.resId, buyReward.iconArt);
            }
            for (const reward of gift.dayRewards) {
                if (reward.iconArt.length > 0 && !this.rewardIcons.has(reward.resId)) {
                    wanted.set(reward.resId, reward.iconArt);
                }
            }
        }
        if (wanted.size === 0) return;

        await Promise.all(Array.from(wanted.entries()).map(async ([resId, iconArt]) => {
            const frame = iconArt.startsWith('icons/')
                ? await this.loadSprite(iconArt)
                : await this.loadFrame(currencyRewardFramePath(iconArt));
            if (frame) this.rewardIcons.set(resId, frame);
        }));
    }

    private async ensureEntries(count: number): Promise<boolean> {
        if (!this.entryPrefab) {
            const prefab = await this.loadEntryPrefab();
            if (!this.alive) return false;
            if (!prefab) {
                this.setHint(MONTHCARD_TEXTS.entryLoadFailed);
                return false;
            }
            this.entryPrefab = prefab;
        }

        while (this.entries.length < count) {
            const node = instantiate(this.entryPrefab);
            node.parent = this.list;
            const component = node.getComponent(MonthCardGiftEntry);
            if (!component) {
                console.error('[MonthCardGift] 条目预制体上没有 MonthCardGiftEntry 组件', MONTHCARD_ENTRY_PREFAB_PATH);
                node.destroy();
                this.setHint(MONTHCARD_TEXTS.entryLoadFailed);
                return false;
            }
            this.entries.push(component);
        }

        for (let index = count; index < this.entries.length; index++) {
            this.entries[index].node.active = false;
        }
        return true;
    }

    private async loadEntryPrefab(): Promise<Prefab | null> {
        try {
            return await this.assets.load(MONTHCARD_ENTRY_PREFAB_PATH, Prefab);
        } catch (error) {
            if (!isResourceLoadCancelled(error)) {
                console.warn('[MonthCardGift] 条目预制体加载失败', MONTHCARD_ENTRY_PREFAB_PATH, error);
            }
            return null;
        }
    }

    private readonly onSecondTick = (): void => {
        const now = Date.now();
        let expired = false;
        for (const entry of this.entries) {
            if (entry.node.active && entry.tickRemain(now)) expired = true;
        }
        if (expired) {
            EventMgr.instance.emit(MonthCardGiftEvent.Intent, {
                kind: MonthCardGiftIntentKind.Refresh,
            } satisfies MonthCardGiftIntentEvent);
        }
    };

    private startCountdown(): void {
        this.stopCountdown();
        this.schedule(this.onSecondTick, MONTHCARD_TICK_SECONDS);
    }

    private stopCountdown(): void {
        this.unschedule(this.onSecondTick);
    }

    private setHint(text: string): void {
        if (this.hintLabel && this.hintLabel.isValid) this.hintLabel.string = text;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    onDestroy(): void {
        this.stopCountdown();
        this.entries = [];
        this.frames.clear();
        this.rewardIcons.clear();
        this.entryPrefab = null;
        super.onDestroy();
    }
}
