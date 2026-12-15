// Teil 4 von 4 der Browser-Tests (siehe suite.mjs) – node --test startet die Teile parallel.
process.env.E2E_SHARD = '3/4';
await import('./suite.mjs');
