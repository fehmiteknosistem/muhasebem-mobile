import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const config = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
assert.equal(config.appId, 'muhasebem.net.tr');
assert.equal(config.webDir, 'dist');
console.log('Mobil yapılandırma temel kontrolü başarılı.');
