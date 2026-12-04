// @vitest-environment jsdom
// The bulk "ZIP with annotations": each image gets its annotations as its label (ADM-1462 A1). Live, 2026-12-04: the
// annotations were kept aside where nothing read them and the photos came in unlabelled.
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const sent = [];
vi.mock('../../../training-data/src/api/client.js', () => ({
  apiFetch: vi.fn(async (path, options) => {
    sent.push({ path, form: Object.fromEntries(options.body.entries()) });
    if (path.endsWith('inspect/')) {
      return { photos: 2, annotations: 3, types: { box: 3 }, matched: ['forklift'], missing: ['Drone'],
               can_approve: true, can_add_classes: true,
               classes: [{ name: 'Drone', annotations: 1 }, { name: 'forklift', annotations: 2 }] };
    }
    return { approved: true, summary: { labels: { approved: 2 }, unmatched: [] },
             results: [{ name: 'a.jpg', state: 'added', label: 'approved' }, { name: 'b.jpg', state: 'added', label: 'approved' }] };
  }),
}));
vi.mock('../../../training-data/src/api/uploads.js', () => ({ stageFile: vi.fn(), cancelUpload: vi.fn(async () => {}), LARGE_FILE_BYTES: 1e9 }));
import DatasetImportPanel from '../../../training-data/src/components/DatasetImportPanel.vue';

describe('the bulk import makes labels', () => {
  it('says which classes the project has, sends the choices and counts the labels made', async () => {
    const w = mount(DatasetImportPanel, { props: { project: { ref: 'leads' }, formats: [{ key: 'coco-json', name: 'COCO JSON', import: true }],
                                                  origin: 'customer', consent: '', grouping: 'auto', groupName: '' } });
    const input = w.find('input[type="file"]');
    Object.defineProperty(input.element, 'files', { value: [new File(['zip'], 'set.zip', { type: 'application/zip' })] });
    await input.trigger('change');
    await w.findAll('button').find(b => b.text().includes('Check dataset')).trigger('click');
    await flushPromises();
    const rows = w.findAll('tbody tr').map(r => r.text());
    expect(rows).toEqual(['Drone1Not yet', 'forklift2Yes']);
    expect(w.text()).toContain('Shapes of a class the project does not have are left out.');
    const boxes = w.findAll('input[type="checkbox"]');
    await boxes[0].setValue(true);                                       // add Drone
    await boxes[1].setValue(true);                                       // approve the sound labels
    await w.findAll('button').find(b => b.text().includes('Import dataset')).trigger('click');
    await flushPromises();
    expect(sent.at(-1).form.add_classes).toBe('true');
    expect(sent.at(-1).form.approve).toBe('true');
    const result = w.find('[data-test="import-result"]').text();
    expect(result).toContain('2 images added');
    expect(result).toContain('2 labels approved');
  });
});
