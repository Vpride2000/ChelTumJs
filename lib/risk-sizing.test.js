import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateStopRiskSizing } from './risk-sizing.js';

test('sizes position from 1% balance risk and stop distance, not from margin', () => {
  const sizing = calculateStopRiskSizing(
    '10000000000000',
    '46760000000000',
    '47063000000000'
  );

  assert.deepEqual(sizing, {
    risk: '100000000000',
    stopDistance: '303000000000',
    baseSize: '330033003',
    notional: '15432343220280',
    margin: '3086468644056',
    leverage: '5000000000',
  });
});

test('rejects a balance or stop distance too small to size an order', () => {
  assert.throws(() => calculateStopRiskSizing('99', '1000000000', '900000000'), {
    statusCode: 409,
    message: /слишком малы/,
  });
  assert.throws(() => calculateStopRiskSizing('10000000000000', '1000000000', '1000000000'), {
    statusCode: 409,
    message: /слишком малы/,
  });
});
