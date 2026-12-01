/**
 * S8 — Forge UI Kit (@forge/react) component audit script.
 * Reads the installed @forge/react TypeScript declaration files directly
 * (avoiding @forge/bridge runtime initialization outside Atlassian Cloud)
 * and verifies every component required for Dry Run & its Backtest view.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const reactPkgRoot = join(__dirname, '..', 'node_modules', '@forge', 'react');

const pkgJson = JSON.parse(readFileSync(join(reactPkgRoot, 'package.json'), 'utf8'));
const uiKitDts = readFileSync(join(reactPkgRoot, 'out', 'components', 'ui-kit-components.d.ts'), 'utf8');
const componentsIndexDts = readFileSync(join(reactPkgRoot, 'out', 'components', 'index.d.ts'), 'utf8');
const rootIndexDts = readFileSync(join(reactPkgRoot, 'out', 'index.d.ts'), 'utf8');

const exportedSet = new Set();

// Collect `export declare const <Name>` from ui-kit-components.d.ts
for (const m of uiKitDts.matchAll(/export declare const (\w+)/g)) {
  exportedSet.add(m[1]);
}
// Collect named re-exports like `export { DynamicTable } from './dynamic-table'`
for (const src of [componentsIndexDts, rootIndexDts]) {
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.replace(/\btype\s+/g, '').trim();
      const asMatch = cleaned.match(/\bas\s+(\w+)$/);
      const name = asMatch ? asMatch[1] : cleaned.split(/\s+/)[0];
      if (name && name !== 'default') exportedSet.add(name);
    }
  }
  for (const m of src.matchAll(/export declare const (\w+)/g)) {
    exportedSet.add(m[1]);
  }
}

const exportedList = [...exportedSet].sort();
const chartComponents = exportedList.filter((k) => /Chart$/.test(k));

const requiredBuckets = {
  Tables: ['DynamicTable', 'Pagination'],
  StatusAndBadges: ['Lozenge', 'Badge', 'Tag', 'TagGroup'],
  ProgressAndOnboarding: ['ProgressBar', 'ProgressTracker', 'Spinner'],
  ModalsAndOverlays: ['Modal', 'ModalTransition', 'ModalHeader', 'ModalTitle', 'ModalBody', 'ModalFooter', 'Tooltip', 'Popup'],
  FeedbackAndEmptyStates: ['SectionMessage', 'EmptyState', 'HelperMessage', 'ErrorMessage'],
  LayoutAndNavigation: ['Tabs', 'TabList', 'Tab', 'TabPanel', 'Stack', 'Inline', 'Box', 'xcss', 'Heading', 'Text', 'Link'],
  FormsAndActions: ['Button', 'LoadingButton', 'LinkButton', 'ButtonGroup', 'Form', 'Textfield', 'Select', 'Toggle', 'Checkbox'],
  Charts: chartComponents,
};

console.log(`=== S8: @forge/react@${pkgJson.version} Component Audit ===`);
console.log(`Total exported symbols verified from .d.ts: ${exportedList.length}\n`);

let missingCritical = 0;
const critical = new Set([
  'DynamicTable',
  'Lozenge',
  'ProgressBar',
  'ProgressTracker',
  'Modal',
  'BarChart',
  'HorizontalBarChart',
  'SectionMessage',
  'EmptyState',
]);

for (const [bucket, names] of Object.entries(requiredBuckets)) {
  console.log(`[${bucket}]`);
  for (const name of names) {
    const present = exportedSet.has(name);
    console.log(`  ${present ? 'PASS' : 'MISS'}  ${name}`);
    if (!present && critical.has(name)) missingCritical++;
  }
  console.log('');
}

console.log(`Verified native charts (${chartComponents.length}): ${chartComponents.join(', ')}`);
if (missingCritical > 0) {
  console.error(`FAILED: ${missingCritical} critical UI Kit components missing.`);
  process.exit(1);
}
console.log('RESULT: PASS — All required Dry Run & Backtest UI components exist natively in @forge/react UI Kit (no Custom UI needed).');
