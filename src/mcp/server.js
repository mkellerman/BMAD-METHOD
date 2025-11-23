import process from 'node:process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { BundleIndexer, DEFAULT_BUNDLE_ROOT } from './indexer.js';
import { FuzzyMatcher } from './fuzzy-matcher.js';
import { registerTools } from './tools.js';

const SERVER_INFO = {
  name: 'bmad-mcp-server',
  version: '2.0.0',
};

const LOG_PREFIX = '[bmad-mcp]';

/**
 * Main server initialization and startup
 */
async function startServer() {
  try {
    // Initialize bundle indexer
    console.error(`${LOG_PREFIX} Indexing bundles from: ${DEFAULT_BUNDLE_ROOT}`);
    const indexer = new BundleIndexer(DEFAULT_BUNDLE_ROOT);
    const agentCount = await indexer.indexBundles();
    console.error(`${LOG_PREFIX} Indexed ${agentCount} agent(s)`);

    // Initialize fuzzy matcher with agents and workflows
    const agents = indexer.listAgents();
    const workflows = indexer.getAllWorkflows();
    const fuzzyMatcher = new FuzzyMatcher(agents, workflows);
    console.error(`${LOG_PREFIX} Fuzzy matcher initialized with ${agents.length} agent(s) and ${workflows.length} workflow(s)`);

    // Create MCP server
    const server = new McpServer(SERVER_INFO);

    // Register all tools
    registerTools(server, indexer, fuzzyMatcher);
    console.error(`${LOG_PREFIX} Registered 5 tools: list_agents, load_agent, load_workflow, list_bundle_files, get_bundle_file`);

    // Create stdio transport
    const transport = new StdioServerTransport();

    // Optional debug logging
    if (process.env.MCP_DEBUG === '1') {
      console.error(`${LOG_PREFIX} Debug mode enabled`);

      const originalSend = transport.send.bind(transport);
      transport.send = (message) => {
        try {
          console.error(`${LOG_PREFIX} → ${JSON.stringify(message, null, 2)}`);
        } catch {
          console.error(`${LOG_PREFIX} → [failed to serialize message]`);
        }
        return originalSend(message);
      };
    }

    // Connect server to transport
    await server.connect(transport);
    console.error(`${LOG_PREFIX} Server ready`);

    return server;
  } catch (error) {
    console.error(`${LOG_PREFIX} Failed to start server:`, error);
    throw error;
  }
}

// Start server
startServer().catch((error) => {
  console.error(`${LOG_PREFIX} Fatal error:`, error);
  process.exit(1);
});

export { startServer };
