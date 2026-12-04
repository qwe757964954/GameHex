/** 网络请求三态结果；`Activity` / `BattleToken` 的扩展态保留在 feature 本地。 */
export enum NetRequestStatus {
    Ok = 'ok',
    Offline = 'offline',
    Failed = 'failed',
}

/** 历史类型别名：与 {@link NetRequestStatus} 同口径。 */
export type INetRequestStatus = NetRequestStatus;
