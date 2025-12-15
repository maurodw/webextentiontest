let extensionLoaded = null
let parallelEnabled = true
let taskAssociations = []
let auth_info = null
let user_id = null
let currentProspectingRequest = null  // Store the current prospecting GraphQL request
let currentContactsPageRequest = null  // Store the current contacts page GraphQL request

// Override the setRequestHeader method to capture headers

// Override the open method and fetch
const originalXHR = window.XMLHttpRequest.prototype.open;
const originalSetRequestHeader = window.XMLHttpRequest.prototype.setRequestHeader;
const originalXHRSend = window.XMLHttpRequest.prototype.send;



window.XMLHttpRequest.prototype.open = function(method, url, async, user, password) {

  // Store the original onreadystatechange function if it exists
  const xhr = this;
  const originalOnReadyStateChange = xhr.onreadystatechange;

  // Override onreadystatechange
  xhr.onreadystatechange = function() {
    if (xhr.readyState === 4) {  // 4 means the request is done
      if (url && url.includes('api/tasks/v2/associations/hydrated')) transmitAssociations(xhr.responseText)
      if (url && url.includes('/api/users/v1/app/user') && !user_id) transmitUserInfo(xhr.responseText)

      // Check for GraphQL prospecting responses using global request info
      // Use setTimeout to avoid blocking HubSpot's fetch callbacks
      if (url && url.includes('/api/graphql') && url.includes('hs_static_app=prospecting-ui')) {
        const responseText = xhr.responseText
        const capturedProspectingRequest = currentProspectingRequest ? { ...currentProspectingRequest } : null
        setTimeout(() => {
          try {
            const data = JSON.parse(responseText);
            // Look for any GraphQL response with crmObjectsSearch
            if (data && Array.isArray(data)) {
              for (let i = 0; i < data.length; i++) {
                if (data[i] && data[i].data && data[i].data.crmObjectsSearch) {
                  const searchResult = data[i].data.crmObjectsSearch;

                  // Check if this is a TasksCrmSearchQuery by looking at the request body
                  let isTasksQuery = false;
                  if (capturedProspectingRequest?.body) {
                    try {
                      const body = JSON.parse(capturedProspectingRequest.body);
                      isTasksQuery = Array.isArray(body) && body.some(q =>
                        q.operationName === 'TasksCrmSearchQuery' ||
                        q.operationName === 'ListingLibCrmSearchQuery'
                      );
                    } catch (e) {
                      // Ignore parse errors
                    }
                  }

                  // Only process if this looks like a tasks query
                  if (isTasksQuery && searchResult.results) {
                    const requestOptions = {
                      method: capturedProspectingRequest?.method || 'POST',
                      body: capturedProspectingRequest?.body
                    };
                    // Store the request info in session storage for the API to use
                    const requestInfo = {
                      url,
                      options: requestOptions,
                      timestamp: Date.now(),
                      initialResults: searchResult.results?.length || 0,
                      hasMore: searchResult.hasMore,
                      total: searchResult.total,
                      offset: searchResult.offset || 0
                    }

                    try {
                      sessionStorage.setItem('trellus_hubspot_prospecting_request_v2', JSON.stringify(requestInfo))
                    } catch (e) {
                      // Ignore storage errors
                    }
                    break;
                  }
                }
              }
            }
          } catch (e) {
          }
        }, 0)
      }

      // Check for contacts page GraphQL responses (CrmObjectsSearchQuery for contacts)
      // Only update stored request while on the contacts list page - once we navigate to a contact record, keep using captured request
      // Use setTimeout to avoid blocking HubSpot's fetch callbacks
      const currentUrl = window.location.href
      const isOnContactsListPage = currentUrl.includes('/contacts/') && currentUrl.includes('/objects/0-1') && currentUrl.includes('/views/') && currentUrl.includes('/list')
      if (isOnContactsListPage && url && url.includes('/api/graphql/crm') && url.includes('hs_static_app=crm-index-ui')) {
        const responseText = xhr.responseText
        const capturedRequest = currentContactsPageRequest ? { ...currentContactsPageRequest } : null
        setTimeout(() => {
          try {
            const data = JSON.parse(responseText);
            // Look for crmObjectsSearch response
            if (data && data.data && data.data.crmObjectsSearch) {
              const searchResult = data.data.crmObjectsSearch;

              // Check if this is a contacts search query (objectTypeId: "0-1")
              // operationName may be top-level or embedded in the query string
              let isContactsQuery = false;
              if (capturedRequest?.body) {
                try {
                  const body = JSON.parse(capturedRequest.body);
                  isContactsQuery = body.variables && body.variables.objectTypeId === '0-1' &&
                    (body.operationName === 'CrmObjectsSearchQuery' ||
                     (body.query && body.query.includes('CrmObjectsSearchQuery')));
                } catch (e) {
                  // Ignore parse errors
                }
              }

              if (isContactsQuery && searchResult.results) {
                const requestOptions = {
                  method: capturedRequest?.method || 'POST',
                  body: capturedRequest?.body
                };
                // Store latest request info while on list page - overwrites previous to use current filters/search
                const requestInfo = {
                  url,
                  options: requestOptions,
                  timestamp: Date.now(),
                  initialResults: searchResult.results?.length || 0,
                  total: searchResult.total,
                  offset: searchResult.offset || 0
                }

                try {
                  sessionStorage.setItem('trellus_hubspot_contacts_page_request', JSON.stringify(requestInfo))
                } catch (e) {
                  // Ignore storage errors
                }
              }
            }
          } catch (e) {
          }
        }, 0)
      }
    }

    // Call the original onreadystatechange if it exists
    if (originalOnReadyStateChange) {
      originalOnReadyStateChange.apply(xhr, arguments);
    }
  };
  // Store prospecting request info globally
  if (url && url.includes('/api/graphql') && url.includes('hs_static_app=prospecting-ui')) {
    currentProspectingRequest = { url, method };
  }

  // Store contacts page request info globally - only while on contacts list page
  const currentUrlOpen = window.location.href
  const isOnContactsListPageOpen = currentUrlOpen.includes('/contacts/') && currentUrlOpen.includes('/objects/0-1') && currentUrlOpen.includes('/views/') && currentUrlOpen.includes('/list')
  if (isOnContactsListPageOpen && url && url.includes('/api/graphql/crm') && url.includes('hs_static_app=crm-index-ui')) {
    currentContactsPageRequest = { url, method };
  }

  // Call the original open method
  return originalXHR.apply(xhr, arguments);
};

// Override send to capture POST body
window.XMLHttpRequest.prototype.send = function(body) {
  // Store prospecting request body globally, but only for task search requests
  if (currentProspectingRequest && body) {
    try {
      const parsedBody = JSON.parse(body);
      // Only store if this is a task search GraphQL query
      if (Array.isArray(parsedBody)) {
        const hasTaskSearchQuery = parsedBody.some(query =>
          query.operationName && (
            query.operationName.includes('CrmSearchQuery') ||
            query.operationName.includes('TaskSearch') ||
            query.operationName === 'ListingLibCrmSearchQuery'
          )
        );
        if (hasTaskSearchQuery) {
          currentProspectingRequest.body = body;
        }
      }
    } catch (e) {
      // Ignore parsing errors
    }
  }

  // Store contacts page request body globally - only while on contacts list page
  const currentUrlSend = window.location.href
  const isOnContactsListPageSend = currentUrlSend.includes('/contacts/') && currentUrlSend.includes('/objects/0-1') && currentUrlSend.includes('/views/') && currentUrlSend.includes('/list')
  if (isOnContactsListPageSend && currentContactsPageRequest && body) {
    try {
      const parsedBody = JSON.parse(body);
      // Check if this is a contacts search GraphQL query (CrmObjectsSearchQuery for objectTypeId: "0-1")
      // operationName may be top-level or embedded in the query string
      const isContactsQuery = parsedBody.variables && parsedBody.variables.objectTypeId === '0-1' &&
        (parsedBody.operationName === 'CrmObjectsSearchQuery' ||
         (parsedBody.query && parsedBody.query.includes('CrmObjectsSearchQuery')));
      if (isContactsQuery) {
        currentContactsPageRequest.body = body;
      }
    } catch (e) {
      // Ignore parsing errors
    }
  }

  return originalXHRSend.apply(this, arguments);
};


// Override the setRequestHeader method to capture headers
XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
  originalSetRequestHeader.apply(this, arguments);  // Call the original method
  if (value && header === 'X-HubSpot-CSRF-hubspotapi' && (value !== auth_info)) transmitAuthInfo(value)
};



document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.XMLHttpRequest.prototype.open = originalXHR
  window.XMLHttpRequest.prototype.setRequestHeader = originalSetRequestHeader
  window.XMLHttpRequest.prototype.send = originalXHRSend
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of taskAssociations) transmitAssociations(info)
  if (user_id) {
    transmitUserInfo(user_id);
  }
  if (auth_info) {
    transmitAuthInfo(auth_info);
  }
  // lastProspectingTasks no longer needed - session storage handles this
})

function transmitAssociations(responseText) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    taskAssociations.push(responseText)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ASSOCIATIONS", { detail: responseText }))
}

function transmitUserInfo(responseText) {
  if (!parallelEnabled) return
  user_id = responseText
  if (!extensionLoaded) {
    return;
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_USER_INFO", { detail: responseText }))
}

function transmitAuthInfo(auth) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    auth_info = auth
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: auth }))
}

