import assert from 'node:assert/strict'
import type { InferErr, InferOk, Result } from 'better-result'

/** The success value of a domain command the test expects to be accepted. */
export function expectDomainResultValue<DomainResult extends Result<unknown, unknown>>(
  result: DomainResult,
): InferOk<DomainResult> {
  if (result.isErr()) assert.fail(`expected an accepted domain command, got ${(result.error as Error).name}`)
  return result.value as InferOk<DomainResult>
}

/** The expected failure of a domain command, narrowed to the error class the test names. */
export function expectDomainResultError<
  DomainResult extends Result<unknown, unknown>,
  DomainErrorClass extends abstract new (...args: never[]) => InferErr<DomainResult>,
>(result: DomainResult, domainErrorClass: DomainErrorClass): InstanceType<DomainErrorClass> {
  if (result.isOk()) assert.fail(`expected ${domainErrorClass.name}, but the domain command was accepted`)
  assert.ok(result.error instanceof domainErrorClass, `expected ${domainErrorClass.name}, got ${(result.error as Error).name}`)
  return result.error as InstanceType<DomainErrorClass>
}
