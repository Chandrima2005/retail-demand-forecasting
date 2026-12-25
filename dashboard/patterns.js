const DAY_NAMES = {
  Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday",
};
const EVENTS_SHOWN = 5;
// "IndependenceDay" becomes "Independence Day"
const eventName = (name) => name.replace(/([a-z])([A-Z])/g, "$1 $2");
const storeSeries = (values) => Object.keys(values).map((store) =>
  ({ name: STORE_NAMES[store], color: STORE_COLORS[store], values: values[store] }));

function setUp({ patterns }) {
  const { weekly, weekdays, weekday_index: index, snap_change: snap, events, zero_share: zeroShare } = patterns;

  function draw() {
    const sales = storeSeries(weekly);
    const weeks = sales[0].values.map((_, i) => i);
    drawLegend(byId("weekly-legend"), sales);
    drawChart(byId("weekly-chart"), {
      labels: weeks.map((i) => `Year ${Math.floor(i / 52) + 1}, week ${(i % 52) + 1}`),
      // Every second year when there is little room
      ticks: Object.fromEntries(weeks.filter((i) => i % (byId("weekly-chart").clientWidth < 460 ? 104 : 52) === 0 && i + 20 < weeks.length).map((i) => [i, `Year ${i / 52 + 1}`])),
      series: sales, format: (value) => formatNumber(value), description: "Units sold per week in each store",
    });

    const days = storeSeries(index).map((s) => ({ ...s, values: s.values.map((value) => 100 * (1 + value)) }));
    drawLegend(byId("weekday-legend"), days);
    drawChart(byId("weekday-chart"), {
      labels: weekdays.map((day) => DAY_NAMES[day]),
      ticks: Object.fromEntries(weekdays.map((day, i) => [i, day])),
      series: days, format: (value) => formatNumber(value), columns: true,
      description: "Average sales by day of the week in each store",
    });
  }

  const busiest = Object.entries(index).map(([store, values]) => {
    const peak = Math.max(...values);
    return `${STORE_NAMES[store]} is busiest on ${DAY_NAMES[weekdays[values.indexOf(peak)]]} (${formatSigned(peak)})`;
  });
  byId("weekday-summary").textContent = `${busiest.join(", ")}.`;

  byId("snap").replaceChildren(...Object.entries(snap).map(([store, change]) => {
    const block = element("div", STORE_NAMES[store]);
    block.append(element("strong", formatSigned(change)), element("span", "on SNAP days"));
    return block;
  }));

  // The largest drops and the largest rises, most negative first
  const shown = events.length > 2 * EVENTS_SHOWN
    ? [...events.slice(0, EVENTS_SHOWN), ...events.slice(-EVENTS_SHOWN)] : events;
  drawBars(byId("event-bars"), shown.map(({ event, change }) => ({
    label: eventName(event), value: change, text: formatSigned(change),
    color: change < 0 ? "var(--baseline)" : "var(--model)",
  })));

  byId("zero-share").textContent = formatPercent(zeroShare, 0);
  draw();
  return draw;
}

startPage(["data/explore.json"], setUp);
