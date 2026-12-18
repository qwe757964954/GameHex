import type { SpriteFrame } from 'cc';
import { resolveItemIconRef, type IItemIconRef } from '../common/RewardIcon';
import { qualityFrameName } from '../common/QualityFrameArt';
import { DAY_MS } from '../../core/time/TimeMs';
import type { ISevenDaySnapshot } from './SevenDayRepository';
import type { ISevenDayTabGroup, SevenDayListRowEvent } from './SevenDayTable';
import {
    boxProgressOf,
    boxStateOf,
    dayHasRedDot,
    dayLabelOf,
    discountText,
    formatRemain,
    isDayUnlocked,
    listRowsOfDay,
    listRowsOfTab,
    SevenDayBoxState,
    SevenDayListRow,
    SevenDayShopState,
    SevenDayTaskState,
    shopStateOf,
    taskProgressText,
    taskStateOf,
} from './SevenDayTable';
import { SEVEN_DAY_TEXTS } from './SevenDayTexts';

export type SevenDayRewardActionTone = 'green' | 'blue' | 'red';

export interface ISevenDayRewardRowActionView {
    readonly text: string;
    readonly tone: SevenDayRewardActionTone;
    readonly enabled: boolean;
    readonly redDot: boolean;
}

export interface ISevenDayRewardRowView {
    readonly title: string;
    readonly progress: string;
    readonly action: ISevenDayRewardRowActionView;
    readonly discount: string;
    readonly soldOut: boolean;
    readonly taken: boolean;
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export interface ISevenDayDayTabView {
    readonly hidden: boolean;
    readonly label: string;
    readonly unlocked: boolean;
    readonly selected: boolean;
    readonly hasRedDot: boolean;
}

export interface ISevenDayPageTabView {
    readonly hidden: boolean;
    readonly typeName: string;
    readonly selected: boolean;
    readonly hasRedDot: boolean;
}

export interface ISevenDayBoxView {
    readonly hidden: boolean;
    readonly need: number;
    readonly progress: number;
    readonly state: SevenDayBoxState;
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export const SEVEN_DAY_DAY_COUNT = 7;
export const SEVEN_DAY_BOX_SLOT_COUNT = 5;

const TASK_PROGRESS_TEMPLATES = {
    progress: SEVEN_DAY_TEXTS.taskProgress,
    fight: SEVEN_DAY_TEXTS.taskFight,
    unFight: SEVEN_DAY_TEXTS.taskUnFight,
} as const;

function formatFightLevel(level: number): string {
    return String(level);
}

export function qualityFrameOf(
    reward: { readonly resId: number } | undefined,
    snapshot: ISevenDaySnapshot,
    qualityFrames: ReadonlyMap<string, SpriteFrame> | null,
): SpriteFrame | null {
    if (!reward || !qualityFrames) return null;
    const info = snapshot.items.get(reward.resId);
    const quality = info ? info.quality : 1;
    return qualityFrames.get(qualityFrameName(quality)) ?? null;
}

export function iconFrameOf(
    reward: { readonly resId: number } | undefined,
    snapshot: ISevenDaySnapshot,
    iconFrames: ReadonlyMap<number, SpriteFrame>,
): SpriteFrame | null {
    if (!reward) return null;
    return iconFrames.get(reward.resId) ?? null;
}

export function buildSevenDayRowView(
    snapshot: ISevenDaySnapshot,
    row: SevenDayListRowEvent,
    qualityFrames: ReadonlyMap<string, SpriteFrame> | null,
    iconFrames: ReadonlyMap<number, SpriteFrame>,
): ISevenDayRewardRowView {
    const texts = SEVEN_DAY_TEXTS;
    if (row.kind === SevenDayListRow.Task) {
        const task = row.task;
        const state = taskStateOf(task, snapshot.state);
        const reward = task.reward[0];
        return {
            title: task.name,
            progress: taskProgressText(
                task,
                snapshot.state,
                TASK_PROGRESS_TEMPLATES,
                formatFightLevel,
            ),
            action: {
                text: state === SevenDayTaskState.Claimable ? texts.taskClaim
                    : state === SevenDayTaskState.Taken ? texts.taskTaken
                        : state === SevenDayTaskState.Goto ? texts.taskGoto
                            : texts.taskUndone,
                tone: state === SevenDayTaskState.Undone ? 'red' : 'green',
                enabled: state === SevenDayTaskState.Claimable || state === SevenDayTaskState.Goto,
                redDot: state === SevenDayTaskState.Claimable,
            },
            discount: '',
            soldOut: false,
            taken: state === SevenDayTaskState.Taken,
            qualityFrame: qualityFrameOf(reward, snapshot, qualityFrames),
            iconFrame: iconFrameOf(reward, snapshot, iconFrames),
        };
    }

    const shop = row.shop;
    const state = shopStateOf(shop, snapshot.state);
    const reward = shop.rewards[0];
    return {
        title: shop.name,
        progress: '',
        action: {
            text: state === SevenDayShopState.SoldOut ? texts.shopSoldOut
                : state === SevenDayShopState.Free ? texts.shopFree
                    : texts.shopBuy,
            tone: state === SevenDayShopState.Free ? 'green' : 'blue',
            enabled: state !== SevenDayShopState.SoldOut,
            redDot: state === SevenDayShopState.Free,
        },
        discount: discountText(shop.discount, texts.discount),
        soldOut: state === SevenDayShopState.SoldOut,
        taken: false,
        qualityFrame: qualityFrameOf(reward, snapshot, qualityFrames),
        iconFrame: iconFrameOf(reward, snapshot, iconFrames),
    };
}

export function resolveSelectedDay(snapshot: ISevenDaySnapshot, selectedDay: number): number {
    let day = selectedDay;
    if (day <= 0) day = snapshot.curDay;
    if (day > snapshot.taskMaxDay && snapshot.taskMaxDay > 0) day = snapshot.taskMaxDay;
    return day;
}

export function resolveSelectedTab(tabs: readonly ISevenDayTabGroup[], selectedTab: string): string {
    if (tabs.length === 0) return '';
    if (tabs.some((tab) => tab.typeName === selectedTab)) return selectedTab;
    const first = tabs[0];
    return first ? first.typeName : '';
}

export function listSevenDayRows(
    snapshot: ISevenDaySnapshot,
    selectedDay: number,
    selectedTab: string,
    showPageTabBar: boolean,
): SevenDayListRowEvent[] {
    return showPageTabBar
        ? listRowsOfTab(snapshot.tasks, snapshot.shops, selectedDay, selectedTab, snapshot.state)
        : listRowsOfDay(snapshot.tasks, selectedDay, snapshot.state);
}

export function pageTabHasRedDot(
    snapshot: ISevenDaySnapshot,
    selectedDay: number,
    typeName: string,
): boolean {
    for (const task of snapshot.tasks) {
        if (task.days !== selectedDay || task.typeName !== typeName) continue;
        if (taskStateOf(task, snapshot.state) === SevenDayTaskState.Claimable) return true;
    }
    return false;
}

export function buildSevenDayDayTabView(
    snapshot: ISevenDaySnapshot,
    day: number,
    selectedDay: number,
): ISevenDayDayTabView {
    if (snapshot.taskMaxDay > 0 && day > snapshot.taskMaxDay) {
        return { hidden: true, label: '', unlocked: false, selected: false, hasRedDot: false };
    }
    return {
        hidden: false,
        label: dayLabelOf(day, SEVEN_DAY_TEXTS.dayPrefix, SEVEN_DAY_TEXTS.daySuffix),
        unlocked: isDayUnlocked(day, snapshot.curDay),
        selected: day === selectedDay,
        hasRedDot: dayHasRedDot(snapshot.tasks, day, snapshot.curDay, snapshot.state),
    };
}

export function buildSevenDayPageTabViews(
    snapshot: ISevenDaySnapshot,
    selectedDay: number,
    selectedTab: string,
    tabs: readonly ISevenDayTabGroup[],
): ISevenDayPageTabView[] {
    return tabs.map((tab) => ({
        hidden: false,
        typeName: tab.typeName,
        selected: tab.typeName === selectedTab,
        hasRedDot: pageTabHasRedDot(snapshot, selectedDay, tab.typeName),
    }));
}

export function hiddenSevenDayBoxView(): ISevenDayBoxView {
    return {
        hidden: true,
        need: 0,
        progress: 0,
        state: SevenDayBoxState.Locked,
        qualityFrame: null,
        iconFrame: null,
    };
}

export function buildSevenDayBoxView(
    snapshot: ISevenDaySnapshot,
    slot: number,
    qualityFrames: ReadonlyMap<string, SpriteFrame> | null,
    iconFrames: ReadonlyMap<number, SpriteFrame>,
): ISevenDayBoxView {
    const row = snapshot.boxes[slot];
    if (!row) return hiddenSevenDayBoxView();
    return {
        hidden: false,
        need: row.point,
        progress: boxProgressOf(slot, snapshot.boxes, snapshot.state.point),
        state: boxStateOf(row, snapshot.state),
        qualityFrame: qualityFrameOf(row.reward[0], snapshot, qualityFrames),
        iconFrame: iconFrameOf(row.reward[0], snapshot, iconFrames),
    };
}

export function collectSevenDayIconRefs(
    snapshot: ISevenDaySnapshot,
    rows: readonly SevenDayListRowEvent[],
): Map<number, IItemIconRef> {
    const wanted = new Map<number, IItemIconRef>();
    const collect = (reward: { readonly resId: number } | undefined): void => {
        if (!reward || wanted.has(reward.resId)) return;
        const info = snapshot.items.get(reward.resId);
        const ref = info ? resolveItemIconRef(info.icon) : null;
        if (ref) wanted.set(reward.resId, ref);
    };
    for (const row of rows) {
        collect(row.kind === SevenDayListRow.Task ? row.task.reward[0] : row.shop.rewards[0]);
    }
    for (const box of snapshot.boxes) collect(box.reward[0]);
    return wanted;
}

export function formatSevenDayTime(snapshot: ISevenDaySnapshot, nowMs: number): string {
    if (!(snapshot.endTimeMs > 0)) return '';
    return formatRemain(snapshot.endTimeMs - nowMs);
}

export function deriveSevenDayCurDay(snapshot: ISevenDaySnapshot, nowMs: number): number {
    const elapsedDays = Math.floor((nowMs - snapshot.now) / DAY_MS);
    return snapshot.curDay + elapsedDays;
}