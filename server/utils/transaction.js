const transactionSupport = new WeakMap();

function supportsTransactions(db) {
  if (!transactionSupport.has(db)) {
    transactionSupport.set(db, db.admin().command({ hello: 1 })
      .then(result => Boolean(result.setName || result.msg === 'isdbgrid'))
      .catch(error => {
        transactionSupport.delete(db);
        throw error;
      }));
  }
  return transactionSupport.get(db);
}

async function atomicWhenSupported(connection, work) {
  if (!await supportsTransactions(connection.db)) return work();
  let value;
  await connection.transaction(async session => { value = await work(session); });
  // Mongoose 7 does not return the callback result from the driver.
  return value;
}

module.exports = { atomicWhenSupported, supportsTransactions };
