/**
 * Test script for dynamic agent-manifest.csv generation
 */

import { BundleIndexer, DEFAULT_BUNDLE_ROOT } from './indexer.js';
import { DOMParser } from '@xmldom/xmldom';

/**
 * Extract agent persona data from XML content
 */
function extractAgentPersonaFromXml(xmlContent) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, 'text/xml');

  const persona = doc.querySelectorAll('persona')[0];
  const role = persona?.getElementsByTagName('role')[0]?.textContent?.trim() || '';
  const identity = persona?.getElementsByTagName('identity')[0]?.textContent?.trim() || '';
  const communicationStyle = persona?.getElementsByTagName('communication_style')[0]?.textContent?.trim() || '';
  const principles = persona?.getElementsByTagName('principles')[0]?.textContent?.trim() || '';

  return { role, identity, communicationStyle, principles };
}

/**
 * Generate agent-manifest.csv content
 */
function generateAgentManifest(indexer) {
  const agents = indexer.listAgents();

  const header = 'name,displayName,title,icon,role,identity,communicationStyle,principles,module,path';

  const rows = agents.map((manifest) => {
    const agent = indexer.getAgent(manifest.id);
    const personaData = extractAgentPersonaFromXml(agent.rawXml);

    const pathParts = manifest.id.split('/');
    const fileName = pathParts.at(-1);
    const name = fileName.replace(/\.(md|xml)$/, '');
    const module = pathParts.length >= 3 ? pathParts[1] : '';
    const displayName = manifest.name || name.charAt(0).toUpperCase() + name.slice(1);

    return [
      escapeCSV(name),
      escapeCSV(displayName),
      escapeCSV(manifest.title || ''),
      escapeCSV(manifest.icon || ''),
      escapeCSV(personaData.role),
      escapeCSV(personaData.identity),
      escapeCSV(personaData.communicationStyle),
      escapeCSV(personaData.principles),
      escapeCSV(module),
      escapeCSV(manifest.id),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

function escapeCSV(value) {
  if (!value) return '""';
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return '"' + value.replaceAll('"', '""') + '"';
  }
  return '"' + value + '"';
}

async function test() {
  console.log('Testing dynamic agent-manifest.csv generation...\n');

  const indexer = new BundleIndexer(DEFAULT_BUNDLE_ROOT);
  await indexer.indexBundles();

  const manifestCsv = generateAgentManifest(indexer);

  console.log('Generated agent-manifest.csv:');
  console.log('='.repeat(80));
  console.log(manifestCsv);
  console.log('='.repeat(80));

  const lines = manifestCsv.split('\n');
  console.log(`\nTotal: ${lines.length - 1} agents indexed`);
}

test().catch(console.error);
