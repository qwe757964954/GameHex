# -*- coding: utf-8 -*-
"""把 `chapter_02~07` 的 BOSS 关卡地块整理成「一整朵花」，让 BOSS 建筑压在自己的格子上。

## 为什么需要它

`build.json` 里 `69003`（BOSS 关 `territory_boss_v1`）的 `buildSize = 2`，站点建筑按
`TerritoryStationView.BUILDING_VISIBLE_WIDTH = 84` 归一可见宽 ⇒ BOSS 图在**视图像素**
里画成 **168 × 140**（trim 174×145 × 84/174 × 2）。

领地蜂窝的视图像素口径是列距 92.25 / 行距 90 / 格面 123×90（`core/hex/HexGridLayout`），
一格只有 123 宽 —— 168 宽的 BOSS 图**必然**溢出到左右邻居，140 高也溢出到上下邻居。
实测「被这张图盖住的格子」恒为 **7 格 = 锚点 + 6 邻居（半径 1 的花朵）**，且这 7 格
**100% 覆盖**整张图（矩形四角落在斜邻居的格面上）。

所以判据只有一条：**BOSS 站点的 `footprint` 必须是锚点周围那 7 格**。
之前 `chapter_02~07` 的 BOSS footprint 是 5~10 格的横条 / 斜条（按美术轮廓手摆的），
普遍缺 1~4 格 ⇒ 建筑压在固定资源格、随机格、巡逻宝箱格、甚至别的关卡格上
（用户 2026-12-08 截图圈出来的就是这一处）。

## 口径（用户 2026-12-08）

> 「调整 chapter02~07 的地图上的 boss 关卡地块，使得 boss 建筑都压在自己相关的地块上，
>  不要遮挡到其他类型的地块，**优先考虑可以插入更多的 boss 地块**，
>  需要连接的地方使用一些随机格过渡，**整体扩图的形式**」

- **优先扩 BOSS 格**，不缩建筑：footprint 由 5~6 格长到 7 格（花朵本身就是建筑的真实占地）；
- 被花朵吃掉的其它内容**往外挪一格**（固定资源 / 巡逻宝箱单格 / 关卡格），挪到「贴着原来的
  前置关系、贴着现有内容」的空格，不做孤立飞地；
- 挪完空出来的旧 BOSS 格**改成随机格**当过渡，既不破形状也不留空洞（「随机格过渡」）；
- 只有在**吃掉关卡格**时才动锚点（`chapter_04` boss_2 挪 2 格、`chapter_06` boss_2 挪 1 格），
  其余 10 个 BOSS 锚点一格不动 —— 锚点一动，整片 BOSS 区就跟着跑，没必要。

## 用法

    python tools/map-editor/fix_boss_flowers.py --check            # 只体检，打印溢出格
    python tools/map-editor/fix_boss_flowers.py --dry-run          # 打印改法，不落盘
    python tools/map-editor/fix_boss_flowers.py                    # 改预设 + 发布 2 处
    python tools/map-editor/fix_boss_flowers.py --id chapter_04 --no-publish
    python tools/map-editor/fix_boss_flowers.py --preview tmp/boss-preview

⚠️ 幂等：花朵已经是 7 格、零冲突时整章跳过（重跑等于没跑）。
⚠️ 改完**必须**再看一眼 `--check`：判据是「建筑矩形被 footprint 100% 覆盖」+「非 footprint
格的格面被压住的面积 ≤ 2%」，两个数都直接来自上面那套视图像素几何，不看数据自证。
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import copy_territory_maps as publisher
import presets_io
from territory_format import TerritoryValidationError, validate_territory_map

# ── 视图像素几何（与 `core/hex/HexGridLayout` 逐位一致，别改成 36/42 那套逻辑网格）──
COL_STEP = 92.25
ROW_STEP = 90.0
PHASE = ROW_STEP / 4
FACE_W = 123.0
FACE_H = 90.0
CONTENT_LIFT = 12.5

# ── 建筑口径（与 `TerritoryStationView` 同源）──
BUILDING_VISIBLE_WIDTH = 84.0
BOSS_BUILD_ID = 69003
BUILD_TABLE = presets_io.PROJECT / "assets" / "remoteRef" / "build.json"
SPRITE_META = presets_io.PROJECT / "assets" / "resources" / "image" / "territory" / "buildings"

DEFAULT_IDS = ("chapter_02", "chapter_03", "chapter_04", "chapter_05", "chapter_06", "chapter_07")
TOLERANCE_UNCOVERED = 0.005     # 建筑矩形允许 0.5% 没被 footprint 盖住（斜边取样误差）
TOLERANCE_SPILL = 0.02          # 非 footprint 格的格面被压住的面积上限

# 锚点搬家代价：一格 200 分。只为「吃掉关卡格 / 异步据点格 / 自己的门」才值得搬。
MOVE_PENALTY = 200
CONFLICT_WEIGHT = {
    "stage": 1000,
    "asyncPvp": 500,
    "patrolChest": 100,
    "fixedResource": 30,
    "bonus": 30,
    "random": 3,
    "boss": 0,
}
# 自己的前置格（门）被吃掉 ⇒ 按 150 计：宁可把锚点挪一格，也别把门甩到别处去。
DOOR_WEIGHT = 150


# ── 几何 ────────────────────────────────────────────────────────────────────

def cell_center(cell: int, rows: int, columns: int) -> tuple[float, float]:
    row, column = divmod(cell, columns)
    x = (column - (columns - 1) / 2) * COL_STEP
    y = ((rows - 1) / 2 - row) * ROW_STEP + (-PHASE if column % 2 == 0 else PHASE)
    return x, y


def hex_face(cx: float, cy: float) -> list[tuple[float, float]]:
    hw, hh = FACE_W / 2, FACE_H / 2
    return [(cx - hw, cy), (cx - hw / 2, cy + hh), (cx + hw / 2, cy + hh),
            (cx + hw, cy), (cx + hw / 2, cy - hh), (cx - hw / 2, cy - hh)]


def neighbors(cell: int, rows: int, columns: int) -> list[int]:
    """与 `hexGridNeighborIds` 同一套 offset（偶列斜邻居在下一行）。"""
    row, column = divmod(cell, columns)
    offsets = ([[-1, 0], [1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]] if column % 2
               else [[-1, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1]])
    out = []
    for dr, dc in offsets:
        r, c = row + dr, column + dc
        if 0 <= r < rows and 0 <= c < columns:
            out.append(r * columns + c)
    return out


def flower(anchor: int, rows: int, columns: int) -> set[int]:
    return {anchor, *neighbors(anchor, rows, columns)}


def hex_distance(a: int, b: int, columns: int) -> float:
    ra, ca = divmod(a, columns)
    rb, cb = divmod(b, columns)
    dq = cb - ca
    dr = (rb - (cb + (cb & 1)) / 2) - (ra - (ca + (ca & 1)) / 2)
    return (abs(dq) + abs(dr) + abs(dq + dr)) / 2


def point_in_poly(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > py) != (y2 > py):
            if px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
                inside = not inside
    return inside


def _bbox_of(poly: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


def covered_fraction(poly: list[tuple[float, float]], rect: tuple[float, float, float, float]) -> float:
    """格面被矩形压住的比例（矩形 = 建筑可见区，`(x0, y0, x1, y1)`）。"""
    x0, y0, x1, y1 = _bbox_of(poly)
    step = 1.0
    total = hit = 0
    y = y0
    while y <= y1:
        x = x0
        while x <= x1:
            if point_in_poly(x, y, poly):
                total += 1
                if rect[0] <= x <= rect[2] and rect[1] <= y <= rect[3]:
                    hit += 1
            x += step
        y += step
    return hit / total if total else 0.0


def art_rect(cell: int, rows: int, columns: int, size: tuple[float, float]) -> tuple[float, float, float, float]:
    """建筑可见矩形的包围盒（格心 + `HEX_GRID_CONTENT_LIFT`，锚点居中）。"""
    cx, cy = cell_center(cell, rows, columns)
    cy += CONTENT_LIFT
    hw, hh = size[0] / 2, size[1] / 2
    return cx - hw, cy - hh, cx + hw, cy + hh


def rect_coverage(rect: tuple[float, float, float, float], cells: set[int],
                  rows: int, columns: int) -> float:
    """矩形被这些格子的格面盖住的比例（密集取样）。"""
    polys = [hex_face(*cell_center(c, rows, columns)) for c in cells]
    x0, y0, x1, y1 = rect
    step = 1.0
    total = hit = 0
    y = y0
    while y <= y1:
        x = x0
        while x <= x1:
            total += 1
            for poly in polys:
                if point_in_poly(x, y, poly):
                    hit += 1
                    break
            x += step
        y += step
    return hit / total if total else 0.0


def boss_sprite() -> dict:
    """BOSS 图的 trim 框 + `buildSize`（`build.json` 与 sprite meta 同源读，别在脚本里写死 2）。"""
    raw = json.loads(BUILD_TABLE.read_text(encoding="utf-8"))
    index = {name: offset for offset, name in enumerate(raw["k"])}
    build_size = 1.0
    for row in raw["v"]:
        if int(row[index["buildId"]]) == BOSS_BUILD_ID:
            build_size = float(row[index["buildSize"]] or 1)
            break
    meta = json.loads((SPRITE_META / "territory_boss_v1.png.meta").read_text(encoding="utf-8"))
    for sub in meta["subMetas"].values():
        user = sub.get("userData") or {}
        if "width" in user and "height" in user:
            width, height = float(user["width"]), float(user["height"])
            scale = BUILDING_VISIBLE_WIDTH / width * build_size
            return {"trim": (user.get("trimX", 0), user.get("trimY", 0), user["width"], user["height"]),
                    "size": (width * scale, height * scale)}
    raise SystemExit("读不到 territory_boss_v1 的 sprite 帧尺寸")


def boss_art_size() -> tuple[float, float]:
    """BOSS 图在视图像素里的可见尺寸（`buildSize` 已乘进去）。"""
    return boss_sprite()["size"]


# ── 数据 ────────────────────────────────────────────────────────────────────

def load_map(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def occupancy(data: dict) -> dict[int, dict]:
    out: dict[int, dict] = {}
    for site in data["sites"]:
        for cell in site.get("footprint") or [site["cellId"]]:
            out[cell] = site
    return out


def check_map(data: dict, art: tuple[float, float]) -> list[str]:
    """体检：BOSS 建筑矩形与 footprint 的对账。返回问题清单（空 = 合格）。"""
    rows, columns = data["rows"], data["columns"]
    owner = occupancy(data)
    issues: list[str] = []
    for site in data["sites"]:
        if site["type"] != "boss":
            continue
        cells = set(site["footprint"])
        rect = art_rect(site["cellId"], rows, columns, art)
        uncovered = 1.0 - rect_coverage(rect, cells, rows, columns)
        if uncovered > TOLERANCE_UNCOVERED:
            issues.append(f"{site['id']} 建筑有 {uncovered * 100:.1f}% 露在 footprint 外")
        spills = []
        for cell, other in owner.items():
            if other["id"] == site["id"] or cell in cells:
                continue
            share = covered_fraction(hex_face(*cell_center(cell, rows, columns)), rect)
            if share > TOLERANCE_SPILL:
                spills.append(f"{cell}({other['type']}:{other['id']} {share * 100:.0f}%)")
        if spills:
            issues.append(f"{site['id']} 压到别的格子：" + ", ".join(sorted(spills)))
    return issues


class Unplaceable(Exception):
    """某个 BOSS 花朵里的内容无处可挪 ⇒ 换一个锚点再试。"""


def _rank_anchors(data: dict, site: dict, owner: dict[int, dict], candidates: set[int],
                  door_cells: set[int]) -> list[tuple[float, float, int]]:
    """按代价给锚点排序（代价小 = 吃掉的东西便宜 / 锚点挪得近）。"""
    rows, columns = data["rows"], data["columns"]
    current = site["cellId"]
    required = set(site["unlock"]["requiredCells"])
    start = data["startCellId"]
    pool = {current}
    for cell in site["footprint"]:
        pool.add(cell)
        pool.update(neighbors(cell, rows, columns))
    scored: list[tuple[float, float, int]] = []
    for anchor in sorted(pool):
        if anchor == start or hex_distance(anchor, current, columns) > 2:
            continue
        fl = flower(anchor, rows, columns)
        if fl & required:
            continue
        cost = MOVE_PENALTY * hex_distance(anchor, current, columns)
        for cell in fl:
            other = owner.get(cell)
            if other is None:
                cost += CONFLICT_WEIGHT["random"] if cell in candidates else 0
            elif other["id"] != site["id"]:
                if cell in door_cells and other["type"] == "fixedResource":
                    cost += DOOR_WEIGHT
                else:
                    cost += CONFLICT_WEIGHT.get(other["type"], 50)
        scored.append((cost, hex_distance(anchor, current, columns), anchor))
    scored.sort()
    return scored


def _resolve_boss(data: dict, site: dict, anchor: int, ctx: dict) -> None:
    """把某个 BOSS 的花朵腾出来：丢掉随机候选格、把别家内容挪到空位；腾不掉就抛 `Unplaceable`。"""
    rows, columns = data["rows"], data["columns"]
    owner, candidates = ctx["owner"], ctx["candidates"]
    fl = flower(anchor, rows, columns)
    # 旧 footprint 里让出来的格 = 首选落点（贴着花朵、不动形状），剩下的才往外扩。
    for cell in site["footprint"]:
        if cell not in fl and cell != data["startCellId"]:
            ctx["available"].add(cell)
    for cell in sorted(fl):
        other = owner.get(cell)
        if other is None:
            if cell in candidates:
                candidates.discard(cell)
                ctx["dropped"].append(cell)
            continue
        if other["id"] == site["id"]:
            continue
        move = _plan_relocation(data, other, cell, ctx)
        if move is None:
            raise Unplaceable(f"{site['id']} 的 {cell} 上 {other['id']} 挪不掉")
        ctx["moves"].append(move)
        owner.pop(cell, None)
        for new_cell in move["to"]:
            owner[new_cell] = other
            ctx["available"].discard(new_cell)
    ctx["protected"] |= fl


def boss_plan(data: dict, art: tuple[float, float]) -> dict:
    """算出本章的改法：每个 BOSS 的新锚点 / 新 footprint / 要挪走的内容 / 新随机格。"""
    owner = occupancy(data)
    candidates = set(data["randomSites"].get("candidateCells", []))
    bosses = [site for site in data["sites"] if site["type"] == "boss"]
    door_cells = {cell for site in bosses for cell in site["unlock"]["requiredCells"]}

    ctx = {"owner": owner, "candidates": candidates, "moves": [], "dropped": [],
           "available": set(), "protected": set()}
    # 先把每个 BOSS 的**首选**花朵都圈成禁区：后面的挪位不会把内容塞进别人的 BOSS 区。
    preferred: dict[str, int] = {}
    for site in bosses:
        ranked = _rank_anchors(data, site, owner, candidates, door_cells)
        if not ranked:
            raise SystemExit(f"{data['id']}: {site['id']} 找不到可用锚点")
        preferred[site["id"]] = ranked[0][2]
        ctx["protected"] |= flower(ranked[0][2], data["rows"], data["columns"])

    anchors: dict[str, int] = {}
    for site in bosses:
        ranked = _rank_anchors(data, site, owner, candidates, door_cells)
        for _, _, anchor in ranked:
            snapshot = (dict(owner), set(candidates), list(ctx["moves"]),
                        list(ctx["dropped"]), set(ctx["available"]), set(ctx["protected"]))
            ctx["protected"] |= flower(anchor, data["rows"], data["columns"])
            try:
                _resolve_boss(data, site, anchor, ctx)
            except Unplaceable:
                (owner, candidates, moves, dropped, available, protected) = snapshot
                ctx.update({"owner": owner, "candidates": candidates, "moves": moves,
                            "dropped": dropped, "available": available, "protected": protected})
                continue
            anchors[site["id"]] = anchor
            break
        else:
            raise SystemExit(f"{data['id']}: {site['id']} 的所有锚点都腾不出花朵，需人工定夺")

    # 没被挪位吃掉的空档 ⇒ 随机格过渡（不留空洞、不破形状）。
    fillers = sorted(ctx["available"])
    ctx["candidates"] |= set(fillers)
    return {
        "anchors": anchors,
        "moves": ctx["moves"],
        "dropped": ctx["dropped"],
        "fillers": fillers,
        "candidates": ctx["candidates"],
    }


def _plan_relocation(data: dict, site: dict, from_cell: int, ctx: dict) -> dict | None:
    """给「被花朵吃掉的那一格」找一个新位置。

    - 单格站点（固定资源 / 巡逻宝箱的一格）整格搬；巡逻格必须贴着**同一片**剩下的格子，
      否则整片断成两块（校验器会报 `must be contiguous`）；
    - 多格站点（关卡 / 异步据点）只搬这一格，且必须贴着本片剩下的格子；
    - 落点优先级：贴着自己的前置格（门要留在关卡边上）> 贴着现有内容（不造飞地）> 近。
    """
    rows, columns = data["rows"], data["columns"]
    owner, candidates = ctx["owner"], ctx["candidates"]
    footprint = list(site.get("footprint") or [site["cellId"]])
    if site["type"] == "patrolChest":
        # 一片巡逻区 = 同一个 `site.id` 的多个单格站点：贴靠对象是「同片其它格」。
        keep = [cell for other in data["sites"] if other is not site and other["id"] == site["id"]
                for cell in (other.get("footprint") or [other["cellId"]])]
    else:
        keep = [cell for cell in footprint if cell != from_cell]

    def is_free(cell: int) -> bool:
        return (0 <= cell < rows * columns and cell != data["startCellId"]
                and cell not in ctx["protected"] and cell not in candidates
                and (cell not in owner or cell in ctx["available"]))

    requirers = [other for other in data["sites"] if from_cell in other["unlock"]["requiredCells"]]
    content = [cell for cell in owner if cell != from_cell] + sorted(candidates)

    best = None
    for cell in range(rows * columns):
        if not is_free(cell):
            continue
        distance = hex_distance(cell, from_cell, columns)
        if keep and not any(hex_distance(cell, anchor, columns) <= 1 for anchor in keep):
            continue
        near_requirer = any(hex_distance(cell, other["cellId"], columns) <= 1 for other in requirers)
        near_content = any(hex_distance(cell, other, columns) <= 1 for other in content)
        score = (0 if near_requirer else 100) + (0 if near_content else 20) + 10 * distance
        key = (score, distance, cell)
        if best is None or key < best[0]:
            best = (key, cell)
    if best is None:
        return None
    return {"site": site["id"], "type": site["type"], "from": from_cell, "to": [best[1]],
            "single": len(footprint) == 1}


def apply_plan(data: dict, plan: dict) -> dict:
    """把改法落到数据上（原地改，返回改动摘要）。"""
    sites = {site["id"]: site for site in data["sites"]}
    changes: list[str] = []

    for move in plan["moves"]:
        site = sites[move["site"]]
        old = move["from"]
        new = move["to"][0]
        if move["single"]:
            site["cellId"] = new
            site["footprint"] = [new]
            # 🔴 `id` / `configId` **不改**：它们是身份（`fixedResource_250` 里的 250 是生成时那格，
            # 不是坐标）。改了会牵动「同章不重号」的解锁序号、也可能与别人的 id 撞车；
            # 挪位只改 `cellId` / `footprint`，与 `TerritoryProgress` 按格存进度同口径。
        else:
            site["footprint"] = sorted([new if cell == old else cell for cell in site["footprint"]])
            if site["cellId"] == old:
                site["cellId"] = new
        for other in data["sites"]:
            required = other["unlock"]["requiredCells"]
            for index, cell in enumerate(required):
                if cell == old:
                    required[index] = new
        changes.append(f"{move['site']}({move['type']}) {old} → {new}")

    for site in data["sites"]:
        if site["type"] != "boss":
            continue
        anchor = plan["anchors"][site["id"]]
        fl = sorted(flower(anchor, data["rows"], data["columns"]))
        if site["cellId"] != anchor:
            old_anchor = site["cellId"]
            changes.append(f"{site['id']} 锚点 {old_anchor} → {anchor}")
            site["cellId"] = anchor
            # 校验器只认**锚点格**（`site_by_cell` 按 cellId 建表）：别的站点原来挂在旧锚点上，
            # 不跟着改就会报「requires cell X, but no fixed site owns it」。
            moved = 0
            for other in data["sites"]:
                required = other["unlock"]["requiredCells"]
                for index, cell in enumerate(required):
                    if cell == old_anchor:
                        required[index] = anchor
                        moved += 1
            if moved:
                changes.append(f"  前置格跟着改 {moved} 处（{old_anchor} → {anchor}）")
        if site["footprint"] != fl:
            changes.append(f"{site['id']} footprint {len(site['footprint'])} → {len(fl)} 格")
            site["footprint"] = fl

    data["randomSites"]["candidateCells"] = sorted(plan["candidates"])
    # 逐格建筑 ID 的 key 必须是候选格（校验器会拦）：并进 BOSS 的格、不再当随机格的要摘掉。
    building_ids = data["randomSites"].get("buildingIds")
    if isinstance(building_ids, dict):
        kept = {cell: value for cell, value in building_ids.items() if int(cell) in plan["candidates"]}
        if len(kept) != len(building_ids):
            changes.append("逐格建筑 ID 摘掉 " + str(sorted(set(building_ids) - set(kept))))
        if kept:
            data["randomSites"]["buildingIds"] = {key: kept[key] for key in sorted(kept, key=int)}
        else:
            data["randomSites"].pop("buildingIds", None)
    if plan["fillers"]:
        changes.append("随机格过渡 +" + str(len(plan["fillers"])) + f"：{sorted(plan['fillers'])}")
    if plan["dropped"]:
        changes.append("随机候选格并进 BOSS：" + str(sorted(plan["dropped"])))
    return {"changes": changes}


# ── 预览（把建筑图真贴上去，肉眼对一遍）────────────────────────────────────

def render_preview(data: dict, art: tuple[float, float], out: Path) -> None:
    """把 BOSS 图**按真实可见尺寸**贴到地块上，肉眼对一遍「压没压到别的格」。

    先在 1:1 视图像素里画（地块图原尺寸 128×126 直接贴、不缩放），最后整图放大 2 倍 ——
    缩放画布再贴原尺寸图会把地块与建筑的比例搞错，预览就失去意义了。
    """
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print("  跳过 PNG 预览：未安装 Pillow")
        return
    rows, columns = data["rows"], data["columns"]
    sprite = boss_sprite()
    trim_x, trim_y, trim_w, trim_h = sprite["trim"]
    tile = Image.open(SPRITE_META.parent.parent / "buildings" / "img_land_02.png").convert("RGBA")
    boss_img = Image.open(SPRITE_META / "territory_boss_v1.png").convert("RGBA")
    boss_img = boss_img.crop((trim_x, trim_y, trim_x + trim_w, trim_y + trim_h))
    owner = occupancy(data)
    candidates = set(data["randomSites"].get("candidateCells", []))
    palette = {
        "stage": (54, 116, 205), "boss": (203, 62, 72), "asyncPvp": (124, 84, 198),
        "fixedResource": (240, 176, 64), "patrolChest": (86, 196, 170), "bonus": (200, 200, 200),
        "random": (120, 200, 120), "empty": (150, 150, 150),
    }
    bosses = [site for site in data["sites"] if site["type"] == "boss"]
    out.mkdir(parents=True, exist_ok=True)
    for site in bosses:
        fl = flower(site["cellId"], rows, columns)
        near = set(fl)
        for cell in fl:
            near.update(neighbors(cell, rows, columns))
        xs, ys = zip(*(cell_center(cell, rows, columns) for cell in near))
        pad = 90
        width = int(max(xs) - min(xs) + pad * 2)
        height = int(max(ys) - min(ys) + pad * 2)
        image = Image.new("RGBA", (width, height), (26, 28, 34, 255))
        draw = ImageDraw.Draw(image)

        def to_px(x: float, y: float) -> tuple[float, float]:
            return (x - min(xs) + pad, max(ys) - y + pad)

        # 绘制顺序与客户端一致：y 小的后画（侧壁被下一格顶面压住）。
        for cell in sorted(near, key=lambda c: -cell_center(c, rows, columns)[1]):
            cx, cy = cell_center(cell, rows, columns)
            px, py = to_px(cx, cy)
            image.alpha_composite(tile, (int(px - tile.width / 2), int(py - tile.height / 2)))
            kind = owner[cell]["type"] if cell in owner else ("random" if cell in candidates else "empty")
            color = palette.get(kind, (150, 150, 150))
            poly = [to_px(*point) for point in hex_face(cx, cy)]
            draw.polygon(poly, fill=(*color, 70), outline=(*color, 200))
            if cell in fl:
                draw.line(poly + [poly[0]], fill=(255, 255, 255, 230), width=2)
        ax, ay = cell_center(site["cellId"], rows, columns)
        ay += CONTENT_LIFT
        px, py = to_px(ax, ay)
        target = (max(1, round(art[0])), max(1, round(art[1])))
        resized = boss_img.resize(target, Image.LANCZOS)
        image.alpha_composite(resized, (int(px - target[0] / 2), int(py - target[1] / 2)))
        draw.text((8, 6), f"{data['id']} {site['id']} {site.get('configId', '')} fp={len(site['footprint'])}",
                  fill=(240, 240, 240, 255))
        image = image.resize((width * 2, height * 2), Image.NEAREST)
        path = out / f"{data['id']}_{site['id']}.png"
        image.save(path)
        print(f"  预览 {path}")


# ── 入口 ────────────────────────────────────────────────────────────────────

def run_one(path: Path, args) -> int:
    data = load_map(path)
    art = boss_art_size()
    print(f"== {data['id']} · {data['name']}")
    if args.check:
        issues = check_map(data, art)
        for issue in issues:
            print(f"  ✗ {issue}")
        print("  体检通过" if not issues else f"  体检不通过：{len(issues)} 条")
        return 0 if not issues else 1
    plan = boss_plan(data, art)
    summary = apply_plan(data, plan)
    if not summary["changes"]:
        print("  无需改动（花朵已经是 7 格且零冲突）")
        return 0
    for line in summary["changes"]:
        print(f"  · {line}")
    try:
        normalized, warnings = validate_territory_map(data, path.stem)
    except TerritoryValidationError as error:
        print("  ✗ 校验失败：")
        for issue in error.issues:
            print(f"    - {issue}")
        return 1
    for warning in warnings:
        print(f"  ⚠ {warning}")
    issues = check_map(normalized, art)
    for issue in issues:
        print(f"  ✗ {issue}")
    if issues:
        return 1
    if args.preview:
        render_preview(normalized, art, Path(args.preview))
    if args.dry_run:
        print("  （dry-run，未落盘）")
        return 0
    payload = json.dumps(normalized, ensure_ascii=False, indent=2) + "\n"
    path.write_text(payload, encoding="utf-8")
    if args.no_publish:
        print(f"  已写预设 {path.name}（--no-publish，未发布）")
        return 0
    targets, warnings = publisher.copy_one(path, False)
    for target in targets:
        print(f"  已发布 {target}")
    for warning in warnings:
        print(f"  ⚠ {warning}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="整理 chapter_02~07 的 BOSS 关卡地块（7 格花朵）")
    parser.add_argument("--id", action="append", dest="ids", help="只处理指定章节（可重复）")
    parser.add_argument("--check", action="store_true", help="只体检，不改数据")
    parser.add_argument("--dry-run", action="store_true", help="打印改法，不落盘")
    parser.add_argument("--no-publish", action="store_true", help="只改预设，不发布")
    parser.add_argument("--preview", metavar="DIR", help="把 BOSS 附近渲染成 PNG（对肉眼）")
    args = parser.parse_args()
    ids = args.ids or list(DEFAULT_IDS)
    status = 0
    for map_id in ids:
        path = publisher.SOURCE / f"{map_id}.json"
        if not path.exists():
            print(f"跳过 {map_id}：预设不存在")
            continue
        status |= run_one(path, args)
    return status


if __name__ == "__main__":
    raise SystemExit(main())
