import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.mjs';

// Load built-in handbook
let handbookCache = null;
export async function loadHandbook(resourcesPath) {
  if (handbookCache) return handbookCache;
  try {
    const path = join(resourcesPath, 'nimbus-handbook.json');
    const content = await readFile(path, 'utf8');
    handbookCache = JSON.parse(content);
    logger.info('Loaded Nimbus handbook', { sections: handbookCache.sections?.length });
    return handbookCache;
  } catch (error) {
    logger.error('Failed to load handbook', { error: error.message });
    return { version: '1.0', sections: [] };
  }
}

// Read memory from local file
async function readMemoryFile(filePath, forWrite = false) {
  try {
    const content = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(content);
    if (!parsed.version || !Array.isArray(parsed.facts)) throw new Error('Invalid memory file');
    if (!Array.isArray(parsed.changeLog)) parsed.changeLog = [];
    return parsed;
  } catch (error) {
    if (forWrite && error.code !== 'ENOENT') throw error;
    if (error.code !== 'ENOENT') logger.error('Could not read memory file', { path: filePath, error: error.message });
    return null;
  }
}

// Write memory to local file
async function writeMemoryFile(filePath, memory) {
  const dir = join(filePath, '..');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temporary = filePath + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(memory, null, 2), { mode: 0o600 });
    await rename(temporary, filePath);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

// Fetch project memory (local + cloud merge)
export async function fetchProjectMemory(projectPath, nimbusApiBase, nimbusAccessToken, projectId) {
  const localPath = join(projectPath, '.nimbus', 'project-memory.json');
  const local = await readMemoryFile(localPath);

  if (!nimbusApiBase || !nimbusAccessToken) {
    return local || { version: '1.0', projectId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
  }

  try {
    const response = await fetch(`${nimbusApiBase}/v1/projects/${projectId}/memory`, {
      headers: { Authorization: `Bearer ${nimbusAccessToken}` },
      signal: AbortSignal.timeout(10_000)
    });

    if (!response.ok) {
      logger.warn('Cloud memory fetch failed, using local', { status: response.status });
      return local || { version: '1.0', projectId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
    }

    const cloud = await response.json();
    if (!local) return cloud;

    // Merge: cloud wins on conflict by updatedAt
    const merged = { ...cloud };
    const cloudFactIds = new Set(cloud.facts.map(f => f.id));

    for (const localFact of local.facts) {
      if (!cloudFactIds.has(localFact.id)) {
        merged.facts.push(localFact);
      }
    }

    return merged;
  } catch (error) {
    logger.error('Failed to fetch cloud project memory', { error: error.message });
    return local || { version: '1.0', projectId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
  }
}

// Fetch Nimbus (account) memory
export async function fetchNimbusMemory(configDir, nimbusApiBase, nimbusAccessToken, userId) {
  const localPath = join(configDir, 'nimbus-memory.json');
  const local = await readMemoryFile(localPath);

  if (!nimbusApiBase || !nimbusAccessToken) {
    return local || { version: '1.0', userId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
  }

  try {
    const response = await fetch(`${nimbusApiBase}/v1/account/memory`, {
      headers: { Authorization: `Bearer ${nimbusAccessToken}` },
      signal: AbortSignal.timeout(10_000)
    });

    if (!response.ok) {
      logger.warn('Cloud Nimbus memory fetch failed, using local', { status: response.status });
      return local || { version: '1.0', userId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
    }

    const cloud = await response.json();
    if (!local) return cloud;

    // Merge
    const merged = { ...cloud };
    const cloudFactIds = new Set(cloud.facts.map(f => f.id));

    for (const localFact of local.facts) {
      if (!cloudFactIds.has(localFact.id)) {
        merged.facts.push(localFact);
      }
    }

    return merged;
  } catch (error) {
    logger.error('Failed to fetch cloud Nimbus memory', { error: error.message });
    return local || { version: '1.0', userId, updatedAt: new Date().toISOString(), facts: [], changeLog: [] };
  }
}

// Combined fetch for agent tools
export async function fetchMemory(projectId, projectPath, configDir, scope, nimbusApiBase, nimbusAccessToken, userId) {
  const result = { projectFacts: [], nimbusFacts: [], handbook: [] };

  if (projectPath && (scope === 'project' || scope === 'all')) {
    const projectMemory = await fetchProjectMemory(projectPath, nimbusApiBase, nimbusAccessToken, projectId);
    result.projectFacts = projectMemory.facts || [];
  }

  if (scope === 'nimbus' || scope === 'all') {
    const nimbusMemory = await fetchNimbusMemory(configDir, nimbusApiBase, nimbusAccessToken, userId);
    result.nimbusFacts = nimbusMemory.facts || [];
  }

  return result;
}

// Search memory facts
export function searchMemoryFacts(memory, query, limit = 10) {
  const allFacts = [...(memory.projectFacts || []), ...(memory.nimbusFacts || [])];
  const lowerQuery = query.trim().toLowerCase();
  if (!lowerQuery) return [];

  const scored = allFacts.map(fact => {
    const text = fact.text.toLowerCase();
    let score;

    if (text === lowerQuery) score = 100;
    else if (text.startsWith(lowerQuery)) score = 50;
    else if (text.includes(lowerQuery)) score = 25;
    else {
      const tokens = lowerQuery.split(/\s+/);
      const matchedTokens = tokens.filter(token => text.includes(token)).length;
      score = (matchedTokens / tokens.length) * 20;
    }

    return { fact, score };
  });

  return scored
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(item => item.fact);
}

// Format memory for agent read_memory tool
export function formatMemoryForAgent(memory) {
  let output = '';

  if (memory.projectFacts?.length) {
    output += `## Project Memory (${memory.projectFacts.length} facts)\n\n`;

    const byCategory = {};
    for (const fact of memory.projectFacts) {
      const cat = fact.category || 'other';
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(fact);
    }

    for (const [category, facts] of Object.entries(byCategory)) {
      output += `**${category.charAt(0).toUpperCase() + category.slice(1)} (${facts.length}):**\n`;
      for (const fact of facts) {
        output += `- ${fact.text}\n`;
      }
      output += '\n';
    }
  }

  if (memory.nimbusFacts?.length) {
    output += `## Nimbus Memory (${memory.nimbusFacts.length} facts)\n\n`;
    output += `**Preferences:**\n`;
    for (const fact of memory.nimbusFacts) {
      output += `- ${fact.text}\n`;
    }
    output += '\n';
  }

  if (!output) {
    output = 'Memory is empty. Use write_memory_fact to remember important information.\n';
  } else {
    output += '\n**Handbook:** Use search_memory to query the built-in Nimbus handbook.\n';
  }

  return output.trim();
}

// Format search results
export function formatSearchResults(results, scope) {
  if (!results.length) return 'No matching facts found.';

  let output = `Found ${results.length} fact${results.length > 1 ? 's' : ''}:\n\n`;

  for (const fact of results) {
    const factScope = fact.scope || (scope === 'nimbus' ? 'nimbus' : 'project');
    const updated = new Date(fact.updatedAt);
    const date = Number.isFinite(updated.getTime()) ? updated.toISOString().split('T')[0] : 'unknown';
    output += `[${factScope}/${fact.category}] ${fact.text} (${fact.importance} importance, updated ${date})\n`;
  }

  return output.trim();
}

// Serialize read-modify-write cycles per file, including cloud sync.
const pendingWrites = new Map();
export async function writeMemoryFact(scope, projectPath, configDir, factData, source, nimbusApiBase, nimbusAccessToken, projectId, userId) {
  // Determine file path
  const filePath = scope === 'project'
    ? join(projectPath, '.nimbus', 'project-memory.json')
    : join(configDir, 'nimbus-memory.json');

  const previous = pendingWrites.get(filePath) || Promise.resolve();
  const write = previous.catch(() => {}).then(() => saveFact(
    filePath, scope, factData, source, nimbusApiBase, nimbusAccessToken, projectId, userId
  ));
  pendingWrites.set(filePath, write);
  try {
    return await write;
  } finally {
    if (pendingWrites.get(filePath) === write) pendingWrites.delete(filePath);
  }
}

async function saveFact(filePath, scope, factData, source, nimbusApiBase, nimbusAccessToken, projectId, userId) {
  const { category, text, importance, updates_fact_about } = factData;
  const existing = await readMemoryFile(filePath, true) || {
    version: '1.0',
    [scope === 'project' ? 'projectId' : 'userId']: scope === 'project' ? projectId : userId,
    updatedAt: new Date().toISOString(),
    facts: [],
    changeLog: []
  };

  let targetFact = null;
  let updated = false;

  const hint = updates_fact_about?.trim().toLowerCase();
  if (hint) {
    const candidates = existing.facts.filter(f => f.category === category);
    targetFact = candidates.find(f => f.text.toLowerCase() === hint)
      || candidates.find(f => f.text.toLowerCase().includes(hint));
  }

  if (targetFact) {
    if (targetFact.manuallyEdited) {
      return {
        success: false,
        message: `✗ Cannot update [${scope}/${category}]: "${targetFact.text}"\nThis fact was manually edited by the user and is protected from automatic updates.`
      };
    }

    const oldValue = { text: targetFact.text, importance: targetFact.importance };
    targetFact.text = text;
    targetFact.importance = importance;
    targetFact.updatedAt = new Date().toISOString();
    targetFact.source = source;
    updated = true;

    existing.changeLog.push({
      timestamp: targetFact.updatedAt,
      action: 'update',
      factId: targetFact.id,
      oldValue,
      newValue: { text, importance }
    });
  } else {
    // Create new fact
    const newFact = {
      id: randomUUID(),
      category,
      text,
      importance,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      source,
      manuallyEdited: false,
      pinned: false,
      scope
    };

    existing.facts.push(newFact);
    targetFact = newFact;

    existing.changeLog.push({
      timestamp: newFact.createdAt,
      action: 'create',
      factId: newFact.id,
      oldValue: null,
      newValue: { text, category, importance }
    });
  }

  existing.updatedAt = new Date().toISOString();

  // Write local
  await writeMemoryFile(filePath, existing);

  // Sync to cloud
  if (nimbusApiBase && nimbusAccessToken) {
    try {
      const endpoint = scope === 'project'
        ? `${nimbusApiBase}/v1/projects/${projectId}/memory`
        : `${nimbusApiBase}/v1/account/memory`;

      await fetch(endpoint, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${nimbusAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ facts: existing.facts, changeLog: existing.changeLog }),
        signal: AbortSignal.timeout(10_000)
      });
    } catch (error) {
      logger.error('Failed to sync memory to cloud', { error: error.message });
    }
  }

  return {
    success: true,
    fact: targetFact,
    updated,
    message: updated
      ? `✓ Remembered [${scope}/${category}]: ${text}\n(Updated existing fact about ${updates_fact_about || 'this topic'})`
      : `✓ Remembered [${scope}/${category}]: ${text}`
  };
}

// Select important facts for system prompt
export function selectImportantFacts(projectFacts, nimbusFacts, maxTokens = 2000) {
  const allFacts = [...projectFacts, ...nimbusFacts];

  // Priority: pinned > critical > high from key categories
  const pinned = allFacts.filter(f => f.pinned);
  const critical = allFacts.filter(f => f.importance === 'critical' && !f.pinned);

  const highPriority = allFacts
    .filter(f => f.importance === 'high' && !f.pinned && ['stack', 'architecture', 'conventions'].includes(f.category))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

  const selected = [];
  let estimatedTokens = 0;

  for (const fact of [...pinned, ...critical, ...highPriority]) {
    const factTokens = Math.ceil(fact.text.length / 3);
    if (estimatedTokens + factTokens > maxTokens) continue;
    selected.push(fact);
    estimatedTokens += factTokens;
  }

  return selected;
}

// Format for system prompt
export function formatMemoryForSystemPrompt(facts) {
  if (!facts.length) return '';

  const projectFacts = facts.filter(f => !f.scope || f.scope === 'project');
  const nimbusFacts = facts.filter(f => f.scope === 'nimbus');

  let md = '';

  if (projectFacts.length) {
    md += '## Project Memory\n\n';

    const byCategory = {};
    for (const fact of projectFacts) {
      const cat = fact.category || 'other';
      if (!byCategory[cat]) byCategory[cat] = [];
      byCategory[cat].push(fact);
    }

    for (const [category, categoryFacts] of Object.entries(byCategory)) {
      md += `**${category.charAt(0).toUpperCase() + category.slice(1)}:**\n`;
      for (const fact of categoryFacts) {
        md += `- ${fact.text}\n`;
      }
      md += '\n';
    }
  }

  if (nimbusFacts.length) {
    md += '## User Preferences\n\n';
    for (const fact of nimbusFacts) {
      md += `- ${fact.text}\n`;
    }
  }

  return md.trim();
}
