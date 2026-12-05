function cell(value) {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+\-@\t\r]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function csv(data) {
  const rows = [['section', 'metric', 'period_or_unit', 'value']];
  for (const [section, body] of Object.entries({ donations: data.donations, deliveries: data.deliveries, requests: data.requests })) {
    for (const [state, value] of Object.entries(body.states)) rows.push([section, state, 'records', value]);
    for (const row of body.quantities || []) rows.push([section, 'completed quantity', row._id, row.amount]);
    for (const row of body.trend || []) rows.push([section, 'created', new Date(row._id).toISOString().slice(0, 10), row.count]);
    for (const row of body.outstanding || []) rows.push([section, 'outstanding demand', row._id, row._id === 'unmeasured' ? row.requests : row.amount]);
    for (const [metric, value] of Object.entries(body.timing || {})) if (typeof value === 'number') rows.push([section, metric, 'minutes', value]);
    for (const metric of ['completionRate', 'expirationRate', 'successRate', 'fulfillmentRate']) if (body[metric] != null) rows.push([section, metric, 'percent', body[metric]]);
  }
  for (const [key, value] of Object.entries(data.matching)) if (typeof value === 'number') rows.push(['matching', key, 'receipts', value]);
  if (data.operational) {
    for (const key of ['registeredAccounts', 'activeAccounts', 'organizationStates']) {
      for (const [label, value] of Object.entries(data.operational[key] || {})) rows.push(['operations', key, label, value]);
    }
    for (const job of data.operational.jobStates || []) rows.push(['operations', 'retained jobs', `${job._id.kind}:${job._id.state}`, job.count]);
    for (const incident of data.operational.incidents?.states || []) rows.push(['operations', 'incident state', incident._id, incident.count]);
    for (const entry of data.operational.verificationActivity || []) rows.push(['operations', 'verification activity', entry._id, entry.count]);
  }
  if (rows.length > 1500) throw new Error('Export exceeds bounded report size');
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
module.exports = { csv, cell };
