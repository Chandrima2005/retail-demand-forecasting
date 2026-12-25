"""Turn forecasts into weekly orders and count lost sales and waste.

Assumptions: stores order once a week, unsold food is thrown away at the end
of the week, and recorded sales stand in for true demand. M5 has no stock
data, so this is a simulation and not a measured saving.
"""
import numpy as np
import pandas as pd

from demand.baseline import FOLD_STARTS
from demand.predict import PREDICTIONS_PATH

MODELS = ["seasonal_naive", "moving_average", "lightgbm"]
TARGET_FILL_RATE = 0.95


def weekly_totals(df: pd.DataFrame) -> pd.DataFrame:
    """Sum daily sales and forecasts into 7-day order periods."""
    days = (df["date"] - pd.to_datetime(df["fold"])).dt.days
    keys = ["fold", "store_id", "item_id"]
    totals = df.assign(week=days // 7).groupby(keys + ["week"], as_index=False)
    return totals[["units", *MODELS]].sum()


def order_quantity(forecast: pd.Series, safety: float) -> pd.Series:
    """Forecast plus safety stock that grows with the square root of demand.

    The extra 1 gives products with a zero forecast some safety stock too.
    Without it, one method could only reach the target by over-ordering the rest.
    """
    return np.ceil(forecast + safety * np.sqrt(forecast + 1))


def score_orders(sold: pd.Series, ordered: pd.Series) -> dict[str, float]:
    lost = (sold - ordered).clip(lower=0).sum()
    waste = (ordered - sold).clip(lower=0).sum()
    return {
        "fill_rate": float(1 - lost / sold.sum()),
        "lost_units": int(lost),
        "waste_units": int(waste),
    }


def calibrate_safety(weekly: pd.DataFrame, model: str) -> float:
    """Smallest safety level that reaches the target fill rate."""
    for safety in np.arange(0, 20, 0.05):
        orders = order_quantity(weekly[model], safety)
        if score_orders(weekly["units"], orders)["fill_rate"] >= TARGET_FILL_RATE:
            return float(safety)
    raise ValueError(f"{model} cannot reach a {TARGET_FILL_RATE:.0%} fill rate")


def run_simulation(predictions: pd.DataFrame) -> pd.DataFrame:
    """Set safety stock on the earlier windows, then score on the last one."""
    weekly = weekly_totals(predictions)
    is_test = weekly["fold"] == FOLD_STARTS[-1]
    rows = []
    for model in MODELS:
        safety = calibrate_safety(weekly[~is_test], model)
        orders = order_quantity(weekly.loc[is_test, model], safety)
        score = score_orders(weekly.loc[is_test, "units"], orders)
        rows.append({"model": model, "safety": round(safety, 2), **score})
    return pd.DataFrame(rows)


def main() -> None:
    results = run_simulation(pd.read_parquet(PREDICTIONS_PATH))
    print(results.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
