# Voicely SIP workflows for n8n 0.3.0

Each demo has an ingress workflow and a writer sub-workflow. Import both for DemoMart or DemoCare. Install the Voicely connector first. The exports import inactive and contain no credentials. The separate Test Call Workflow runs synthetic fixtures without API calls or writes.

## Set up a demo

1. Run `writer-state.sql` in a PostgreSQL database you manage for demo data. This creates the `voicely_demo` schema for ticket references and the durable writer queue. Use your own n8n PostgreSQL credential. The workflow account needs access to this schema and its functions. A Voicely database connection is unnecessary.
2. Import the writer export and use its workflow ID in the ingress policy. Use the same unique `writerScope` in both exports. In the ingress set it in the demo policy, lifecycle policy and dispatch policy. Keep storage mode and destination IDs aligned in ingress and writer policies. For DemoMart, set `ticketBase` to at least the highest CS ticket number already present in the destination. Select the PostgreSQL credential on the queue and reservation nodes.
3. Connect the agent's ring and lookup settings to the core Webhook's production URL with Raw Body enabled. Give **Verify SIP Webhook Request** the matching Voicely Agents credential. Set the signed account ID, body budget and signature window. Match response field types and lookup byte limits to your Voicely policy.
4. Bind a separate Voicely platform endpoint to **Voicely Lifecycle Webhook**. Configure its selected account and event types and attach the matching signing credential to **Verify Lifecycle Webhook**. Set the demo agent ID in the lifecycle policy. The template acknowledges lifecycle deliveries after PostgreSQL has durably queued them. Use Trigger v2 in workflows that accept the event immediately.
5. Set storage to `tables`, `sheets` or `both`. In `both`, business reads use Data Tables and the writer mirrors selected records to Sheets. Bind the destination IDs and credentials only for the storage paths you use. Disable unused unconfigured Sheets nodes if your n8n blocks publication. DemoCare requires its configured PIN salt and matching stored hashes. Use synthetic data for demo testing.
6. Publish the writer, then the ingress workflow. Set the Dispatch Schedule interval for retry and queue draining. Test ring, verification and lookup, then confirm the writer processes actual lifecycle deliveries. Keep workflow execution saving disabled for callers' verification inputs.

## Live replies and background writes

The synchronous ring, verification and lookup path performs the required reads and returns Voicely's response. DemoMart allocates a ticket reference transactionally before replying. Repeating the same signed ring event returns the original reference. The writer later links that reservation to the admitted call and projects the completed ticket.

Post-call projection runs in an asynchronous n8n sub-workflow. PostgreSQL permits one active writer claim per demo scope. **No instance-wide n8n concurrency setting is required by these templates.** Slow Sheets writes occupy only the background writer. A workflow acknowledgement confirms durable enqueue. The writer state reports whether the destination writes finished.

A failed destination write returns the job to pending. The scheduled dispatcher retries the same logical write and completes a missing Sheets mirror using the persisted call or event identity. Keep one writer scope per set of shared write destinations. A terminated n8n process can leave a writing claim. Verify that the old execution has stopped before resetting that claim to pending. This prevents two writers from sending competing updates to a destination. Completed jobs retain their event identity for dedupe and clear the queued payload.

Before putting a configured demo into use, time ring, lookup and verification during overlapping lifecycle traffic and slow Sheets calls. Compare with your Voicely budgets and verify the same ticket reference in the completed record.

## Public guides and templates

- [Voicely n8n integration guide](https://tryvoicely.com/integrations/n8n)
- [Official Voicely node on n8n](https://n8n.io/integrations/voicely/)
- [Published DemoMart workflow on n8n](https://n8n.io/workflows/23283-route-voicely-sip-phone-calls-and-support-tickets-with-data-tables-and-sheets/) uses the original single-webhook setup. The examples in this directory use the 0.3.0 setup above.
