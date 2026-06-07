// Хелпер для замірів у наносекундах через `process.hrtime.bigint()`.
//
// Чому саме hrtime.bigint, не Date.now() / performance.now():
//   - наносекундна роздільність (треба для loop lag у Phase 7);
//   - монотонність — не їде, коли системний годинник переводять;
//   - bigint — без втрати точності на довгих інтервалах.
//
// Використання:
//   await measure('parse-frame', () => parseFrame(buf));
//   const rows = await measure('db:query', () => pg.query(sql));

export async function measure<T>(
  label: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  const start = process.hrtime.bigint();
  try {
    const result = await fn();
    logElapsed(label, start, false);
    return result;
  } catch (err) {
    logElapsed(label, start, true);
    throw err;
  }
}

function logElapsed(label: string, start: bigint, threw: boolean): void {
  const elapsedNs = process.hrtime.bigint() - start;
  const ms = Number(elapsedNs) / 1_000_000;
  const tag = threw ? ' (threw)' : '';
  // eslint-disable-next-line no-console -- helper навмисно пише в stdout
  console.log(`[measure] ${label}: ${ms.toFixed(3)}ms${tag}`);
}
