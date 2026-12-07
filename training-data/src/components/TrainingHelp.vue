<script setup>
// Training Data's Help (ADM-1437): the shared GuideHelp page with this product's guides (section "training-data" of the
// docs backend), its topics and words. "#help" is the home, "#help/<guide>" a guide, "#help/<guide>/<heading>" a heading.
import {
  Cctv, ChartNoAxesCombined, Cpu, CreditCard, FolderOpen, GitBranch, ListOrdered, Network, Rocket, ScanLine, Server,
  ServerCog, Sparkles, Upload, Users, Workflow, Wrench,
} from 'lucide-vue-next';
import GuideHelp from '@/components/help/GuideHelp.vue';
import { apiFetch } from '../api/client.js';

const emit = defineEmits(['navigate']);

// How each topic looks on the home page.
const CATEGORIES = {
  'Get started': { icon: Rocket, blurb: 'What Training Data does, and your first model from start to finish.' },
  'Step by step, each kind': { icon: ListOrdered, blurb: 'Each kind of model from upload to a trained model, with what its data looks like.' },
  'Projects': { icon: FolderOpen, blurb: 'Pick the right kind of project, create it and keep it organised.' },
  'Add data': { icon: Upload, blurb: 'Photos, video, audio, text, tables and labelled datasets, from files, apps or a phone.' },
  'Label data': { icon: ScanLine, blurb: 'Label photos, recordings and text by hand or with AI, and review the work.' },
  'Datasets and versions': { icon: GitBranch, blurb: 'Freeze your labelled data into versions a model trains on.' },
  'Your machines': { icon: Server, blurb: 'Connect your own computer so AADML trains and runs models on it.' },
  'Train models': { icon: Cpu, blurb: 'Train each kind of model, follow the run and judge the result.' },
  'Models': { icon: Network, blurb: 'Your trained models, open models and ready-to-use models.' },
  'Serve and deploy': { icon: ServerCog, blurb: 'Run a model on a machine and call it from your app.' },
  'Cameras and streams': { icon: Cctv, blurb: 'Connect a camera, start a live stream and watch the detections.' },
  'Workflows': { icon: Workflow, blurb: 'Act on what a camera sees: alerts, counts, records and more.' },
  'Events and analytics': { icon: ChartNoAxesCombined, blurb: 'What your apps and cameras sent, and how your models did.' },
  'Agent': { icon: Sparkles, blurb: 'Ask the Training assistant to do the work for you.' },
  'Workspace and team': { icon: Users, blurb: 'Members and roles, notifications, the Trash and the Audit log.' },
  'Costs': { icon: CreditCard, blurb: 'What is charged, and where you see it.' },
  'Troubleshooting': { icon: Wrench, blurb: 'What a message means and what to do about it.' },
};
const getJson = path => apiFetch(path);
</script>

<template>
  <GuideHelp
    section="training-data" prefix="help" app-path="/dashboard/training-data/" :get-json="getJson" :categories="CATEGORIES"
    eyebrow="TRAINING DATA · HELP" heading="How can we help?"
    lead="Guides for every part of Training Data, from your first project to models that watch a live camera."
    search-placeholder="Search guides, e.g. “connect a camera” or “train on my machine”"
    ask-text="The Agent knows your projects and can do the work with you, with your own role in each project."
    ask-label="Ask the Agent" data-test="training-help" @ask="emit('navigate', 'agent')"
  />
</template>
