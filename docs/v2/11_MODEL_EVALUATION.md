# Model evaluation evidence

Command actually executed: `node scripts/evaluate-forecasts.js`.

This is an **experimental synthetic fixture**, not a measurement of real-world forecast accuracy. Fixed LCG seed 731 creates 140 daily seasonal observations with bounded noise and 560 illustrative source-record equivalents. Dates are 1 January–20 May 2026. The command is deterministic, prints a prominently labeled JSON report and never contacts the application database or replaces an operational model.

Chronological split: 98 training, 21 validation and 21 test days. Validation MAE: seasonal-naive-7 2.285714; historical-average 5.242954; moving-average-7 5.326531. Selected seasonal-naive-7. Holdout **MAE 1.476190, RMSE 1.812654**, 21 observations. These numbers describe only the seeded fixture.

Automated tests verify deterministic selection, exact zero-error seasonality, invalid and insufficient inputs, future holdout perturbation without validation changes, scoped endpoint authorization, sufficient stored-history behavior, exclusion of the incomplete current day, seven-day output bounds and absence of predictions on insufficient history. No production accuracy claim, text-classifier evaluation or failure-risk score is available.

The explicit date/unit gates, no downloaded artifact path and separation of synthetic CLI from operational database reads protect experimental/operational separation. A real deployment must inspect provenance and assess source-history quality before using even these baseline estimates for planning.
