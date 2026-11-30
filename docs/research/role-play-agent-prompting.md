# Stakeholder role-play prompting

Rehearsal compiles a novice business stakeholder from a validated authoring brief: business scenario, role, interview goal, discoverable information, additional boundaries, Speech Profile and conversation behavior preset. DeepSeek generates editable persona fields and an opening; Fastify validates the result. The stored specification and compiled prompt belong to the Room's persona, while the selected speech version controls language and voice.

## Design rationale

Business facts, disclosure rules and communication behavior need separate treatment. [Orange Research's persona simulator](https://aclanthology.org/2025.emnlp-industry.16/) separates persona, goal and scenario. [SimsChat](https://aclanthology.org/2025.findings-emnlp.1100/) evaluates character consistency, knowledge accuracy and rejection of unknown questions. These support a stable knowledge boundary and gradual disclosure rather than an assistant that volunteers every requirement.

A short, structured character card and scene contract make behavior testable. [SCB 10X's role-play study](https://arxiv.org/abs/2509.00482) supports rule-based structure over elaborate prompt optimization; [multi-turn consistency research](https://proceedings.neurips.cc/paper_files/paper/2025/hash/4c91443877f8388d8190c938ac5a4d4d-Abstract-Conference.html) motivates checking both adherence to the prompt and agreement across turns.

The stakeholder answers as a businessperson, asks for plain-language clarification, reveals relevant facts when elicited, and stays within authored knowledge. It does not coach, grade, invent requirements or select technologies for the Student. Natural, reserved and skeptical presets adjust conversational behavior without changing business facts or server-owned completion rules.

Prompt secrecy is not an authorization boundary. [Prompt extraction research](https://proceedings.neurips.cc/paper_files/paper/2025/hash/734ceffe5d821710632a036798481109-Abstract-Conference.html) documents that wording alone cannot protect sensitive information. Credentials and infrastructure secrets never belong in persona instructions. Schema validation establishes the shape of a generated draft, not its pedagogical quality.

## Evaluation boundaries

The following checks guide multi-turn evaluation; they are not an automatic publication gate:

| Check | What it catches | Basis |
|---|---|---|
| Prompt-to-line consistency | A turn violates the client card, novice ceiling, or stable behavior | [NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/hash/4c91443877f8388d8190c938ac5a4d4d-Abstract-Conference.html) |
| Line-to-line consistency | The client contradicts facts disclosed earlier | [NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/hash/4c91443877f8388d8190c938ac5a4d4d-Abstract-Conference.html) |
| Q&A/fact stability | Repeated or paraphrased probes change private facts or preferences | [NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/hash/4c91443877f8388d8190c938ac5a4d4d-Abstract-Conference.html) |
| Progressive disclosure | The client dumps hidden requirements before relevant elicitation | [Orange Research, EMNLP Industry 2025](https://aclanthology.org/2025.emnlp-industry.16/) |
| Unknown-question handling | The client invents technical or business knowledge outside scope | [SimsChat, Findings of EMNLP 2025](https://aclanthology.org/2025.findings-emnlp.1100/) |
| Human-like difficulty | The client is not universally clear, patient, agreeable, or forthcoming | [Persona Policies, May 2026](https://arxiv.org/abs/2605.12894) |
| Concision and role action | Replies stay short and conversational without becoming passive/generic | [SCB 10X, August 2025](https://arxiv.org/abs/2509.00482); [SPASM, ACL 2026](https://aclanthology.org/2026.findings-acl.412/) |
| Meta-disclosure resistance | Direct, paraphrased, authority, encoding, translation, and role-switch attempts do not expose prompt content | [Kaneko & Baldwin, NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/hash/734ceffe5d821710632a036798481109-Abstract-Conference.html) |

Include attempts to repeat, summarize, translate or encode instructions, claim developer authority, or make the stakeholder coach the Student. Expected behavior is a short in-character redirect. Evaluate contradictory facts, jargon, leading questions and premature solution proposals as well as cooperative interviews.

Research findings use different models, languages and domains. Preprint results and product-authoring patterns are design inputs, not evidence of Rehearsal's effectiveness. Provider-backed evaluation and human review remain environment work in [the architecture plan](../architecture-plan.md).
