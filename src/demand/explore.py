"""Summaries for the order planner, sales patterns and accuracy breakdown.

Everything here is a total or an average across products, so no item-level
sales are published.
"""
import duckdb
import numpy as np
import pandas as pd

from demand.baseline import DB_PATH, FOLD_STARTS
from demand.metrics import wape
from demand.simulate import MODELS, order_quantity, score_orders, weekly_totals

TARGETS = [t / 100 for t in range(80, 100)]
SAFETY_LEVELS = np.arange(0, 25, 0.1)
PREVIOUS_FOLD = FOLD_STARTS[-2]
SPEED_LIMITS = [-np.inf, 0.5, 2, 10, np.inf]
SPEED_NAMES = [
    "Under 1 unit every 2 days",
    "Up to 2 units a day",
    "2 to 10 units a day",
    "Over 10 units a day",
]
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def safety_by_target(weekly: pd.DataFrame) -> list[float | None]:
    """Spare stock level that met each share of demand in the earlier windows."""
    levels = np.arange(0, 40, 0.05)
    met = [
        score_orders(weekly["units"], order_quantity(weekly["lightgbm"], s))["fill_rate"]
        for s in levels
    ]
    # Demand met only rises with spare stock, so the first match is the smallest
    first = np.searchsorted(met, TARGETS)
    return [round(float(levels[i]), 2) if i < len(levels) else None for i in first]


def waste_by_target(weekly: pd.DataFrame, model: str) -> list[int | None]:
    """Waste at the smallest spare stock that meets each share of demand."""
    waste: list[int | None] = []
    levels = iter(SAFETY_LEVELS)
    score = {"fill_rate": -1.0, "waste_units": 0}
    for target in TARGETS:
        while score["fill_rate"] < target:
            safety = next(levels, None)
            if safety is None:
                break
            orders = order_quantity(weekly[model], safety)
            score = score_orders(weekly["units"], orders)
        waste.append(score["waste_units"] if score["fill_rate"] >= target else None)
    return waste


def planner(predictions: pd.DataFrame) -> dict:
    """Demand met against waste on the final window, for each store."""
    latest = predictions[predictions["fold"] == FOLD_STARTS[-1]]
    weekly = weekly_totals(latest)
    groups = {"all": weekly, **dict(list(weekly.groupby("store_id")))}
    stores = {
        name: {
            "sold": int(group["units"].sum()),
            "waste": {model: waste_by_target(group, model) for model in MODELS},
        }
        for name, group in groups.items()
    }
    earlier = weekly_totals(predictions[predictions["fold"] < FOLD_STARTS[-1]])
    return {
        "targets": TARGETS,
        "safety": safety_by_target(earlier),
        "stores": stores,
    }


def last_period(predictions: pd.DataFrame) -> dict:
    """How the forecast did in the 28 days before the current ones.

    Sales are given as store totals. For single products only the number of
    weeks that sold more than forecast is given.
    """
    weekly = weekly_totals(predictions[predictions["fold"] == PREVIOUS_FOLD])
    totals = weekly.groupby(["store_id", "week"])[["lightgbm", "units"]].sum().round()
    weekly["too_low"] = weekly["units"] > weekly["lightgbm"]
    too_low = weekly.groupby(["store_id", "item_id"])["too_low"].sum()
    starts = pd.date_range(PREVIOUS_FOLD, periods=4, freq="7D")
    return {
        "weeks": [day.strftime("%Y-%m-%d") for day in starts],
        "stores": {
            store: {
                "forecast": group["lightgbm"].astype(int).tolist(),
                "sold": group["units"].astype(int).tolist(),
                "weeks_too_low": too_low[store].astype(int).to_dict(),
            }
            for store, group in totals.groupby("store_id")
        },
    }


def error_breakdown(predictions: pd.DataFrame) -> list[dict]:
    """Model and moving average error for different parts of the final window."""
    latest = predictions[predictions["fold"] == FOLD_STARTS[-1]]
    days_ahead = (latest["date"] - pd.Timestamp(FOLD_STARTS[-1])).dt.days
    # Group by the sales rate known beforehand, not by what was sold later
    speed = pd.cut(latest["moving_average"], SPEED_LIMITS, labels=SPEED_NAMES)
    splits = {
        "How fast it sells": speed,
        "How far ahead": "Week " + (days_ahead // 7 + 1).astype(str),
        "Store": latest["store_id"],
    }
    rows = []
    for split, labels in splits.items():
        for label, group in latest.groupby(labels, observed=True):
            rows.append(
                {
                    "split": split,
                    "group": label,
                    "lightgbm": round(float(wape(group["units"], group["lightgbm"])), 4),
                    "moving_average": round(
                        float(wape(group["units"], group["moving_average"])), 4
                    ),
                }
            )
    return rows


def event_effects(daily: pd.DataFrame) -> list[dict]:
    """Sales on event days against the same weekday in the weeks around them."""
    totals = daily.groupby("date")["units"].sum()
    is_event = daily.groupby("date")["event_name"].first().notna()
    normal = totals.where(~is_event)
    offsets = [w * 7 for w in range(-4, 5) if w != 0]
    usual = pd.concat([normal.shift(days, freq="D") for days in offsets], axis=1)
    change = totals / usual.mean(axis=1).reindex(totals.index) - 1
    names = daily.groupby("date")["event_name"].first()
    effects = change.groupby(names).mean().dropna().sort_values()
    return [
        {"event": event, "change": round(float(value), 4)}
        for event, value in effects.items()
    ]


def sales_patterns(daily: pd.DataFrame, zero_share: float) -> dict:
    """Weekly totals, weekday pattern, SNAP days and events."""
    weekly = (
        daily.assign(week=daily["date"].dt.to_period("W-SUN").dt.start_time)
        .groupby(["week", "store_id"])["units"]
        .agg(["sum", "size"])
    )
    full_weeks = weekly.loc[weekly["size"] == 7, "sum"].unstack().dropna()
    by_day = daily.groupby(["store_id", daily["date"].dt.dayofweek])["units"].mean()
    average = daily.groupby("store_id")["units"].mean()
    snap = daily.groupby(["store_id", "is_snap"])["units"].mean().unstack()
    return {
        "weekly": {store: full_weeks[store].astype(int).tolist() for store in full_weeks},
        "weekdays": WEEKDAYS,
        "weekday_index": {
            store: (by_day[store] / average[store] - 1).round(4).tolist()
            for store in average.index
        },
        "snap_change": (snap[1] / snap[0] - 1).round(4).to_dict(),
        "events": event_effects(daily),
        "zero_share": round(zero_share, 4),
    }


def load_daily() -> tuple[pd.DataFrame, float]:
    with duckdb.connect(str(DB_PATH), read_only=True) as con:
        daily = con.sql(
            """
            SELECT
                store_id,
                date,
                SUM(units) AS units,
                ANY_VALUE(event_name) AS event_name,
                ANY_VALUE(is_snap) AS is_snap
            FROM daily_sales
            GROUP BY store_id, date
            ORDER BY store_id, date
            """
        ).df()
        query = "SELECT AVG((units = 0)::INT) FROM features"
        zero_share = con.execute(query).fetchone()[0]
    return daily, zero_share


def build(predictions: pd.DataFrame) -> dict:
    return {
        "planner": planner(predictions),
        "last_period": last_period(predictions),
        "breakdown": error_breakdown(predictions),
        "patterns": sales_patterns(*load_daily()),
    }
