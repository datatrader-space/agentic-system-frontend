<template>
  <fieldset class="iwp" data-test="invite-workspaces">
    <legend>Also add to workspaces <span class="iwp-optional">(optional)</span></legend>
    <p v-if="!workspaces.length" class="iwp-hint">This organization has no workspaces yet.</p>
    <template v-else>
      <ul class="iwp-list">
        <li v-for="w in workspaces" :key="w.id">
          <label class="iwp-check">
            <input type="checkbox" :value="String(w.id)" :checked="ids.includes(String(w.id))"
                   :name="`${idPrefix}-workspace`" data-test="invite-workspace" @change="toggle(String(w.id), $event.target.checked)" />
            <span>{{ w.name }}</span>
          </label>
        </li>
      </ul>
      <div v-if="ids.length" class="iwp-role">
        <label :for="`${idPrefix}-ws-role`">Role in {{ ids.length === 1 ? 'that workspace' : 'those workspaces' }}</label>
        <select :id="`${idPrefix}-ws-role`" :value="role" :name="`${idPrefix}-ws-role`" data-test="invite-workspace-role"
                @change="emit('update:role', $event.target.value)">
          <option v-for="r in WORKSPACE_ROLES" :key="r.value" :value="r.value">{{ r.label }}</option>
        </select>
      </div>
      <p class="iwp-hint">
        {{ ids.length
          ? 'They join these workspaces when they accept the invitation.'
          : 'None chosen: they join the organization only, and an owner or admin adds them to a workspace later. An organization admin opens every workspace anyway.' }}
      </p>
    </template>
  </fieldset>
</template>

<script setup>
// ADM-1550: the workspaces an organization invitation also adds the person to, and their role there. Used by both
// invite forms (Organization overview, Organization → Members). The server accepts only workspaces of the
// organization the invitation is for (tenancy/views.py OrgMemberListView.post); this list only offers them.
const props = defineProps({
  workspaces: { type: Array, default: () => [] },     // [{ id, name }] of the organization being invited to
  ids: { type: Array, default: () => [] },            // v-model:ids, workspace public ids
  role: { type: String, default: 'member' },          // v-model:role
  idPrefix: { type: String, default: 'invite' },
})
const emit = defineEmits(['update:ids', 'update:role'])

// The roles a workspace has (tenancy/views.py _ASSIGNABLE_WORKSPACE_ROLES).
const WORKSPACE_ROLES = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'billing', label: 'Billing: sees spend, cannot make or edit' },
]

function toggle(id, on) {
  emit('update:ids', on ? [...new Set([...props.ids, id])] : props.ids.filter((x) => x !== id))
}
</script>

<style scoped>
.iwp { border: 1px solid var(--border-color, rgba(148, 163, 184, .3)); border-radius: 8px; padding: 10px 12px; margin: 0; min-width: 0; }
.iwp legend { padding: 0 4px; font-size: 13px; font-weight: 600; }
.iwp-optional { font-weight: 400; opacity: .7; }
.iwp-list { list-style: none; margin: 4px 0 8px; padding: 0; display: grid; gap: 4px; max-height: 180px; overflow-y: auto; }
.iwp-check { display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 13px; }
.iwp-check input { accent-color: var(--accent, #2563eb); }
.iwp-role { display: grid; gap: 4px; margin-bottom: 6px; font-size: 13px; }
.iwp-role select { padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border-color, rgba(148, 163, 184, .4)); background: inherit; color: inherit; }
.iwp-hint { margin: 0; font-size: 12px; opacity: .75; }
</style>
