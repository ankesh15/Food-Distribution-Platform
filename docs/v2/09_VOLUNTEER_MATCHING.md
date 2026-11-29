# Volunteer matching

Approved volunteers receive capacity-, storage-, service-area- and availability-screened tasks. Active assignments suppress new recommendations. Consenting car and van volunteers with a configured road provider receive ranked journey estimates using service center → pickup → drop-off. Both handovers reserve five minutes. Completion must fit a declared availability interval, maximum journey duration and the food consumption deadline.

The score is 100 times one minus arrival duration divided by remaining pickup time, clamped to zero through 100. Ties use earlier pickup close. The bounded page is ranked; it is not a global fleet optimum. Acceptance rechecks the current profile and route where this routing mode is enabled, then uses the existing transaction and unique active assignment index.

Unconfigured providers, unsupported vehicle modes and absent pins have an explicit travel-check-needed state. They remain part of the preexisting manual task discovery workflow and never receive a fabricated feasible route score. Live locations are not reused from a prior assignment to infer current whereabouts. Profile service-center coordinates require separate road consent.

The remaining-stop planner supports the current one-task capacity model. It preserves pickup before drop-off and validates deadlines. Multi-donation batching is not applicable to this model without a separately reviewed change to custody and assignment constraints.
