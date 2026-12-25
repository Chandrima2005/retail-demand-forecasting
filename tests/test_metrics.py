import pandas as pd
import pytest

from demand.metrics import bias, wape


def test_wape_is_total_error_over_total_sales():
    actual = pd.Series([10, 10])
    forecast = pd.Series([5, 15])
    assert wape(actual, forecast) == pytest.approx(0.5)


def test_bias_cancels_out_but_keeps_its_sign():
    actual = pd.Series([10, 10])
    assert bias(actual, pd.Series([5, 15])) == pytest.approx(0)
    assert bias(actual, pd.Series([8, 8])) == pytest.approx(-0.2)
