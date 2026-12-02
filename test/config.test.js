import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lanAddresses } from '../server/config.js';

const v4 = (address) => ({ family: 'IPv4', internal: false, address });

test("Tailscale is its tunnel's 100.x address, not a company Wi-Fi's", () => {
  const got = lanAddresses({ en0: [v4('100.64.20.30')], utun4: [v4('100.101.7.12')], bridge100: [v4('172.16.99.1')] });
  assert.deepEqual(got, [
    { name: 'en0', address: '100.64.20.30', tailscale: false },
    { name: 'utun4', address: '100.101.7.12', tailscale: true },
  ]);
  // Without Tailscale there is none, and remote access stays off rather than open on the Wi-Fi.
  assert.equal(lanAddresses({ en0: [v4('100.64.20.30')] }).find((a) => a.tailscale), undefined);
});
