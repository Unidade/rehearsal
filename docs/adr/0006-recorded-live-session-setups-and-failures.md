# Published Rooms pin speech configuration; attempts record failures

Authoring selects a Speech Profile identity. Publication pins its current immutable version on the Room configuration: providers, models, voice, language, generation limits, turn handling and retry budgets. Every attempt resolves that version through its Rehearsal and Room, without a redundant version reference. The Agent reports its installed package versions once on the attempt.

Deploy provisioning creates versions rather than editing referenced pipelines. Published Rooms retain their configuration across reconnects, new Students and retries. Catalog changes affect subsequent publication. There are no per-attempt overrides or automatic substitutions of provider, model, voice or version.

A terminal failure is a separate one-to-one record with stage, stable code, speech-started flag, correlation id and time. Reporting it ends the attempt, including failures to persist transcript turns. The worker reports the stable code, stage and correlation id without the provider payload. The Rehearsal and stored Evidence remain available; explicit retry replaces the exact attempt without resetting time or replaying the greeting. Retries within an attempt follow its recorded provider budget.
