
let lastToken = null
let parallelEnabled = true
let extensionLoaded = false

if ((window.location.href.includes('my.openphone.com') || window.location.href.includes('my.quo.com')) && !window.location.href.includes('my.openphone.com/login') && !window.location.href.includes('my.openphone.com/auth') && !window.location.href.includes('my.quo.com/login') && !window.location.href.includes('my.quo.com/auth')) {
  intercept();
}

function intercept() {
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    try {
      const response = await originalFetch.apply(this, args);
      // get the bearer token if null
      if (response && response.url && (response.url.includes('openphone') || response.url.includes('quo')) &&
        args &&
        args[1] &&
        args[1].headers &&
        args[1].headers['authorization'] &&
        lastToken !== args[1].headers['authorization']
      ) {
        const bearer = args[1].headers['authorization']
        if (bearer && lastToken !== bearer) {
          transmitHeaderInfo(bearer)
        }
      }
    } catch (error) {
      console.error('Fetch error:', error);
      throw error; // Re-throw the error to maintain original behavior
    }
  }
  const originalSetRequestHeader = window.XMLHttpRequest.prototype.setRequestHeader;
  // This will store all headers for the current request
  const headers = {};

// Override the setRequestHeader method to capture headers
  XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
    headers[header] = value;  // Store the header
    originalSetRequestHeader.apply(this, arguments);  // Call the original method
    if (value && header === 'Authorization' && !lastToken) transmitHeaderInfo(value)
  };

  document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
    parallelEnabled = false
    window.fetch = originalFetch
    window.XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader
  })

  document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
    extensionLoaded = true
    if (lastToken) transmitHeaderInfo(lastToken)
  })

  function transmitHeaderInfo(token) {
    lastToken = token
    if (!parallelEnabled) return
    if (!token) return
    if (!extensionLoaded) return
    document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: {token: token} }))
  }
}
