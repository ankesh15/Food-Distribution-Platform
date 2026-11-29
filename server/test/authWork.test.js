const { authWork, snapshot } = require("../middleware/authWork");
test("expensive account work is bounded, releases on failure, and cannot escape on an early response", async () => {
  const finishes = [];
  const heavy = authWork(
    () => new Promise((resolve) => finishes.push(resolve)),
  );
  const pending = Array.from({ length: 4 }, () => heavy({}, {}));
  const res = {
    set: jest.fn().mockReturnThis(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
  await heavy({}, res);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.set).toHaveBeenCalledWith("Retry-After", "2");
  expect(snapshot()).toEqual({ active: 4, limit: 4 });
  finishes.forEach((done) => done());
  await Promise.all(pending);
  expect(snapshot().active).toBe(0);
  await expect(
    authWork(async () => {
      throw new Error("Fixture failure");
    })({}, {}),
  ).rejects.toThrow("Fixture failure");
  expect(snapshot().active).toBe(0);
});
