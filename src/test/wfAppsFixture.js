// Tests only (ADM-1413): a synthetic GET /api/workflow-apps/ answer (plan §9.2), with one row of each kind and two
// rows the picker must skip.
export const RAW_APPS = [
  {
    key: 'connector.github', name: 'GitHub', kind: 'connector', icon: 'simple-icons:github', logo_url: null, connected: true,
    connect: { service: 'aadml://service/connector.github', service_id: 41, auth: 'oauth' }, category: 'Developer Tools', popularity: 12,
    sections: [
      { title: 'Repositories', actions: [{ tool: 'GITHUB_LIST_REPOSITORIES', label: 'List repositories', description: 'Every repository you can see', approval_required: false, kind: 'tool' }] },
      { title: 'Issues', actions: [
        { tool: 'GITHUB_CREATE_ISSUE', label: 'Create an issue', description: 'Open a new issue', approval_required: false, kind: 'tool' },
        { tool: 'GITHUB_LIST_ISSUES', label: 'List issues', description: 'Issues of a repository', approval_required: false, kind: 'tool' },
        { tool: 'GITHUB_CLOSE_ISSUE', label: 'Close an issue', description: 'Close one issue', approval_required: false, kind: 'tool', enabled: true },
        { tool: 'GITHUB_LOCK_ISSUE', label: 'Lock an issue', description: 'Lock one issue', approval_required: false, kind: 'tool', enabled: false },
        { tool: 'GITHUB_DELETE_REPO', label: 'Delete a repository', description: 'Remove it for good', approval_required: true, kind: 'tool' },
      ] },
    ],
  },
  {
    key: 'connector.gmail', name: 'Gmail', kind: 'connector', icon: 'simple-icons:gmail', connected: false, connect: { service: 'aadml://service/connector.gmail', service_id: 42, auth: 'oauth' },
    category: 'Email', popularity: 40,
    sections: [{ title: 'Email', actions: [{ tool: 'GMAIL_SEND', label: 'Send an email', description: 'Send a message', kind: 'tool' }] }],
    events: [{ event_type: 'gmail.new_message', label: 'New email', provider: 'google' }],
  },
  {
    key: 'mcp.7', name: 'Fixture MCP', kind: 'mcp', icon: 'lucide:server', connected: true, connect: { service: 'aadml://service/mcp.7', service_id: 7, auth: 'oauth' }, category: 'MCP', popularity: 0,
    sections: [{ title: 'Tools', actions: [{ tool: 'MCP_FIXTURE_FIXTURE_READ', label: 'Read fixture', description: 'Read synthetic data', kind: 'mcp', server_id: 7, tool_name: 'fixture_read' }] }],
  },
  { key: 'builtin.web', name: 'Web', kind: 'builtin', icon: 'lucide:globe', connected: null, popularity: 3,
    sections: [{ title: 'Search', actions: [{ tool: 'WEB_SEARCH', label: 'Search the web', description: 'Find pages about GitHub', kind: 'tool' }] }] },
  { name: 'No key' }, null,
]
