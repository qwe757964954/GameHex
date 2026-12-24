/**
 * 测试用嵌套预制体展开：把宿主 prefab JSON 里的嵌套实例壳（`_prefab` → `PrefabInfo.asset.__uuid__`）
 * 换成源 prefab 的内容，并把实例 `propertyOverrides` / 根 `targetOverrides` 落到展开后的对象上。
 *
 * 约定：
 *  - 只往数组末尾追加对象、保留旧下标，所有引用仍是 `{ __id__ }`（测试代码按 ref 取值，不掺直接对象）；
 *  - 壳节点原槽位替换为 `{ __type__: 'cc.ExpandedShell' }`，不再被 `cc.Node` 遍历命中；
 *  - `targetOverrides` 对宿主脚本字段的赋值写成 `{ __id__: 目标下标 }`（引擎里是直接对象引用）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

type Raw = Record<string, any>;

export interface ExpandOptions {
    /** 只展开这些 uuid 的嵌套实例；不传则全部展开 */
    only?: readonly string[];
    /** prefab 根目录，默认 `assets` */
    assetsRoot?: string;
}

let metaIndex: Map<string, string> | null = null;

function buildMetaIndex(assetsRoot: string): Map<string, string> {
    const index = new Map<string, string>();
    const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'library' || name === 'temp' || name === 'build') continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) {
                walk(full);
                continue;
            }
            if (!name.endsWith('.prefab.meta')) continue;
            const meta = JSON.parse(readFileSync(full, 'utf8')) as { uuid?: string };
            const prefabPath = full.slice(0, -'.meta'.length).replace(/\\/g, '/');
            if (meta.uuid) index.set(meta.uuid, prefabPath);
        }
    };
    walk(assetsRoot);
    return index;
}

function prefabPathByUuid(uuid: string, assetsRoot: string): string {
    if (!metaIndex) metaIndex = buildMetaIndex(assetsRoot);
    const path = metaIndex.get(uuid);
    if (!path) throw new Error(`prefab-expand: 找不到 uuid=${uuid} 对应的 .prefab`);
    return path;
}

export function prefabUuidOf(prefabPath: string): string {
    return (JSON.parse(readFileSync(`${prefabPath}.meta`, 'utf8')) as { uuid: string }).uuid;
}

function findShellIndex(objects: Raw[], only: ReadonlySet<string> | null): number {
    for (let index = 0; index < objects.length; index += 1) {
        const node = objects[index];
        if (!node || node.__type__ !== 'cc.Node' || !node._prefab) continue;
        const info = objects[node._prefab.__id__];
        if (!info || info.__type__ !== 'cc.PrefabInfo' || !info.instance || !info.asset?.__uuid__) continue;
        const instance = objects[info.instance.__id__];
        if (!instance || instance.__type__ !== 'cc.PrefabInstance') continue;
        if (only && !only.has(info.asset.__uuid__)) continue;
        return index;
    }
    return -1;
}

function indexByFileId(objects: Raw[], from: number, to: number): Map<string, Raw> {
    const map = new Map<string, Raw>();
    for (let index = from; index < to; index += 1) {
        const item = objects[index];
        const ref = item && (item._prefab ?? item.__prefab);
        if (!ref || typeof ref.__id__ !== 'number') continue;
        const info = objects[ref.__id__];
        if (info?.fileId) map.set(info.fileId, item);
    }
    return map;
}

function expandShell(objects: Raw[], shellIdx: number, assetsRoot: string): void {
    const shell = objects[shellIdx];
    const shellInfo = objects[shell._prefab.__id__];
    const uuid = shellInfo.asset.__uuid__ as string;
    const source = JSON.parse(readFileSync(prefabPathByUuid(uuid, assetsRoot), 'utf8')) as Raw[];
    const base = objects.length;
    const remap = (value: any): any => {
        if (Array.isArray(value)) return value.map(remap);
        if (value && typeof value === 'object') {
            if (typeof value.__id__ === 'number' && !('__type__' in value)) {
                return { __id__: value.__id__ === 0 ? 0 : base + value.__id__ - 1 };
            }
            const out: Raw = {};
            for (const [key, inner] of Object.entries(value)) out[key] = remap(inner);
            return out;
        }
        return value;
    };
    for (let index = 1; index < source.length; index += 1) objects.push(remap(source[index]));

    const sourceRootOld = source[0].data.__id__ as number;
    const newRoot = base + sourceRootOld - 1;
    const byFileId = indexByFileId(objects, base, objects.length);
    const instance = objects[shellInfo.instance.__id__];
    for (const ref of instance.propertyOverrides ?? []) {
        const override = objects[ref.__id__];
        const localID = objects[override.targetInfo.__id__].localID as string[];
        let target = byFileId.get(localID[0]);
        if (!target) throw new Error(`prefab-expand: 覆写目标 ${localID[0]} 不存在于 ${uuid}`);
        for (const key of override.propertyPath.slice(0, -1)) target = target[key];
        target[override.propertyPath[override.propertyPath.length - 1]] = structuredClone(override.value);
    }

    const parentId = shell._parent?.__id__;
    if (typeof parentId === 'number') {
        const parent = objects[parentId];
        parent._children = (parent._children ?? []).map((childRef: Raw) =>
            childRef.__id__ === shellIdx ? { __id__: newRoot } : childRef);
        objects[newRoot]._parent = { __id__: parentId };
    }
    const rootNode = objects[objects[0].data.__id__];
    const rootInfo = objects[rootNode._prefab.__id__];
    if (Array.isArray(rootInfo.nestedPrefabInstanceRoots)) {
        rootInfo.nestedPrefabInstanceRoots = rootInfo.nestedPrefabInstanceRoots.map((rootRef: Raw) =>
            rootRef.__id__ === shellIdx ? { __id__: newRoot } : rootRef);
    }
    for (const ref of rootInfo.targetOverrides ?? []) {
        const row = objects[ref.__id__];
        if (!row?.target) continue;
        if (row.target.__id__ === shellIdx) row.target = { __id__: newRoot };
        if (row.target.__id__ !== newRoot || row.sourceInfo || !Array.isArray(row.propertyPath)) continue;
        const owner = objects[row.source.__id__];
        const localID = objects[row.targetInfo.__id__].localID as string[];
        const target = byFileId.get(localID[localID.length - 1]);
        if (!target) continue;
        const targetIndex = objects.indexOf(target);
        const path: string[] = row.propertyPath;
        let cursor: any = owner;
        for (const key of path.slice(0, -1)) cursor = cursor[key];
        cursor[path[path.length - 1]] = { __id__: targetIndex };
    }
    objects[shellIdx] = { __type__: 'cc.ExpandedShell', _name: shellInfo.asset.__name__ ?? uuid };
}

export function expandNestedPrefabs(objects: Raw[], options: ExpandOptions = {}): Raw[] {
    const only = options.only ? new Set(options.only) : null;
    const assetsRoot = options.assetsRoot ?? 'assets';
    for (let guard = 0; guard < 64; guard += 1) {
        const shellIdx = findShellIndex(objects, only);
        if (shellIdx < 0) break;
        expandShell(objects, shellIdx, assetsRoot);
    }
    return objects;
}

export function readExpandedPrefab(path: string, options: ExpandOptions = {}): Raw[] {
    const objects = JSON.parse(readFileSync(path, 'utf8')) as Raw[];
    return expandNestedPrefabs(objects, options);
}