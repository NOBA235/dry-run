/**
 * Validates all spike manifest.yml files against Atlassian's installed
 * @forge/manifest JSON schema (manifest-schema.json) using YamlValidator + SchemaValidator.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Resolve @forge/manifest bundled alongside @forge/cli
const cliPkgPath = require.resolve('@forge/cli/package.json', { paths: [__dirname] });
const manifestEntry = require.resolve('@forge/manifest', { paths: [dirname(cliPkgPath)] });
const manifestDir = dirname(dirname(manifestEntry));

const schema = require(join(manifestDir, 'out', 'schema', 'manifest-schema.json'));
const { YamlValidator, SchemaValidator } = require(manifestDir);

const spikeDirs = [
  's1-forge-llm',
  's2-submit-hook',
  's3-backfill',
  's4-rovo-agent',
  's5-rovo-mcp',
  's6-graph-connector',
  's7-teamwork-graph',
];

const yv = new YamlValidator();
const sv = new SchemaValidator(schema);
let failures = 0;

for (const dir of spikeDirs) {
  const file = join(__dirname, dir, 'manifest.yml');
  const content = readFileSync(file, 'utf8');
  const yRes = await yv.validate({ filePath: file, yamlContent: content });
  const sRes = await sv.validate(yRes.manifestObject);
  const errs = [...(yRes.errors || []), ...(sRes.errors || [])];
  if (yRes.success && sRes.success) {
    console.log(`PASS  ${dir}/manifest.yml`);
  } else {
    failures++;
    console.error(`FAIL  ${dir}/manifest.yml`, JSON.stringify(errs, null, 2));
  }
}

if (failures > 0) {
  process.exit(1);
}
console.log(`\nAll ${spikeDirs.length} spike manifests passed @forge/manifest schema validation.`);
