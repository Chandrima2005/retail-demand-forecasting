"""Check new data for drift and rising forecast error.

Each 28-day window is treated as a new batch of data. Input drift is measured
with PSI against the 91 days before it. Forecast error is compared with the
average error of the earlier windows.
"""
import duckdb
import numpy as np
import pandas as pd

from demand.baseline import DB_PATH, FOLD_STARTS
from demand.metrics import bias, wape
from demand.predict import PREDICTIONS_PATH

DRIFT_FEATURES = ["lag_28", "roll_mean_28", "sell_price", "price_change_28"]
REFERENCE_DAYS = 91
PSI_LIMIT = 0.2
ERROR_LIMIT = 1.10
BIAS_LIMIT = 0.10


def psi(reference: pd.Series, current: pd.Series, bins: int = 10) -> float:
    """Population Stability Index: 0 means the two samples look the same."""
    reference, current = reference.dropna(), current.dropna()
    edges = np.unique(reference.quantile(np.linspace(0, 1, bins + 1)))
    inner = edges[1:-1]
    size = len(inner) + 1
    old = np.bincount(np.searchsorted(inner, reference, side="right"), minlength=size)
    new = np.bincount(np.searchsorted(inner, current, side="right"), minlength=size)
    # A small floor avoids dividing by zero in empty bins
    old_share = np.clip(old / old.sum(), 1e-4, None)
    new_share = np.clip(new / new.sum(), 1e-4, None)
    return float(((new_share - old_share) * np.log(new_share / old_share)).sum())


def check_drift(features: pd.DataFrame, start: str) -> list[dict]:
    first_day = pd.Timestamp(start)
    days = (features["date"] - first_day).dt.days
    reference = features[days.between(-REFERENCE_DAYS, -1)]
    current = features[days.between(0, 27)]
    checks = []
    for name in DRIFT_FEATURES:
        value = psi(reference[name], current[name])
        checks.append(
            {
                "window": start,
                "check": f"Drift in {name}",
                "value": round(value, 3),
                "limit": PSI_LIMIT,
                "alert": value > PSI_LIMIT,
            }
        )
    return checks


def check_error(predictions: pd.DataFrame, start: str) -> list[dict]:
    current = predictions[predictions["fold"] == start]
    earlier = predictions[predictions["fold"] < start]
    current_bias = bias(current["units"], current["lightgbm"])
    checks = [
        {
            "window": start,
            "check": "Forecast bias",
            "value": round(float(current_bias), 3),
            "limit": BIAS_LIMIT,
            "alert": bool(abs(current_bias) > BIAS_LIMIT),
        }
    ]
    if not earlier.empty:
        past = [wape(g["units"], g["lightgbm"]) for _, g in earlier.groupby("fold")]
        limit = float(np.mean(past)) * ERROR_LIMIT
        current_wape = wape(current["units"], current["lightgbm"])
        checks.append(
            {
                "window": start,
                "check": "Forecast error (WAPE)",
                "value": round(float(current_wape), 3),
                "limit": round(limit, 3),
                "alert": bool(current_wape > limit),
            }
        )
    return checks


def load_drift_features() -> pd.DataFrame:
    columns = ", ".join(DRIFT_FEATURES)
    query = f"SELECT date, {columns} FROM features WHERE date >= '2015-10-01'"
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        return con.sql(query).df()


def run_checks() -> pd.DataFrame:
    features = load_drift_features()
    predictions = pd.read_parquet(PREDICTIONS_PATH)
    checks = []
    for start in FOLD_STARTS:
        checks += check_error(predictions, start) + check_drift(features, start)
    return pd.DataFrame(checks)


def main() -> None:
    checks = run_checks()
    print(checks.to_string(index=False))
    print(f"\n{int(checks['alert'].sum())} alert(s) out of {len(checks)} checks")


if __name__ == "__main__":
    main()
