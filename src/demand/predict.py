"""Forecast every window with every model and explain the latest forecast."""
from pathlib import Path

import duckdb
import lightgbm as lgb
import numpy as np
import pandas as pd

from demand.baseline import DB_PATH, FOLD_SQL, FOLD_STARTS
from demand.train import FEATURES, fit_model, load_features, select_window

PREDICTIONS_PATH = Path("data/predictions.parquet")
IMPORTANCE_PATH = Path("data/importance.parquet")
DRIVERS_PATH = Path("data/drivers.parquet")
KEYS = ["store_id", "item_id", "date"]


def shap_values(model: lgb.Booster, window: pd.DataFrame) -> pd.DataFrame:
    """SHAP values per row. LightGBM computes them itself, on the log scale."""
    values = model.predict(window[FEATURES], pred_contrib=True)
    # The last column is the average prediction, not a feature
    return pd.DataFrame(values[:, :-1], columns=FEATURES, index=window.index)


def global_importance(shap: pd.DataFrame) -> pd.DataFrame:
    """Average size of each feature's effect, largest first."""
    importance = shap.abs().mean().sort_values(ascending=False)
    return importance.rename_axis("feature").reset_index(name="importance")


def series_drivers(shap: pd.DataFrame, window: pd.DataFrame) -> pd.DataFrame:
    """Average effect of each feature per product and store, as a % change."""
    keys = [window["store_id"].astype(str), window["item_id"].astype(str)]
    effects = np.exp(shap.groupby(keys).mean()) - 1
    return effects.rename_axis(columns="feature").stack().reset_index(name="effect")


def main() -> None:
    df = load_features()
    windows = []
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        for start in FOLD_STARTS:
            print(f"Training for the window starting {start}")
            model = fit_model(df, start)
            window = select_window(df, start)
            window["lightgbm"] = model.predict(window[FEATURES])

            baselines = con.execute(FOLD_SQL, {"start": start}).df()
            forecasts = window[KEYS + ["lightgbm"]].astype(
                {"store_id": str, "item_id": str}
            )
            merged = baselines.merge(forecasts, on=KEYS, validate="one_to_one")
            windows.append(merged.assign(fold=start))

    pd.concat(windows).to_parquet(PREDICTIONS_PATH, index=False)

    # model and window now hold the latest period
    shap = shap_values(model, window)
    importance = global_importance(shap)
    importance.to_parquet(IMPORTANCE_PATH, index=False)
    series_drivers(shap, window).to_parquet(DRIVERS_PATH, index=False)

    print("\nWhat drives the forecast (mean absolute SHAP value)")
    print(importance.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
