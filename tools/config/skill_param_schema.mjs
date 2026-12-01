import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * S6 参数袋 schema：按 behaviorKey 归纳 pvpSkillPlan.skillParamJson 的合法键。
 * · 生成：`node tools/config/skill_param_schema.mjs --write` 读 assets/remoteRef/pvpSkillPlan.json，
 *   每个 behaviorKey 下「所有行都有」= required、「部分行有」= optional；结果写 skill_param_schema.json。
 * · 校验：validate_skill_pipeline.mjs 对每行 plan 调 checkPlanParams：键必须在 schema 内，required 必须齐全。
 *   没有 behaviorKey 的行不校验（那是普攻数值/属性袋，键由攻击系统与属性表消费）。
 * schema 是策划与程序共同维护的契约；新增键先在表里出现，再 --write 固化，不要手改生成 json。
 */

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = resolve(here, 'skill_param_schema.json');
const PLAN_PATH = resolve(here, '..', '..', 'assets', 'remoteRef', 'pvpSkillPlan.json');

function unpack(source) {
    if (Array.isArray(source)) return source;
    if (source && Array.isArray(source.k) && Array.isArray(source.v)) {
        return source.v.map((values) => Object.fromEntries(source.k.map((name, index) => [name, values[index]])));
    }
    throw new Error('pvpSkillPlan.json 既不是数组，也不是 {k,v} 压缩表');
}

function enabled(value) {
    return value === true || value === 1 || value === '1';
}

/** skillParamJson 可能是对象、JSON 字符串或空；解析失败返回 null */
export function parseSkillParams(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    if (typeof raw !== 'string' || !raw.trim()) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/** 按 behaviorKey 归纳当前 plan 的键集合 */
export function deriveSchema(rows) {
    const stats = new Map();
    for (const row of rows) {
        const behaviorKey = String(row.behaviorKey ?? '').trim();
        if (!behaviorKey) continue;
        const params = parseSkillParams(row.skillParamJson);
        if (!params) continue;
        const entry = stats.get(behaviorKey) ?? { rows: 0, withParams: 0, keys: new Map() };
        entry.rows += 1;
        const keys = Object.keys(params);
        if (keys.length) entry.withParams += 1;
        for (const key of keys) entry.keys.set(key, (entry.keys.get(key) ?? 0) + 1);
        stats.set(behaviorKey, entry);
    }
    const schema = {};
    for (const behaviorKey of [...stats.keys()].sort()) {
        const entry = stats.get(behaviorKey);
        const required = [];
        const optional = [];
        for (const key of [...entry.keys.keys()].sort()) {
            // 「每行都带参数」且全行都有该键 → required；否则 optional（含空参数行存在的情形）
            if (entry.withParams === entry.rows && entry.keys.get(key) === entry.rows) required.push(key);
            else optional.push(key);
        }
        schema[behaviorKey] = { rows: entry.rows, required, optional };
    }
    return schema;
}

/** 单行校验：返回错误文案数组（空 = 通过） */
export function checkPlanParams(row, schema, label) {
    const behaviorKey = String(row.behaviorKey ?? '').trim();
    if (!behaviorKey) return [];
    const entry = schema[behaviorKey];
    const params = parseSkillParams(row.skillParamJson);
    if (!params) return [`${label} skillParamJson 不是合法 JSON 对象`];
    if (!entry) {
        // 已登记 behaviorKey 但尚未固化 schema：只提示，不拦（S6 分批接入）
        return [];
    }
    const errors = [];
    const allowed = new Set([...entry.required, ...entry.optional]);
    for (const key of Object.keys(params)) {
        if (!allowed.has(key)) errors.push(`${label} behaviorKey=${behaviorKey} 出现未登记参数键：${key}`);
    }
    for (const key of entry.required) {
        if (!(key in params)) errors.push(`${label} behaviorKey=${behaviorKey} 缺少必需参数键：${key}`);
    }
    return errors;
}

export function loadSchema() {
    if (!existsSync(SCHEMA_PATH)) return null;
    return JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
}

/** 扫描 zcds 源码里对参数袋的静态读取（params.xxx / params?.xxx / parameters.xxx），返回键集合 */
export function scanConsumedParamKeys(sourceRoot) {
    const consumed = new Set();
    const pattern = /\b(?:params|parameters|bag)\??\.([A-Za-z_]\w*)/g;
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = resolve(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name === 'node_modules') continue;
                walk(full);
                continue;
            }
            if (!entry.name.endsWith('.ts') || entry.name.endsWith('.d.ts')) continue;
            const text = readFileSync(full, 'utf8');
            for (const match of text.matchAll(pattern)) consumed.add(match[1]);
        }
    };
    walk(sourceRoot);
    return consumed;
}

/** 审计：表里有、代码从未读取的键（启发式，动态 parameters[key] 读取无法覆盖，仅作报告） */
export function auditDeadParamKeys(schema, consumed) {
    const dead = [];
    for (const [behaviorKey, entry] of Object.entries(schema)) {
        for (const key of [...entry.required, ...entry.optional]) {
            if (!consumed.has(key)) dead.push(`${behaviorKey}.${key}`);
        }
    }
    return dead;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const rows = unpack(JSON.parse(readFileSync(PLAN_PATH, 'utf8'))).filter((row) => enabled(row.enabled));
    const schema = deriveSchema(rows);
    if (process.argv.includes('--write')) {
        writeFileSync(SCHEMA_PATH, `${JSON.stringify(schema, null, 2)}\n`, 'utf8');
        console.log(`[参数 schema] 已写入 ${SCHEMA_PATH}（${Object.keys(schema).length} 个 behaviorKey）`);
    } else if (process.argv.includes('--audit')) {
        const consumed = scanConsumedParamKeys(resolve(here, '..', '..', 'assets', 'script', 'app', 'zcds'));
        const dead = auditDeadParamKeys(schema, consumed);
        console.log(`[参数 schema] 代码静态读取键 ${consumed.size} 个；表里有但无人读的键 ${dead.length} 个：`);
        for (const item of dead) console.log('  ' + item);
    } else {
        for (const [behaviorKey, entry] of Object.entries(schema)) {
            console.log(`${behaviorKey.padEnd(18)} rows=${String(entry.rows).padStart(4)} required=${entry.required.length} optional=${entry.optional.length}`);
        }
    }
}
