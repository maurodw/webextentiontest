let extensionLoadedV2 = false
let parallelEnabledV2 = true
let contact_info_v2 = []
let opportunity_info_v2 = []

// Intercept XMLHttpRequest using prototype interception
const originalOpenV2 = window.XMLHttpRequest.prototype.open;
const originalSendV2 = window.XMLHttpRequest.prototype.send;
const originalSetRequestHeaderV2 = window.XMLHttpRequest.prototype.setRequestHeader;

window.XMLHttpRequest.prototype.open = function(method, url, ...args) {
  this._url = url;
  this._headers = {};
  return originalOpenV2.apply(this, [method, url, ...args]);
};

window.XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
  if (this._headers) {
    this._headers[header.toLowerCase()] = value;
  }
  return originalSetRequestHeaderV2.apply(this, [header, value]);
};

window.XMLHttpRequest.prototype.send = function(body) {
  if (this._url && this._url.includes('/contacts/search')) {
    try {
      transmitTaskIdListV2(JSON.stringify({
        requestBody: body,
        headers: this._headers || {},
        type: 'contacts'
      }));
    } catch (error) {}
  }
  
  if (this._url && this._url.includes('/opportunities/search')) {
    try {
      transmitOpportunityListV2(JSON.stringify({
        requestBody: body,
        headers: this._headers || {},
        type: 'opportunities'
      }));
    } catch (error) {}
  }
  
  return originalSendV2.apply(this, [body]);
};

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabledV2 = false
  window.XMLHttpRequest.prototype.open = originalOpenV2
  window.XMLHttpRequest.prototype.send = originalSendV2
  window.XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeaderV2
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoadedV2 = true
  for (const info of contact_info_v2) transmitTaskIdListV2(info)
  for (const info of opportunity_info_v2) transmitOpportunityListV2(info)
})

function transmitTaskIdListV2(data) {
  if (!parallelEnabledV2) {
    return
  }
  if (!extensionLoadedV2) {
    contact_info_v2.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitOpportunityListV2(data) {
  if (!parallelEnabledV2) {
    return
  }
  if (!extensionLoadedV2) {
    opportunity_info_v2.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_OPPORTUNITY_LIST", { detail: data }))
}
