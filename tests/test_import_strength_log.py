"""取り込みの判定とxlsxへの書き込みのテスト。実行: ..\\..\\.venv\\Scripts\\python -m unittest discover tests"""
from __future__ import annotations

import datetime as dt
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.datavalidation import DataValidation

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import import_strength_log as importer  # noqa: E402

counter = 0


def entry(target: str, stage: str, item: str = "", value: str = "1", at: str = "2026-12-01T03:00:00.000Z", note: str = "") -> dict:
    global counter
    counter += 1
    return {"entry_id": f"e{counter}", "recorded_at": at, "target_id": target, "stage": stage, "item": item, "value": value, "note": note}


def make_workbook(path: Path, values: dict[tuple[str, str], object] | None = None, shear_weight: bool = True) -> None:
    columns = {
        "支圧": ["試験片ID", "暴露試験体ID", "条件", "加工日", "試験日", "幅_mm", "厚さ_mm", "長さ_mm", "重量_g", "メモ", "破壊形態", "白塗り日"],
        "縦圧縮": ["試験片ID", "暴露試験体ID", "条件", "加工日", "試験日", "幅_mm", "厚さ_mm", "長さ_mm", "重量_g", "破壊形態", "メモ", "ゲージ貼り日", "ゲージ枚数"],
        "ブロックせん断": ["試験片ID", "暴露試験体ID", "条件", "加工日", "試験日", "せん断面_幅_mm", "せん断面_長さ_mm", "重量_g", "木部破断率_%", "破壊形態", "白塗り日"],
        "含水率": ["試験片ID", "暴露試験体ID", "条件", "加工日", "測定日", "重量_g", "全乾日", "全乾重量_g", "含水率_%"],
    }
    if not shear_weight:
        columns["ブロックせん断"].remove("重量_g")
    rows = {"支圧": ["A-S1", "A-S2", "B-S1", "A-S1-D12"], "縦圧縮": ["A-C1-U"], "ブロックせん断": ["A-B1-U", "A-B1-L"], "含水率": ["A-MC"]}
    book = Workbook()
    book.remove(book.active)
    for name, header in columns.items():
        sheet = book.create_sheet(name)
        sheet.append(header)
        for piece in rows[name]:
            sheet.append([piece, piece.split("-")[0]] + [(values or {}).get((piece, "条件"), "OD-CLT-09")] + [(values or {}).get((piece, column)) for column in header[3:]])
    book["含水率"]["I2"] = '=IF(ISNUMBER(F2),F2,"")'
    rule = DataValidation(type="decimal", operator="greaterThan", formula1="0")
    rule.add("F2:I4")
    book["支圧"].add_data_validation(rule)
    book["支圧"].freeze_panes = "B2"
    book["支圧"]["D2"].number_format = "yyyy/mm/dd"
    book.save(path)


class ImportTest(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = tempfile.TemporaryDirectory()
        self.path = Path(self.folder.name) / "試験片一覧.xlsx"

    def tearDown(self) -> None:
        self.folder.cleanup()

    def plan(self, log: list[dict], values: dict | None = None) -> importer.Plan:
        make_workbook(self.path, values)
        return importer.make_plan(log, load_workbook(self.path))

    def cells(self, changes: list[importer.Change]) -> list[tuple]:
        return [(change.sheet, change.piece, change.column, change.value) for change in changes]

    def test_それぞれのシートの列に入る(self) -> None:
        plan = self.plan([entry("A-S1", "weight", "", "300.5"), entry("A-S1", "size", "width", "90.1"), entry("A-S1", "size", "thickness", "89.8"),
                          entry("A-S1", "size", "length", "90.0"), entry("A-C1-U", "size", "width", "20.1"), entry("A-C1-U", "weight", "", "10.2"),
                          entry("A-B1-U", "size", "width", "35.1"), entry("A-B1-U", "size", "length", "34.9"), entry("A-MC", "weight", "", "200")])
        self.assertEqual(sorted(self.cells(plan.fill)), sorted([
            ("支圧", "A-S1", "重量_g", 300.5), ("支圧", "A-S1", "幅_mm", 90.1), ("支圧", "A-S1", "厚さ_mm", 89.8), ("支圧", "A-S1", "長さ_mm", 90.0),
            ("縦圧縮", "A-C1-U", "幅_mm", 20.1), ("縦圧縮", "A-C1-U", "重量_g", 10.2),
            ("ブロックせん断", "A-B1-U", "せん断面_幅_mm", 35.1), ("ブロックせん断", "A-B1-U", "せん断面_長さ_mm", 34.9), ("含水率", "A-MC", "重量_g", 200.0), ("含水率", "A-MC", "測定日", dt.date(2026, 12, 1))]))

    def test_含水率の測定日は書く重量を測った日本の日付(self) -> None:
        log = [entry("A-MC", "weight", "", "200", "2026-12-08T15:30:00.000Z"), entry("A-MC", "weight", "", "199", "2026-12-10T03:00:00.000Z")]
        self.assertEqual({c.column: c.value for c in self.plan(log).fill}, {"重量_g": 199.0, "測定日": dt.date(2026, 12, 10)})
        plan = self.plan(log, {("A-MC", "重量_g"): 200, ("A-MC", "測定日"): dt.datetime(2026, 12, 9)})
        self.assertEqual(({c.column: c.value for c in plan.update}, plan.fill), ({"重量_g": 199.0, "測定日": dt.date(2026, 12, 10)}, []))

    def test_測定日はアプリより前に加工した条件でも測った日が入る(self) -> None:
        plan = self.plan([entry("A-MC", "weight", "", "200")], {("A-MC", "条件"): "OD-CLT-06"})
        self.assertEqual({c.column for c in plan.fill}, {"重量_g", "測定日"})

    def test_測定日が分からない記録や食い違う重量では測定日を書かない(self) -> None:
        plan = self.plan([entry("A-MC", "weight", "", "200", note="試験片一覧.xlsxから移行（測定日不明）")])
        self.assertEqual([c.column for c in plan.fill], ["重量_g"])
        plan = self.plan([entry("A-MC", "weight", "", "200")], {("A-MC", "重量_g"): 210})
        self.assertEqual(([c.column for c in plan.fill], [c.column for c in plan.conflict]), ([], ["重量_g"]))
        plan = self.plan([entry("A-MC", "weight", "", "200"), entry("A-MC", "weight", "", "")])
        self.assertEqual((plan.fill, plan.conflict), ([], []))

    def test_手で入れた測定日は書き換えず知らせる(self) -> None:
        plan = self.plan([entry("A-MC", "weight", "", "200")], {("A-MC", "測定日"): dt.date(2026, 11, 20)})
        self.assertEqual(([c.column for c in plan.fill], [c.column for c in plan.conflict]), (["重量_g"], ["測定日"]))

    def test_全乾は押したものだけを量った日で取り込む(self) -> None:
        drying = [entry("A-MC", "dry", "", "200", "2026-12-11T00:00:00.000Z"), entry("A-MC", "dry", "", "198.5", "2026-12-11T15:30:00.000Z")]
        plan = self.plan(drying)
        self.assertEqual((plan.fill, plan.problems), ([], []))
        done = entry("A-MC", "drydone", "", "198.5", "2026-12-14T00:00:00.000Z", note="2026-12-11T15:30:00.000Z")
        self.assertEqual({c.column: c.value for c in self.plan([*drying, done]).fill}, {"全乾重量_g": 198.5, "全乾日": dt.date(2026, 12, 12)})

    def test_全乾の取り消しとやり直し(self) -> None:
        first = entry("A-MC", "drydone", "", "198.5", "2026-12-12T00:00:00.000Z", note="2026-12-12T00:00:00.000Z")
        cancel = entry("A-MC", "drydone", "", "", "2026-12-13T00:00:00.000Z")
        second = entry("A-MC", "drydone", "", "198.1", "2026-12-14T00:00:00.000Z", note="2026-12-14T00:00:00.000Z")
        imported = {("A-MC", "全乾重量_g"): 198.5, ("A-MC", "全乾日"): dt.datetime(2026, 12, 12)}
        self.assertEqual(self.plan([first, cancel]).fill, [])
        self.assertEqual({c.column for c in self.plan([first, cancel], imported).conflict}, {"全乾重量_g", "全乾日"})
        plan = self.plan([first, cancel, second], imported)
        self.assertEqual(({c.column: c.value for c in plan.update}, plan.conflict), ({"全乾重量_g": 198.1, "全乾日": dt.date(2026, 12, 14)}, []))

    def test_手で入れた全乾重量は書き換えない(self) -> None:
        plan = self.plan([entry("A-MC", "drydone", "", "198", note="2026-12-12T00:00:00.000Z")], {("A-MC", "全乾重量_g"): 190})
        self.assertEqual((plan.fill, [c.column for c in plan.conflict]), ([], ["全乾重量_g"]))

    def test_縦圧縮の試験後の全乾は列がなければ知らせる(self) -> None:
        plan = self.plan([entry("A-C1-U", "drydone", "", "198", note="2026-12-12T00:00:00.000Z")])
        self.assertEqual(sorted(plan.problems), sorted([f"シート「縦圧縮」に「{column}」の列がないので、1体分を取り込みません（列を足せば取り込みます）" for column in ("全乾日", "全乾重量_g")]))

    def test_縦圧縮とブロックせん断の試験後の全乾を取り込む_せん断は階段の値を上下の両方に(self) -> None:
        make_workbook(self.path)
        book = load_workbook(self.path)
        for name in ("縦圧縮", "ブロックせん断"):
            column = book[name].max_column
            book[name].cell(1, column + 1).value, book[name].cell(1, column + 2).value = "全乾日", "全乾重量_g"
        log = [entry("A-C1-U", "dry", "", "20.1", "2026-12-24T00:00:00.000Z"), entry("A-C1-U", "drydone", "", "20.1", "2026-12-28T00:00:00.000Z", note="2026-12-27T00:00:00.000Z"),
               entry("A-B1", "dry", "", "150.5", "2026-12-24T00:00:00.000Z"), entry("A-B1", "drydone", "", "150.5", "2026-12-28T00:00:00.000Z", note="2026-12-27T00:00:00.000Z")]
        plan = importer.make_plan(log, book)
        self.assertEqual(plan.problems, [])
        expected = {}
        for piece, value in (("A-C1-U", 20.1), ("A-B1-U", 150.5), ("A-B1-L", 150.5)):
            expected[(piece, "全乾重量_g")], expected[(piece, "全乾日")] = value, dt.date(2026, 12, 27)
        self.assertEqual({(c.piece, c.column): c.value for c in plan.fill}, expected)

    def test_予定を動かした記録は取り込まず知らせもしない(self) -> None:
        plan = self.plan([entry("A-B1-U", "move", "2026-12-29", "2026-12-30"), entry("A-C1-U", "move", "2026-12-29", "2026-12-30")])
        self.assertEqual((plan.fill, plan.problems), ([], []))

    def test_ブロックせん断の全乾を接着層ごとに記録していたら知らせる(self) -> None:
        self.assertEqual(len(self.plan([entry("A-B1-U", "drydone", "", "75")]).problems), 1)

    def test_支圧の試験後の全乾は列がなければ列を足すよう知らせる(self) -> None:
        log = [entry("A-S1", "dry", "", "200", "2026-12-11T00:00:00.000Z"), entry("A-S1", "drydone", "", "198", note="2026-12-12T00:00:00.000Z")]
        plan = self.plan(log)
        self.assertEqual(plan.fill, [])
        self.assertEqual(sorted(plan.problems), sorted([f"シート「支圧」に「{column}」の列がないので、1体分を取り込みません（列を足せば取り込みます）" for column in ("全乾日", "全乾重量_g")]))

    def test_支圧の試験後の全乾は列があれば取り込む(self) -> None:
        make_workbook(self.path)
        book = load_workbook(self.path)
        book["支圧"].cell(1, 13).value, book["支圧"].cell(1, 14).value = "全乾日", "全乾重量_g"
        log = [entry("A-S1", "dry", "", "198", "2026-12-12T00:00:00.000Z"), entry("A-S1", "drydone", "", "198", "2026-12-14T00:00:00.000Z", note="2026-12-12T00:00:00.000Z")]
        plan = importer.make_plan(log, book)
        self.assertEqual(plan.problems, [])
        self.assertEqual({(c.piece, c.column): c.value for c in plan.fill}, {("A-S1", "全乾重量_g"): 198.0, ("A-S1", "全乾日"): dt.date(2026, 12, 12)})

    def test_加工の記録を取り消して記録し直すと加工日は新しい日になり試験しない片には書かない(self) -> None:
        wrong = entry("A", "detail", "tab", "1", "2026-12-15T03:00:00.000Z")
        cancel = entry("A", "detail", "tab", "", "2026-12-24T01:00:00.000Z")
        again = entry("A", "detail", "tab", "1", "2026-12-24T03:00:00.000Z")
        plan = self.plan([wrong, cancel, again], {("A-S2", "メモ"): "【なし】ShopBot加工の失敗"})
        self.assertEqual({(c.piece, c.column): c.value for c in plan.fill}, {("A-S1", "加工日"): dt.date(2026, 12, 24)})

    def test_φ12で試し直す片の加工日は半孔をあけた日でタブ取りの日ではない(self) -> None:
        log = [entry("A", "detail", "tab", "1", "2026-12-08T03:00:00.000Z"), entry("A", "detail", "hole12", "1", "2026-12-26T03:00:00.000Z")]
        self.assertEqual({(c.piece, c.column): c.value for c in self.plan(log).fill}, {
            ("A-S1", "加工日"): dt.date(2026, 12, 8), ("A-S2", "加工日"): dt.date(2026, 12, 8), ("A-S1-D12", "加工日"): dt.date(2026, 12, 26)})

    def test_新しい記録が正で同時刻は後の行(self) -> None:
        log = [entry("A-S1", "weight", "", "301", "2026-12-02T00:00:00.000Z"), entry("A-S1", "weight", "", "300", "2026-12-01T00:00:00.000Z"),
               entry("A-S2", "weight", "", "1.5"), entry("A-S2", "weight", "", "2.5")]
        self.assertEqual({c.piece: c.value for c in self.plan(log).fill}, {"A-S1": 301.0, "A-S2": 2.5})

    def test_取り消した記録は入れない(self) -> None:
        log = [entry("A-S1", "weight", "", "300"), entry("A-S1", "weight", "", "", "2026-12-02T00:00:00.000Z")]
        plan = self.plan(log)
        self.assertEqual((plan.fill, plan.conflict), ([], []))

    def test_加工日は詳細な加工を記録した日本の日付で試験ごとに違う(self) -> None:
        log = [entry("A", "detail", "tab", "1", "2026-12-08T15:30:00.000Z"), entry("A", "detail", "compression", "1", "2026-12-09T03:00:00.000Z"),
               entry("A", "shopbot", "", "1", "2026-12-07T03:00:00.000Z")]
        self.assertEqual({(c.piece, c.column): c.value for c in self.plan(log).fill}, {
            ("A-S1", "加工日"): dt.date(2026, 12, 9), ("A-S2", "加工日"): dt.date(2026, 12, 9), ("A-C1-U", "加工日"): dt.date(2026, 12, 9)})

    def test_加工日不明は入れない(self) -> None:
        self.assertEqual(self.plan([entry("A", "detail", "tab", "1", note="加工日不明")]).fill, [])

    def test_アプリより前に加工した条件は登録した日を加工日にしない(self) -> None:
        log = [entry("A", "detail", "tab", "1"), entry("A-S1", "weight", "", "300")]
        plan = self.plan(log, {("A-S1", "条件"): "OD-CLT-06", ("A-S2", "条件"): "NE-GLT"})
        self.assertEqual(self.cells(plan.fill), [("支圧", "A-S1", "重量_g", 300.0)])

    def test_同じ値が入っていれば何もしない(self) -> None:
        plan = self.plan([entry("A-S1", "weight", "", "300.50"), entry("A", "detail", "tab", "1")],
                         {("A-S1", "重量_g"): 300.5, ("A-S1", "加工日"): dt.datetime(2026, 12, 1), ("A-S2", "加工日"): dt.date(2026, 12, 1)})
        self.assertEqual((plan.fill, plan.update, plan.conflict), ([], [], []))

    def test_違う値が入っていれば書かずに知らせる(self) -> None:
        plan = self.plan([entry("A-S1", "weight", "", "300")], {("A-S1", "重量_g"): 310})
        self.assertEqual((plan.fill, plan.update, [(c.piece, c.current, c.value) for c in plan.conflict]), ([], [], [("A-S1", 310, 300.0)]))

    def test_前に取り込んだ値の測り直しは更新の候補にする(self) -> None:
        log = [entry("A-S1", "weight", "", "300", "2026-12-01T00:00:00.000Z"), entry("A-S1", "weight", "", "295", "2026-12-03T00:00:00.000Z")]
        plan = self.plan(log, {("A-S1", "重量_g"): 300})
        self.assertEqual((plan.fill, [(c.current, c.value) for c in plan.update], plan.conflict), ([], [(300, 295.0)], []))

    def test_前に取り込んだ値が後から取り消されたら知らせる(self) -> None:
        log = [entry("A-S1", "weight", "", "300"), entry("A-S1", "weight", "", "", "2026-12-02T00:00:00.000Z")]
        plan = self.plan(log, {("A-S1", "重量_g"): 300})
        self.assertEqual([(c.piece, c.current, c.value) for c in plan.conflict], [("A-S1", 300, None)])

    def test_文字が入ったセルも空欄とみなさない(self) -> None:
        plan = self.plan([entry("A-S1", "size", "width", "90")], {("A-S1", "幅_mm"): "測れず"})
        self.assertEqual((plan.fill, plan.conflict[0].current), ([], "測れず"))

    def test_分からない記録は無視せず知らせる(self) -> None:
        plan = self.plan([entry("X-S1", "weight", "", "300"), entry("A-S1", "weight", "", "abc"), entry("A-S1", "size", "height", "90"),
                          entry("A-S1", "size", "width", "-3"), entry("A-S1", "size", "length", "nan"), entry("TEST", "test", "", "1")])
        self.assertEqual((plan.fill, len(plan.problems)), ([], 5))

    def test_ブロックせん断の重量は階段の記録を上下両方の行に書く(self) -> None:
        plan = self.plan([entry("A-B1", "weight", "", "80.5")])
        self.assertEqual(sorted(self.cells(plan.fill)), [("ブロックせん断", "A-B1-L", "重量_g", 80.5), ("ブロックせん断", "A-B1-U", "重量_g", 80.5)])
        self.assertEqual(plan.problems, [])
        # 接着層ごとの重量の記録は取り込み先がないので知らせる
        self.assertEqual(len(self.plan([entry("A-B1-U", "weight", "", "80.5")]).problems), 1)

    def test_ブロックせん断の重量は列があれば入り_なければ知らせて続ける(self) -> None:
        log = [entry("A-B1", "weight", "", "80.5"), entry("A-S1", "weight", "", "300")]
        self.assertIn(("ブロックせん断", "A-B1-U", "重量_g", 80.5), self.cells(self.plan(log).fill))
        make_workbook(self.path, shear_weight=False)
        plan = importer.make_plan(log, load_workbook(self.path))
        self.assertEqual((self.cells(plan.fill), len(plan.problems)), ([("支圧", "A-S1", "重量_g", 300.0)], 1))
        self.assertIn("重量_g", plan.problems[0])

    def test_試験日と破壊形態と木部破断率が入る(self) -> None:
        log = [entry("A-S1", "test", "date", "2026-11-18"), entry("A-S1", "test", "mode", "めり込み"),
               entry("A-C1-U", "test", "date", "2026-12-02"), {**entry("A-C1-U", "test", "mode", "その他"), "note": "端部の圧壊"},
               entry("A-B1-U", "test", "date", "2026-12-02"), entry("A-B1-U", "test", "mode", "接着層"), entry("A-B1-U", "test", "woodfailure", "0")]
        self.assertEqual(sorted(self.cells(self.plan(log).fill)), sorted([
            ("支圧", "A-S1", "試験日", dt.date(2026, 11, 18)), ("支圧", "A-S1", "破壊形態", "めり込み"),
            ("縦圧縮", "A-C1-U", "試験日", dt.date(2026, 12, 2)), ("縦圧縮", "A-C1-U", "破壊形態", "その他（端部の圧壊）"),
            ("ブロックせん断", "A-B1-U", "試験日", dt.date(2026, 12, 2)), ("ブロックせん断", "A-B1-U", "破壊形態", "接着層"),
            ("ブロックせん断", "A-B1-U", "木部破断率_%", 0.0)]))

    def test_支圧の破壊形態の複数選択はそのまま書き_その他には内容を付ける(self) -> None:
        log = [entry("A-S1", "test", "date", "2026-12-26"), {**entry("A-S1", "test", "mode", "めり込み・接着層付近のせん断・その他"), "note": "端部の圧壊"}]
        self.assertIn(("支圧", "A-S1", "破壊形態", "めり込み・接着層付近のせん断・その他（端部の圧壊）"), self.cells(self.plan(log).fill))

    def test_手で入れた破壊形態と同じなら何もせず_違えば知らせる(self) -> None:
        log = [entry("A-S1", "test", "mode", "割裂"), entry("A-S2", "test", "mode", "めり込み")]
        plan = self.plan(log, {("A-S1", "破壊形態"): "割裂", ("A-S2", "破壊形態"): "割裂"})
        self.assertEqual((plan.fill, self.cells(plan.conflict)), ([], [("支圧", "A-S2", "破壊形態", "めり込み")]))

    def test_読めない試験日や木部破断率は知らせる(self) -> None:
        log = [entry("A-S1", "test", "date", "2026/11/18"), entry("A-B1-U", "test", "woodfailure", "120")]
        plan = self.plan(log)
        self.assertEqual((plan.fill, len(plan.problems)), ([], 2))

    def test_白塗り日は支圧と_ブロックせん断の階段の上下両方に入る(self) -> None:
        plan = self.plan([entry("A-S1", "paint", "date", "2026-11-24"), entry("A-B1", "paint", "date", "2026-11-25")])
        self.assertEqual(sorted(self.cells(plan.fill)), [("ブロックせん断", "A-B1-L", "白塗り日", dt.date(2026, 11, 25)),
                                                         ("ブロックせん断", "A-B1-U", "白塗り日", dt.date(2026, 11, 25)),
                                                         ("支圧", "A-S1", "白塗り日", dt.date(2026, 11, 24))])
        self.assertEqual(plan.problems, [])

    def test_ゲージ貼りは日と枚数_理由はメモの後ろに足す(self) -> None:
        plan = self.plan([entry("A-C1-U", "gauge", "faces", "1", note="B面に節"), entry("A-C1-U", "gauge", "date", "2026-12-01"),
                          entry("A-C1-U", "test", "memo", "節から割れ")], {("A-C1-U", "メモ"): "手書きのメモ"})
        self.assertEqual(sorted(self.cells(plan.fill)), [("縦圧縮", "A-C1-U", "ゲージ枚数", 1), ("縦圧縮", "A-C1-U", "ゲージ貼り日", dt.date(2026, 12, 1)),
                                                         ("縦圧縮", "A-C1-U", "メモ", "手書きのメモ／試験時：節から割れ／ゲージ：B面に節")])
        self.assertEqual(plan.problems, [])

    def test_メモは足した内容があれば何もせず_違えば知らせる(self) -> None:
        log = [entry("A-S1", "test", "memo", "節から割れ")]
        self.assertEqual(self.plan(log, {("A-S1", "メモ"): "a／試験時：節から割れ"}).fill, [])
        plan = self.plan(log, {("A-S1", "メモ"): "a／試験時：別の内容"})
        self.assertEqual(plan.fill, [])
        self.assertEqual(len(plan.problems), 1)
        self.assertEqual(self.cells(self.plan(log).fill), [("支圧", "A-S1", "メモ", "試験時：節から割れ")])

    def test_ゲージを貼らないときは枚数0だけ(self) -> None:
        plan = self.plan([entry("A-C1-U", "gauge", "faces", "0", note="両面に節")])
        self.assertEqual(sorted(self.cells(plan.fill)), [("縦圧縮", "A-C1-U", "ゲージ枚数", 0), ("縦圧縮", "A-C1-U", "メモ", "ゲージ：両面に節")])

    def test_試験片IDの重複や列の不足は中止(self) -> None:
        make_workbook(self.path)
        book = load_workbook(self.path)
        book["支圧"]["A3"] = "A-S1"
        with self.assertRaises(SystemExit):
            importer.make_plan([], book)
        book = load_workbook(self.path)
        book["支圧"]["F1"] = "よこ"
        with self.assertRaises(SystemExit):
            importer.make_plan([], book)

    def test_書き込むと狙ったセルだけが変わりバックアップが残る(self) -> None:
        log = [entry("A-S1", "weight", "", "300.5"), entry("A", "detail", "tab", "1")]
        plan = self.plan(log, {("A-S2", "メモ"): "手書き", ("B-S1", "重量_g"): 123})
        before = self.path.read_bytes()
        backup = importer.write(self.path, plan.fill)
        self.assertEqual(backup.read_bytes(), before)
        sheet = load_workbook(self.path)["支圧"]
        self.assertEqual((sheet["I2"].value, sheet["D2"].value, sheet["D2"].number_format), (300.5, dt.datetime(2026, 12, 1), "yyyy/mm/dd"))
        self.assertEqual((sheet["J3"].value, sheet["I4"].value, sheet["I3"].value), ("手書き", 123, None))
        self.assertEqual((sheet.freeze_panes, len(sheet.data_validations.dataValidation)), ("B2", 1))
        self.assertEqual(load_workbook(self.path)["含水率"]["I2"].value, '=IF(ISNUMBER(F2),F2,"")')
        again = importer.make_plan(log, load_workbook(self.path))
        self.assertEqual((again.fill, again.update, again.conflict), ([], [], []))

    def test_Excelで開いている間と途中で変わったときは書かない(self) -> None:
        plan = self.plan([entry("A-S1", "weight", "", "300")])
        lock = self.path.with_name("~$" + self.path.name)
        lock.write_text("")
        with self.assertRaises(SystemExit):
            importer.write(self.path, plan.fill)
        lock.unlink()
        before = self.path.read_bytes()
        with self.assertRaises(SystemExit):
            importer.write(self.path, plan.fill, expected=b"other")
        self.assertEqual(self.path.read_bytes(), before)

    def test_書く直前に埋まっていたセルは上書きしない(self) -> None:
        plan = self.plan([entry("A-S1", "weight", "", "300")])
        make_workbook(self.path, {("A-S1", "重量_g"): 999})
        with self.assertRaises(SystemExit):
            importer.write(self.path, plan.fill)
        self.assertEqual(load_workbook(self.path)["支圧"]["I2"].value, 999)

    def test_記録の一覧でないものは受け付けない(self) -> None:
        for bad in [{"status": "error"}, {"status": "success", "data": [{"specimen_id": "A"}]}, {"status": "success"},
                    {"status": "success", "data": [entry("A-S1", "weight", at="きのう")]}]:
            with self.assertRaises(SystemExit):
                importer.check_log(bad)
        self.assertEqual(len(importer.check_log({"status": "success", "data": [entry("A-S1", "weight")]})), 1)


if __name__ == "__main__":
    unittest.main()
