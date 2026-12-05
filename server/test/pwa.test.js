const fs = require('node:fs');
const vm = require('node:vm');
function worker() {
  const handlers = {};
  const context = { URL, self: { location: { origin: 'https://foodshare.example' }, addEventListener: (name,handler)=>{handlers[name]=handler;} }, caches: {}, fetch: jest.fn() };
  vm.runInNewContext(fs.readFileSync('client/public/service-worker.js','utf8'),context);
  return {handlers,context};
}
test('offline worker never intercepts private endpoints, external tiles or writes',()=>{
  const {handlers}=worker();
  for(const [url,method] of [['/api/analytics/summary','GET'],['/uploads/private.png','GET'],['/socket.io/','GET'],['/api/donations/claim','POST'],['https://tile.openstreetmap.org/1.png','GET']]) {
    const respondWith=jest.fn();handlers.fetch({request:{url:new URL(url,'https://foodshare.example').href,method},respondWith});expect(respondWith).not.toHaveBeenCalled();
  }
});
test('offline navigation falls back to static help without caching authenticated HTML',async()=>{
  const {handlers,context}=worker();context.fetch.mockRejectedValue(new Error('Offline'));
  context.caches.match=jest.fn().mockResolvedValue('STATIC OFFLINE');let result;
  handlers.fetch({request:{url:'https://foodshare.example/profile',method:'GET',mode:'navigate'},respondWith:value=>{result=value;}});
  expect(await result).toBe('STATIC OFFLINE');expect(context.caches.match).toHaveBeenCalledWith('/offline.html');
});
