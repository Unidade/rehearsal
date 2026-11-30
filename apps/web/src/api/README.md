# Browser API operations

One module per API domain, mirroring `apps/api/src/modules`. Each exported
function names one Fastify endpoint, sends the declared wire shape, and parses
the answer with the shared contract from `@rehearsal/shared/contracts/<domain>`.
None of them decides anything: domain rules stay in Fastify.

Every operation returns a `RehearsalApiResult` from
[`lib/api-client.ts`](../lib/api-client.ts), the only module that calls
`fetch`. A caller that branches on a coded failure narrows it with
`narrowRehearsalApiDomainFailure(failure, <Domain>HttpErrorResponseSchema)`;
loaders and forms that only display a failure use `requireRehearsalApiData`.

Fastify rejects unknown command fields, including nested ones, with 400.
Unexpected faults carry only `{ message: "Internal server error" }` with status
500: a displayable failure, never a code to branch on.
