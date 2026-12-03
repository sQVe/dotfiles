# Classifier models

In codemode scripts, use TypeSafe's direct Jev model for `models.classify()`:
`models.getModelOfType("classifier", "typesafe", "jev-latest")`. Fall back to
`openrouter/~typesafe/jev-latest` only when the direct call returns `stopReason: "error"`.

# Notification UI mock

The notification mock, in the `notification-ui-mock` worktree and the TMS-269 to TMS-271 slices,
exists to settle how the UI looks. Skip the code-quality and code-review passes on that work unless
the owner asks for one. Tests, typecheck, lint, and a browser pass still run, and the owner still
decides whether anything is pushed or published.

<!-- fyr:start -->
<!-- Generated from stomme v0.2.14 by `pnpm run rules:sync`. Do not edit. -->

These are global defaults. A repository's own rules, including its stomme block, win over them.

# Coding guide

Apply these rules to every file you write or edit, tests included. Language guides refine these
rules for their language. Follow explicit user instructions and repository conventions over these
defaults.

## Write straightforward code

- Before writing code, ask whether it needs to exist. Skip work for a need nobody has shown.
- Prefer deleting code over adding it.
- Use descriptive names. No abbreviations, even idiomatic: `getUserByIdentifier` not `getUsr`, and
  no `btn`, `cb`, or `errMsg`.
- Search for an existing helper before writing one. Reuse or extend it when it serves the same
  purpose.
- Use the standard library or an installed dependency before adding one.
- Fix a bug once at its root cause, in the function all callers share, not only the caller the
  report names.
- Parse untrusted values once at the boundary and pass trusted types inward. Follow
  [ADR 0005](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0005-results-and-parse-once.md) for results and parsing.
- Reject invalid states where they enter the system, and report the error there.
- Check each reason to reject in its own guard, with its own error message.

## Drop backwards compatibility by default

Follow [ADR 0008](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0008-backwards-compatibility.md) for compatibility and saved formats.

- On an interface change, update its callers in the repository and delete the old path.
- Do not keep deprecated aliases, optional parameters for the old call shape, branches for old
  config keys, or re-exports of moved symbols.
- Ask before choosing when something outside the repository may use the old surface: a published
  package, API, or CLI, a user config file, or data an earlier version saved.
- If deleting the old path is outside the task, say so instead of silently keeping both.

## Keep functions small

Follow [ADR 0009](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0009-advisory-review-signals.md) for size review signals.

- One function, one job. Split anything that does two.
- Review functions over 60 lines, files over 500 lines, and functions with more than 4 parameters.
- Keep related control flow and state together when splitting hurts traceability.
- Do not add inheritance or parameter objects only to meet a size threshold.
- Extract a phase or callback when its name and boundary make the caller clearer.
- Declare a helper before the function that uses it. Do not define one in the middle of unrelated
  steps.
- When a linter flags complexity, simplify first. Suppress narrowly with a comment explaining why.

## Separate logical steps

- Separate the logical steps in every function with one blank line, never two.

## Keep conditions short

- Join at most 3 checks in one condition and move the rest into named booleans or predicates, one
  per idea: `escapesRepository(file)` not `file === '..' || file.startsWith('../')`.
- Do not mix "and" with "or" in one condition. Name the inner group first.
- When a condition appears twice, replace both with one named predicate.

## Keep statements readable

- Give each statement one job. Split a line that computes a value and also decides what to do with
  it.
- Assign call chains and ternaries to named variables before using them in arguments, conditions,
  templates, or literals.
- Spread a ternary only for an optional property: `...(model === undefined ? {} : { model })`.
- Build lists with optional items step by step: `push` each in its own `if`, or spread a helper
  returning `[]` when absent.

## Comment only what the code cannot say

- Default to no comment or doc comment. Add one only when a reader would otherwise make a wrong
  change: a constraint, invariant, workaround, or surprising behavior the code cannot show.
- State the rule itself: never cite an ADR, ticket, PR, or review, and never describe the code's
  history.
- Never state a cause or measurement you have not checked in this session, even if a ticket says it.
- Never restate the name, type, or signature below the comment.
- Match the comment density and style already in the file.
- Keep required documentation and tool directives. Delete commented-out code and temporary notes.

## Write tests that can fail

Follow [ADR 0007](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0007-test-placement-and-fakes.md) for test placement and fakes, and
[ADR 0006](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0006-side-effect-records.md) for side-effect records.

- Make each test defend one observable behavior: an output, a state change, or an error. If you
  cannot say what breaks for the caller, do not write it.
- When code must refuse, assert the error and that nothing else changed.
- Do not assert inside a fake or callback whose errors the production code may catch. Record the
  value and assert after the call.
- Before refactoring, reuse useful coverage or add a characterization test or equivalence check of
  observable behavior that passes before and after. Do not force a failing test. For a rename, also
  check strings, docs, and serialized names.

## Decide when a module gets a property test

A property test generates inputs or call orders and checks one rule against each of them.

- Write a property test for a module when one of these triggers holds:
  - Its output depends on state from earlier calls, such as dedupe, retry, cancellation, ownership,
    or queues.
  - A bug in it was caused by event order.
  - One of its functions has a law: a round trip, idempotence, or agreement with a simpler oracle.
- When a trigger holds and you write no property test, state in one PR line why examples are enough.
- When no trigger holds, the PR needs no such line.

<!-- Generated from stomme v0.2.14 by `pnpm run rules:sync`. Do not edit. -->

These are global defaults. A repository's own rules, including its stomme block, win over them.

# TypeScript coding guide

Apply these rules with the [general coding guide](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/coding.md) to every TypeScript file,
tests included.

## Types

Follow [ADR 0005](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0005-results-and-parse-once.md) for results, errors, and parsing.

- Model variants as a discriminated union, not as a bag of optional fields or a second boolean that
  must stay in sync with the first.
- Use the simplest total type. Make a type stricter, such as `[T, ...T[]]`, only where the loose
  type forces a `!`, a cast, or a "should never happen" throw.
- Infer types from the repository's schema library, such as TypeBox `Static<typeof Schema>`, before
  you write a type guard by hand.
- A type guard must check every claim its type makes.
- Brand a primitive only when a concrete signature shows a real risk of mixing values up.
- Use `satisfies` instead of `as` to check a literal without widening it.

## Test placement

A unit test sits beside its owner as `<owner>.test.ts` or `<owner><Behavior>.test.ts`, following
[ADR 0007](https://github.com/sQVe/stomme/blob/v0.2.14/foundation/shared/adr/0007-test-placement-and-fakes.md).

A layer guide may narrow this rule.

# Writing rules

Apply these rules to every reply, progress update, commit message, pull request, ticket, document,
and code comment. Follow explicit user instructions and repository requirements over these defaults.

## Use simple English

- Write for readers who use English as a second language.
- Use short sentences and one idea per sentence.
- Use simple terms without losing precision. Prefer "use" over "utilize" and "start" over
  "initiate." Keep exact technical names, file paths, and commands, and explain unfamiliar terms
  briefly when first used.
- Lead with the answer, or with the first action for instructions. Put supporting evidence after it.
- Use active voice and name the actor. Use passive voice only when the actor is unknown or does not
  matter.
- State concrete facts and actions. Cut vague praise, flattery, sales language, abstract metaphors,
  claims of importance, canned greetings, dramatic verdicts, and generic conclusions.
- Repeat one word for one thing, verbs included. Never rotate "check", "verify", and "confirm" for
  one action.

## Make work easy to follow

- Number user steps, one bounded action each.
- When you resume interrupted work, state what is done and what remains. Do not repeat state every
  turn.
- Stop when the reader has what they need. Do not end by repeating the answer or with a menu of
  offers.
- For a failure, state what failed and what the evidence shows. Name a cause only when evidence
  supports it. If it is unknown, say so and name the next diagnostic step.

## Ask for decisions

A skill's own reply or question format wins over this section.

- Start a decision reply with one sentence of status, then the decisions. Put the report and
  evidence after them.
- Give each decision a number and one question. Make it readable without earlier messages. Do not
  refer to labels such as "the scope question."
- Say in one sentence what the decision changes or blocks.
- Give options as letters in a natural, stable order, mark your recommendation, and say in one line
  what each option does.
- For yes or no, state the default you will use if the reader does not answer.

## Cut what adds nothing

- Remove filler, repetition, and meaningless adverbs. Keep at most one hedge per sentence.
- State the point directly. Avoid "not just X, but Y", forced groups of three, and comparisons
  between things that do not share a useful scale.
- Name sources for attributed claims. Do not invent sources, measurements, or certainty.
- Do not repeat earlier messages unless something changed or the reader needs a short reminder.

## Keep formatting useful

- Use headings only when they help readers find information. Use sentence case.
- Use lists for comparable steps or items, and tables for real comparisons.
- Use bold sparingly. Avoid bold labels that repeat the text beside them.
- Use straight quotes. Avoid decorative emojis, em dashes, and arrow chains in prose. Split a
  sentence instead of replacing an em dash with another separator.
- Use colons before lists or examples, not to join unrelated thoughts.
- Tag every code block with a language.

## Match the document to its purpose

- Do not create a document just because code changed. Name its reader and question, and reuse an
  existing document that answers it.
- Include only details needed for that question. Follow the repository's guide or template for the
  document type.

## Keep the meaning

- Preserve claims, conditions, sources, intent, and real uncertainty.
- Preserve exact quotations, code, identifiers, commands, URLs, and required formats.

Before sending or saving text, review it silently and split any sentence past 25 words that carries
two ideas.
<!-- fyr:end -->
