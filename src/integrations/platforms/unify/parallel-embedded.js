let extensionInfo = null
let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let cached_bearer_token = null

// Intercept fetch requests
const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch.apply(this, args);
  // Capture Bearer token from any unify API request
  if (response.url.includes('app-api.unifygtm.com') && args[1] && args[1].headers) {
    const auth = args[1].headers.authorization || args[1].headers.Authorization
    if (auth && auth.startsWith('Bearer ') && auth !== cached_bearer_token) {
      cached_bearer_token = auth
      transmitBearerToken(auth)
    }
  }

  if (response.url.includes('app-api.unifygtm.com/secure/tasks')) {
    try {
      // Just transmit the request params, not the response
      const requestDetails = {
        url: args[0],
        body: args[1] && args[1].body ? JSON.parse(args[1].body) : null
      }
      transmitTaskParams(JSON.stringify(requestDetails))
    } catch (error) {
    }
  }
  return response
}

// Intercept XMLHttpRequest
const originalXHR = window.XMLHttpRequest.prototype.open;
const originalSetRequestHeader = window.XMLHttpRequest.prototype.setRequestHeader;
const originalXHRSend = window.XMLHttpRequest.prototype.send;

window.XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
  const xhr = this;
  const originalOnReadyStateChange = xhr.onreadystatechange;

  xhr.onreadystatechange = function() {
    if (xhr.readyState === 4) {
      if (url && url.includes('app-api.unifygtm.com/secure/tasks')) {
        try {
          // Just transmit the request params for XHR
          const requestDetails = {
            url: url,
            body: xhr._requestBody ? JSON.parse(xhr._requestBody) : null
          }
          transmitTaskParams(JSON.stringify(requestDetails))
        } catch (error) {
        }
      }
    }

    if (originalOnReadyStateChange) {
      originalOnReadyStateChange.apply(xhr, arguments);
    }
  };

  return originalXHR.apply(xhr, arguments);
};

// Capture request headers
window.XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
  if (!this._requestHeaders) this._requestHeaders = {};
  this._requestHeaders[header] = value;

  // Capture Bearer token from XHR headers
  if (header.toLowerCase() === 'authorization' && value.startsWith('Bearer ') && value !== cached_bearer_token) {
    cached_bearer_token = value
    transmitBearerToken(value)
  }

  return originalSetRequestHeader.apply(this, arguments);
};

// Capture request body
window.XMLHttpRequest.prototype.send = function(body) {
  this._requestBody = body;
  return originalXHRSend.apply(this, arguments);
};

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.fetch = originalFetch
  window.XMLHttpRequest.prototype.open = originalXHR
  window.XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader
  window.XMLHttpRequest.prototype.send = originalXHRSend
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) transmitTaskParams(info)
  if (cached_bearer_token) transmitBearerToken(cached_bearer_token)
})

function transmitTaskParams(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_PARAMS", { detail: data }))
}

function transmitBearerToken(token) {
  if (!parallelEnabled) return
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_BEARER_TOKEN", { detail: token }))
}
