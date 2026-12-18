
/** protobufjs 编码接受十进制字符串，响应仍保持 Long 类型，避免大 ID 丢精度。 */
export type ProtoInput<T> = T extends Long ? T | string | number
    : T extends object ? { [K in keyof T]: ProtoInput<T[K]> } : T;

import { ScriptObject } from "../base/ScriptObject";
import type { NetFailureReason } from "../../core/types/NetResult";

export class RequestMsg<CmdReqMsg, CmdRspMsg> extends ScriptObject {
    public static __cname: string = "RequestMsg";
    /**回调对象，可无 */
    public caller: object | null | undefined;
    /**返回数据 */
    public fCallback: (rsp: CmdRspMsg) => void;
    /**错误回调 */
    public fErrorCallback: ((reason: NetFailureReason | null) => void) | null;
    /**请求协议 */
    public cmdReqMsg: CmdReqMsg | ProtoInput<CmdReqMsg>;
    /** 非幂等写操作可关闭超时重发及重连恢复；默认保留旧行为。 */
    public allowRetry = true;
    /** 实际出队前检查请求所属会话与有效期。 */
    public canSend: (() => boolean) | null = null;
    /** 将服务端提示转换为本请求的界面用语。 */
    public readonly formatServerTip: ((text: string) => string) | null = null;
    constructor(cmdReqMsg: CmdReqMsg | ProtoInput<CmdReqMsg>, caller?: object, fCallback?: (rsp: CmdRspMsg) => void, fErrorCallback?: (reason: NetFailureReason | null) => void) {
        super();
        this.cmdReqMsg = cmdReqMsg
        this.caller = caller;
        this.fCallback = fCallback;
        this.fErrorCallback = fErrorCallback;
    }
    destroy() {
        this.caller = null;
        this.fCallback = null;
        this.fErrorCallback = null;
        this.cmdReqMsg = null;
        this.canSend = null;
        super.destroy();
    }
    getReqMsgProtoName(): string {
        return "CmdPlayerLoginReqMsg"
    }
}
