import { BundleIndexer, DEFAULT_BUNDLE_ROOT } from './indexer.js';

async function testBundleFiles() {
  console.log('=== Testing Bundle File Tools ===\n');

  // Initialize indexer
  console.log(`Indexing bundles from: ${DEFAULT_BUNDLE_ROOT}`);
  const indexer = new BundleIndexer(DEFAULT_BUNDLE_ROOT);
  const agentCount = await indexer.indexBundles();
  console.log(`Indexed ${agentCount} agent(s)\n`);

  // Test 1: List files for architect agent
  console.log('=== Test 1: List bundle files for architect ===');
  const architectId = 'bmad/bmm/agents/architect.md';
  const fileIds = indexer.getFileIds(architectId);
  console.log(`Agent: ${architectId}`);
  console.log(`Found ${fileIds.length} file(s):\n`);

  for (const [idx, fileId] of fileIds.slice(0, 10).entries()) {
    const file = indexer.getFile(architectId, fileId);
    const size = file.content.length > 1024 ? `${(file.content.length / 1024).toFixed(1)}KB` : `${file.content.length}B`;
    console.log(`  ${idx + 1}. ${fileId}`);
    console.log(`     Type: ${file.type}, Size: ${size}`);
  }
  console.log();

  // Test 2: Get specific file
  console.log('=== Test 2: Get specific bundle file ===');
  const testFileId = 'bmad/core/workflows/party-mode/instructions.md';

  // Search all agents for this file
  const agents = indexer.listAgents();
  let foundFile = null;
  let foundAgentId = null;

  for (const agent of agents) {
    foundFile = indexer.getFile(agent.id, testFileId);
    if (foundFile) {
      foundAgentId = agent.id;
      break;
    }
  }

  if (foundFile) {
    console.log(`File: ${testFileId}`);
    console.log(`Found in agent: ${foundAgentId}`);
    console.log(`Type: ${foundFile.type}`);
    console.log(`MIME: ${foundFile.mimeType}`);
    console.log(`Size: ${foundFile.content.length} bytes`);
    console.log(`\nFirst 300 characters:\n${foundFile.content.slice(0, 300)}...\n`);
  } else {
    console.log(`File not found: ${testFileId}\n`);
  }

  // Test 3: Get file from specific agent
  console.log('=== Test 3: Get file with agent specified ===');
  const workflowFileId = 'bmad/bmm/workflows/3-solutioning/architecture/workflow.yaml';
  const file = indexer.getFile(architectId, workflowFileId);

  if (file) {
    console.log(`File: ${workflowFileId}`);
    console.log(`Agent: ${architectId}`);
    console.log(`Type: ${file.type}`);
    console.log(`Size: ${file.content.length} bytes`);
    console.log(`\nFirst 300 characters:\n${file.content.slice(0, 300)}...\n`);
  } else {
    console.log(`File not found: ${workflowFileId} in ${architectId}\n`);
  }

  console.log('=== Tests Complete ===');
}

testBundleFiles().catch((error) => {
  console.error('Test failed:', error);
  process.exit(1);
});
