import path from 'node:path';

/**
 * Fuzzy Matcher
 *
 * Provides fuzzy matching capabilities for agent and workflow search.
 * Uses Levenshtein distance and token-based matching.
 */
class FuzzyMatcher {
  constructor(agents, workflows = []) {
    this.agents = agents;
    this.workflows = workflows;
    this.searchIndex = this.buildSearchIndex(agents);
    this.workflowIndex = this.buildWorkflowIndex(workflows);
  }

  /**
   * Build search index from agent manifests
   */
  buildSearchIndex(agents) {
    const index = [];

    for (const manifest of agents) {
      // Index by full ID
      index.push({
        agentId: manifest.id,
        text: manifest.id,
        field: 'id',
      });

      // Index by slug (basename without extension)
      const slug = path.basename(manifest.id, path.extname(manifest.id));
      index.push({
        agentId: manifest.id,
        text: slug,
        field: 'slug',
      });

      // Index by name
      if (manifest.name) {
        index.push({
          agentId: manifest.id,
          text: manifest.name,
          field: 'name',
        });
      }

      // Index by title
      if (manifest.title) {
        index.push({
          agentId: manifest.id,
          text: manifest.title,
          field: 'title',
        });
      }

      // Index by individual tokens
      const tokens = this.tokenize([manifest.id, slug, manifest.name, manifest.title]);

      for (const token of tokens) {
        index.push({
          agentId: manifest.id,
          text: token,
          field: 'token',
        });
      }
    }

    return index;
  }

  /**
   * Tokenize strings into searchable tokens
   */
  tokenize(strings) {
    const tokens = new Set();

    for (const str of strings) {
      if (!str) continue;

      const normalized = str.toLowerCase().trim();
      const parts = normalized.split(/[^a-z0-9]+/);

      for (const part of parts) {
        if (part.length > 0) {
          tokens.add(part);
        }
      }
    }

    return [...tokens];
  }

  /**
   * Normalize string for comparison
   */
  normalize(str) {
    if (!str) return '';
    return String(str).toLowerCase().trim();
  }

  /**
   * Search for agents matching query
   * @param {string} query - Search query
   * @param {Object} options - Search options
   * @returns {Array} Sorted array of matches with scores
   */
  search(query, { limit = 10, threshold = 0.3 } = {}) {
    const normalizedQuery = this.normalize(query);
    if (!normalizedQuery) return [];

    // Score all index entries
    const scored = this.searchIndex.map((entry) => {
      const score = this.computeScore(normalizedQuery, this.normalize(entry.text));
      return {
        agentId: entry.agentId,
        field: entry.field,
        matchedText: entry.text,
        score,
      };
    });

    // Field priority multipliers - prioritize slug/ID matches over title substring matches
    const fieldWeights = {
      id: 1.2, // Boost exact ID matches
      slug: 1.15, // Boost slug matches (e.g., "architect" from "architect.md")
      name: 1.1, // Boost name matches
      title: 1, // Normal title matches
      token: 0.9, // Penalize token-only matches
    };

    // Keep best score per agent with field-based weighting
    const bestByAgent = new Map();
    for (const result of scored) {
      if (result.score < threshold) continue;

      // Apply field-based weighting
      const weight = fieldWeights[result.field] || 1;
      const weightedScore = result.score * weight;

      const existing = bestByAgent.get(result.agentId);
      if (!existing || weightedScore > existing.weightedScore) {
        bestByAgent.set(result.agentId, { ...result, weightedScore });
      }
    }

    // Sort by weighted score descending and limit results
    return [...bestByAgent.values()].sort((a, b) => b.weightedScore - a.weightedScore).slice(0, limit);
  }

  /**
   * Find exact match for query
   * Prioritizes matches by field type: id > slug > name > title > token
   * @param {string} query
   * @returns {string|null} Matched agent ID or null
   */
  findExact(query) {
    const normalized = this.normalize(query);
    const fieldPriority = ['id', 'slug', 'name', 'title', 'token'];

    // Collect all exact matches
    const matches = [];
    for (const entry of this.searchIndex) {
      if (this.normalize(entry.text) === normalized) {
        matches.push(entry);
      }
    }

    if (matches.length === 0) return null;

    // Sort by field priority
    matches.sort((a, b) => {
      const aPriority = fieldPriority.indexOf(a.field);
      const bPriority = fieldPriority.indexOf(b.field);
      return aPriority - bPriority;
    });

    return matches[0].agentId;
  }

  /**
   * Compute similarity score between query and target
   * Uses multiple scoring strategies and returns the best
   */
  computeScore(query, target) {
    if (query === target) return 1;

    // Exact substring match
    if (target.includes(query)) {
      const ratio = query.length / target.length;
      return 0.7 + ratio * 0.3; // 0.7 to 1.0
    }

    if (query.includes(target)) {
      const ratio = target.length / query.length;
      return 0.65 + ratio * 0.25; // 0.65 to 0.9
    }

    // Levenshtein distance
    const editScore = this.levenshteinScore(query, target);

    // Token overlap
    const tokenScore = this.tokenOverlapScore(query, target);

    // Return best score
    return Math.max(editScore, tokenScore);
  }

  /**
   * Compute normalized Levenshtein score (1.0 = identical, 0.0 = completely different)
   */
  levenshteinScore(a, b) {
    const distance = this.levenshteinDistance(a, b);
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - distance / maxLen;
  }

  /**
   * Calculate Levenshtein distance between two strings
   */
  levenshteinDistance(a, b) {
    const matrix = [];

    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }

    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }

    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1, // substitution
            matrix[i][j - 1] + 1, // insertion
            matrix[i - 1][j] + 1, // deletion
          );
        }
      }
    }

    return matrix[b.length][a.length];
  }

  /**
   * Compute token overlap score
   */
  tokenOverlapScore(query, target) {
    const queryTokens = this.tokenize([query]);
    const targetTokens = this.tokenize([target]);

    if (queryTokens.length === 0 || targetTokens.length === 0) {
      return 0;
    }

    const targetSet = new Set(targetTokens);
    const matches = queryTokens.filter((token) => targetSet.has(token)).length;

    const precision = matches / queryTokens.length;
    const recall = matches / targetTokens.length;

    // F1 score
    if (precision + recall === 0) return 0;
    return (2 * precision * recall) / (precision + recall);
  }

  /**
   * Build workflow search index
   * Tokenizes workflow names, descriptions, paths, and agent names
   */
  buildWorkflowIndex(workflows) {
    const index = [];

    for (const workflow of workflows) {
      // Index by workflow ID (agentSlug:workflowName)
      index.push({
        workflowId: workflow.id,
        text: workflow.id,
        field: 'id',
      });

      // Index by workflow name
      if (workflow.name) {
        index.push({
          workflowId: workflow.id,
          text: workflow.name,
          field: 'name',
        });
      }

      // Index by agent name
      if (workflow.agentName) {
        index.push({
          workflowId: workflow.id,
          text: workflow.agentName,
          field: 'agentName',
        });
      }

      // Index by description
      if (workflow.description) {
        index.push({
          workflowId: workflow.id,
          text: workflow.description,
          field: 'description',
        });
      }

      // Index by workflow path tokens
      if (workflow.workflowPath) {
        index.push({
          workflowId: workflow.id,
          text: workflow.workflowPath,
          field: 'path',
        });
      }

      // Index by individual tokens from all fields
      const tokens = this.tokenize([
        workflow.id,
        workflow.name,
        workflow.agentName,
        workflow.agentTitle,
        workflow.description,
        workflow.workflowPath,
      ]);

      for (const token of tokens) {
        index.push({
          workflowId: workflow.id,
          text: token,
          field: 'token',
        });
      }
    }

    return index;
  }

  /**
   * Search for workflows matching query with enhanced token matching
   * @param {string} query - Search query
   * @param {Object} options - Search options
   * @returns {Array} Sorted array of matches with scores
   */
  searchWorkflows(query, { limit = 10, threshold = 0.3, agentId = null } = {}) {
    const normalizedQuery = this.normalize(query);
    if (!normalizedQuery) return [];

    // Tokenize query by space, :, /, -
    const queryTokens = this.tokenize([query]);

    // Score all workflow index entries
    const scored = this.workflowIndex.map((entry) => {
      const baseScore = this.computeScore(normalizedQuery, this.normalize(entry.text));

      // Bonus for multi-token matches
      const entryTokens = this.tokenize([entry.text]);
      const tokenMatches = queryTokens.filter((qt) => entryTokens.some((et) => et.includes(qt) || qt.includes(et))).length;
      const tokenBonus = (tokenMatches / Math.max(queryTokens.length, 1)) * 0.3;

      return {
        workflowId: entry.workflowId,
        field: entry.field,
        matchedText: entry.text,
        score: Math.min(baseScore + tokenBonus, 1),
      };
    });

    // Field priority multipliers
    const fieldWeights = {
      id: 1.2,
      name: 1.15,
      agentName: 1.1,
      path: 1.05,
      description: 1,
      token: 0.9,
    };

    // Keep best score per workflow with field-based weighting
    const bestByWorkflow = new Map();
    for (const result of scored) {
      if (result.score < threshold) continue;

      const weight = fieldWeights[result.field] || 1;
      const weightedScore = result.score * weight;

      const existing = bestByWorkflow.get(result.workflowId);
      if (!existing || weightedScore > existing.weightedScore) {
        bestByWorkflow.set(result.workflowId, { ...result, weightedScore });
      }
    }

    // Filter by agentId if provided
    let results = [...bestByWorkflow.values()];
    if (agentId) {
      const agentSlug = path.basename(agentId, path.extname(agentId));
      results = results.filter((r) => r.workflowId.startsWith(`${agentSlug}:`));
    }

    // Sort by weighted score descending and limit results
    return results.sort((a, b) => b.weightedScore - a.weightedScore).slice(0, limit);
  }

  /**
   * Find exact workflow match by ID or name
   * @param {string} query - Workflow ID (scoped or unscoped) or name
   * @returns {string|null} Matched workflow ID or null
   */
  findExactWorkflow(query) {
    const normalized = this.normalize(query);
    const fieldPriority = ['id', 'name', 'path'];

    const matches = [];
    for (const entry of this.workflowIndex) {
      if (this.normalize(entry.text) === normalized) {
        matches.push(entry);
      }
    }

    if (matches.length === 0) return null;

    // Sort by field priority
    matches.sort((a, b) => {
      const aPriority = fieldPriority.indexOf(a.field);
      const bPriority = fieldPriority.indexOf(b.field);
      return aPriority - bPriority;
    });

    return matches[0].workflowId;
  }
}

export { FuzzyMatcher };
