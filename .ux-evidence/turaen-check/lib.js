const { CDP } = require('./cdp');
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const log = (id, data) => { results.push({ id, data }); console.log('##' + id + '## ' + JSON.stringify(data)); };

async function boot() {
  const c = await CDP.attach();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await c.navigate('http://localhost:3123/turaen', 6000);
  return c;
}
function finish(name) {
  fs.writeFileSync(path.join(__dirname, name), JSON.stringify(results, null, 1));
}

module.exports = { boot, log, sleep, results, finish };
