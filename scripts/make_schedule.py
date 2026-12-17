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

# 12/18 に試験する縦圧縮（矢野さん了承の案）
DAY1218_PANELS = ("NE-CLT-00-03", "NE-GLT-00-03")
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


def in_panels(*panels: str) -> Selector:
    return lambda piece: piece["panel"] in panels


def tested(piece: Piece) -> bool:
    return piece["test"] in TESTED_KINDS


def no_dic(selector: Selector) -> Selector:
    return lambda piece: selector(piece) and tested(piece) and not piece["dic"]


def only(selector: Selector, *tests: str) -> Selector:
    return lambda piece: selector(piece) and piece["test"] in tests


def is_1218(piece: Piece) -> bool:
    return piece["test"] == "縦圧縮" and (piece["panel"] in DAY1218_PANELS
                                         or (piece["panel"] == "CS-CLT-03-02" and piece["id"].endswith("-U")))


def either(*selectors: Selector) -> Selector:
    return lambda piece: any(selector(piece) for selector in selectors)


@dataclass
class Task:
    kind: str           # measure・gauge・test・paint・rework（済の決め方は schedule-core.js）
    title: str
    select: Selector


@dataclass
class Day:
    date: str
    note: str
    tasks: list[Task] = field(default_factory=list)


def test_day(date: str, note: str, select: Selector) -> Day:
    """試験日：朝にその日の分の寸法・重量（支圧は木口撮影も）を測ってから試験する（2026-12-17 矢野さん）。"""
    return Day(date, note, [Task("measure", "朝：寸法・重量（支圧は木口撮影も）", select), Task("test", "試験", select)])


# 割付の外で作れた NE-GLT-00-03-W10 は、NE-CLT-00-03 の S10・W10 と同じ12/28に試験する（2026-12-17 研究課経由、矢野さんの依頼）
NE_GLT_EXTRA = "NE-GLT-00-03-W10"
# A群の残り（12/18の15本を除く）。12/28・29に分ける
A_REST_1228 = either(
    only(in_panels("CC-CLT-03-03", "CS-CLT-06-02"), "縦圧縮"),
    lambda piece: piece["panel"] == "CS-CLT-03-02" and piece["test"] == "縦圧縮" and piece["id"].endswith("-M"),
    no_dic(only(in_panels("CS-CLT-03-01"), "支圧")),
    no_dic(only(in_panels("NE-CLT-00-03"), "支圧", "ブロックせん断")),
    lambda piece: piece["id"] == NE_GLT_EXTRA,
)
A_REST_1229 = either(
    no_dic(only(in_panels("NE-GLT-00-01", "NE-GLT-00-02"), "支圧")),
    lambda piece: no_dic(only(in_panels("NE-GLT-00-03"), "支圧", "ブロックせん断"))(piece) and piece["id"] != NE_GLT_EXTRA,
    only(in_panels("OD-CLT-03-02", "OD-CLT-06-03"), "縦圧縮"),
    lambda piece: piece["id"] == "OD-CLT-03-02-S9",  # ビスを取れたので試験する（2026-12-17 矢野さん。W9は作れていない）
)
DIC_FIRST = ("CC-", "CS-")  # 1/7はCC・CS、1/8はNE・OD

DAYS = [
    Day("2026-12-17", "測定はなし（アルバイト）。寸法・重量は試験日の朝に、その日の分だけ測る"),
    Day("2026-12-18", "午前にゲージ貼り（1枚1〜2分）、午後にA群の縦圧縮", [
        Task("measure", "朝：寸法・重量", is_1218),
        Task("gauge", "午前：ゲージ貼り", lambda piece: is_1218(piece) and piece["gauge"]),
        Task("test", "午後：縦圧縮", is_1218),
    ]),
    Day("2026-12-22", "DIC用の白塗り（撮る面だけ。試験の2日以上前に）", [
        Task("paint", "白塗り（DIC）", lambda piece: piece["panel"] in DIC_PANELS and piece["dic"] and piece["test"] in ("支圧", "ブロックせん断")),
    ]),
    Day("2026-12-24", "帯のこ・ベルトサンダーで再加工し、その分を測って撮る", [
        Task("rework", "再加工の後：寸法・重量（支圧は木口撮影も）", lambda piece: piece["panel"] in REWORK_PANELS and tested(piece)),
    ]),
    Day("2026-12-25", "残りの縦圧縮のゲージ貼り", [
        Task("gauge", "ゲージ貼り", lambda piece: piece["test"] == "縦圧縮" and piece["gauge"] and not is_1218(piece)
             and piece["panel"].startswith(CUT_GROUP_PREFIXES) and not piece["panel"].startswith("CC-CLT-09")),
    ]),
    test_day("2026-12-26", "B'（CC-CLT-06）", no_dic(in_panels("CC-CLT-06-01", "CC-CLT-06-02", "CC-CLT-06-03"))),
    test_day("2026-12-27", "B'（CC-GLT-09）", no_dic(in_panels("CC-GLT-09-01", "CC-GLT-09-02", "CC-GLT-09-03"))),
    test_day("2026-12-28", "A群の残り", A_REST_1228),
    test_day("2026-12-29", "A群の残り", A_REST_1229),
    test_day("2026-12-30", "12/7分（OD-CLT-09-03・OD-GLT-09-02・03）", no_dic(in_panels("OD-CLT-09-03", "OD-GLT-09-02", "OD-GLT-09-03"))),
    # 1/6はアルバイトがあるので、1/6分を1/5に寄せた（2026-12-17 研究課経由、矢野さん了承）
    test_day("2027-01-04", "B", no_dic(in_panels("CS-CLT-09-02", "CS-GLT-09-02"))),
    test_day("2027-01-05", "B（再加工したOD-GLT-09-04を含む）", no_dic(in_panels("OD-GLT-09-04", "CS-CLT-09-01", "CS-GLT-09-01", "OD-CLT-09-01"))),
    test_day("2027-01-06", "B（夜。再加工したOD-GLT-09-01を含む）", no_dic(in_panels("OD-CLT-09-02", "OD-GLT-09-01"))),
    test_day("2027-01-07", "DIC用（CC・CS）", lambda piece: piece["panel"] in DIC_PANELS and piece["dic"] and tested(piece) and piece["panel"].startswith(DIC_FIRST)),
    test_day("2027-01-08", "DIC用（NE・OD）", lambda piece: piece["panel"] in DIC_PANELS and piece["dic"] and tested(piece) and not piece["panel"].startswith(DIC_FIRST)),
]


def piece_order(piece: Piece) -> tuple:
    return (piece["panel"], TEST_ORDER.get(piece["test"], 9), piece["id"])


def build(pieces: list[Piece]) -> dict:
    ordered = sorted(pieces, key=piece_order)
    days = [{"date": day.date, "note": day.note,
             "tasks": [{"kind": task.kind, "title": task.title, "ids": [piece["id"] for piece in ordered if task.select(piece)]}
                       for task in day.tasks]} for day in DAYS]
    return {"source": "scripts/make_schedule.py（2026-12-17 組み直しの予定）", "days": days}


def main() -> None:
    pieces = json.loads(PIECES_FILE.read_text(encoding="utf-8"))["pieces"]
    schedule = build(pieces)
    SCHEDULE_FILE.write_text(json.dumps(schedule, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for day in schedule["days"]:
        print(day["date"], " / ".join(f"{task['title']} {len(task['ids'])}" for task in day["tasks"]) or day["note"])


if __name__ == "__main__":
    main()
