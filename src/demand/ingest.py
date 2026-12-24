"""Load raw M5 files into DuckDB and check the result."""
from pathlib import Path

import duckdb

DB_PATH = Path("data/demand.duckdb")
STAGING_SQL = Path("sql/01_staging.sql")

CHECKS = """
SELECT
    COUNT(*)                                             AS n_rows,
    COUNT(*) - COUNT(DISTINCT (item_id, store_id, date)) AS duplicates,
    MIN(date)                                            AS first_day,
    MAX(date)                                            AS last_day,
    ROUND(AVG((units = 0)::INT), 3)                      AS zero_share,
    ROUND(AVG((sell_price IS NULL)::INT), 3)             AS no_price_share
FROM daily_sales
"""


def main() -> None:
    with duckdb.connect(str(DB_PATH)) as con:
        con.execute(STAGING_SQL.read_text())
        print(con.sql(CHECKS).df().T)


if __name__ == "__main__":
    main()