# Forecast and data verification

29 November 2026. Inspected `server/domains/analytics/{forecast,report,input,events}.js`, analytics tests, data inspection and evaluation scripts. Implemented capability is deterministic baseline forecasting; there is no advanced trained model, downloadable artifact, Python service or Redis requirement.

`fit` accepts only finite nonnegative values, at most 366 days. Operational gates require 84 complete UTC days, 50 nonzero days and 200 source records. Reports derive scopes on the server from authoritative collections. Empty/short history returns `insufficient-data`, never fabricated predictions. Dates/units and unknown historical values remain explicit. Source dates are creation cohorts, not proof of meals consumed.

Methods: historical mean, seven-day moving mean and weekly seasonal naive. Chronological 70/15/15 train/validation/test split; choose method on validation MAE, then evaluate once on held-out test. One-step evaluation incorporates only already observed days. Version `foodshare-baselines-v1`; seeded synthetic experiment is reproducible and clearly labeled. Metrics and split saved in [actual experiment](../verification/12-forecast-experiment.json). Synthetic MAE/RMSE demonstrate the code path only; **no operational accuracy claim** is supported. The empirical error range is not a calibrated seven-day confidence interval.

Existing analytics tests cover reproducibility, history gates, no future leakage, scoped access and missing data. P12-005 preserves outputs while hoisting a loop-invariant mean. No model artifact exists, so absent-file deserialization tests are not applicable; insufficient-data fallback is tested. Predictions are advisory and do not participate in authorization, food safety, claiming or allocation.

Real-data quality and seasonal representativeness are untested. Richer ML, causal effects and automated decisions remain deferred until consented, sufficient historical data and an approved evaluation protocol exist.
