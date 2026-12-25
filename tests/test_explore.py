import numpy as np
import pandas as pd
import pytest

from demand.explore import (
    TARGETS,
    event_effects,
    safety_by_target,
    waste_by_target,
)


def test_meeting_more_demand_never_reduces_waste():
    rng = np.random.default_rng(0)
    sold = pd.Series(rng.poisson(8, 500))
    weekly = pd.DataFrame({"units": sold, "lightgbm": 8.0})
    waste = waste_by_target(weekly, "lightgbm")
    assert len(waste) == len(TARGETS)
    assert waste == sorted(waste)


def test_meeting_more_demand_never_needs_less_spare_stock():
    rng = np.random.default_rng(0)
    weekly = pd.DataFrame({"units": rng.poisson(8, 500), "lightgbm": 8.0})
    safety = safety_by_target(weekly)
    assert len(safety) == len(TARGETS)
    assert safety == sorted(safety)


def test_event_is_compared_with_the_same_weekday():
    dates = pd.date_range("2015-01-05", periods=70)
    weekend = dates.dayofweek >= 5
    daily = pd.DataFrame({"date": dates, "units": np.where(weekend, 200, 100)})
    daily["event_name"] = None
    daily.loc[40, ["units", "event_name"]] = [300, "Festival"]
    assert dates[40].dayofweek == 5
    effects = event_effects(daily)
    assert effects == [{"event": "Festival", "change": pytest.approx(0.5)}]
