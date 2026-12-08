// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AssistantChat from "../../training-data/src/components/AssistantChat.vue";
import AutoLabelAgent from "../../training-data/src/components/AutoLabelAgent.vue";
import LabelingWorkflow from "../../training-data/src/components/LabelingWorkflow.vue";
import { workspaceApi } from "../../training-data/src/api/workspace.js";
import { labelingWorkflows } from "../../training-data/src/api/labelingWorkflows.js";
import { withPageContext } from "../utils/pageContext.js";
// Training Data's chats are AADML's shared chat, embedded (ADM-1419): its socket, sends, approval cards and
// "settled" are the chat store's, tested with it (src/stores/useChatStore.hitl.test.js: an approval is answered only
// by the person's own click). Here: what the PAGE gives that chat, and that the page itself sends nothing.
const AGENT = "00000000-0000-4000-8000-000000000002";
const chatStub = vi.hoisted(() => ({ setDraft: vi.fn(), props: null, emit: null }));
vi.mock("../../training-data/src/components/embeddedChat.js", async () => {
  const { h } = await import("vue");
  return { __esModule: true, default: {
    name: "EmbeddedChatStub",
    props: ["agentId", "pageContext", "limits", "allowAttachments", "startConversation", "placeholder", "label"],
    emits: ["started", "conversation", "empty", "settled"],
    setup(props, { expose, emit, slots }) {
      chatStub.props = props; chatStub.emit = emit;
      expose({ setDraft: chatStub.setDraft, newChat: vi.fn(), openConversation: vi.fn(), focus: vi.fn() });
      return () => h("div", { class: "ec-stub" }, slots.intro ? slots.intro() : []);
    },
  } };
});
vi.mock("../../training-data/src/api/workspace.js", () => ({ workspaceApi: { assistant: vi.fn() } }));
vi.mock("../../training-data/src/api/labelingWorkflows.js", () => ({ labelingWorkflows: { list: vi.fn(), save: vi.fn(), use: vi.fn() } }));
const wrappers = [];
const render = (component, props) => { const wrapper = mount(component, { props, global: { stubs: { UiDialog: { props: ["open"], template: "<div v-if=\"open\"><slot/></div>" } } } }); wrappers.push(wrapper); return wrapper; };
const button = (wrapper, text) => wrapper.findAll("button").find(b => b.text().trim() === text);
const settle = async () => { for (let i = 0; i < 5; i++) { await flushPromises(); await new Promise(r => setTimeout(r, 0)); } };
beforeEach(() => {
  vi.clearAllMocks(); chatStub.props = null; chatStub.emit = null;
  workspaceApi.assistant.mockResolvedValue({ agent_id: AGENT });
  labelingWorkflows.list.mockResolvedValue({ workflows: [] });
});
afterEach(() => wrappers.splice(0).forEach(w => w.unmount()));

test("chat opens without sending, suggestions only fill the composer, and the page context goes with a send", async () => {
  const context = "{\"project\":\"~901\",\"configuration\":{\"classes\":[{\"name\":\"helmet\"}]}}";
  const wrapper = render(AutoLabelAgent, { context }); await settle();
  expect(wrapper.find(".ec-stub").exists()).toBe(true);
  expect(chatStub.props.agentId).toBe(AGENT);
  expect(chatStub.props.pageContext).toEqual({ label: "Auto Label", text: context });
  expect(chatStub.setDraft).not.toHaveBeenCalled();
  await button(wrapper, "Save a reusable labeling workflow").trigger("click"); await settle();
  expect(chatStub.setDraft).toHaveBeenCalledWith("Save a reusable labeling workflow");
  expect(wrapper.get(".auto-agent-context").text()).toContain(context);
  // What the shared chat sends with that context: the page's data, labelled untrusted, then the person's words.
  const sent = withPageContext("Save a reusable labeling workflow", chatStub.props.pageContext);
  expect(sent).toContain(context);
  expect(sent).toContain("User request:\nSave a reusable labeling workflow");
});

test("the Training Assistant chat is the shared chat with no page context, and a settled turn is passed on", async () => {
  const wrapper = render(AssistantChat, { agentId: AGENT }); await settle();
  expect(chatStub.props.agentId).toBe(AGENT);
  expect(chatStub.props.pageContext).toBeNull();
  expect(chatStub.props.allowAttachments).toBe(true);
  chatStub.emit("settled"); await settle();
  expect(wrapper.emitted("settled")).toHaveLength(1);
});

const definition = { schema: 'aadml.labeling-workflow.v1', source: 'vision:fixture', where: '', classes: [{ name: 'helmet', color: '#123456', description: 'Protective headwear' }] };
test('workflow save persists current settings and applying requires confirmation without inference', async () => {
  const row = { id: 'workflow-1', name: 'Safety gear', definition, revision: 1 };
  labelingWorkflows.save.mockResolvedValue(row);
  labelingWorkflows.use.mockResolvedValue({ workflow: row, classes: [], started: false });
  const wrapper = render(LabelingWorkflow, { project: '~901', definition, canSave: true }); await flushPromises();
  await wrapper.get('input').setValue(row.name);
  await button(wrapper, 'Save current settings').trigger('click'); await flushPromises();
  expect(labelingWorkflows.save).toHaveBeenCalledWith('~901', row.name, definition, undefined);
  expect(wrapper.get('.workflow-state').text()).toContain('Saved · current configuration');
  await button(wrapper, 'Use this workflow').trigger('click');
  expect(labelingWorkflows.use).not.toHaveBeenCalled();
  await button(wrapper, 'Apply workflow').trigger('click'); await flushPromises();
  expect(labelingWorkflows.use).toHaveBeenCalledWith('~901', row);
  expect(wrapper.emitted('apply')[0][0].started).toBe(false);
});

test('a failed save never claims saved and a stale use does not emit configuration changes', async () => {
  labelingWorkflows.save.mockRejectedValue(new Error('Revision conflict'));
  const wrapper = render(LabelingWorkflow, { project: '~901', definition, canSave: true }); await flushPromises();
  await wrapper.get('input').setValue('New workflow'); await button(wrapper, 'Save current settings').trigger('click'); await flushPromises();
  expect(wrapper.get('.workflow-state').text()).toBe('Not saved');
  expect(wrapper.find('[role="alert"]').text()).toContain('Revision conflict');
  const row = { id: 'workflow-1', name: 'Safety gear', definition, revision: 1 };
  labelingWorkflows.list.mockResolvedValue({ workflows: [row] });
  labelingWorkflows.use.mockRejectedValue(new Error('Reload this workflow'));
  await button(wrapper, 'Refresh').trigger('click'); await flushPromises(); await wrapper.get('select').setValue(row.id);
  await button(wrapper, 'Use this workflow').trigger('click'); await button(wrapper, 'Apply workflow').trigger('click'); await flushPromises();
  expect(wrapper.emitted('apply')).toBeUndefined();
});
