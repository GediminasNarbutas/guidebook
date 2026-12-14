# Claude Code examples

You copy these files yourself. An agent never edits Claude Code settings.

## settings.local.example.json

Goes to `.claude/settings.local.json`: your own, uncommitted settings for one project. If the file exists, add the lines you want to its `permissions.allow` list. Each line stops Claude Code's permission prompt for matching Bash commands. The guard hook still runs in front of them, and what it asks or blocks stays asked or blocked. Commands run through PowerShell are not covered.

```json
{
  "permissions": {
    "allow": [
      "Bash(git status *)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(git add *)",
      "Bash(git commit *)",
      "Bash(npm test)"
    ]
  }
}
```

### `Bash(git status *)`

- Does: allows `git status` with any options.
- Lets the agent do unasked: list changed, staged and untracked files.
- Check before copying: low risk; it only reads.

### `Bash(git diff *)`

- Does: allows `git diff` with any options.
- Lets the agent do unasked: read changes. With `--output=<file>` it can also write a file.
- Check before copying: that your git settings name no external diff program you do not trust.

### `Bash(git log *)`

- Does: allows `git log` with any options.
- Lets the agent do unasked: read history. With `--output=<file>` it can also write a file.
- Check before copying: that the history holds nothing the agent should not read.

### `Bash(git add *)`

- Does: allows `git add` with any options.
- Lets the agent do unasked: stage any file, also ignored ones when forced.
- Check before copying: that secrets and local files are listed in `.gitignore`.

### `Bash(git commit *)`

- Does: allows `git commit` with any options.
- Lets the agent do unasked: commit what is staged, which also runs your commit hooks. It can also amend the last commit.
- Check before copying: read your commit hooks. The guard blocks skipping them.

### `Bash(npm test)`

- Does: allows exactly `npm test`, with no extra arguments.
- Lets the agent do unasked: run whatever the `test` script in `package.json` is, including a script the agent has just edited.
- Check before copying: read the script. Leave the line out if you would not run an unreviewed change to it.

## CLAUDE.block.md

Goes into the project's `CLAUDE.md`, between your own text. Setup writes the same block from your answers. Edit the values to fit your project.

```markdown
<!-- guidebook:start -->
## Project

- Stack: node 26
- Check: `npm test`
- Install: `npm ci`
- Test: `npm test`
- Domain rules: none
<!-- guidebook:end -->
```

### `<!-- guidebook:start -->`

- Does: marks the start of the block guidebook looks after.
- Check before copying: keep it exactly, on its own line.

### `## Project`

- Does: heading for the project facts.
- Check before copying: that your `CLAUDE.md` has no other section of this name.

### `- Stack: node 26`

- Does: tells the agent the language and runtime version.
- Check before copying: write your own stack and version.

### ``- Check: `npm test` ``

- Does: tells the agent which command runs every local check.
- Check before copying: keep it equal to `check` in `.guidebook/config.json`.

### ``- Install: `npm ci` ``

- Does: tells the agent how to install dependencies.
- Check before copying: that the command suits your lockfile. Install scripts of dependencies run with it.

### ``- Test: `npm test` ``

- Does: tells the agent how to run the tests.
- Check before copying: write your own test command.

### `- Domain rules: none`

- Does: holds the hard rules of your domain, such as data safety limits.
- Check before copying: replace `none` with your rules as an indented list, or keep it.

### `<!-- guidebook:end -->`

- Does: marks the end of the block.
- Check before copying: keep it exactly; put your own notes outside the two markers.
