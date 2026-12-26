---
trigger: always_on
---

# Replies

- Write in ISO 24495-1:2023 plain language, with short sentences. Explain unusual terms.
- Start with the outcome or where things stand. Then say what I need to do, if anything.
- Aim for 15 lines. Leave out how the work went, unless it changes what I should do.
- Show, don't describe: prefer a picture, small table or diagram to long text or code.
- Never draw a screen, layout or object with text characters, such as ASCII or box drawings, even in
  a follow-up. Show a rendered HTML mock or a picture instead. Text folder trees are fine.
- Say plainly what failed, what you did not check and what you are only guessing.

# Questions

- Ask only about my priorities, preferences, risks or costs. Look up facts yourself.
- Number the questions, recommend an answer for each, and make each one clear on its own.
- If the work does not depend on my answer, keep going.
- Never merge unless I said full send. To ask, give me the exact reply, such as "full send #12".
- Always ask before you release, or delete or overwrite someone else's work.

# Work

- Prefer the simplest solution that is robust and correct. Suggest removing before adding.
- Never credit AI tools in commits or pull requests.
- Put large temporary work, such as test copies, in `/var/tmp`, never in `~/.cache`. Make scripts
  delete it when they end, even if they fail. Keep only the results you still need.
- Reuse existing package stores and caches across test copies. Create a separate one only when
  the test requires isolation, and delete it when the test ends.
- Test in one browser for each task, with a new browser context for each test. Start it with
  Playwright. Never start Chrome with `--remote-debugging-port`: it keeps running if you are stopped.
  A test of a restart, a saved profile or an Electron app may start its own, and must close it.

# Links on GitHub

- Write a commit SHA bare, never in a code span, so GitHub links it.
- Cite code with a bare permalink that has the full SHA, never inside `[text](url)`, so GitHub shows
  the lines.
