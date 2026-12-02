import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const ts = createRequire(import.meta.url)('typescript');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function extractNode(source, name, kind) {
  const ast = ts.createSourceFile('StoreDevicesPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let code = null;
  function visit(n) {
    if (kind === 'function' && ts.isFunctionDeclaration(n) && n.name?.getText(ast) === name) {
      code = n.getText(ast);
    }
    if (kind === 'var' && ts.isVariableDeclaration(n) && n.name?.getText(ast) === name) {
      code = n.initializer?.getText(ast);
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  assert.ok(code, `Missing ${kind} ${name} in StoreDevicesPage.tsx`);
  return code;
}

const owner = { id: '12', role: 'STORE_OWNER', storeId: '5' };

for (const base of ['../src/', '../frontend/src/']) {
  const flow = await import(`${base}services/device-connection.ts`);
  const source = readFileSync(new URL(`${base}pages/store/StoreDevicesPage.tsx`, import.meta.url), 'utf8');

  test(`${base}bleReceiptSeenAt ranks newer BLE detections above older ones and 0 when unseen/out-of-scope`, () => {
    const disk = makeStorage();
    const d50 = { id: '50', deviceId: 'SOB-000050', storeId: '5' };
    const d52 = { id: '52', deviceId: 'SOB-000052', storeId: '5' };
    const d54 = { id: '54', deviceId: 'SOB-000054', storeId: '5' };

    const keyPrefix = flow.connectionDraftKey(owner);
    disk.setItem(`${keyPrefix}:receipt:SOB-000052`, JSON.stringify({
      deviceId: 'SOB-000052',
      buttonId: '52',
      storeId: '5',
      seenAt: '2026-12-02T01:00:00.000Z',
    }));
    disk.setItem(`${keyPrefix}:receipt:SOB-000050`, JSON.stringify({
      deviceId: 'SOB-000050',
      buttonId: '50',
      storeId: '5',
      seenAt: '2026-12-02T01:05:00.000Z',
    }));

    assert.equal(flow.bleReceiptSeenAt(disk, owner, d54), 0);
    assert.ok(flow.bleReceiptSeenAt(disk, owner, d52) > 0);
    assert.ok(flow.bleReceiptSeenAt(disk, owner, d50) > flow.bleReceiptSeenAt(disk, owner, d52));
    assert.equal(flow.bleReceiptSeenAt(disk, { ...owner, storeId: '99' }, d52), 0);
  });

  test(`${base}StoreDevicesPage sorts BLE devices first and colors battery levels by threshold`, () => {
    const batteryFnCode = extractNode(source, 'getBatteryAppearance', 'function');
    const getBatteryAppearance = vm.runInNewContext(
      ts.transpileModule(`${batteryFnCode}; getBatteryAppearance;`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText,
      {}
    );

    assert.equal(getBatteryAppearance(null).label, '—');
    assert.match(getBatteryAppearance(null).pillClass, /zinc/);
    assert.equal(getBatteryAppearance(5).label, '5%');
    assert.match(getBatteryAppearance(5).pillClass, /rose/);
    assert.match(getBatteryAppearance(19).textClass, /rose/);
    assert.match(getBatteryAppearance(20).pillClass, /amber/);
    assert.match(getBatteryAppearance(49).textClass, /amber/);
    assert.match(getBatteryAppearance(50).pillClass, /emerald/);
    assert.match(getBatteryAppearance(87).pillClass, /emerald/);
    assert.match(getBatteryAppearance(100).textClass, /emerald/);

    const disk = makeStorage();
    const d54 = { id: '54', deviceId: 'SOB-000054', storeId: '5', status: 'ACTIVE', batteryLevel: 5 };
    const d53 = { id: '53', deviceId: 'SOB-000053', storeId: '5', status: 'ACTIVE', batteryLevel: 100 };
    const d52 = { id: '52', deviceId: 'SOB-000052', storeId: '5', status: 'ACTIVE', batteryLevel: 87 };
    const d50 = { id: '50', deviceId: 'SOB-000050', storeId: '5', status: 'ACTIVE', batteryLevel: 35 };

    const keyPrefix = flow.connectionDraftKey(owner);
    disk.setItem(`${keyPrefix}:receipt:SOB-000052`, JSON.stringify({
      deviceId: 'SOB-000052', buttonId: '52', storeId: '5', seenAt: '2026-12-02T01:00:00.000Z',
    }));
    disk.setItem(`${keyPrefix}:receipt:SOB-000050`, JSON.stringify({
      deviceId: 'SOB-000050', buttonId: '50', storeId: '5', seenAt: '2026-12-02T01:10:00.000Z',
    }));

    const scoreFnCode = extractNode(source, 'getBleSortScore', 'var');
    const filteredExpr = extractNode(source, 'filteredDevices', 'var');
    const sorted = vm.runInNewContext(
      ts.transpileModule(
        `const getBleSortScore = ${scoreFnCode}; const filtered = ${filteredExpr}; filtered;`,
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
      ).outputText,
      {
        devices: [d54, d52, d53, d50],
        searchQuery: '',
        statusFilter: 'ALL',
        productFilter: 'ALL',
        user: owner,
        localStorage: disk,
        bleReceiptSeenAt: flow.bleReceiptSeenAt,
      }
    );

    assert.deepEqual(
      sorted.map((d) => d.deviceId),
      ['SOB-000050', 'SOB-000052', 'SOB-000054', 'SOB-000053']
    );
  });

  const runtime = await import(`${base}services/device-runtime.ts`);
  test(`${base}telemetry seeds cached heartbeats and normalizes hardware alert/press signals across REST refreshes`, () => {
    const telemetry = runtime.createDeviceTelemetry();
    const t0 = Date.parse('2026-12-02T01:20:00.000Z');
    const cachedRow = {
      deviceId: 'SOB-000052',
      status: 'ACTIVE',
      customerId: '41',
      storeId: '5',
      productId: '7',
      canOrder: true,
      lastSeenAt: new Date(t0 - 15_000).toISOString(),
      batteryLevel: 87,
    };
    telemetry.seed([cachedRow], t0);

    const faultPayload = runtime.normalizeHardwareSignalPayload(
      { deviceId: 'SOB-000052', battery: 18, rssi: -61, occurredAt: new Date(t0 - 2_000).toISOString() },
    );
    telemetry.record(faultPayload, t0);

    const pressSignal = runtime.normalizeHardwareSignalPayload(
      { deviceId: 'SOB-000050', batteryLevel: 100 },
      new Date(t0 - 1_000).toISOString(),
    );
    telemetry.record(pressSignal, t0);

    const restRows = [
      { deviceId: 'SOB-000052', status: 'ACTIVE', customerId: '41', storeId: '5', productId: '7', canOrder: true, lastSeenAt: null },
      { deviceId: 'SOB-000050', status: 'ACTIVE', customerId: '41', storeId: '5', productId: '7', canOrder: true, lastSeenAt: null },
    ];
    const merged = telemetry.merge(restRows);
    assert.equal(runtime.deviceRuntime(merged[0], t0).running, true);
    assert.equal(merged[0].batteryLevel, 18);
    assert.equal(merged[0].wifiRSSI, -61);
    assert.equal(runtime.deviceRuntime(merged[1], t0).running, true);
  });
}
