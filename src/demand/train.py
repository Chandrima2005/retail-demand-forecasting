"""Train LightGBM and score it on the same windows as the baselines."""
import duckdb
import lightgbm as lgb
import pandas as pd

from demand.baseline import DB_PATH, FOLD_STARTS
from demand.metrics import bias, store_mape, wape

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


# NEW: print progress every 50 rounds
def show_progress(env) -> None:
    done = env.iteration + 1
    if done % 50 == 0:
        print(f"  round {done}/{env.end_iteration}", flush=True)


def load_features() -> pd.DataFrame:
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        df = con.execute(
            "SELECT * FROM features WHERE date >= $start::DATE",
            {"start": TRAIN_FROM},
        ).df()
    df[CATEGORICAL] = df[CATEGORICAL].astype("category")
    return df


def train_and_predict(df: pd.DataFrame, start: str) -> pd.DataFrame:
    """Train on days before start, then forecast the next 28 days."""
    first_day = pd.Timestamp(start)
    last_day = first_day + pd.Timedelta(days=27)
    train = df[df["date"] < first_day]
    test = df[df["date"].between(first_day, last_day)].copy()

    data = lgb.Dataset(train[FEATURES], label=train["units"])
    # NEW: callbacks shows progress while training
    model = lgb.train(
        PARAMS,
        data,
        num_boost_round=NUM_ROUNDS,
        callbacks=[show_progress],
    )
    test["lightgbm"] = model.predict(test[FEATURES])
    return test


def main() -> None:
    df = load_features()
    rows = []
    for start in FOLD_STARTS:
        test = train_and_predict(df, start)
        rows.append(
            {
                "fold": start,
                "n_rows": len(test),
                "wape": wape(test["units"], test["lightgbm"]),
                "bias": bias(test["units"], test["lightgbm"]),
                "store_mape": store_mape(test, "lightgbm"),
            }
        )
        print(f"{start} done")
    results = pd.DataFrame(rows)
    print(results.round(3).to_string(index=False))
    print()
    print(results[["wape", "bias", "store_mape"]].mean().round(3))


if __name__ == "__main__":
    main()