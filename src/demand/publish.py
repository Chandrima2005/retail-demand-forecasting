"""Write the files behind the API and dashboard, and the README results.

Only forecasts and store-level totals are published. Item-level sales stay
out of the repository because the M5 data is covered by competition rules.
"""
import json
from pathlib import Path

import pandas as pd

from demand import explore
from demand.baseline import FOLD_STARTS
from demand.metrics import bias, store_mape, wape
from demand.monitor import run_checks
from demand.predict import DRIVERS_PATH, IMPORTANCE_PATH, PREDICTIONS_PATH
from demand.simulate import MODELS, TARGET_FILL_RATE, run_simulation

OUTPUT_DIR = Path("dashboard/data")
README_PATH = Path("README.md")
START_MARK = "<!-- results:start -->"
END_MARK = "<!-- results:end -->"
TOP_DRIVERS = 4
NAMES = {
    "seasonal_naive": "Seasonal naive",
    "moving_average": "Moving average",
    "lightgbm": "LightGBM",
}


def score_models(predictions: pd.DataFrame) -> list[dict]:
    rows = []
    for fold, window in predictions.groupby("fold"):
        for model in MODELS:
            rows.append(
                {
                    "window": fold,
                    "model": model,
                    "wape": round(float(wape(window["units"], window[model])), 4),
                    "bias": round(float(bias(window["units"], window[model])), 4),
                    "store_mape": round(float(store_mape(window, model)), 4),
                }
            )
    return rows


def build_forecasts(latest: pd.DataFrame, drivers: pd.DataFrame) -> dict:
    """Forecasts for each store and product, with the main reasons."""
    stores: dict[str, dict] = {}
    latest = latest.sort_values("date")
    for (store, item), group in latest.groupby(["store_id", "item_id"]):
        daily = [round(float(v), 2) for v in group["lightgbm"]]
        stores.setdefault(store, {})[item] = {"forecast": daily, "drivers": []}

    for (store, item), group in drivers.groupby(["store_id", "item_id"]):
        order = group["effect"].abs().sort_values(ascending=False).index
        stores[store][item]["drivers"] = [
            {"feature": row.feature, "effect": round(float(row.effect), 3)}
            for row in group.loc[order[:TOP_DRIVERS]].itertuples()
        ]
    dates = [d.strftime("%Y-%m-%d") for d in sorted(latest["date"].unique())]
    return {"dates": dates, "stores": stores}


def build_store_totals(latest: pd.DataFrame) -> dict:
    totals = latest.groupby(["store_id", "date"])[["units", *MODELS]].sum()
    return {
        store: {name: group[name].round(1).tolist() for name in ["units", *MODELS]}
        for store, group in totals.groupby("store_id")
    }


def results_markdown(scores: list[dict], simulation: pd.DataFrame) -> str:
    table = pd.DataFrame(scores)
    final = table["window"] == FOLD_STARTS[-1]
    validation = table[~final].groupby("model")[["wape", "bias", "store_mape"]].mean()
    test = table[final].set_index("model")
    lines = [
        (
            "| Model | Validation WAPE | Validation store MAPE "
            "| Test WAPE | Test bias | Test store MAPE |"
        ),
        "|---|---|---|---|---|---|",
    ]
    for model in MODELS:
        v, t = validation.loc[model], test.loc[model]
        lines.append(
            f"| {NAMES[model]} | {v['wape']:.3f} | {v['store_mape']:.3f} "
            f"| {t['wape']:.3f} | {t['bias']:+.3f} | {t['store_mape']:.3f} |"
        )
    lines += [
        "",
        "Ordering simulation on the test window:",
        "",
        "| Model | Demand met | Lost sales (units) | Waste (units) |",
        "|---|---|---|---|",
    ]
    for row in simulation.itertuples():
        lines.append(
            f"| {NAMES[row.model]} | {row.fill_rate:.1%} "
            f"| {row.lost_units:,} | {row.waste_units:,} |"
        )
    return "\n".join(lines)


def update_readme(results: str) -> None:
    text = README_PATH.read_text(encoding="utf-8")
    before, rest = text.split(START_MARK)
    _, after = rest.split(END_MARK)
    updated = f"{before}{START_MARK}\n{results}\n{END_MARK}{after}"
    README_PATH.write_text(updated, encoding="utf-8")


def write_json(name: str, content: object) -> None:
    path = OUTPUT_DIR / name
    path.write_text(json.dumps(content, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {path} ({path.stat().st_size / 1024:.0f} KB)")


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    predictions = pd.read_parquet(PREDICTIONS_PATH)
    latest = predictions[predictions["fold"] == FOLD_STARTS[-1]]
    scores = score_models(predictions)
    simulation = run_simulation(predictions)

    drivers = pd.read_parquet(DRIVERS_PATH)
    write_json("forecasts.json", build_forecasts(latest, drivers))
    summary = {
        "scores": scores,
        "store_totals": build_store_totals(latest),
        "importance": pd.read_parquet(IMPORTANCE_PATH).round(4).to_dict("records"),
        "simulation": simulation.to_dict("records"),
        "target_fill_rate": TARGET_FILL_RATE,
        "monitoring": run_checks().to_dict("records"),
    }
    write_json("summary.json", summary)
    write_json("explore.json", explore.build(predictions))
    update_readme(results_markdown(scores, simulation))
    print("Updated the results in README.md\n")
    print(results_markdown(scores, simulation))


if __name__ == "__main__":
    main()
