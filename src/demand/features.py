"""Build the model feature table in DuckDB and check for leakage."""
from pathlib import Path

import duckdb

DB_PATH = Path("data/demand.duckdb")
FEATURES_SQL = Path("sql/02_features.sql")

CHECKS = """
SELECT
    COUNT(*)                                               AS n_rows,
    COUNT(*) FILTER (f.lag_28 IS DISTINCT FROM past.units) AS wrong_lags,
    ROUND(AVG((f.lag_28 IS NULL)::INT), 3)                 AS no_lag_share
FROM features f
LEFT JOIN features past
    ON  past.item_id  = f.item_id
    AND past.store_id = f.store_id
    AND past.date     = f.date - 28
"""


def main() -> None:
    with duckdb.connect(str(DB_PATH)) as con:
        con.execute(FEATURES_SQL.read_text())
        print(con.sql(CHECKS).df().T)


if __name__ == "__main__":
    main()