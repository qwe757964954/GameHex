import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const SPLIT_SOURCES: Readonly<Record<string, readonly string[]>> = {
    'assets/script/app/territory/application/TerritoryModel.ts': [
        'assets/script/app/territory/application/TerritoryModelContracts.ts',
    ],
};

function relativeOf(filePath: string): string {
    const normalized = filePath.replace(/\\/g, '/');
    if (!path.isAbsolute(filePath)) return normalized.replace(/^\.\//, '');
    return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

export function readTerritorySource(filePath: string): string {
    const relative = relativeOf(filePath);
    const files = [relative, ...(SPLIT_SOURCES[relative] ?? [])];
    return files
        .map((entry) => readFileSync(path.join(ROOT, entry), 'utf8'))
        .join('\n');
}