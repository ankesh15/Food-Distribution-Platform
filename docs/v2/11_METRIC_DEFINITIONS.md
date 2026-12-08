# Metric definitions

All dates are UTC. `from` is inclusive; the API converts inclusive `to` to exclusive next midnight. Default is 90 dates including today. Weekly groups begin Monday. Trends omit empty buckets; a missing displayed row is no recorded activity, not measured zero demand. Unless explicitly marked snapshot or event, totals refer to **source records created in the selected dates and their current status**. The preceding equal-duration creation cohort provides an absolute listing comparison. It is not a historical snapshot comparison.

| Metric | Numerator / denominator, source and exclusions |
| --- | --- |
| Donation totals/states | Scoped Donation count; current effective status. Available/claimed records past expiry or pickup close count as expired even with the worker off. |
| Completion / expiration rate | Completed / all cohort donations ×100; effective expired / all cohort donations ×100. Empty denominator produces null, not a fabricated rate. |
| Food redistributed | Sum quantity.amount for completed cohort donations, grouped by original quantity.unit. Servings mean reported servings. No people-fed, meals, weight or environmental conversion is inferred. |
| Claim latency | Average claimedAt−createdAt in minutes, excluding missing/non-date or reversed pairs. |
| Pickup latency | Average pickupTime−claimedAt, same exclusions. |
| Allocation fairness | Jain index = (Σ claims per allocated recipient)² / (N × Σ squared recipient claims). Only recipients with an allocation in the visible cohort are counted; it does not measure fairness for unserved eligible people. Null with no allocation. |
| Requests / fulfillment | Source FoodRequest states; filled/all cohort requests ×100. Fulfillment duration uses fulfilledAt−createdAt only for filled records with valid pairs. Historical missing fulfillment timestamps are not imputed. |
| Outstanding demand | Open/committed unexpired requests, grouped by measured unit; unknown free-text quantities have a separate unmeasured request count, not an inferred amount. Request expiry removes current demand, not its historical creation. |
| Category / region demand | Count requests by declared category; admin-only publicArea count, up to 25 areas, with undeclared area separate. The regional chart is request activity, not an estimate of people in need. |
| Registered / active accounts | Current account snapshots, grouped by stored role; active means isActive, not recently online. |
| Approved / active volunteers | Current verified individual-volunteer profiles; current tasks with an activeFor reservation. These are not historical date-cohort counts. |
| Accepted assignments | DeliveryEvent action=accept in selected event dates. Reassignment acceptance is a separate real event; donor/recipient views do not expose unrelated volunteer events. |
| Delivery outcomes | Scoped Delivery creation cohort current states. Success = delivered/(delivered+failed), null without terminal outcomes. Cancellation excluded from that denominator. |
| Delivery duration / transported food | deliveredAt−pickedUpAt in minutes with valid ordered dates; delivered snapshot quantity grouped by original unit. No historical travel distance is available because the privacy model retains only the latest short-lived fix. |
| Recommendations | Distinct versioned Recommendation receipts generated in dates; repeated equivalent reads deduplicate. Acceptance joins the actual donation winning receipt and recipient. Completed and effective-expired outcomes use that linked donation. Average accepted score excludes unaccepted receipts. Denominator is generated retained receipts, not clicks or impressions. No rejection inferred from inactivity. Donor/unit metadata is available only on new receipts. |
| Job / notification health | Current states of retained jobs created in period, grouped by kind/state. Completed email/SMS means provider accepted the submission, never confirmed end-user delivery. Persisted in-app notification events mean an inbox record exists, not that a human read it. |
| Complaints / resolution | Retained Incident creation cohort states/types; resolution duration uses the first recorded resolved investigation entry for currently resolved incidents and ordered dates. Missing evidence is excluded. |
| Verification activity | Organization history entries in selected event dates, by recorded review status. Source history retains its latest 50 actions; older actions cannot be invented. |

Category/unit filters apply to donation/request/recommendation sections. Delivery category uses its linked donation and unit uses the delivery quantity snapshot. Assignment event counts and administrative operational snapshots are labeled independent of those food filters. Deleted source records disappear from source-cohort metrics; retained domain facts preserve known activity separately. Receiving-capacity utilization, aggregate GPS distance and environmental savings are unavailable because the required measurements are absent.
