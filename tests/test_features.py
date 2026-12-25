"""The feature SQL must never use sales from the last 28 days."""
from pathlib import Path

import duckdb
import pandas as pd
import pytest

FEATURES_SQL = Path("sql/02_features.sql")
LAUNCH_DAY = 30


def build_features(units_on_last_day: int) -> pd.DataFrame:
    con = duckdb.connect()
    con.execute(
        """
        CREATE TABLE daily_sales AS
        SELECT
            'ITEM' AS item_id,
            'CA_1' AS store_id,
            DATE '2015-01-01' + d::INT AS date,
            CASE WHEN d < $launch THEN 0
                 WHEN d = 199 THEN $last
                 ELSE d END::BIGINT AS units,
            CASE WHEN d >= $launch THEN 2.0 END AS sell_price,
            NULL::VARCHAR AS event_name,
            0::BIGINT AS is_snap
        FROM range(200) t(d)
        """,
        {"launch": LAUNCH_DAY, "last": units_on_last_day},
    )
    con.execute(FEATURES_SQL.read_text())
    return con.sql("SELECT * FROM features ORDER BY date").df()


@pytest.fixture(scope="module")
def features() -> pd.DataFrame:
    return build_features(units_on_last_day=199)


def test_days_before_launch_are_removed(features):
    assert len(features) == 200 - LAUNCH_DAY


def test_lag_is_exactly_28_days_old(features):
    assert features["lag_28"].isna().sum() == 28
    assert (features["units"] - features["lag_28"]).dropna().eq(28).all()


def test_weekly_average_ends_28_days_ago(features):
    # Units equal the day number, so days 165 to 171 average 168
    assert features["roll_mean_7"].iloc[-1] == pytest.approx(168)


def test_todays_sales_do_not_change_any_feature(features):
    changed = build_features(units_on_last_day=9999)
    pd.testing.assert_frame_equal(
        features.drop(columns="units"), changed.drop(columns="units")
    )
