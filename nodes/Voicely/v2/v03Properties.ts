import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

export const sipEventOptions: INodePropertyOptions[] = [
	{ name: 'Call at Ring', value: 'telephony.call.start' },
	{ name: 'Call Lookup or Verification', value: 'telephony.call.lookup' },
	{ name: 'Call Started', value: 'telephony.call.started' },
	{ name: 'Call Connected', value: 'telephony.call.connected' },
	{ name: 'Call Ended', value: 'telephony.call.ended' },
	{ name: 'Call Failed', value: 'telephony.call.failed' },
	{ name: 'Recording Ready', value: 'telephony.recording.ready' },
	{ name: 'Website Call Completed', value: 'calling.call.completed' },
];
export const voiceOperations = ['textToSpeech', 'speechToSpeech'];
const selectors = {
	account: [{ name: 'Get Account Usage', value: 'usage', action: 'Get account usage' }],
	sipCall: [
		{ name: 'Get SIP Call', value: 'get', action: 'Get a SIP call' },
		{ name: 'List SIP Calls', value: 'list', action: 'List SIP calls' },
		{ name: 'Make a SIP Call', value: 'make', action: 'Make a SIP call',
			description: 'Submit an outbound call. Use the returned call ID to check connection and completion.' },
	],
	sipWebhook: [
		{ name: 'Build Lookup Response', value: 'lookup', action: 'Build a SIP lookup response' },
		{ name: 'Build Verification Response', value: 'verification', action: 'Build a SIP verification response' },
		{ name: 'Test Call Workflow', value: 'simulate', action: 'Test a call workflow' },
		{ name: 'Verify SIP Webhook Request', value: 'verify', action: 'Verify a SIP webhook request' },
	],
	sttJob: [
		{ name: 'Fetch Transcription Result', value: 'result', action: 'Fetch a transcription result' },
		{ name: 'Get Transcription Job', value: 'get', action: 'Get a transcription job' },
		{ name: 'Submit Transcription Job', value: 'submit', action: 'Submit a transcription job' },
	],
	webhookEndpoint: [
		{ name: 'Get Webhook Endpoint', value: 'get', action: 'Get a webhook endpoint' },
		{ name: 'List Webhook Deliveries', value: 'deliveries', action: 'List webhook deliveries' },
		{ name: 'List Webhook Endpoints', value: 'list', action: 'List webhook endpoints' },
		{ name: 'Redeliver Webhook Event', value: 'redeliver', action: 'Redeliver a webhook event' },
		{ name: 'Send Webhook Test', value: 'test', action: 'Send a webhook test' },
	],
};
export const newResources = Object.keys(selectors);

function field(
	resource: string, operation: string[], displayName: string, name: string,
	type: INodeProperties['type'] = 'string', options: Partial<INodeProperties> = {},
): INodeProperties {
	return {
		displayName, name, type, default: '', displayOptions: { show: { resource: [resource], operation } },
		...options,
	};
}

export const savedVoiceProperties: INodeProperties[] = [
	field('speech', voiceOperations, 'Voice Source', 'voiceSource', 'options', {
		default: 'existing', options: [
			{ name: 'Voice Catalog', value: 'existing' },
			{ name: 'Saved Voice Profile', value: 'owned' },
		],
	}),
	field('speech', voiceOperations, 'Saved Voice Profile', 'savedProfile', 'resourceLocator', {
		default: { mode: 'list', value: '' }, required: true,
		displayOptions: { show: { resource: ['speech'], operation: voiceOperations, voiceSource: ['owned'] } },
		modes: [
			{ displayName: 'From List', name: 'list', type: 'list',
				typeOptions: { searchListMethod: 'savedProfiles', searchable: true } },
			{ displayName: 'By ID', name: 'id', type: 'string' },
		],
	}),
];

export const v03Properties: INodeProperties[] = [
	{
		displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
		default: 'usage', displayOptions: { show: { resource: ['account'] } },
		options: selectors.account,
	},
	{
		displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
		default: 'get', displayOptions: { show: { resource: ['sipCall'] } },
		options: selectors.sipCall,
	},
	{
		displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
		default: 'lookup', displayOptions: { show: { resource: ['sipWebhook'] } },
		options: selectors.sipWebhook,
	},
	{
		displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
		default: 'result', displayOptions: { show: { resource: ['sttJob'] } },
		options: selectors.sttJob,
	},
	{
		displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
		default: 'get', displayOptions: { show: { resource: ['webhookEndpoint'] } },
		options: selectors.webhookEndpoint,
	},
	field('sipCall', ['get'], 'Call ID', 'sipCallId', 'string', { required: true }),
	field('sipCall', ['make'], 'Outbound Route ID', 'routeId', 'string', { required: true }),
	field('sipCall', ['make'], 'Destination Number', 'number', 'string', {
		required: true, description: 'A permitted number in E.164 format',
	}),
	field('sipCall', ['list'], 'Agent ID', 'agentId'),
	field('sipCall', ['list'], 'Called Number', 'calledNumber', 'string', {
		description: 'Exact E.164 destination. Leave empty for any destination.',
	}),
	field('sipCall', ['list'], 'Direction', 'direction', 'options', {
		options: [
			{ name: 'Any', value: '' }, { name: 'Inbound', value: 'inbound' }, { name: 'Outbound', value: 'outbound' },
		],
	}),
	field('sipCall', ['list'], 'Cursor', 'cursor', 'string', {
		description: 'Continue the list from the previous result’s next cursor',
	}),
	field('sttJob', ['submit'], 'Input Binary Field', 'sttFile', 'string', { required: true, default: 'data' }),
	field('sttJob', ['submit'], 'Language Code', 'sttLanguage', 'string', {
		required: true, description: 'A language code supported by the Voicely transcription service',
	}),
	field('sttJob', ['get', 'result'], 'Job ID', 'jobId', 'string', { required: true }),
	field('account', ['usage'], 'Operation ID', 'usageOperationId'),
	field('account', ['usage'], 'Operation Kind', 'usageOperationKind', 'string', {
		description: 'Optional service operation kind for the requested receipt',
	}),
	field('account', ['usage'], 'Transcription Job ID', 'usageJobId'),
	field('webhookEndpoint', ['get', 'deliveries', 'test', 'redeliver'], 'Endpoint ID', 'endpointId', 'string', { required: true }),
	field('webhookEndpoint', ['redeliver'], 'Delivery ID', 'deliveryId', 'string', { required: true }),
	field('webhookEndpoint', ['deliveries'], 'Cursor', 'cursor', 'string', {
		description: 'Continue the list from the previous result’s next cursor',
	}),
	field('sipCall', ['make'], 'Idempotency Key', 'idempotencyKey', 'string', {
		required: true,
		description: 'Map a stable business operation ID. Reuse it for retries and use a new ID for a deliberate second call.',
	}),
	...[['sttJob', 'submit'], ['webhookEndpoint', 'test']]
		.map(([resource, operation]) => field(resource, [operation], 'Idempotency Key', 'idempotencyKey', 'string', {
		description: 'Leave empty for a key generated for this execution and item. Supply the same key when retrying from a new execution.',
	})),
	field('sipWebhook', ['verify'], 'Expected Account ID', 'expectedAccountId', 'string', { required: true }),
	field('sipWebhook', ['verify'], 'Expected Events', 'expectedEvents', 'multiOptions', {
		required: true, default: [], options: sipEventOptions,
	}),
	field('sipWebhook', ['verify'], 'Raw Body Binary Field', 'rawBodyField', 'string', {
		required: true, default: 'data', description: 'Enable Raw Body on the core Webhook node',
	}),
	field('sipWebhook', ['verify'], 'Signature Window (Ms)', 'signatureWindowMs', 'number', {
		required: true, default: 0, description: 'Enter the signature window configured by the Suite service',
	}),
	field('sipWebhook', ['verify'], 'Maximum Body Bytes', 'maxBodyBytes', 'number', {
		required: true, default: 0, description: 'Enter the webhook body limit configured by the Suite service',
	}),
	field('sipWebhook', ['lookup', 'verification'], 'Maximum Response Bytes', 'maxResponseBytes', 'number', {
		required: true, default: 0, description: 'Enter the response budget configured for the SIP lookup or verification',
	}),
	field('sipWebhook', ['lookup'], 'Found', 'found', 'boolean', { default: false }),
	field('sipWebhook', ['lookup'], 'Caller-Safe Field Types', 'lookupFields', 'json', {
		default: '{}', description: 'Allowed result field names with string, number or boolean types',
	}),
	field('sipWebhook', ['lookup'], 'Mapped Record', 'lookupRecord', 'json', {
		default: '{}', description: 'Map fields from the matched business record',
	}),
	field('sipWebhook', ['verification'], 'Verified', 'verified', 'boolean', { default: false }),
	field('sipWebhook', ['simulate'], 'Fixture', 'fixture', 'options', {
		default: 'lookupFound', options: [
			{ name: 'Call Ended', value: 'ended' },
			{ name: 'Lookup Found', value: 'lookupFound' },
			{ name: 'Lookup Malformed', value: 'lookupMalformed' },
			{ name: 'Lookup Missing', value: 'lookupMissing' },
			{ name: 'Recording Ready', value: 'recording' },
			{ name: 'Verification Denied', value: 'verifyDenied' },
			{ name: 'Verification Passed', value: 'verifyPassed' },
		],
	}),
];
