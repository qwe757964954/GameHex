type IResolve<T> = (value: T | PromiseLike<T>) => void
type IReject = (reason?: any) => void
/**状态 pending:待定 fulfilled:已兑现 rejected:已拒绝 */
enum PromiseState {
    Pending = 'pending',
    Fulfilled = 'fulfilled',
    Rejected = 'rejected',
}

/**
* PromiseWrap
*/
export class PromiseWrap<T>{
    static __cname: string = "PromiseWrap";
    promise: Promise<T>;
    resolve: IResolve<T>;
    reject: IReject;
    state: PromiseState;
    constructor(task?: (resolve: IResolve<T>, reject: IReject) => void) {
        let t = this;
        t.promise = new Promise((resolve, reject) => {
            t.state = PromiseState.Pending
            t.resolve = resolve
            t.reject = reject
            if (task) {
                task(resolve, reject)
            }
        }).then((v: any) => {
            t.state = PromiseState.Fulfilled
            return v
        }).catch((reason: any) => {
            t.state = PromiseState.Rejected
            throw reason
        })
    }
    then<TResult1 = T, TResult2 = never>(onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | undefined | null, onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | undefined | null): Promise<TResult1 | TResult2> {
        return this.promise.then(onfulfilled, onrejected)
    }
    catch<TResult = never>(onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | undefined | null): Promise<T | TResult> {
        return this.promise.catch(onrejected)
    }
    // es2018
    // finally(onfinally?: (() => void) | undefined | null): Promise<T> {
    //     return this.promise.finally(onfinally)
    // }

    isPending() {
        return this.state === PromiseState.Pending;
    }
    isFulfilled() {
        return this.state === PromiseState.Fulfilled;
    }
    isRejected() {
        return this.state === PromiseState.Rejected;
    }
}
