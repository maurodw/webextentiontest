let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let auth_info = []
// Save original methods
const originalOpen = XMLHttpRequest.prototype.open;
const originalSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
  this._requestURL = url;  // Capture it early
  // get the query params from the url
  return originalOpen.apply(this, arguments);
};

XMLHttpRequest.prototype.send = function(body) {
  if (this._requestURL && this._requestURL.includes('aura') && this._requestURL.includes('runReport')) {
    transmitTaskIdList(JSON.stringify({payload: body, url: this._requestURL, type: 'REPORT'}))
  }
  if (this._requestURL && this._requestURL.includes('aura') && this._requestURL.includes('postListRecordsByName')) {
    // Extract object type from URL - format is typically /lightning/r/{ObjectType}/list
    let type = 'CONTACT' // default
    const currentUrl = window.location.href
    const listMatch = currentUrl.match(/\/lightning\/[or]\/([^/]+)\/list/)
    if (listMatch && listMatch[1]) {
      type = listMatch[1].toUpperCase()
    }
    transmitTaskIdList(JSON.stringify({payload: body, url: this._requestURL, type: type}))
  }
  if (this._requestURL && this._requestURL.includes('aura') && this._requestURL.includes('PipelineInspectorRecordsView')) {
    const pipelineType = window.location.href.includes('Opportunity') ? 'OPPORTUNITY' : 'PIPELINE'
    transmitTaskIdList(JSON.stringify({payload: body, url: this._requestURL, type: pipelineType}))
  }
  if (this._requestURL && this._requestURL.includes('aura') && this._requestURL.includes('preloadActions')) {
    transmitAuthInfo(JSON.stringify({payload: body, url: this._requestURL}))
  }
  return originalSend.apply(this, arguments);
};

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  XMLHttpRequest.prototype.open = originalOpen
  XMLHttpRequest.prototype.send = originalSend
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) transmitTaskIdList(info)
  for (const info of auth_info) transmitAuthInfo(info)
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitAuthInfo(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    auth_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: data }))
}
