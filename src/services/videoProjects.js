// The person's Video Studio projects (GET /video/projects/), read page by page (ADM-1444 B3: the list used to stop at
// 100 with no way to the rest). Each page is { projects, page, page_size, has_more }, most recently edited first; `q`
// searches the titles of every project on the server, so a search never misses one that is not loaded yet.
import api from './api'

export const PROJECTS_PAGE_SIZE = 50

/** One page: { projects, page, hasMore }. `params`: scope, folder, trash, q (as the list takes them). Throws on error. */
export async function projectsPage(params = {}, page = 1, pageSize = PROJECTS_PAGE_SIZE) {
  const { data } = await api.get('/video/projects/', { params: { ...params, page, page_size: pageSize } })
  return { projects: (data && data.projects) || [], page: (data && data.page) || page, hasMore: !!(data && data.has_more) }
}

/** Every page, for a menu that lists them all (a picker's <select>): follows `has_more` to the end, nothing cut. */
export async function allProjects(params = {}) {
  const out = []
  for (let page = 1; ; page++) {
    const res = await projectsPage(params, page, 100)
    out.push(...res.projects)
    if (!res.hasMore || !res.projects.length) return out
  }
}
