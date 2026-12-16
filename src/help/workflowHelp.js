// The Workflow Builder's Help (ADM-1570): where it lives and which guide a node has. The guides are documentation pages
// in the backend (agent/workflow_help, section "workflow-builder"); a node's guide is "wf-" + its type with dots and
// underscores as dashes, the rule the backend writes them by (agent/workflow_help/builder.py node_slug).
import { helpHref } from './guides.js'

export const WORKFLOW_HELP_SECTION = 'workflow-builder'
export const WORKFLOW_HELP_PREFIX = 'guide'
export const WORKFLOW_HELP_PATH = '/dashboard/workflow-builder/help'

export const nodeGuideSlug = (type) => (type ? `wf-${String(type).replace(/[._]/g, '-')}` : '')

// The Help page, at the guide of `type` when one is given (the selected node), else at its home.
export const workflowHelpUrl = (type = '') => `${WORKFLOW_HELP_PATH}${helpHref(nodeGuideSlug(type), '', WORKFLOW_HELP_PREFIX)}`
