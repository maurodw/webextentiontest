let extensionLoaded = false
let parallelEnabled = true
let task_info = []

function getUserIdFromLocalStorage() {
  try {
    const userIdKey = localStorage.getItem('apc_user_id');
    if (userIdKey) return userIdKey;

    const userTokenStr = localStorage.getItem('gist.web.userToken');
    if (userTokenStr) {
      const userToken = JSON.parse(userTokenStr);
      if (userToken.value) return userToken.value;
    }
  } catch (e) {
    return null;
  }
  return null;
}

const userId = getUserIdFromLocalStorage();
if (userId) {
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_USER_INFO", {
    detail: JSON.stringify({ type: 'USER_INFO', userId })
  }));
}

const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch.apply(this, args);
  const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;

  if (url && url.includes('/api/v1/')) {
    const requestHeaders = args[1]?.headers || {};

    try {
      const payload = JSON.stringify({
        type: 'AUTH_HEADERS',
        requestHeaders
      });
      transmitTaskIdList(payload);
    } catch (error) {
    }

    if (url.includes('graphql/')) {
      let searchType = null;
      if (url.includes('ContactsSearch')) {
        searchType = 'CONTACT';
      } else if (url.includes('LeadsSearchQuery')) {
        searchType = 'LEAD';
      }

      if (searchType) {
        try {
          const clonedResponse = response.clone();
          const responseBody = await clonedResponse.text();
          const requestBody = args[1]?.body;
          const payload = JSON.stringify({
            url,
            responseBody,
            requestBody,
            requestHeaders,
            type: searchType
          });
          transmitTaskIdList(payload);
        } catch (error) {
        }
      }
    }
  }
  return response;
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
