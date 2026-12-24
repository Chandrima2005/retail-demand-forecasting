"""Forecast error metrics."""
import pandas as pd


def wape(actual: pd.Series, forecast: pd.Series) -> float:
    """Total absolute error as a share of total sales."""
    return (actual - forecast).abs().sum() / actual.sum()


def bias(actual: pd.Series, forecast: pd.Series) -> float:
    """Positive means we forecast too much, negative too little."""
    return (forecast - actual).sum() / actual.sum()


def store_mape(df: pd.DataFrame, forecast: str) -> float:
    """MAPE on daily store totals, where sales are never zero."""
    daily = df.groupby(["store_id", "date"])[["units", forecast]].sum()
    return ((daily["units"] - daily[forecast]).abs() / daily["units"]).mean()