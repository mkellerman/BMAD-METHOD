import { BundleIndexer, DEFAULT_BUNDLE_ROOT } from './indexer.js';
import { FuzzyMatcher } from './fuzzy-matcher.js';

async function testWorkflowLoading() {
  console.log('=== Testing Workflow Loading ===\n');

  // Initialize indexer
  console.log(`Indexing bundles from: ${DEFAULT_BUNDLE_ROOT}`);
  const indexer = new BundleIndexer(DEFAULT_BUNDLE_ROOT);
  const agentCount = await indexer.indexBundles();
  console.log(`Indexed ${agentCount} agent(s)\n`);

  // Get all workflows
  const workflows = indexer.getAllWorkflows();
  console.log(`Found ${workflows.length} workflow(s):\n`);

  // Display first 5 workflows
  for (const wf of workflows.slice(0, 5)) {
    console.log(`  ${wf.id}`);
    console.log(`    Agent: ${wf.agentName} (${wf.agentTitle})`);
    console.log(`    Description: ${wf.description}`);
    console.log(`    Path: ${wf.workflowPath}`);
    console.log();
  }

  // Initialize fuzzy matcher
  const agents = indexer.listAgents();
  const fuzzyMatcher = new FuzzyMatcher(agents, workflows);
  console.log(`Fuzzy matcher initialized\n`);

  // Test exact match
  console.log('=== Test 1: Exact match by name ===');
  const exactMatch = fuzzyMatcher.findExactWorkflow('inspect');
  console.log(`Query: "inspect"`);
  console.log(`Result: ${exactMatch}\n`);

  // Test fuzzy search
  console.log('=== Test 2: Fuzzy search ===');
  const fuzzyResults = fuzzyMatcher.searchWorkflows('root cause', { limit: 3 });
  console.log(`Query: "root cause"`);
  for (const [i, r] of fuzzyResults.entries()) {
    const wf = workflows.find((w) => w.id === r.workflowId);
    console.log(`  ${i + 1}. ${wf.id} - ${wf.description}`);
    console.log(`     Score: ${(r.score * 100).toFixed(0)}% (matched via ${r.field})`);
  }
  console.log();

  // Test loading workflow file
  console.log('=== Test 3: Load workflow file ===');
  const workflow = indexer.getWorkflow('debug-specialist:inspect');
  if (workflow) {
    console.log(`Workflow: ${workflow.id}`);
    console.log(`Agent: ${workflow.agentName}`);
    console.log(`Path: ${workflow.workflowPath}`);

    const workflowFile = indexer.getFile(workflow.agentId, workflow.workflowPath);
    if (workflowFile) {
      console.log(`File loaded: ${workflowFile.content.length} characters`);
      console.log(`First 200 chars:\n${workflowFile.content.slice(0, 200)}...\n`);
    } else {
      console.log('ERROR: Workflow file not found');
    }
  } else {
    console.log('ERROR: Workflow not found');
  }

  // Test scoped search
  console.log('=== Test 4: Agent-scoped search ===');
  const scopedResults = fuzzyMatcher.searchWorkflows('debug', {
    limit: 3,
    agentId: 'bmad/bmm/agents/debug-specialist.md',
  });
  console.log(`Query: "debug" (scoped to debug-specialist)`);
  for (const [i, r] of scopedResults.entries()) {
    const wf = workflows.find((w) => w.id === r.workflowId);
    console.log(`  ${i + 1}. ${wf.id} - ${wf.description}`);
  }
  console.log();

  console.log('=== Tests Complete ===');
}

testWorkflowLoading().catch((error) => {
  console.error('Test failed:', error);
  process.exit(1);
});
