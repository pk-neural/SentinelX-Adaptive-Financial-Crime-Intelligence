from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"


def _run(tmp_path: Path) -> tuple[subprocess.CompletedProcess[str], Path]:
    tmp_path.mkdir(parents=True, exist_ok=True)
    config = json.loads((ROOT / "configs" / "evaluation.json").read_text())
    out = tmp_path / "evaluation.json"
    config["output"] = str(out)
    config_path = tmp_path / "evaluation.json"
    config_path.write_text(json.dumps(config))
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "evaluate.py"), "--config", str(config_path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return proc, out


def test_evaluation_script_writes_real_metrics(tmp_path: Path) -> None:
    proc, out = _run(tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert out.exists()
    result = json.loads(out.read_text())

    frame = pd.read_csv(ARTIFACTS / "sentinelx_top_alerts.csv")
    cohort = result["cohort_metrics"]
    assert cohort["n_rows"] == len(frame) == 2000
    assert cohort["positives"] == int(frame["Is Laundering"].sum()) == 569

    ranked = frame.sort_values("risk_score", ascending=False)
    for row in cohort["top_k"]:
        expected = int(ranked.head(row["k"])["Is Laundering"].sum())
        assert row["positives"] == expected
        assert row["precision"] == round(expected / row["k"], 6)

    assert 0.0 <= cohort["roc_auc"] <= 1.0
    assert 0.0 <= cohort["average_precision"] <= 1.0
    sweep = cohort["threshold_sweep"]
    assert len(sweep) == len(result["config"]["thresholds"])
    for row in sweep:
        confusion = row["confusion"]
        assert confusion["tp"] + confusion["fp"] + confusion["tn"] + confusion["fn"] == 2000

    supplied_raw = json.loads((ARTIFACTS / "sentinelx_metrics.json").read_text())
    supplied = result["supplied_metrics"]
    assert supplied["val_pr_auc"] == supplied_raw["val_pr_auc"]
    assert supplied["test_pr_auc"] == supplied_raw["test_pr_auc"]
    assert supplied["test_roc_auc"] == supplied_raw["test_roc_auc"]
    assert supplied["top_features"] == supplied_raw["top_features"]
    assert supplied["recomputed_here"] is False


def test_model_export_loads_and_metrics_are_deterministic(tmp_path: Path) -> None:
    first, out_a = _run(tmp_path / "a")
    second, out_b = _run(tmp_path / "b")
    assert first.returncode == 0, first.stderr
    assert second.returncode == 0, second.stderr
    result_a = json.loads(out_a.read_text())
    result_b = json.loads(out_b.read_text())
    for result in (result_a, result_b):
        result["config"].pop("output")
    assert result_a == result_b
    result = result_a
    model = result["model_check"]
    assert model["loaded_with_xgboost"] is True
    assert model["error"] is None
    assert model["num_feature"] == 53
    assert model["num_boosted_rounds"] == 400
    assert model["objective"] == "binary:logistic"

    committed = json.loads((ARTIFACTS / "sentinelx_evaluation_metrics.json").read_text())
    assert committed["cohort_metrics"] == result["cohort_metrics"]
    assert committed["model_check"] == result["model_check"]
