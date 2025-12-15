// Script injected into Aviso page to intercept API calls

let extensionLoaded = false
let parallelEnabled = true
let task_info = []

// Override XMLHttpRequest to intercept API calls
const originalXHROpen = XMLHttpRequest.prototype.open;
const originalXHRSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function(method, url, ...rest) {
  this._url = url;
  this._method = method;
  return originalXHROpen.apply(this, [method, url, ...rest]);
};

XMLHttpRequest.prototype.send = function(...args) {
  if (this._url && this._url.includes('/engmnt_srvc/tasks')) {
    // Skip metadata/count requests
    if (this._url.includes('?count=') || this._url.includes('&count=')) {
      return originalXHRSend.apply(this, args);
    }

    this.addEventListener('load', function() {
      // Process asynchronously with timeout - don't block the response
      Promise.race([
        (async () => {
          try {
            const responseBody = this.responseText;

            // Check if response contains actual task data (not just metadata)
            const jsonData = JSON.parse(responseBody);
            if (jsonData && jsonData.data && Array.isArray(jsonData.data)) {
              transmitTaskIdList(JSON.stringify({
                responseBody,
                url: this._url,
                method: this._method
              }))
            }
          } catch (error) {
            // Silently fail our processing - don't interfere with the original XHR
          }
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 5000))
      ]).catch(() => {});
    });
  }
  // Original XHR proceeds normally - all errors/events go to the frontend
  return originalXHRSend.apply(this, args);
};

// Override fetch to intercept API calls
const originalFetch = window.fetch;
window.fetch = async function(...args) {
  // Call original fetch - any errors (network, etc.) will propagate naturally to the frontend
  const response = await originalFetch.apply(this, args);

  // Intercept tasks endpoint
  if (response.url.includes('/engmnt_srvc/tasks')) {
    // Skip metadata/count requests
    if (response.url.includes('?count=') || response.url.includes('&count=')) {
      return response;
    }

    // Process asynchronously with timeout - don't block the response
    Promise.race([
      (async () => {
        try {
          // Clone the response so we don't consume the original - frontend gets untouched response
          const clonedResponse = response.clone();
          const responseBody = await clonedResponse.text();

          // Check if response contains actual task data (not just metadata)
          const jsonData = JSON.parse(responseBody);
          if (jsonData && jsonData.data && Array.isArray(jsonData.data)) {
            transmitTaskIdList(JSON.stringify({
              responseBody,
              url: response.url,
              args
            }))
          }
        } catch (error) {
          // Silently fail our processing - don't interfere with the original fetch
        }
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 5000))
    ]).catch(() => {});
  }

  // Return original response - frontend receives it exactly as-is with all errors/statuses
  return response;
};

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.fetch = originalFetch
  XMLHttpRequest.prototype.open = originalXHROpen
  XMLHttpRequest.prototype.send = originalXHRSend
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) {
    transmitTaskIdList(info)
  }
  task_info = []
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return

  if (!extensionLoaded) {
    task_info.push(data)
    return
  }

  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}
