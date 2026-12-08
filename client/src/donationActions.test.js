import { allowsDonationAction } from './donationActions';

test('expired listings can be cancelled with a claim and deleted without one', () => {
  expect(allowsDonationAction('cancel', 'expired', true)).toBe(true);
  expect(allowsDonationAction('delete', 'expired', true)).toBe(false);
  expect(allowsDonationAction('cancel', 'expired', false)).toBe(false);
  expect(allowsDonationAction('delete', 'expired', false)).toBe(true);
});

test('pickup and completion have separate source states', () => {
  expect(allowsDonationAction('pickup', 'claimed', true)).toBe(true);
  expect(allowsDonationAction('complete', 'claimed', true)).toBe(false);
  expect(allowsDonationAction('complete', 'picked-up', true)).toBe(true);
});
