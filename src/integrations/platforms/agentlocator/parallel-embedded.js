let extensionLoaded = false
let parallelEnabled = true
let task_info = []

const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch.apply(this, args);
  if (response.url.includes('SearchProspects')) {
    try {
      transmitTaskIdList(response.url)
    } catch (error) {
    }
  }
  return response
}

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.fetch = originalFetch
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) transmitTaskIdList(info)
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}
