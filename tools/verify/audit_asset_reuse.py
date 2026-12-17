#!/usr/bin/env python3
"""全工程资源复用只读扫描器（P0 门禁基线工具）。

用法：
    python tools/verify/audit_asset_reuse.py [--report tmp/asset-reuse-report.json]

输出（JSON，默认 tmp/asset-reuse-report.json）：
  - summary：文件 / 字节 / 图片 / prefab 汇总
  - duplicates：字节重复组（排除代码、meta、auto-atlas 空壳 .pac）
  - crossBundleRefs：prefab / scene / anim / material / effect 中跨 bundle 的反向引用（只允许同 bundle、resources 或 script/remoteRef）
  - prefabReuse：嵌套 prefab、共享脚本组件、公共件标记统计
  - unreferencedCandidates：无 uuid 引用且无代码 / 数据词元命中的粗略候选（仅线索，不是删除依据）

只读脚本，不修改 assets。P1.1 之后用于复核与白名单维护。
"""
import argparse
import collections
import datetime
import hashlib
import json
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "assets")
B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
B64_IDX = {c: i for i, c in enumerate(B64)}
SCAN_REF_EXTS = (".prefab", ".scene", ".anim", ".json")
DUP_SKIP_EXTS = (".meta", ".ts", ".js", ".pac", ".md")
IMG_EXTS = (".png", ".jpg", ".jpeg", ".webp")


def rel(p):
    return os.path.relpath(p, ASSETS).replace("\\", "/")


def bundle_of(path):
    if path.startswith("bundles/"):
        return "bundles/" + path.split("/")[1]
    return path.split("/")[0]


def image_size(path):
    """读取 png/jpg 宽高，不依赖 Pillow。"""
    try:
        with open(path, "rb") as fh:
            head = fh.read(32)
            if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
                w, h = struct.unpack(">II", head[16:24])
                return w, h
            if head[:2] == b"\xff\xd8":
                fh.seek(2)
                while True:
                    marker = fh.read(2)
                    if len(marker) < 2 or marker[0] != 0xFF:
                        return 0, 0
                    if marker[1] in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                        seg = fh.read(7)
                        h, w = struct.unpack(">HH", seg[3:7])
                        return w, h
                    if marker[1] in (0xD8, 0xD9):
                        continue
                    ln = struct.unpack(">H", fh.read(2))[0]
                    fh.seek(ln - 2, 1)
    except OSError:
        pass
    return 0, 0


def decompress_uuid(cid):
    if len(cid) == 23 and all(c in B64_IDX for c in cid[5:]):
        out = []
        for i in range(5, 23, 2):
            out.append("%03x" % ((B64_IDX[cid[i]] << 6) | B64_IDX[cid[i + 1]]))
        return (cid[:5] + "".join(out)).lower()
    return None


def norm_uuid(u):
    return (u or "").replace("-", "").lower()


def collect_files():
    files = []
    for dp, _dn, fn in os.walk(ASSETS):
        for f in fn:
            files.append(os.path.join(dp, f))
    return files


def build_meta_index(meta_files):
    uuid_to_asset = {}
    base_uuid_to_asset = {}
    metas = {}
    for mp in meta_files:
        try:
            with open(mp, "r", encoding="utf-8") as fh:
                m = json.load(fh)
        except (OSError, ValueError):
            continue
        ap = mp[:-5]
        u = m.get("uuid")
        if u:
            uuid_to_asset[u] = ap
            base_uuid_to_asset[u] = ap
        metas[ap] = m
    return uuid_to_asset, base_uuid_to_asset, metas


def build_corpus_tokens():
    tokens = set()
    for base in (os.path.join(ASSETS, "script"), os.path.join(ROOT, "tests")):
        if not os.path.isdir(base):
            continue
        for dp, _dn, fn in os.walk(base):
            for f in fn:
                if f.endswith((".ts", ".js", ".json")):
                    try:
                        txt = open(os.path.join(dp, f), encoding="utf-8", errors="ignore").read()
                    except OSError:
                        continue
                    for t in re.findall(r"[A-Za-z0-9_\-\u4e00-\u9fff]+", txt):
                        tokens.add(t)
                    for seg in re.findall(r"[^\s\"'`<>|*?,;:()\[\]{}]+", txt):
                        for part in seg.replace("\\", "/").split("/"):
                            if part:
                                tokens.add(part)
                            if "." in part:
                                tokens.add(part.rsplit(".", 1)[0])
    for r in os.listdir(os.path.join(ASSETS, "remoteRef")) if os.path.isdir(os.path.join(ASSETS, "remoteRef")) else []:
        if r.endswith(".json"):
            try:
                txt = open(os.path.join(ASSETS, "remoteRef", r), encoding="utf-8", errors="ignore").read()
                for t in re.findall(r"[A-Za-z0-9_\-\u4e00-\u9fff]+", txt):
                    tokens.add(t)
            except OSError:
                pass
    return tokens


def scan_refs(asset_files, uuid_to_asset, base_uuid_to_asset):
    uuid_refs = collections.defaultdict(list)
    ref_re = re.compile(r'"__uuid__"\s*:\s*"([0-9a-fA-F\-]+(?:@[0-9a-zA-Z]+)?)"')
    for p in asset_files:
        if os.path.splitext(p)[1].lower() not in SCAN_REF_EXTS:
            continue
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
        except OSError:
            continue
        for m in ref_re.finditer(txt):
            u = m.group(1)
            base = u.split("@")[0]
            if base in base_uuid_to_asset:
                uuid_refs[base].append(rel(p))
                if "@" in u and u in uuid_to_asset:
                    uuid_refs[u].append(rel(p))
    return uuid_refs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", default=os.path.join("tmp", "asset-reuse-report.json"))
    args = parser.parse_args()

    files = collect_files()
    asset_files = [p for p in files if not p.endswith(".meta")]
    meta_files = [p for p in files if p.endswith(".meta")]
    uuid_to_asset, base_uuid_to_asset, metas = build_meta_index(meta_files)
    uuid_refs = scan_refs(asset_files, uuid_to_asset, base_uuid_to_asset)
    tokens = build_corpus_tokens()

    by_kind = collections.Counter()
    by_bundle = collections.defaultdict(lambda: {"files": 0, "bytes": 0})
    for p in asset_files:
        r = rel(p)
        ext = os.path.splitext(p)[1].lower() or "other"
        sz = os.path.getsize(p)
        by_kind[ext] += 1
        b = bundle_of(r)
        by_bundle[b]["files"] += 1
        by_bundle[b]["bytes"] += sz

    # ---- byte duplicates ----
    hashes = collections.defaultdict(list)
    for p in asset_files:
        if os.path.splitext(p)[1].lower() in DUP_SKIP_EXTS:
            continue
        h = hashlib.md5()
        with open(p, "rb") as fh:
            h.update(fh.read())
        hashes[h.hexdigest()].append(p)

    def scope_of(paths):
        if all(p.startswith(("resources/skel/", "bundles/battle/units/faction/")) for p in paths):
            return "spine-sidecar"
        if len(set(os.path.dirname(p) for p in paths)) == 1:
            return "same_dir_frame"
        return "cross_bundle" if len(set(bundle_of(p) for p in paths)) > 1 else "cross_dir_same_bundle"

    dup_groups = []
    by_scope = collections.Counter()
    waste_total = 0
    for h, ps in hashes.items():
        if len(ps) < 2:
            continue
        rps = sorted(rel(p) for p in ps)
        size = os.path.getsize(ps[0])
        waste = size * (len(ps) - 1)
        sc = scope_of(rps)
        waste_total += waste
        by_scope[sc] += waste
        dup_groups.append({"hash": h, "size": size, "wasteBytes": waste, "scope": sc, "paths": rps})
    dup_groups.sort(key=lambda g: (-g["wasteBytes"], g["paths"]))

    # ---- cross-bundle reverse refs (prefab/scene -> asset) ----
    def collect_uuids(node, out):
        if isinstance(node, dict):
            u = node.get("__uuid__")
            if isinstance(u, str):
                out.append(u)
            for k, v in node.items():
                if k != "__uuid__":
                    collect_uuids(v, out)
        elif isinstance(node, list):
            for item in node:
                collect_uuids(item, out)

    reverse_refs = []
    for p in asset_files:
        ext = os.path.splitext(p)[1].lower()
        if ext not in (".prefab", ".scene", ".anim", ".mtl", ".effect"):
            continue
        src = rel(p)
        src_bundle = "root-scene" if ext == ".scene" else bundle_of(src)
        try:
            arr = json.load(open(p, "r", encoding="utf-8"))
        except (OSError, ValueError):
            continue
        uuids = []
        collect_uuids(arr, uuids)
        seen = set()
        for raw_uuid in uuids:
            base = raw_uuid.split("@")[0]
            target = base_uuid_to_asset.get(base)
            if not target:
                continue
            tr = rel(target)
            tb = bundle_of(tr)
            if tb == src_bundle or tb == "resources" or tb in ("script", "remoteRef"):
                continue
            key = (src, tr)
            if key in seen:
                continue
            seen.add(key)
            reverse_refs.append({"prefab": src, "target": tr, "from": src_bundle, "to": tb,
                                 "sourceKind": ext.lstrip(".")})
    reverse_refs.sort(key=lambda x: (x["prefab"], x["target"]))

    # ---- prefab reuse stats ----
    script_by_uuid = {}
    for p in asset_files:
        if p.endswith((".ts", ".js")):
            m = metas.get(p)
            if m and m.get("uuid"):
                script_by_uuid[norm_uuid(m["uuid"])] = os.path.splitext(os.path.basename(p))[0]
    prefab_uuid_to_path = {}
    for ap, m in metas.items():
        if ap.endswith(".prefab") and m.get("uuid"):
            prefab_uuid_to_path[m["uuid"]] = rel(ap)

    sprite_prefabs = collections.defaultdict(set)
    prefab_info = {}
    comp_prefabs = collections.defaultdict(set)
    for p in asset_files:
        if not p.endswith(".prefab"):
            continue
        rp = rel(p)
        try:
            arr = json.load(open(p, "r", encoding="utf-8"))
        except (OSError, ValueError):
            continue
        sprites = set()
        nested = 0
        names = []
        flags = collections.Counter()
        for o in arr:
            if not isinstance(o, dict):
                continue
            t = o.get("__type__", "")
            if t == "cc.Node":
                names.append((o.get("_name") or "").lower())
            elif t == "cc.Sprite":
                sf = o.get("_spriteFrame")
                if isinstance(sf, dict) and sf.get("__uuid__"):
                    sprites.add(sf["__uuid__"].split("@")[0])
            elif t == "cc.PrefabInfo":
                a = o.get("asset")
                if isinstance(a, dict) and a.get("__uuid__") in prefab_uuid_to_path and prefab_uuid_to_path[a["__uuid__"]] != rp:
                    nested += 1
            elif not t.startswith(("cc.", "sp.", "CC")):
                uid = decompress_uuid(t) or norm_uuid(t)
                sp = script_by_uuid.get(uid)
                if sp:
                    comp_prefabs[sp].add(rp)
                    if sp == "PanelHeader":
                        flags["panelHeader"] += 1
                    if sp == "VScrollView":
                        flags["vscroll"] += 1
                    if "Reward" in sp:
                        flags["rewardComp"] += 1
        for u in sprites:
            sprite_prefabs[u].add(rp)
        if any("close" in n for n in names):
            flags["closeNode"] += 1
        if any("titlebg" in n for n in names):
            flags["titleBgNode"] += 1
        if "dim" in names:
            flags["dimNode"] += 1
        if any("reward" in n for n in names):
            flags["rewardNode"] += 1
        if any(n.startswith("tab") for n in names):
            flags["tabNode"] += 1
        if "spine" in names:
            flags["spineNode"] += 1
        prefab_info[rp] = {"sprites": len(sprites), "nested": nested, "flags": dict(flags)}

    shared_sprites = sum(1 for u in sprite_prefabs if len(sprite_prefabs[u]) >= 2)
    single_sprites = sum(1 for u in sprite_prefabs if len(sprite_prefabs[u]) == 1)
    flag_totals = collections.Counter()
    for info in prefab_info.values():
        flag_totals.update(info["flags"])
    shared_comps = {k: len(v) for k, v in comp_prefabs.items() if len(v) >= 2}

    # ---- rough unreferenced candidates ----
    orphan_dirs = collections.Counter()
    orphan_count = 0
    orphan_bytes = 0
    for p in asset_files:
        ext = os.path.splitext(p)[1].lower()
        if ext not in IMG_EXTS:
            continue
        rp = rel(p)
        u = (metas.get(p) or {}).get("uuid")
        if u and u in uuid_refs:
            continue
        stem = os.path.splitext(os.path.basename(rp))[0]
        if len(stem) >= 2 and stem in tokens:
            continue
        orphan_count += 1
        orphan_bytes += os.path.getsize(p)
        orphan_dirs["/".join(rp.split("/")[:4])] += 1

    report = {
        "generatedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "root": ROOT,
        "summary": {
            "assetFiles": len(asset_files),
            "assetBytes": sum(os.path.getsize(p) for p in asset_files),
            "metaFiles": len(meta_files),
            "byKind": dict(by_kind.most_common()),
            "byBundle": dict(sorted(by_bundle.items(), key=lambda kv: -kv[1]["bytes"])),
        },
        "duplicates": {
            "totalGroups": len(dup_groups),
            "totalWastedBytes": waste_total,
            "byScopeBytes": dict(by_scope),
            "groups": dup_groups,
        },
        "crossBundleRefs": reverse_refs,
        "prefabReuse": {
            "prefabs": len(prefab_info),
            "nestedPrefabInstances": sum(v["nested"] for v in prefab_info.values()),
            "prefabsWithNested": sum(1 for v in prefab_info.values() if v["nested"] > 0),
            "uniquePrefabSprites": single_sprites + shared_sprites,
            "sharedSprites": shared_sprites,
            "singlePrefabSprites": single_sprites,
            "scriptComponents": len(comp_prefabs),
            "sharedScriptComponents": len(shared_comps),
            "sharedComponents": dict(sorted(shared_comps.items(), key=lambda kv: -kv[1])),
            "flags": dict(flag_totals),
        },
        "unreferencedCandidates": {
            "note": "粗略候选（uuid + 词元均未命中），不是删除依据；以 tools/verify/audit_image_usage.py 修正后的人工确认清单为准",
            "count": orphan_count,
            "bytes": orphan_bytes,
            "topDirs": dict(orphan_dirs.most_common(20)),
        },
    }
    out = args.report if os.path.isabs(args.report) else os.path.join(ROOT, args.report)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=1)
    summary = {
        "assetFiles": report["summary"]["assetFiles"],
        "assetMB": round(report["summary"]["assetBytes"] / 1048576, 1),
        "duplicateGroups": len(dup_groups),
        "duplicateWasteMB": round(waste_total / 1048576, 2),
        "duplicateByScopeMB": {k: round(v / 1048576, 2) for k, v in by_scope.items()},
        "crossBundleReverseRefs": len(reverse_refs),
        "prefabs": len(prefab_info),
        "singlePrefabSprites": single_sprites,
        "uniquePrefabSprites": single_sprites + shared_sprites,
        "roughUnreferencedImages": orphan_count,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    shown = out
    if os.path.abspath(out).lower().startswith(ROOT.lower() + os.sep):
        shown = os.path.relpath(out, ROOT).replace(os.sep, "/")
    print(f"report written: {shown}")


if __name__ == "__main__":
    sys.exit(main())