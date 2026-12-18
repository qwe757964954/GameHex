import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 与内置 TAP 并行，直接使用 Node 提供的文件和嵌套关系。父 suite 的汇总失败不重复计数。
export default async function* failures(events) {
    const parents = [];
    for await (const { type, data } of events) {
        if (type === 'test:start') {
            parents.length = data.nesting;
            parents.push(data.name);
        }
        if (type !== 'test:fail' || data.details.type === 'suite' || data.todo || data.skip) continue;
        const source = data.file ?? data.name;
        const file = path.relative(process.cwd(), source.startsWith('file:') ? fileURLToPath(source) : source).replaceAll('\\', '/');
        const name = data.details.error?.failureType === 'testCodeFailure' && data.details.error?.exitCode != null
            ? '<file>' : data.name;
        yield '# verify-case ' + JSON.stringify([file, ...parents.slice(0, data.nesting), name]) + '\n';
    }
}
