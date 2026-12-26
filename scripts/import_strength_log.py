"""アプリで入力した重量・寸法・加工日（スプレッドシートの Strength_Log）を、試験片一覧.xlsx に取り込む。

xlsx は研究課の持ち物なので、実行は研究課。何も付けなければ、何をどこへ書くかを表示するだけで書かない。

使い方（WebApp のフォルダで。Excel は閉じておく）
    ..\\..\\.venv\\Scripts\\python scripts\\import_strength_log.py            # 見るだけ
    ..\\..\\.venv\\Scripts\\python scripts\\import_strength_log.py --write    # 空欄にだけ書く
    ..\\..\\.venv\\Scripts\\python scripts\\import_strength_log.py --write --update
        # 加えて、前に取り込んだ値のままのセルを、測り直した値に更新する（調湿中に何度も測る重量など）

決まり
    - 空欄にだけ書く。手で入れた値・食い違う値は書かずに一覧で知らせる
    - 重量・寸法は最後に測った値。加工日は詳細な加工を記録した日（日本時間）。「加工日不明」は書かない。
      アプリができる前に加工した条件（CUT_BEFORE_APP）は、登録した日が加工した日ではないので加工日を書かない
    - 含水率の測定日は、取り込む重量を測った日（日本時間）。「測定日不明」の記録と、食い違って書かない重量では書かない
    - 全乾重量と全乾日は、アプリで「全乾にする」を押したものだけ（乾燥中の重量は取り込まない）。全乾日はその重量を量った日
    - 書く前に、同じ場所の 旧版/取り込み前/ にバックアップを残す。書いた後に読み直し、狙ったセル以外が
      変わっていないかを確かめてから置き換える
    - 試験のメモとゲージを貼らなかった理由は、メモ列の後ろに「／試験時：…」「／ゲージ：…」と足す（手で書いた内容は消さない）。
      前に足した内容と違うときは書かずに知らせる
    - 含水率_% の式は残るが、計算結果はExcelで開いて保存するまで空になる（openpyxl は計算しないため）
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from openpyxl import Workbook, load_workbook

ROOT = Path(__file__).resolve().parents[1]
XLSX = Path(r"L:\My Drive\Labo\Master_Thesis\data\Strength_Test\試験片一覧.xlsx")
PASSWORD_FILE = Path(r"C:\Users\pinky\UTokyo\Labo\.exposure_app_password")
JAPAN = dt.timezone(dt.timedelta(hours=9))
DATE_UNKNOWN_NOTE = "加工日不明"
MEASURED_UNKNOWN_NOTE = "測定日不明"
MEASURED_DATE_COLUMN = "測定日"
DRY_WEIGHT_COLUMN, DRY_DATE_COLUMN = "全乾重量_g", "全乾日"
# 全乾（drydone）を取り込むシート。支圧は試験後に乾かした片（2026-12-23 研究課_GLT強軸割裂の依頼票。任意で、全部の片ではない）
DRY_SHEETS = ("含水率", "支圧", "縦圧縮", "ブロックせん断")  # 縦圧縮・ブロックせん断は2026-12-24〜
# アプリの工程の記録（2026-11-30）より前に加工した条件（まとまりA）。後から登録した日を加工日にしない
CUT_BEFORE_APP = {"NE-CLT", "NE-CLT（追加）", "NE-GLT", "CS-CLT-03", "CS-CLT-06", "CC-CLT-03", "OD-CLT-03", "OD-CLT-06"}
LOG_COLUMNS = {"entry_id", "recorded_at", "target_id", "stage", "item", "value", "note"}
# シートごとの、記録（工程, 項目）→ 列 と、加工日に使う詳細な加工の項目
SIZES = {("size", "width"): "幅_mm", ("size", "thickness"): "厚さ_mm", ("size", "length"): "長さ_mm"}
# 試験（2026-12-02）：試験日・破壊形態。ブロックせん断は木部破断率も
TESTED = {("test", "date"): "試験日", ("test", "mode"): "破壊形態"}
RETEST_SUFFIX = "-D12"  # φ16で試験した片の隣の面に、φ12の半孔をあけて試し直す片（export_strength_pieces.py と同じ）
RETEST_DETAIL_ITEM = "hole12"
SHEETS: dict[str, tuple[dict[tuple[str, str], str], str]] = {
    "支圧": ({("weight", ""): "重量_g", **SIZES, **TESTED, ("paint", "date"): "白塗り日"}, "tab"),
    "縦圧縮": ({("weight", ""): "重量_g", **SIZES, **TESTED, ("gauge", "date"): "ゲージ貼り日", ("gauge", "faces"): "ゲージ枚数"}, "compression"),
    "ブロックせん断": ({("weight", ""): "重量_g", ("size", "width"): "せん断面_幅_mm", ("size", "length"): "せん断面_長さ_mm",
                  **TESTED, ("test", "woodfailure"): "木部破断率_%", ("paint", "date"): "白塗り日"}, "shear"),
    "含水率": ({("weight", ""): "重量_g"}, "moisture"),
}
# ブロックせん断の重量は2026-12-02に測ることにした。xlsxに列が足されるまでは、取り込まずに知らせる
OPTIONAL_COLUMNS = {("ブロックせん断", "重量_g")}
MEMO_COLUMN = "メモ"
DROPPED_MARK = "【なし】"  # 試験しない片（書き出しのスクリプトと同じ目印）
# メモ列に足す記録（工程, 項目, 見出し, 値と備考のどちらを使うか）。2026-12-02
MEMO_PARTS = [("test", "memo", "試験時", "value"), ("gauge", "faces", "ゲージ", "note")]
PANEL_STAGES = {"shopbot", "detail"}
# ブロックせん断を階段1個で記録する工程（重量・白塗り。2026-12-02。全乾は2026-12-24）
STEP_STAGES = {"weight", "paint", "dry", "drydone"}  # 試験後の全乾も、試験前の重量と同じ階段1個（2026-12-24）
# move は予定を動かした記録（2026-12-25）。xlsx には取り込まない
IGNORED_STAGES = {"test", "move"}


@dataclass
class Change:
    sheet: str
    row: int
    piece: str
    column: str
    current: object
    value: object


@dataclass
class Plan:
    fill: list[Change] = field(default_factory=list)      # 空欄に書く
    update: list[Change] = field(default_factory=list)    # 前に取り込んだ値 → 測り直した値（--update のときだけ）
    conflict: list[Change] = field(default_factory=list)  # 食い違うので書かない
    problems: list[str] = field(default_factory=list)     # 取り込めない記録


def check_log(result: dict) -> list[dict]:
    """GAS が古いと試験体の一覧を返すことがあるので、記録の一覧であることを確かめる。"""
    rows = result.get("data")
    if result.get("status") != "success" or not isinstance(rows, list) or any(not LOG_COLUMNS <= set(row) for row in rows):
        sys.exit(f"強度試験の記録を読めませんでした: {result.get('message', 'GASの応答が記録の一覧ではありません')}")
    for row in rows:
        try:
            parse_time(row["recorded_at"])
        except ValueError:
            sys.exit(f"日時を読めない記録があります: {row}")
    return rows


def fetch_log() -> list[dict]:
    url = re.search(r"GAS_API_URL_GLOBAL\s*=\s*['\"]([^'\"]+)", (ROOT / "header.js").read_text(encoding="utf-8")).group(1)
    query = urllib.parse.urlencode({"password": PASSWORD_FILE.read_text(encoding="utf-8").strip(), "action": "get_strength_log"})
    try:
        with urllib.request.urlopen(f"{url}?{query}", timeout=120) as response:
            return check_log(json.load(response))
    except (OSError, ValueError) as error:
        # 例外の文面にはURL（合言葉を含む）が入ることがあるので、種類だけを出す
        sys.exit(f"強度試験の記録を取得できませんでした（{type(error).__name__}）")


def parse_time(text: str) -> dt.datetime:
    time = dt.datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    if time.tzinfo is None:
        raise ValueError("時差の情報がない")
    return time


def dry_day(entry: dict) -> dt.date:
    """全乾にした重量を量った日。アプリが備考に残す（なければ「全乾にする」を押した日）。"""
    try:
        time = parse_time(entry["note"])
    except ValueError:
        time = parse_time(entry["recorded_at"])
    return time.astimezone(JAPAN).date()


def is_blank(value: object) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def is_same(current: object, value: object) -> bool:
    if isinstance(value, str):
        return isinstance(current, str) and current.strip() == value
    if isinstance(value, dt.date):
        return (current.date() if isinstance(current, dt.datetime) else current) == value
    return isinstance(current, (int, float)) and not isinstance(current, bool) and math.isclose(current, value, abs_tol=1e-9)


def to_number(text: str) -> float | None:
    try:
        value = float(text)
    except ValueError:
        return None
    return value if math.isfinite(value) and value > 0 else None


def log_target(sheet: str, piece: str, stage: str) -> str:
    """記録の target_id。ブロックせん断の重量は階段1個で量るので、-U・-L を除いた階段のID（2026-12-02 矢野さん）。"""
    return re.sub(r"-[UL]$", "", piece) if sheet == "ブロックせん断" and stage in STEP_STAGES else piece


def to_value(stage: str, item: str, entry: dict) -> object | None:
    """記録の値を、xlsx に書く値にする。読めないものは None。"""
    text = str(entry["value"]).strip()
    if (stage, item) == ("gauge", "faces"):
        return int(text) if text in {"0", "1", "2"} else None
    if (stage, item) in {("test", "date"), ("paint", "date"), ("gauge", "date")}:
        try:
            return dt.date.fromisoformat(text) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) else None
        except ValueError:
            return None
    if (stage, item) == ("test", "mode"):
        # 「その他」の内容はアプリが備考に残す
        note = str(entry.get("note") or "").strip()
        # 支圧は複数選べ、「・」でつないで届く（2026-12-26）。その他だけに内容を付ける
        modes = [f"その他（{note}）" if mode == "その他" and note else mode for mode in text.split("・") if mode]
        return "・".join(modes) or None
    if (stage, item) == ("test", "woodfailure"):
        try:
            value = float(text)
        except ValueError:
            return None
        return value if math.isfinite(value) and 0 <= value <= 100 else None
    return to_number(text)


def read_columns(book: Workbook) -> dict[str, dict[str, int]]:
    columns: dict[str, dict[str, int]] = {}
    seen: set[str] = set()
    for name, (mapping, _) in SHEETS.items():
        if name not in book.sheetnames:
            sys.exit(f"シート「{name}」がありません")
        sheet = book[name]
        columns[name] = {cell.value: cell.column for cell in sheet[1] if cell.value}
        missing = {"試験片ID", "暴露試験体ID", "条件", "加工日", *mapping.values(), *([MEASURED_DATE_COLUMN, DRY_WEIGHT_COLUMN, DRY_DATE_COLUMN] if name == "含水率" else [])} - set(columns[name]) - {column for sheet, column in OPTIONAL_COLUMNS if sheet == name}
        if missing:
            sys.exit(f"シート「{name}」に列がありません: {sorted(missing)}")
        for row in range(2, sheet.max_row + 1):
            piece = sheet.cell(row, columns[name]["試験片ID"]).value
            if piece in seen:
                sys.exit(f"試験片IDが重複しています: {piece}")
            if piece:
                seen.add(piece)
    return columns


def make_plan(log: list[dict], book: Workbook) -> Plan:
    plan = Plan()
    columns = read_columns(book)
    history: dict[tuple[str, str, str], list[dict]] = {}
    for entry in log:
        history.setdefault((entry["target_id"], entry["stage"], entry["item"]), []).append(entry)
    for entries in history.values():
        entries.sort(key=lambda entry: parse_time(entry["recorded_at"]))  # 安定ソートなので、同時刻は後の行が最後になる

    pieces: dict[str, str] = {}
    panels: set[str] = set()
    no_column: dict[tuple[str, str], int] = {}
    for name, (mapping, detail_item) in SHEETS.items():
        sheet = book[name]
        for row in range(2, sheet.max_row + 1):
            piece = sheet.cell(row, columns[name]["試験片ID"]).value
            panel = sheet.cell(row, columns[name]["暴露試験体ID"]).value
            if not piece:
                continue
            pieces[piece] = name
            panels.add(panel)
            for (stage, item), column in mapping.items():
                # ブロックせん断の重量は、階段の記録を上下両方の行に同じ値で書く
                entries = history.get((log_target(name, piece, stage), stage, item), [])
                if column not in columns[name]:
                    if any(entry["value"] != "" for entry in entries):
                        no_column[(name, column)] = no_column.get((name, column), 0) + 1
                    continue
                values = [None if entry["value"] == "" else to_value(stage, item, entry) for entry in entries]
                if entries and entries[-1]["value"] != "" and values[-1] is None:
                    plan.problems.append(f"{piece} の {column}：読めない値「{entries[-1]['value']}」")
                    continue
                conflicts = len(plan.conflict)
                add_change(plan, name, row, piece, column, sheet.cell(row, columns[name][column]).value, values)
                if name == "含水率" and entries and values[-1] is not None and len(plan.conflict) == conflicts:
                    days = [None if value is None or MEASURED_UNKNOWN_NOTE in entry["note"] else parse_time(entry["recorded_at"]).astimezone(JAPAN).date()
                            for entry, value in zip(entries, values)]
                    if days[-1] is not None:
                        add_change(plan, name, row, piece, MEASURED_DATE_COLUMN, sheet.cell(row, columns[name][MEASURED_DATE_COLUMN]).value, days)
            finished = history.get((log_target(name, piece, "drydone"), "drydone", ""), []) if name in DRY_SHEETS else []
            if finished and any(column not in columns[name] for column in (DRY_WEIGHT_COLUMN, DRY_DATE_COLUMN)):
                for column in (DRY_WEIGHT_COLUMN, DRY_DATE_COLUMN):
                    if column not in columns[name]:
                        no_column[(name, column)] = no_column.get((name, column), 0) + 1
            elif finished:
                weights = [to_number(entry["value"]) for entry in finished]
                if finished[-1]["value"] != "" and weights[-1] is None:
                    plan.problems.append(f"{piece} の {DRY_WEIGHT_COLUMN}：数値として読めない値「{finished[-1]['value']}」")
                else:
                    conflicts = len(plan.conflict)
                    add_change(plan, name, row, piece, DRY_WEIGHT_COLUMN, sheet.cell(row, columns[name][DRY_WEIGHT_COLUMN]).value, weights)
                    if len(plan.conflict) == conflicts or (weights and weights[-1] is None):
                        days = [None if weight is None else dry_day(entry) for entry, weight in zip(finished, weights)]
                        add_change(plan, name, row, piece, DRY_DATE_COLUMN, sheet.cell(row, columns[name][DRY_DATE_COLUMN]).value, days)
            add_memo(plan, name, row, piece, columns[name], sheet, history, no_column)
            if sheet.cell(row, columns[name]["条件"]).value in CUT_BEFORE_APP:
                continue
            # 試験しない片（メモの先頭が【なし】）には加工日を書かない。パネルの加工の記録はほかの片のためのもの
            # （OD-GLT-09-03のW11〜W14。2026-12-23 研究課_GLT強軸割裂）
            if MEMO_COLUMN in columns[name] and str(sheet.cell(row, columns[name][MEMO_COLUMN]).value or "").startswith(DROPPED_MARK):
                continue
            # φ12で試し直す片（-D12）の加工日は、元のパネルのタブ取りではなく、φ12の半孔をあけた日（2026-12-23）
            row_item = RETEST_DETAIL_ITEM if str(piece).endswith(RETEST_SUFFIX) else detail_item
            dates = [None if entry["value"] == "" or entry["note"] == DATE_UNKNOWN_NOTE else parse_time(entry["recorded_at"]).astimezone(JAPAN).date()
                     for entry in history.get((panel, "detail", row_item), [])]
            # 「加工日不明」は日付が分からないだけなので、取り消しのようには扱わない
            if any(dates) or not history.get((panel, "detail", row_item)):
                add_change(plan, name, row, piece, "加工日", sheet.cell(row, columns[name]["加工日"]).value, dates)

    for (target, stage, item), entries in history.items():
        if stage in IGNORED_STAGES:
            continue
        if stage in PANEL_STAGES:
            if target not in panels:
                plan.problems.append(f"{target}：xlsxにないパネルの記録（{stage} {item}）")
        elif stage in STEP_STAGES and target + "-U" in pieces and pieces[target + "-U"] == "ブロックせん断":
            continue
        elif target not in pieces:
            plan.problems.append(f"{target}：xlsxにない試験片の記録（{stage} {item} = {entries[-1]['value']}）")
        elif pieces[target] == "ブロックせん断" and stage in STEP_STAGES:
            plan.problems.append(f"{target}：ブロックせん断の{stage}が接着層ごとに記録されている（階段1個で記録する。取り込まない）")
        elif (stage, item) not in SHEETS[pieces[target]][0] and not (pieces[target] in DRY_SHEETS and (stage, item) in {("dry", ""), ("drydone", "")}):
            plan.problems.append(f"{target}：取り込み先の列がない記録（{stage} {item} = {entries[-1]['value']}）")
    for (sheet_name, column), count in no_column.items():
        plan.problems.append(f"シート「{sheet_name}」に「{column}」の列がないので、{count}体分を取り込みません（列を足せば取り込みます）")
    return plan


def add_memo(plan: Plan, name: str, row: int, piece: str, columns: dict[str, int], sheet, history: dict, no_column: dict) -> None:
    """試験のメモ・ゲージの理由を、メモ列の後ろに「／見出し：内容」で足す。同じ内容が入っていれば何もしない。"""
    parts = []
    for stage, item, heading, source in MEMO_PARTS:
        entries = history.get((piece, stage, item), [])
        text = str(entries[-1].get(source) or "").strip() if entries and entries[-1]["value"] != "" else ""
        if text:
            parts.append((heading, f"{heading}：{text}"))
    if not parts:
        return
    if MEMO_COLUMN not in columns:
        no_column[(name, MEMO_COLUMN)] = no_column.get((name, MEMO_COLUMN), 0) + 1
        return
    current = sheet.cell(row, columns[MEMO_COLUMN]).value
    memo = "" if is_blank(current) else str(current).strip()
    added = []
    for heading, part in parts:
        if part in memo:
            continue
        if f"{heading}：" in memo:
            plan.problems.append(f"{piece} の{MEMO_COLUMN}：前に足した「{heading}：」と違う内容になった（「{part}」。手で直してください）")
            continue
        added.append(part)
    if added:
        plan.fill.append(Change(name, row, piece, MEMO_COLUMN, current, "／".join([memo, *added] if memo else added)))


def add_change(plan: Plan, sheet: str, row: int, piece: str, column: str, current: object, values: list) -> None:
    """values は古い順。取り消しは None。"""
    if not values:
        return
    change = Change(sheet, row, piece, column, current, values[-1])
    imported_before = any(old is not None and is_same(current, old) for old in values[:-1])
    if values[-1] is None:
        if not is_blank(current) and imported_before:
            plan.conflict.append(change)
    elif is_blank(current):
        plan.fill.append(change)
    elif is_same(current, values[-1]):
        return
    elif imported_before:
        plan.update.append(change)
    else:
        plan.conflict.append(change)


def snapshot(book: Workbook) -> dict[tuple[str, int, int], tuple[object, str]]:
    return {(sheet.title, cell.row, cell.column): (cell.value, cell.number_format) for sheet in book for row in sheet.iter_rows() for cell in row}


def write(path: Path, changes: list[Change], expected: bytes | None = None) -> Path:
    """バックアップを取り、別の名前で書いて確かめてから置き換える。"""
    lock = path.with_name("~$" + path.name)
    if lock.exists():
        sys.exit(f"{path.name} が Excel で開かれています。閉じてから実行してください。")
    original = path.read_bytes()
    if expected is not None and original != expected:
        sys.exit(f"{path.name} が途中で変わりました。もう一度実行してください。")

    book = load_workbook(io.BytesIO(original))
    columns = read_columns(book)
    before = snapshot(book)
    targets: dict[tuple[str, int, int], tuple[object, str]] = {}
    for change in changes:
        sheet, column = book[change.sheet], columns[change.sheet][change.column]
        cell = sheet.cell(change.row, column)
        if sheet.cell(change.row, columns[change.sheet]["試験片ID"]).value != change.piece or cell.value != change.current:
            sys.exit(f"{change.piece} の {change.column} が途中で変わりました。もう一度実行してください。")
        style = cell.number_format
        cell.value = change.value
        # openpyxl は日付を入れると書式を変えるので、元の書式に戻す（書式のないセルの日付だけ、ほかの欄と同じ形にする）
        cell.number_format = "yyyy/mm/dd" if isinstance(change.value, dt.date) and style == "General" else style
        targets[(change.sheet, change.row, column)] = (change.value, cell.number_format)

    temporary = path.with_name(f"取り込み中_{path.name}")
    try:
        book.save(temporary)
        saved = load_workbook(temporary)
        after = snapshot(saved)
        for key in before.keys() | after.keys():
            if key in targets:
                if not is_same(after[key][0], targets[key][0]) or after[key][1] != targets[key][1]:
                    sys.exit(f"書いた値を確かめられませんでした: {key}")
            elif after.get(key) != before.get(key):
                sys.exit(f"書く予定のないセルが変わってしまうので中止しました: {key}")
        backup_folder = path.parent / "旧版" / "取り込み前"
        backup_folder.mkdir(parents=True, exist_ok=True)
        backup = backup_folder / f"{path.stem}_{dt.datetime.now():%Y%m%d_%H%M%S}{path.suffix}"
        backup.write_bytes(original)
        if backup.read_bytes() != original or lock.exists() or path.read_bytes() != original:
            sys.exit(f"{path.name} が途中で変わったか、バックアップを確かめられませんでした。書いていません。")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    return backup


def show(title: str, changes: list[Change]) -> None:
    print(f"\n■ {title}：{len(changes)}件")
    for change in changes:
        current = "空欄" if is_blank(change.current) else change.current
        print(f"  {change.sheet}  {change.piece}  {change.column}  {current} → {'取り消し' if change.value is None else change.value}")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Strength_Log を試験片一覧.xlsx に取り込む")
    parser.add_argument("--write", action="store_true", help="空欄に書く（付けなければ表示だけ）")
    parser.add_argument("--update", action="store_true", help="前に取り込んだ値を、測り直した値に更新する")
    parser.add_argument("--file", type=Path, default=XLSX, help="取り込み先（試すときに写しを指定する）")
    arguments = parser.parse_args()

    log = fetch_log()
    original = arguments.file.read_bytes()
    plan = make_plan(log, load_workbook(io.BytesIO(original)))
    print(f"記録 {len(log)}行 → {arguments.file}")
    show("空欄に書く", plan.fill)
    show("測り直した値に更新できる（--update のとき）", plan.update)
    show("食い違うので書かない（どちらが正しいか確かめてください）", plan.conflict)
    print(f"\n■ 取り込めない記録：{len(plan.problems)}件")
    for problem in plan.problems:
        print(f"  {problem}")

    changes = plan.fill + (plan.update if arguments.update else [])
    if not arguments.write:
        print("\n表示だけです。書くときは --write を付けてください。")
    elif not changes:
        print("\n書くものはありません。")
    else:
        backup = write(arguments.file, changes, original)
        print(f"\n{len(changes)}件を書きました。バックアップ：{backup}")


if __name__ == "__main__":
    main()
