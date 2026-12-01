"""Compare branch-wise ranked hits from exported fixtures."""

import argparse
import json
from pathlib import Path

import polars as pl


def compare(fixture: dict) -> pl.DataFrame:
    k = fixture["k"]
    if not isinstance(k, int) or k < 1:
        raise ValueError("k must be a positive integer")

    rows = []
    for case in fixture["cases"]:
        expected = set(case["expected"])
        if not expected:
            continue
        for model, ranking in case["rankings"].items():
            predicted = set(ranking[:k])
            rows.append({
                "branch": case["branch"],
                "model": model,
                "hits": len(expected & predicted),
                "expected": len(expected),
            })
    if not rows:
        raise ValueError("no labeled cases")
    return pl.DataFrame(rows).with_columns(
        (pl.col("hits") / pl.col("expected")).alias(f"recall_at_{k}")
    ).sort("branch", "model")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    args = parser.parse_args()
    fixture = json.loads(args.fixture.read_text(encoding="utf-8"))
    if fixture.get("synthetic"):
        print("Synthetic fixture only. Results are not estimates for real accounts.")
    print(compare(fixture).write_csv(), end="")


if __name__ == "__main__":
    main()
