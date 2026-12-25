const METHODS = [
  { key: "lightgbm", name: "My model", color: "var(--model)" },
  { key: "moving_average", name: "Average of last 28 days", color: "var(--third)" },
  { key: "seasonal_naive", name: "Copy last week", color: "var(--baseline)" },
];
const formatMoney = (value, digits = 0) => `$${formatNumber(value, digits)}`;
const difference = (now, before) =>
  `${formatPercent(Math.abs(now / before - 1), 0)} ${now <= before ? "less" : "more"}`;
// "39% less than the 28-day average and 11% more than ..."
const compareAll = (value, others) => others
  .filter((other) => Number.isFinite(other.value) && other.value > 0)
  .map((other) => `${difference(value, other.value)} than "${other.name}"`)
  .join(" and ");

function setUp(forecasts, { planner, last_period: last }) {
  const { targets, safety, stores } = planner;
  const targetLabels = targets.map((target) => formatPercent(target, 0));
  const lowest = Number(byId("target").min);
  const amount = (id) => Math.max(0, byId(id).valueAsNumber || 0);
  let weeks = [];

  // Units ordered on top of expected sales at one level, over the four weekly orders
  const extraAt = (index) =>
    weeks.reduce((sum, expected) => sum + orderQuantity(expected, safety[index]) - expected, 0);

  function showOrder() {
    const target = Number(byId("target").value);
    const expected = Math.round(weeks.reduce((sum, week) => sum + week, 0));
    const extra = Math.round(extraAt(target - lowest));
    byId("target-value").textContent = target;
    byId("expected").textContent = formatNumber(expected);
    byId("extra").textContent = formatNumber(extra);
    byId("order").textContent = formatNumber(expected + extra);

    const loss = amount("unit-loss");
    byId("loss-text").textContent =
      `If sales are exactly as expected, the ${formatNumber(extra)} extra units stay unsold. ` +
      `At ${formatMoney(loss, 2)} each, you lose ${formatMoney(extra * loss)}.`;

    const budget = amount("budget");
    byId("budget-result").hidden = !budget || !loss;
    if (!budget || !loss) return;
    const affordable = Math.floor(budget / loss);
    const levels = safety.map((_, i) => i).filter((i) => Math.round(extraAt(i)) <= affordable);
    byId("use-budget").hidden = !levels.length;
    byId("budget-text").textContent = `With ${formatMoney(budget)} at risk, you can keep ${formatNumber(affordable)} extra units. ` +
      (levels.length
        ? `That is enough to serve about ${lowest + levels.at(-1)} out of 100 customers${levels.at(-1) === safety.length - 1 ? " or more" : ""}.`
        : `That is not enough to serve ${lowest} out of 100 customers.`);
    byId("use-budget").dataset.target = lowest + (levels.at(-1) ?? 0);
  }

  function showReview(store, item) {
    const { forecast, sold, weeks_too_low: tooLow } = last.stores[store];
    const count = tooLow[item];
    byId("item-review").textContent = count === undefined
      ? `${itemName(item)} has no earlier forecast to check.`
      : `${itemName(item)} sold more than forecast in ${count} of the last 4 weeks. ` +
        (count >= 3 ? "Extra stock was needed most weeks." : count === 2 ? "Extra stock was needed half the time." : "Extra stock was rarely needed.");
    byId("review-store").textContent = STORE_NAMES[store];
    const row = (name, predicted, actual) =>
      [name, formatNumber(predicted), formatNumber(actual), formatSigned(predicted / actual - 1)];
    const total = (values) => values.reduce((sum, value) => sum + value, 0);
    drawTable(byId("review-table"), ["Week from", "Forecast", "Really sold", "Forecast was off by"], [
      ...last.weeks.map((week, i) => row(formatDate(week), forecast[i], sold[i])),
      row("Total", total(forecast), total(sold)),
    ], last.weeks.length);
    byId("review-summary").textContent = total(forecast) < total(sold)
      ? "In total the forecast was too low, so some extra stock would have helped."
      : "In total the forecast was not too low.";
  }

  function showWaste({ waste }) {
    const target = Number(byId("target").value);
    const index = target - lowest;
    byId("compare-target").textContent = target;
    byId("compare-store").textContent = byId("store").value ? STORE_NAMES[byId("store").value] : "all three stores";
    drawBars(byId("waste-bars"), METHODS.map(({ key, name, color }) => {
      const value = waste[key][index];
      return { label: name, value: value ?? 0, text: value === null ? "Not reached" : formatNumber(value), color };
    }));
    const ranked = METHODS.filter(({ key }) => waste[key][index] !== null)
      .sort((x, y) => waste[x.key][index] - waste[y.key][index]);
    const place = ranked.findIndex(({ key }) => key === "lightgbm");
    byId("waste-summary").textContent = place === 0
      ? "Here my model throws away the least."
      : `Here "${ranked[0].name}" does best, and my model comes ${place === 1 ? "second" : "third"}.`;
  }

  function showCurve({ waste }) {
    const series = METHODS.map((method) => ({ ...method, values: waste[method.key] }));
    drawLegend(byId("waste-legend"), series);
    drawChart(byId("waste-chart"), {
      labels: targetLabels.map((label) => `${label} of demand met`),
      ticks: Object.fromEntries([0, 5, 10, 15].map((i) => [i, targetLabels[i]])),
      series, format: (value) => formatNumber(value), description: "Units wasted for each share of demand met",
    });
  }

  function showCost({ sold, waste }) {
    const wasteCost = Math.max(0, byId("waste-cost").valueAsNumber || 0);
    const lostCost = Math.max(0, byId("lost-cost").valueAsNumber || 0);
    const best = METHODS.map(({ key, name }) => {
      const costs = waste[key].map((units, i) =>
        units === null ? Infinity : units * wasteCost + (1 - targets[i]) * sold * lostCost);
      const cost = Math.min(...costs);
      return { name, cost, index: costs.indexOf(cost) };
    });
    // The lowest cost may lie outside the levels that were simulated
    const level = (index) =>
      `${targetLabels[index]}${index === 0 ? " or lower" : index === targets.length - 1 ? " or higher" : ""}`;
    drawTable(byId("cost-table"), ["Method", "Cheapest share of demand to meet", "Cost over 28 days"],
      best.map(({ name, cost, index }) => [name, level(index), formatMoney(cost)]),
      best.findIndex(({ cost }) => cost === Math.min(...best.map((row) => row.cost))));
    const [model, ...others] = best.map(({ name, cost }) => ({ name, value: cost }));
    const comparison = compareAll(model.value, others);
    byId("cost-summary").textContent = comparison
      ? `With these prices, the model costs ${comparison}.`
      : "Enter a cost above zero to compare the methods.";
  }

  // Without a store chosen, the details cover all three
  const showDetails = () => {
    if (byId("details").hidden) return;
    const current = stores[byId("store").value || "all"];
    showWaste(current);
    showCost(current);
    showCurve(current);
  };
  const draw = () => {
    const store = byId("store").value;
    const item = store && byId("item").value;
    byId("item").disabled = !store;
    byId("prompt").hidden = Boolean(item);
    byId("prompt").textContent = store
      ? "Now choose a product to plan its order."
      : "Your order plan will appear here after you choose a store and a product.";
    byId("plan").hidden = !item;
    if (item) {
      const { forecast } = forecasts.stores[store][item];
      weeks = [0, 7, 14, 21].map((first) => totalUnits({ forecast: forecast.slice(first, first + 7) }));
      showOrder();
      showReview(store, item);
    }
    showDetails();
  };

  // Levels that no amount of spare stock reached are left out of the slider
  const reached = safety.findIndex((level) => level === null);
  if (reached > 0) {
    safety.length = reached;
    byId("target").max = lowest + reached - 1;
  }
  byId("period").textContent = `${formatDate(forecasts.dates[0])} to ${formatDate(forecasts.dates.at(-1))}`;
  byId("store").append(...Object.keys(forecasts.stores).map((store) => new Option(STORE_NAMES[store], store)));
  const chooseStore = () => {
    const store = byId("store").value;
    if (store) fillProducts(byId("item"), forecasts.stores[store]);
    else byId("item").replaceChildren(new Option("Select a store first", ""));
  };

  // The forecast page passes on its store and product
  const passed = new URLSearchParams(location.search);
  if (forecasts.stores[passed.get("store")]?.[passed.get("item")]) {
    byId("store").value = passed.get("store");
    chooseStore();
    byId("item").value = passed.get("item");
  }

  byId("store").addEventListener("change", () => { chooseStore(); draw(); });
  byId("item").addEventListener("change", draw);
  byId("target").addEventListener("input", () => { showOrder(); showDetails(); });
  for (const id of ["unit-loss", "budget"]) byId(id).addEventListener("input", showOrder);
  for (const id of ["waste-cost", "lost-cost"]) byId(id).addEventListener("input", showDetails);
  byId("use-budget").addEventListener("click", (event) => {
    byId("target").value = event.currentTarget.dataset.target;
    showOrder();
    showDetails();
  });
  byId("details-button").addEventListener("click", () => {
    const open = byId("details").hidden;
    byId("details").hidden = !open;
    byId("details-button").setAttribute("aria-expanded", open);
    byId("details-button").textContent = open ? "Hide the details" : "Show the details";
    showDetails();
  });
  draw();
  return draw;
}

startPage(["data/forecasts.json", "data/explore.json"], setUp);
