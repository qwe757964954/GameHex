#!/usr/bin/env node
/**
 * ast-guard.mjs —— 架构分层与编码红线的零依赖 TypeScript AST 增量门禁。
 *
 * 口径：存量建净额基线（tools/verify/ast-guard-baseline.json，不含行号），
 * 改动文件只拦截相对基线新增的违规（增量零劣化）。
 *
 * 用法：
 *   node tools/verify/ast-guard.mjs check [--staged]   增量门禁（改动文件 vs 基线）
 *   node tools/verify/ast-guard.mjs audit [--json]     全仓现状统计
 *   node tools/verify/ast-guard.mjs baseline           重算存量基线
 *
 * 退出码：0 通过 / 1 有新增违规 / 2 工具自身出错（含基线缺失）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { resolveGuardChangedFiles, norm } from './verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BASELINE = path.join(HERE, 'ast-guard-baseline.json');

const SOURCE_ROOT = 'assets/script';
const DECLARATION_FILE_RE = /\.d\.(?:ts|mts|cts)$/i;

const EXCLUDED_PREFIXES = [
    'assets/script/lib/',
    'assets/script/vscrollview/',
    'assets/script/app/generated/',
];
const EXCLUDED_SEGMENTS = new Set(['node_modules', 'library', 'temp', 'build', 'native', '.git', '__pycache__']);

export const RULES = {
    A1: { title: 'core 越层依赖（禁引 cc/framework/app/platform）', severity: 'error' },
    A2: { title: 'framework 反向依赖 app 或 Procedure', severity: 'error' },
    A3: { title: '禁止新增 as any 类型断言', severity: 'error' },
    A4: { title: '禁止访问点非空断言（!. / ![）', severity: 'error' },
    A5: { title: '禁止单例可选链（.inst?. / .instance?.）', severity: 'error' },
    A6: { title: '禁止在 onDestroy 内冗余调用 unschedule*', severity: 'error' },
    A7: { title: '禁止事件订阅传匿名回调、.bind() 或漏传宿主 target', severity: 'error' },
    A8: { title: '禁止在 update/step 热路径调用 .filter/.map', severity: 'error' },
};

function isExcluded(rel) {
    const normalized = norm(rel);
    if (!normalized.startsWith(`${SOURCE_ROOT}/`)) return true;
    if (!normalized.endsWith('.ts') || DECLARATION_FILE_RE.test(normalized)) return true;
    for (const prefix of EXCLUDED_PREFIXES) {
        if (normalized.startsWith(prefix)) return true;
    }
    for (const seg of normalized.split('/')) {
        if (EXCLUDED_SEGMENTS.has(seg)) return true;
    }
    return false;
}

export function collectScriptFiles(root = ROOT) {
    const startDir = path.join(root, SOURCE_ROOT);
    if (!fs.existsSync(startDir)) return [];
    const out = [];
    const stack = [startDir];
    while (stack.length > 0) {
        const dir = stack.pop();
        let entries = [];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!EXCLUDED_SEGMENTS.has(entry.name)) stack.push(full);
                continue;
            }
            if (!entry.isFile()) continue;
            const rel = norm(path.relative(root, full));
            if (!isExcluded(rel)) out.push(rel);
        }
    }
    return out.sort();
}

function getPropertyNameText(node) {
    if (!node) return '';
    if (ts.isIdentifier(node)) return node.text;
    if (ts.isStringLiteral(node)) return node.text;
    return '';
}

function isEventEmitterTarget(expr) {
    if (ts.isPropertyAccessExpression(expr)) {
        const prop = expr.name.text;
        if (prop === 'node') return true;
        if (prop === 'instance' && ts.isIdentifier(expr.expression) && expr.expression.text === 'EventMgr') {
            return true;
        }
    }
    if (ts.isIdentifier(expr) && /(?:^node$|Node$)/.test(expr.text)) {
        return true;
    }
    return false;
}

function isAnonymousOrBoundCallback(arg) {
    if (!arg) return false;
    if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) return true;
    if (
        ts.isCallExpression(arg)
        && ts.isPropertyAccessExpression(arg.expression)
        && arg.expression.name.text === 'bind'
    ) {
        return true;
    }
    return false;
}

function enclosingMemberName(node) {
    let cur = node.parent;
    while (cur) {
        if (ts.isMethodDeclaration(cur) || ts.isFunctionDeclaration(cur) || ts.isGetAccessorDeclaration(cur) || ts.isSetAccessorDeclaration(cur)) {
            const name = getPropertyNameText(cur.name);
            if (name) return name;
        }
        if (ts.isClassDeclaration(cur) && cur.name) return cur.name.text;
        cur = cur.parent;
    }
    return '<top>';
}

/**
 * 纯函数 AST 分析单份源码，返回违规列表（每条含 rule/file/line/owner/detail/fingerprint）。
 */
export function analyzeSource(relPath, sourceText) {
    const rel = norm(relPath);
    const sf = ts.createSourceFile(rel, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const rawHits = [];

    const record = (rule, node, detail, message) => {
        const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        rawHits.push({
            rule,
            file: rel,
            line: pos.line + 1,
            owner: enclosingMemberName(node),
            detail,
            message,
        });
    };

    const isCoreFile = rel.startsWith('assets/script/core/');
    const isFrameworkFile = rel.startsWith('assets/script/framework/');

    const checkLayerSpec = (specNode, spec) => {
        if (isCoreFile) {
            if (spec === 'cc' || /(?:^|\/)(?:framework|app|platform)(?:\/|$)/.test(spec)) {
                record('A1', specNode, spec, `core 层禁止依赖 "${spec}"`);
            }
        } else if (isFrameworkFile) {
            const isFrameworkProcedureSelf = /\/?procedure\/Procedure(?:Base|Manager|Context)$|^\.\/Procedure(?:Base|Manager|Context)$/.test(spec);
            if (/(?:^|\/)app(?:\/|$)/.test(spec) || (/Procedure/.test(spec) && !isFrameworkProcedureSelf)) {
                record('A2', specNode, spec, `framework 层禁止反向依赖 "${spec}"`);
            }
        }
    };

    const visit = (node, ctx) => {
        // A1 / A2: 静态 import / export 与动态 import() / require() 越界
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            checkLayerSpec(node.moduleSpecifier, node.moduleSpecifier.text);
        } else if (
            ts.isCallExpression(node)
            && node.arguments.length >= 1
            && ts.isStringLiteral(node.arguments[0])
            && (
                node.expression.kind === ts.SyntaxKind.ImportKeyword
                || (ts.isIdentifier(node.expression) && node.expression.text === 'require')
            )
        ) {
            checkLayerSpec(node.arguments[0], node.arguments[0].text);
        }

        // A3: as any / <any>
        if (
            (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
            && node.type.kind === ts.SyntaxKind.AnyKeyword
        ) {
            record('A3', node, 'as any', '禁止新增 as any，请使用精确类型或 unknown 窄化');
        }

        // A4: 访问点非空断言 expr!.prop / expr![k]
        if (
            (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
            && ts.isNonNullExpression(node.expression)
        ) {
            const member = ts.isPropertyAccessExpression(node) ? node.name.text : '[]';
            record('A4', node, `!.${member}`, `禁止访问点非空断言（!.${member}），请按生命周期契约声明或显式窄化`);
        }

        // A5: 单例可选链 .inst?. / .instance?.（豁免组件型真可空单例 ProcedureManager.instance）
        if (
            ts.isPropertyAccessExpression(node)
            && node.questionDotToken
            && ts.isPropertyAccessExpression(node.expression)
            && (node.expression.name.text === 'inst' || node.expression.name.text === 'instance')
        ) {
            const ownerIdent = ts.isIdentifier(node.expression.expression) ? node.expression.expression.text : '';
            if (ownerIdent !== 'ProcedureManager') {
                const singletonProp = node.expression.name.text;
                record('A5', node, `.${singletonProp}?.${node.name.text}`, `单例入口不可空，禁止使用 .${singletonProp}?.`);
            }
        }

        // A6 / A7 / A8: 函数调用检查
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const methodName = node.expression.name.text;
            const receiver = node.expression.expression;

            if (
                ctx.inOnDestroy
                && receiver.kind === ts.SyntaxKind.ThisKeyword
                && (methodName === 'unschedule' || methodName === 'unscheduleAllCallbacks')
            ) {
                record('A6', node, methodName, `Cocos _onPreDestroy 已自动清理定时器，onDestroy 内禁止冗余调用 ${methodName}`);
            }

            if (
                (methodName === 'on' || methodName === 'once')
                && node.arguments.length >= 2
                && isEventEmitterTarget(receiver)
            ) {
                if (isAnonymousOrBoundCallback(node.arguments[1])) {
                    record('A7', node.arguments[1], `${methodName}(anonymous/bind)`, `事件订阅 ${methodName} 必须传具名方法与宿主 this，禁止匿名回调或 .bind()`);
                } else if (node.arguments.length < 3) {
                    record('A7', node, `${methodName}(missing-target)`, `事件订阅 ${methodName} 缺少第 3 个参数宿主 target，退出时无法 offTarget(this) 解绑`);
                }
            }

            if (ctx.inHotMethod && (methodName === 'filter' || methodName === 'map')) {
                record('A8', node, `${ctx.hotMethodName}:${methodName}`, `热路径 ${ctx.hotMethodName}() 禁止调用 .${methodName}() 分配临时数组，请改用原生循环`);
            }
        }

        let nextCtx = ctx;
        if (ts.isMethodDeclaration(node)) {
            const name = getPropertyNameText(node.name);
            nextCtx = {
                inOnDestroy: name === 'onDestroy',
                inHotMethod: name === 'update' || name === 'step',
                hotMethodName: (name === 'update' || name === 'step') ? name : '',
            };
        } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) {
            nextCtx = { inOnDestroy: false, inHotMethod: false, hotMethodName: '' };
        }

        ts.forEachChild(node, (child) => visit(child, nextCtx));
    };

    visit(sf, { inOnDestroy: false, inHotMethod: false, hotMethodName: '' });

    // 生成无行号稳定指纹（同类多处以序号区分）
    const counter = new Map();
    return rawHits.map((hit) => {
        const baseKey = `${hit.rule}|${hit.file}|${hit.owner}|${hit.detail}`;
        const seq = (counter.get(baseKey) ?? 0) + 1;
        counter.set(baseKey, seq);
        return {
            ...hit,
            fingerprint: `${baseKey}#${seq}`,
        };
    });
}

export function scanFiles(files, root = ROOT) {
    const violations = [];
    for (const rel of files) {
        if (isExcluded(rel)) continue;
        const abs = path.join(root, rel);
        if (!fs.existsSync(abs)) continue;
        const text = fs.readFileSync(abs, 'utf8');
        violations.push(...analyzeSource(rel, text));
    }
    return violations;
}

export function loadBaseline(baselinePath = BASELINE) {
    if (!fs.existsSync(baselinePath)) return null;
    const raw = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    return new Set(Array.isArray(raw.fingerprints) ? raw.fingerprints : []);
}

export function saveBaseline(violations, baselinePath = BASELINE) {
    const fingerprints = [...new Set(violations.map((v) => v.fingerprint))].sort();
    const byRule = {};
    for (const v of violations) {
        byRule[v.rule] = (byRule[v.rule] ?? 0) + 1;
    }
    const payload = {
        generatedAt: new Date().toISOString(),
        total: fingerprints.length,
        byRule,
        fingerprints,
    };
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    fs.writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return payload;
}

export function checkChanges(files, baselineSet, root = ROOT) {
    const targetFiles = files.map(norm).filter((f) => !isExcluded(f));
    const violations = scanFiles(targetFiles, root);
    const added = violations.filter((v) => !baselineSet.has(v.fingerprint));
    return { targetFiles, violations, added };
}

function runCli(argv) {
    const mode = argv[2] || 'check';
    const isJson = argv.includes('--json');

    if (mode === 'audit') {
        const files = collectScriptFiles(ROOT);
        const violations = scanFiles(files, ROOT);
        const byRule = {};
        for (const v of violations) {
            byRule[v.rule] = (byRule[v.rule] ?? 0) + 1;
        }
        if (isJson) {
            console.log(JSON.stringify({ files: files.length, total: violations.length, byRule, violations }, null, 2));
        } else {
            console.log(`[ast-guard] 全仓扫描 ${files.length} 个源码文件，命中存量 ${violations.length} 条：`);
            for (const [rule, meta] of Object.entries(RULES)) {
                console.log(`  ${rule} (${meta.title}): ${byRule[rule] ?? 0}`);
            }
        }
        return 0;
    }

    if (mode === 'baseline') {
        const files = collectScriptFiles(ROOT);
        const violations = scanFiles(files, ROOT);
        const saved = saveBaseline(violations, BASELINE);
        console.log(`[ast-guard] 基线已写入 ${norm(path.relative(ROOT, BASELINE))}：${saved.total} 条存量指纹`);
        return 0;
    }

    if (mode === 'check') {
        const base = loadBaseline(BASELINE);
        if (!base) {
            console.error(`❌ 缺少 AST 守卫基线：${norm(path.relative(ROOT, BASELINE))}，请先执行 node tools/verify/ast-guard.mjs baseline`);
            return 2;
        }
        const { files, emptyStaged } = resolveGuardChangedFiles(argv);
        if (emptyStaged) {
            console.error('[ast-guard] ❌ --staged 模式未读到任何暂存文件（tmp/svn-staged.txt 不存在或为空）');
            return 2;
        }
        const { targetFiles, added } = checkChanges(files, base, ROOT);
        console.log(`[ast-guard] 增量检查：改动源码 ${targetFiles.length} 个；基线 ${base.size} 条`);
        if (added.length === 0) {
            console.log('[ast-guard] ✅ 没有新增 AST 红线违规');
            return 0;
        }
        for (const v of added) {
            console.error(`[ast-guard] [${v.rule}] ${v.file}:${v.line} ${v.message}`);
        }
        console.error(`[ast-guard] ❌ 新增 AST 红线违规 ${added.length} 条`);
        return 1;
    }

    console.error(`未知模式：${mode}（支持 check / audit / baseline）`);
    return 2;
}

const invokedDirectly = process.argv[1]
    && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exit(runCli(process.argv));
