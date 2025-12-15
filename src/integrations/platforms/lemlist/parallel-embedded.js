// Lemlist WebSocket interceptor for SockJS-based communication
// This script runs in the page context to intercept WebSocket messages

// ============================================================================
// State Management
// ============================================================================

const originalWebSocket = window.WebSocket
let activeWebSocket = null
let extensionLoaded = false
let parallelEnabled = true

// Campaign buffer
let campaignsBuffer = {}
let seenContactIds = new Set()

// Salesforce ID mapping
// Maps Lemlist contact ID to Salesforce contact/lead ID
let contactIdToSalesforceId = {}

// HubSpot ID mapping
// Maps Lemlist contact ID to HubSpot contact ID
let contactIdToHubspotId = {}

// Full contact info cache
// Maps Lemlist contact ID to full contact details (title, linkedinUrl, etc.)
let contactIdToContactInfo = {}

// Extracted metadata from WebSocket messages
let extractedTeamId = null
let extractedVersion = null
let extractedUserId = null
let lastOpportunitiesParams = null
let currentViewType = null // Track what type of view we're fetching: 'TASKS' or 'LEADS'

// Map subscription params to contacts received
// Key is stringified filter params (without metadata like commitHash)
let paramsToContacts = {} // Stores opportunities/tasks
let leadsCache = [] // Stores leads from lead list view separately
let leadsCampaignId = null // Track which campaign the leadsCache belongs to
let currentSubscriptionKey = null

// Message ID counter for DDP protocol
let messageIdCounter = 0

// Pending notes queue for retry on WebSocket reconnection
let pendingNotes = []

// Track opportunities method call IDs
let opportunitiesMethodIds = new Set()

// Track which contacts we've already requested to avoid duplicate requests
let requestedContactIds = new Set()

// Track enrichment state for opportunities subscriptions
let enrichmentPending = false
let enrichmentSubscriptionId = null
let opportunitiesSubscriptionId = null

// ============================================================================
// WebSocket Interception
// ============================================================================

window.WebSocket = function(url, protocols) {
  const ws = new originalWebSocket(url, protocols)

  if (url.includes('lemlist.com/sockjs')) {
    activeWebSocket = ws
    interceptWebSocketMessages(ws)

    // Process pending notes when WebSocket opens
    ws.addEventListener('open', () => {
      // Small delay to ensure connection is fully established
      setTimeout(() => {
        if (typeof processPendingNotes === 'function') {
          processPendingNotes()
        }
      }, 1000)
    })
  }

  return ws
}

function interceptWebSocketMessages(ws) {
  interceptSentMessages(ws)
  interceptReceivedMessages(ws)
}

// ============================================================================
// Outgoing Message Interception
// ============================================================================

function interceptSentMessages(ws) {
  const originalSend = ws.send.bind(ws)

  ws.send = function(data) {
    try {
      if (typeof data === 'string' && data.startsWith('[')) {
        const messages = JSON.parse(data)
        messages.forEach(extractMetadataFromMessage)
      }
    } catch (e) {
      // Silently ignore parsing errors for outgoing messages
      // These are just for metadata extraction and not critical
    }

    return originalSend(data)
  }
}

function extractMetadataFromMessage(msgStr) {
  try {
    const msg = JSON.parse(msgStr)

    // Extract teamId, version, and userId from message metadata
    if (msg.params && Array.isArray(msg.params) && msg.params[0]) {
      const metadata = msg.params[0]

      if (metadata.teamId && !extractedTeamId) {
        extractedTeamId = metadata.teamId
      }

      if ((metadata.version || metadata.commitHash) && !extractedVersion) {
        extractedVersion = metadata.version || metadata.commitHash
      }

      if (metadata.userId && !extractedUserId) {
        extractedUserId = metadata.userId
      }
    }

    // Track opportunities method calls (lemlist uses methods, not subscriptions now)
    if (msg.msg === 'method' && msg.method === 'opportunities' && msg.params?.[1]) {
      lastOpportunitiesParams = {
        metadata: msg.params[0],
        filters: msg.params[1]
      }

      // Track this method ID so we can handle the result
      opportunitiesMethodIds.add(msg.id)

      // Create normalized cache key
      const normalizedFilters = {
        ...msg.params[1],
        options: {
          ...msg.params[1].options,
          sort: undefined // Remove sort from cache key
        }
      }

      currentSubscriptionKey = JSON.stringify(normalizedFilters)

      // Initialize cache for this subscription if needed
      if (!paramsToContacts[currentSubscriptionKey]) {
        paramsToContacts[currentSubscriptionKey] = []
      }
    }

    // Track leads method calls (for lead list view)
    if (msg.msg === 'method' && msg.method === 'leads' && msg.params?.[1]) {
      lastOpportunitiesParams = {
        metadata: msg.params[0],
        filters: msg.params[1]
      }

      // Track this method ID so we can handle the result
      opportunitiesMethodIds.add(msg.id)
    }

    // Capture opportunities subscription parameters for pagination (old behavior)
    if (msg.msg === 'sub' && msg.name === 'opportunities' && msg.params?.[1]) {
      lastOpportunitiesParams = {
        metadata: msg.params[0],
        filters: msg.params[1]
      }

      // Track this subscription ID for enrichment flow
      opportunitiesSubscriptionId = msg.id

      // Create normalized cache key (remove sort since it doesn't affect which contacts, just order)
      const normalizedFilters = {
        ...msg.params[1],
        options: {
          ...msg.params[1].options,
          sort: undefined // Remove sort from cache key
        }
      }

      // Set current subscription key so opportunities get cached
      currentSubscriptionKey = JSON.stringify(normalizedFilters)

      // Initialize cache for this subscription if needed
      if (!paramsToContacts[currentSubscriptionKey]) {
        paramsToContacts[currentSubscriptionKey] = []
      }
    }
  } catch (e) {
    // Not parseable, ignore
  }
}

// ============================================================================
// Incoming Message Interception
// ============================================================================

function interceptReceivedMessages(ws) {
  ws.addEventListener('message', function(event) {
    try {
      const data = event.data
      if (!data || typeof data !== 'string') return

      // SockJS sends messages as array strings, e.g., 'a["message"]'
      if (data.startsWith('a[')) {
        const messagesStr = data.slice(2, -1) // Remove 'a[' and ']'
        const messages = JSON.parse(`[${messagesStr}]`)
        messages.forEach(processReceivedMessage)
      }
    } catch (e) {
      console.error('[LEMLIST WS] Error parsing message:', e)
    }
  })
}

function processReceivedMessage(message) {
  try {
    const parsedMessage = JSON.parse(message)

    // Process DDP messages for specific collections
    if (parsedMessage.collection === 'opportunities' && parsedMessage.msg === 'added') {
      handleContactUpdate(parsedMessage)
    }

    if (parsedMessage.collection === 'campaigns' && parsedMessage.msg === 'added') {
      handleCampaignUpdate(parsedMessage)
    }

    // Process contacts collection for Salesforce ID extraction
    if (parsedMessage.collection === 'contacts' && parsedMessage.msg === 'added') {
      handleContactAdded(parsedMessage)
    }

    // Process DDP method results that contain contact details with Salesforce info
    if (parsedMessage.msg === 'result' && parsedMessage.result && typeof parsedMessage.result === 'object') {
      // Check if this is a result for an opportunities method call
      if (opportunitiesMethodIds.has(parsedMessage.id)) {
        handleOpportunitiesMethodResult(parsedMessage.result)
        opportunitiesMethodIds.delete(parsedMessage.id)
      } else if (parsedMessage.result.leads && Array.isArray(parsedMessage.result.leads) && parsedMessage.result.leads.length > 0) {
        // This is a leads result (from lead list view) - result.leads is the array
        handleLeadsMethodResult(parsedMessage.result.leads)
      } else if (Array.isArray(parsedMessage.result) && parsedMessage.result.length > 0 && parsedMessage.result[0]._id?.startsWith('lea_')) {
        // Fallback: check if result itself is an array of leads
        handleLeadsMethodResult(parsedMessage.result)
      } else {
        handleContactResult(parsedMessage.result)
      }
    }

    // Log subscription ready message
    if (parsedMessage.msg === 'ready') {
      handleSubscriptionReady(parsedMessage)
    }
  } catch (e) {
    // Not a JSON message, ignore
  }
}

// ============================================================================
// Contact and Campaign Handlers
// ============================================================================

function handleContactUpdate(message) {
  if (!message.fields) {
    return
  }
  if (seenContactIds.has(message.id)) {
    return
  }

  seenContactIds.add(message.id)

  const fields = message.fields

  // Extract Salesforce ID from custom fields if available
  // Lemlist can sync with Salesforce and store the SF ID in custom fields
  let salesforceId = null
  if (fields.leadCustomFields) {
    // Common field names for Salesforce ID in Lemlist
    salesforceId = fields.leadCustomFields.salesforceId ||
                   fields.leadCustomFields.salesforce_id ||
                   fields.leadCustomFields.sfdc_id ||
                   fields.leadCustomFields.SFDC_ID ||
                   fields.leadCustomFields.Id
  }

  // Check if we have a cached Salesforce ID for this contact
  if (!salesforceId && fields.contactId && contactIdToSalesforceId[fields.contactId]) {
    salesforceId = contactIdToSalesforceId[fields.contactId]
  }

  // Extract HubSpot ID from custom fields if available
  let hubspotId = null
  if (fields.leadCustomFields) {
    hubspotId = fields.leadCustomFields.hubspotId ||
                fields.leadCustomFields.hubspot_id ||
                fields.leadCustomFields.hs_object_id ||
                fields.leadCustomFields.hubspot_contact_id ||
                fields.leadCustomFields.HubSpot_ID
  }

  // Check if we have a cached HubSpot ID for this contact
  if (!hubspotId && fields.contactId && contactIdToHubspotId[fields.contactId]) {
    hubspotId = contactIdToHubspotId[fields.contactId]
  }

  // Build formatted task from opportunity fields
  // Handle both campaign-based and manual opportunities
  const isManual = fields.manual === true
  const campaignId = fields.campaignId || (isManual ? `manual_${message.id}` : null)
  const campaignName = isManual ? fields.title : null

  const task = {
    opportunityId: message.id,
    contactId: fields.contactId,
    leadId: fields.leadId,
    campaignId: campaignId,
    campaignName: campaignName,
    taskId: fields.taskId,
    name: `${fields.leadFirstName || ''} ${fields.leadLastName || ''}`.trim(),
    firstName: fields.leadFirstName,
    lastName: fields.leadLastName,
    email: fields.leadEmail,
    phone: fields.leadPhone,
    companyName: fields.leadCompanyName,
    isDue: fields.isDue,
    status: fields.status,
    type: fields.type,
    salesforceId: salesforceId,
    hubspotId: hubspotId,
    customFields: fields.leadCustomFields,
    isManual: isManual
  }

  // Store in params cache only (don't transmit automatically)
  if (currentSubscriptionKey) {
    if (!paramsToContacts[currentSubscriptionKey]) {
      paramsToContacts[currentSubscriptionKey] = []
    }
    paramsToContacts[currentSubscriptionKey].push(task)
  }
}

function handleCampaignUpdate(message) {
  if (!message.fields) return

  const campaign = {
    id: message.id,
    name: message.fields.name,
    state: message.fields.state
  }

  campaignsBuffer[message.id] = campaign

  // Transmit campaigns immediately since there are fewer of them
  if (extensionLoaded && parallelEnabled) {
    transmitCampaigns()
  }
}

function handleLeadsMethodResult(result) {
  if (!result || !Array.isArray(result)) return

  // Get campaign ID from first lead to track which campaign this cache belongs to
  if (result.length > 0 && result[0].campaignId) {
    // If campaign changed, clear the cache
    if (leadsCampaignId && leadsCampaignId !== result[0].campaignId) {
      leadsCache = []
    }
    leadsCampaignId = result[0].campaignId
  }

  // Process each lead in the result
  result.forEach((lead) => {
    const alreadySeen = seenContactIds.has(lead._id)
    if (!alreadySeen) {
      seenContactIds.add(lead._id)
    }

    // Build task from lead structure
    const task = {
      opportunityId: lead._id,
      contactId: lead.contactId,
      leadId: lead._id,
      campaignId: lead.campaignId,
      campaignName: null,
      taskId: lead._id,
      name: `${lead.variables?.firstName || ''} ${lead.variables?.lastName || ''}`.trim(),
      firstName: lead.variables?.firstName,
      lastName: lead.variables?.lastName,
      email: lead.variables?.email || lead.calculated?.email,
      phone: lead.variables?.phone,
      companyName: lead.variables?.companyName,
      title: lead.variables?.jobTitle,
      isDue: false,
      status: lead.state,
      type: 'lead',
      salesforceId: null,
      customFields: lead.variables,
      isManual: false
    }

    // Store in leadsCache separately from opportunities
    if (alreadySeen) {
      const existingIndex = leadsCache.findIndex(c => c.opportunityId === lead._id)
      if (existingIndex >= 0) {
        leadsCache[existingIndex] = task
      } else {
        leadsCache.push(task)
      }
    } else {
      leadsCache.push(task)
    }
  })

  // After processing all leads, transmit them from leadsCache
  if (leadsCache.length > 0) {
    transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
      contacts: leadsCache,
      viewType: 'LEADS',
      timestamp: Date.now()
    })
  }
}

function handleOpportunitiesMethodResult(result) {
  if (!result || !Array.isArray(result)) {
    return
  }

  // Process each opportunity in the result
  result.forEach((opportunity, index) => {
    const alreadySeen = seenContactIds.has(opportunity._id)
    if (!alreadySeen) {
      seenContactIds.add(opportunity._id)
    }

    // Extract Salesforce ID if available (check both new and old structure)
    let salesforceId = null
    // New structure: opportunity.contact.fields.customFields
    if (opportunity.contact?.fields?.customFields) {
      salesforceId = opportunity.contact.fields.customFields.salesforceId ||
                     opportunity.contact.fields.customFields.salesforce_id ||
                     opportunity.contact.fields.customFields.sfdc_id ||
                     opportunity.contact.fields.customFields.SFDC_ID ||
                     opportunity.contact.fields.customFields.Id
    }
    // Old structure: opportunity.lead.customFields
    if (!salesforceId && opportunity.lead?.customFields) {
      salesforceId = opportunity.lead.customFields.salesforceId ||
                     opportunity.lead.customFields.salesforce_id ||
                     opportunity.lead.customFields.sfdc_id ||
                     opportunity.lead.customFields.SFDC_ID ||
                     opportunity.lead.customFields.Id
    }

    // Extract HubSpot ID if available (check both new and old structure)
    let hubspotId = null
    // New structure: opportunity.contact.fields.customFields
    if (opportunity.contact?.fields?.customFields) {
      hubspotId = opportunity.contact.fields.customFields.hubspotId ||
                  opportunity.contact.fields.customFields.hubspot_id ||
                  opportunity.contact.fields.customFields.hs_object_id ||
                  opportunity.contact.fields.customFields.hubspot_contact_id ||
                  opportunity.contact.fields.customFields.HubSpot_ID
    }
    // Old structure: opportunity.lead.customFields
    if (!hubspotId && opportunity.lead?.customFields) {
      hubspotId = opportunity.lead.customFields.hubspotId ||
                  opportunity.lead.customFields.hubspot_id ||
                  opportunity.lead.customFields.hs_object_id ||
                  opportunity.lead.customFields.hubspot_contact_id ||
                  opportunity.lead.customFields.HubSpot_ID
    }

    // Check cached HubSpot ID from contact enrichment
    const contactId = opportunity.contactId || opportunity.contact?._id || opportunity.lead?.contactId
    if (!hubspotId && contactId && contactIdToHubspotId[contactId]) {
      hubspotId = contactIdToHubspotId[contactId]
    }

    // Build task from opportunity - method results have complete data
    // Support both new structure (root level fields) and old structure (nested in lead)
    // Handle both campaign-based and manual opportunities
    const isManual = opportunity.manual === true
    const campaignId = opportunity.campaignId || (isManual ? `manual_${opportunity._id}` : null)
    const campaignName = isManual ? opportunity.title : null // For manual tasks, use title as campaign name

    const task = {
      opportunityId: opportunity._id,
      contactId: opportunity.contactId || opportunity.contact?._id || opportunity.lead?.contactId,
      leadId: opportunity.leadId || opportunity.contact?._id || opportunity.lead?._id,
      campaignId: campaignId,
      campaignName: campaignName, // Include campaign name directly for manual tasks
      taskId: opportunity.taskId || opportunity._id,
      // New structure: leadFirstName/leadLastName at root, old structure: nested in lead
      name: `${opportunity.leadFirstName || opportunity.lead?.firstName || ''} ${opportunity.leadLastName || opportunity.lead?.lastName || ''}`.trim(),
      firstName: opportunity.leadFirstName || opportunity.lead?.firstName,
      lastName: opportunity.leadLastName || opportunity.lead?.lastName,
      email: opportunity.leadEmail || opportunity.contact?.calculated?.primaryEmail || opportunity.lead?.email,
      phone: opportunity.leadPhone || opportunity.contact?.fields?.phone || opportunity.lead?.phone,
      companyName: opportunity.leadCompanyName || opportunity.contact?.fields?.companyName || opportunity.lead?.companyName,
      isDue: opportunity.isDue,
      status: opportunity.status,
      type: opportunity.type,
      salesforceId: salesforceId,
      hubspotId: hubspotId,
      customFields: opportunity.contact?.fields?.customFields || opportunity.lead?.customFields,
      isManual: isManual
    }

    // Store in params cache (update if already exists, add if new)
    if (currentSubscriptionKey) {
      if (!paramsToContacts[currentSubscriptionKey]) {
        paramsToContacts[currentSubscriptionKey] = []
      }

      // If already seen, find and update; otherwise add
      if (alreadySeen) {
        const existingIndex = paramsToContacts[currentSubscriptionKey].findIndex(c => c.opportunityId === opportunity._id)
        if (existingIndex >= 0) {
          paramsToContacts[currentSubscriptionKey][existingIndex] = task
        } else {
          paramsToContacts[currentSubscriptionKey].push(task)
        }
      } else {
        paramsToContacts[currentSubscriptionKey].push(task)
      }
    }
  })

  // After processing all opportunities, check if we need to enrich contacts
  if (currentSubscriptionKey && paramsToContacts[currentSubscriptionKey] && paramsToContacts[currentSubscriptionKey].length > 0) {
    const contacts = paramsToContacts[currentSubscriptionKey]

    // Find all contact IDs that need enrichment (don't have HubSpot or Salesforce IDs)
    const contactIdsToEnrich = []
    contacts.forEach(contact => {
      const needsEnrichment = (!contact.hubspotId && !contact.salesforceId) &&
                              contact.contactId &&
                              !contactIdToHubspotId[contact.contactId] &&
                              !contactIdToSalesforceId[contact.contactId]

      if (needsEnrichment && !contactIdsToEnrich.includes(contact.contactId)) {
        contactIdsToEnrich.push(contact.contactId)
      }
    })

    if (contactIdsToEnrich.length > 0) {
      // Enrich contacts first, then transmit in the enrichment callback
      enrichOpportunities(contactIdsToEnrich)
    } else {
      // No enrichment needed, transmit immediately
      transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
        contacts: paramsToContacts[currentSubscriptionKey],
        timestamp: Date.now()
      })
    }
  }
}

function handleContactAdded(message) {
  // Extract Salesforce ID and additional info from contacts collection
  if (!message.id || !message.fields) return

  // Extract title from experiences array (most recent experience)
  let title = null
  if (message.fields.experiences && message.fields.experiences.length > 0) {
    title = message.fields.experiences[0].title
  }

  // Cache full contact info
  const contactInfo = {
    title: title,
    linkedinUrl: message.fields.linkedinUrl,
    companyName: message.fields.fields?.companyName,
    firstName: message.fields.fields?.firstName,
    lastName: message.fields.fields?.lastName,
    email: message.fields.calculated?.primaryEmail || (message.fields.emails?.[0]?.value),
    phone: message.fields.fields?.phone,
    fullName: message.fields.calculated?.fullName
  }

  contactIdToContactInfo[message.id] = contactInfo

  // Check if this contact has Salesforce data
  if (message.fields.salesforce) {
    const salesforceId = message.fields.salesforce.contactId || message.fields.salesforce.leadId || message.fields.salesforce.id
    if (salesforceId) {
      contactIdToSalesforceId[message.id] = salesforceId

      // Update any existing cached opportunities with this contact ID
      updateCachedOpportunitiesWithContactInfo(message.id, salesforceId, null, contactInfo)
    }
  }

  // Check if this contact has HubSpot data
  if (message.fields.hubspot) {
    const hubspotId = message.fields.hubspot.contactId || message.fields.hubspot.vid || message.fields.hubspot.id
    if (hubspotId) {
      contactIdToHubspotId[message.id] = hubspotId

      // Update any existing cached opportunities with this contact ID
      updateCachedOpportunitiesWithContactInfo(message.id, null, hubspotId, contactInfo)
    }
  }

  // Also check in campaigns array for lead-level Salesforce/HubSpot data
  if (message.fields.campaigns && Array.isArray(message.fields.campaigns)) {
    message.fields.campaigns.forEach(campaignData => {
      if (campaignData.lead && campaignData.lead.variables) {
        const variables = campaignData.lead.variables
        // Check for Salesforce ID in lead variables
        const salesforceId = variables.X18_Contact_Id || variables.Contact_Id || variables.salesforceId
        if (salesforceId) {
          contactIdToSalesforceId[message.id] = salesforceId
          updateCachedOpportunitiesWithContactInfo(message.id, salesforceId, null, contactInfo)
        }
        // Check for HubSpot ID in lead variables
        const hubspotId = variables.hubspotId || variables.hubspot_id || variables.hs_object_id || variables.HubSpot_Contact_ID
        if (hubspotId) {
          contactIdToHubspotId[message.id] = hubspotId
          updateCachedOpportunitiesWithContactInfo(message.id, null, hubspotId, contactInfo)
        }
      }
    })
  }
}

function handleContactResult(result) {
  // Extract Salesforce ID and additional info from contact result messages
  if (!result._id) return

  // Extract title from experiences array (most recent experience)
  let title = null
  if (result.experiences && result.experiences.length > 0) {
    title = result.experiences[0].title
  }

  // Cache full contact info
  const contactInfo = {
    title: title,
    linkedinUrl: result.linkedinUrl,
    companyName: result.fields?.companyName,
    firstName: result.fields?.firstName,
    lastName: result.fields?.lastName,
    email: result.calculated?.primaryEmail || (result.emails?.[0]?.value),
    phone: result.fields?.phone,
    fullName: result.calculated?.fullName
  }

  contactIdToContactInfo[result._id] = contactInfo

  // Check if this contact has Salesforce data
  if (result.salesforce) {
    const salesforceId = result.salesforce.contactId || result.salesforce.leadId || result.salesforce.id
    if (salesforceId) {
      contactIdToSalesforceId[result._id] = salesforceId

      // Update any existing cached opportunities with this contact ID
      updateCachedOpportunitiesWithContactInfo(result._id, salesforceId, null, contactInfo)
    }
  }

  // Check if this contact has HubSpot data
  if (result.hubspot) {
    const hubspotId = result.hubspot.contactId || result.hubspot.vid || result.hubspot.id
    if (hubspotId) {
      contactIdToHubspotId[result._id] = hubspotId

      // Update any existing cached opportunities with this contact ID
      updateCachedOpportunitiesWithContactInfo(result._id, null, hubspotId, contactInfo)
    }
  }

  // Also check in campaigns array for lead-level Salesforce/HubSpot data
  if (result.campaigns && Array.isArray(result.campaigns)) {
    result.campaigns.forEach(campaignData => {
      if (campaignData.lead && campaignData.lead.variables) {
        const variables = campaignData.lead.variables
        // Check for Salesforce ID in lead variables
        const salesforceId = variables.X18_Contact_Id || variables.Contact_Id || variables.salesforceId
        if (salesforceId) {
          contactIdToSalesforceId[result._id] = salesforceId
          updateCachedOpportunitiesWithContactInfo(result._id, salesforceId, null, contactInfo)
        }
        // Check for HubSpot ID in lead variables
        const hubspotId = variables.hubspotId || variables.hubspot_id || variables.hs_object_id || variables.HubSpot_Contact_ID
        if (hubspotId) {
          contactIdToHubspotId[result._id] = hubspotId
          updateCachedOpportunitiesWithContactInfo(result._id, null, hubspotId, contactInfo)
        }
      }
    })
  }
}

function updateCachedOpportunitiesWithContactInfo(contactId, salesforceId, hubspotId, contactInfo) {
  // Update all cached opportunities/tasks that match this contact ID
  for (const key in paramsToContacts) {
    const contacts = paramsToContacts[key]
    contacts.forEach(contact => {
      if (contact.contactId === contactId) {
        if (!contact.salesforceId && salesforceId) {
          contact.salesforceId = salesforceId
        }
        if (!contact.hubspotId && hubspotId) {
          contact.hubspotId = hubspotId
        }
        // Merge in additional contact info
        if (contactInfo) {
          if (contactInfo.title && !contact.title) contact.title = contactInfo.title
          if (contactInfo.linkedinUrl && !contact.linkedinUrl) contact.linkedinUrl = contactInfo.linkedinUrl
          if (contactInfo.email && !contact.email) contact.email = contactInfo.email
          // Update name if we have a better fullName
          if (contactInfo.fullName && (!contact.name || contact.name === 'Unknown')) {
            contact.name = contactInfo.fullName
          }
        }
      }
    })
  }
}

function transmitCampaigns() {
  if (Object.keys(campaignsBuffer).length === 0) return

  transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CAMPAIGNS', {
    campaigns: { ...campaignsBuffer },
    timestamp: Date.now()
  })
}

function handleSubscriptionReady(message) {
  // Check if this ready is for our opportunities enrichment subscription
  const isEnrichmentSubscription = message.subs?.includes(enrichmentSubscriptionId)
  const isOpportunitiesSubscription = message.subs?.includes(opportunitiesSubscriptionId)

  if (isEnrichmentSubscription) {
    enrichmentPending = false
    enrichmentSubscriptionId = null

    // Now transmit the enriched contacts
    if (currentSubscriptionKey && paramsToContacts[currentSubscriptionKey]) {
      transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
        contacts: paramsToContacts[currentSubscriptionKey],
        timestamp: Date.now()
      })
    }
  } else if (isOpportunitiesSubscription) {
    // Opportunities subscription is ready - now enrich with contact details if needed
    opportunitiesSubscriptionId = null

    if (currentSubscriptionKey && paramsToContacts[currentSubscriptionKey]) {
      const contacts = paramsToContacts[currentSubscriptionKey]

      // Find all contact IDs that need enrichment (don't have Salesforce IDs)
      const contactIdsToEnrich = []
      contacts.forEach(contact => {
        if (!contact.salesforceId && contact.contactId && !contactIdToSalesforceId[contact.contactId]) {
          if (!contactIdsToEnrich.includes(contact.contactId)) {
            contactIdsToEnrich.push(contact.contactId)
          }
        }
      })

      if (contactIdsToEnrich.length > 0) {
        enrichOpportunities(contactIdsToEnrich)
      } else {
        transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
          contacts: paramsToContacts[currentSubscriptionKey],
          timestamp: Date.now()
        })
      }
    }
  }

  // Check if this ready is for our Trellus subscriptions (old behavior for other subscriptions)
  const isTrellusSubscription = message.subs?.some(sub => sub.startsWith('trellus_')) &&
                                 !isEnrichmentSubscription &&
                                 !isOpportunitiesSubscription
  if (isTrellusSubscription) {
    if (currentSubscriptionKey && paramsToContacts[currentSubscriptionKey]) {
      transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
        contacts: paramsToContacts[currentSubscriptionKey],
        timestamp: Date.now()
      })
    }
  }
}

function enrichOpportunities(contactIds) {
  if (enrichmentPending) {
    return
  }
  if (!activeWebSocket) {
    return
  }
  if (contactIds.length === 0) {
    return
  }

  const teamId = getTeamId()
  if (!teamId) {
    return
  }

  enrichmentPending = true
  enrichmentSubscriptionId = generateMessageId()

  const message = {
    msg: 'sub',
    id: enrichmentSubscriptionId,
    name: 'opportunitiesContacts',
    params: [
      {
        clientUrl: window.location.href,
        clientTimestamp: new Date().toISOString(),
        commitHash: extractedVersion || ''
      },
      teamId,
      contactIds
    ]
  }

  sendWebSocketMessage(message, 'Enrich opportunities with contacts')
}

function transmitToParent(eventName, data) {
  if (!parallelEnabled) return
  document.dispatchEvent(new CustomEvent(eventName, { detail: data }))
}

// ============================================================================
// Extension Lifecycle Events
// ============================================================================

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_DISABLED", () => {
  parallelEnabled = false
  window.WebSocket = originalWebSocket
})

document.addEventListener("PARALLEL_PARENT_TO_EMBEDDED_LOADED", () => {
  extensionLoaded = true

  // Send any buffered campaigns
  if (Object.keys(campaignsBuffer).length > 0) {
    transmitCampaigns()
  }
})

// ============================================================================
// Extension Command Handlers
// ============================================================================

document.addEventListener('PARALLEL_PARENT_TO_EMBEDDED_COMPLETE_TASK', (event) => {
  const { contactId, opportunityId, callStatus } = event.detail

  if (!activeWebSocket) return

  const teamId = getTeamId()
  const version = getVersionHash()

  if (!teamId || !version) return

  const messageId = generateMessageId()

  // Build params array - base structure
  const params = [
    {
      productName: 'lemlist',
      teamId: teamId,
      version: version,
      clientUrl: window.location.href,
      clientTimestamp: new Date().toISOString()
    },
    [opportunityId || contactId]
  ]

  // If callStatus is provided, add the additional params for Lemlist's opportunitiesDone format
  // Format: [header, [ids], null, false, false, {callStatus: "..."}]
  if (callStatus) {
    params.push(null)      // param 3
    params.push(false)     // param 4
    params.push(false)     // param 5
    params.push({ callStatus: callStatus })  // param 6
  }

  const message = {
    msg: 'method',
    id: messageId,
    method: 'opportunitiesDone',
    params: params
  }

  sendWebSocketMessage(message, 'Complete task')
})

document.addEventListener('PARALLEL_PARENT_TO_EMBEDDED_REMOVE_FROM_CADENCE', (event) => {
  const { contactId, campaignId, leadId } = event.detail

  if (!activeWebSocket) return

  const teamId = getTeamId()
  const version = getVersionHash()

  if (!teamId || !version) return
  if (!campaignId || !leadId) return

  const messageId = generateMessageId()
  const message = {
    msg: 'method',
    id: messageId,
    method: 'campaignsDeleteLeads',
    params: [
      {
        productName: 'lemlist',
        teamId: teamId,
        version: version,
        clientUrl: window.location.href,
        clientTimestamp: new Date().toISOString()
      },
      campaignId,
      [leadId]
    ]
  }

  sendWebSocketMessage(message, 'Remove from cadence')
})

function buildNoteMessage(contactId, note) {
  const teamId = getTeamId()
  const version = getVersionHash()
  const userId = getUserId()

  if (!teamId || !version) return null

  const messageId = generateMessageId()
  const noteParams = {
    contactId: contactId,
    note: note
  }

  // Add userId if available
  if (userId) {
    noteParams.userId = userId
  }

  return {
    msg: 'method',
    id: messageId,
    method: 'addNoteToContact',
    params: [
      {
        productName: 'lemlist',
        teamId: teamId,
        version: version,
        clientUrl: window.location.href,
        clientTimestamp: new Date().toISOString()
      },
      noteParams
    ]
  }
}

async function sendNoteWithRetry(contactId, note, maxRetries = 3) {
  let retries = 0
  const retryDelays = [1000, 2000, 4000] // Exponential backoff

  while (retries < maxRetries) {
    const message = buildNoteMessage(contactId, note)
    if (!message) {
      // Queue for later if we can't build the message yet
      pendingNotes.push({ contactId, note, timestamp: Date.now() })
      return false
    }

    const success = sendWebSocketMessage(message, 'Add note to contact')
    if (success) {
      // Notify parent of success
      transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_NOTE_RESULT', {
        contactId,
        success: true,
        timestamp: Date.now()
      })
      return true
    }

    retries++
    if (retries < maxRetries) {
      await new Promise(resolve => setTimeout(resolve, retryDelays[retries - 1]))
    }
  }

  // All retries failed - queue for later when WebSocket reconnects
  pendingNotes.push({ contactId, note, timestamp: Date.now() })

  // Notify parent of failure
  transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_NOTE_RESULT', {
    contactId,
    success: false,
    queued: true,
    timestamp: Date.now()
  })

  return false
}

// Process any pending notes when WebSocket becomes available
function processPendingNotes() {
  if (pendingNotes.length === 0) return
  if (!isWebSocketReady()) return

  // Process notes that are less than 30 minutes old
  const thirtyMinutesAgo = Date.now() - (30 * 60 * 1000)
  const validNotes = pendingNotes.filter(n => n.timestamp > thirtyMinutesAgo)
  pendingNotes = [] // Clear the queue

  validNotes.forEach(({ contactId, note }) => {
    const message = buildNoteMessage(contactId, note)
    if (message) {
      sendWebSocketMessage(message, 'Add queued note to contact')
    }
  })
}

document.addEventListener('PARALLEL_PARENT_TO_EMBEDDED_ADD_NOTE', (event) => {
  const { contactId, note } = event.detail
  sendNoteWithRetry(contactId, note)
})

document.addEventListener('PARALLEL_PARENT_TO_EMBEDDED_FETCH_TASKS', (event) => {
  const { isInitial } = event.detail

  if (!activeWebSocket) {
    return
  }

  // Detect and store current view type
  currentViewType = detectViewType()

  // ========================================================================
  // LEADS VIEW - Completely separate flow
  // ========================================================================
  if (currentViewType === 'LEADS') {
    // Check if we already have leads in cache
    if (leadsCache.length > 0) {
      transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
        contacts: leadsCache,
        viewType: 'LEADS',
        timestamp: Date.now()
      })
    }
    // For LEADS view, data comes from natural page load via handleLeadsMethodResult
    // Just return - don't do any fetching
    return
  }

  // ========================================================================
  // TASKS VIEW - Original flow (unchanged)
  // ========================================================================
  if (!lastOpportunitiesParams) {
    return
  }

  let newSkip
  if (isInitial) {
    // Reset to beginning for initial fetch
    newSkip = 0
    // Clear seen contacts to allow re-processing
    seenContactIds.clear()
    // Clear the cache to prevent stale data from being sent
    paramsToContacts = {}
  } else {
    // Increment skip for pagination
    const currentSkip = lastOpportunitiesParams.filters.options?.skip || 0
    const limit = lastOpportunitiesParams.filters.options?.limit || 30
    newSkip = currentSkip + limit
  }

  // Build subscription with appropriate skip value
  const updatedFilters = {
    ...lastOpportunitiesParams.filters,
    options: {
      ...lastOpportunitiesParams.filters.options,
      skip: newSkip
    }
  }

  // Create normalized cache key (remove sort since it doesn't affect which contacts, just order)
  const normalizedFilters = {
    ...updatedFilters,
    options: {
      ...updatedFilters.options,
      sort: undefined // Remove sort from cache key
    }
  }

  currentSubscriptionKey = JSON.stringify(normalizedFilters)

  // Check if we have cached contacts for these params
  if (paramsToContacts[currentSubscriptionKey] && paramsToContacts[currentSubscriptionKey].length > 0) {
    // Transmit cached contacts immediately
    transmitToParent('PARALLEL_EMBEDDED_TO_PARENT_CONTACTS', {
      contacts: paramsToContacts[currentSubscriptionKey],
      viewType: 'TASKS',
      timestamp: Date.now()
    })
  } else {
    paramsToContacts[currentSubscriptionKey] = []

    // Try method call first (lemlist now uses methods), with subscription as fallback
    const methodId = generateMessageId()
    opportunitiesMethodIds.add(methodId)

    // Send method call
    const methodMessage = {
      msg: 'method',
      id: methodId,
      method: 'opportunities',
      params: [
        lastOpportunitiesParams.metadata,
        updatedFilters
      ]
    }

    const description = isInitial ? 'Fetch initial tasks' : 'Fetch more tasks'
    sendWebSocketMessage(methodMessage, description)

    // Also keep subscription as backup (backwards compatibility)
    // Store subscription ID so we can track when it's ready
    opportunitiesSubscriptionId = generateMessageId()

    const subscriptionMessage = {
      msg: 'sub',
      id: opportunitiesSubscriptionId,
      name: 'opportunities',
      params: [
        lastOpportunitiesParams.metadata,
        updatedFilters
      ]
    }

    sendWebSocketMessage(subscriptionMessage, description + ' (subscription backup)')
  }

  // Update stored params
  lastOpportunitiesParams.filters.options.skip = newSkip
})

// ============================================================================
// Utility Functions
// ============================================================================

function generateMessageId() {
  messageIdCounter++
  return `trellus_${messageIdCounter}`
}

function isWebSocketReady() {
  // WebSocket.OPEN === 1, but we can't use WebSocket.OPEN because window.WebSocket
  // has been overridden with our custom interceptor function
  return activeWebSocket && activeWebSocket.readyState === 1
}

function sendWebSocketMessage(message, description) {
  // SockJS expects messages in the format: ["...JSON string..."]
  // We need to properly escape the JSON string to fit inside the array
  const jsonStr = JSON.stringify(message)
  const escapedJsonStr = jsonStr.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const messageStr = `["${escapedJsonStr}"]`

  try {
    if (!isWebSocketReady()) {
      return false
    }
    activeWebSocket.send(messageStr)
    return true
  } catch (e) {
    return false
  }
}

function getTeamId() {
  if (extractedTeamId) return extractedTeamId

  const urlMatch = window.location.pathname.match(/teams\/([^\/]+)/)
  if (urlMatch) return urlMatch[1]

  const teamIdMeta = document.querySelector('meta[name="team-id"]')
  if (teamIdMeta) return teamIdMeta.content

  return null
}

function getVersionHash() {
  if (extractedVersion) return extractedVersion

  const versionMeta = document.querySelector('meta[name="version"]')
  if (versionMeta) return versionMeta.content

  return null
}

function getUserId() {
  if (extractedUserId) return extractedUserId

  // Try to extract from URL or localStorage if needed
  // Lemlist typically includes user info in the page
  try {
    const userIdMeta = document.querySelector('meta[name="user-id"]')
    if (userIdMeta) return userIdMeta.content
  } catch (e) {
    // Ignore
  }

  return null
}

// Detect what type of view we're currently on
function detectViewType() {
  const url = window.location.href
  // Lead list view: /campaigns-next/{campaignId}/leads
  if (url.includes('/campaigns-next/') && url.includes('/leads')) {
    return 'LEADS'
  }
  return 'TASKS'
}

