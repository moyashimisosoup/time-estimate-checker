import { readFileSync } from 'node:fs';
import { comparePilotBuilds } from './compare-pilot-builds.mjs';

const [planPath, builtAssets, packagedAssets] = process.argv.slice(2);
try {
  if (process.argv.length !== 5) {
    throw new Error('Usage: check-stage2-pilot.mjs <plan> <built-assets> <packaged-assets>');
  }
  const label = '| 画面一式の照合値（iPhone用・Windows用とも） |';
  const rows = readFileSync(planPath, 'utf8').split(/\r?\n/).filter(line => line.startsWith(label));
  const expected = rows[0]?.slice(label.length).match(/^\s*`([0-9a-f]{64})`\s*\|\s*$/)?.[1];
  if (rows.length !== 1 || !expected) {
    throw new Error('Expected one Stage 2 fingerprint in the plan');
  }

  const result = comparePilotBuilds(builtAssets, packagedAssets);
  if (result.enabled) {
    throw new Error('CI pilot assets must be disabled');
  }
  if (result.fingerprint !== expected) {
    throw new Error('Stage 2 fingerprint mismatch: expected ' + expected + ', got ' + result.fingerprint);
  }
  console.log('Stage 2 fingerprint matches the plan: ' + result.fingerprint);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
