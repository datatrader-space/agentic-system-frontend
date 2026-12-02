// What an app OUTSIDE the AADML app needs to draw the AADML chat (ADM-1419: the Training Data page's embedded chat):
// the chat store (Pinia), the toast notifications it says things with, and <router-link>, which the chat's cards use
// for links to AADML pages. That app has no router of its own, so a link is a plain link to the AADML page.
import { createPinia } from 'pinia'
import { h } from 'vue'
import Toast from 'vue-toastification'
import 'vue-toastification/dist/index.css'
import { TOAST_OPTIONS } from '../config/toastOptions'

const hrefOf = (to) => (typeof to === 'string' ? to : (to && (to.path || to.fullPath)) || '#')

const PlainRouterLink = {
  name: 'RouterLink',
  props: { to: { type: [String, Object], required: true } },
  setup(props, { slots, attrs }) {
    return () => h('a', { ...attrs, href: hrefOf(props.to) }, slots.default?.())
  },
}

/** Install on an app that has no AADML router or store of its own. */
export function installEmbeddedChat(app) {
  app.use(createPinia())
  app.use(Toast, TOAST_OPTIONS)
  app.component('RouterLink', PlainRouterLink)
  return app
}
