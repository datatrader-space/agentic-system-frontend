// Every object is named by its UUID (ADM-1452). U(12) is a readable stand-in for "the object test 12 uses": a real UUID
// string, never a number. Per-parent sequence numbers (a run's, an assignment's `number`) stay numbers in the tests.
export const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
