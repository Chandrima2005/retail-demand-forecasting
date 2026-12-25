let forecasts;
let summary;
let explore;
let showRisk;

const FEATURE_NAMES = {
  item_id: "The product itself",
  store_id: "The store",
  event_name: "Holidays and events",
  lag_28: "Sales 28 days earlier",
  lag_35: "Sales 35 days earlier",
  roll_mean_7: "Recent weekly average",
  roll_mean_28: "Recent 28-day average",
  roll_mean_91: "Recent 91-day average",
  sell_price: "Price",
  price_change_28: "Price change",
  weekday: "Day of the week",
  month: "Time of year",
  is_snap: "SNAP benefit days",
};
const STORE_SERIES = [
  { key: "units", name: "Actual sales", color: "var(--actual)" },
  { key: "lightgbm", name: MODEL_NAMES.lightgbm, color: "var(--model)" },
  { key: "seasonal_naive", name: MODEL_NAMES.seasonal_naive, color: "var(--baseline)" },
];

const weeklyTicks = (dates, container) => {
  // Every second week when there is little room
  const step = container.clientWidth < 460 ? 14 : 7;
  return Object.fromEntries(dates.map((date, i) => [i, formatDate(date)]).filter(([i]) => i % step === 0));
};

function drawDaily(container, series, digits, description) {
  const { dates } = forecasts;
  drawChart(container, {
    labels: dates.map((date) => formatDate(date, { weekday: "short", day: "numeric", month: "short" })),
    ticks: weeklyTicks(dates, container),
    series, description,
    format: (value) => formatNumber(value, digits),
  });
}

function showItem() {
  const item = byId("item").value;
  const { forecast, drivers } = forecasts.stores[byId("store").value][item];
  const { dates } = forecasts;
  byId("tag-item").textContent = itemName(item);
  byId("tag-total").textContent = formatNumber(totalUnits({ forecast }));
  drawDaily(byId("item-chart"), [{ name: "Expected units", values: forecast, color: "var(--model)" }], 1, "Expected units per day");

  const { safety } = summary.simulation.find((row) => row.model === "lightgbm");
  const weeks = weeklyPlan(forecast, safety);
  byId("weeks").replaceChildren(...weeks.map(({ first, expected, extra, order }) => {
    const week = element("li", `${formatDate(dates[first])} to ${formatDate(dates[first + 6])}`);
    week.append(element("strong", formatNumber(order)), element("span", `${formatNumber(expected)} expected + ${formatNumber(extra)} extra`));
    return week;
  }));
  byId("tag-extra").textContent = `+ ${formatNumber(sumOf(weeks, "extra"))}`;
  byId("ask-extra").textContent = formatNumber(sumOf(weeks, "extra"));
  byId("tag-order").textContent = formatNumber(sumOf(weeks, "order"));
  showRisk(forecast, dates);

  // Share of product weeks in the last period that sold more than forecast
  const { weeks: pastWeeks, stores: pastStores } = explore.last_period;
  const past = pastStores[byId("store").value];
  const last = past.weeks_too_low;
  const counts = Object.values(last);
  const share = counts.reduce((sum, weeks) => sum + weeks, 0) / (4 * counts.length);
  byId("extra-reason").textContent =
    `A forecast is never exact. In the last 4 weeks, products in ${STORE_NAMES[byId("store").value]} sold more than ` +
    `expected ${formatPercent(share, 0)} of the time` +
    (last[item] === undefined ? "." : `, and ${itemName(item).toLowerCase()} did so in ${last[item]} of the 4 weeks.`);
  const reviewRow = (name, predicted, sold) =>
    [name, formatNumber(predicted), formatNumber(sold), formatSigned(predicted / sold - 1)];
  const total = (values) => values.reduce((sum, value) => sum + value, 0);
  byId("review-store").textContent = STORE_NAMES[byId("store").value];
  drawTable(byId("review-table"), ["Week from", "Forecast", "Really sold", "Forecast was off by"], [
    ...pastWeeks.map((week, i) => reviewRow(formatDate(week), past.forecast[i], past.sold[i])),
    reviewRow("Total", total(past.forecast), total(past.sold)),
  ], pastWeeks.length);
  byId("extra-level").textContent = Math.round(summary.target_fill_rate * 100);

  const others = Object.entries(forecasts.stores).filter(([, items]) => items[item]).map(([store, items]) =>
    ({ name: STORE_NAMES[store], color: STORE_COLORS[store], values: items[item].forecast }));
  byId("compare-item").textContent = itemName(item).toLowerCase();
  drawLegend(byId("compare-legend"), others);
  drawDaily(byId("compare-chart"), others, 1, `Expected units per day of ${itemName(item)} in each store`);

  byId("driver-item").textContent = `${itemName(item)} (${item})`;
  byId("drivers").replaceChildren(...drivers.map(({ feature, effect }) => {
    const row = element("li");
    row.append(element("span", FEATURE_NAMES[feature] ?? feature), element("strong", formatSigned(effect)));
    return row;
  }));
}

function showBestSellers() {
  const store = byId("store").value;
  const items = Object.entries(forecasts.stores[store])
    .map(([name, item]) => ({ name, label: itemName(name), value: totalUnits(item) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  byId("best-store").textContent = STORE_NAMES[store];
  drawBars(
    byId("best-sellers"),
    items.map((row) => ({ ...row, text: formatNumber(row.value), current: row.name === byId("item").value })),
    (label) => {
      byId("item").value = items.find((row) => row.label === label).name;
      update();
      byId("result").scrollIntoView();
    },
  );
}

function showStore() {
  const store = byId("store").value;
  const totals = summary.store_totals[store];
  byId("store-name").textContent = STORE_NAMES[store] ?? store;
  const series = STORE_SERIES.map((s) => ({ ...s, values: totals[s.key] }));
  drawDaily(byId("store-chart"), series, 0, "Units sold and forecast per day");
  drawLegend(byId("store-legend"), series);
  const rows = forecasts.dates.map((date, i) => [formatDate(date), ...series.map((s) => formatNumber(s.values[i]))]);
  drawTable(byId("store-table"), ["Date", ...series.map((s) => s.name)], rows);
}

// Nothing is drawn until the visitor has made the choices it depends on
function update() {
  const store = byId("store").value;
  const item = store && byId("item").value;
  byId("item").disabled = !store;
  byId("prompt").hidden = Boolean(item);
  byId("prompt").textContent = store
    ? "Now choose a product to see its forecast."
    : "Your forecast will appear here after you choose a store and a product.";
  byId("result").hidden = !item;
  byId("why-empty").hidden = Boolean(item);
  byId("why-content").hidden = !item;
  byId("accuracy-empty").hidden = Boolean(store);
  byId("accuracy-content").hidden = !store;
  if (item) {
    showItem();
    showBestSellers();
  }
  // A hidden chart has no width, so the store chart is drawn only when visible
  if (store && byId("accuracy").open && !byId("details").hidden) showStore();
}

function showBreakdown() {
  const rows = explore.breakdown.map((row) => [
    `${row.split}: ${(STORE_NAMES[row.group] ?? row.group).replace(/^(Under|Up|Over)/, (word) => word.toLowerCase())}`,
    formatPercent(row.lightgbm), formatPercent(row.moving_average), row.lightgbm < row.moving_average ? "Model" : "28-day average",
  ]);
  drawTable(byId("breakdown-table"), ["Group", "Model error", "28-day average error", "Better"], rows);
}

function showResults() {
  const lastWindow = summary.scores.at(-1).window;
  const scores = summary.scores.filter((row) => row.window === lastWindow);
  drawTable(
    byId("score-table"),
    ["Method", "Error per product (WAPE)", "Error on store total (MAPE)", "Forecast against real total"],
    scores.map((r) => [MODEL_NAMES[r.model], formatPercent(r.wape), formatPercent(r.store_mape), formatSigned(r.bias, 1)]),
    scores.findIndex((r) => r.model === "lightgbm"),
  );

  const { bias } = scores.find((row) => row.model === "lightgbm");
  byId("bias-limit").textContent =
    `In the final 28 days the model forecast ${formatPercent(Math.abs(bias), 0)} ${bias < 0 ? "less" : "more"} ` +
    `than was sold in total${bias < 0 ? ", which raises the risk of running out" : ""}.`;

  const simulation = summary.simulation;
  byId("target").textContent = formatPercent(summary.target_fill_rate, 0);
  drawTable(
    byId("simulation-table"),
    ["Method", "Demand met", "Lost sales (units)", "Waste (units)"],
    simulation.map((r) => [MODEL_NAMES[r.model], formatPercent(r.fill_rate), formatNumber(r.lost_units), formatNumber(r.waste_units)]),
    simulation.findIndex((r) => r.model === "lightgbm"),
  );
  const model = simulation.find((r) => r.model === "lightgbm");
  const compare = (now, before) => `${formatPercent(Math.abs(now / before - 1), 0)} ${now <= before ? "less" : "more"}`;
  byId("simulation-summary").textContent = simulation
    .filter((r) => r !== model)
    .map((r) =>
      `Against "${MODEL_NAMES[r.model]}", the model gives ${compare(model.waste_units, r.waste_units)} waste ` +
      `and ${compare(model.lost_units, r.lost_units)} lost sales.`)
    .join(" ");

  const windows = [...new Set(summary.monitoring.map((r) => r.window))];
  const checks = [...new Set(summary.monitoring.map((r) => r.check))];
  const describe = (check) =>
    check.replace(/Drift in (\w+)/, (_, name) => `Drift: ${(FEATURE_NAMES[name] ?? name).toLowerCase()}`);
  const result = (check, window) => {
    const row = summary.monitoring.find((r) => r.check === check && r.window === window);
    return row ? `${row.value.toFixed(3)} ${row.alert ? "⚠ Alert" : "✓ OK"}` : "No history yet";
  };
  drawTable(
    byId("monitoring-table"),
    ["Check", ...windows.map((window) => `From ${formatDate(window)}`)],
    checks.map((check) => [describe(check), ...windows.map((window) => result(check, window))]),
  );
}

function setUp(...files) {
  [forecasts, summary, explore] = files;
  showRisk = createRisk(explore.planner);
  const longDate = { day: "numeric", month: "long" };
  byId("period").textContent = `${formatDate(forecasts.dates[0])} to ${formatDate(forecasts.dates.at(-1))}`;
  const cutoff = new Date(`${forecasts.dates[0]}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  byId("cutoff").textContent = formatDate(cutoff.toISOString().slice(0, 10), longDate);

  byId("store").append(...Object.keys(forecasts.stores).map((store) => new Option(STORE_NAMES[store] ?? store, store)));
  byId("details-button").addEventListener("click", () => {
    const open = byId("details").hidden;
    byId("details").hidden = !open;
    byId("details-button").setAttribute("aria-expanded", open);
    byId("details-button").textContent = open ? "Hide how it works" : "Show how it works";
    update();
  });
  byId("accuracy").addEventListener("toggle", update);
  byId("store").addEventListener("change", () => {
    if (byId("store").value) fillProducts(byId("item"), forecasts.stores[byId("store").value]);
    else byId("item").replaceChildren(new Option("Select a store first", ""));
    update();
  });
  byId("item").addEventListener("change", update);
  update();
  showResults();
  showBreakdown();
  return update;
}

startPage(["data/forecasts.json", "data/summary.json", "data/explore.json"], setUp);
