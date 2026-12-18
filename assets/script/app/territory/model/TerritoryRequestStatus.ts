
export enum TerritoryRequestStatus {
    Ok = 'ok',
    Offline = 'offline',
    Failed = 'failed',
    Rejected = 'rejected',
    Invalid = 'invalid',
}

export type TerritoryRequestFailure = Exclude<TerritoryRequestStatus, TerritoryRequestStatus.Ok>;

export type TerritoryRequestTransportFailure = Exclude<TerritoryRequestFailure, TerritoryRequestStatus.Rejected>;

export const TERRITORY_REQUEST_STATUS: { readonly [K in TerritoryRequestStatus]: K } = Object.freeze({
    ok: TerritoryRequestStatus.Ok,
    offline: TerritoryRequestStatus.Offline,
    failed: TerritoryRequestStatus.Failed,
    rejected: TerritoryRequestStatus.Rejected,
    invalid: TerritoryRequestStatus.Invalid,
});
