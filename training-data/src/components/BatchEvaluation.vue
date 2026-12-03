<script setup>
// An evaluation batch's report on its row (ADM-1448 Phase 5; backend workflow_evaluation.report, the row's ``metrics``):
// precision, recall and mAP@0.5 at a box overlap of 0.5, overall and for each class, measured against the labels the
// dataset version froze, and what was not scored (photos that failed, labels changed since, objects of a class no label
// has). Every figure is the server's; nothing is worked out here (api/batch.js evaluationView only words it).
import { computed } from 'vue';
import { evaluationView } from '../api/batch.js';

const props = defineProps({ metrics: { type: Object, default: null }, name: { type: String, default: '' } });
const view = computed(() => evaluationView(props.metrics));
</script>

<template>
  <section v-if="view" class="be" :aria-label="`Evaluation of ${name || 'the workflow'}`" data-test="bt-evaluation">
    <dl class="be-figures">
      <div v-for="f in view.overall" :key="f.key" class="be-figure" :title="f.help">
        <dt>{{ f.label }}<span class="be-sr">: {{ f.help }}</span></dt><dd>{{ f.value }}</dd>
      </div>
    </dl>
    <p class="be-line">{{ view.objects }} {{ view.counts.join('; ') }}.<template v-if="view.version"> Measured against {{ view.version }}.</template></p>
    <p v-if="view.unscored" class="be-line be-warn">{{ view.unscored }}</p>
    <details v-if="view.perClass.length" class="be-classes">
      <summary>Each class ({{ view.perClass.length }})</summary>
      <div class="be-table-wrap">
        <table>
          <caption class="be-sr">Precision, recall and AP@0.5 of each class</caption>
          <thead><tr><th scope="col">Class</th><th scope="col">Labelled</th><th scope="col">Found</th><th scope="col">Matched</th><th scope="col">Precision</th><th scope="col">Recall</th><th scope="col">AP@0.5</th></tr></thead>
          <tbody>
            <tr v-for="c in view.perClass" :key="c.name">
              <th scope="row">{{ c.name }}</th><td>{{ c.labelled }}</td><td>{{ c.found }}</td><td>{{ c.matched }}</td>
              <td>{{ c.precision }}</td><td>{{ c.recall }}</td><td>{{ c.ap50 }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
    <p v-if="view.notMeasured.length" class="be-line be-muted">Not measured: {{ view.notMeasured.join('; ') }}.</p>
  </section>
</template>

<style scoped>
.be{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid #e3e8f1;border-radius:10px;background:#fbfcfe}
.be-figures{display:flex;flex-wrap:wrap;gap:10px 28px;margin:0}
.be-figure{display:flex;flex-direction:column;gap:2px;cursor:help}
.be-figure dt{font-size:12px;color:#4c5d74}
.be-figure dd{margin:0;font-size:20px;font-weight:650;color:#162139;font-variant-numeric:tabular-nums}
.be-line{margin:0!important;font-size:12px!important;line-height:1.55!important;color:#33415a!important}
.be-warn{color:#6f4500!important}
.be-muted{color:#5f6d82!important}
.be-classes summary{display:inline-flex;align-items:center;min-height:32px;font-size:13px;font-weight:600;color:var(--aadml-primary);cursor:pointer}
.be-classes summary:focus-visible{outline:2px solid var(--aadml-focus);outline-offset:2px;border-radius:4px}
.be-table-wrap{overflow-x:auto}
.be table{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
.be th,.be td{padding:6px 10px;border-bottom:1px solid #eef0f4;text-align:right;white-space:nowrap}
.be th:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere}
.be thead th{font-weight:600;color:#4c5d74}
.be tbody th{font-weight:600;color:#162139}
.be-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
