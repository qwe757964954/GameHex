/**
 * 从配置表与 config_enums.json 生成 zcds 配置枚举。
 *
 * 真源约定：
 * - 取值集合由 `tools/config/config_enums.json` 登记（最终迁移到策划 M-枚举 表）；
 * - 表里出现的每个值都必须登记，否则视为配置漂移并报错；
 * - 登记但表里未使用的值标记 reserved，仅告警。
 *
 * 用法：
 *   node tools/config/gen_config_enums.mjs            # 校验并生成
 *   node tools/config/gen_config_enums.mjs --check    # 只校验，不写文件
 *   node tools/config/gen_config_enums.mjs --json     # 输出机器可读结果
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(SCRIPT_DIRECTORY, '..', '..');
const MANIFEST_PATH = resolve(SCRIPT_DIRECTORY, 'config_enums.json');
const OUTPUT_PATH = resolve(
    REPOSITORY_ROOT, 'assets', 'script', 'app', 'generated', 'refGen', 'ZCConfigEnums.ts',
);
const META_PATH = `${OUTPUT_PATH}.meta`;
const DEFAULT_TABLE_DIRECTORY = resolve(REPOSITORY_ROOT, 'assets', 'remoteRef');

/** 表行统一成对象数组；压缩列存 `{k,v}` 与行数组两种格式都支持。 */
function readTableRows(directory, tableName) {
    const path = resolve(directory, `${tableName}.json`);
    if (!existsSync(path)) throw new Error(`配置表不存在：${path}`);
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.k) && Array.isArray(data.v)) {
        return data.v.map((row) => Object.fromEntries(data.k.map((key, index) => [key, row[index]])));
    }
    throw new Error(`无法识别的表结构：${path}`);
}

/** 字段值展开成数组；空值跳过，数组逐项展开。 */
function expandFieldValue(value) {
    if (value === null || value === undefined || value === '') return [];
    if (Array.isArray(value)) return value.flatMap(expandFieldValue);
    return [value];
}

/** 数字枚举按数值比较，字符串枚举按原文比较；表里的数字字符串可归一。 */
function normalizeValue(value, kind) {
    if (kind === 'number') {
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) throw new Error(`期望数字，收到 ${JSON.stringify(value)}`);
        return parsed;
    }
    return String(value);
}

function normalizeRegistry(values, kind) {
    return values.map((entry) => ({ ...entry, normalized: normalizeValue(entry.value, kind) }));
}

/** 行是否命中排除规则；用于主角这类独立行，避免把已知例外当漂移。 */
function isExcludedRow(row, source) {
    return (source.exclude ?? []).some((rule) => String(row[rule.field]) === String(rule.value));
}

/** 行是否满足取值条件；用于从同一张表里圈定子集（如 sourceUnit=text）。 */
function matchesWhere(row, source) {
    return (source.where ?? []).every((rule) => String(row[rule.field]) === String(rule.value));
}

/** 读取字段；点路径读 JSON 子键，`[]` 展开数组元素（如 visibleCondition[].type）。 */
function readField(row, field) {
    let current = [row];
    for (const rawKey of field.split('.')) {
        const expandArray = rawKey.endsWith('[]');
        const key = expandArray ? rawKey.slice(0, -2) : rawKey;
        const next = [];
        for (const value of current) {
            if (!value || typeof value !== 'object') continue;
            const child = value[key];
            if (child === null || child === undefined) continue;
            if (expandArray) {
                if (Array.isArray(child)) next.push(...child);
            } else {
                next.push(child);
            }
        }
        current = next;
    }
    return current;
}

/** 收集某张表某字段的全部取值。 */
function collectTableValues(directory, source, kind, cache) {
    const cacheKey = [
        source.table, source.field,
        JSON.stringify(source.where ?? []),
        JSON.stringify(source.ignoreValues ?? []),
        JSON.stringify(source.exclude ?? []),
    ].join('|');
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const rows = readTableRows(directory, source.table);
    const ignored = new Set((source.ignoreValues ?? []).map((value) => normalizeValue(value, kind)));
    const values = new Set();
    for (const row of rows) {
        if (isExcludedRow(row, source) || !matchesWhere(row, source)) continue;
        for (const raw of expandFieldValue(readField(row, source.field))) {
            let value;
            try {
                value = normalizeValue(raw, kind);
            } catch (error) {
                throw new Error(`${source.table}.${source.field}: ${error.message}`);
            }
            if (!ignored.has(value)) values.add(value);
        }
    }
    cache.set(cacheKey, values);
    return values;
}

/** 校验一个枚举：表值必须在登记表内；登记值可在表外但只做提示。 */
function validateEnum(name, definition, directory, cache, result) {
    const kind = definition.type;
    if (kind === 'string' && !definition.stringReason) {
        result.errors.push(`${name} 是字符串枚举但未写 stringReason；数字优先，只有资源键/配置键这类标识型才保留字符串`);
    }
    const registry = normalizeRegistry(definition.values, kind);
    const registered = new Map(registry.map((entry) => [entry.normalized, entry]));
    if (registered.size !== registry.length) {
        result.errors.push(`${name} 登记值重复：${definition.values.map((entry) => entry.value).join(', ')}`);
    }
    const used = new Set();
    for (const source of definition.sources ?? []) {
        const tableValues = collectTableValues(directory, source, kind, cache);
        for (const value of tableValues) {
            used.add(value);
            if (!registered.has(value)) {
                result.errors.push(
                    `${name} 表值未登记：${source.table}.${source.field} = ${JSON.stringify(value)}；`
                    + `补登记：{"key": "<英文key>", "value": ${formatLiteral(value)}, "label": "<中文名>"}`,
                );
            }
        }
    }
    for (const entry of registry) {
        if (used.has(entry.normalized)) continue;
        if (entry.reserved) continue;
        result.warnings.push(`${name} 登记值未被表使用：${entry.key} = ${JSON.stringify(entry.value)}`);
    }
    return registry;
}

function formatLiteral(value) {
    return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

/** 生成单个枚举的 TypeScript 片段；数字枚举用 enum，字符串标识枚举用 const + 字面量联合。 */
function renderEnum(name, definition, registry) {
    const lines = [];
    lines.push(`/** ${definition.summary ?? name} */`);
    if (definition.emit === 'constUnion') {
        lines.push(`export const ${name} = {`);
        for (const entry of registry) lines.push(`    ${entry.key}: ${formatLiteral(entry.value)},`);
        lines.push('} as const;');
        lines.push(`export type ${name} = (typeof ${name})[keyof typeof ${name}];`);
    } else {
        lines.push(`export enum ${name} {`);
        for (const entry of registry) lines.push(`    ${entry.key} = ${formatLiteral(entry.value)},`);
        lines.push('}');
    }
    if (definition.array) {
        lines.push('');
        lines.push(`export const ${definition.array}: readonly ${name}[] = [`);
        for (const entry of registry) lines.push(`    ${formatLiteral(entry.value)},`);
        lines.push('];');
    }
    if (definition.labels) {
        lines.push('');
        lines.push(`export const ${definition.labels}: Readonly<Record<${name}, string>> = {`);
        for (const entry of registry) {
            if (!entry.label) continue;
            lines.push(`    ${formatLiteral(entry.value)}: ${JSON.stringify(entry.label)},`);
        }
        lines.push('};');
    }
    return lines.join('\n');
}

export function renderModule(manifest, definitions) {
    const header = [
        '/**',
        ' * 由 tools/config/gen_config_enums.mjs 从 remoteRef 配置表生成，禁止手改。',
        ' * 取值登记在 tools/config/config_enums.json；改枚举先改登记单，再跑导表或本脚本。',
        ' */',
        '',
    ];
    const blocks = Object.entries(manifest.enums).map(([name, definition]) => (
        renderEnum(name, definition, definitions.get(name))
    ));
    return `${header.join('\n')}\n${blocks.join('\n\n')}\n`;
}

/** 固定 uuid 的 meta：文件首次生成后不再改写，避免 Cocos 资源引用失效。 */
function ensureMetaFile() {
    if (existsSync(META_PATH)) return;
    const meta = {
        ver: '4.0.24',
        importer: 'typescript',
        imported: true,
        uuid: '8f4c1a52-6d3e-4b9a-9c71-2e5d0a7b3c64',
        files: [],
        subMetas: {},
        userData: {},
    };
    writeFileSync(META_PATH, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
}

/** 读取登记单并校验全部枚举；生成与测试共用同一入口，避免复制判定逻辑。 */
export function validateConfigEnums(manifestPath, tableDirectory) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const result = { errors: [], warnings: [] };
    const cache = new Map();
    const definitions = new Map();
    for (const [name, definition] of Object.entries(manifest.enums)) {
        definitions.set(name, validateEnum(name, definition, tableDirectory, cache, result));
    }
    return { manifest, definitions, ...result };
}

function main() {
    const checkOnly = process.argv.includes('--check');
    const jsonOnly = process.argv.includes('--json');
    const tableDirectoryArgument = process.argv.find((argument) => argument.startsWith('--tables='));
    const tableDirectory = tableDirectoryArgument
        ? resolve(tableDirectoryArgument.slice('--tables='.length))
        : DEFAULT_TABLE_DIRECTORY;
    const { manifest, definitions, errors, warnings } = validateConfigEnums(MANIFEST_PATH, tableDirectory);
    const payload = {
        ok: errors.length === 0,
        tableDirectory,
        enumCount: Object.keys(manifest.enums).length,
        errors,
        warnings,
    };
    if (jsonOnly) {
        console.log(JSON.stringify(payload, null, 2));
    } else {
        console.log(`[配置枚举] 表目录：${tableDirectory}`);
        console.log(`[配置枚举] 枚举 ${payload.enumCount} 个，错误 ${errors.length}，告警 ${warnings.length}`);
        for (const error of errors) console.error(`  ✗ ${error}`);
        for (const warning of warnings) console.warn(`  ! ${warning}`);
    }
    if (errors.length > 0) process.exitCode = 1;
    if (checkOnly || errors.length > 0) return;
    writeFileSync(OUTPUT_PATH, renderModule(manifest, definitions), 'utf8');
    ensureMetaFile();
    if (!jsonOnly) console.log(`[配置枚举] 已生成 ${OUTPUT_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
