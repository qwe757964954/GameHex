import type { ZCStatusSystem } from '../../assets/script/app/zcds/model/ZCStatusEffect';

/** 仅替换观测出口，入口名和参数跟随生产端口。 */
export function recordRuntime(registerRuntime: ZCStatusSystem['registerRuntime']): Pick<ZCStatusSystem, 'registerRuntime'> {
    return { registerRuntime };
}
