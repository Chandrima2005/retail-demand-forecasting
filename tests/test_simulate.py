import pandas as pd
import pytest

from demand.simulate import order_quantity, score_orders


def test_order_adds_safety_stock_and_rounds_up():
    assert order_quantity(pd.Series([3.0]), safety=1.0).tolist() == [5]
    assert order_quantity(pd.Series([4.2]), safety=0.0).tolist() == [5]


def test_zero_forecast_still_gets_safety_stock():
    assert order_quantity(pd.Series([0.0]), safety=2.0).tolist() == [2]


def test_lost_sales_and_waste_are_counted_separately():
    score = score_orders(sold=pd.Series([10, 10]), ordered=pd.Series([8, 13]))
    assert score["lost_units"] == 2
    assert score["waste_units"] == 3
    assert score["fill_rate"] == pytest.approx(0.9)
