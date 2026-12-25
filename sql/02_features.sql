-- 1. Before launch, sales are unknown, not zero
CREATE OR REPLACE TEMP TABLE sales_clean AS
SELECT
    * EXCLUDE (units),
    CASE WHEN sell_price IS NOT NULL THEN units END AS units
FROM daily_sales;

-- 2. Every sales feature looks back at least 28 days
CREATE OR REPLACE TEMP TABLE all_features AS
SELECT
    item_id,
    store_id,
    date,
    units,
    LAG(units, 28) OVER series AS lag_28,
    LAG(units, 35) OVER series AS lag_35,
    AVG(units) OVER week_window AS roll_mean_7,
    AVG(units) OVER month_window AS roll_mean_28,
    AVG(units) OVER quarter_window AS roll_mean_91,
    sell_price,
    sell_price / LAG(sell_price, 28) OVER series - 1 AS price_change_28,
    ISODOW(date) AS weekday,
    MONTH(date) AS month,
    event_name,
    is_snap
FROM sales_clean
WINDOW
    series AS (PARTITION BY item_id, store_id ORDER BY date),
    week_window AS (
        PARTITION BY item_id, store_id ORDER BY date
        ROWS BETWEEN 34 PRECEDING AND 28 PRECEDING
    ),
    month_window AS (
        PARTITION BY item_id, store_id ORDER BY date
        ROWS BETWEEN 55 PRECEDING AND 28 PRECEDING
    ),
    quarter_window AS (
        PARTITION BY item_id, store_id ORDER BY date
        ROWS BETWEEN 118 PRECEDING AND 28 PRECEDING
    );

-- 3. Keep only days when the product was on sale
CREATE OR REPLACE TABLE features AS
SELECT *
FROM all_features
WHERE units IS NOT NULL;