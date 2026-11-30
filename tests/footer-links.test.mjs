import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const ts = createRequire(import.meta.url)('typescript');
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const transpile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const content = {};
vm.runInNewContext(transpile(read('../src/content/public-content.ts')), { exports: content });
const ast = ts.createSourceFile('Footer.tsx', read('../src/layouts/Footer.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let groups;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'footerGroups') groups = node.initializer.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
const authority = {};
vm.runInNewContext(transpile(read('../src/utils/authority.ts')), { exports: authority });
const routes = new Set([...read('../src/App.tsx').matchAll(/path="([^"]+)"/g)].map(match => match[1]));
function links(role) {
  return vm.runInNewContext(`(${groups})`, {
    user: role ? { role } : null,
    customerNavigation: !role || role === 'CUSTOMER',
    PUBLIC_LINK_GROUPS: content.PUBLIC_LINK_GROUPS,
    getRoleHomePath: authority.getRoleHomePath,
  }).flatMap(group => group.links);
}

test('Footer destinations exist, including public article anchors', () => {
  for (const role of [null, 'CUSTOMER', 'STORE_OWNER', 'SYSTEM_ADMIN', 'SYSTEM_STAFF']) {
    for (const link of links(role)) {
      const [path, hash] = link.to.split('#');
      const article = content.PUBLIC_ARTICLES.find(item => item.path === path);
      assert.ok(routes.has(path) || article, `${role}: ${link.to}`);
      if (hash) assert.ok(article?.sections.some(section => section.id === hash), link.to);
    }
  }
});

test('Customers have order tracking while other roles receive their own workspace', () => {
  assert.ok(links(null).some(link => link.to === '/customer/orders'));
  assert.ok(links('CUSTOMER').some(link => link.to === '/customer/orders'));
  for (const role of ['STORE_OWNER', 'SYSTEM_ADMIN', 'SYSTEM_STAFF']) {
    assert.ok(!links(role).some(link => link.to.startsWith('/customer/')));
    assert.ok(links(role).some(link => link.to === authority.getRoleHomePath(role)));
  }
});
