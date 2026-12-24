"""Score simple baselines on three 28-day windows."""
from pathlib import Path

import duckdb
import pandas as pd

from demand.metrics import bias, store_mape, wape

DB_PATH = Path("data/demand.duckdb")
FOLD_STARTS = ["2016-02-29", "2016-03-28", "2016-04-25"]
MODELS = ["seasonal_naive", "moving_average"]

# Seasonal naive: same weekday in the last week before the window starts
FOLD_SQL = """
SELECT
    f.store_id,
    f.item_id,
    f.date,
    f.units,
    COALESCE(past.units, 0)     AS seasonal_naive,
    COALESCE(f.roll_mean_28, 0) AS moving_average
FROM features f
LEFT JOIN features past
    ON  past.item_id  = f.item_id
    AND past.store_id = f.store_id
    AND past.date     = f.date - (7 * ((f.date - $start::DATE) // 7 + 1))::INT
WHERE f.date BETWEEN $start::DATE AND $start::DATE + 27
"""


def main() -> None:
    rows = []
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        for start in FOLD_STARTS:
            fold = con.execute(FOLD_SQL, {"start": start}).df()
            for model in MODELS:
                rows.append(
                    {
                        "fold": start,
                        "model": model,
                        "n_rows": len(fold),
                        "wape": wape(fold["units"], fold[model]),
                        "bias": bias(fold["units"], fold[model]),
                        "store_mape": store_mape(fold, model),
                    }
                )
    results = pd.DataFrame(rows)
    print(results.round(3).to_string(index=False))
    print()
    print(results.groupby("model")[["wape", "bias", "store_mape"]].mean().round(3))


if __name__ == "__main__":
    main()