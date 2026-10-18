# Junior

A tiny AI pair-programmer. It reads the files you changed in your git working
tree, asks a model to fill in the blocks you marked, writes the answer back and
commits it.

## Blocks

Mark anything you want written for you with a block:

```
={ write a README for this code in README.md }=
```

The model replaces the whole block (markers included) with its edit.

## Usage

```js
import Junior from './index.scratch.js';

await new Junior () .main ( ... process .argv .slice ( 2 ) );
```

* `--dry-run` prints the commit message and the files that would change, and
  writes nothing.
* Every other argument is passed to `git status` as a pathspec, so you can limit
  the run to a folder or a file.

## What it does

1. Finds the repository root with `git rev-parse --show-toplevel`.
2. Lists changed files with `git status --short -z`, skipping submodules,
   untracked files and deletions.
3. Sends `{ instructions, files, commit }` as JSON to the chosen provider.
4. Parses the JSON reply, writes each file back, then `git add` and `git commit`
   with the returned message.

Paths that resolve outside the repository are refused.

## Requirements

* An `instructions.md` file next to the module; its content is sent as the
  system prompt.
* `git` available on the `PATH`.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `JUNIOR_PROVIDER` | `claude` | `claude`, `gemini` or `openAI` |
| `JUNIOR_MAX_TOKENS` | `32000` | token cap (Claude) |
| `ANTHROPIC_API_KEY` | — | needed for `claude` |
| `OPENAI_API_KEY` | — | needed for `openAI` |
| `GOOGLE_API_KEY` | — | needed for `gemini` |

Models used: `claude-opus-5`, `gemini-flash-latest`, `gpt-5.2`.
