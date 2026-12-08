// Every object AADML names is named by its UUID (ADM-1452): an `id` in an answer, a reference to another object, a route,
// a query string, a body. This page treats an id as an opaque string: never Number(), never compared as a number. Per-parent
// sequence numbers (a run's, a model version's, an assignment's `number`) are not ids and stay numbers.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = value => typeof value === 'string' && UUID.test(value);

// A value kept in this browser before the release may be an old whole-number id, which names nothing now: it is dropped.
export const keptUuid = value => (isUuid(value) ? value : '');

// A project's address kept in this browser: its slug or its UUID. The old "~<number>" address is gone and is dropped.
export const keptRef = value => (typeof value === 'string' && value && !value.startsWith('~') ? value : '');
