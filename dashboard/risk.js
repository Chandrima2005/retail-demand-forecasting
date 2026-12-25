// Turns a forecast into an order plan: two ways to choose the extra, then lock one
function createRisk({ targets, safety }) {
  const levels = targets.flatMap((target, i) =>
    safety[i] === null ? [] : [{ served: Math.round(target * 100), safety: safety[i] }]);
  const formatMoney = (value) => `$${formatNumber(value, Number.isInteger(value) ? 0 : 2)}`;
  const amount = (id) => Math.max(0, byId(id).valueAsNumber || 0);
  const options = [byId("option-customers"), byId("option-budget")];
  let forecast;
  let dates;
  let plans = [];

  byId("target").max = levels.at(-1).served;

  function makePlan(level) {
    const weeks = weeklyPlan(forecast, level ? level.safety : null);
    const extra = sumOf(weeks, "extra");
    return { weeks, extra, served: level?.served, loss: extra * amount("unit-loss") };
  }

  const describe = ({ extra, loss, served }) =>
    `${formatNumber(extra)} extra units. You could lose ${formatMoney(loss)}. ` +
    (served ? `Serves about ${served} out of 100 customers.` : `Serves fewer than ${levels[0].served} out of 100 customers.`);

  function update() {
    const target = Number(byId("target").value);
    byId("target-value").textContent = target;
    const byCustomers = makePlan(levels.find(({ served }) => served === target));

    // The highest level whose loss stays within the limit, or no extra at all
    const limit = amount("budget");
    const affordable = levels.map(makePlan).filter(({ loss }) => loss <= limit);
    const byBudget = affordable.at(-1) ?? makePlan(null);

    plans = [byCustomers, byBudget];
    options.forEach((option, i) => { option.querySelector(".outcome").textContent = describe(plans[i]); });
  }

  function lock(index) {
    const { weeks, extra, served, loss } = plans[index];
    options.forEach((option, i) => {
      option.disabled = true;
      option.classList.toggle("chosen", i === index);
      option.querySelector("button").textContent = i === index ? "Locked" : "Lock this plan";
    });
    byId("unit-loss").disabled = true;
    byId("final-expected").textContent = formatNumber(sumOf(weeks, "expected"));
    byId("final-extra").textContent = formatNumber(extra);
    byId("final-order").textContent = formatNumber(sumOf(weeks, "order"));
    byId("final-summary").textContent =
      `Order ${formatNumber(sumOf(weeks, "order"))} units over four weeks. This serves ` +
      (served ? `about ${served}` : `fewer than ${levels[0].served}`) +
      ` out of 100 customers. If sales are exactly as expected, ${formatNumber(extra)} units stay unsold and you lose ${formatMoney(loss)}.`;
    drawTable(byId("final-table"), ["Week", "Expected", "Extra", "Order"], weeks.map((week) => [
      `${formatDate(dates[week.first])} to ${formatDate(dates[week.first + 6])}`,
      formatNumber(week.expected), formatNumber(week.extra), formatNumber(week.order),
    ]));
    byId("final").hidden = false;
    byId("final").focus({ preventScroll: true });
    byId("final").scrollIntoView({ block: "start" });
  }

  function unlock() {
    options.forEach((option) => {
      option.disabled = false;
      option.classList.remove("chosen");
      option.querySelector("button").textContent = "Lock this plan";
    });
    byId("unit-loss").disabled = false;
    byId("final").hidden = true;
  }

  for (const id of ["target", "budget", "unit-loss"]) byId(id).addEventListener("input", update);
  options.forEach((option, i) => option.querySelector("button").addEventListener("click", () => lock(i)));
  document.querySelectorAll(".unlock").forEach((button) => button.addEventListener("click", () => {
    unlock();
    byId("risk").scrollIntoView();
  }));

  // A new product or store starts a new plan
  return (newForecast, newDates) => {
    if (newForecast === forecast) return;
    [forecast, dates] = [newForecast, newDates];
    unlock();
    update();
  };
}
