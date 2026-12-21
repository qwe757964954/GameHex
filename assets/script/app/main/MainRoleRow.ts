import { CacheMgr } from '../cache/CacheMgr';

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
