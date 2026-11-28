const { sendQueuedAccountLink } = require('./accountDelivery');
const { listingFanout, sendInbox, sendProvider, providers } = require('./donationDelivery');
const { maintainDonations, maintainRetention } = require('./maintenance');
const { retryWorkflowInbox } = require('./inboxDelivery');

function createHandlers(io) {
  const handlers = {
    'account-link': sendQueuedAccountLink,
    'listing-fanout': listingFanout,
    'donation-maintenance': maintainDonations,
    retention: maintainRetention,
    inbox: (job, clock) => sendInbox(job, clock, io),
    'workflow-inbox': (job, clock) => retryWorkflowInbox(job, clock, io)
  };
  for (const kind of Object.keys(providers)) handlers[kind] = sendProvider;
  return handlers;
}

module.exports = { createHandlers };
