import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { glob } from 'glob';
import xml2js from 'xml2js';

const DEFAULT_BUNDLE_ROOT = process.env.BMAD_BUNDLE_ROOT || path.join(process.cwd(), 'web-bundles');

/**
 * Bundle Indexer
 *
 * Scans web-bundles directory for agent XML files, parses them,
 * and maintains an in-memory index of agents and their bundled files.
 */
class BundleIndexer {
  constructor(bundleRoot = DEFAULT_BUNDLE_ROOT) {
    this.bundleRoot = bundleRoot;
    this.agents = new Map(); // agentId -> { manifest, files, rawXml }
    this.parser = new xml2js.Parser({
      explicitArray: false,
      trim: true,
    });
  }

  /**
   * Scan and index all agent bundles
   * @returns {Promise<number>} Number of agents indexed
   */
  async indexBundles() {
    const pattern = path.join(this.bundleRoot, '**/agents/*.xml');
    const bundlePaths = await glob(pattern, { nodir: true });

    this.agents.clear();

    await Promise.all(
      bundlePaths.map(async (bundlePath) => {
        try {
          const xmlContent = await fs.readFile(bundlePath, 'utf8');
          const agent = await this.parseAgentBundle(xmlContent, bundlePath);
          this.agents.set(agent.id, agent);
        } catch (error) {
          console.error(`[indexer] Failed to parse ${bundlePath}: ${error.message}`);
        }
      }),
    );

    return this.agents.size;
  }

  /**
   * Parse an agent bundle XML file
   * @param {string} xmlContent - Raw XML content
   * @param {string} sourcePath - File path for reference
   * @returns {Promise<Object>} Parsed agent data
   */
  async parseAgentBundle(xmlContent, sourcePath) {
    const parsed = await this.parser.parseStringPromise(xmlContent);
    const bundle = parsed['agent-bundle'];

    if (!bundle || !bundle.agent) {
      throw new Error('Invalid agent bundle: missing <agent-bundle> or <agent>');
    }

    const agentNode = bundle.agent;
    const agentAttrs = agentNode.$ || {};

    if (!agentAttrs.id) {
      throw new Error('Invalid agent bundle: missing id attribute');
    }

    // Extract agent metadata
    const manifest = {
      id: agentAttrs.id,
      name: agentAttrs.name || null,
      title: agentAttrs.title || null,
      icon: agentAttrs.icon || null,
      sourcePath,
    };

    // Extract persona and activation sections
    manifest.persona = this.extractSection(agentNode, 'persona');
    manifest.activation = this.extractSection(agentNode, 'activation');
    manifest.menu = this.extractMenu(agentNode.menu);

    // Extract bundled files
    const files = this.extractBundledFiles(xmlContent);

    return {
      id: manifest.id,
      manifest,
      files: new Map(files.map((f) => [f.id, f])),
      rawXml: xmlContent,
    };
  }

  /**
   * Extract a named section from agent node
   */
  extractSection(agentNode, sectionName) {
    const section = agentNode[sectionName];
    if (!section) return null;

    // Handle both text content and structured data
    if (typeof section === 'string') {
      return section.trim();
    }

    if (section._) {
      return section._.trim();
    }

    // Return structured representation
    return section;
  }

  /**
   * Extract menu items from agent
   */
  extractMenu(menuNode) {
    if (!menuNode || !menuNode.item) return [];

    const items = Array.isArray(menuNode.item) ? menuNode.item : [menuNode.item];

    return items.map((item) => {
      const attrs = item.$ || {};
      return {
        cmd: attrs.cmd || null,
        workflow: attrs.workflow || null,
        action: attrs.action || null,
        title: typeof item === 'object' && item._ ? item._ : item,
      };
    });
  }

  /**
   * Extract bundled <file> blocks from XML using regex
   * (xml2js doesn't preserve CDATA well, so we use regex)
   */
  extractBundledFiles(xmlContent) {
    const files = [];
    const fileRegex = /<file\s+id="([^"]+)"(?:\s+type="([^"]+)")?\s*>([\s\S]*?)<\/file>/g;

    let match;
    while ((match = fileRegex.exec(xmlContent)) !== null) {
      const [, id, type, content] = match;

      files.push({
        id,
        type: type || this.guessTypeFromPath(id),
        mimeType: this.guessMimeType(id, type),
        content: this.cleanFileContent(content),
      });
    }

    return files;
  }

  /**
   * Clean file content (remove CDATA wrapper, trim whitespace)
   */
  cleanFileContent(content) {
    let cleaned = content;

    // Remove CDATA wrapper if present
    cleaned = cleaned.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '');

    // Trim leading/trailing newlines but preserve internal formatting
    cleaned = cleaned.replace(/^\s*\n/, '').replace(/\n\s*$/, '');

    return cleaned;
  }

  /**
   * Guess file type from path extension
   */
  guessTypeFromPath(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const typeMap = {
      '.xml': 'xml',
      '.yaml': 'yaml',
      '.yml': 'yaml',
      '.json': 'json',
      '.md': 'markdown',
      '.csv': 'csv',
    };
    return typeMap[ext] || 'text';
  }

  /**
   * Guess MIME type from file path and type attribute
   */
  guessMimeType(filePath, typeAttr) {
    if (typeAttr) {
      const mimeMap = {
        xml: 'application/xml',
        yaml: 'text/yaml',
        json: 'application/json',
        markdown: 'text/markdown',
        csv: 'text/csv',
      };
      if (mimeMap[typeAttr]) return mimeMap[typeAttr];
    }

    const ext = path.extname(filePath).toLowerCase();
    const extMap = {
      '.xml': 'application/xml',
      '.yaml': 'text/yaml',
      '.yml': 'text/yaml',
      '.json': 'application/json',
      '.md': 'text/markdown',
      '.csv': 'text/csv',
    };

    return extMap[ext] || 'text/plain';
  }

  /**
   * Get all agent manifests
   */
  listAgents() {
    return [...this.agents.values()].map((agent) => agent.manifest);
  }

  /**
   * Get agent by ID
   */
  getAgent(agentId) {
    return this.agents.get(agentId) || null;
  }

  /**
   * Get bundled file for an agent
   */
  getFile(agentId, fileId) {
    const agent = this.agents.get(agentId);
    if (!agent) return null;
    return agent.files.get(fileId) || null;
  }

  /**
   * Get all file IDs for an agent
   */
  getFileIds(agentId) {
    const agent = this.agents.get(agentId);
    if (!agent) return [];
    return [...agent.files.keys()];
  }

  /**
   * Get all workflows across all agents
   * @returns {Array} Array of workflow metadata objects
   */
  getAllWorkflows() {
    const workflows = [];

    for (const agent of this.agents.values()) {
      const { manifest } = agent;
      const menu = manifest.menu || [];

      for (const item of menu) {
        if (item.workflow) {
          // Extract workflow name from cmd (remove asterisk)
          const workflowName = item.cmd ? item.cmd.replace(/^\*/, '') : null;

          // Create scoped workflow ID
          const agentSlug = path.basename(manifest.id, path.extname(manifest.id));
          const workflowId = `${agentSlug}:${workflowName}`;

          workflows.push({
            id: workflowId,
            name: workflowName,
            description: item.title || '',
            workflowPath: item.workflow,
            agentId: manifest.id,
            agentName: manifest.name || agentSlug,
            agentTitle: manifest.title || '',
            cmd: item.cmd,
          });
        }
      }
    }

    return workflows;
  }

  /**
   * Get workflow by scoped ID (agentSlug:workflowName)
   * @param {string} workflowId - Scoped workflow ID
   * @returns {Object|null} Workflow metadata or null
   */
  getWorkflow(workflowId) {
    const workflows = this.getAllWorkflows();
    return workflows.find((w) => w.id === workflowId) || null;
  }
}

export { BundleIndexer, DEFAULT_BUNDLE_ROOT };
