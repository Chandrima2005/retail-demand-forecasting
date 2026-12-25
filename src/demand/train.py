"""Train LightGBM, score it on three windows and log the run to MLflow."""
import argparse

import duckdb
import lightgbm as lgb
import mlflow
import pandas as pd

from demand.baseline import DB_PATH, FOLD_STARTS
from demand.metrics import bias, store_mape, wape

TRACKING_URI = "sqlite:///mlflow.db"
EXPERIMENT = "demand-forecasting"
TRAIN_FROM = "2014-01-01"
CATEGORICAL = ["item_id", "store_id", "event_name"]
FEATURES = CATEGORICAL + [
    "lag_28",
    "lag_35",
    "roll_mean_7",
    "roll_mean_28",
    "sell_price",
    "price_change_28",
    "weekday",
    "month",
    "is_snap",
]
PARAMS = {
    "objective": "tweedie",
    "tweedie_variance_power": 1.1,
    "learning_rate": 0.05,
    "num_leaves": 127,
    "min_data_in_leaf": 100,
    "seed": 42,
    "num_threads": 4,
    "verbosity": -1,
}
NUM_ROUNDS = 400


def show_progress(env) -> None:
    done = env.iteration + 1
    if done % 50 == 0:
        print(f"  round {done}/{env.end_iteration}", flush=True)


def load_features() -> pd.DataFrame:
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        df = con.execute(
            """
            SELECT *
            FROM features
            WHERE date >= $start::DATE
            ORDER BY item_id, store_id, date
            """,
            {"start": TRAIN_FROM},
        ).df()
    df[CATEGORICAL] = df[CATEGORICAL].astype("category")
    return df


def fit_model(df: pd.DataFrame, start: str) -> lgb.Booster:
    """Train only on days before start."""
    train = df[df["date"] < pd.Timestamp(start)]
    data = lgb.Dataset(train[FEATURES], label=train["units"])
    return lgb.train(
        PARAMS,
        data,
        num_boost_round=NUM_ROUNDS,
        callbacks=[show_progress],
    )


def select_window(df: pd.DataFrame, start: str) -> pd.DataFrame:
    """Return the 28 days beginning at start."""
    first_day = pd.Timestamp(start)
    last_day = first_day + pd.Timedelta(days=27)
    return df[df["date"].between(first_day, last_day)].copy()


def train_and_predict(df: pd.DataFrame, start: str) -> pd.DataFrame:
    model = fit_model(df, start)
    window = select_window(df, start)
    window["lightgbm"] = model.predict(window[FEATURES])
    return window


def run_backtest(df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for start in FOLD_STARTS:
        test = train_and_predict(df, start)
        rows.append(
            {
                "fold": start,
                "wape": wape(test["units"], test["lightgbm"]),
                "bias": bias(test["units"], test["lightgbm"]),
                "store_mape": store_mape(test, "lightgbm"),
            }
        )
        print(f"{start} done")
    return pd.DataFrame(rows).set_index("fold")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", required=True, help="Name of this experiment")
    args = parser.parse_args()

    mlflow.set_tracking_uri(TRACKING_URI)
    mlflow.set_experiment(EXPERIMENT)
    with mlflow.start_run(run_name=args.name):
        mlflow.log_params(PARAMS)
        mlflow.log_param("num_rounds", NUM_ROUNDS)
        mlflow.log_param("train_from", TRAIN_FROM)
        mlflow.log_param("features", ", ".join(FEATURES))

        results = run_backtest(load_features())
        # Choose models on the first two windows; the last is the final test
        validation = results.iloc[:-1].mean()
        final_test = results.iloc[-1]
        mlflow.log_metrics({f"val_{k}": v for k, v in validation.items()})
        mlflow.log_metrics({f"test_{k}": v for k, v in final_test.items()})

    print(results.round(3))
    print("\nValidation average (use this to choose models)")
    print(validation.round(3).to_string())


if __name__ == "__main__":
    main()
