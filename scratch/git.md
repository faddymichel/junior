# Git Reference

## How to print the current repository structure?

If only Git commands are available, you can list the repository’s file tree using Git’s built-in file listing.

### Basic

```bash
# list all tracked files (recursive) from the repo root
git ls-files
```

### Useful variations

```bash
# include untracked files as well
git ls-files --others --exclude-standard

# show tracked + untracked together
( git ls-files; git ls-files --others --exclude-standard ) | sort
```

## How to list the contents of each file?

If only Git commands are available, you can print file contents via Git object plumbing.

### Tracked files (at HEAD)

```bash
# print each tracked file's contents from the current HEAD commit
# (safe for filenames with spaces)
git ls-tree -r -z --name-only HEAD |
  while IFS= read -r -d '' f; do
    printf '\n===== %s =====\n' "$f"
    git show "HEAD:$f"
  done
```

### Tracked files (from index / staged)

```bash
# print each file as staged in the index
git ls-files -z |
  while IFS= read -r -d '' f; do
    printf '\n===== %s (staged) =====\n' "$f"
    git show ":$f"
  done
```

### Include untracked files (best-effort)

Git cannot read untracked file contents without using non-git tools (e.g., cat/sed) because the data isn’t in Git’s object database yet.

Workaround: temporarily add them to the index (without committing), then use the staged variant above.

```bash
# stage untracked files only (leave already-tracked files untouched)
git add -N .

# now you can print via the index (shows intent-to-add entries as empty until fully added)
git ls-files -z |
  while IFS= read -r -d '' f; do
    printf '\n===== %s (index) =====\n' "$f"
    git show ":$f" 2>/dev/null || true
  done
```
