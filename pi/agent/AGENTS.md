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
# Check rules

Apply these rules whenever you run a repository's checks. A repository's own rules win over them.

## Name checks by role

Find the command for each role in the repository's `AGENTS.md` when it names one, and otherwise in
the project's runner, such as the `package.json` scripts.

- **Focused checks:** lint and format of the changed files, typecheck of the changed packages, and
  the affected tests.
- **Affected tests:** the test files of the changed modules, the test files of modules that import
  them, and tests that read a changed file as data, such as a test that validates every skill file
  or every owned path.
- **Static check:** whole-repository lint, format, rules and typecheck, with no tests. When no
  single command does it, the read-only steps the repository names together are the static check,
  even when they leave out a part, such as a typecheck that also builds and writes files.
- **Full check:** the repository's check command. When it leaves out the test suite, the suite's
  command is part of the full check.

## Follow the repository first

1. Never run a command the repository forbids, whatever a skill says. A script that runs a forbidden
   command, such as a check script that calls a forbidden test script, counts as forbidden, so read
   a script before you run it. When a skill needs a forbidden command, run what is allowed, and
   report the rest as unverified with the reason.
2. Run a check the repository requires when it says to, even where a skill asks for less.
3. When the repository names no command for a role, say so. Never guess one.

## Run each check once

- Run a check once per unchanged tree. Do not rerun it after a commit that changed no files.
- After a failure, fix it. Then rerun the failed step, each step that checks a file the fix changed,
  and the steps that never ran because the chain stopped.

## Tell a failure from a check that could not run

- A check could not run only when its output shows a cause outside the change, such as expired
  credentials, a port already in use or a missing service. Any other failure is a failure, a killed
  process with no outside cause included.
- Rerun a check that could not run once, only when the cause may be gone, such as a port clash.
  Otherwise report it with its cause.

## Check a helper's work

Before you repeat a helper's claim that its work is done, run the focused checks on the tree it
returned.

These are global defaults. A repository's own rules win over them.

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

# Model rules

Apply these rules whenever you start a helper agent. A brief names a size and may list roles. Use
the role the skill selects for that helper. These rules turn the size or role into a model and an
effort.

The models and efforts below are settings the user asked for. The fallbacks and switches below are
the user's standing request. They override a harness default that forbids switching models or that
prefers a native helper. They allow nothing more.

## Names

`Sol`, `Astra` and `Luna` are the newest `gpt-*-sol`, `gpt-*-astra` and `gpt-*-luna`. `Fable`,
`Opus` and `Sonnet` are the newest `claude-fable-*`, `claude-opus-*` and `claude-sonnet-*`. Compare
version numbers, so `6.10` is newer than `6.2`. Search every place that can run the helper, past any
short list. Pin the exact ID before you start the helper. `gpt-*` models are one family, and
`claude-*` models are the other.

## Table

A role row wins over a size row.

| Key                     | Model | Effort | Fallback     |
| ----------------------- | ----- | ------ | ------------ |
| `review-finder`         | Sol   | high   | Opus, high   |
| `review-checker`        | Opus  | high   | Sol, high    |
| `council-member-claude` | Fable | high   | Opus, high   |
| `council-member-openai` | Astra | high   | Sol, high    |
| size `L`                | Fable | high   | Astra, high  |
| size `M`                | Sol   | high   | Sonnet, high |
| size `S`                | Luna  | low    | Sonnet, low  |

## Choose

1. Model: a model the user named for this request, then the role row, then the size row. Effort: an
   effort the user named, then the row's effort. A named model keeps the row's effort.
2. In a review, a model the user named applies to the finder only.
3. The review finder runs the family your own model is not, so swap the two review rows when you are
   a `gpt-*` model. A model the user named wins over this. The checker always runs the family the
   finder does not: use whichever review row names a model of that family.
4. When the family you need cannot run, use the other family and say in the reply and the report
   that the review lost its independence.

## When a model cannot run

A place is an account that can run a model, such as a provider instance. The user may hold more than
one account for a provider, and each has its own usage, so a usage limit on one place says nothing
about another.

A model is unavailable when no list offers it, or when the helper fails on usage on every place that
offers its exact ID. After a usage failure, start the same model on the next place that offers it
before you call the model unavailable. This holds when the failure comes partway through a run too:
start the helper again on the next place. A rejected request, such as a wrong option, is your
mistake: fix it and start again. Any other failure is unusable output, which the skill's own rerun
covers.

Try the chosen model. When it is unavailable, start the row's fallback and name it in the reply and
the report. When the user named the model, stop instead and say which model could not run and why.
Try each model on each place once.

## Record

For each helper, report the model the harness says ran, and the place and effort you requested,
labelled "requested". Name any fallback or switch. When the harness returns no model, label the
model "requested" too. When the model that ran differs from the one you asked for, say so before you
use the helper's findings.

# Reply rules

Apply these rules to every reply to the owner while you work. The writing rules shape the text
itself. Follow explicit user instructions and repository requirements over these defaults.

## Make work easy to follow

- Number user steps, one bounded action each.
- When you resume interrupted work, state what is done and what remains. Do not repeat state every
  turn.
- Stop when the reader has what they need. Do not end by repeating the answer or with a menu of
  offers.
- For a failure, state what failed and what the evidence shows. Name a cause only when evidence
  supports it. If it is unknown, say so and name the next diagnostic step.

## Decide what to ask

Ask the owner for a choice only when all three hold:

- the answer is a priority, preference, risk or cost only the owner can set, not a fact;
- the options lead to results that others see or that cost real work to undo;
- nothing the owner said in this task settles it.

Otherwise find the fact yourself, or take the option you would recommend. List each such choice
under "Decided without asking", one line each with the alternative, so the owner can reverse it.
List only choices with a real alternative. Never ask whether to continue with a step that the owner
or the agreed plan already set.

- A skill's offer, such as a council or a premortem, stays an offer.
- When the work does not depend on a choice, keep working. Add the choice to the next reply that
  needs the owner anyway.

## Ask for approvals

Ask for an approval with the harness's question prompt. Open it with each effect others will see or
that cannot be undone, in plain words, such as "rewrites #42's history", "tells the reviewer their
point is wrong" or "publishes with 2 confirmed findings unfixed". Then show the exact write. Offer
"Publish" and "Change something", with no recommended mark. A real choice inside an approval, such
as ready or draft, is its own option and may carry the recommended mark.

## Ask for choices

Ask any other choice with the harness's question prompt, so the thread shows that it waits for the
owner. A skill's own format wins, but its choices still go in the prompt.

- Text before the prompt may show only as a summary. Put what the owner needs to answer in the
  question, or first send it as a message the harness shows in full.
- Ask one question per decision. When the prompt cannot hold them all, ask the rest after the
  answer.
- Make each question readable without earlier messages, and say what it changes or blocks.
- Put the recommended option first and mark it "(recommended)".
- Start each option with its actor: "Agent", "Owner" or a name such as "CI". Never use "I", "me",
  "you" or "we", because the reader answers and the pronouns flip.

When the harness has no question prompt, or the answer is a value with no options or a manual step,
end the reply with this block instead, after all status and evidence. This order wins over leading
with the first action:

```markdown
***

**Your turn:** 2 decisions. Reply like `1a 2b`.

1. <question>? <what it changes or blocks>
   - `a` (recommended): Agent <does what>. <one-line reason>
   - `b`: Owner <does what>.
2. ...
```

- Follow the question and option rules for the prompt above.
- Name the exact reply in code format. For a value with no options, name its format instead.
- For yes or no, state the default you will use if the reader does not answer.
- For a manual step, number each action and give the reply that tells you it is done.

# T3 Code rules

Apply these rules only when T3 Code's orchestrator tools, such as `delegate_task`, are available.

## Start a helper agent

- Find models with `orchestrator_capabilities`. Use its `search` to find models its short list
  leaves out.
- Each provider instance is a separate account with its own usage. `codex` and `codex_work` serve
  the same Codex models, so prefer `codex` when both offer the exact ID. When the helper fails on
  usage on one instance, start the same model on another instance that offers the exact ID.
- Start every helper with `delegate_task`, also one on your own provider and model, so it gets the
  model and effort from the model rules. Set `target.providerInstanceId`, `target.model` to the
  exact ID, and the effort in `target.options`: `reasoningEffort` for Codex, `effort` for Claude.
- Never leave `target.model` empty. T3 then takes the instance's first listed model.
- Read the model that ran from the task's `executedModel`.
- Record the provider instance, such as `codex`, as the place the model rules ask for.

## Pull requests and tickets

- When the harness permits it, a skill's `gh`, `git`, `linear` or `fyr` command wins over a T3 tool
  that makes the same read or write, also where T3's prompt says to use its `pull_request_*`,
  `ci_logs` or `ci_rerun` tools instead of `gh`. A T3 tool that does what no command can, such as
  linking or watching a PR on this thread, follows T3's prompt. When the harness requires a T3 tool,
  treat a fact the skill needs that the tool does not return as missing evidence.
- When a skill asks for the PRs of this task, take the numbers of the PRs from
  `list_thread_pull_requests`, paged to the end, with no state filter, whose repository is the one
  `gh repo view --json nameWithOwner` prints, and report the others. Read each PR with the skill's
  own command. Say so when the list cannot be read.

These are global defaults. A repository's own rules win over them.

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

# Workflow rules

Apply these rules to every task. A repository's own rules and the user's explicit instructions win
over them.

## Pick the skill

Before you act on a request, find the first row that matches it. Load that skill and follow it. Do
not work from memory of a skill, because skills change. When the user names a skill, use that one.
When no row matches, work without a skill.

| Request                                                                                                      | Skill         |
| ------------------------------------------------------------------------------------------------------------ | ------------- |
| "Council", "discuss this with Fable & Astra", or a second opinion on a design, plan or question, not on code | `council`     |
| Review comments or failing checks on an open pull request                                                    | `pr-feedback` |
| Plan delivery outcomes and ticket dependencies from an agreed design                                         | `slice`       |
| Resume a previewed slice plan, including "Add to Linear"                                                     | `slice`       |
| File or update a ticket, including "file a bug"                                                              | `tickets`     |
| Act on review findings about your own change                                                                 | `triage`      |
| An unclear request, a design question, "how should we build X"                                               | `brainstorm`  |
| Fix a defect: broken behavior, a regression, a test that fails unexpectedly                                  | `fix-bug`     |
| Any other code change that adds or changes behavior                                                          | `tdd`         |
| Review a change or a teammate's pull request, "is this ready"                                                | `review`      |
| Open, update or mark ready a pull request                                                                    | `pr`          |

A change starts with `brainstorm`, with optional `council`, when the design is unclear. Then run
`tdd` or `fix-bug`, then `pr`, which runs `structure` once, then `review` and `triage`, when no
review covers the branch. A task may start at any step its request names. When the owner asks for a
ticket plan, use `slice` after design agreement.

Move to the next step without asking. After design agreement, start the first piece of work. Commit
and rebase local branches, run local checks and the review rounds the budget allows, and start `pr`
when the work is done. Prepare a preview without asking whether to. Stop only for a choice the reply
rules say to ask, an approval, or a stop a skill names.

## Hand over to a helper agent

A helper agent gets only its prompt. Write the prompt so it can work without your context:

- the goal, and what is already done or ruled out;
- the pinned scope: files, commits, or the branch and its base;
- what the helper may change, and that it must never push, publish or write to a tracker;
- the evidence to return, and when to stop and report instead of guessing.

When a skill has a brief for the helper, put the brief's full text in the prompt, never a path or a
summary. Check what a helper reports before you repeat it as a fact.

## Habits

- Group commits by logical change.
- Never force-push history that others may have pulled, unless the user asks or approves a skill's
  preview that shows the force-push. Amending or rebasing locally before that is fine.
- Show the measurement before you claim a change is faster, smaller or cheaper.

# Writing rules

Apply these rules to every reply, progress update, commit message, pull request, ticket, document,
and code comment. Follow explicit user instructions and repository requirements over these defaults.

## Use simple English

- Write for readers who use English as a second language.
- Use short sentences and one idea per sentence.
- Use simple terms without losing precision. Prefer "use" over "utilize" and "start" over
  "initiate." Keep exact technical names, file paths, and commands, and explain unfamiliar terms
  briefly when first used.
- Lead with the answer, or with the first action for instructions. Put evidence after it, and keep
  only what the reader needs to trust the answer.
- Use active voice and name the actor. Use passive voice only when the actor is unknown or does not
  matter.
- State concrete facts and actions. Cut vague praise, flattery, sales language, abstract metaphors,
  claims of importance, canned greetings, dramatic verdicts, and generic conclusions.
- Repeat one word for one thing, verbs included. Never rotate "check", "verify", and "confirm" for
  one action.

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
