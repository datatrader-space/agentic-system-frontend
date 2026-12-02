import { activeWorkspace } from './client.js';
// Retain an acknowledged create while retrying a failed data-policy save.
export function projectSubmission({ requireKind, create, savePolicy, saveLlmPolicy, dataUse, llmDataUse, typeKind, workspace = () => activeWorkspace()?.id || null }) {
  const drafts = new Map();
  return async form => {
    const scope = workspace();
    const checkScope = () => { if (workspace() !== scope) throw new Error('Your workspace changed. Return to the original workspace before retrying this project.'); };
    // The card's own kind (a card made from the API's row carries it), else the one TYPE_KIND names for the card.
    const kind = form.kind || typeKind[form.task];
    const chosen = await requireKind(kind);
    checkScope();
    const body = { name: form.name, description: form.purpose, task: chosen.task,
      ...(chosen.family === 'llm' ? { kind } : {}),
      // Classification and Text classification: one label an item, or several (the dialog's choice).
      ...(['classify', 'text_classify'].includes(chosen.task) ? { multi_label: form.classification === 'Multi-label' } : {}) };
    const key = JSON.stringify([scope, body]);
    let row = drafts.get(key);
    if (!row) { row = await create(body); drafts.set(key, row); }
    checkScope();
    await savePolicy(row.ref, dataUse(form));
    checkScope();
    if (row.family === 'llm') { await saveLlmPolicy(row.ref, llmDataUse(form)); checkScope(); }
    drafts.delete(key);
    return row;
  };
}
