import actions from '../../shared/donation-actions.json';

export function allowsDonationAction(action, status, hasClaim) {
  const { from, claimedFrom, unclaimedFrom } = actions[action];
  return from.includes(status) || Boolean((hasClaim ? claimedFrom : unclaimedFrom)?.includes(status));
}
