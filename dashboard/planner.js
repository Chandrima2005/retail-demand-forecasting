const METHODS = [
  { key: "lightgbm", name: MODEL_NAMES.lightgbm, color: "var(--model)" },
  { key: "moving_average", name: MODEL_NAMES.moving_average, color: "var(--third)" },
  { key: "seasonal_naive", name: MODEL_NAMES.seasonal_naive, color: "var(--baseline)" },
];
const formatMoney = (value) => `$${formatNumber(value)}`;
const percentLess = (now, before) =>
  `${formatPercent(Math.abs(now / before - 1), 0)} ${now <= before ? "less" : "more"}`;

function setUp({ planner }) {
  const { targets, stores } = planner;
  const targetLabels = targets.map((target) => formatPercent(target, 0));
  byId("store").append(...Object.keys(STORE_NAMES).map((store) => new Option(STORE_NAMES[store], store)));

  function showWaste({ waste }) {
    const index = Number(byId("target").value) - Number(byId("target").min);
    byId("target-value").textContent = targetLabels[index];
    drawBars(byId("waste-bars"), METHODS.map(({ key, name, color }) => {
      const value = waste[key][index];
      return { label: name, value: value ?? 0, text: value === null ? "Not reached" : formatNumber(value), color };
    }));
    const [model, average] = [waste.lightgbm[index], waste.moving_average[index]];
    byId("waste-summary").textContent = model === null || average === null
      ? "At least one method cannot reach this level."
      : `To meet ${targetLabels[index]} of demand, orders from the model waste ${formatNumber(model)} units, ` +
        `${percentLess(model, average)} than orders from the 28-day average.`;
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
      best.map(({ name, cost, index }) => [name, level(index), formatMoney(cost)]), 0);
    const [model, average] = best;
    byId("cost-summary").textContent = average.cost
      ? `With these prices, the model costs ${percentLess(model.cost, average.cost)} than the 28-day average.`
      : "Enter a cost above zero to compare the methods.";
  }

  const current = () => stores[byId("store").value];
  const draw = () => { showWaste(current()); showCurve(current()); showCost(current()); };
  byId("store").addEventListener("change", draw);
  byId("target").addEventListener("input", () => showWaste(current()));
  byId("waste-cost").addEventListener("input", () => showCost(current()));
  byId("lost-cost").addEventListener("input", () => showCost(current()));
  draw();
  return draw;
}

startPage(["data/explore.json"], setUp);
