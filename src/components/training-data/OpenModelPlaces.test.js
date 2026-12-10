// ADM-1529: the Add dialog says what AADML keeps at each place, as the backend's quote says (``keeps``): a model whose
// PyTorch weights are converted is kept whole on the person's machines too, and the dialog must not say "small files".
import { expect, test } from 'vitest';
import { MACHINES_WHOLE_HELP, PLACE_HELP, placeChoices } from '../../../training-data/src/api/openModels.js';

const price = { paid: true, fetch: { about: '$0.0028' }, storage: { per_day: '$0.0002' } };

test('a converted model is said to be kept whole on your own machines', () => {
  const quote = { places: [{ value: 'machines', label: 'Your own machines', keeps: 'all', price },
                           { value: 'platform', label: "AADML's platform machine", keeps: 'all', price }] };
  const [machines, platform] = placeChoices(quote);
  expect(machines.help).toBe(MACHINES_WHOLE_HELP);
  expect(machines.help).not.toContain('small files');
  expect(platform.help).toBe(PLACE_HELP.platform);
  expect(machines.price).toBe('About $0.0028, then $0.0002 a day');
});

test('a plain model on your own machines keeps only its small files, as before', () => {
  const [machines] = placeChoices({ places: [{ value: 'machines', label: 'Your own machines', keeps: 'small', price }] });
  expect(machines.help).toBe(PLACE_HELP.machines);
  expect(machines.help).toContain('small files');
});

test('a LoRA adapter is said to go to your machines with its base, never "converted"', async () => {
  const { MACHINES_ADAPTER_HELP } = await import('../../../training-data/src/api/openModels.js');
  const [machines] = placeChoices({ places: [{ value: 'machines', label: 'Your own machines', keeps: 'all',
                                               whole_because: 'adapter', price }] });
  expect(machines.help).toBe(MACHINES_ADAPTER_HELP);
  expect(machines.help).not.toContain('converted');
  expect(machines.help).toContain('with its base model');
});
