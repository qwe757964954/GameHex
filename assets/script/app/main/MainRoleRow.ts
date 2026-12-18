/** 读 CmdRole 缓存里本机那一行；纯数据模块，供 ResBar / BigMapEntry / MainTerritoryMap 共用。 */

import { CacheMgr } from '../cache/CacheMgr';

/** 取本机角色行（多行取第一条）；缓存未初始化时不抛，返回 null 交给调用方走占位分支。 */
export function readRoleRow(): CmdRole | null {
    try {
        const rows = CacheMgr.instance.getTlCmdRole() ?? [];
        for (const row of rows) {
            if (row) return row;
        }
        return null;
    } catch (error) {
        console.warn('[MainRoleRow] CmdRole 缓存不可用', error);
        return null;
    }
}
