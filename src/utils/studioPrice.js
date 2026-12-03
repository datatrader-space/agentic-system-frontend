// How the Studio says money and a model in its menus (UX pass, 2026-10-28).
// Cents, with a third digit only when it says something: $0.039, $0.09, $1.20. `{ up: true }` for a most, a cap or a
// hold ("at most", "never more than", "up to"): the hold is kept to 6-8 decimals, so a maximum of $0.8801 rounded to the
// nearest cent ($0.88) would promise less than it can charge; it is rounded UP at the digits shown ($0.89).
export function usd(value, { up = false } = {}) {
  const n = Number(value || 0)
  const digits = n >= 0.1 ? 2 : 3
  // toFixed(6) first: 0.07 * 100 is 7.000000000000001 in binary, which a plain ceil would make 8.
  const shown = up ? Math.ceil(Number((n * 10 ** digits).toFixed(6))) / 10 ** digits : n
  return `$${shown >= 0.1 ? shown.toFixed(2) : shown.toFixed(3).replace(/0$/, '')}`
}

// A price in words, as the price card, the bottom bar and the job card all say it (one wording, ADM-1170). The person
// pays what the render costs and never more than the most shown (owner, 2026-11-11: the industry's rule), so "at most"
// is a promise: an exact price is just the price, an estimate is "About $x, at most $y".
export function priceAmount(price) {
  if (!price) return ''
  if (price.status === 'unknown') return 'No published price'
  const most = price.most != null ? Number(price.most) : null
  if (most != null && most > Number(price.estimate)) return `About ${usd(price.estimate)}, at most ${usd(most, { up: true })}`
  return price.status === 'exact' ? usd(price.estimate) : `About ${usd(price.estimate)}`
}

// The rule, said once wherever a price is: what it costs, never more than the most shown, nothing for a failure.
export function priceRule(most) {
  return `You pay what it costs, never more than ${usd(most, { up: true })}. A failed render costs nothing.`
}

// One line per model in a menu: its name, the connection it runs on, and its price when known.
export function routeOptionLabel(route) {
  return [route?.name || route?.model, route?.connection || 'AADML', route?.price_label].filter(Boolean).join(' · ')
}
