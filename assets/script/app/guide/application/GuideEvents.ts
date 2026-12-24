import { EventMgr } from '../../../framework/event/EventMgr';
import type { GuideMaskType, GuideRequireAction } from '../model/GuideStepConfig';

export enum GuideUpdateResult {
    Ok = 'ok',
    Retry = 'retry',
    Invalid = 'invalid',
}

export interface IGuideDialogProgress {
    readonly index: number;
    readonly dialogClosed: boolean;
}

export interface IGuideViewState {
    readonly stepId: string;
    readonly flowName: string;
    readonly maskType: GuideMaskType;
    readonly focusNode: string;
    readonly dialogId: string;
    readonly requireAction: GuideRequireAction;
    readonly completeCond: string;
    readonly dialogProgress?: IGuideDialogProgress;
    readonly isFirstRun: boolean;
    readonly finished: boolean;
    readonly skipped: boolean;
}

export const GuideEvent = {
    Complete: 'guide:complete',
    Advance: 'guide:advance',
    DialogProgress: 'guide:dialog-progress',
    Output: 'guide:output',
    PlayEventStep: 'guide:play-event-step',
} as const;
export enum GuideOutput {
    Render = 'render',
    Failed = 'failed',
}



export type GuideOutputEvent =
    | {
        readonly kind: GuideOutput.Render;
        readonly state: IGuideViewState;
        readonly completedStepId?: string;
        readonly detachedEnded?: boolean;
    }
    | { readonly kind: GuideOutput.Failed; readonly error: unknown };

export interface IGuideAdvancePayload {
    readonly stepId: string;
}

export interface IGuideDialogProgressPayload extends IGuideDialogProgress {
    readonly stepId: string;
}

export interface IGuideEventStepRequest {
    readonly dialogId: string;
}

export const GuideDebugEvent = {
    ForceSkip: 'guide:debug-force-skip',
} as const;

export interface IGuideCompletePayload {
    readonly cond: string;
    readonly arg?: string | number;
}

export function reportGuideComplete(cond: string, arg?: string | number): void {
    const payload: IGuideCompletePayload = arg === undefined ? { cond } : { cond, arg };
    EventMgr.instance.emit(GuideEvent.Complete, payload);
}

export function requestGuideEventStep(dialogId: string): void {
    const group = (dialogId ?? '').trim();
    if (!group) return;
    EventMgr.instance.emit(GuideEvent.PlayEventStep, { dialogId: group } satisfies IGuideEventStepRequest);
}

let eventStepPlayedQuery: ((dialogId: string) => boolean) | null = null;

export function bindGuideEventPlayedQuery(query: ((dialogId: string) => boolean) | null): () => void {
    eventStepPlayedQuery = query;
    if (!query) return () => {};
    return () => {
        if (eventStepPlayedQuery === query) eventStepPlayedQuery = null;
    };
}

export function isGuideEventStepPlayed(dialogId: string): boolean {
    const group = (dialogId ?? '').trim();
    if (!group || !eventStepPlayedQuery) return false;
    return eventStepPlayedQuery(group);
}

export const GUIDE_BATTLE_SETTLED_CONDS = ['battleEntered', 'battleZoomed', 'click', 'cardRevealFinished', 'backToMap'] as const;

export function reportBattleGuideSettled(): void {
    for (const cond of GUIDE_BATTLE_SETTLED_CONDS) reportGuideComplete(cond);
}
