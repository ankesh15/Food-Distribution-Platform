export function navigation(role) {
  const common = [['Notifications', '/notifications'], ['Impact', '/analytics'], ['Profile & security', '/profile']];
  const verification = [role === 'admin' ? 'Verification queue' : 'Verification', '/verification'];
  if (role === 'volunteer') return [['Deliveries', '/deliveries'], verification, ...common, ['Safety reports', '/safety']];
  const base = [['Overview', '/dashboard'], ['Browse food', '/donations']];
  if (role === 'recipient' || role === 'admin') base.push(['Food matches', '/recommendations']);
  if (role === 'donor' || role === 'admin') base.push(['Create donation', '/create-donation']);
  base.push(['Community requests', '/requests'], ['Direct pickups', '/volunteers'], ['Deliveries', '/deliveries'], ['Food map', '/map']);
  if (role === 'admin') base.push(['Administration', '/admin']);
  return [...base, verification, [role === 'admin' ? 'Safety & moderation' : 'Safety reports', '/safety'], ...common];
}
