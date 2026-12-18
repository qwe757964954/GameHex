/**
 * 开发期诊断日志：保持 `console.log` 的参数语义，发布构建在启动入口按 `cc/env.DEBUG` 关闭。
 * 纯 TS 模块，不引 `cc`，Controller / 组合层单测可直接 import。
 */

let enabled = true;

/** 由启动入口设置；未经过启动流程的纯单测默认保持开启。 */
export function setDevLogEnabled(next: boolean): void {
    enabled = next;
}

export function devLog(...args: unknown[]): void {
    if (!enabled) return;
    console.log(...args);
}