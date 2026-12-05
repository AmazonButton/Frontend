import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
function load(path, dependencies = {}, globals = {}) {
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => dependencies[name] ?? require(name), ...globals });
  return exports;
}

for (const root of ['src', 'frontend/src']) {
  const helpers = load(`${root}/utils/vnd-input.ts`);
  let hooks;
  const document = { activeElement: null };
  const { VndAmountInput } = load(`${root}/components/common/VndAmountInput.tsx`, {
    '../../utils/vnd-input': helpers,
    react: {
      ...require('react'),
      useRef: initial => hooks.refs[hooks.cursor++] ??= { current: initial },
      useLayoutEffect: effect => hooks.effects.push(effect),
    },
  }, { document });
  function field(value = '') {
    let raw = value;
    let element;
    const state = { refs: [], cursor: 0, effects: [] };
    const input = {
      value: '', selectionStart: 0, selectionEnd: 0,
      setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    };
    const render = () => {
      hooks = state;
      state.cursor = 0;
      state.effects = [];
      element = VndAmountInput({ value: raw, onValueChange: digits => { raw = digits; render(); } });
      element.ref.current = input;
      // Model a controlled input commit moving the browser selection to the end.
      input.value = element.props.value;
      input.setSelectionRange(input.value.length, input.value.length);
      document.activeElement = input;
      state.effects.forEach(effect => effect());
    };
    render();
    return {
      input, raw: () => raw,
      edit(text, start, end = start) {
        input.value = text;
        input.setSelectionRange(start, end);
        element.props.onChange({ currentTarget: input });
      },
      key(key, caret = input.selectionStart, end = caret) {
        input.setSelectionRange(caret, end);
        element.props.onKeyDown({ currentTarget: input, key, preventDefault() {} });
      },
    };
  }

  test(`${root}: typing through grouping boundaries preserves every digit and caret`, () => {
    const f = field();
    for (const digit of '11122323') {
      const at = f.input.selectionStart;
      f.edit(f.input.value.slice(0, at) + digit + f.input.value.slice(at), at + 1);
      assert.equal(f.input.selectionStart, f.input.value.length);
    }
    assert.equal(f.input.value, '11.122.323');
    assert.equal(f.raw(), '11122323');
  });

  test(`${root}: inserting, replacing and deleting in the middle keeps caret beside the edit`, () => {
    const f = field('123456');
    f.edit('1293.456', 3);
    assert.equal(f.input.value, '1.293.456');
    assert.equal(f.input.selectionStart, 4);
    assert.equal(f.raw(), '1293456');
    f.edit('1.98.456', 4);
    assert.equal(f.input.value, '198.456');
    assert.equal(f.input.selectionStart, 3);
    f.edit('19.456', 2);
    assert.equal(f.input.value, '19.456');
    assert.equal(f.input.selectionStart, 2);
  });

  test(`${root}: deleting next to a separator removes a digit instead of getting stuck`, () => {
    const backward = field('123456');
    backward.key('Backspace', 4);
    assert.equal(backward.input.value, '12.456');
    assert.equal(backward.raw(), '12456');
    assert.equal(backward.input.selectionStart, 2);
    const forward = field('123456');
    forward.key('Delete', 3);
    assert.equal(forward.input.value, '12.356');
    assert.equal(forward.raw(), '12356');
    assert.equal(forward.input.selectionStart, 4);
  });

  test(`${root}: repeated Delete removes only the digits to the right across regrouping`, () => {
    const f = field('12345678');
    f.key('Delete', 1);
    assert.equal(f.raw(), '1345678');
    assert.equal(f.input.selectionStart, 1);
    f.key('Delete');
    assert.equal(f.raw(), '145678');
    assert.equal(f.input.selectionStart, 1);
    f.key('Delete');
    assert.equal(f.raw(), '15678');
    assert.equal(f.input.selectionStart, 1);
    for (let index = 0; index < 4; index++) f.key('Delete');
    assert.equal(f.raw(), '1');
    assert.equal(f.input.selectionStart, 1);
    f.key('Delete');
    assert.equal(f.raw(), '1');
  });

  test(`${root}: repeated Backspace removes every digit, including across separators`, () => {
    const f = field('12345678');
    for (const expected of ['1234567', '123456', '12345', '1234', '123', '12', '1', '']) {
      f.key('Backspace');
      assert.equal(f.raw(), expected);
      assert.equal(f.input.selectionStart, f.input.value.length);
    }
  });

  test(`${root}: Delete and Backspace delete only the selected digits`, () => {
    for (const key of ['Delete', 'Backspace']) {
      const f = field('12345678');
      f.key(key, 1, 6);
      assert.equal(f.raw(), '1678');
      assert.equal(f.input.selectionStart, 1);
      f.key(key, 0, f.input.value.length);
      assert.equal(f.raw(), '');
      assert.equal(f.input.selectionStart, 0);
    }
  });

  test(`${root}: paste, clear and unchanged edits retain exact digits without rounding`, () => {
    const f = field();
    f.edit('50.000.000 ₫', 12);
    assert.equal(f.raw(), '50000000');
    assert.equal(f.input.value, '50.000.000');
    f.edit('50..000.000', 4);
    assert.equal(f.raw(), '50000000');
    assert.equal(f.input.selectionStart, 2);
    f.edit('', 0);
    assert.equal(f.raw(), '');
    assert.equal(f.input.value, '');
    f.edit('9007199254740993', 16);
    assert.equal(f.input.value, '9.007.199.254.740.993');
    assert.equal(f.raw(), '9007199254740993');
  });
}
