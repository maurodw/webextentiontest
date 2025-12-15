let extensionInfo = null
let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let bootstrapped_info = []

const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch.apply(this, args);
  if (
      response.url.includes('tasks') ||
      response.url.includes('additional_bootstrapped_data')
  ) {
    try {
      const clonedResponse = response.clone();
      const responseBody = await clonedResponse.text();
      if (response.url.includes('tasks')) transmitTaskIdList(JSON.stringify({responseBody, url: response.url, args}))
      if (response.url.includes('additional_bootstrapped_data')) transmitBootstrappedData(responseBody)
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
    for (const info of bootstrapped_info) transmitBootstrappedData(info)
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitBootstrappedData(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    bootstrapped_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_BOOTSTRAPPED_DATA", { detail: data }))
}
