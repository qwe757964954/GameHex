import { GameNet } from '../../net/GameNet';
import { NetRequestStatus } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { CHAPTER_SELECT_CHEST_COUNT } from '../model/ChapterSelectRows';
import {
    normalizeChapterTitleRewardIndexList,
    readChapterTitleRewardGetRsp,
    type IChapterTitleRewardClaim,
} from '../model/ChapterTitleReward';
import {
    RequestCityChapterTitleRewardGet,
    RequestCityChapterTitleRewardInfo,
} from './RequestTerritoryChapterRewardMsg';

const DEFAULT_REWARD_INDEX_MAX = CHAPTER_SELECT_CHEST_COUNT;

function normalizeChapterId(value: unknown): number {
    const chapter = Math.floor(Number(value));
    return Number.isFinite(chapter) && chapter >= 1 ? chapter : 0;
}

function normalizeMaxIndex(maxIndex: number | undefined): number {
    const normalized = Math.floor(Number(maxIndex));
    return Number.isSafeInteger(normalized) && normalized >= 1 ? normalized : DEFAULT_REWARD_INDEX_MAX;
}

export class ChapterTitleRewardGateway {
    async fetchClaimedIndexes(
        levelChapter: number,
        caller: object,
        maxIndex?: number,
    ): Promise<readonly number[] | null> {
        const chapter = normalizeChapterId(levelChapter);
        if (chapter <= 0) return null;
        const limit = normalizeMaxIndex(maxIndex);
        let resolved: number[] | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestCityChapterTitleRewardInfo({ levelChapter: chapter }, caller, (rsp) => {
                resolved = normalizeChapterTitleRewardIndexList(rsp.indexList, limit);
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'ChapterTitleRewardInfo' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }

    async claim(
        levelChapter: number,
        index: number,
        caller: object,
        maxIndex?: number,
    ): Promise<IChapterTitleRewardClaim | null> {
        const chapter = normalizeChapterId(levelChapter);
        const rewardIndex = Math.floor(Number(index));
        const limit = normalizeMaxIndex(maxIndex);
        if (chapter <= 0 || !Number.isSafeInteger(rewardIndex)
            || rewardIndex < 1 || rewardIndex > limit) return null;
        let resolved: IChapterTitleRewardClaim | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestCityChapterTitleRewardGet({ levelChapter: chapter, index: rewardIndex }, caller, (rsp) => {
                resolved = readChapterTitleRewardGetRsp(rsp, limit);
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'ChapterTitleRewardGet' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }
}