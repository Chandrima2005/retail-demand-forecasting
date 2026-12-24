-- 1. Keep three stores and one department
CREATE OR REPLACE TEMP TABLE sales_wide AS
SELECT *
FROM read_csv('data/raw/sales_train_evaluation.csv')
WHERE store_id IN ('CA_1', 'TX_1', 'WI_1')
  AND dept_id = 'FOODS_3';

-- 2. Wide to long: one row per item, store and day
CREATE OR REPLACE TEMP TABLE sales_long AS
UNPIVOT sales_wide
ON COLUMNS('^d_[0-9]+$')
INTO NAME d VALUE units;

-- 3. Add date, event, SNAP and price
CREATE OR REPLACE TABLE daily_sales AS
SELECT
    s.item_id,
    s.store_id,
    CAST(c.date AS DATE) AS date,
    s.units,
    p.sell_price,
    c.event_name_1 AS event_name,
    CASE s.state_id
        WHEN 'CA' THEN c.snap_CA
        WHEN 'TX' THEN c.snap_TX
        WHEN 'WI' THEN c.snap_WI
    END AS is_snap
FROM sales_long s
JOIN read_csv('data/raw/calendar.csv') c ON s.d = c.d
LEFT JOIN read_csv('data/raw/sell_prices.csv') p
    ON  p.store_id = s.store_id
    AND p.item_id  = s.item_id
    AND p.wm_yr_wk = c.wm_yr_wk;