import { createHash } from 'node:crypto';
import { NodeOperationError } from 'n8n-workflow';
import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { executionOption } from './options';
import {
	ContractError, e164, lookupReply, matchesCallFilters, sipLifecycleEvents,
	sipWebhookEvents, verificationReply, verifySuiteEvent,
} from './sipWebhook';
import { asObject, multipart, request } from './transport';

const failures: Readonly<Record<string, string>> = {
	call_not_found: 'The SIP call is unavailable to this credential.',
	originate_denied: 'Check the outbound scope, route and destination policy.',
	originate_in_progress: 'Voicely is admitting this call. Retry with the same Idempotency Key.',
	insufficient_credits: 'There are insufficient credits to admit the SIP call.',
	trial_exhausted_consent_required: 'The trial is exhausted. Check whether the account allows paid continuation.',
	daily_spending_limit_reached: 'The daily spending limit prevented admission.',
	access_denied: 'Check that this Voicely API key has permission for the operation.',
	permission_required: 'Grant the required Voicely API scope for this operation.',
	operation_not_found: 'The requested usage receipt is unavailable to this credential.',
	originate_upstream_unavailable: 'Call acceptance is unconfirmed. Retry with the same credential and Idempotency Key.',
	originate_upstream_timeout: 'Call acceptance is unconfirmed. Retry with the same credential and Idempotency Key.',
	idempotency_conflict: 'Use a new Idempotency Key for a different request.',
	job_not_found: 'The transcription job is unavailable to this credential.',
	job_failed: 'The transcription job failed. Get the job status for its failure code.',
	job_cancelled: 'The transcription job was cancelled.',
	result_not_ready: 'Get the transcription job status before fetching its result.',
	result_expired: 'The retained transcription result has expired.',
	language_not_supported: 'Select a supported transcription language code.',
	invalid_cursor: 'Use the next cursor from the previous page with the same filters.',
	webhook_not_found: 'The webhook endpoint is unavailable to this credential.',
	webhook_disabled: 'Enable the webhook endpoint before requesting a test.',
};

const pathId = /^[A-Za-z0-9_-]+$/;
const endpointFields = [
	'id', 'name', 'url', 'events', 'retries_enabled', 'include_phone_numbers', 'state',
	'consecutive_failures', 'last_success_at', 'last_failure_at', 'created_at',
];
function endpointMetadata(value: unknown): IDataObject {
	return Object.fromEntries(Object.entries(asObject(value)).filter(([field]) => endpointFields.includes(field)));
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sttJobId = /^sttj_[A-Za-z0-9_-]{22}$/;

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function synthetic(item: IDataObject): boolean {
	return item.synthetic === true || (item.event as IDataObject | undefined)?.synthetic === true;
}

function key(context: IExecuteFunctions, index: number, operation: string): string {
	const explicit = context.getNodeParameter('idempotencyKey', index, '');
	if (operation === 'make' && explicit === '')
		throw new ContractError(
			'idempotency_key_required',
			'Map an Idempotency Key that stays the same when retrying this SIP call.',
		);
	if (explicit !== '') {
		if (typeof explicit !== 'string' || !/^[!-~]+$/.test(explicit) ||
			(operation === 'submit' && !/^[A-Za-z0-9_-]{16,64}$/.test(explicit)))
			throw new ContractError('idempotency_key_invalid', 'Set a valid Idempotency Key for this operation.');
		return explicit;
	}
	const run = context.evaluateExpression('{{$runIndex}}', index);
	return createHash('sha256').update(JSON.stringify([
		context.getWorkflow().id, context.getExecutionId(), context.getNode().id, run, index, operation,
	])).digest('hex');
}

function simulate(context: IExecuteFunctions, index: number, name: string): IDataObject {
	const started = performance.now();
	const fixture = { synthetic: true, fixture: name };
	const data = {
		call_id: 'synthetic-call', agent_id: 'synthetic-agent', direction: 'inbound',
		called_number: '+12025550100',
	};
	try {
		let result: IDataObject;
		switch (name) {
			case 'lookupFound':
			case 'lookupMissing':
			case 'lookupMalformed':
				result = lookupReply(name !== 'lookupMissing', { status: 'string' },
					{ status: name === 'lookupMalformed' ? 42 : 'ready' }, 512);
				break;
			case 'verifyPassed':
			case 'verifyDenied':
				result = verificationReply(name === 'verifyPassed', 512);
				break;
			case 'ended':
			case 'recording':
				result = {
					id: 'synthetic-' + name,
					type: sipLifecycleEvents[name === 'ended' ? 1 : 3],
					synthetic: true,
					data: { ...data, synthetic: true },
					matched: matchesCallFilters(data, data.agent_id, data.called_number, data.direction),
				};
				break;
			default:
				throw new ContractError('fixture_invalid', 'Select a supported synthetic fixture.');
		}
		return { ...fixture, ok: true, reason: null, duration_ms: performance.now() - started, response: result };
	} catch (error) {
		if (!(error instanceof ContractError))
			throw new NodeOperationError(context.getNode(), 'The synthetic Voicely fixture could not run.', { itemIndex: index });
		return { ...fixture, ok: false, failed_step: name, reason: error.code, duration_ms: performance.now() - started };
	}
}

export async function executeV03(
	context: IExecuteFunctions, index: number, resource: string, operation: string,
): Promise<IDataObject> {
	const item = context.getInputData()[index].json;
	const param = (name: string, fallback: string | number | boolean = '') =>
		context.getNodeParameter(name, index, fallback);
	const read = (name: string) => text(param(name));
	const requireField = (name: string, label: string, pattern?: RegExp) => {
		const value = read(name);
		if (!value || (pattern && !pattern.test(value)))
			throw new ContractError('field_invalid', 'Set a valid ' + label + '.');
		return value;
	};
	const failForSynthetic = () => {
		if (synthetic(item))
			throw new ContractError('synthetic_request', 'This operation is unavailable for synthetic workflow data.');
	};
	if (resource === 'sipWebhook') {
		const budget = Number(param('maxResponseBytes', 0));
		if (operation === 'lookup')
			return lookupReply(param('found', false), param('lookupFields', '{}'), param('lookupRecord', '{}'), budget);
		if (operation === 'verification') return verificationReply(param('verified', false), budget);
		if (operation === 'simulate') return simulate(context, index, read('fixture'));
		if (operation === 'verify') {
			const events = context.getNodeParameter('expectedEvents', index, []);
			if (!Array.isArray(events) || !events.every((event) => typeof event === 'string' && sipWebhookEvents.includes(event)))
				throw new ContractError('webhook_policy_invalid', 'Select the expected SIP request events.');
			const binaryField = read('rawBodyField');
			const raw = binaryField ? await context.helpers.getBinaryDataBuffer(index, binaryField).catch(() => null) : null;
			if (!raw)
				throw new ContractError('raw_body_invalid', 'Enable Raw Body and map the Webhook binary field.');
			const event = verifySuiteEvent({
				raw,
				headers: asObject(item.headers),
				credentials: await context.getCredentials('voicelyAutomationApi'),
				account: read('expectedAccountId'),
				events: events as string[],
				windowMs: Number(param('signatureWindowMs', 0)),
				bodyBytes: Number(param('maxBodyBytes', 0)),
			});
			const data = event.data as IDataObject;
			if (event.type === 'telephony.call.lookup' && !['lookup', 'verify'].includes(String(data.action)))
				throw new ContractError('lookup_action_invalid', 'The signed request must be a SIP lookup or verification.');
			if (event.synthetic === true)
				throw new ContractError('synthetic_request', 'Use Test Call Workflow for synthetic requests.');
			return { event };
		}
	}
	const timeout = Number(executionOption(context, index, 'requestTimeoutMs', 0));
	if (!Number.isSafeInteger(timeout) || timeout < 0)
		throw new ContractError('timeout_invalid', 'Set a valid request timeout.');
	const send = async (route: string, options: Partial<IHttpRequestOptions> = {}) =>
		asObject((await request(context, route, { timeout, ...options }, failures)).body);
	const query = (route: string, fields: Record<string, string>) => {
		const values = new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== ''));
		return route + (values.size ? '?' + values : '');
	};

	if (resource === 'sipCall') {
		const route = '/v1/sip/calls';
		if (operation === 'list') {
			const did = read('calledNumber');
			const direction = read('direction');
			if ((did && !e164.test(did)) || (direction && !['inbound', 'outbound'].includes(direction)))
				throw new ContractError('sip_filter_invalid', 'Use an E.164 called number and a supported direction.');
			return send(query(route, { agent_id: read('agentId'), direction, called_number: did, cursor: read('cursor') }));
		}
		if (operation === 'get') return send(route + '/' + requireField('sipCallId', 'Call ID', uuid));
		if (operation === 'make') {
			failForSynthetic();
			const identity = key(context, index, operation);
			const accepted = await send(route, {
				method: 'POST', json: true, headers: { 'content-type': 'application/json', 'idempotency-key': identity },
				body: { route_id: requireField('routeId', 'Outbound Route ID', uuid), number: requireField('number', 'Destination Number', e164) },
			});
			if (accepted.status !== 'accepted' || typeof accepted.call_id !== 'string' || !uuid.test(accepted.call_id))
				throw new ContractError('sip_acceptance_unconfirmed', 'Acceptance is unconfirmed. Retry with the same Idempotency Key.');
			return { call_id: accepted.call_id, status: 'accepted', idempotency_key: identity };
		}
	}
	if (resource === 'sttJob') {
		const route = '/v1/stt/jobs';
		if (operation === 'get' || operation === 'result')
			return send(route + '/' + requireField('jobId', 'Job ID', sttJobId) + (operation === 'result' ? '/result' : ''));
		if (operation === 'submit') {
			failForSynthetic();
			const inputField = requireField('sttFile', 'Input Binary Field');
			const language = requireField('sttLanguage', 'Language Code');
			const identity = key(context, index, operation);
			const binary = context.helpers.assertBinaryData(index, inputField);
			const upload = multipart({ language_code: language }, [{
				name: 'file', filename: binary.fileName ?? 'recording', mimeType: binary.mimeType,
				bytes: await context.helpers.getBinaryDataBuffer(index, inputField),
			}]);
			return {
				...await send(route, {
					method: 'POST',
					headers: { 'content-type': upload.contentType, 'idempotency-key': identity },
					body: upload.body,
				}),
				idempotency_key: identity,
			};
		}
	}
	if (resource === 'account' && operation === 'usage') {
		const operationId = read('usageOperationId');
		const operationKind = read('usageOperationKind');
		if (Boolean(operationId) !== Boolean(operationKind))
			throw new ContractError('receipt_invalid', 'Set both Operation ID and Operation Kind to request a speech receipt.');
		return send(query('/v1/user/usage', {
			operation_id: operationId, operation_kind: operationKind, stt_job_id: read('usageJobId'),
		}));
	}
	if (resource === 'webhookEndpoint') {
		const root = '/v1/webhooks';
		if (operation === 'list') {
			const response = await send(root);
			if (!Array.isArray(response.endpoints))
				throw new ContractError('webhook_endpoint_invalid', 'Voicely returned an invalid webhook endpoint list.');
			return { endpoints: response.endpoints.map(endpointMetadata) };
		}
		const route = root + '/' + encodeURIComponent(requireField('endpointId', 'Endpoint ID', pathId));
		if (operation === 'get') return endpointMetadata(await send(route));
		if (operation === 'deliveries') return send(query(route + '/deliveries', { after: read('cursor') }));
		failForSynthetic();
		if (operation === 'test')
			return send(route + '/test', { method: 'POST', headers: { 'idempotency-key': key(context, index, operation) } });
		if (operation === 'redeliver')
			return send(route + '/deliveries/' + encodeURIComponent(requireField('deliveryId', 'Delivery ID', pathId)) + '/redeliver', { method: 'POST' });
	}
	throw new NodeOperationError(context.getNode(), 'Select a supported Voicely operation.', { itemIndex: index });
}
