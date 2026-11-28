import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IDataObject } from 'n8n-workflow';

export const sipRequestEvents = ['telephony.call.start', 'telephony.call.lookup'];
export const sipWebhookEvents = [...sipRequestEvents, 'telephony.call.started', 'telephony.call.connected',
	'telephony.call.ended', 'telephony.call.failed', 'telephony.recording.ready', 'calling.call.completed'];
export const sipLifecycleEvents = [
	'telephony.call.started',
	'telephony.call.ended',
	'telephony.call.failed',
	'telephony.recording.ready',
];
export const e164 = /^\+[1-9]\d{1,14}$/;

export class ContractError extends Error {
	constructor(readonly code: string, message: string) {
		super(message);
	}
}

export function direction(value: unknown): string | undefined {
	if (value === 'inbound') return value;
	if (['outbound', 'dialer_bridged_outbound', 'voicely_originated_outbound'].includes(String(value)))
		return 'outbound';
	return undefined;
}

function object(value: unknown): IDataObject | undefined {
	if (value && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value))
		return value as IDataObject;
	return undefined;
}

function keyBytes(secret: unknown): Buffer {
	if (typeof secret !== 'string' || !secret.startsWith('whsec_'))
		throw new ContractError('signing_secret_invalid', 'Enter the Suite endpoint signing secret in the Voicely Agents credential.');
	const encoded = secret.slice(6);
	const key = Buffer.from(encoded, 'base64url');
	if (!encoded || key.toString('base64url') !== encoded)
		throw new ContractError('signing_secret_invalid', 'Enter a valid Suite endpoint signing secret.');
	return key;
}

function parseJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

export function verifySuiteEvent({
	raw, headers, credentials, account, events, windowMs, bodyBytes, now = Date.now(),
}: {
	raw: unknown;
	headers: IDataObject;
	credentials: { webhookSecret?: unknown; previousWebhookSecrets?: unknown };
	account: string;
	events: readonly string[];
	windowMs: number;
	bodyBytes: number;
	now?: number;
}): IDataObject {
	if (!/^[1-9]\d*$/.test(account) || !events.length ||
		![windowMs, bodyBytes].every((n) => Number.isSafeInteger(n) && n > 0))
		throw new ContractError('webhook_policy_invalid', 'Set the account ID, expected events, signature window and body limit.');
	if (!Buffer.isBuffer(raw) || !raw.length || raw.length > bodyBytes)
		throw new ContractError('raw_body_invalid', 'Pass the original Webhook Raw Body binary within the configured size limit.');
	const stamp = headers['x-voicely-timestamp'];
	const id = headers['x-voicely-event-id'];
	const signature = headers['x-voicely-signature'];
	if (typeof stamp !== 'string' || !/^\d+$/.test(stamp) || !Number.isSafeInteger(Number(stamp)) ||
		typeof id !== 'string' || !id || typeof signature !== 'string' || !/^v1=[a-f0-9]{64}$/.test(signature))
		throw new ContractError('signature_headers_invalid', 'The Voicely signing headers are missing or invalid.');
	if (Math.abs(now - Number(stamp)) > windowMs)
		throw new ContractError('signature_expired', 'The Voicely request is outside the configured signature window.');
	const previous = credentials.previousWebhookSecrets ? parseJson(String(credentials.previousWebhookSecrets)) : [];
	if (!Array.isArray(previous))
		throw new ContractError('signing_secret_invalid', 'Enter previous signing secrets as a JSON array in the credential.');
	const actual = Buffer.from(signature.slice(3), 'hex');
	let valid = false;
	for (const secret of [credentials.webhookSecret, ...previous]) {
		const expected = createHmac('sha256', keyBytes(secret))
			.update(JSON.stringify([1, Number(stamp), id]) + '\n').update(raw).digest();
		valid = timingSafeEqual(actual, expected) || valid;
	}
	if (!valid)
		throw new ContractError('signature_invalid', 'The original request bytes did not match the Voicely signature.');
	const parsed = parseJson(raw.toString('utf8'));
	if (parsed === undefined)
		throw new ContractError('event_invalid', 'The signed Voicely event is malformed.');
	const event = object(parsed);
	if (!event || event.id !== id || event.account_id !== account || event.api_version !== '2026-11' ||
		typeof event.type !== 'string' || !events.includes(event.type) || !object(event.data))
		throw new ContractError('event_invalid', 'The signed event does not match the configured account, event type or envelope.');
	return event;
}

function jsonObject(value: unknown, field: string): IDataObject {
	const result = object(typeof value === 'string' ? parseJson(value) : value);
	if (!result) throw new ContractError('mapping_invalid', 'Enter a JSON object for ' + field + '.');
	return result;
}

const types = {
	string: (value: unknown) => typeof value === 'string',
	number: (value: unknown) => typeof value === 'number' && Number.isFinite(value),
	boolean: (value: unknown) => typeof value === 'boolean',
};
const privateField = /(?:^|_)(?:pin|passcode|password|secret|token|credential|hash|ssn)(?:_|$)/;
const reservedFields = ['found', 'verified', 'confirmed', 'verification_ref', 'constructor', 'prototype'];

export function lookupReply(found: unknown, fields: unknown, record: unknown, bytes: number): IDataObject {
	if (typeof found !== 'boolean')
		throw new ContractError('found_invalid', 'Map Found to a Boolean value.');
	if (!found) return checkedReply({ found }, bytes);
	const mapping = jsonObject(fields, 'Caller-Safe Field Types');
	const source = jsonObject(record, 'Mapped Record');
	const result: IDataObject = { found };
	for (const [index, [name, type]] of Object.entries(mapping).entries()) {
		const field = 'Caller-safe field ' + (index + 1);
		if (!/^[a-z][a-z0-9_]{0,39}$/.test(name) || reservedFields.includes(name) || privateField.test(name))
			throw new ContractError('field_invalid', field + ' has a disallowed name.');
		if (typeof type !== 'string' || !Object.hasOwn(types, type))
			throw new ContractError('field_type_invalid', field + ' must declare string, number or boolean.');
		if (!Object.hasOwn(source, name)) continue;
		const value = source[name];
		if (!types[type as keyof typeof types](value))
			throw new ContractError('field_value_invalid', field + ' must be a ' + type + '.');
		result[name] = value;
	}
	return checkedReply(result, bytes);
}

export function verificationReply(verified: unknown, bytes: number): IDataObject {
	if (typeof verified !== 'boolean')
		throw new ContractError('verified_invalid', 'Map Verified to a Boolean value from your caller check.');
	return checkedReply({ verified }, bytes);
}

function checkedReply(result: IDataObject, bytes: number): IDataObject {
	const reply = { result };
	if (!Number.isSafeInteger(bytes) || bytes <= 0)
		throw new ContractError('response_budget_invalid', 'Set the response byte limit to the configured Suite lookup budget.');
	if (Buffer.byteLength(JSON.stringify(reply)) > bytes)
		throw new ContractError('response_too_large', 'The compact response exceeds the configured Suite byte limit.');
	return reply;
}

export function matchesCallFilters(
	data: IDataObject, agent: string, did: string, callDirection: string,
): boolean {
	return (!agent || data.agent_id === agent) &&
		(!did || (typeof data.called_number === 'string' && e164.test(data.called_number) && data.called_number === did)) &&
		(!callDirection || direction(data.direction) === callDirection);
}
