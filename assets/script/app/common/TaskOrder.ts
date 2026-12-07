/** 任务展示分组：可领取置顶、进行中居中、已领取沉底。 */
export enum TaskPhase {
    Claimable = 'claimable',
    Taken = 'taken',
    Undone = 'undone',
    Goto = 'goto',
}

export function taskPhaseRank(phase: TaskPhase): number {
    if (phase === TaskPhase.Claimable) return 0;
    if (phase === TaskPhase.Taken) return 2;
    return 1;
}
