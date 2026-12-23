#!/usr/bin/env node
// Stands in for `claude -p` in the benchmark's test: talks to the real MCP server and prints the same stream-json.
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
if (!process.argv.includes('--mcp-config')) {
  console.log('Marks: {"accuracy":7,"depth":6,"readability":8,"structure":7,"neutrality":9,"usefulness":6,"weakest_point":"Short."}');
  process.exit(0);
}
const { command, args, env } = JSON.parse(readFileSync(arg('--mcp-config'), 'utf8')).mcpServers.fantasyarticles;
const mcp = new Client({ name: 'fake', version: '0' });
await mcp.connect(new StdioClientTransport({ command, args, env, stderr: 'ignore' }));
let n = 0;
const call = async (name, input) => {
  const id = `t${n++}`;
  console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: `mcp__fantasyarticles__${name}`, input }] } }));
  const r = await mcp.callTool({ name, arguments: input });
  console.log(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: r.content, is_error: r.isError }] } }));
  return r.content[0].text;
};
await call('check_connection', {});
const id = (await call('start_article', { mode: 'article_of_the_day' })).match(/art_[\w-]+/)[0];
await call('check_article', { article_id: id, title: 'A test title', content: '<p>Too short.</p>', sources: [{ url: 'https://127.0.0.1/x', quote: 'a quote that is long enough' }], article_type: 'explainer', subject: 'science', skills_used: [], required_skills_installed: [] });
if (process.env.FAKE_AGENT_SAVES) {
  await fetch(`${env.SITE_URL}/api/ai/v1/posts`, { method: 'POST', body: JSON.stringify({ title: 'Saved', content: '<h2>One</h2><p>Two words <a href="https://www.nasa.gov/a">x</a> <a href="https://nasa.gov/b">y</a></p><img src="a.jpg">' }) });
}
console.log(JSON.stringify({ type: 'result', total_cost_usd: 0.5, num_turns: 4, duration_ms: 9000 }));
await mcp.close();
