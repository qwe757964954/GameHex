#!/usr/bin/env python3
"""维护 P0 资源复用白名单 `tools/verify/asset-reuse-allowlist.json`。

用法：
    python tools/verify/update_asset_reuse_allowlist.py            # 重新扫描并预览差异（dry-run）
    python tools/verify/update_asset_reuse_allowlist.py --apply    # 写入白名单

行为：
  - 默认先运行 tools/verify/audit_asset_reuse.py 刷新 tmp/asset-reuse-report.json（--no-refresh 跳过）。
  - 保留仍存在条目的人工 reason；移除已消失的过期条目（清理重复资源后直接重跑即可）。
  - 同一 hash 的旧重复组删除部分副本后缩小为子集时，继承旧 reason，不误标为待评审。
  - 新增重复组 / 反向引用会以明确的「待评审」原因登记，并打印出来，提示复核原因后再提交。
  - reverseRefs 条目带 sourceKind（prefab / scene / anim / mtl / effect），prefab 字段保存来源资源路径（兼容旧 schema）。
"""
import argparse
import datetime
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCANNER = os.path.join(ROOT, "tools", "verify", "audit_asset_reuse.py")
ALLOWLIST = os.path.join(ROOT, "tools", "verify", "asset-reuse-allowlist.json")
REPORT = os.path.join(ROOT, "tmp", "asset-reuse-report.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", default=REPORT)
    parser.add_argument("--allowlist", default=ALLOWLIST)
    parser.add_argument("--reviewed-at", default=datetime.date.today().isoformat())
    parser.add_argument("--no-refresh", action="store_true", help="不重新运行扫描器，直接使用现有 report")
    parser.add_argument("--apply", action="store_true", help="写回白名单（默认只预览差异）")
    parser.add_argument("--new-duplicate-reason", default="待评审：新发现重复组，请复核后补充原因")
    parser.add_argument("--new-reverse-reason", default="待评审：新发现跨分包反向引用，请确认迁移或登记原因")
    args = parser.parse_args()

    report_path = args.report if os.path.isabs(args.report) else os.path.join(ROOT, args.report)
    allow_path = args.allowlist if os.path.isabs(args.allowlist) else os.path.join(ROOT, args.allowlist)

    if not args.no_refresh:
        subprocess.run([sys.executable, SCANNER, "--report", report_path], cwd=ROOT, check=True,
                       stdout=subprocess.DEVNULL)

    with open(report_path, encoding="utf-8") as fh:
        report = json.load(fh)
    old = {"version": 1, "ignoredExtensions": [".pac"], "duplicates": [], "reverseRefs": []}
    if os.path.exists(allow_path):
        with open(allow_path, encoding="utf-8") as fh:
            old = json.load(fh)

    old_dups = {}
    for item in old.get("duplicates", []):
        old_dups[(item["hash"], tuple(sorted(item["paths"])))] = item
    old_revs = {(item["prefab"], item["target"]): item for item in old.get("reverseRefs", [])}

    def inherited_reason(group_hash, paths):
        """同 hash 的旧重复组在删除部分副本后缩小时，沿用旧 reason（避免误标待评审）。"""
        path_set = set(paths)
        candidates = [item for (hash_, _), item in old_dups.items()
                      if hash_ == group_hash and path_set < set(item["paths"])]
        if not candidates:
            return None
        candidates.sort(key=lambda item: len(item["paths"]))
        return candidates[0].get("reason")

    new_dups = []
    added_dups, removed_dups, kept_dups = [], [], []
    for group in report["duplicates"]["groups"]:
        key = (group["hash"], tuple(sorted(group["paths"])))
        prev = old_dups.get(key)
        if prev:
            reason = prev.get("reason", args.new_duplicate_reason)
            kept_dups.append(key)
        else:
            reason = inherited_reason(group["hash"], group["paths"]) or args.new_duplicate_reason
            if reason == args.new_duplicate_reason:
                added_dups.append(key)
            else:
                kept_dups.append(key)
        new_dups.append({"hash": group["hash"], "paths": sorted(group["paths"]), "reason": reason})
    for key in old_dups:
        if key not in set(kept_dups):
            removed_dups.append(key)
    new_dups.sort(key=lambda x: x["paths"])

    new_revs = []
    added_revs, removed_revs = [], []
    current_rev_keys = set()
    for item in report["crossBundleRefs"]:
        key = (item["prefab"], item["target"])
        current_rev_keys.add(key)
        prev = old_revs.get(key)
        if prev:
            reason = prev.get("reason", args.new_reverse_reason)
        else:
            reason = args.new_reverse_reason
            added_revs.append(key)
        new_revs.append({"prefab": item["prefab"], "target": item["target"],
                         "sourceKind": item.get("sourceKind", "prefab"), "reason": reason})
    for key in old_revs:
        if key not in current_rev_keys:
            removed_revs.append(key)
    new_revs.sort(key=lambda x: (x["prefab"], x["target"]))

    result = {
        "version": old.get("version", 1),
        "reviewedAt": args.reviewed_at,
        "ignoredExtensions": old.get("ignoredExtensions", [".pac"]),
        "duplicates": new_dups,
        "reverseRefs": new_revs,
    }

    print(json.dumps({
        "duplicates": len(new_dups), "duplicatesAdded": len(added_dups), "duplicatesRemoved": len(removed_dups),
        "reverseRefs": len(new_revs), "reverseRefsAdded": len(added_revs), "reverseRefsRemoved": len(removed_revs),
    }, ensure_ascii=False))
    for key in added_dups:
        print("  NEW duplicate:", key[0], " | ".join(key[1]))
    for key in removed_dups:
        print("  DROP duplicate:", key[0], " | ".join(key[1]))
    for key in added_revs:
        print("  NEW reverse:", key[0], "->", key[1])
    for key in removed_revs:
        print("  DROP reverse:", key[0], "->", key[1])

    if not args.apply:
        print("dry-run; pass --apply to write allowlist")
        return 0
    with open(allow_path, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"written: {os.path.relpath(allow_path, ROOT).replace(os.sep, '/')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())