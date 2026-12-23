import { GameNet } from '../../net/GameNet';
import { NetRequestStatus } from '../../net/RequestGuard';
import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { CHAPTER_SELECT_CHEST_TIERS } from '../model/ChapterSelectRows';
import {
    normalizeChapterTitleRewardIndexList,
    readChapterTitleRewardGetRsp,
    type IChapterTitleRewardClaim,
} from '../model/ChapterTitleReward';
import {
    RequestCityChapterTitleRewardGet,
    RequestCityChapterTitleRewardInfo,
} from './RequestTerritoryChapterRewardMsg';

const REWARD_INDEX_MAX = CHAPTER_SELECT_CHEST_TIERS.length;

function normalizeChapterId(value: unknown): number {
    const chapter = Math.floor(Number(value));
    return Number.isFinite(chapter) && chapter >= 1 ? chapter : 0;
}

export class ChapterTitleRewardGateway {
    async fetchClaimedIndexes(levelChapter: number, caller: object): Promise<readonly number[] | null> {
        const chapter = normalizeChapterId(levelChapter);
        if (chapter <= 0) return null;
        let resolved: number[] | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestCityChapterTitleRewardInfo({ levelChapter: chapter }, caller, (rsp) => {
                resolved = normalizeChapterTitleRewardIndexList(rsp.indexList, REWARD_INDEX_MAX);
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'ChapterTitleRewardInfo' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }

    async claim(levelChapter: number, index: number, caller: object): Promise<IChapterTitleRewardClaim | null> {
        const chapter = normalizeChapterId(levelChapter);
        const rewardIndex = Math.floor(Number(index));
        if (chapter <= 0 || !Number.isSafeInteger(rewardIndex)
            || rewardIndex < 1 || rewardIndex > REWARD_INDEX_MAX) return null;
        let resolved: IChapterTitleRewardClaim | null = null;
        const status = await GameNet.sendRequest(() =>
            new RequestCityChapterTitleRewardGet({ levelChapter: chapter, index: rewardIndex }, caller, (rsp) => {
                resolved = readChapterTitleRewardGetRsp(rsp, REWARD_INDEX_MAX);
            }),
        { timeoutMs: READ_TIMEOUT_MS, tag: 'ChapterTitleRewardGet' });
        if (status !== NetRequestStatus.Ok || !resolved) return null;
        return resolved;
    }
}