// Bound expensive password/account work without lowering bcrypt strength or changing credentials.
let active = 0;
const maxActive = 4;
function authWork(handler) {
  return async (req, res, next) => {
    if (active >= maxActive)
      return res
        .set("Retry-After", "2")
        .status(503)
        .json({ message: "Account services are busy. Please retry shortly." });
    active += 1;
    try {
      return await handler(req, res, next);
    } finally {
      active -= 1;
    }
  };
}
const snapshot = () => ({ active, limit: maxActive });
module.exports = { authWork, snapshot };
