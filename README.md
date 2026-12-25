# Retail demand forecasting

Forecasts how many units of 823 food products three Walmart stores will sell over
the next 28 days, so a store can avoid running out of stock or over-ordering.

The project covers the full path from raw data to a live service: SQL features in
DuckDB, LightGBM with time-based validation, MLflow tracking, a FastAPI service in
Docker, monitoring checks and a dashboard.

**Live dashboard:** https://forecast.chandrima-das.com

![The dashboard with a store and a product chosen: 1,424 units expected, 269 extra, 1,693 to order](docs/forecast.png)

## What the dashboard does

A forecast alone does not tell a store what to order. The dashboard goes from the
forecast to an order in three steps:

1. **Forecast.** Choose a store and a product to see expected sales per day, the
   suggested extra stock and the order for each week. The page also shows how far the
   forecast was from real sales in the four weeks before.
2. **Risk.** Enter the loss on one unsold unit. Then choose either how many customers
   to serve, or the most money you can lose.
3. **Final plan.** Lock a choice to get the order for each week, the extra units and
   the possible loss.

A second page shows the sales patterns behind the forecast: weekdays, holidays and
SNAP (food benefit) days. "Show how it works" on the first page answers common
questions about the model, its accuracy and its limits.

![A locked order plan: expected sales, extra units and the order for each week](docs/order-plan.png)

## Results

Validation is the average of two 28-day windows, used to choose the model. The test
window is the final 28 days (25 April to 22 May 2016).

<!-- results:start -->
| Model | Validation WAPE | Validation store MAPE | Test WAPE | Test bias | Test store MAPE |
|---|---|---|---|---|---|
| Seasonal naive | 0.766 | 0.112 | 0.738 | -0.051 | 0.102 |
| Moving average | 0.682 | 0.164 | 0.661 | -0.071 | 0.143 |
| LightGBM | 0.668 | 0.070 | 0.622 | -0.098 | 0.100 |

Ordering simulation on the test window:

| Model | Demand met | Lost sales (units) | Waste (units) |
|---|---|---|---|
| Seasonal naive | 95.1% | 7,929 | 125,399 |
| Moving average | 93.9% | 9,768 | 168,894 |
| LightGBM | 94.2% | 9,314 | 118,336 |
<!-- results:end -->

WAPE is total absolute error divided by total sales, measured per product, store and
day. MAPE is used only on store totals, because many products sell zero units on a
given day.

### What the results say

- **Per product, LightGBM is the most accurate.** Its test WAPE is 0.622, against 0.661
  for the moving average.
- **On store totals, it only ties with the seasonal naive rule** in the test window
  (0.100 and 0.102), although it was clearly better in validation.
- **It forecasts about 10% too low** in the test window.
- **A better forecast did not mean less waste.** The simulation rows above meet slightly
  different shares of demand. When every method is set to meet 95%, copying last week
  wastes about 125,000 units and LightGBM about 139,000. The model's sales
  inputs are at least 28 days old, so it reacts late when sales change. Fresher inputs
  for the first weeks are the next thing to try.

## How it works

```mermaid
flowchart LR
    A[M5 CSV files] --> B[(DuckDB)]
    B --> C[SQL features]
    C --> D[Baselines and LightGBM]
    D --> E[MLflow]
    D --> F[Forecasts and SHAP]
    F --> G[Ordering simulation]
    F --> H[Drift and error checks]
    F --> I[JSON files]
    G --> I
    H --> I
    I --> J[FastAPI in Docker]
    I --> K[Dashboard]
```

Forecasts are computed in a batch and served as files. Orders are placed daily or
weekly, so real-time prediction would add cost without adding value.

## Design choices

- **No leakage.** The model forecasts 28 days ahead, so every sales feature is at
  least 28 days old. A test changes the latest sales and checks that no feature moves.
- **Launch dates.** Products have no price before they launch. Those days are unknown
  demand, not zero demand, so they are removed.
- **Tweedie objective.** Daily sales are mostly zeros and small counts, with a few
  large values.
- **Extra stock.** Each weekly order is `forecast + s * sqrt(forecast + 1)`, rounded up.
  The value of `s` is set on earlier windows to reach the chosen share of demand, so
  the test window plays no part in choosing it.
- **Two baselines.** A moving average is hard to beat per product, and a seasonal
  naive forecast is hard to beat on store totals. The model is compared with both.

## Run it

Needs Python 3.10 or newer. Download the
[M5 data from Kaggle](https://www.kaggle.com/competitions/m5-forecasting-accuracy/data)
and put the CSV files in `data/raw/`. The data is covered by the competition rules and
is not included here.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

python -m demand.ingest      # load the CSV files into DuckDB
python -m demand.features    # build features and check the lags
python -m demand.baseline    # score the simple rules
python -m demand.train --name my-run   # backtest and log to MLflow
python -m demand.predict     # forecasts and SHAP values
python -m demand.simulate    # ordering simulation
python -m demand.monitor     # drift and error checks
python -m demand.publish     # files for the API and dashboard
```

Run the tests, the API and the dashboard:

```bash
pytest
uvicorn api.main:app                          # http://localhost:8000/docs
python -m http.server 8080 -d dashboard       # http://localhost:8080
docker build -t demand-api . && docker run -p 8000:8000 demand-api
```

Example request: `/forecast?store_id=CA_1&item_id=FOODS_3_090&days=7`

## Project layout

```text
sql/          staging and feature queries
src/demand/   pipeline: ingest, features, baseline, train, predict,
              simulate, monitor, explore, publish
api/          FastAPI service
dashboard/    static dashboard and the published forecast files
docs/         screenshots
tests/        leakage, metrics, simulation, monitoring and API tests
```

## Limits

- Recorded sales are not the same as demand. If a product was out of stock, the data
  shows low sales.
- M5 has no stock levels, so lost sales and waste come from a simulation with weekly
  orders and no carry-over of unsold food.
- The possible loss on the dashboard assumes sales exactly as forecast. If fewer units
  sell, the loss is higher.
- Prices and events on the forecast days are treated as known in advance.
- Monitoring replays past windows as if they were new data. A production version would
  run on a schedule against fresh sales.
