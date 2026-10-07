# Review

A review of the project as it stands: a small CLI that collects the files changed in
the working tree, sends them to an LLM with `instructions.md`, writes back whatever
comes out and commits the result.

The idea is good and the whole thing fits in one file. Below is what I found, roughly
ordered by how much it hurts.

## Blocking bugs

### 1. `files` is declared twice in the same scope (`index.js`)

```js
const files = this .#files = stdout ... // outer scope of main ()
...
const { files, commit } = output;       // same function scope
```

Both are `const` in the body of `main ()`. This is a `SyntaxError` at parse time, so
the module never loads — the tool cannot run at all right now. Rename one of them
(`paths` / `sources` for the first, `edits` for the second).

### 2. `instructions` is not defined in `openAI ()` (`index.js`)

```js
return this .#openAI .responses .create ( {
  model: 'gpt-5.2',
  instructions,   // <- ReferenceError
  input
} )
```

It should be `instructions: this .#instructions`. `claude ()` and `gemini ()` do not
take the instructions either — they rely on them being embedded in the JSON payload
(`insstructions`), which is inconsistent between the three providers.

### 3. All three clients are constructed eagerly

`#claude`, `#gemini` and `#openAI` are class fields, so every `new Junior ()` builds
all three SDK clients even though only one is used. `new OpenAI` throws when
`OPENAI_API_KEY` is missing, so a user who only has an Anthropic key cannot start the
tool. Make them lazy getters, or pick the provider from an env var / flag and only
construct that one.

### 4. Typo in the payload key: `insstructions`

The field is misspelled in `index.js` and the misspelling is faithfully reproduced in
the prompt that gets echoed back. It works because the model is forgiving, but it is
noise and will confuse anyone reading the prompt.

## Correctness and robustness

### Parsing `git status --short`

```js
.split ( '\n' ) .map ( entry => entry .slice ( 3 ) )
```

Three problems:

* **Empty tree.** With no changes, `stdout` is `''`; `''.trimEnd().split('\n')` is
  `['']`, which becomes `''` after `slice(3)`, and then `cat ''` is spawned and an
  empty-named entry is sent to the model. Guard with an early return when there is
  nothing staged.
* **Renames.** A rename shows as `R  old -> new`; you end up with `old -> new` as a
  filename.
* **Quoting.** Paths with spaces, quotes or non-ASCII bytes are returned quoted and
  C-escaped by git. Use `git status --short -z` and split on `\0`, or set
  `core.quotePath=false`.

### Writing files through `bash -c`

```js
command ( 'bash', [ '-c', `cat - > ${ file }` ], { input } )
```

This is a shell injection by construction: the filename comes from `git status`
parsing and from the model's response, both untrusted. A file named
`a; rm -rf ~` would run. It also makes the tool depend on `bash` for no reason.
Use `fs.writeFileSync(file, input)`. The same applies to reading: `cat` via
`spawnSync` should be `fs.readFileSync`, which is faster and has no quoting issues.

Also worth checking that the model did not invent a path outside the repo before
writing — resolve each path and make sure it stays under the repo root.

### `import.meta.url` handling

```js
parse ( new URL ( import .meta .url ) .pathname ) .dir
```

`pathname` is percent-encoded and, on Windows, starts with a stray `/`. Use
`fileURLToPath` from `node:url`. The `instructions.md` read itself should just be
`readFileSync(new URL('./instructions.md', import.meta.url), 'utf8')`.

### `try`/`catch` is too wide

The `catch` wraps the model call *and* the file writes *and* the git commands, then
reports every failure as "my mind is not working well". A failed commit, a read-only
file or a bad `JSON.parse` all look the same. Wrap only the model call plus the parse,
and let the rest throw its own message.

### No validation of the model output

`JSON.parse(response)` assumes a bare JSON document. Models routinely wrap output in
```` ```json ```` fences or add a sentence before it. At minimum strip fences and
validate the shape (`files` is an object of strings, `commit` is a non-empty string)
before touching the working tree. Anthropic's tool-use / structured output would
remove the guesswork entirely.

### Exit codes and git results

* `server.js` sets `process.exitCode = -1`. Exit codes are unsigned bytes; `-1`
  becomes `255`. Use `1`.
* Only the `git status` call checks `status`. `git add` and `git commit` failures are
  silently ignored, so a failed commit still looks like success.
* `git add --all` is run *before* reading the files, which stages everything in the
  repo, not just what the user asked for. Combined with `--untracked-files=no` this
  means new files are staged by the first `add` and then do show up — the two flags
  work against each other.

### The streaming callback

```js
.on ( 'contentBlock', content => { ... contents .push ( content .text ) } )
.on ( 'message', () => resolve ( contents .join ( '\n' ) ) )
```

Joining blocks with `\n` inserts a newline that was never in the response; for a JSON
payload split across blocks this can only hurt. Join with `''`, or use the SDK's
`finalText()` / `finalMessage()` helper. There is also no `error`/`abort` handler, so
a failed stream leaves the promise pending forever and the process hangs. `max_tokens:
128000` is optimistic for a general-purpose default; it should at least be
configurable.

## Packaging

* `"main": "server.js"` contradicts `"exports": { ".": "./index.js" }`. `main` should
  be `index.js`.
* `"./*": "./*.js"` exposes every file in the package as a subpath. Harmless here, but
  `instructions.md` is not reachable through it and is loaded from disk anyway, so the
  wildcard buys nothing.
* `description` and `keywords` are empty, and there is no `README.md`, no `files`
  field and no `engines`. For something published under a scope these are cheap wins.
* `server.js` imports the package by name (`@faddymichel/junior`). Self-reference
  works because `exports` is declared, but `./index.js` is simpler and survives a
  rename.
* No lockfile is committed (`**package-lock.json` is ignored) while the SDK versions
  are caret ranges. For a CLI that executes model output, pinning would be prudent.
* `.gitignore` could use `.env`; the tool is built around API keys.

## Design notes

* The three provider methods have three different signatures and three different ways
  of receiving instructions. One small `#ask(prompt)` seam with a provider chosen at
  construction would remove the duplication and make switching models a one-line
  change.
* `#files` is stored on the instance but only used inside `main ()`; the local is
  enough.
* There is no dry-run. Given the tool overwrites files and commits automatically, a
  `--dry-run` that prints the diff and exits would make it much safer to try.
* Everything is committed in one go with the model's own message; no way to review
  before the commit lands. Consider staging only and letting the user commit, or at
  least `git stash`-ing / branching first.
* No tests at all. The `git status` parser and the response parser are both pure
  functions once extracted and are the two places most likely to break.
* Minor: the unusual spacing style (`this .#files`, `command ( 'git', [ ... ] )`) is
  consistent throughout, which is what matters, but it is worth adding an `.editorconfig`
  or a formatter config so contributors do not fight it.

## Summary

Fix the duplicate `files` declaration and the undefined `instructions` first — the
package does not currently load. After that, the highest-value changes are: replace
`cat`/`bash` with `node:fs`, make the clients lazy, validate the model's JSON before
writing anything, and check the exit status of every `git` call. The core idea is
small and sound; it mostly needs hardening around the edges where untrusted text
becomes filenames and shell commands.
