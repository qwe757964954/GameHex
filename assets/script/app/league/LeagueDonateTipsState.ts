/**
 * 联盟捐赠确认框「不再提示」的会话级状态（对齐老端 CtrlAlert 的 TipsEnum.UnionDonate）：
 * 仅存本次运行内存，不持久化；跨弹窗/跨控制器实例存活，直到进程重启或显式 reset。
 */
let skipCoinConfirm = false;

export function getLeagueDonateSkipConfirm(): boolean {
    return skipCoinConfirm;
}

export function setLeagueDonateSkipConfirm(skip: boolean): void {
    skipCoinConfirm = !!skip;
}

export function resetLeagueDonateSkipConfirm(): void {
    skipCoinConfirm = false;
}