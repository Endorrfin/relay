// Друкує склад нашого Node-рантайму. Перевірка, що ти бачиш glue,
// про який ішлося в Q1 (Q&A.md): V8 + libuv + OpenSSL + c-ares + llhttp.
//
// Використання: `npm run check:runtime`

const v = process.versions;

console.log('Node runtime glue:');
console.log(`  node:    ${v.node}`);
console.log(`  v8:      ${v.v8}              (JS engine)`);
console.log(`  uv:      ${v.uv ?? '(n/a)'}              (event loop + thread pool)`);
console.log(`  openssl: ${v.openssl ?? '(n/a)'}`);
console.log(`  ares:    ${v.ares ?? '(n/a)'}              (async DNS — dns.resolve*)`);
console.log(`  llhttp:  ${v.llhttp ?? '(n/a)'}              (HTTP-парсер, який ми пишемо руками в Phase 1)`);
console.log(`  modules: ${v.modules}              (ABI version для native addons)`);
console.log('');
console.log(`PID:                 ${process.pid}`);
console.log(`Arch / Platform:     ${process.arch} / ${process.platform}`);
console.log(`UV_THREADPOOL_SIZE:  ${process.env.UV_THREADPOOL_SIZE ?? '(default: 4)'}`);
