import { NodeOperationError } from 'n8n-workflow';
import type {
	IDataObject, IHookFunctions, INodeProperties, IWebhookFunctions, IWebhookResponseData,
} from 'n8n-workflow';
import { ContractError, e164, matchesCallFilters, verifySuiteEvent } from '../Voicely/v2/sipWebhook';
import { automationRequest } from './transport';

const catalog = [
	{ name: 'Call Connected', value: 'telephony.call.connected', description: 'The SIP destination answered' },
	{ name: 'Call Ended', value: 'telephony.call.ended' },
	{ name: 'Call Failed', value: 'telephony.call.failed' },
	{ name: 'Call Started', value: 'telephony.call.started', description: 'Voicely admitted the SIP call' },
	{ name: 'Recording Ready', value: 'telephony.recording.ready' },
	{ name: 'Transcription Job Completed', value: 'stt.job.completed' },
	{ name: 'Transcription Job Failed', value: 'stt.job.failed' },
	{ name: 'TTS Generation Completed', value: 'tts.generation.completed' },
	{ name: 'TTS Generation Failed', value: 'tts.generation.failed' },
	{ name: 'Voice Conversion Completed', value: 'voice.conversion.completed' },
	{ name: 'Voice Conversion Failed', value: 'voice.conversion.failed' },
	{ name: 'Voice Profile Approved', value: 'voice.profile.approved' },
	{ name: 'Voice Profile Rejected', value: 'voice.profile.rejected' },
	{ name: 'Website Call Completed', value: 'calling.call.completed' },
];

const show = { show: { '@version': [2] } };
export const platformProperties: INodeProperties[] = [
	{
		displayName: 'Events', name: 'events', type: 'multiOptions', displayOptions: show,
		default: [], required: true, options: catalog,
	},
	{
		displayName: 'Webhook Endpoint ID', name: 'endpointId', type: 'string', displayOptions: show,
		default: '', required: true,
		description: 'The existing Voicely endpoint configured with this workflow’s production webhook URL',
	},
	{
		displayName: 'Test Endpoint ID', name: 'testEndpointId', type: 'string', displayOptions: show,
		default: '', description: 'Optional separate endpoint for the temporary test URL. Use its own test workflow and credential if the signing secret differs.',
	},
	{
		displayName: 'Expected Account ID', name: 'expectedAccountId', type: 'string', displayOptions: show,
		default: '', required: true,
		description: 'The account ID in the signed Suite event envelope',
	},
	{
		displayName: 'Signature Window (Ms)', name: 'signatureWindowMs', type: 'number', displayOptions: show,
		default: 0, required: true, description: 'The signature window configured by the Suite service',
	},
	{
		displayName: 'Maximum Body Bytes', name: 'maxBodyBytes', type: 'number', displayOptions: show,
		default: 0, required: true, description: 'The event body limit configured by the Suite service',
	},
	{
		displayName: 'Filters', name: 'filters', type: 'collection', displayOptions: show,
		default: {}, placeholder: 'Add Filter',
		options: [
			{ displayName: 'Agent ID', name: 'agentId', type: 'string', default: '' },
			{ displayName: 'Called Number', name: 'calledNumber', type: 'string', default: '',
				description: 'Exact E.164 destination. The endpoint must be allowed to receive phone numbers.' },
			{ displayName: 'Direction', name: 'direction', type: 'options', default: '',
				options: [
					{ name: 'Any', value: '' }, { name: 'Inbound', value: 'inbound' }, { name: 'Outbound', value: 'outbound' },
				] },
		],
	},
	{
		displayName: 'Include Setup Test Events', name: 'includeSetup', type: 'boolean', displayOptions: show,
		default: false, description: 'Whether to emit marked webhook test events. Keep them away from business writes.',
	},
];

type Context = IHookFunctions | IWebhookFunctions;

function selection(context: Context) {
	const read = (name: string) => String(context.getNodeParameter(name, '')).trim();
	const events = context.getNodeParameter('events', []);
	const account = read('expectedAccountId');
	const windowMs = Number(context.getNodeParameter('signatureWindowMs', 0));
	const bodyBytes = Number(context.getNodeParameter('maxBodyBytes', 0));
	const filters = context.getNodeParameter('filters', {}) as IDataObject;
	const agent = String(filters.agentId ?? '').trim();
	const did = String(filters.calledNumber ?? '').trim();
	const direction = String(filters.direction ?? '');
	if (!Array.isArray(events) || !events.length ||
		!events.every((event) => catalog.some((option) => option.value === event)))
		throw new ContractError('events_invalid', 'Select at least one Voicely platform event.');
	if (!/^[1-9]\d*$/.test(account) || ![windowMs, bodyBytes].every((value) => Number.isSafeInteger(value) && value > 0))
		throw new ContractError('webhook_policy_invalid', 'Set the account ID, signature window and event body limit.');
	if ((did && !e164.test(did)) || (direction && !['inbound', 'outbound'].includes(direction)))
		throw new ContractError('sip_filter_invalid', 'Set an exact E.164 called number and a supported direction.');
	return {
		events: events as string[], account, windowMs, bodyBytes, agent, did, direction,
		includeSetup: context.getNodeParameter('includeSetup', false) === true,
	};
}

export async function checkPlatformEndpoint(context: IHookFunctions): Promise<boolean> {
	try {
		const config = selection(context);
		const field = context.getMode() === 'manual' ? 'testEndpointId' : 'endpointId';
		const endpoint = String(context.getNodeParameter(field, '')).trim();
		if (!endpoint) return false;
		if (!/^[A-Za-z0-9_-]+$/.test(endpoint))
			throw new ContractError('endpoint_invalid', 'Enter the Voicely webhook endpoint ID.');
		const remote = await automationRequest(context, '/v1/webhooks/' + encodeURIComponent(endpoint), {}, true);
		return remote?.state === 'active' && remote.url === context.getNodeWebhookUrl('default') &&
			Array.isArray(remote.events) && config.events.every((event) => (remote.events as string[]).includes(event)) &&
			(!config.did || remote.include_phone_numbers === true);
	} catch (error) {
		const message = error instanceof ContractError || error instanceof NodeOperationError
			? error.message : 'Could not verify the Voicely webhook endpoint.';
		throw new NodeOperationError(context.getNode(), message);
	}
}

export async function receivePlatformEvent(context: IWebhookFunctions): Promise<IWebhookResponseData> {
	const respond = (status: number, body: IDataObject) => {
		context.getResponseObject().status(status).json(body);
		return { noWebhookResponse: true };
	};
	try {
		const config = selection(context);
		const event = verifySuiteEvent({
			...config,
			events: [...catalog.map((option) => String(option.value)), 'webhook.test'],
			raw: context.getRequestObject().rawBody,
			headers: context.getHeaderData() as IDataObject,
			credentials: await context.getCredentials('voicelyAutomationApi'),
		});
		const setup = event.type === 'webhook.test';
		if ((setup && event.synthetic !== true) || (!setup && event.synthetic === true))
			return respond(400, { code: 'voicely_event_invalid' });
		const matches = setup ? config.includeSetup :
			config.events.includes(String(event.type)) &&
			matchesCallFilters(event.data as IDataObject, config.agent, config.did, config.direction);
		if (!matches) return respond(200, { accepted: true, ignored: true });
		// Keep the signed event ID for downstream idempotency. Delivery may be repeated.
		return { workflowData: [[{ json: event }]], webhookResponse: { accepted: true, event_id: event.id } };
	} catch (error) {
		const status = error instanceof ContractError && error.code === 'event_invalid' ? 400 : 401;
		return respond(status, { code: status === 400 ? 'voicely_event_invalid' : 'voicely_webhook_unauthorized' });
	}
}
