"""試験片一覧.xlsx の4シートから、入力ページ（strength.html）が読む data/strength_pieces.json を作る。

公開リポジトリに置くので、作成時に決まっている列だけを書き出し、重量・寸法などの測定値は入れない。
processed_hint は「重量が1体でも入っているパネル」（加工済みの候補）で、値そのものは含まない。

使い方（WebApp のフォルダで）
    ..\\..\\.venv\\Scripts\\python scripts\\export_strength_pieces.py
試験片一覧の割付が変わったら、export_bearing_pieces.py と一緒に実行し直して commit・push する。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pandas as pd

SOURCE = Path(r"L:\My Drive\Labo\Master_Thesis\data\Strength_Test\試験片一覧.xlsx")
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "strength_pieces.json"
# アプリの対象から外す条件。xlsxの行と Strength_Log の記録は残るので、ここから消して書き出し直せば元に戻る
EXCLUDED_CONDITIONS = {
    "NE-CLT（追加）": "時間が足りないため取りやめ（2026-11-30 矢野さん）。CC-CLT-12-01〜03",
}
# 試験しない試験片（紛失・加工中の破損など）。研究課がxlsxのメモの先頭に付ける目印（2026-12-02〜）
DROPPED_MARK = "【なし】"
SHEETS = ["支圧", "縦圧縮", "ブロックせん断", "含水率"]
# φ16で試験した支圧の片の隣の面に、φ12の半孔をあけて試し直す片（2026-12-23 研究課_GLT強軸割裂）。IDは「元の試験片ID-D12」
RETEST_SUFFIX = "-D12"


def is_dropped(note: str) -> bool:
    return str(note).strip().startswith(DROPPED_MARK)


def main() -> None:
    lock_file = SOURCE.with_name("~$" + SOURCE.name)
    if lock_file.exists():
        sys.exit(f"{SOURCE.name} が Excel で開かれています。閉じてから実行してください。")

    pieces: list[dict] = []
    processed_panels: set[str] = set()
    dropped: list[str] = []
    for sheet in SHEETS:
        table = pd.read_excel(SOURCE, sheet_name=sheet, dtype=str).fillna("")
        for _, row in table[table["試験片ID"] != ""].iterrows():
            if row["条件"] in EXCLUDED_CONDITIONS:
                continue
            if is_dropped(row.get("メモ", "")):
                dropped.append(row["試験片ID"])
                continue
            panel = row["暴露試験体ID"]
            pieces.append({
                "id": row["試験片ID"], "panel": panel, "condition": row["条件"], "test": sheet,
                # 入力ミスの確認で比べる相手（支圧は方向、縦圧縮・せん断は層が同じもの）
                "group": row.get("加力方向", "") or row.get("層", ""),
                "label": row["試験片ID"].removeprefix(panel + "-"),
                "position": row.get("切り出し位置", ""), "dic": row.get("DIC", "") == "○",
                # ひずみゲージを貼る縦圧縮（2026-12-02）
                "gauge": row.get("ゲージ", "") == "○",
            })
            if row.get("重量_g", ""):
                processed_panels.add(panel)

    # 試し直す片は元の片と結び付ける。元の片は試験後に乾かさない（φ12の試験の後に、試し直す片のほうで乾かす）
    by_id = {piece["id"]: piece for piece in pieces}
    for piece in pieces:
        if piece["id"].endswith(RETEST_SUFFIX):
            origin = piece["id"].removesuffix(RETEST_SUFFIX)
            if origin not in by_id:
                sys.exit(f"{piece['id']} の元の試験片 {origin} が一覧にありません")
            piece["retest_of"] = origin
            by_id[origin]["retested"] = True

    ids = [piece["id"] for piece in pieces]
    duplicated = sorted({piece_id for piece_id in ids if ids.count(piece_id) > 1})
    if duplicated:
        sys.exit(f"試験片IDが重複しています: {duplicated}")
    OUTPUT.write_text(json.dumps({"source": SOURCE.name, "processed_hint": sorted(processed_panels), "pieces": pieces},
                                 ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{len(pieces)} 片（{len({piece['panel'] for piece in pieces})} パネル）、加工済みの候補 {len(processed_panels)} パネル → {OUTPUT}")
    if dropped:
        print(f"試験しない（メモが{DROPPED_MARK}）ので除いた {len(dropped)} 片: {', '.join(dropped)}")


if __name__ == "__main__":
    main()
