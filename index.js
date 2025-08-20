import 'dotenv/config';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Octokit } from '@octokit/core';

if (!process.env.GITHUB_TOKEN) {
  console.error('Missing GITHUB_TOKEN in .env');
  process.exit(1);
}

const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

const server = new McpServer({
  name: 'github-mcp-js',
  version: '1.0.0'
});

/**
 * Resource: whoami
 * Load the authenticated GitHub username as read-only context.
 */
server.registerResource(
  'whoami',
  'github://whoami',
  {
    title: 'Authenticated GitHub User',
    description: 'Shows the login for the configured GitHub token',
    mimeType: 'text/plain'
  },
  async (uri) => {
    const { data } = await octokit.request('GET /user');
    return {
      contents: [{ uri: uri.href, text: `Authenticated as: ${data.login}` }]
    };
  }
);

/**
 * Tool: gh_search_repos
 * Search repositories by query.
 */
server.registerTool(
  'gh_search_repos',
  {
    title: 'Search GitHub Repositories',
    description: 'Search public repositories with a query string',
    inputSchema: { q: z.string().describe('Search query, e.g. "ag-grid language:TypeScript"') }
  },
  async ({ q }) => {
    const res = await octokit.request('GET /search/repositories', { q, per_page: 5 });
    const items = res.data.items.map(r => ({
      full_name: r.full_name,
      stars: r.stargazers_count,
      url: r.html_url,
      description: r.description
    }));
    return { content: [{ type: 'text', text: JSON.stringify(items, null, 2) }] };
  }
);

/**
 * Tool: gh_list_issues
 * List issues for a repo (state filter optional).
 */
server.registerTool(
  'gh_list_issues',
  {
    title: 'List Issues',
    description: 'List issues for a repository',
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
      state: z.enum(['open', 'closed', 'all']).default('open')
    }
  },
  async ({ owner, repo, state }) => {
    const res = await octokit.request('GET /repos/{owner}/{repo}/issues', {
      owner, repo, state, per_page: 10
    });
    const issues = res.data.map(i => ({
      number: i.number,
      title: i.title,
      state: i.state,
      url: i.html_url
    }));
    return { content: [{ type: 'text', text: JSON.stringify(issues, null, 2) }] };
  }
);

/**
 * Tool: gh_create_issue
 * Create an issue with title/body/labels.
 */
server.registerTool(
  'gh_create_issue',
  {
    title: 'Create Issue',
    description: 'Create a GitHub issue in a repository',
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
      title: z.string(),
      body: z.string().optional(),
      labels: z.array(z.string()).optional()
    }
  },
  async ({ owner, repo, title, body, labels }) => {
    const res = await octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner, repo, title, body, labels
    });
    return { content: [{ type: 'text', text: `Created issue: ${res.data.html_url}` }] };
  }
);

/**
 * Optional: a parameterized resource for repo metadata
 * Load as a “resource” instead of a “tool” to feed context.
 */
server.registerResource(
  'repo',
  new ResourceTemplate('github://repos/{owner}/{repo}', { list: undefined }),
  {
    title: 'GitHub Repo Metadata',
    description: 'Basic repository info for context',
    mimeType: 'application/json'
  },
  async (uri, { owner, repo }) => {
    const { data } = await octokit.request('GET /repos/{owner}/{repo}', { owner, repo });
    const slim = {
      full_name: data.full_name,
      description: data.description,
      default_branch: data.default_branch,
      stargazers_count: data.stargazers_count,
      forks_count: data.forks_count,
      html_url: data.html_url
    };
    return { contents: [{ uri: uri.href, text: JSON.stringify(slim, null, 2) }] };
  }
);

// Start the MCP server over stdio
const transport = new StdioServerTransport();
await server.connect(transport);
