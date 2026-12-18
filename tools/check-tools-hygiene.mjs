#!/usr/bin/env node
/**
 * tools 目录卫生检查：tools/ 顶层只允许白名单入口与分类子目录；tools/config/ 顶层只允许导表管线与共享库，其余脚本放 tools/config/patches/。
 * 规则来源：tools/README.md、tools/config/README.md
 * 用法：node tools/check-tools-hygiene.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TOOLS = path.join(ROOT, 'tools');
const ALLOWED_FILES = new Set([
  'README.md',
  'benchmark_zcds.ts',
  'check-root-hygiene.mjs',
  'check-tmp-hygiene.mjs',
  'check-tools-hygiene.mjs',
  'cocos-easing-loader.cjs',
  'pvp_card_check.py',
  'test-index.mjs',
]);
const ALLOWED_DIRS = new Set([
  'art',
  'config',
  'dev',
  'fx',
  'hooks',
  'hotupdate',
  'map-editor',
  'oneoff',
  'package-private-keys',
  'preview',
  'probes',
  'proto',
  'proto-debugger',
  'ref',
  'skill-design',
  'ui',
  'verify',
]);

const CONFIG_ALLOWED_FILES = new Set([
  'README.md',
  'EsonCli.java',
  'client_table_exclusions.mjs',
  'config_enums.json',
  'export_tafang.mjs',
  'fix_pvp_skill_numeric_ids.js',
  'gem_modifier_config.mjs',
  'gen_config_enum_meta.mjs',
  'gen_config_enums.mjs',
  'project_skill_plan.mjs',
  'ref_table_io.js',
  'skill_param_schema.json',
  'skill_param_schema.mjs',
  'validate_skill_pipeline.mjs',
]);
const CONFIG_ALLOWED_DIRS = new Set(['patches']);

const suggestions = (name) => {
  const ext = path.extname(name).toLowerCase();
  if (/^preview_.*\.(py|ts)$/.test(name)) return 'tools/preview/';
  if (/^preview_.*_curves\.ts$/.test(name)) return 'tools/preview/';
  if (/^build_.*_fx\.py$/.test(name) || /^build_.*prefab\.py$/.test(name)) return 'tools/fx/ 或 tools/ui/（按 prefab 归属）';
  if (/^add_.*\.py$/.test(name) || /^patch_.*prefab\.py$/.test(name)) return 'tools/ui/';
  if (/^append_.*\.py$/.test(name)) return 'tools/skill-design/';
  if (ext === '.png') return 'tools/art/sources/（或 docs/ 配图）';
  if (ext === '.py') return 'tools/fx|ui|art|preview|skill-design|probes|oneoff/（按职责）';
  if (ext === '.ts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'tools/preview/ 或 tools/dev/';
  if (ext === '.md') return 'docs/ 或 tools/README.md';
  return 'tools/ 下按职责建子目录';
};

const entries = fs.readdirSync(TOOLS, { withFileTypes: true });
const violations = [];
for (const entry of entries) {
  if (entry.isDirectory()) {
    if (!ALLOWED_DIRS.has(entry.name)) violations.push(`${entry.name}/  ->  未登记目录，先在 tools/README.md 与守卫白名单登记`);
    continue;
  }
  if (!ALLOWED_FILES.has(entry.name)) violations.push(`${entry.name}  ->  ${suggestions(entry.name)}`);
}

// tools/config/ 内部：顶层只允许导表管线与共享库，其余全部进 patches/（扁平，不再分下级目录）
const CONFIG = path.join(TOOLS, 'config');
if (fs.existsSync(CONFIG)) {
  for (const entry of fs.readdirSync(CONFIG, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!CONFIG_ALLOWED_DIRS.has(entry.name)) {
        violations.push(`config/${entry.name}/  ->  config/ 只允许 patches/；管线目录先登记守卫白名单`);
      }
      continue;
    }
    if (!CONFIG_ALLOWED_FILES.has(entry.name)) {
      violations.push(`config/${entry.name}  ->  tools/config/patches/（顶层只留在用管线与共享库）`);
    }
  }
  const patches = path.join(CONFIG, 'patches');
  if (fs.existsSync(patches)) {
    for (const entry of fs.readdirSync(patches, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        violations.push(`config/patches/${entry.name}/  ->  patches/ 保持扁平单层`);
        continue;
      }
      if (CONFIG_ALLOWED_FILES.has(entry.name)) {
        violations.push(`config/patches/${entry.name}  ->  与管线顶层同名，检查是否误放`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`tools/ 目录卫生检查发现 ${violations.length} 个问题：`);
  for (const line of violations) console.error(`  - ${line}`);
  console.error('\n脚本按职责放进 tools/<域>/；tools/config/ 顶层只保留在用导表管线与共享库，一次性补丁放 tools/config/patches/（见 tools/README.md）。');
  process.exit(1);
}

console.log(`tools hygiene OK: ${entries.length} 个条目（白名单文件 + 分类目录）；config 顶层 ${fs.existsSync(CONFIG) ? fs.readdirSync(CONFIG, { withFileTypes: true }).filter((e) => e.isFile()).length : 0} 个管线文件 + patches/`);