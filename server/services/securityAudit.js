const objectId = value => /^[a-f\d]{24}$/i.test(String(value || '')) ? String(value) : undefined;
function audit(req, event, outcome, { actor = req.user?._id, target, session } = {}) {
  console.info(JSON.stringify({
    type: 'security', event, outcome, time: new Date().toISOString(), requestId: req.id,
    actor: objectId(actor), target: objectId(target), session: objectId(session)
  }));
}
module.exports = audit;
