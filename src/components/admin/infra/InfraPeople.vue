<!-- Who is using the run hosts at one moment: one row per person and workspace. -->
<template>
  <div class="ip-wrap table-scroll">
    <table class="itbl" data-testid="infra-people">
      <caption class="sr-only">People with answers running or waiting</caption>
      <thead>
        <tr><th scope="col">Person</th><th scope="col">Workspace</th><th scope="col" class="r">Running</th>
          <th scope="col" class="r">Waiting</th><th scope="col" class="r">Longest wait</th><th scope="col">Run host</th></tr>
      </thead>
      <tbody>
        <tr v-for="p in people" :key="`${p.user_id}-${p.workspace_id}`">
          <td><span class="who"><strong>{{ p.name || 'Unnamed' }}</strong><small>{{ p.email }}</small></span></td>
          <td>{{ p.workspace || '—' }}</td>
          <td class="r">{{ count(p.running) }}</td>
          <td class="r"><span :class="{ 'warn-text': p.queued > 0 }">{{ count(p.queued) }}</span></td>
          <td class="r">{{ p.oldest_wait_s ? seconds(p.oldest_wait_s) : '—' }}</td>
          <td><span v-for="h in p.hosts || []" :key="h" class="chip mono">{{ h }}</span><span v-if="!p.hosts?.length">—</span></td>
        </tr>
        <tr v-if="!people.length"><td colspan="6" class="empty-row">Nobody has an answer running or waiting.</td></tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { count, seconds } from './infraFormat'

defineProps({ people: { type: Array, default: () => [] } })
</script>
