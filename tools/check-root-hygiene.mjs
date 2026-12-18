#!/usr/bin/env node
/**
 * 根目录卫生检查：根目录只允许工程入口与配置，文档/测试/日志/脚本必须归档。
 * 同时校验顶层目录白名单，防止根目录再次出现遗留目录（如旧的 doc/、.worktrees/）。
 * 用法：node tools/check-root-hygiene.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ALLOWED_FILES = new Set([
  '.gitignore',
  '.mcp.json',
  'AGENTS.md',
  'README.md',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'funplay-cocos-mcp.config.json',
]);

const ALLOWED_DIRS = new Set([
  '.agents',
  '.claude',
  '.codegraph',
  '.creator',
  '.git',
  '.vscode',
  'assets',
  'build',
  'build-templates',
  'client_proto',
  'config',
  'docs',
  'extensions',
  'library',
  'logs',
  'native',
  'node_modules',
  'outputs',
  'profiles',
  'settings',
  'temp',
  'tests',
  'tmp',
  'tools',
]);

const suggestions = (name) => {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.log') return 'logs/YYYY-MM-DD/（活跃）或 logs/archive/YYYY-MM-DD/（归档）';
  if (ext === '.md') return 'docs/agent|design|spec|ops|reports|history/';
  if (ext === '.csv') return 'docs/design/（迁移清单）或 docs/spec/（规格数据）';
  if (ext === '.docx') return 'docs/spec/';
  if (ext === '.html') return 'docs/ops/';
  if (ext === '.txt') return 'docs/reports/';
  if (ext === '.py') return 'tools/probes/';
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'tools/dev/';
  if (ext === '.json') return '工程配置白名单之外请放 tools/ 或 docs/';
  return 'docs/ 或 tmp/';
};

const entries = fs.readdirSync(ROOT, { withFileTypes: true });
const files = entries.filter((e) => e.isFile());
const dirs = entries.filter((e) => !e.isFile());
const fileViolations = files.filter((e) => !ALLOWED_FILES.has(e.name));
const dirViolations = dirs.filter((e) => !ALLOWED_DIRS.has(e.name));

if (fileViolations.length > 0 || dirViolations.length > 0) {
  console.error(
    `根目录出现 ${fileViolations.length} 个非白名单文件、${dirViolations.length} 个非白名单目录：`,
  );
  for (const entry of fileViolations) {
    console.error(`  - ${entry.name}  ->  ${suggestions(entry.name)}`);
  }
  for (const entry of dirViolations) {
    console.error(`  - ${entry.name}/  ->  文档进 docs/，临时/产物进 tmp/ 或 outputs/，脚本进 tools/<域>/`);
  }
  console.error('\n根目录只放工程入口/配置与标准工程目录；归档规则见 docs/README.md，日志见 logs/README.md。');
  process.exit(1);
}

console.log(`root hygiene OK: ${files.length} 个白名单文件，${dirs.length} 个白名单目录`);