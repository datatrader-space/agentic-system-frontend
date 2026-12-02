// The Training Assistant's "labels" card (training_models_data agent_labelling.card, a `chat_action` of kind
// `training_labels`): the labels it drew, looked at, fixed and sent, each over its photo, and the assignment to open on
// the Annotate page. One reading of it for every chat (ADM-1419: the main chat draws it, wherever the chat is).
//
// Anything else (a connector's Connect card, another kind) is null: the connector card draws those.

export const TRAINING_LABELS_KIND = 'training_labels'

// Training Data is its own page at this address; its Annotate page is a route of its hash.
const TRAINING_DATA_PAGE = '/dashboard/training-data/'

/** True when a chat action is a labels card (and so not a connector card). */
export function isLabelsAction(action) {
  return !!action && action.kind === TRAINING_LABELS_KIND
}

/** The card as the chat draws it, or null when the action is not a labels card it can show. */
export function labelsCard(action) {
  if (!isLabelsAction(action) || !action.project) return null
  const project = String(action.project)
  const enc = encodeURIComponent
  return {
    key: String(action.target_id || ''),
    project,
    assignment: action.assignment ?? null,
    stage: String(action.stage || ''),
    title: String(action.title || 'Labels'),
    labels: (action.labels || []).filter((l) => l && l.label).map((l) => ({
      id: String(l.label),
      file: String(l.file || ''),
      faults: (l.faults || []).map(String),
      image: `/api/training-data/app/projects/${enc(project)}/labels/${enc(String(l.label))}/preview/`,
    })),
    review: `${TRAINING_DATA_PAGE}#project/${enc(project)}/annotate${action.assignment ? `/${action.assignment}` : ''}`,
  }
}
