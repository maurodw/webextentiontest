let extensionLoaded = null
let parallelEnabled = true
let taskIds = []
let bulkTaskInfo = []
let taskInfo = []
let priorTokens = new Set()
let lastToken = null
let lastBearer = null
let dispositionMap = null
let purposeMap = null
let userId = null
let server = _getServerFromSessionStorage()

const SHA256_CALL_UPDATE = "0cefedcbd61b0bbcbeda64085395fa905836bee2a400b47dc4f9eb7c20bf7ca6"
const SHA256_CALL_DISPOSITIONS = "fd9bde9fd803e64d3d9cb2ac382e2df316a4998ee620f8613ea315cc1af82a9c"
const SHA256_CALL_PURPOSE = "e5bd9e8f00ceff7de539edd815a00cfc202091c137f0e1007e1fb73eb696c795"
const SHA256_ORG_USER_INFO = "c90e11724d002eb1cfeaf04c47aa226783fe1b8f7ae58c13f25b355796160124"
const SHA256_GET_TASKS = "5a7d612c9919324738cd0b6345b613ce889a90522b12e813aba7aec653ff39a9"
const SHA256_VOICEMAIL_SETTINGS = "7035bd7d184249b06e0344e20be6eac5162ce4f86905c40c0611caf874cf8733"
const SHA256_FETCH_PROSPECTS = "88842f02f2e841d75a47e25b60825ffc23a93c709d262b19be07af49f25e27de"
const SHA256_TWILIO_QUERY = "957e2942741a076611502835f90dbe40651914474ba4f51f47c60b5963f8cbe1"
const SHA256_CREATE_CALL = "656dca93454a020bf1fdee341abb15aac0e9ecd810f764e2e6a9962cf58f063a"
const SHA256_USER_INFO = "3478d742e56a938e62e98309669a25ab7205cf96754b477df68ae881026e6f45"
const SHA256_REP_NUMBER = "cfe09a41c53ad764833f29b1e31ea65485eb38dfbad18667af673f85c782fa2a"
const SHA256_ACQUIRE_PHONE = "d3eb76df088f53ae1aa2023af86c753c1aac2529e208b412d4f3172b612deb2a"
const SHA256_UPDATE_PHONE_NUMBER = "d33a88f954d2df109315639894a31f44aa577ef45d9ab9678027fb4d118b832e"
const SHA256_RECORDING_ALLOWED = "be0804d22c3ca4c6a25477b7c57834428eea6a99b8991ac063e60490147bddf8"
const SHA256_UPDATE_CALL_LOG = "25d8695512e078ec2c1a005280a2332504fbe5d48e2984030a7c20dc77ea02db"
const SHA256_UPDATE_CALL_RECORD = "02a35955dfb30af9aeb9cf0945e45dc5621518a4e358233ddedf5f94389ac659"
const SHA256_CALL_STATE = "a8fb804e88a4cb1c7a3b713d6ed4a8223b184ef0fb75ed89d0149da386c86e7f"
const SHA256_ENSURE_RECORDING = "1bd0f8a0f50d2727235261a8d86b43258e134af3cb28ce632dbf8e844a4fb0a4"
const SHA256_SKIP_STEP = "9c325f9daccf53bd9c58967ef67ef4f740311f720e7911b05f1abb2c31a5243b"
const SHA256_DROP_VM = "4a513c1d556143363eb27208b799f621d93a2c79125c7aa03a90a21e135c870f"
const SHA256_FINISH_SEQUENCE = "3fb1b20db5271a743b2a66fbf478600769d446b92b074bbeb730829623d35bec"
const SHA256_TASK_IDS = "e8789f55d2b3785d9edafaba21576489cab8d24c189b97756a870521b8c6561b"
const SHA256_GET_CALL_PARTICIPANTS = "7a75d3fd9f3dc3d35561b8b52a3dfb688fed1e6e18b7e0286c0089377e7589b6"
const SHA256_TOGGLE_HOLD = "5cd4658a8f5b2d01b959ac0b11d02535b96ce971c7bce23966e80c3248ab9f5c"
const SHA256_START_TRANSFER = "5ce6d3fe8e5666868ad4abb1a85527de72116854452ba13c2438c87a393ff030"
const SHA256_COMPLETE_TRANSFER = "a303da7c4ac3c436db29f68e991bd4f595c6367f6d0f23aef202cd186d8a8d6c"
const SHA256_CANCEL_TRANSFER = "899658c2a5233ee91332e10725c8b3d4bff892c671575c9b64f86ec49d336367"
const SHA256_PROSPECTS_LIST_GET_PROSPECTS = "955c87a37c85f612fd2164fe2c85064cb21db54d6bcf619abda1b03a3e501187"
const SHA256_SEARCH_TASKS = "897faf224af24c551cda225cd63c2bedb16a1cb0b4ce129510acd737099b4a87"

let pending_hash_updates = {}
let pending_graphql = {}

const SHA256_TYPES = Object.freeze({
  CALL_UPDATE: 'CALL_UPDATE',
  CALL_DISPOSITIONS: 'CALL_DISPOSITIONS',
  CALL_PURPOSE: 'CALL_PURPOSE',
  ORG_USER_INFO: 'ORG_USER_INFO',
  GET_TASKS: 'GET_TASKS',
  VOICEMAIL_SETTINGS: 'VOICEMAIL_SETTINGS',
  FETCH_PROSPECTS: 'FETCH_PROSPECTS',
  TWILIO_QUERY: 'TWILIO_QUERY',
  CREATE_CALL: 'CREATE_CALL',
  USER_INFO: 'USER_INFO',
  REP_NUMBER: 'REP_NUMBER',
  ACQUIRE_PHONE: 'ACQUIRE_PHONE',
  // UPDATE_PHONE_NUMBER: 'UPDATE_PHONE_NUMBER',
  // RECORDING_ALLOWED: 'RECORDING_ALLOWED',
  UPDATE_CALL_LOG: 'UPDATE_CALL_LOG',
  UPDATE_CALL_RECORD: 'UPDATE_CALL_RECORD',
  CALL_STATE: 'CALL_STATE',
  // ENSURE_RECORDING: 'ENSURE_RECORDING',
  SKIP_STEP: 'SKIP_STEP',
  DROP_VM: 'DROP_VM',
  FINISH_SEQUENCE: 'FINISH_SEQUENCE',
  TASK_IDS: 'TASK_IDS',
  SEARCH_TASKS: 'SEARCH_TASKS',
  // GET_CALL_PARTICIPANTS: 'GET_CALL_PARTICIPANTS',
  // TOGGLE_HOLD: 'TOGGLE_HOLD',
  // START_TRANSFER: 'START_TRANSFER',
  // COMPLETE_TRANSFER: 'COMPLETE_TRANSFER',
  // CANCEL_TRANSFER: 'CANCEL_TRANSFER',
  PROSPECTS_LIST_GET_PROSPECTS: 'PROSPECTS_LIST_GET_PROSPECTS',
})

const GRAPHQL_ONLY_DISPOSITIONS = "f7cf0e7b35cd2532c67d3bbd8a126b134738e10eda9ee519afbc36492e33c39f"
const GRAPHQL_ONLY_TASK_FLOW_ = "612648c69a66646baaf96387821d61124fd5f7def1a44b8de3529cfea3c97157"
const GRAPHQL_ONLY_METHOD = {
  [SHA256_TYPES.CALL_DISPOSITIONS]: [GRAPHQL_ONLY_DISPOSITIONS],
  [SHA256_TYPES.CALL_PURPOSE]: [SHA256_CALL_PURPOSE],
  [SHA256_TYPES.GET_TASKS]: [GRAPHQL_ONLY_TASK_FLOW_],
  [SHA256_TYPES.SEARCH_TASKS]: [SHA256_SEARCH_TASKS],
}

const SHA256_TYPES_TO_OPERATION_NAME = {
  [SHA256_TYPES.CALL_UPDATE]: 'CommonVoice_CreateCallRecordNew',
  [SHA256_TYPES.CALL_DISPOSITIONS]: 'CommonVoice_GetCallDispositions',
  [SHA256_TYPES.CALL_PURPOSE]: 'SharedPickers_CallPurposeAutocomplete_Options',
  [SHA256_TYPES.GET_TASKS]: 'TaskFlow_GetTasks',
  [SHA256_TYPES.VOICEMAIL_SETTINGS]: 'UserSettings_VoiceSettings',
  [SHA256_TYPES.FETCH_PROSPECTS]: 'VoiceDialer_FetchCall',
  [SHA256_TYPES.TWILIO_QUERY]: 'GetTwilioCredentialWithIceServers',
  [SHA256_TYPES.CREATE_CALL]: 'CreateCall',
  [SHA256_TYPES.ORG_USER_INFO]: 'Extensibility_GetOrgAndUserInfo',
  [SHA256_TYPES.USER_INFO]: 'OutreachUserUtils_GetUserInfo',
  [SHA256_TYPES.REP_NUMBER]: 'VoiceCommon_GetUserPhones',
  [SHA256_TYPES.ACQUIRE_PHONE]: 'VoiceDialer_AcquireLocalPhone',
  // [SHA256_TYPES.UPDATE_PHONE_NUMBER]: 'CommonVoice_UpdatePhoneNumber',
  // [SHA256_TYPES.RECORDING_ALLOWED]: 'VoiceCommon_IsRecordingAllowed',
  [SHA256_TYPES.UPDATE_CALL_LOG]: 'CommonVoice_UpdateCallLog',
  [SHA256_TYPES.UPDATE_CALL_RECORD]: 'CommonVoice_UpdateCallRecord',
  [SHA256_TYPES.CALL_STATE]: 'GetVoiceCallState',
  // [SHA256_TYPES.ENSURE_RECORDING]: 'ToggleRecordingV1',
  [SHA256_TYPES.SKIP_STEP]: 'BulkActionModal_SkipStep',
  [SHA256_TYPES.DROP_VM]: 'DropVoicemailV1',
  [SHA256_TYPES.FINISH_SEQUENCE]: 'TaskFlow_FinishSequenceForProspect',
  [SHA256_TYPES.TASK_IDS]: 'TaskFlow_GetTaskIds',
  [SHA256_TYPES.SEARCH_TASKS]: 'TasksList_SearchTasks',
  // [SHA256_TYPES.GET_CALL_PARTICIPANTS]: 'GetCallParticipantsV1',
  // [SHA256_TYPES.TOGGLE_HOLD]: 'ToggleHoldWithParticipantSidV1',
  // [SHA256_TYPES.START_TRANSFER]: 'StartTransferV1',
  // [SHA256_TYPES.COMPLETE_TRANSFER]: 'CompleteTransferV1',
  // [SHA256_TYPES.CANCEL_TRANSFER]: 'CancelTransferV1',
  [SHA256_TYPES.PROSPECTS_LIST_GET_PROSPECTS]: 'ProspectsList_GetProspects',
}

const SHA256_TRANSMITTED = []

const SHA256_TYPES_TO_VALUES = {
  [SHA256_TYPES.CALL_UPDATE]: [SHA256_CALL_UPDATE],
  [SHA256_TYPES.CALL_DISPOSITIONS]: [SHA256_CALL_DISPOSITIONS],
  [SHA256_TYPES.CALL_PURPOSE]: [SHA256_CALL_PURPOSE],
  [SHA256_TYPES.ORG_USER_INFO]: [SHA256_ORG_USER_INFO],
  [SHA256_TYPES.GET_TASKS]: [SHA256_GET_TASKS],
  [SHA256_TYPES.VOICEMAIL_SETTINGS]: [SHA256_VOICEMAIL_SETTINGS],
  [SHA256_TYPES.FETCH_PROSPECTS]: [SHA256_FETCH_PROSPECTS],
  [SHA256_TYPES.TWILIO_QUERY]: [SHA256_TWILIO_QUERY],
  [SHA256_TYPES.CREATE_CALL]: [SHA256_CREATE_CALL],
  [SHA256_TYPES.USER_INFO]: [SHA256_USER_INFO],
  [SHA256_TYPES.REP_NUMBER]: [SHA256_REP_NUMBER],
  [SHA256_TYPES.ACQUIRE_PHONE]: [SHA256_ACQUIRE_PHONE],
  // [SHA256_TYPES.UPDATE_PHONE_NUMBER]: [SHA256_UPDATE_PHONE_NUMBER],
  // [SHA256_TYPES.RECORDING_ALLOWED]: [SHA256_RECORDING_ALLOWED],
  [SHA256_TYPES.UPDATE_CALL_LOG]: [SHA256_UPDATE_CALL_LOG],
  [SHA256_TYPES.UPDATE_CALL_RECORD]: [SHA256_UPDATE_CALL_RECORD],
  [SHA256_TYPES.CALL_STATE]: [SHA256_CALL_STATE],
  // [SHA256_TYPES.ENSURE_RECORDING]: [SHA256_ENSURE_RECORDING],
  [SHA256_TYPES.SKIP_STEP]: [SHA256_SKIP_STEP],
  [SHA256_TYPES.DROP_VM]: [SHA256_DROP_VM],
  [SHA256_TYPES.FINISH_SEQUENCE]: [SHA256_FINISH_SEQUENCE],
  [SHA256_TYPES.TASK_IDS]: [SHA256_TASK_IDS],
  [SHA256_TYPES.SEARCH_TASKS]: [SHA256_SEARCH_TASKS],
  // [SHA256_TYPES.GET_CALL_PARTICIPANTS]: [SHA256_GET_CALL_PARTICIPANTS],
  // [SHA256_TYPES.TOGGLE_HOLD]: SHA256_TOGGLE_HOLD,
  // [SHA256_TYPES.START_TRANSFER]: SHA256_START_TRANSFER,
  // [SHA256_TYPES.COMPLETE_TRANSFER]: SHA256_COMPLETE_TRANSFER,
  // [SHA256_TYPES.CANCEL_TRANSFER]: SHA256_CANCEL_TRANSFER,
  [SHA256_TYPES.PROSPECTS_LIST_GET_PROSPECTS]: [SHA256_PROSPECTS_LIST_GET_PROSPECTS],
}

function _getServerFromSessionStorage() {
  try {
    for (const key in sessionStorage) {
      if (key.startsWith("oidc.user:")) {
        const access_info = JSON.parse(sessionStorage[key])
        if (access_info && access_info['profile'] && access_info['profile']['bento']) return access_info['profile']['bento']
        return null
      }
    }
  } catch (e) { }
  return null
}

function _extractBearer(authInfo) {
  if (!authInfo) return null
  try {
    const split = authInfo.split(' ')
    return split.length === 2 ? split[1] : null
  } catch (error) {
    return null
  }
}

const originalFetch = window.fetch;
window.fetch = async function(...args) {
  try {
    const response = await originalFetch.apply(this, args);
    // get the bearer token if null
    if (response && response.url && response.url.includes('outreach') &&
      args &&
      args[1] &&
      args[1].headers &&
      args[1].headers['authorization'] &&
      lastBearer !== args[1].headers['authorization']
    ) {
      const bearer = _extractBearer(args[1].headers['authorization'])
      if (bearer && !priorTokens.has(bearer)) { transmitHeaderInfo(bearer) }
    }

    if (!server &&
      response &&
      response.url &&
      response.url.includes('app') &&
      response.url.includes('outreach')) {
      // url is off the form app2.outreach.io - extract the app2 part
      // remove any https:// or http://
      const split = response.url.split('//')
      if (split.length === 2) {
        const app = split[1].split('.')[0]
        transmitSeverInfo(app)
      }
    }

  if (args && args[1] && args[1].body &&
    response.url && response.url.includes('graphql')) {
    try {
      const is_url_match = Object.values(SHA256_TYPES_TO_OPERATION_NAME).find((url) => response.url.includes(url))
      const ends_with_graphql = !is_url_match && args[1].body.includes('operationName')
      if (is_url_match || ends_with_graphql) {
        const body = JSON.parse(args[1].body)
        const sha_match = body ? body['operationName'] : null
        if (sha_match && Object.values(SHA256_TYPES_TO_OPERATION_NAME).includes(sha_match) && !SHA256_TRANSMITTED.includes(sha_match)) {
          const matching_type = Object.keys(SHA256_TYPES_TO_OPERATION_NAME).find((key) => SHA256_TYPES_TO_OPERATION_NAME[key] === sha_match)
          const current_sha_256 = is_url_match ? SHA256_TYPES_TO_VALUES[matching_type] : GRAPHQL_ONLY_METHOD[matching_type]
          const matching_hash = body && body['extensions'] && body['extensions']['persistedQuery'] ? body['extensions']['persistedQuery']['sha256Hash'] : null
          // check if the hash has already been transmitted
          if (matching_hash && (!current_sha_256 || !current_sha_256.includes(matching_hash))) {
            SHA256_TRANSMITTED.push(sha_match)
            transmitHashUpdate(matching_type, matching_hash, ends_with_graphql)
          }
        }
      }
    } catch (e) {
    }
  }

  if (
    response.url && (response.url.includes('TaskFlow_GetTaskIds') ||
      response.url.includes('TasksList_SearchTasks') ||
      response.url.includes('graphql') ||
      response.url.includes('TaskFlow_GetTasks') ||
      response.url.includes('TaskFlow_GetTask') ||
      response.url.includes('id.outreach.io') ||
      (!dispositionMap && response.url.includes('CommonVoice_GetCallDispositions')) ||
      (!purposeMap && response.url.includes('SharedPickers_CallPurposeAutocomplete_Options')) ||
      (userId === null && response.url.includes('CommonVoice_GetUser'))
  )) {
    try {
      const clonedResponse = response.clone();
      const responseBody = await clonedResponse.text();
      if (response.url.includes('GetTaskIds') || response.url.includes('SearchTasks')) transmitTaskIdList(responseBody)
      else if (response.url.includes('GetTasks')) transmitBulkTaskInfoUp(responseBody)
      else if (response.url.includes('GetTask')) transmitTaskInfoUp(responseBody)
      else if (response.url.includes('id.outreach.io')) _processIdCallback(responseBody)
      else if (response.url.includes('CommonVoice_GetCallDispositions')) _processDisposition(responseBody)
      else if (response.url.includes('SharedPickers_CallPurposeAutocomplete_Options')) _processPurpose(responseBody)
      else if (response.url.includes('CommonVoice_GetUser')) _processUserInfo(responseBody)
      else if (response.url.includes('graphql')) potentiallyTransmitGraphQl(responseBody)
    } catch (error) {}
    }
    return response;
  } catch (error) {
    throw error; // Re-throw the error to maintain original behavior
  }
}

function transmitHashUpdate(url, hash, ends_with_graphql ) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    if (ends_with_graphql) pending_graphql[url] = hash
    else pending_hash_updates[url] = hash; return
  }
  if (ends_with_graphql) delete pending_graphql[url]
  else delete pending_hash_updates[url]
  let dict_map = ends_with_graphql ? GRAPHQL_ONLY_METHOD : SHA256_TYPES_TO_VALUES
  dict_map[url] = [...(dict_map[url] || []), hash]
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_HASH_UPDATE", { detail: { url, hash, ends_with_graphql } }))
}

function transmitSeverInfo(value) {
  if (!parallelEnabled) return
  if (!value) return
  server = value
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_SERVER_INFO", { detail: server }))
}

function _processUserInfo(responseBody) {
  if (!parallelEnabled || userId !== null) return
  try {
    const json_info = JSON.parse(responseBody)
    if (!json_info || !json_info['data'] || !json_info['data']['currentUser']) return
    const userInfo = json_info['data']['currentUser']['id']
    if (userInfo !== null) {
      userId = userInfo
      transmitUserInfo()
    }
  } catch (e) {
  }
}

function transmitUserInfo() {
  if (!parallelEnabled) return
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_USER_INFO", { detail: userId }))
}

function _processPurpose(responseBody) {
  if (!parallelEnabled || purposeMap) return
  try {
    const json_info = JSON.parse(responseBody)
    if (!json_info || !json_info.data || !json_info.data['callPurposeCollection'] || !json_info.data['callPurposeCollection']['collection']) return
    const collection = json_info.data['callPurposeCollection']['collection']
    if (!collection || collection.length === 0) return
    purposeMap = Object.fromEntries((collection || []).map((v) => [v['name'], v]))
    transmitPurposeMap()
  } catch (e) {}
}

function transmitPurposeMap() {
  if (!parallelEnabled) return
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_PURPOSE_MAP", { detail: JSON.stringify(purposeMap) }))
}

function _processDisposition(responseBody) {
  if (!parallelEnabled || dispositionMap) return
  try {
    const json_info =  JSON.parse(responseBody)
    if (!json_info || !json_info.data || !json_info.data['callDispositionCollection'] || !json_info.data['callDispositionCollection']['collection']) return
    const collection = json_info.data['callDispositionCollection']['collection']
    if (!collection || collection.length === 0) return
    dispositionMap = Object.fromEntries((collection || []).map((v) => [v['name'], v]))
    transmitDispositionMap()
  } catch (e) {}
}

function transmitDispositionMap() {
  if (!parallelEnabled) return
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_DISPOSITION_MAP", { detail: JSON.stringify(dispositionMap) }))
}

function _processIdCallback(response) {
  try {
    const json = JSON.parse(response)
    if (json && json['access_token']) { transmitHeaderInfo(json['access_token']) }
  } catch (e) {}
}

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.fetch = originalFetch
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true
  if (server) transmitSeverInfo(server)
  if (lastToken) transmitHeaderInfo(lastToken)
  if (taskIds.length > 0) taskIds.forEach((data) => transmitTaskIdList(data))
  if (bulkTaskInfo.length > 0) bulkTaskInfo.forEach((data) => transmitBulkTaskInfoUp(data))
  if (taskInfo.length > 0) taskInfo.forEach((data) => transmitTaskInfoUp(data))
  if (userId !== null) transmitUserInfo()
  if (dispositionMap) transmitDispositionMap()
  if (Object.keys(pending_hash_updates).length > 0) {
    for (const key in pending_hash_updates) {
      if (!pending_hash_updates[key]) continue
      transmitHashUpdate(key, pending_hash_updates[key], false)
    }
  }
  if (Object.keys(pending_graphql).length > 0) {
    for (const key in pending_graphql) {
      if (!pending_graphql[key]) continue
      transmitHashUpdate(key, pending_graphql[key], true)
    }
  }
})

function graphQLIsTaskList(json) { return json['data'] && (json['data']['taskCollection'] || json['data']['taskCollectionV2']) }
function graphQLIsTaskInfo(json) { return json['data'] && json['data']['task'] && json['data']['task'] }
function graphQLIsBulkTaskInfo(json) { return json['data'] && json['data']['tasksById'] }

function potentiallyTransmitGraphQl(responseBody) {
  if (!parallelEnabled) return
  try {
    const json_info = JSON.parse(responseBody)
    if (!json_info) return
    if (graphQLIsTaskList(json_info)) transmitTaskIdList(responseBody)
    else if (graphQLIsTaskInfo(json_info)) transmitTaskInfoUp(responseBody)
    else if (graphQLIsBulkTaskInfo(json_info)) transmitBulkTaskInfoUp(responseBody)
  } catch (e) {}
}

function transmitTaskIdList(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    taskIds.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_ID_LIST", { detail: data }))
}

function transmitTaskInfoUp(data) {
  if (!parallelEnabled) return
  taskInfo.push(data)
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_TASK_INFO", { detail: data }))
}

function transmitBulkTaskInfoUp(data) {
  if (!parallelEnabled) return
  if (!extensionLoaded) {
    bulkTaskInfo.push(data)
    return
  }
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_BULK_TASK_INFO", { detail: data }))
}

function transmitHeaderInfo(token) {
  if (!parallelEnabled) return
  if (!token) return
  lastToken = token
  lastBearer = `Bearer ${token}`
  priorTokens.add(token)
  if (!extensionLoaded) return
  document.dispatchEvent(new CustomEvent("PARALLEL_EMBEDDED_TO_PARENT_AUTH_INFO", { detail: {token: token} }))
}
