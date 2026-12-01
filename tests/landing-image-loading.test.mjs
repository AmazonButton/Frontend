import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const ts = createRequire(import.meta.url)('typescript');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;

for (const root of ['../src/', '../frontend/src/']) {
  const source = readFileSync(new URL(`${root}pages/LandingPage.tsx`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile('LandingPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let image;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'StorefrontProductImage') image = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  const exports = {};
  vm.runInNewContext(compile(readFileSync(new URL(`${root}data/productImages.ts`, import.meta.url), 'utf8')), { exports });
  function harness() {
    let state;
    let writes = 0;
    const component = vm.runInNewContext(compile(`const component = ${image}; component;`), {
      React: { createElement: (type, props) => ({ type, props }) },
      displayProductImage: exports.displayProductImage,
      useState: initial => { state ??= typeof initial === 'function' ? initial() : initial; return [state, value => { state = value; writes++; }]; },
      useEffect: () => {}, useRef: () => ({ current: null }),
    });
    return { render: props => component(props), writes: () => writes };
  }

  test(`${root}the known dead image is replaced before the browser requests it`, () => {
    const result = harness().render({ src: 'https://images.unsplash.com/photo-1548839140-29a749e1bc4e?w=600&q=80', alt: 'Product' });
    assert.equal(result.props.src, '/assets/products/product-placeholder.svg');
    assert.ok(result.props.width > 0 && result.props.height > 0);
    assert.equal(result.props.loading, 'lazy');
  });

  test(`${root}an image error falls back once, without retrying a failed fallback`, () => {
    const h = harness();
    const props = { src: '/missing-image.png', alt: 'Product', loading: 'eager' };
    h.render(props).props.onError();
    const fallback = h.render(props);
    assert.equal(fallback.props.src, '/assets/products/product-placeholder.svg');
    assert.equal(fallback.props.loading, 'eager');
    fallback.props.onError();
    assert.equal(h.writes(), 1);
  });
}
