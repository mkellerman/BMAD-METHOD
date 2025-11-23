import { z } from 'zod';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

/**
 * MCP Tools Registration
 *
 * Registers all BMAD MCP tools with the server.
 * Tools follow MCP best practices: return both content (display) and structuredContent (programmatic).
 */

/**
 * Convert <file> tags to self-closing <file /> tags by removing their content
 * @param {string} xmlContent - Raw XML content
 * @returns {string} XML content with file tag content removed
 */
function removeSelfClosingFileTags(xmlContent) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlContent, 'text/xml');

    // Find all <file> elements
    const fileElements = doc.querySelectorAll('file');

    // Remove all children from each file element (making them self-closing)
    for (const element of fileElements) {
      // Remove all child nodes
      while (element.firstChild) {
        element.firstChild.remove();
      }
    }

    // Serialize back to string
    const serializer = new XMLSerializer();
    return serializer.serializeToString(doc);
  } catch (error) {
    console.error('[tools] Error removing file tag content:', error.message);
    // Return original content if parsing fails
    return xmlContent;
  }
}

/**
 * Register all tools with the MCP server
 */
function registerTools(server, indexer, fuzzyMatcher) {
  registerListAgents(server, indexer, fuzzyMatcher);
  registerLoadAgent(server, indexer, fuzzyMatcher);
  registerLoadWorkflow(server, indexer, fuzzyMatcher);
  registerListBundleFiles(server, indexer);
  registerGetBundleFile(server, indexer);
}

/**
 * Tool: list_agents
 * Lists all available agent bundles with metadata, optionally filtered by search query
 */
function registerListAgents(server, indexer, fuzzyMatcher) {
  server.registerTool(
    'list_agents',
    {
      description:
        'List all available BMAD agent bundles. Optionally filter by search query using fuzzy matching. Examples: list_agents() for all agents, list_agents({query: "debug"}) to search.',
      inputSchema: {
        query: z.string().optional().describe('Optional search query to filter agents'),
        limit: z.number().optional().default(50).describe('Maximum number of results'),
      },
    },
    async ({ query, limit = 50 }) => {
      let agents = indexer.listAgents();
      let agentList;

      // If query provided, use fuzzy search to filter
      if (query && query.trim()) {
        const searchResults = fuzzyMatcher.search(query, { limit, threshold: 0.3 });

        agentList = searchResults.map((result) => {
          const manifest = indexer.getAgent(result.agentId).manifest;
          return {
            id: manifest.id,
            name: manifest.name,
            title: manifest.title,
            icon: manifest.icon,
            fileCount: indexer.getFileIds(manifest.id).length,
            matchScore: result.score,
          };
        });

        const lines = agentList.map((agent, idx) => {
          const icon = agent.icon || '📦';
          const name = agent.name || agent.id;
          const title = agent.title ? ` - ${agent.title}` : '';
          const files = `[${agent.fileCount} files]`;
          const score = `(${(agent.matchScore * 100).toFixed(0)}% match)`;
          return `${idx + 1}. ${icon} ${name}${title} ${files} ${score}`;
        });

        const displayText = [
          `Search results for "${query}":`,
          `Found ${agentList.length} matching agent(s):`,
          '',
          agentList.length > 0 ? lines.join('\n') : 'No matches found.',
        ].join('\n');

        return {
          content: [{ type: 'text', text: displayText }],
          structuredContent: { agents: agentList, query },
        };
      }

      // No query - list all agents
      agentList = agents.slice(0, limit).map((manifest) => ({
        id: manifest.id,
        name: manifest.name,
        title: manifest.title,
        icon: manifest.icon,
        fileCount: indexer.getFileIds(manifest.id).length,
      }));

      const lines = agentList.map((agent) => {
        const icon = agent.icon || '📦';
        const name = agent.name || agent.id;
        const title = agent.title ? ` - ${agent.title}` : '';
        const files = `[${agent.fileCount} files]`;
        return `${icon} ${name}${title} ${files}`;
      });

      const displayText = [`Found ${agentList.length} agent(s):`, '', ...lines].join('\n');

      return {
        content: [{ type: 'text', text: displayText }],
        structuredContent: { agents: agentList },
      };
    },
  );
}

/**
 * Tool: load_agent
 * Load an agent by ID or fuzzy name match
 */
function registerLoadAgent(server, indexer, fuzzyMatcher) {
  server.registerTool(
    'load_agent',
    {
      description:
        'Load a BMAD agent by name, ID, or keyword. IMPORTANT: You must extract the agent name from the user\'s request and pass it as the "query" parameter. Examples: When user says "load Diana agent" call load_agent({query: "Diana"}). When user says "activate debug specialist" call load_agent({query: "debug-specialist"}). When user says "use architect" call load_agent({query: "architect"}).',
      inputSchema: {
        query: z.string().describe('REQUIRED: Agent name, ID, slug, or search keyword. Examples: "Diana", "debug-specialist", "architect"'),
      },
    },
    async ({ query }) => {
      // Debug logging
      if (process.env.MCP_DEBUG === '1') {
        console.error(`[load_agent] Received query:`, query);
      }

      // Normalize query
      const normalizedQuery = query.trim();
      // Try exact match first
      let agentId = fuzzyMatcher.findExact(normalizedQuery);

      // Fall back to fuzzy search
      if (!agentId) {
        const results = fuzzyMatcher.search(normalizedQuery, { limit: 5, threshold: 0.5 });

        if (results.length === 0) {
          return server.createToolError(`No agents found matching "${normalizedQuery}". Use list_agents to see all available agents.`);
        }

        // If top match is strong enough, use it
        const topMatch = results[0];
        if (topMatch.score >= 0.75) {
          agentId = topMatch.agentId;
        } else {
          // Multiple weak matches - ask user to clarify
          const suggestions = results.map((r, i) => `${i + 1}. ${r.agentId} (${(r.score * 100).toFixed(0)}% match via ${r.field})`);

          return server.createToolError(
            [`Multiple matches found for "${normalizedQuery}". Please be more specific:`, '', ...suggestions].join('\n'),
          );
        }
      }

      const agent = indexer.getAgent(agentId);

      if (!agent) {
        return server.createToolError(`Agent not found: ${agentId}`);
      }

      // Return raw XML with self-closing <file /> tags removed
      const agentDefinitionText = removeSelfClosingFileTags(agent.rawXml);

      return {
        content: [{ type: 'text', text: agentDefinitionText }],
      };
    },
  );
}

/**
 * Tool: load_workflow
 * Load a workflow by name or fuzzy match
 */
function registerLoadWorkflow(server, indexer, fuzzyMatcher) {
  server.registerTool(
    'load_workflow',
    {
      description:
        'Load a BMAD workflow by name, ID, or keyword. Returns the workflow YAML file content. Use get_bundle_file() to load related files (instructions, checklists, etc.). Examples: load_workflow({query: "inspect"}), load_workflow({query: "debug-specialist:quick-debug"}), load_workflow({query: "root cause"}).',
      inputSchema: {
        query: z
          .string()
          .describe(
            'REQUIRED: Workflow name, scoped ID (agent:workflow), or search keyword. Examples: "inspect", "debug-specialist:root-cause", "fagan inspection"',
          ),
        agentId: z.string().optional().describe('Optional: Agent ID to scope search (e.g., "bmad/bmm/agents/debug-specialist.md")'),
      },
    },
    async ({ query, agentId }) => {
      if (process.env.MCP_DEBUG === '1') {
        console.error(`[load_workflow] Received query: "${query}", agentId: ${agentId || 'none'}`);
      }

      const normalizedQuery = query.trim();

      // Try exact match first
      let workflowId = fuzzyMatcher.findExactWorkflow(normalizedQuery);

      // Fall back to fuzzy search
      if (!workflowId) {
        const results = fuzzyMatcher.searchWorkflows(normalizedQuery, {
          limit: 5,
          threshold: 0.5,
          agentId,
        });

        if (results.length === 0) {
          const scope = agentId ? ` in agent "${agentId}"` : '';
          return server.createToolError(
            `No workflows found matching "${normalizedQuery}"${scope}. Use list_agents to see available agents and their workflows.`,
          );
        }

        // If top match is strong enough AND unique, use it
        const topMatch = results[0];
        const strongMatches = results.filter((r) => r.score >= 0.75);

        if (strongMatches.length === 1 && topMatch.score >= 0.75) {
          workflowId = topMatch.workflowId;
        } else {
          // Multiple matches - provide disambiguation menu
          const workflows = indexer.getAllWorkflows();
          const matchedWorkflows = results.map((r) => {
            const wf = workflows.find((w) => w.id === r.workflowId);
            const module = extractModuleFromId(wf.agentId);
            return {
              workflowId: wf.id,
              name: wf.name,
              description: wf.description,
              module: module,
              agentName: wf.agentName,
              agentTitle: wf.agentTitle,
              matchScore: r.score,
            };
          });

          // Group by module for better organization
          const byModule = matchedWorkflows.reduce((acc, wf) => {
            if (!acc[wf.module]) acc[wf.module] = [];
            acc[wf.module].push(wf);
            return acc;
          }, {});

          // Format disambiguation menu
          const moduleLines = Object.entries(byModule).map(([module, workflows]) => {
            const workflowList = workflows.map((wf) => `  - ${wf.workflowId}: ${wf.description}`).join('\n');
            return `**${module.toUpperCase()}** (${workflows.length} workflow${workflows.length > 1 ? 's' : ''})\n${workflowList}`;
          });

          const displayText = [
            `Found ${results.length} workflow(s) matching "${normalizedQuery}":`,
            '',
            ...moduleLines,
            '',
            `Please specify which workflow you want by using the full workflow ID (e.g., "${matchedWorkflows[0].workflowId}") or by specifying the module (e.g., "bmm:${normalizedQuery}").`,
          ].join('\n');

          return {
            content: [{ type: 'text', text: displayText }],
            structuredContent: {
              disambiguationNeeded: true,
              query: normalizedQuery,
              matches: matchedWorkflows,
            },
          };
        }
      }

      const workflow = indexer.getWorkflow(workflowId);

      if (!workflow) {
        return server.createToolError(`Workflow not found: ${workflowId}`);
      }

      // Get the workflow YAML file content
      const workflowFile = indexer.getFile(workflow.agentId, workflow.workflowPath);

      if (!workflowFile) {
        return server.createToolError(
          `Workflow file not found: ${workflow.workflowPath} in agent ${workflow.agentId}. The workflow may not be bundled.`,
        );
      }

      // Format response
      const displayText = [
        `Workflow: ${workflow.id}`,
        `Agent: ${workflow.agentName} (${workflow.agentTitle || 'Specialist'})`,
        `Description: ${workflow.description}`,
        ``,
        `<file id="${workflow.workflowPath}" type="yaml">`,
        workflowFile.content,
        `</file>`,
        ``,
        `Use get_bundle_file() to load related files (instructions, checklists, templates, etc.)`,
      ].join('\n');

      return {
        content: [{ type: 'text', text: displayText }],
        structuredContent: {
          workflowId: workflow.id,
          workflowName: workflow.name,
          workflowPath: workflow.workflowPath,
          agentId: workflow.agentId,
          agentName: workflow.agentName,
          description: workflow.description,
        },
      };
    },
  );
}

/**
 * Tool: list_bundle_files
 * List all bundled files for a specific agent
 */
function registerListBundleFiles(server, indexer) {
  server.registerTool(
    'list_bundle_files',
    {
      description:
        'List all bundled files for a specific BMAD agent. Returns file IDs, types, and sizes. Use this to discover what files are available before calling get_bundle_file().',
      inputSchema: {
        agentId: z.string().describe('Agent ID (e.g., "bmad/bmm/agents/architect.md")'),
      },
    },
    async ({ agentId }) => {
      const agent = indexer.getAgent(agentId);

      if (!agent) {
        return server.createToolError(`Agent not found: ${agentId}`);
      }

      const fileIds = indexer.getFileIds(agentId);

      if (fileIds.length === 0) {
        return {
          content: [{ type: 'text', text: `No bundled files found for agent: ${agentId}` }],
          structuredContent: { agentId, files: [] },
        };
      }

      // Get file details
      const files = fileIds.map((fileId) => {
        const file = indexer.getFile(agentId, fileId);
        return {
          id: fileId,
          type: file.type,
          mimeType: file.mimeType,
          size: file.content.length,
        };
      });

      const lines = files.map((file, idx) => {
        const size = file.size > 1024 ? `${(file.size / 1024).toFixed(1)}KB` : `${file.size}B`;
        return `${idx + 1}. ${file.id} [${file.type}] (${size})`;
      });

      const displayText = [`Bundled files for ${agent.manifest.name || agentId}:`, `Found ${files.length} file(s):`, '', ...lines].join(
        '\n',
      );

      return {
        content: [{ type: 'text', text: displayText }],
        structuredContent: { agentId, files },
      };
    },
  );
}

/**
 * Extract module from agent ID
 * @param {string} agentId - Agent ID (e.g., "bmad/bmm/agents/architect.md")
 * @returns {string} Module name (e.g., "bmm")
 */
function extractModuleFromId(agentId) {
  const pathParts = agentId.split('/');
  return pathParts.length >= 3 ? pathParts[1] : '';
}

/**
 * Extract agent persona data from XML content for manifest generation
 * @param {string} xmlContent - Raw XML content
 * @returns {Object} Extracted persona data
 */
function extractAgentPersonaFromXml(xmlContent) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, 'text/xml');

  // Extract persona fields
  const persona = doc.querySelectorAll('persona')[0];
  const role = persona?.getElementsByTagName('role')[0]?.textContent?.trim() || '';
  const identity = persona?.getElementsByTagName('identity')[0]?.textContent?.trim() || '';
  const communicationStyle = persona?.getElementsByTagName('communication_style')[0]?.textContent?.trim() || '';
  const principles = persona?.getElementsByTagName('principles')[0]?.textContent?.trim() || '';

  return { role, identity, communicationStyle, principles };
}

/**
 * Generate agent-manifest.csv content dynamically from all indexed agents
 * @param {BundleIndexer} indexer - Bundle indexer instance
 * @param {string|null} moduleFilter - Optional module filter (e.g., 'cis', 'bmm', 'core')
 * @returns {string} CSV content
 */
function generateAgentManifest(indexer, moduleFilter = null) {
  let agents = indexer.listAgents();

  // Filter by module if specified
  if (moduleFilter) {
    agents = agents.filter((manifest) => {
      const pathParts = manifest.id.split('/');
      const module = pathParts.length >= 3 ? pathParts[1] : '';
      return module === moduleFilter;
    });
  }

  // CSV header
  const header = 'name,displayName,title,icon,role,identity,communicationStyle,principles,module,path';

  // Generate rows
  const rows = agents.map((manifest) => {
    // Extract persona data from the agent's raw XML
    const agent = indexer.getAgent(manifest.id);
    const personaData = extractAgentPersonaFromXml(agent.rawXml);

    // Derive agent name from ID (e.g., "bmad/bmm/agents/architect.md" -> "architect")
    const pathParts = manifest.id.split('/');
    const fileName = pathParts.at(-1);
    const name = fileName.replace(/\.(md|xml)$/, '');

    // Derive module from path (e.g., "bmad/bmm/agents/..." -> "bmm")
    const module = pathParts.length >= 3 ? pathParts[1] : '';

    // Extract displayName from agent name attribute (fallback to capitalized name)
    const displayName = manifest.name || name.charAt(0).toUpperCase() + name.slice(1);

    // Build CSV row with proper escaping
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

/**
 * Escape CSV field value
 * @param {string} value - Field value
 * @returns {string} Escaped value
 */
function escapeCSV(value) {
  if (!value) return '""';

  // If value contains comma, quote, or newline, wrap in quotes and escape quotes
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return '"' + value.replaceAll('"', '""') + '"';
  }

  return '"' + value + '"';
}

/**
 * Tool: get_bundle_file
 * Retrieve a specific bundled file from an agent bundle
 */
function registerGetBundleFile(server, indexer) {
  server.registerTool(
    'get_bundle_file',
    {
      description:
        'Retrieve a specific bundled file from a BMAD agent bundle. Returns the file content (instructions, checklists, templates, etc.). File IDs are returned by load_workflow() or list_bundle_files().',
      inputSchema: {
        file_id: z
          .string()
          .describe(
            'File ID from the bundle (e.g., "bmad/core/workflows/party-mode/instructions.md"). Get file IDs from load_workflow() output or use list_bundle_files() to see all available files.',
          ),
        agentId: z
          .string()
          .optional()
          .describe(
            'Optional: Agent ID to search within. If not provided, searches all agents for the file. Recommended for faster lookups.',
          ),
      },
    },
    async ({ file_id, agentId }) => {
      if (process.env.MCP_DEBUG === '1') {
        console.error(`[get_bundle_file] Received file_id: "${file_id}", agentId: ${agentId || 'none'}`);
      }

      // Check if this is a request for a dynamically generated manifest file
      if (/\/_cfg\/.*-manifest\.csv$/.test(file_id)) {
        if (process.env.MCP_DEBUG === '1') {
          console.error(`[get_bundle_file] Generating dynamic manifest for: ${file_id}`);
        }

        // Determine module filter from either:
        // 1. Explicit module in file path (e.g., "bmad/cis/_cfg/agent-manifest.csv" -> "cis")
        // 2. Agent context if agentId is provided (e.g., "bmad/bmm/agents/architect.md" -> "bmm")
        let moduleFilter = null;

        // Try extracting from file path first
        const fileModuleMatch = file_id.match(/^bmad\/([^/]+)\/_cfg\//);
        if (fileModuleMatch) {
          moduleFilter = fileModuleMatch[1];
        }
        // Fallback to extracting from agentId context
        else if (agentId) {
          const agentModuleMatch = agentId.match(/^bmad\/([^/]+)\/agents\//);
          if (agentModuleMatch) {
            moduleFilter = agentModuleMatch[1];
          }
        }

        if (process.env.MCP_DEBUG === '1') {
          console.error(`[get_bundle_file] Module filter: ${moduleFilter || 'none (all agents)'}`);
        }

        // Generate agent-manifest.csv dynamically with optional module filter
        const manifestContent = generateAgentManifest(indexer, moduleFilter);

        return {
          content: [{ type: 'text', text: manifestContent }],
          structuredContent: {
            fileId: file_id,
            agentId: 'bmad/core/agents/bmad-master.md',
            type: 'text',
            mimeType: 'text/csv',
            content: manifestContent,
          },
        };
      }

      let file = null;
      let foundAgentId = agentId;

      // If agentId provided, search only that agent
      if (agentId) {
        file = indexer.getFile(agentId, file_id);
        if (!file) {
          return server.createToolError(
            `File "${file_id}" not found in agent "${agentId}". Use list_bundle_files({agentId: "${agentId}"}) to see available files.`,
          );
        }
      } else {
        // Search all agents for this file
        const agents = indexer.listAgents();
        for (const agent of agents) {
          file = indexer.getFile(agent.id, file_id);
          if (file) {
            foundAgentId = agent.id;
            break;
          }
        }

        if (!file) {
          return server.createToolError(`File "${file_id}" not found in any agent bundle. Use list_bundle_files() to see available files.`);
        }
      }

      // Format response with file metadata and content
      const displayText = [
        `File: ${file_id}`,
        `Type: ${file.type}`,
        `MIME: ${file.mimeType}`,
        `Size: ${file.content.length} bytes`,
        `Agent: ${foundAgentId}`,
        ``,
        `--- Content ---`,
        file.content,
      ].join('\n');

      return {
        content: [{ type: 'text', text: displayText }],
        structuredContent: {
          fileId: file_id,
          agentId: foundAgentId,
          type: file.type,
          mimeType: file.mimeType,
          content: file.content,
        },
      };
    },
  );
}

export { registerTools };
