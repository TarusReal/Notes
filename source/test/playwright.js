// Playwright is only needed for the tests, so it isn't a dependency of the app: npm install --no-save playwright
try { module.exports = require('playwright'); } catch { module.exports = require('/opt/npm-tools/node_modules/playwright'); }
