function emailVerificationRequired() {
  const value = process.env.EMAIL_VERIFICATION_REQUIRED ?? 'false';
  if (!['true', 'false'].includes(value)) throw new Error('EMAIL_VERIFICATION_REQUIRED must be true or false');
  return value === 'true';
}

function activeAccount(scope) {
  return {
    ...scope,
    isActive: true,
    ...(emailVerificationRequired() ? { isVerified: true } : {
      $or: [{ role: { $ne: 'admin' } }, { isVerified: true }]
    })
  };
}

function canSignIn(user) {
  return user?.isActive === true &&
    ((!emailVerificationRequired() && user.role !== 'admin') || user.isVerified === true);
}

module.exports = { emailVerificationRequired, activeAccount, canSignIn };
