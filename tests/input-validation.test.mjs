import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWholeNumber, isVietnamPhone, isWebUrl } from '../src/utils/input-validation.ts';

test('whole amounts reject blank, fractional, non-finite, unsafe and partially numeric input', () => {
  for (const value of ['', ' ', null, undefined, true, '2abc', '1.5', '1e3', '0x10', -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(isWholeNumber(value), false, String(value));
  for (const value of [0, '0', 2000, ' 2000 ']) assert.equal(isWholeNumber(value), true);
  assert.equal(isWholeNumber('0', 1), false);
  assert.equal(isWholeNumber('1', 1), true);
});
test('phone numbers accept local, international and readable formatted input', () => {
  for (const value of ['0912345678', '+84912345678', '84912345678', '02812345678', '0912 345 678']) assert.equal(isVietnamPhone(value), true, value);
  for (const value of ['', '0912', 'phone@example.com', 'abc0912345678', '1234567890', '091234567890']) assert.equal(isVietnamPhone(value), false, value);
});
test('web links require a complete HTTP address without credentials', () => {
  for (const value of ['https://example.com/image.png', 'http://localhost:5173/file.bin']) assert.equal(isWebUrl(value), true);
  for (const value of ['', 'example.com', 'javascript:alert(1)', 'data:image/png;base64,abcd', 'https://user:pass@example.com', 'http://']) assert.equal(isWebUrl(value), false, value);
});
