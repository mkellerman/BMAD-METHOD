/**
 * Test module filtering for agent-manifest.csv generation
 */

import { BundleIndexer, DEFAULT_BUNDLE_ROOT } from './indexer.js';
import { DOMParser } from '@xmldom/xmldom';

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

function generateAgentManifest(indexer, moduleFilter = null) {
  let agents = indexer.listAgents();

  if (moduleFilter) {
    agents = agents.filter((manifest) => {
      const pathParts = manifest.id.split('/');
      const module = pathParts.length >= 3 ? pathParts[1] : '';
      return module === moduleFilter;
    });
  }

  const header = 'name,displayName,title,icon,role,identity,communicationStyle,principles,module,path';

  const rows = agents.map((manifest) => {
    const agent = indexer.getAgent(manifest.id);
    const personaData = extractAgentPersonaFromXml(agent.rawXml);
    const pathParts = manifest.id.split('/');
    const fileName = pathParts.at(-1);
    const name = fileName.replace(/\.(md|xml)$/, '');
    const module = pathParts.length >= 3 ? pathParts[1] : '';
    const displayName = manifest.name || name.charAt(0).toUpperCase() + name.slice(1);

    return [name, displayName, manifest.title, manifest.icon, personaData.role.slice(0, 50), module].join(' | ');
  });

  return [header, ...rows].join('\n');
}

async function test() {
  const indexer = new BundleIndexer(DEFAULT_BUNDLE_ROOT);
  await indexer.indexBundles();

  console.log('=== ALL MODULES ===');
  const allManifest = generateAgentManifest(indexer);
  console.log(allManifest);
  console.log(`Total: ${allManifest.split('\n').length - 1} agents\n`);

  console.log('=== CIS MODULE ONLY ===');
  const cisManifest = generateAgentManifest(indexer, 'cis');
  console.log(cisManifest);
  console.log(`Total: ${cisManifest.split('\n').length - 1} agents\n`);

  console.log('=== BMM MODULE ONLY ===');
  const bmmManifest = generateAgentManifest(indexer, 'bmm');
  console.log(bmmManifest);
  console.log(`Total: ${bmmManifest.split('\n').length - 1} agents\n`);

  console.log('=== CORE MODULE ONLY ===');
  const coreManifest = generateAgentManifest(indexer, 'core');
  console.log(coreManifest);
  console.log(`Total: ${coreManifest.split('\n').length - 1} agents\n`);

  console.log('=== BMGD MODULE ONLY ===');
  const bmgdManifest = generateAgentManifest(indexer, 'bmgd');
  console.log(bmgdManifest);
  console.log(`Total: ${bmgdManifest.split('\n').length - 1} agents\n`);
}

test().catch(console.error);
