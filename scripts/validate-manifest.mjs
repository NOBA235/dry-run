/**
 * Validates root manifest.yml against Atlassian's installed @forge/manifest schema.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);
const require = createRequire(import.meta.url);

const cliPkgPath = require.resolve('@forge/cli/package.json', { paths: [rootDir] });
const manifestEntry = require.resolve('@forge/manifest', { paths: [dirname(cliPkgPath)] });
const manifestDir = dirname(dirname(manifestEntry));

const schema = require(join(manifestDir, 'out', 'schema', 'manifest-schema.json'));
const { YamlValidator, SchemaValidator } = require(manifestDir);

const file = join(rootDir, 'manifest.yml');
const content = readFileSync(file, 'utf8');

const yv = new YamlValidator();
const sv = new SchemaValidator(schema);

const yRes = await yv.validate({ filePath: file, yamlContent: content });
const sRes = await sv.validate(yRes.manifestObject);
const errs = [...(yRes.errors || []), ...(sRes.errors || [])];

if (yRes.success && sRes.success) {
  console.log('PASS  manifest.yml passed @forge/manifest schema validation.');
} else {
  console.error('FAIL  manifest.yml:', JSON.stringify(errs, null, 2));
  process.exit(1);
}
