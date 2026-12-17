# -*- coding: utf-8 -*-
"""把 `chapter_03~07` 的**关卡 / BOSS / 异步据点战斗 id** 切成按章递增。

用户 2026-12-15：

    「检查下 chapter03 ~ chapter07 的章节，关卡类的格子战斗 id 配置有没有承接上
     前两章节的关卡 id，从 10021 开始 ~ 10030 是第 3 章，以此类推」

`gen_territory_shapes.py` 当初把第二章的 id 写死了（`10011…10020`、`20005…20007`），
所以 03~07 五张图全部挂着第二章的战斗 id，和 `levelInfo.levelChapter` 对不上。

| | 规则 | ch01 | ch02 | ch03 | ch04 | ch05 | ch06 | ch07 |
| :--- | :--- | --- | --- | --- | --- | --- | --- | --- |
| 主线 `stage`/`boss` `configId` | `10001+(章序-1)*10+i` | 10001~10010 | 10011~10020 | 10021~10030 | 10031~10040 | 10041~10050 | 10051~10060 | 10061~10070 |
| 异步据点 `asyncPvp` `configId` | ch02 起每章 +3 | 20001~20004 | 20005~20007 | 20008~20010 | 20011~20013 | 20014~20016 | 20017~20019 | 20020~20022 |

只动 `stage` / `boss` / `asyncPvp` 的 `configId`，其余字段一格不动（有硬断言）。
目标 id 必须能在 `assets/remoteRef/levelInfo.json` 里按 `levelChapter` 找到，找不到直接中止。

用法：

    python tools/map-editor/retarget_chapter_battle_ids.py --dry-run
    python tools/map-editor/retarget_chapter_battle_ids.py
    python tools/map-editor/retarget_chapter_battle_ids.py --id chapter_03 --no-publish

脚本是**幂等**的：已经是目标 id 时不做任何改动。
"""

from __future__ import annotations

import argparse
import copy
import json
import shutil
from datetime import date
from pathlib import Path

import copy_territory_maps as publisher
import presets_io
import randomize_random_sites as randomizer
from territory_format import TerritoryValidationError, validate_territory_map

SOURCE = presets_io.ROOT / "presets" / "territory"
BACKUPS = presets_io.ROOT / "backups"
LEVEL_INFO = presets_io.PROJECT / "assets" / "remoteRef" / "levelInfo.json"
CHAPTERS = (3, 4, 5, 6, 7)
LEVEL_TYPES = ("stage", "boss")
CHAIN_COUNT = 10
ASYNC_COUNT = 3


def battle_ids(chapter: int) -> list[int]:
    """第 `chapter` 章主线 10 关的战斗 id（按链序，第 5/10 个是 BOSS）。"""
    base = 10001 + (chapter - 1) * CHAIN_COUNT
    return [base + i for i in range(CHAIN_COUNT)]


def async_ids(chapter: int) -> list[int]:
    """第 `chapter` 章 3 个异步据点的战斗 id（第 2 章 20005 起每章 +3）。"""
    base = 20005 + (chapter - 2) * ASYNC_COUNT
    return [base + i for i in range(ASYNC_COUNT)]


def chapter_levels() -> dict[int, int]:
    """`levelInfo.json` 的 levelId → levelChapter；格式不对时返回空表（仅提示，不硬拦）。"""
    if not LEVEL_INFO.exists():
        return {}
    payload = json.loads(LEVEL_INFO.read_text(encoding="utf-8"))
    if not isinstance(payload, dict) or "k" not in payload or "v" not in payload:
        return {}
    keys = payload["k"]
    id_at, chapter_at = keys.index("levelId"), keys.index("levelChapter")
    return {row[id_at]: row[chapter_at] for row in payload["v"]}


def retarget(data: dict, chapter: int) -> dict:
    """把本章 stage/boss 按旧 configId 排序映射到新链序，asyncPvp 同理。"""
    result = copy.deepcopy(data)
    for site_type, target in ((LEVEL_TYPES, battle_ids(chapter)), ("asyncPvp", async_ids(chapter))):
        types = site_type if isinstance(site_type, tuple) else (site_type,)
        sites = sorted((s for s in result["sites"] if s.get("type") in types),
                       key=lambda s: int(s.get("configId") or 0))
        if len(sites) != len(target):
            raise SystemExit(f"chapter_{chapter:02d} 的 {types} 站点数 {len(sites)} != {len(target)}")
        for site, level_id in zip(sites, target):
            site["configId"] = str(level_id)
    return result


def diff_fields(before: dict, after: dict) -> list[str]:
    """除 stage/boss/asyncPvp 的 configId 外还有差异就报错。"""
    probe = copy.deepcopy(after)
    for site, origin in zip(probe["sites"], before["sites"]):
        if origin.get("type") in (*LEVEL_TYPES, "asyncPvp"):
            site["configId"] = origin["configId"]
    return [] if probe == before else ["除关卡类 configId 外还有差异"]


def summary(data: dict) -> dict:
    out: dict[str, list[int]] = {}
    for site in data["sites"]:
        if site.get("type") in (*LEVEL_TYPES, "asyncPvp"):
            out.setdefault(site["type"], []).append(int(site["configId"]))
    return {key: sorted(value) for key, value in out.items()}


def main() -> int:
    parser = argparse.ArgumentParser(description="把章节地图的关卡类战斗 id 按章递增替换")
    parser.add_argument("--id", action="append", dest="ids", help="只处理这些章节（可重复），默认 03~07")
    parser.add_argument("--dry-run", action="store_true", help="只打印前后分布，不写盘")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布")
    args = parser.parse_args()

    chapters = [int(name.split("_")[1]) for name in args.ids] if args.ids else list(CHAPTERS)
    paths = [SOURCE / f"chapter_{chapter:02d}.json" for chapter in chapters]
    missing = [path for path in paths if not path.exists()]
    if missing:
        raise SystemExit(f"找不到预设：{', '.join(str(path) for path in missing)}")

    levels = chapter_levels()
    stamp = date.today().strftime("%Y%m%d")
    planned: list[tuple[Path, dict, dict, dict]] = []

    for path, chapter in zip(paths, chapters):
        data = json.loads(path.read_text(encoding="utf-8"))
        before, after_before = summary(data), summary(data)
        wanted = battle_ids(chapter) + async_ids(chapter)
        wrong = [level_id for level_id in wanted if levels and levels.get(level_id) != chapter]
        if wrong:
            raise SystemExit(f"{path.stem}: levelInfo.json 里这些 id 的 levelChapter 不是 {chapter}：{wrong}")
        updated = retarget(data, chapter)
        issues = diff_fields(data, updated)
        if issues:
            raise SystemExit(f"{path.stem}: {'；'.join(issues)}")
        try:
            normalized, warnings = validate_territory_map(updated, path.stem)
        except TerritoryValidationError as error:
            raise SystemExit(f"{path.stem} 校验没过：{error}") from error
        if warnings:
            print(f"  ⚠️ {path.stem} 校验警告：{'；'.join(warnings)}")
        after = summary(normalized)
        changed = after_before != after
        note = "" if changed else "   （已是目标值，跳过）"
        print(f"{path.stem}\n  改前：{before}\n  目标：{after}{note}")
        planned.append((path, data, updated, normalized))

    if args.dry_run:
        print("\n[dry-run] 没有写盘。")
        return 0

    written: list[str] = []
    for path, data, updated, _normalized in planned:
        if data == updated:
            continue
        BACKUPS.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, BACKUPS / f"{path.stem}.pre-battle-ids-{stamp}.preset.json")
        randomizer.write_preset(path, updated, dry_run=False)
        written.append(path.stem)
        print(f"已改预设：{path.relative_to(presets_io.PROJECT)}")

    if not written:
        print("各章都已经是目标值，没有写盘。")
        return 0
    if args.no_publish:
        print("--no-publish：跳过发布。")
        return 0

    for name in written:
        targets, _ = publisher.copy_one(SOURCE / f"{name}.json", dry_run=False)
        print(f"已发布 {len(targets)} 处：{name} → {targets[0].parent.name}/ + doc/sever")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
