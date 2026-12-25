"""Serve the precomputed 28-day demand forecasts."""
import json
import os
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

DEFAULT_PATH = Path(__file__).parent.parent / "dashboard/data/forecasts.json"

app = FastAPI(
    title="Retail demand forecast API",
    description="28-day unit sales forecasts by store and product (M5 data).",
)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"])


class DailyForecast(BaseModel):
    date: str
    units: float


class ForecastResponse(BaseModel):
    store_id: str
    item_id: str
    total_units: float
    forecast: list[DailyForecast]


@lru_cache
def load_forecasts() -> dict:
    path = Path(os.environ.get("FORECASTS_PATH", DEFAULT_PATH))
    return json.loads(path.read_text(encoding="utf-8"))


def get_store(store_id: str) -> dict:
    stores = load_forecasts()["stores"]
    if store_id not in stores:
        raise HTTPException(404, f"Unknown store_id. Choose from {sorted(stores)}")
    return stores[store_id]


@app.get("/", include_in_schema=False)
def root() -> RedirectResponse:
    return RedirectResponse("/docs")


@app.get("/health")
def health() -> dict:
    data = load_forecasts()
    return {
        "status": "ok",
        "first_date": data["dates"][0],
        "series": sum(len(items) for items in data["stores"].values()),
    }


@app.get("/stores")
def stores() -> list[str]:
    return sorted(load_forecasts()["stores"])


@app.get("/items")
def items(store_id: str) -> list[str]:
    return sorted(get_store(store_id))


@app.get("/forecast")
def forecast(
    store_id: str,
    item_id: str,
    days: int = Query(28, ge=1, le=28, description="Number of days to return"),
) -> ForecastResponse:
    store = get_store(store_id)
    if item_id not in store:
        raise HTTPException(404, f"Unknown item_id for store {store_id}")
    units = store[item_id]["forecast"][:days]
    dates = load_forecasts()["dates"][:days]
    return ForecastResponse(
        store_id=store_id,
        item_id=item_id,
        total_units=round(sum(units), 2),
        forecast=[DailyForecast(date=d, units=u) for d, u in zip(dates, units)],
    )
