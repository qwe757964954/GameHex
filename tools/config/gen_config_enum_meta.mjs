/**
 * 从卡牌美术配置表生成枚举展示元数据。
 *
 * 真源：
 * - `cardUiArtType.enumId/name`：卡牌类型中文名；
 * - `cardUiArtClass.enumId/class/name`：职业中文名与美术资源键；
 * - `cardUiArtCamp.enumId/camp/name`：阵营中文名与美术资源键；
 * - `cardUiArtRarity.enumId/rarity/name/sort`：品级中文名、美术资源键与展示排序。
 *
 * 生成的 `ZCConfigEnumMeta.ts` 只承载展示/资源元数据，不定义枚举取值；取值域仍由
 * `config_enums.json` 与 `ZCConfigEnums.ts` 管。禁止手改生成物。
 *
 * 用法：
 *   node tools/config/gen_config_enum_meta.mjs
 *   node tools/config/gen_config_enum_meta.mjs --check
 *   node tools/config/gen_config_enum_meta.mjs --tables=assets/remoteRef
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(SCRIPT_DIRECTORY, '..', '..');
const MANIFEST_PATH = resolve(SCRIPT_DIRECTORY, 'config_enums.json');
const OUTPUT_PATH = resolve(
    REPOSITORY_ROOT, 'assets', 'script', 'app', 'generated', 'refGen', 'ZCConfigEnumMeta.ts',
);
const META_PATH = `${OUTPUT_PATH}.meta`;
const DEFAULT_TABLE_DIRECTORY = resolve(REPOSITORY_ROOT, 'assets', 'remoteRef');

const SOURCES = {
    ZCCardType: { table: 'cardUiArtType', artField: null, optionalIds: [6] },
    ZCAttackTrait: { table: 'cardUiArtClass', artField: 'class' },
    ZCCampTrait: { table: 'cardUiArtCamp', artField: 'camp' },
    ZCCardRarity: { table: 'cardUiArtRarity', artField: 'rarity' },
};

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

function readNumber(value, label) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed)) throw new Error(`${label} 必须是整数，收到 ${JSON.stringify(value)}`);
    return parsed;
}

function readText(value, label) {
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} 不能为空`);
    return value.trim();
}

function readArtKey(value, label) {
    const key = readText(value, label);
    if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new Error(`${label} 必须是小写英文/数字/下划线：${key}`);
    return key;
}

/** 读取登记单里的数字枚举取值域，按值升序返回。 */
function readRegisteredIds(manifest, enumName) {
    const definition = manifest.enums?.[enumName];
    if (!definition) throw new Error(`config_enums.json 缺少枚举：${enumName}`);
    if (definition.type !== 'number') throw new Error(`${enumName} 不是数字枚举，不能生成展示元数据`);
    return definition.values.map((entry) => readNumber(entry.value, `${enumName}.value`)).sort((a, b) => a - b);
}

/** 从四张表解析出带 id 的展示元数据，并校验取值域与登记单一致。 */
export function buildEnumMeta(tableDirectory = DEFAULT_TABLE_DIRECTORY, manifestPath = MANIFEST_PATH) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const meta = { types: [], attacks: [], camps: [], rarities: [] };
    const errors = [];

    for (const [enumName, source] of Object.entries(SOURCES)) {
        let rows;
        try {
            rows = readTableRows(tableDirectory, source.table);
        } catch (error) {
            errors.push(error.message);
            continue;
        }
        const expected = new Set(readRegisteredIds(manifest, enumName));
        const seen = new Set();
        const seenNames = new Set();
        const entries = [];
        for (const [index, row] of rows.entries()) {
            const label = `${source.table}[${index}]`;
            try {
                const id = readNumber(row.enumId, `${label}.enumId`);
                if (!expected.has(id)) throw new Error(`${label}.enumId=${id} 不在 ${enumName} 登记值内`);
                if (seen.has(id)) throw new Error(`${label}.enumId=${id} 重复`);
                seen.add(id);
                const name = readText(row.name, `${label}.name`);
                if (seenNames.has(name)) throw new Error(`${label} name 重复：${name}`);
                seenNames.add(name);
                const entry = { id, name };
                if (source.artField) {
                    entry.artKey = readArtKey(row[source.artField], `${label}.${source.artField}`);
                }
                if (enumName === 'ZCCardRarity') {
                    entry.sort = readNumber(row.sort, `${label}.sort`);
                }
                entries.push(entry);
            } catch (error) {
                errors.push(error.message);
            }
        }
        const optional = new Set(source.optionalIds ?? []);
        const missing = [...expected].filter((id) => !seen.has(id) && !optional.has(id));
        for (const id of missing) errors.push(`${source.table} 缺少 ${enumName}=${id} 的行`);
        const key = enumName === 'ZCCardType' ? 'types'
            : enumName === 'ZCAttackTrait' ? 'attacks'
                : enumName === 'ZCCampTrait' ? 'camps' : 'rarities';
        meta[key] = entries.sort((a, b) => (key === 'rarities' ? a.sort - b.sort : a.id - b.id));
    }

    return { meta, errors };
}

function renderRecord(name, typeName, entries, field, partial = false) {
    const recordType = partial ? `Partial<Record<${typeName}, string>>` : `Record<${typeName}, string>`;
    const lines = [`export const ${name}: Readonly<${recordType}> = {`];
    for (const entry of entries) lines.push(`    ${entry.id}: ${JSON.stringify(entry[field])},`);
    lines.push('};');
    return lines.join('\n');
}

/** 生成完整的 TypeScript 模块；测试直接比较文本，避免生成物被手改。 */
export function renderEnumMeta(meta) {
    const blocks = [
        [
            '/** 卡牌类型展示名：cardUiArtType.name。 */',
            renderRecord('ZC_CARD_TYPE_NAMES', 'ZCCardType', meta.types, 'name', Boolean(SOURCES.ZCCardType.optionalIds?.length)),
        ].join('\n'),
        [
            '/** 职业展示名：cardUiArtClass.name。 */',
            renderRecord('ZC_ATTACK_TRAIT_NAMES', 'ZCAttackTrait', meta.attacks, 'name'),
        ].join('\n'),
        [
            '/** 职业资源键：cardUiArtClass.class。 */',
            renderRecord('ZC_ATTACK_TRAIT_ART_KEYS', 'ZCAttackTrait', meta.attacks, 'artKey'),
        ].join('\n'),
        [
            '/** 阵营展示名：cardUiArtCamp.name。 */',
            renderRecord('ZC_CAMP_TRAIT_NAMES', 'ZCCampTrait', meta.camps, 'name'),
        ].join('\n'),
        [
            '/** 阵营资源键：cardUiArtCamp.camp。 */',
            renderRecord('ZC_CAMP_TRAIT_ART_KEYS', 'ZCCampTrait', meta.camps, 'artKey'),
        ].join('\n'),
        [
            '/** 品级资源键：cardUiArtRarity.rarity。 */',
            renderRecord('ZC_CARD_RARITY_ART_KEYS', 'ZCCardRarity', meta.rarities, 'artKey'),
        ].join('\n'),
    ];
    const rarityMeta = [
        'export const ZC_CARD_RARITY_META: readonly { readonly id: ZCCardRarity; readonly name: string; readonly sort: number }[] = [',
        ...meta.rarities.map((entry) => `    { id: ${entry.id}, name: ${JSON.stringify(entry.name)}, sort: ${entry.sort} },`),
        '];',
    ].join('\n');
    blocks.push(rarityMeta);

    return [
        '/**',
        ' * 由 tools/config/gen_config_enum_meta.mjs 从卡牌美术配置表生成，禁止手改。',
        ' * 展示名与资源键来自 cardUiArtType / cardUiArtClass / cardUiArtCamp / cardUiArtRarity；',
        ' * 枚举取值仍由 ZCConfigEnums.ts 管。改表后跑 npm run config:enum-meta。',
        ' */',
        '',
        "import { ZCAttackTrait, ZCCampTrait, ZCCardRarity, ZCCardType } from './ZCConfigEnums';",
        '',
        blocks.join('\n\n'),
        '',
    ].join('\n');
}

/** 固定 uuid 的 meta：文件首次生成后不再改写，避免 Cocos 资源引用失效。 */
function ensureMetaFile() {
    if (existsSync(META_PATH)) return;
    const meta = {
        ver: '4.0.24',
        importer: 'typescript',
        imported: true,
        uuid: 'a7d4c6e2-1f83-4b6a-9e52-3c8f0d7b6a41',
        files: [],
        subMetas: {},
        userData: {},
    };
    writeFileSync(META_PATH, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
}

function main() {
    const checkOnly = process.argv.includes('--check');
    const jsonOnly = process.argv.includes('--json');
    const tableDirectoryArgument = process.argv.find((argument) => argument.startsWith('--tables='));
    const tableDirectory = tableDirectoryArgument
        ? resolve(tableDirectoryArgument.slice('--tables='.length))
        : DEFAULT_TABLE_DIRECTORY;
    const { meta, errors } = buildEnumMeta(tableDirectory);
    const payload = {
        ok: errors.length === 0,
        tableDirectory,
        counts: {
            types: meta.types.length,
            attacks: meta.attacks.length,
            camps: meta.camps.length,
            rarities: meta.rarities.length,
        },
        errors,
    };
    if (jsonOnly) {
        console.log(JSON.stringify(payload, null, 2));
    } else {
        console.log(`[枚举元数据] 表目录：${tableDirectory}`);
        console.log(`[枚举元数据] 类型 ${payload.counts.types}，职业 ${payload.counts.attacks}，阵营 ${payload.counts.camps}，品级 ${payload.counts.rarities}，错误 ${errors.length}`);
        for (const error of errors) console.error(`  ✗ ${error}`);
    }
    if (errors.length > 0) {
        process.exitCode = 1;
        return;
    }
    const expected = renderEnumMeta(meta);
    if (checkOnly) {
        const actual = existsSync(OUTPUT_PATH) ? readFileSync(OUTPUT_PATH, 'utf8') : '';
        if (actual !== expected) {
            console.error(`[枚举元数据] 生成物与配置表不一致：${OUTPUT_PATH}`);
            process.exitCode = 1;
        } else if (!jsonOnly) {
            console.log(`[枚举元数据] ${OUTPUT_PATH} 已是最新`);
        }
        return;
    }
    writeFileSync(OUTPUT_PATH, expected, 'utf8');
    ensureMetaFile();
    if (!jsonOnly) console.log(`[枚举元数据] 已生成 ${OUTPUT_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
