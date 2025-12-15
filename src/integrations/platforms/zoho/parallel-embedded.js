// https://crm.zoho.com/crm/v2.2/Tasks/bulk?cvid=6660034000000331292&page=1&per_page=20&fields=%24upcoming_activity%2C%24approval_state%2C%24stop_processing%2C%24in_merge%2C%24review%2C%24approval%2C%24approved%2C%24currency_symbol%2C%24editable%2CPipeline%2CLayout%2CLocked__s%2CSubject%2CDue_Date%2CPriority%2COwner%2CWho_Id%2CWhat_Id%2COwner&approved=both&formatted_currency=true&home_converted_currency=true&kanban_view=true

let extensionLoaded = false
let parallelEnabled = true
let task_info = []
let auth_info = null

// Store original methods
const originalOpen = XMLHttpRequest.prototype.open
const originalSend = XMLHttpRequest.prototype.send
const originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader

// Use a WeakMap to store request data
const requestData = new WeakMap()

// Define the auth headers we want to capture
const ZOHO_AUTH_HEADERS = [
    'x-client-subversion',
    'x-crm-org',
    'x-crm-ref-id',
    'x-my-normurl',
    'x-requested-with',
    'x-static-version',
    'x-zcsrf-token'
]

// Safely wrap the open method
XMLHttpRequest.prototype.open = function(...args) {
    const [method, url] = args
    try {
        // Store request data
        // Mark as task request if it's any Tasks endpoint
        requestData.set(this, {
            method,
            url,
            headers: {},
            isTaskRequest: url.includes('/Tasks/')
        })
    } catch (error) {}

    // Always call original
    return originalOpen.apply(this, args)
}

// Safely wrap the setRequestHeader method
XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
    try {
        const data = requestData.get(this)
        if (data) {
            data.headers[header.toLowerCase()] = value
            requestData.set(this, data)
        }

        // Check for auth headers and transmit them
        const headerLower = header.toLowerCase()
        if (ZOHO_AUTH_HEADERS.includes(headerLower) && value) {
            transmitAuthInfo({ [headerLower]: value })
        }
    } catch (error) {}

    // Always call original
    return originalSetRequestHeader.apply(this, arguments)
}

// Helper function to determine object type from URL
function getObjectTypeFromUrl(url) {
    try {
        // Match patterns like /crm/v2.2/{ObjectType}/bulk
        // This catches standard objects (Leads, Contacts) and custom objects (Client_Leads, Orders__c)
        const match = url.match(/\/crm\/v[\d.]+\/([^\/\?]+)\/bulk/)
        if (match && match[1]) {
            const objectType = match[1]
            // Exclude Tasks - they should be handled separately
            if (objectType === 'Tasks') return null
            return objectType // Returns: Leads, Contacts, Accounts, Client_Leads, Orders__c, etc.
        }
        return null
    } catch (e) {
        return null
    }
}

// Safely wrap the send method
XMLHttpRequest.prototype.send = function(body) {
    try {
        const data = requestData.get(this)

        // Check for object bulk requests (Leads, Contacts, Accounts, etc.)
        const objectType = getObjectTypeFromUrl(data?.url)
        if (objectType && data?.url.includes('/bulk')) {
            // Quick shallow copy of request data
            const requestInfo = {
                url: data.url,
                method: data.method,
                headers: { ...data.headers },
                objectType: objectType
            }

            // Handle body data with minimal processing
            if (body) {
                if (typeof body === 'string') {
                    try { requestInfo.payload = JSON.parse(body)
                    } catch (e) { requestInfo.payload = body }
                } else if (body instanceof FormData) {
                    const formDataObj = {}
                    for (let pair of body.entries()) { formDataObj[pair[0]] = pair[1] }
                    requestInfo.payload = formDataObj
                } else { requestInfo.payload = body }
            }

            // Non-blocking transmission
            setTimeout(() => {
                transmitTaskIdList(JSON.stringify(requestInfo))
            }, 0)
        }
        // Also handle Tasks requests (original behavior)
        else if (data && data.isTaskRequest) {
            // Quick shallow copy of request data
            const requestInfo = {
                url: data.url,
                method: data.method,
                headers: { ...data.headers }
            }

            // Handle body data with minimal processing
            if (body) {
                if (typeof body === 'string') {
                    try { requestInfo.payload = JSON.parse(body)
                    } catch (e) { requestInfo.payload = body }
                } else if (body instanceof FormData) {
                    const formDataObj = {}
                    for (let pair of body.entries()) { formDataObj[pair[0]] = pair[1] }
                    requestInfo.payload = formDataObj
                } else { requestInfo.payload = body }
            }

            // Non-blocking transmission
            setTimeout(() => {
                transmitTaskIdList(JSON.stringify(requestInfo))
            }, 0)
        }
    } catch (error) { }
    // Always call original
    return originalSend.apply(this, arguments)
}

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  for (const info of task_info) transmitTaskIdList(info)
  if (auth_info) transmitAuthInfo(auth_info, true)
})

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    task_info.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitAuthInfo(authData, force = false) {
  if (!parallelEnabled) return
  const hasChanged = Object.keys(authData).some(key => !auth_info || auth_info[key] !== authData[key] )
  if (!hasChanged && !force) { return }
  // Store auth info for later transmission if extension not loaded
  if (!extensionLoaded) {
    auth_info = { ...auth_info, ...authData }
    return
  }
  // Merge with existing auth info
  auth_info = { ...auth_info, ...authData }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: JSON.stringify(auth_info) }))
}

