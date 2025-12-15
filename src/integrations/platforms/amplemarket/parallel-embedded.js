// https://app.amplemarket.com/dashboard/tasks/data?user_emails[]=ajinkya%40trellus.ai&filter_automatic_linkedin=true&main_tab=due&sub_tab=total&page=1

let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let auth_info = null
let lastFetchParams = null

// Override the setRequestHeader method to capture headers
const originalXHR = window.XMLHttpRequest.prototype.open;
const originalSetRequestHeader = window.XMLHttpRequest.prototype.setRequestHeader;

window.XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
  // Store the original onreadystatechange function if it exists
  const xhr = this;
  const originalOnReadyStateChange = xhr.onreadystatechange;

  // Override onreadystatechange
  xhr.onreadystatechange = function() {
    if (xhr.readyState === 4) {  // 4 means the request is done
      if (url && url.includes('tasks/data')) {
        // Normalize URL like the original code - if it's relative, add dashboard prefix
        let normalizedUrl
        if (url.startsWith('http')) {
          // Already a full URL
          normalizedUrl = url
        } else if (url.startsWith('/dashboard/')) {
          // Already has /dashboard/ prefix
          normalizedUrl = `https://app.amplemarket.com${url}`
        } else {
          // Relative URL like 'tasks/data?...' - add /dashboard/ prefix
          normalizedUrl = `https://app.amplemarket.com/dashboard/${url}`
        }
        
        const params = _extractQueryParams(normalizedUrl)
        
        transmitTaskIdList({
          url: normalizedUrl, 
          response: xhr.responseText,
          timestamp: Date.now(),
          params: params
        })
      }
    }

    // Call the original onreadystatechange if it exists
    if (originalOnReadyStateChange) {
      originalOnReadyStateChange.apply(xhr, arguments);
    }
  };
  
  // Call the original open method
  return originalXHR.apply(xhr, arguments);
};

// This will store all headers for the current request
const headers = {};

// Override the setRequestHeader method to capture headers
XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
  headers[header] = value;  // Store the header
  originalSetRequestHeader.apply(this, arguments);  // Call the original method
  if (value && header === 'X-CSRF-Token' && (value !== auth_info)) transmitAuthInfo(value)
};

function _extractQueryParams(url) {
  try {
    const urlObj = new URL(url)
    const params = {}
    for (const [key, value] of urlObj.searchParams.entries()) {
      params[key] = value
    }
    return params
  } catch (e) {
    return {}
  }
}

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.XMLHttpRequest.prototype.open = originalXHR
  window.XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) transmitTaskIdList(info)
  if (auth_info) transmitAuthInfo(auth_info)
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  
  // Update last fetch params to enable pagination continuity
  if (data.params) {
    lastFetchParams = data.params
  }
  
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitAuthInfo(auth) {
  if (!parallelEnabled) return
  auth_info = auth
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: auth }))
}



