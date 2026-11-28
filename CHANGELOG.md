# Changelog

## 0.3.0

- Add opt-in Agents Trigger v2 for signed SIP, Website Calling and Suite platform events with agent, called-number and direction filters. Call Connected reports the SIP answer.
- Add Studio SIP call history and outbound acceptance with a required stable operation key, asynchronous transcription, account usage and scoped webhook operations.
- Add signed SIP request verification, typed lookup and verification replies, and a local synthetic Test Call Workflow.
- Reuse approved saved voice profiles for HTTP generation and conversion. Preserve existing Studio versions, credential names and legacy Trigger workflows.
- Include inactive DemoMart and DemoCare templates with separate synchronous and lifecycle entry points.
- See the [Voicely n8n integration guide](https://tryvoicely.com/integrations/n8n) for setup and examples.

## 0.2.1 (2026-11-04): review corrections and workflow improvements

- Add explicit API-consistent `/v2` TTS selection and streaming metadata while preserving original `/v1` Suite mappings and saved Legacy Model keys.
- Add Model Get Many, operation/model-filtered Voice Get Many, model-first speech options ordering and saved-workflow compatibility; preserve service-authoritative routing and voice selection.
- Consolidate the standalone Agents action into Studio v2 Agent, Call, Delivery, Subscription and Tool resources; retain the companion signed-event Trigger.
- Select Studio or Agents credentials by resource without changing service endpoints, billing or V1 contracts.
- Remove Page Size from Get Many; keep Return All/Limit and internal pagination, including agent-list limits.
- Move optional request identity, timeout, shared-call data, tool policy, transport and simplification settings into Options, with saved-value execution fallbacks and an explicit offline 0.2.0 migration helper.
- Move Trigger timeout and setup-event settings into Options.
- Set the Studio node metadata version to 1.0 as requested in the n8n review; runtime node versions 1 and 2 remain unchanged.
- Add focused structural, pagination, credential, option-precedence and workflow-migration regression coverage. No live-service or provider change.

## 0.2.0 (2026-10-30)

- Add Voicely Studio node version 2 for HTTP/WebSocket text-to-speech, speech-to-text, speech-to-speech and consented voice-profile management.
- Add Voicely Agents for agent discovery, completed-call metadata and permitted shared data, typed business tools, delivery status and controlled redelivery.
- Add Voicely Agents Trigger with public HTTPS subscriptions, HMAC signature/timestamp verification and rotation support for signed completed-call events.
- Add workflow-level STS preset/model selection and Custom style strength while retaining service-configured operational defaults.
- Include the reviewed browser workflow converter and document inactive, credential-free examples, including the Calling order-verification workflow and synthetic data.
- Preserve saved Voicely node version 1 operations, original credentials, HTTP/WebSocket behavior and existing service URLs.
- Document production suite setup, permission scopes, retry safety and test-versus-production webhook behavior. The generous builder trial remains inactive.

## 0.1.1 (2026-10-21)

- Enable native n8n AI Agent tool use, with a voice discovery example workflow.
- Document that the agent consumes voice JSON, not generated audio playback, and uses a separately configured chat model.
- Existing HTTP and WebSocket speech operations, credentials and billing remain unchanged.

## 0.1.0 (2026-10-21)

- Initial speech generation and complete voice catalog operations.
- API credentials, dynamic voice/model selection, binary audio and stable retry keys.
- Independent service URL and configurable concurrency/timeout without coded upper ceilings.
- Native WebSocket speech operation with final-frame validation, workflow cancellation, linked binary
  output, no automatic retry/fallback and no new runtime dependency or accounting layer.
- Indexed validation errors for empty or non-string workflow expressions before any paid submission.
- Importable HTTP and WebSocket workflow examples and test-gated provenance publication workflow.

### 0.2.1 refinement: model/language/voice

- Compact model discovery with optional detailed output.
- Model-specific Language Get Many and searchable TTS language selection.
- Voice discovery validates selected model and language; preserve legacy saved fields and routing.
- No new regular node, Page Size parameter, runtime dependencies or publication.

### 0.2.1 refinement: HTTP custom style

- Optional Custom Style Instructions for six supported canonical TTS models; HD and incompatible operations reject nonempty instructions.
- Preserve empty-style requests, existing usage units and request identity semantics.
- Defer new streaming UI/output scope; preserve saved WebSocket compatibility internally.

### 0.2.1 refinement: explicit STT timestamp handling

- Add optional Strict/Best Effort timestamp handling for STT inside Additional Options. Missing saved values remain Strict.
- Preserve every word in opted-in partial results; unsupported word times are null and quality warnings remain visible in JSON.
- Keep provider/model/language/diarization and legacy request identity behavior unchanged. Normal STT usage applies to an accepted best-effort result.
- Surface only fixed safe STT error explanations; no raw helper errors, automatic retries or public publication.
