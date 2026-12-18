export function toReqProtoName(raw: string): string {
    if (raw.endsWith('RspMsg')) {
        return `${raw.slice(0, -'RspMsg'.length)}ReqMsg`;
    }
    return raw.endsWith('ReqMsg') ? raw : `${raw}ReqMsg`;
}
