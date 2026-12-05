# ML feasibility assessment

No production database or personal dataset was accessed. Existing source schemas and isolated fixtures were inspected. The actual size, provenance, missingness and seasonal coverage of production history are **not tested**. A production-data readiness claim cannot be made from repository tests.

The application implements a per-scope data sufficiency assessment when a user requests a baseline forecast. It counts actual retained source observations, dates and active days; demand requires one measured unit, and surplus forecasts count listings. It begins at the first stored observation, uses complete UTC days only and rejects unsupported roles/filters. At least 84 complete days, 50 nonzero days and 200 source records are required. These conservative engineering gates are not a guarantee of useful predictive accuracy. Gaps after the first record are zero recorded activity, not proof of zero real demand.

| Capability | Decision |
| --- | --- |
| Demand / surplus baseline forecasting | Implemented with live-data gating, chronological evaluation and explicit unavailable state. Operational applicability depends on the account's real history. |
| Experimental training | Implemented as a reproducible seeded synthetic CLI, clearly labeled experimental. It never loads application secrets, connects a database or publishes a model. |
| Text food-category classifier | Deferred: no reviewed labeled dataset, balanced class coverage or held-out human evaluation was available. Existing donor-declared categories are used for reporting; they are not verified training labels. No unsupported precision/recall/F1/confusion matrix is invented. |
| Delivery failure predictor | Deferred: no representative audited failures and historical predictive feature snapshots. Current state and expired GPS fixes cannot reconstruct leakage-safe training inputs. No profiling or automatic rejection is introduced. |
| Capacity utilization / inferred people fed | Unavailable without measured turnover, time-aligned capacity and reliable individual receipt data. |
| Warehouse / Python / FastAPI / external ML service | Not justified for the current bounded deterministic baselines. |

Before training richer models, authorize a privacy-reviewed, deidentified historical study with source provenance, duplicate/import checks, missing-value rates, per-unit volume, class balance and more than one seasonal cycle. Preserve time splits and avoid attributes or outcomes that were unavailable at prediction time. Evaluate subgroup error and the effect of unserved organizations without exposing identities. Safety and mandatory allocation eligibility remain authoritative regardless of future predictive work.
