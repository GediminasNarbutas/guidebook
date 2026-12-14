# Known limits of the guard

- Asked at every level: built by expansion or history, a computed PowerShell call, a code runner without inline code or a script path, a file written and run in one command, a write into `.git/`, a git setting or variable naming a program, a push retargeted earlier in it, a name bound to git or gh, `@args` splats, run-time targets.
- Such a command, or one naming git or gh with a runner, a non-text pipe, `<`, `&` or subshell, is blocked when its text holds a force-push, default-branch push or check skip, quotes included. A split marker (`${b}in`) is asked.
- `sed -i` passes only in Bash and in a repository, as a text edit: literal `s`, `d` and `p` commands on literal paths inside the project and outside `.git`, `.claude` and `.guidebook`. It is asked with a backup suffix, `-f`, any other sed command or flag (`e`, `w`, `r`, `a`), a `cd` elsewhere, a link or search path set beside it, or when the same command also runs the file or hands it to a program. An indirect run is not seen: a config, module or git hook that a later program loads (`package.json`, then `npm test`), or a path glued to a short option (`node -rx.js`).
- Inline `node -e` and `python -c` code that only computes or reads a file passes with `*`, `?`, `[`, `]`, `%`, `!` or `{` in it. With such a character it is asked when it holds a word that can load, run or write something (also harmless uses, such as `regex.exec`, `process.stdout.write` or an import other than `re`, `json`, `sys`, `math`), git or gh text, `$`, or a file written beside it. Without one it is not checked for programs it starts, and names put together at run time are not seen. Other runners are asked as before.
- Not seen: a script written earlier (it can push, or change the config or trust record), an earlier alias, an encoded payload, a custom hooks directory. Server branch protection is the backstop.
- A sensitive `gh api` write is matched by path and name only; with the pasted `gh api` line no second prompt is behind it.
- The subagent rule rests on `agent_id`, observed, not documented.
- Mentions in a plain command (`echo`, a commit message) are ignored.
- Only shells and the four edit tools are watched.
- Not caught: a protected name built inside interpreter code (`node -e`, `python -c`), and `git checkout`, `stash` or `reset` that does not name the file (it can bring back an old config, which grants only what the trust record grants).
- Not caught: a whole-folder copy (`cp -r`, `rsync`) over `.claude` or `.guidebook`, and PowerShell `*/config.json` wildcards.
