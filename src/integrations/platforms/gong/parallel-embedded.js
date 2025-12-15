let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let foundWorkspaceId = null

const originalFetch = window.fetch;

window.fetch = async function(...args) {
  let response;
  try {
    response = await originalFetch.apply(this, args);
  } catch (error) {
    throw error;
  }

  if (!response || !response.url) {
    return response;
  }

  if (response.url.includes('ajax/assisted-selling/reminders')) {
    // Process asynchronously with timeout - don't block the response
    Promise.race([
      (async () => {
        try {
          const clonedResponse = response.clone();
          const responseBody = await clonedResponse.text();
          const requestBody = args[1]?.body;
          const requestHeaders = args[1]?.headers || {};

          // Parse and send in batches to avoid huge payloads blocking the page
          try {
            const parsedResponse = JSON.parse(responseBody);
            if (parsedResponse && parsedResponse.reminders && Array.isArray(parsedResponse.reminders)) {
              const allReminders = parsedResponse.reminders;
              const BATCH_SIZE = 50;
              const BATCH_DELAY = 100; // ms between batches
              const batchId = Date.now() + Math.random(); // Unique ID for this response
              const totalBatches = Math.ceil(allReminders.length / BATCH_SIZE);

              // Send in batches with metadata
              for (let i = 0; i < allReminders.length; i += BATCH_SIZE) {
                const batch = allReminders.slice(i, i + BATCH_SIZE);
                const batchResponse = { ...parsedResponse, reminders: batch };
                const batchIndex = Math.floor(i / BATCH_SIZE);

                transmitTaskIdList(JSON.stringify({
                  responseBody: JSON.stringify(batchResponse),
                  url: response.url,
                  requestBody,
                  requestHeaders,
                  batchId: batchId,
                  batchIndex: batchIndex,
                  totalBatches: totalBatches
                }));

                // Small delay between batches to not overwhelm the page
                if (i + BATCH_SIZE < allReminders.length) {
                  await new Promise(resolve => setTimeout(resolve, BATCH_DELAY));
                }
              }
              return;
            }
          } catch (parseError) {}

          // Fallback: transmit as-is if parsing fails
          transmitTaskIdList(JSON.stringify({responseBody, url: response.url, requestBody, requestHeaders}))
        } catch (error) {}
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 5000))
    ]).catch(() => {});
  }

  if (!foundWorkspaceId && response.url.includes('workspace-id')) {
    try {
      const urlParams = new URLSearchParams(new URL(response.url).search);
      const workspaceId = urlParams.get('workspace-id');
      if (workspaceId) transmitWorkspaceId(workspaceId)
    } catch (e) {}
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
  if (foundWorkspaceId) transmitWorkspaceId(foundWorkspaceId)
})

function transmitWorkspaceId(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    foundWorkspaceId = data
    return
  }
  foundWorkspaceId = data
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_WORKSPACE_ID", { detail: data }))
}

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}
