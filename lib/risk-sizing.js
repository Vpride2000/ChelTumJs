const FP9_SCALE = 1000000000n;

export function calculateStopRiskSizing(balance, entryPrice, stopPrice, leverage = '5000000000') {
  for (const [name, value] of Object.entries({ balance, entryPrice, stopPrice, leverage })) {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
      throw new TypeError(`${name} must be a positive fp9 integer string.`);
    }
  }

  const balanceValue = BigInt(balance);
  const entryValue = BigInt(entryPrice);
  const stopValue = BigInt(stopPrice);
  const leverageValue = BigInt(leverage);
  const risk = balanceValue / 100n;
  const stopDistance = entryValue > stopValue ? entryValue - stopValue : stopValue - entryValue;

  if (risk === 0n || stopDistance === 0n) {
    const error = new RangeError('Баланс или дистанция до стоп-лосса слишком малы для расчёта.');
    error.statusCode = 409;
    throw error;
  }

  const baseSize = risk * FP9_SCALE / stopDistance;
  const notional = baseSize * entryValue / FP9_SCALE;
  const margin = notional * FP9_SCALE / leverageValue;

  if (baseSize === 0n || notional === 0n || margin === 0n) {
    const error = new RangeError('Расчётный размер позиции или маржа слишком малы для ордера.');
    error.statusCode = 409;
    throw error;
  }

  return {
    risk: risk.toString(),
    stopDistance: stopDistance.toString(),
    baseSize: baseSize.toString(),
    notional: notional.toString(),
    margin: margin.toString(),
    leverage: leverageValue.toString(),
  };
}
