import test from 'node:test';
import assert from 'node:assert/strict';
import { toFp9, fromFp9, UpscaleClient, TradeManager } from '../lib/index.js';

test('Fixed-point conversion: toFp9', () => {
  assert.equal(toFp9('100.5').toString(), '100500000000');
  assert.equal(toFp9('0.000000001').toString(), '1');
  assert.equal(toFp9('1').toString(), '1000000000');
});

test('Fixed-point conversion: fromFp9', () => {
  assert.equal(fromFp9(100500000000n), '100.500000000');
  assert.equal(fromFp9(1n), '0.000000001');
  assert.equal(fromFp9(1000000000n), '1.000000000');
});

test('UpscaleClient requires API key', () => {
  assert.throws(
    () => new UpscaleClient(''),
    { message: 'API key is required' }
  );
});

test('UpscaleClient initializes with valid key', () => {
  const client = new UpscaleClient('test-key-12345');
  assert.ok(client);
  assert.equal(client.apiKey, 'test-key-12345');
});

test('TradeManager initializes successfully', () => {
  const manager = new TradeManager('test-key-12345');
  assert.ok(manager);
  assert.ok(manager.client);
});
