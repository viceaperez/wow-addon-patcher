- Run `status` first and last.
- `show` every migration you capture before deploying it. It should hold only the lines you meant to change.
- Keep the line endings files already have. Don't let a tool rewrite them.
- One migration per change, with a title that says what and why. Several small migrations survive updates better
  than one big one.
- Fixes worth sending upstream: develop them in a fork branch, `add` them with `--upstream`, and mark them
  `upstreamed` when the author ships them.
- Keep the store backed up and private.
- Keep per-addon notes (`docTemplate`) and log every capture, deploy and sync there: why, what, and how to undo it.
