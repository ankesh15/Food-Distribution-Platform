const { authenticateAccess } = require('./sessions');
const audit = require('./securityAudit');

function socketOptions(origins) {
  const attempts = new Map();
  let minute = 0;
  return {
    transports: ['websocket'],
    maxHttpBufferSize: 16384,
    allowRequest(req, accept) {
      if (!origins.includes(req.headers.origin)) return accept('Origin rejected', false);
      const current = Math.floor(Date.now() / 60000);
      if (current !== minute) { attempts.clear(); minute = current; }
      const peer = req.socket.remoteAddress;
      if (!attempts.has(peer) && attempts.size >= 4096) return accept('Connection limit reached', false);
      const count = (attempts.get(peer) || 0) + 1;
      attempts.set(peer, count);
      accept(null, count <= 120);
    }
  };
}
function secureSockets(io) {
  io.use(async (socket, next) => {
    try {
      const identity = await authenticateAccess(socket.handshake.auth?.token);
      if (!identity) return next(new Error('Authentication required'));
      socket.data.identity = identity;
      next();
    } catch { next(new Error('Authentication required')); }
  });
  // The application uses push events only. No client event can join a room or write data.
  const connections = new Map();
  io.on('connection', async socket => {
    const { user, session, exp } = socket.data.identity;
    const sessionId = session.id;
    if ((connections.get(sessionId) || 0) >= 8) return socket.disconnect(true);
    connections.set(sessionId, (connections.get(sessionId) || 0) + 1);
    socket.use(() => socket.disconnect(true));
    // Join the revocation room first, then revalidate before exposing subscription data.
    socket.join(`session-${sessionId}`);
    socket.join(`revocation-user-${user.id}`);
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, exp * 1000 - Date.now()));
    const revalidate = async () => {
      try { if (!await authenticateAccess(socket.handshake.auth?.token)) socket.disconnect(true); }
      catch { socket.disconnect(true); }
    };
    const check = setInterval(revalidate, 60000);
    socket.once('disconnect', () => {
      clearTimeout(expiry);
      clearInterval(check);
      const remaining = (connections.get(sessionId) || 1) - 1;
      if (remaining) connections.set(sessionId, remaining);
      else connections.delete(sessionId);
    });
    await revalidate();
    if (!socket.connected) return;
    socket.join(`user-${user.id}`);
    socket.join(`role-${user.role}`);
    audit({}, 'socket_connect', 'success', { actor: user.id, session: sessionId });
  });
}
module.exports = { socketOptions, secureSockets };
