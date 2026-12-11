/**
 * 红点变量基类 —— 老端 `RDClientSet` / `RDServerBase` 的公共底座。
 *
 * ## 一个红点变量要回答的三件事
 * 1. **什么时候该重算**（`OnEnter` 里挂监听 → `MarkDirty()`）；
 * 2. **值是多少**（`OnComputeResult()` 返回**数字** —— 老端注释原文「都是红点类型，
 *    返回的结果要 number 类型，方便累加」）；
 * 3. **（可选）是不是别人的组合**（`GetScript()` 返回复合表达式，见 `RdSetVar`）。
 *
 * ## 脏值是怎么走到界面上的（这条链路不熟就写不对）
 * ```
 * 数据变了  → 变量.MarkDirty()
 *           → 该变量被引用到的每个 Expr.MarkDirty()      （ExprVarBase.MarkDirty 内部转发）
 *           → ExprMgr.MarkExprDirty(script) 收进脏集合
 *           → ExprMgr.Update()  ← 每帧（构造时 addUpdateFrame 注册，见 ExprMgr 构造函数）
 *           → 重算 → eventhandler.Execute(script, 新值)
 *           → ToolSet.AddScriptListener 注册的那些回调
 *           → RedDot.setRedDot(值)
 * ```
 * ⚠️ 所以「变量没挂监听」= 值只在第一次算一次，之后永不变 —— **不报错、不崩、红点就是不更新**。
 * 这是本项目最贵的一类静默失效，写新变量时 `OnEnter` 里必须挂上监听。
 *
 * ## 为什么可以直接用 `CacheMgr.instance`
 * `framework` 层不能反向依赖 `app` 层，所以框架侧只留了 `FW.CacheMgr` 的惰性兜底；
 * 业务侧（本目录就在 `app/` 下）直接用 `app/net/CacheMgr` 的单例即可 —— 与
 * `MainEntranceList` / `SevenDayRepository` 同一口径（它们也是 `CacheMgr.instance`）。
 */

import { ExprVarBase } from '../../framework/expr/ExprVarBase';
import { CacheMgr } from '../net/CacheMgr';

export abstract class RdVarBase extends ExprVarBase {
    static __cname: string = 'RdVarBase';

    /** 本实例向 `CacheMgr` 登记过的缓存名；`OnExit` / `onDestroy` 时显式解除，不依赖全局销毁钩子。 */
    private readonly watchedCaches = new Set<string>();

    /**
     * 聚合型变量返回自己的复合表达式（如 `"[RDGemHaveBetter]+([RDGemCompose])"`）；
     * 普通变量返回 `null`。只有 `RdSetVar` 会用到它。
     */
    GetScript(): string | null {
        return null;
    }

    /**
     * 监听某个**服务端缓存**的变化。
     *
     * `caller` 传 `this`，并把缓存名记入 `watchedCaches`：变量退出监听（`OnExit`）或销毁
     * （`onDestroy`）时主动调 `CacheMgr.instance.removeEventCaller(cacheName, this)` 解除，
     * 避免 `ScriptObject.scriptObjectDestroy` 未安装或变量重入 `Enter` 时监听滞留。
     *
     * @param onChanged 变化后的动作。默认只 `MarkDirty()`（值同步可算的变量够用）；
     *                  **异步快照型的变量必须传**「重新装载」的回调，否则重算时读到的还是旧快照
     *                  （`OnComputeResult` 是同步的，不会自己去 await）。
     */
    protected listenCache(cacheName: string, onChanged?: () => void): void {
        const mgr = CacheMgr.instance;
        if (!mgr) {
            console.warn(`[RdVar] CacheMgr 未就绪，${this.constructor.name} 无法监听 ${cacheName}`);
            return;
        }
        this.watchedCaches.add(cacheName);
        mgr.setEventUpdate(cacheName, this, () => {
            if (this.destroyed) return;
            if (onChanged) onChanged();
            else this.MarkDirty();
        });
    }

    protected OnExit(): void {
        this.clearCacheListeners();
    }

    protected onDestroy(): void {
        this.clearCacheListeners();
        super.onDestroy();
    }

    private clearCacheListeners(): void {
        if (this.watchedCaches.size === 0) return;
        const mgr = CacheMgr.instance;
        if (mgr) {
            for (const cacheName of this.watchedCaches) {
                mgr.removeEventCaller(cacheName, this);
            }
        }
        this.watchedCaches.clear();
    }
}
