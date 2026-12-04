import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: name => { if (!(name in dependencies)) throw Error(name); return dependencies[name]; },
  });
  return exports;
}
const stats = { success: true, data: { totalStores: 41, activeButtons: 0, totalButtons: 12, totalOrders: 254, totalGmv: '125000' } };
const history = { success: true, data: { orderLogs: [{ id: '1', orderId: '123', orderNumber: 'ORD-123', fromStatus: 'CONFIRMED', toStatus: 'DELIVERED', changedBy: 'Người dùng thử', changedAt: '2026-12-04T02:00:00Z' }], priceLogs: [{ id: '1', productId: '25', oldPrice: 0, newPrice: 15000, changedAt: '2026-12-04T03:00:00Z' }] } };
for (const root of ['src', 'frontend/src']) {
  const metrics = load(`${root}/services/dashboard-metrics.ts`);
  const service = load(`${root}/services/admin-overview.ts`, { './dashboard-metrics': metrics });
  test(`${root}: overview maps backend fields, keeps zero and never calls GMV revenue`, () => {
    const value = service.parseOverviewStats(stats);
    assert.equal(value.activeDevices, 0);
    assert.equal(value.totalDevices, 12);
    assert.equal(value.totalGmv, 125000);
    assert.equal(value.pendingStores, null);
    assert.equal(value.totalRevenue, undefined);
    assert.equal(service.parseOverviewStats({ success: true, data: {} }).totalOrders, null);
    assert.throws(() => service.parseOverviewStats({ success: false, data: stats.data }));
  });
  test(`${root}: real order and price events have unique IDs, sort by server date and preserve actor uncertainty`, () => {
    const logs = service.parseOverviewAuditLogs(history);
    assert.equal(logs.length, 2);
    assert.equal(logs[0].id, 'price:1');
    assert.equal(logs[1].id, 'order:1');
    assert.equal(logs[0].user, null);
    assert.equal(logs[1].user.fullName, 'Người dùng thử');
    assert.equal(JSON.parse(logs[0].newValues).oldPrice, 0);
    assert.equal(logs[1].createdAt, history.data.orderLogs[0].changedAt);
  });
  test(`${root}: empty or malformed history is never padded with sample events`, () => {
    assert.equal(service.parseOverviewAuditLogs({ success: true, data: { orderLogs: [], priceLogs: [] } }).length, 0);
    assert.equal(service.parseOverviewAuditLogs({ success: true, data: [] }).length, 0);
    const canonical = { id: '99', action: 'STORE_APPROVED', entity: 'Store', entityId: '123', createdAt: '2026-12-04T02:00:00Z' };
    assert.equal(service.parseOverviewAuditLogs({ success: true, data: [canonical] }).length, 1);
    assert.throws(() => service.parseOverviewAuditLogs({ success: true, data: {} }));
    assert.throws(() => service.parseOverviewAuditLogs({ success: false, data: [] }));
    assert.throws(() => service.parseOverviewAuditLogs({ success: true, data: { orderLogs: [{ changedAt: 'invalid' }], priceLogs: [] } }));
    const page = readFileSync(`${root}/pages/admin/AdminDashboard.tsx`, 'utf8');
    assert.doesNotMatch(page, /DEFAULT_AUDIT_LOGS|sob_cached_admin_stats|Nhật ký có thể bao gồm sự kiện minh họa/);
  });
  function fetcher(context) {
    const source = readFileSync(`${root}/pages/admin/AdminDashboard.tsx`, 'utf8');
    const ast = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let expression;
    const visit = node => { if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'fetchAdminData') expression = node.initializer.getText(ast); ts.forEachChild(node, visit); };
    visit(ast);
    return vm.runInNewContext(ts.transpileModule(`(${expression})`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, context);
  }
  test(`${root}: stats and history settle independently of inventory failure and use authoritative pending total`, async () => {
    const values = {};
    const context = { ...service, metricNumber: metrics.metricNumber, adminRead: { current: 0 }, toast: { error() {} },
      api: { get: async path => {
        if (path === '/admin/stats') return { data: stats };
        if (path === '/admin/audit-logs') return { data: history };
        if (path === '/admin/stores/pending') return { data: { success: true, data: [{}], pagination: { totalItems: 125 } } };
        if (path === '/devices/unassigned') throw Error('inventory unavailable');
        return { data: { success: false } };
      } },
    };
    for (const name of ['Stats', 'AuditLogs', 'PendingStoreTotal', 'OverviewLoading', 'StatsError', 'AuditError', 'Loading']) context[`set${name}`] = value => { values[name] = value; };
    await fetcher(context)();
    assert.equal(values.Stats.totalOrders, 254);
    assert.equal(values.AuditLogs.length, 2);
    assert.equal(values.PendingStoreTotal, 125);
    assert.equal(values.OverviewLoading, false);
    context.api.get = async path => {
      if (path === '/admin/audit-logs') return { data: history };
      throw Error('unavailable');
    };
    await fetcher(context)();
    assert.equal(values.Stats, null);
    assert.match(values.StatsError, /Chưa tải được/);
    assert.equal(values.AuditLogs.length, 2);
  });
}
