let extensionLoaded = null
let parallelEnabled = true
let peopleIds = []
let accountIds = []
let taskIds = []

const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch.apply(this, args);
  if (
    response.url.includes('api.salesloft.com/v2/people?ids') ||
    response.url.includes('api.salesloft.com/v2/accounts?ids') ||
    response.url.includes('api.salesloft.com/v2/tasks')) {
    try {
      const clonedResponse = response.clone();
      const responseBody = await clonedResponse.text();
      if (response.url.includes('api.salesloft.com/v2/people?ids')) transmitPeopleIdList(responseBody)
      if (response.url.includes('api.salesloft.com/v2/accounts?ids')) transmitAccountIdList(responseBody)
      if (response.url.includes('api.salesloft.com/v2/tasks') && !response.url.includes('&utm=nks')) transmitTaskIdList({url: response.url, data: responseBody})
    } catch (error) {
    }
  }
  return response
};

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.fetch = originalFetch
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  if (peopleIds.length > 0) peopleIds.forEach((data) => transmitPeopleIdList(data))
  if (taskIds.length > 0) taskIds.forEach((data) => transmitTaskIdList(data))
  if (accountIds.length > 0) accountIds.forEach((data) => transmitAccountIdList(data))
})

function transmitAccountIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    accountIds.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_ACCOUNT_ID_LIST", { detail: data }))
}

function transmitPeopleIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    peopleIds.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_PEOPLE_ID_LIST", { detail: data }))
}

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    taskIds.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: JSON.stringify(data) }))
}
