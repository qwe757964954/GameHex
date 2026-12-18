export enum NetRequestStatus {
    Ok = 'ok',
    Offline = 'offline',
    Failed = 'failed',
}

export type INetRequestStatus = NetRequestStatus;

export enum NetFailureReason {
    Disposed = 'disposed',
    OwnerSwitched = 'owner_switched',
    Offline = 'offline',
    Cancelled = 'cancelled',
    SendFail = 'send fail',
    ServerError = 'server_error',
    Timeout = 'timeout',
    OwnerChanged = 'owner_changed',
    MissingResponse = 'missing_response',
}
