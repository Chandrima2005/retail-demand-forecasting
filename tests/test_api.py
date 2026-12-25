import json

import pytest
from fastapi.testclient import TestClient

from api.main import app, load_forecasts


@pytest.fixture
def client(tmp_path, monkeypatch):
    data = {
        "dates": ["2016-04-25", "2016-04-26"],
        "stores": {"CA_1": {"ITEM_1": {"forecast": [1.5, 2.0], "drivers": []}}},
    }
    path = tmp_path / "forecasts.json"
    path.write_text(json.dumps(data))
    monkeypatch.setenv("FORECASTS_PATH", str(path))
    load_forecasts.cache_clear()
    yield TestClient(app)
    load_forecasts.cache_clear()


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_forecast_returns_daily_units_and_total(client):
    params = {"store_id": "CA_1", "item_id": "ITEM_1"}
    body = client.get("/forecast", params=params).json()
    assert body["total_units"] == 3.5
    assert body["forecast"][0] == {"date": "2016-04-25", "units": 1.5}


@pytest.mark.parametrize(
    ("params", "status"),
    [
        ({"store_id": "XX", "item_id": "ITEM_1"}, 404),
        ({"store_id": "CA_1", "item_id": "XX"}, 404),
        ({"store_id": "CA_1", "item_id": "ITEM_1", "days": 99}, 422),
        ({"store_id": "CA_1"}, 422),
    ],
)
def test_bad_requests_get_clear_errors(client, params, status):
    assert client.get("/forecast", params=params).status_code == status
