// Shared helpers and charts used by every page
const MODEL_NAMES = {
  seasonal_naive: "Same weekday last week",
  moving_average: "28-day average",
  lightgbm: "LightGBM model",
};
const STORE_NAMES = { CA_1: "California", TX_1: "Texas", WI_1: "Wisconsin" };
const STORE_COLORS = { CA_1: "var(--model)", TX_1: "var(--baseline)", WI_1: "var(--third)" };
const SVG_NS = "http://www.w3.org/2000/svg";

const byId = (id) => document.getElementById(id);
const tooltip = byId("tooltip");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function svg(tag, attributes, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

const formatDate = (iso, options = { day: "numeric", month: "short" }) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const formatNumber = (value, digits = 0) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const formatPercent = (value, digits = 1) => `${(value * 100).toFixed(digits)}%`;
const formatSigned = (value, digits = 0) => {
  const text = formatPercent(Math.abs(value), digits);
  if (Number.parseFloat(text) === 0) return text;
  return `${value < 0 ? "−" : "+"}${text}`;
};

function niceStep(max) {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((n) => n * power).find((step) => step >= rough);
}


// FOODS_3_090 becomes "Food product 090", which is easier to read
const itemName = (item) => `Food product ${item.split("_").at(-1)}`;
const totalUnits = ({ forecast }) => forecast.reduce((sum, value) => sum + value, 0);
// Same rule as order_quantity in src/demand/simulate.py
const orderQuantity = (expected, safety) => Math.ceil(expected + safety * Math.sqrt(expected + 1));

// Whole-unit plan for the four weekly orders. Without a safety level, only expected sales are ordered.
function weeklyPlan(forecast, safety) {
  let total = 0;
  return [0, 7, 14, 21].map((first) => {
    const exact = totalUnits({ forecast: forecast.slice(first, first + 7) });
    // Rounding the running total keeps the weeks adding up to the 28-day figure
    const expected = Math.round(total + exact) - Math.round(total);
    total += exact;
    const order = safety === null ? expected : Math.max(expected, orderQuantity(exact, safety));
    return { first, expected, extra: order - expected, order };
  });
}
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0);

// Fill a product list for one store, best sellers first, keeping the current choice
function fillProducts(select, items) {
  const previous = select.value;
  const names = Object.keys(items).sort((a, b) => totalUnits(items[b]) - totalUnits(items[a]));
  select.replaceChildren(
    new Option("Select a product (best sellers first)", ""),
    ...names.map((name) => new Option(itemName(name), name)));
  select.value = names.includes(previous) ? previous : "";
}

// Rows of "colour key, value, name" shown beside the pointer
function showTooltip(chart, position, title, rows) {
  tooltip.replaceChildren(element("div", title));
  for (const { name, value, color } of rows) {
    const row = element("div");
    const key = element("span", "", "key");
    key.style.background = color;
    row.append(key, element("strong", value), ` ${name}`);
    tooltip.append(row);
  }
  tooltip.hidden = false;
  const box = chart.getBoundingClientRect();
  const left = box.left + position + 14;
  const fits = left + tooltip.offsetWidth < window.innerWidth - 8;
  tooltip.style.left = `${Math.max(8, fits ? left : left - tooltip.offsetWidth - 28)}px`;
  tooltip.style.top = `${Math.max(8, box.top + 8)}px`;
}

function drawLegend(container, series) {
  container.replaceChildren(...series.map(({ name, color }) => {
    const entry = element("span");
    const key = element("span", "", "key");
    key.style.background = color;
    entry.append(key, name);
    return entry;
  }));
}

/* Line or column chart with a zero baseline.
   labels: tooltip title for each position
   ticks:  { position: text } for the horizontal axis
   format: turns a value into tooltip text */
function drawChart(container, { labels, ticks, series, format, description, columns = false }) {
  const { width, height } = container.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const margin = { top: 0.7 * rem, right: 0.7 * rem, bottom: 1.8 * rem, left: 3.4 * rem };
  const plotWidth = width - margin.left - margin.right;
  const peak = Math.max(...series.flatMap((s) => s.values), 0.1);
  const step = niceStep(peak);
  const top = Math.ceil(peak / step) * step;
  const slot = plotWidth / labels.length;
  const x = (i) => margin.left + (columns ? (i + 0.5) * slot : (i / (labels.length - 1)) * plotWidth);
  const y = (v) => height - margin.bottom - (v / top) * (height - margin.top - margin.bottom);
  const chart = svg("svg", {
    viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: 0,
    "aria-label": `${description}. Use the arrow keys to read values.`,
  });

  const tickDigits = Number.isInteger(step) ? 0 : step < 0.1 ? 2 : 1;
  for (let value = 0; value <= top + step / 2; value += step) {
    chart.append(svg("line", { class: "grid", x1: margin.left, x2: width - margin.right, y1: y(value), y2: y(value) }));
    chart.append(svg("text", { x: margin.left - 8, y: y(value) + 4, "text-anchor": "end" }, formatNumber(value, tickDigits)));
  }
  for (const [position, text] of Object.entries(ticks)) {
    const anchor = position === "0" && !columns ? "start" : "middle";
    chart.append(svg("text", { x: x(Number(position)), y: height - 0.3 * rem, "text-anchor": anchor }, text));
  }

  const cursor = svg("line", { class: "cursor", y1: margin.top, y2: height - margin.bottom, visibility: "hidden" });
  if (columns) {
    const barWidth = Math.min((slot * 0.7) / series.length, 1.3 * rem);
    series.forEach(({ values, color }, s) => values.forEach((value, i) => {
      const left = x(i) + (s - series.length / 2) * barWidth;
      chart.append(svg("rect", { x: left + 1, y: y(value), width: barWidth - 2, height: y(0) - y(value), fill: color }));
    }));
  } else {
    chart.append(cursor);
    for (const { values, color } of series) {
      // Missing values are left out, so the line stops where the data does
      const points = values.flatMap((v, i) => (v === null ? [] : [`${x(i)},${y(v)}`])).join(" ");
      chart.append(svg("polyline", { class: "series draw", points, stroke: color, pathLength: 1 }));
    }
  }

  let active = 0;
  function show(index) {
    active = Math.min(Math.max(index, 0), labels.length - 1);
    cursor.setAttribute("x1", x(active));
    cursor.setAttribute("x2", x(active));
    cursor.setAttribute("visibility", "visible");
    showTooltip(chart, x(active), labels[active], series.map(({ name, values, color }) =>
      ({ name, color, value: values[active] === null ? "No value" : format(values[active]) })));
  }
  function hide() {
    cursor.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  }
  chart.addEventListener("pointermove", (event) => {
    const share = (event.clientX - chart.getBoundingClientRect().left - margin.left) / plotWidth;
    show(columns ? Math.floor(share * labels.length) : Math.round(share * (labels.length - 1)));
  });
  chart.addEventListener("pointerleave", hide);
  chart.addEventListener("blur", hide);
  chart.addEventListener("focus", () => { if (chart.matches(":focus-visible")) show(active); });
  chart.addEventListener("keydown", (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (move) { event.preventDefault(); show(active + move); }
  });
  container.replaceChildren(chart);
}

// Labelled horizontal bars; onSelect makes each row a button
function drawBars(container, rows, onSelect) {
  const peak = Math.max(...rows.map(({ value }) => Math.abs(value)));
  container.replaceChildren(...rows.map(({ label, value, text, color = "var(--model)", current }) => {
    const row = element(onSelect ? "button" : "div", undefined, "bar-row");
    const track = element("span", undefined, "bar-track");
    const bar = element("span", undefined, "bar");
    bar.style.width = `${peak ? (Math.abs(value) / peak) * 100 : 0}%`;
    bar.style.background = color;
    track.append(bar);
    row.append(element("span", label), track, element("strong", text));
    if (onSelect) {
      row.type = "button";
      row.setAttribute("aria-pressed", Boolean(current));
      row.addEventListener("click", () => onSelect(label));
    }
    return row;
  }));
}

function drawTable(container, headers, rows, boldRow = -1) {
  const table = element("table");
  const head = element("tr");
  headers.forEach((text) => head.append(element("th", text)));
  table.append(element("thead"), element("tbody"));
  table.tHead.append(head);
  rows.forEach((cells, index) => {
    const row = element("tr", undefined, index === boldRow ? "best" : "");
    cells.forEach((text) => row.append(element("td", text)));
    table.tBodies[0].append(row);
  });
  container.replaceChildren(table);
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

// Load a page's data, then draw it now and whenever the window changes size
async function startPage(paths, setUp) {
  let files;
  try {
    files = await Promise.all(paths.map(loadJson));
  } catch (error) {
    byId("error").textContent = "The data files did not load. Refresh the page to try again.";
    byId("error").hidden = false;
    console.error(error);
    return;
  }
  const draw = setUp(...files);
  let timer;
  window.addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
}
