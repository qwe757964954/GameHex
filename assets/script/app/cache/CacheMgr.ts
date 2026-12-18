import { CacheMgrGen } from "../generated/netProto/CacheMgrGen";

export class CacheMgr extends CacheMgrGen {
    static __cname: string = "CacheMgr";

    static instance: CacheMgr = new CacheMgr();

    getTlCmdItemNew(): readonly CmdItem[] {
        const tlCmdItem = this.getValues("CmdItem");
        const tlData: CmdItem[] = [];
        for (const cmdItem of tlCmdItem) {
            if (cmdItem.number > 0) {
                tlData.push(cmdItem);
            }
        }
        return tlData;
    }
}