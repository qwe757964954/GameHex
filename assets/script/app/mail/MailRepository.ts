import type { INetRequestStatus } from '../../core/types/NetResult';

import { FW } from '../../framework/FW';
import { RefUtil } from '../../framework/ref/RefUtil';
import { type IResGoodsInfo as IActivityGoodsInfo, parseItemRows, parseRolePropertyRows } from '../common/ResTypes';
import { GameNet } from '../net/GameNet';
import { toIdString, NetRequestStatus } from '../net/RequestGuard';
import {
    IMailConfig,
    IMailDetail,
    IMailReward,
    IMailRow,
    mailRewardsOfArray,
    normalizeMailDetail,
    normalizeMailRows,
    parseMailConfig,
    sortMails,
} from './MailTable';
import {
    RequestMailDelete,
    RequestMailList,
    RequestMailRead,
    RequestMailTakeReward,
} from './RequestMailMsg';

import { GAME_CONFIG_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';

export type MailRequestResult = INetRequestStatus;

export interface IMailSnapshot {
    readonly rows: readonly IMailRow[];
    readonly config: IMailConfig;
    readonly items: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly resources: ReadonlyMap<number, IActivityGoodsInfo>;
    readonly now: number;
    readonly listStatus: MailRequestResult;
}

export interface IMailTakeResult {
    readonly result: MailRequestResult;
    readonly rewards: readonly IMailReward[];
}

export interface IMailReadResult {
    readonly result: MailRequestResult;
    readonly detail: IMailDetail | null;
}

export interface IMailRepository {
    resetSession(): void;
    load(caller?: object): Promise<IMailSnapshot>;
    reload(caller?: object): Promise<MailRequestResult>;
    readMail(id: string, caller?: object): Promise<IMailReadResult>;
    deleteMails(ids: readonly string[], caller?: object): Promise<MailRequestResult>;
    takeRewards(ids: readonly string[], caller?: object): Promise<IMailTakeResult>;
}

export const MAIL_READ_TIMEOUT_MS = READ_TIMEOUT_MS;
export const MAIL_WRITE_TIMEOUT_MS = WRITE_TIMEOUT_MS;

async function readTable(name: string): Promise<readonly unknown[]> {
    try {
        const rows = await RefUtil.instance.getRefAllAsync(name);
        return Array.isArray(rows) ? rows : [];
    } catch (error) {
        console.warn(`[Mail] 读表失败：${name}`, error);
        return [];
    }
}

export class RuntimeMailRepository implements IMailRepository {
    private rows: IMailRow[] = [];
    private fetched = false;

    resetSession(): void {
        this.rows = [];
        this.fetched = false;
    }

    async load(caller?: object): Promise<IMailSnapshot> {
        const [configRows, itemRows, propRows] = await Promise.all([
            readTable(GAME_CONFIG_TABLE),
            readTable(ITEM_TABLE),
            readTable(ROLE_PROPERTY_TABLE),
        ]);

        let listStatus: MailRequestResult = NetRequestStatus.Ok;
        if (!this.fetched) listStatus = await this.reload(caller);

        return {
            rows: sortMails(this.rows),
            config: parseMailConfig(configRows),
            items: parseItemRows(itemRows),
            resources: parseRolePropertyRows(propRows),
            now: Date.now(),
            listStatus,
        };
    }

    async reload(caller?: object): Promise<MailRequestResult> {
        return this.send(
            () =>
                new RequestMailList({}, caller, (rsp) => {
                    this.rows = normalizeMailRows(rsp?.tlCmdMailSimple);
                    this.fetched = true;
                }),
            MAIL_READ_TIMEOUT_MS,
        );
    }

    async readMail(id: string, caller?: object): Promise<IMailReadResult> {
        const mailId = toIdString(id);
        if (!mailId) return { result: NetRequestStatus.Failed, detail: null };
        let detail: IMailDetail | null = null;
        const result = await this.send(
            () =>
                new RequestMailRead({ id: mailId }, caller, (rsp) => {
                    detail = normalizeMailDetail(rsp?.cmdMail);
                    if (detail) this.markRead(detail.id);
                }),
            MAIL_READ_TIMEOUT_MS,
        );
        if (result !== NetRequestStatus.Ok) return { result, detail: null };
        return { result, detail };
    }

    async deleteMails(ids: readonly string[], caller?: object): Promise<MailRequestResult> {
        const list = this.cleanIds(ids);
        if (!list.length) return NetRequestStatus.Failed;
        const result = await this.send(
            () => new RequestMailDelete({ id: list }, caller),
            MAIL_WRITE_TIMEOUT_MS,
        );
        if (result === NetRequestStatus.Ok) {
            this.removeLocal(list);
            void this.reload();
        }
        return result;
    }

    async takeRewards(ids: readonly string[], caller?: object): Promise<IMailTakeResult> {
        const list = this.cleanIds(ids);
        if (!list.length) return { result: NetRequestStatus.Failed, rewards: [] };
        let rewards: IMailReward[] = [];
        const result = await this.send(
            () =>
                new RequestMailTakeReward({ id: list }, caller, (rsp) => {
                    FW.ShowReward(rsp?.tlReward ?? []);
                    rewards = mailRewardsOfArray(rsp?.tlReward);
                }),
            MAIL_WRITE_TIMEOUT_MS,
        );
        if (result !== NetRequestStatus.Ok) return { result, rewards: [] };
        this.markTaken(list);
        void this.reload();
        return { result, rewards };
    }

    private cleanIds(ids: readonly string[]): string[] {
        const out: string[] = [];
        for (const raw of ids ?? []) {
            const id = toIdString(raw);
            if (id && !out.includes(id)) out.push(id);
        }
        return out;
    }

    private markRead(id: string): void {
        const next = this.rows.map((row) => (row.id === id ? { ...row, read: true } : row));
        this.rows = next;
    }

    private markTaken(ids: readonly string[]): void {
        const done = new Set(ids);
        this.rows = this.rows.map((row) => (done.has(row.id) ? { ...row, take: true } : row));
    }

    private removeLocal(ids: readonly string[]): void {
        const drop = new Set(ids);
        this.rows = this.rows.filter((row) => !drop.has(row.id));
    }

    private async send(make: () => unknown, timeoutMs: number): Promise<MailRequestResult> {
        return GameNet.sendRequest(make, { timeoutMs, tag: 'Mail' });
    }
}

export const mailRepository: IMailRepository = new RuntimeMailRepository();
