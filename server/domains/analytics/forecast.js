// Baselines only: no downloaded artifacts, feature execution or external model service.
const { day } = require('./input');
const version = 'foodshare-baselines-v1';
const mean = values => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
function predict(method, history, trainingMean) {
  if (method === 'historical-average') return trainingMean;
  if (method === 'moving-average-7') return mean(history.slice(-7));
  return history[Math.max(0, history.length - 7)] || 0;
}
function evaluate(method, train, actual) {
  const history = [...train], errors = [];
  const trainingMean = mean(train);
  for (const value of actual) {
    errors.push(value - predict(method, history, trainingMean));
    history.push(value); // One-step evaluation: only already observed days become inputs.
  }
  return { mae: mean(errors.map(Math.abs)), rmse: Math.sqrt(mean(errors.map(value => value ** 2))), absoluteErrors: errors.map(Math.abs) };
}
function fit(series, { experimental = false, observations = 0, dates = [] } = {}) {
  if (!Array.isArray(series) || series.some(value => !Number.isFinite(value) || value < 0) || series.length > 366) throw new Error('Invalid forecasting series');
  const nonzeroDays = series.filter(value => value > 0).length;
  const coverage = { days: series.length, nonzeroDays, observations, from: dates[0] || null, to: dates.at(-1) || null };
  if (series.length < 84 || nonzeroDays < 50 || observations < 200) return { status: 'insufficient-data', version, experimental, coverage, reason: 'Requires 84 complete UTC days, 50 nonzero days and 200 source records. Synthetic fixtures never qualify operational accounts.' };
  const trainEnd = Math.floor(series.length * .7), validationEnd = Math.floor(series.length * .85);
  const train = series.slice(0, trainEnd), validation = series.slice(trainEnd, validationEnd), test = series.slice(validationEnd);
  const candidates = ['historical-average', 'moving-average-7', 'seasonal-naive-7'].map(method => ({ method, ...evaluate(method, train, validation) }));
  candidates.sort((a, b) => a.mae - b.mae || a.method.localeCompare(b.method));
  const chosen = candidates[0].method;
  const evaluation = evaluate(chosen, series.slice(0, validationEnd), test);
  const errors = [...evaluation.absoluteErrors].sort((a, b) => a - b);
  const radius = errors[Math.min(errors.length - 1, Math.ceil(errors.length * .9) - 1)];
  const history = [...series];
  const predictions = Array.from({ length: 7 }, (_, i) => {
    const value = predict(chosen, history, mean(series)); history.push(value);
    const date = dates.length ? new Date(+new Date(dates.at(-1)) + (i + 1) * day).toISOString().slice(0, 10) : `future-day-${i + 1}`;
    return { date, estimate: value, lower: Math.max(0, value - radius), upper: value + radius };
  });
  return { status: 'available', experimental, version, method: chosen, coverage,
    split: { training: train.length, validation: validation.length, test: test.length, chronological: true },
    validation: candidates.map(({ method, mae, rmse }) => ({ method, mae, rmse })),
    evaluation: { mae: evaluation.mae, rmse: evaluation.rmse, observations: test.length }, predictions,
    uncertainty: 'Empirical 90th percentile absolute one-step holdout error; not a calibrated seven-day confidence interval.',
    limitations: 'No holidays, causal inference or traffic signals. Short history cannot establish annual seasonality. Baselines do not change safety or allocation eligibility.' };
}
module.exports = { fit, evaluate, predict, version };
