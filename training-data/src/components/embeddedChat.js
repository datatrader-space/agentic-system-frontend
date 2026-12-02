// AADML's chat for Training Data's pages (ADM-1419), loaded only when a page with a chat opens: the chat itself, the
// icons it draws (bundled from AADML's source; a connector's logo from AADML's own /api/iconify) and its stylesheet.
import 'virtual:icon-subset';
import '../../../src/styles/embedded-chat.css';
import { useAadmlIconApi } from '../../../src/services/iconifyProvider.js';
import EmbeddedChat from '../../../src/components/chat/EmbeddedChat.vue';

useAadmlIconApi();

export default EmbeddedChat;
