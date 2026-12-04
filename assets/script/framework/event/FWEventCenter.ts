import { ScriptObject } from "../base/ScriptObject";
import { EventProxy } from "./EventProxy";


/**如果要执行异步操作,事件的使用要慎重 */
export enum FWEventType {
    TheNextDay = 0,
    OnHide = 1,
    OnShow = 2,
    ViewResize = 3,
}


export class FWEventCenter extends ScriptObject {
    public static __cname: string = "FWEventCenter";
    static _instance: FWEventCenter
    static get instance(): FWEventCenter {
        if (FWEventCenter._instance == null) {
            FWEventCenter._instance = new FWEventCenter()
        }
        return FWEventCenter._instance
    }

    private _eventProxy: EventProxy<FWEventType>
    get eventProxy() {
        return this._eventProxy
    }

    constructor() {
        super()
        this._eventProxy = new EventProxy<FWEventType>()
    }

    destroy() {
        if (this._eventProxy) {
            this._eventProxy.destroy()
            this._eventProxy = null
        }
        super.destroy()
    }

    public removeCallerListener(caller: object) {
        this._eventProxy?.removeCallerListener(caller)
    }

    public dispatchNextDayEvent() {
        this._eventProxy.execute(FWEventType.TheNextDay)
    }

    public setViewResizeEvent(caller: object, listener: Function) {
        this._eventProxy.addListener(FWEventType.ViewResize, caller, listener)
    }
    public removeViewResizeEvent(caller: object, listener: Function) {
        this._eventProxy.removeListener(FWEventType.ViewResize, caller, listener)
    }
    public dispatchViewResizeEvent() {
        this._eventProxy.execute(FWEventType.ViewResize)
    }

    public addOnHide(caller: object, listener: Function) {
        this._eventProxy.addListener(FWEventType.OnHide, caller, listener)
    }
    public removeOnHide(caller: object, listener: Function) {
        this._eventProxy.removeListener(FWEventType.OnHide, caller, listener)
    }
    public dispatchOnHide() {
        this._eventProxy.execute(FWEventType.OnHide)
    }

    public addOnShow(caller: object, listener: Function) {
        this._eventProxy.addListener(FWEventType.OnShow, caller, listener)
    }
    public removeOnShow(caller: object, listener: Function) {
        this._eventProxy.removeListener(FWEventType.OnShow, caller, listener)
    }
    public dispatchOnShow() {
        this._eventProxy.execute(FWEventType.OnShow)
    }

}
