"""試験の予定（2026-12-17 組み直し）を data/schedule.json に書き出す。

ホームの「今日の予定」が読む。試験片は data/strength_pieces.json から、日ごとの規則（パネル・試験の種類・DIC・ゲージ）で選ぶ。
記録（Strength_Log）は読まない。実行し直しても、済んだ試験片が過去の予定から消えないようにするため。
試験片一覧が変わったら（export_strength_pieces.py の後で）実行し直す:

    ..\\..\\.venv\\Scripts\\python scripts\\make_schedule.py

設計は docs/superpowers/specs/2026-12-17-test-schedule-design.md
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent.parent
PIECES_FILE = ROOT / "data" / "strength_pieces.json"
SCHEDULE_FILE = ROOT / "data" / "schedule.json"

Piece = dict
Selector = Callable[[Piece], bool]
TESTED_KINDS = ("支圧", "縦圧縮", "ブロックせん断")  # 含水率は試験しない
TEST_ORDER = {"支圧": 0, "縦圧縮": 1, "ブロックせん断": 2}

# 12/18 に試験する縦圧縮（2026-12-17 組み直し。NEの縦圧縮はまだ未加工と分かったため、CSの2パネルに替えた）
DAY1218_PANELS = ("CS-CLT-03-02", "CS-CLT-06-02")
# DIC用は加工済みの22パネル（UV・まとまりCは未加工なので外す。2026-12-17 矢野さん）
DIC_PANELS = (
    "CC-CLT-06-01", "CC-CLT-06-02", "CC-CLT-06-03", "CC-GLT-09-01", "CC-GLT-09-02", "CC-GLT-09-03",
    "CS-CLT-03-01", "CS-CLT-09-01", "CS-CLT-09-02", "CS-GLT-09-01", "CS-GLT-09-02",
    "NE-CLT-00-03", "NE-GLT-00-01", "NE-GLT-00-02", "NE-GLT-00-03",
    "OD-CLT-09-01", "OD-CLT-09-02", "OD-CLT-09-03", "OD-GLT-09-01", "OD-GLT-09-02", "OD-GLT-09-03", "OD-GLT-09-04",
)
REWORK_PANELS = ("CS-CLT-03-01", "OD-GLT-09-01", "OD-GLT-09-04")
# ゲージは加工済みのパネルだけ（まとまりCの CC-CLT-09 などは加工後に貼る）
CUT_GROUP_PREFIXES = ("NE-", "CS-CLT-03", "CS-CLT-06", "CC-CLT-03", "OD-CLT-03", "OD-CLT-06",
                      "CS-CLT-09", "CS-GLT-09", "OD-CLT-09", "OD-GLT-09", "CC-CLT-06", "CC-GLT-09")


def is_cut_panel(piece: Piece) -> bool:
    """加工済みのパネル（まとまりCの CC-CLT-09 はまだ）。"""
    return piece["panel"].startswith(CUT_GROUP_PREFIXES) and not piece["panel"].startswith("CC-CLT-09")


def in_panels(*panels: str) -> Selector:
    return lambda piece: piece["panel"] in panels


def tested(piece: Piece) -> bool:
    return piece["test"] in TESTED_KINDS


def no_dic(selector: Selector) -> Selector:
    return lambda piece: selector(piece) and tested(piece) and not piece["dic"]


def only(selector: Selector, *tests: str) -> Selector:
    return lambda piece: selector(piece) and piece["test"] in tests


def is_1218(piece: Piece) -> bool:
    return piece["test"] == "縦圧縮" and piece["panel"] in DAY1218_PANELS


NE_COMPRESSION = ("NE-CLT-00-03", "NE-GLT-00-03")  # 縦圧縮はまだ未加工。12/24に加工し、1/5に試験する


def is_ne_compression(piece: Piece) -> bool:
    return piece["test"] == "縦圧縮" and piece["panel"] in NE_COMPRESSION


def either(*selectors: Selector) -> Selector:
    return lambda piece: any(selector(piece) for selector in selectors)


# OD-GLT-09-03 は強軸の端距離の検証に使う（長さ90の S11〜S13 と長さ115の S14〜S16、対は S11-S14・S12-S15・S13-S16。2026-12-23 研究課）。
# 12/24に帯鋸とボール盤で加工して測り、調湿が12/31までかかるので白塗りは1/5、試験は1/8に6体まとめて
EDGE_PANEL = "OD-GLT-09-03"
EDGE_PAIR_ORDER = ("S11", "S14", "S12", "S15", "S13", "S16")  # 対の2体を続けて試験する


def is_edge(piece: Piece) -> bool:
    return piece["panel"] == EDGE_PANEL and tested(piece)


@dataclass
class Task:
    kind: str           # measure・gauge・test・paint・rework・process・drystart・drycheck（済の決め方は schedule-core.js）
    title: str
    select: Selector


# 試験した支圧の片を全部乾かす（2026-12-23 矢野さん。乾燥機は1回に約40体）。どの片を入れるかは決めず、
# 「この日までに試験した片」の中から何体を始めた／全乾にしたかで済を数える（count・before は回ごとの数と、それより前の回の合計）。
# φ12で試し直す片の元（retested）は乾かさない。φ12・端距離の検証（NE-GLT-00-04）の分は日が決まったら足す
DRY_EXCLUDED_CONDITIONS = ("φ12", "NE-GLT（端距離）")


@dataclass
class DryTask:
    kind: str           # drystart（炉に入れるときに1回量った片）・drycheck（全乾にした片）
    title: str
    tested_until: str   # この日までに試験する予定の片（"" は予定より前に試験した片だけ）
    count: int
    before: int


@dataclass
class Day:
    date: str
    note: str
    tasks: list[Task | DryTask] = field(default_factory=list)


def test_day(date: str, note: str, select: Selector) -> Day:
    """試験日：朝にその日の分の寸法・重量（支圧は木口撮影も）を測ってから試験する（2026-12-17 矢野さん）。"""
    return Day(date, note, [Task("measure", "朝：寸法・重量（支圧は木口撮影も）", select), Task("test", "試験", select)])


# 2026-12-17 の2回目の組み直し（研究課経由、矢野さん了承）。日ごとのパネルは研究課の割り振りのまま
DAY_1228 = either(
    only(in_panels("CC-CLT-03-03", "OD-CLT-06-03", "OD-CLT-03-02"), "縦圧縮"),
    lambda piece: piece["id"] == "OD-CLT-03-02-S9",  # ビスを取れたので試験する（W9は作れていない）
    # S9・W9 は組み直しで漏れていたので、同じパネルの S10・W10 と一緒に（2026-12-17 矢野さん）
    lambda piece: piece["id"] in ("NE-CLT-00-03-S9", "NE-CLT-00-03-W9", "NE-CLT-00-03-S10", "NE-CLT-00-03-W10"),
    no_dic(only(in_panels("NE-CLT-00-03"), "ブロックせん断")),
    no_dic(only(in_panels("CS-CLT-09-01"), "支圧")),
)
DAY_1229 = either(
    no_dic(only(in_panels("NE-GLT-00-01", "NE-GLT-00-02", "NE-GLT-00-03", "CS-GLT-09-01", "OD-CLT-09-01"), "支圧")),
    no_dic(only(in_panels("NE-GLT-00-03"), "ブロックせん断")),
)
DIC_FIRST = ("CC-", "CS-")  # 1/7はCC・CS、1/8はNE・OD
is_dic_test = lambda piece: piece["panel"] in DIC_PANELS and piece["dic"] and tested(piece)

DRY_ROUNDS: dict[int, DryTask] = {}


def with_dry(day: Day, round_number: int, tested_until: str, count: int, before: int) -> Day:
    """前の回の全乾の確認と、次の回の開始を足す。"""
    previous = DRY_ROUNDS.get(round_number - 1) or DryTask("drystart", "", "", 40, 0)
    day.tasks.append(DryTask("drycheck", f"乾燥{round_number - 1}回目の全乾の確認", previous.tested_until, previous.count, previous.before))
    start = DryTask("drystart", f"乾燥{round_number}回目を開始（炉に入れるときに1回量る）", tested_until, count, before)
    DRY_ROUNDS[round_number] = start
    day.tasks.append(start)
    return day


DRY_ROUNDS[1] = DryTask("drystart", "", "", 40, 0)

DAYS = [
    Day("2026-12-17", "測定はなし（アルバイト）。寸法・重量は試験日の朝に、その日の分だけ測る"),
    Day("2026-12-18", "16:30まで。朝に測ってゲージを貼り、縦圧縮", [
        Task("measure", "朝：寸法・重量", is_1218),
        Task("gauge", "朝：ゲージ貼り（1枚1〜2分）", lambda piece: is_1218(piece) and piece["gauge"]),
        Task("test", "縦圧縮", is_1218),
    ]),
    Day("2026-12-22", "DIC用の白塗り（撮る面だけ。試験の2日以上前に）", [
        Task("paint", "白塗り（DIC）", lambda piece: piece["panel"] in DIC_PANELS and piece["panel"] != EDGE_PANEL and piece["dic"] and piece["test"] in ("支圧", "ブロックせん断")),
    ]),
    Day("2026-12-24", "NEの縦圧縮を帯のこ・パネルソーで加工。再加工（帯のこ・ベルトサンダー）とその分の測定・撮影。OD-GLT-09-03を帯鋸・ボール盤で加工（端距離の検証）", [
        Task("process", "NEの縦圧縮を加工", is_ne_compression),
        Task("rework", "再加工の後：寸法・重量（支圧は木口撮影も）", lambda piece: piece["panel"] in REWORK_PANELS and tested(piece)),
        Task("rework", "OD-GLT-09-03の加工の後：寸法・重量・木口撮影", is_edge),
        DryTask("drystart", "乾燥1回目を開始（炉に入れるときに1回量る）", "", 40, 0),
    ]),
    Day("2026-12-25", "残りの縦圧縮のゲージ貼り（NEの8本は1/5の朝に貼る）", [
        Task("gauge", "ゲージ貼り", lambda piece: piece["test"] == "縦圧縮" and piece["gauge"] and not is_1218(piece) and not is_ne_compression(piece)
             and is_cut_panel(piece)),
    ]),
    test_day("2026-12-26", "B'（CC-CLT-06）", no_dic(in_panels("CC-CLT-06-01", "CC-CLT-06-02", "CC-CLT-06-03"))),
    test_day("2026-12-27", "B'（CC-GLT-09）", no_dic(in_panels("CC-GLT-09-01", "CC-GLT-09-02", "CC-GLT-09-03"))),
    with_dry(test_day("2026-12-28", "A群の縦圧縮の残り、追加の支圧、Bの一部", DAY_1228), 2, "2026-12-27", 40, 40),
    test_day("2026-12-29", "NE-GLTの支圧・せん断、Bの一部", DAY_1229),
    test_day("2026-12-30", "12/7分（OD-CLT-09-03・OD-GLT-09-02。09-03は調湿が足りないので1/8へ）", no_dic(in_panels("OD-CLT-09-03", "OD-GLT-09-02"))),
    with_dry(test_day("2027-01-04", "B", no_dic(in_panels("CS-CLT-09-02", "CS-GLT-09-02"))), 3, "2026-12-30", 40, 80),
    Day("2027-01-05", "B（再加工したOD-GLT-09-04）とNEの縦圧縮", [
        Task("measure", "朝：寸法・重量（支圧は木口撮影も）", either(no_dic(in_panels("OD-GLT-09-04")), is_ne_compression)),
        Task("gauge", "朝：NEの縦圧縮のゲージ貼り", lambda piece: is_ne_compression(piece) and piece["gauge"]),
        Task("test", "試験", either(no_dic(in_panels("OD-GLT-09-04")), is_ne_compression)),
        Task("paint", "白塗り（DIC）：OD-GLT-09-03", lambda piece: is_edge(piece) and piece["dic"]),
    ]),
    test_day("2027-01-06", "B（夜。再加工したOD-GLT-09-01を含む）", no_dic(in_panels("OD-CLT-09-02", "OD-GLT-09-01"))),
    test_day("2027-01-07", "DIC用（CC・CS）", lambda piece: is_dic_test(piece) and piece["panel"].startswith(DIC_FIRST)),
    test_day("2027-01-08", "DIC用（NE・OD）と、再加工後に調湿したCS-CLT-03-01の支圧、OD-GLT-09-03の端距離の検証6体（対の2体を続けて）",
             either(lambda piece: is_dic_test(piece) and not piece["panel"].startswith(DIC_FIRST), no_dic(only(in_panels("CS-CLT-03-01"), "支圧")), is_edge)),
    Day("2027-01-12", "乾燥4回目の確認と5回目の開始", []),
    Day("2027-01-16", "乾燥5回目の確認", []),
]
# 1/8 は4回目を始める（1/4〜1/6の試験分まで）。1/12・1/16 は確認と最後の回
with_dry(DAYS[-3], 4, "2027-01-06", 41, 120)
with_dry(DAYS[-2], 5, "2027-01-08", 37, 161)
DAYS[-1].tasks.append(DryTask("drycheck", "乾燥5回目の全乾の確認", "2027-01-08", 37, 161))


def piece_order(piece: Piece) -> tuple:
    label = piece["id"].rsplit("-", 1)[-1]
    pair = EDGE_PAIR_ORDER.index(label) if piece["panel"] == EDGE_PANEL and label in EDGE_PAIR_ORDER else 0
    return (piece["panel"], TEST_ORDER.get(piece["test"], 9), pair, piece["id"])


def dry_pool(ordered: list[Piece], test_dates: dict[str, str], tested_until: str) -> list[str]:
    """乾かす候補：予定より前に試験した支圧の片（加工済みのパネルで予定にない片）と、tested_until までに試験する予定の支圧の片。"""
    return [piece["id"] for piece in ordered
            if piece["test"] == "支圧" and not piece.get("retested") and piece["condition"] not in DRY_EXCLUDED_CONDITIONS
            and (test_dates[piece["id"]] <= tested_until if piece["id"] in test_dates else is_cut_panel(piece))]


def task_json(task: Task | DryTask, ordered: list[Piece], test_dates: dict[str, str]) -> dict:
    if isinstance(task, DryTask):
        ids = dry_pool(ordered, test_dates, task.tested_until)
        return {"kind": task.kind, "title": task.title, "ids": ids, "count": task.count, "before": task.before,
                "note": f"この回は{task.count}体。候補は試験した支圧{len(ids)}体（φ12で試し直す片の元は除く）で、前の回までに{task.before}体"}
    return {"kind": task.kind, "title": task.title, "ids": [piece["id"] for piece in ordered if task.select(piece)]}


def build(pieces: list[Piece]) -> dict:
    ordered = sorted(pieces, key=piece_order)
    # 試験する予定の日（最初の日）。予定にない片は、予定より前に試験した片
    test_dates: dict[str, str] = {}
    for day in DAYS:
        for task in day.tasks:
            if isinstance(task, Task) and task.kind == "test":
                for piece in ordered:
                    if task.select(piece):
                        test_dates.setdefault(piece["id"], day.date)
    days = [{"date": day.date, "note": day.note, "tasks": [task_json(task, ordered, test_dates) for task in day.tasks]} for day in DAYS]
    return {"source": "scripts/make_schedule.py（2026-12-17 組み直しの予定）", "days": days}


def main() -> None:
    pieces = json.loads(PIECES_FILE.read_text(encoding="utf-8"))["pieces"]
    schedule = build(pieces)
    SCHEDULE_FILE.write_text(json.dumps(schedule, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for day in schedule["days"]:
        print(day["date"], " / ".join(f"{task['title']} {len(task['ids'])}" for task in day["tasks"]) or day["note"])


if __name__ == "__main__":
    main()
