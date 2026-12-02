// The toast notifications' settings, the one copy: the AADML app and every page that embeds the AADML chat use them.
import { POSITION } from 'vue-toastification'

export const TOAST_OPTIONS = Object.freeze({
  position: POSITION.TOP_RIGHT,
  timeout: 4500,
  closeOnClick: true,
  pauseOnHover: true,
  hideProgressBar: false,
  newestOnTop: true,
})
