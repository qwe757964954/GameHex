import { normalizeRdCount } from './RdTypes';

export interface RdOpenRowLike {
    readonly refId?: number;
    readonly RDExpr?: string;
    readonly tlRDResId?: readonly number[];
}

export interface RdExprResolveResult {
    readonly expr: string;
    readonly warnings: readonly string[];
}

function normalizeExpr(expr: string | null | undefined): string {
    if (typeof expr !== 'string') return '';
    return expr.replace(/\s/g, '');
}

function needsParentheses(part: string): boolean {
    return /[+\-*/<>=!&|]/.test(part);
}

function joinExprs(parts: readonly string[]): string {
    const clean = parts.filter((part) => part !== '');
    if (clean.length === 0) return '';
    if (clean.length === 1) return clean[0];
    return clean
        .map((part, index) => (index === 0 && !needsParentheses(part) ? part : `(${part})`))
        .join('+');
}

function resolveRdExprWithIndex(refId: number, byRefId: Map<number, RdOpenRowLike>): RdExprResolveResult {
    const warnings: string[] = [];

    const compute = (id: number, visited: Set<number>): string => {
        const row = byRefId.get(id);
        if (!row) {
            warnings.push(`open.json 里没有 refId=${id} 这一行`);
            return '';
        }

        const parts: string[] = [];
        const own = normalizeExpr(row.RDExpr);
        if (own) parts.push(own);

        for (const rawResId of row.tlRDResId ?? []) {
            const resId = normalizeRdCount(rawResId);
            if (resId <= 0) continue;
            if (resId === id) {
                warnings.push(`refId=${id} 的 tlRDResId 里包含了自己，已跳过`);
                continue;
            }
            if (visited.has(resId)) {
                warnings.push(`refId=${id} -> ${resId} 成环或重复引用，已断链`);
                continue;
            }
            if (!byRefId.has(resId)) {
                warnings.push(`refId=${id} 关注的 resId=${resId} 在表里不存在`);
                continue;
            }
            visited.add(resId);
            const sub = compute(resId, visited);
            if (sub) parts.push(sub);
        }

        return joinExprs(parts);
    };

    const expr = compute(refId, new Set<number>([refId]));
    return { expr, warnings };
}

export function resolveRdExpr(refId: number, rows: readonly RdOpenRowLike[]): RdExprResolveResult {
    return resolveRdExprWithIndex(refId, indexRdOpenRows(rows));
}

export function resolveAllRdExprs(rows: readonly RdOpenRowLike[]): Map<number, RdExprResolveResult> {
    const out = new Map<number, RdExprResolveResult>();
    const byRefId = indexRdOpenRows(rows);
    for (const refId of byRefId.keys()) {
        out.set(refId, resolveRdExprWithIndex(refId, byRefId));
    }
    return out;
}

export function indexRdOpenRows(rows: readonly RdOpenRowLike[] | null | undefined): Map<number, RdOpenRowLike> {
    const map = new Map<number, RdOpenRowLike>();
    for (const row of rows ?? []) {
        const refId = normalizeRdCount(row?.refId);
        if (refId <= 0) continue;
        map.set(refId, row);
    }
    return map;
}