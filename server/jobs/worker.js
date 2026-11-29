const { enqueue, processOne } = require('./queue');
const { writeLog, errorName } = require('../utils/logger');

const minute = 60_000;
const intervals = { 'donation-maintenance': minute, retention: 60 * minute, 'analytics-maintenance': 5 * minute };

function createWorker(handlers, { enabled = true, interval = 1000, clock = () => new Date() } = {}) {
  let timer;
  let active;
  let running = false;
  let lastPollAt;
  const scheduled = new Map();

  async function scheduleMaintenance(now) {
    for (const [kind, cadence] of Object.entries(intervals)) {
      const period = Math.floor(+now / cadence);
      if (scheduled.get(kind) === period) continue;
      await enqueue({ key: `${kind}:${period}`, kind, at: now, deadline: new Date(+now + cadence) });
      scheduled.set(kind, period);
    }
  }

  async function poll() {
    try {
      await scheduleMaintenance(clock());
      for (let i = 0; i < 20 && running; i += 1) {
        if (!await processOne(handlers, { clock })) break;
      }
      lastPollAt = clock();
    } catch (error) {
      writeLog('error', 'background_poll_failed', { error: errorName(error) });
    } finally {
      if (running) {
        timer = setTimeout(tick, interval);
        timer.unref();
      }
    }
  }

  function tick() { active = poll(); }
  function start() {
    if (!enabled || running) return;
    running = true;
    tick();
  }
  async function stop() {
    running = false;
    clearTimeout(timer);
    await active;
  }
  function snapshot() { return { enabled, running, lastPollAt: lastPollAt || null }; }

  return { start, stop, snapshot };
}

module.exports = { createWorker };
