import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

/** 对账必须从策划导出端读取，不能回退到被校验的 remoteRef。 */
export function configSource(side: 'client' | 'sever', root = process.env.CITY_CONFIG_JSON): string {
    const project = resolve(__dirname, '../..');
    const directory = resolve(root || resolve(project, '../doc/塔防数据配置/json'), side);
    if (!existsSync(directory)) throw new Error(`缺少独立导表输入 ${directory}，请将 CITY_CONFIG_JSON 指向含 client 和 sever 的 json 目录`);
    if (realpathSync(directory) === realpathSync(resolve(project, 'assets/remoteRef'))) {
        throw new Error('独立导表输入不能指向 assets/remoteRef');
    }
    return directory;
}
