# ai-bash-parser

This Node.js utility in the [Turaen repository](https://github.com/DogusTech/turaen) executes a shell command and returns its working directory, output, duration and success state. On failure it also returns an error code and a diagnostic suggestion. ANSI color sequences are removed from the output.

```js
const { executeAndParseForLLM } = require('./index.js')
executeAndParseForLLM('git diff --check', process.cwd()).then(result => {
  console.log(result.success, result.stdout, result.stderr)
})
```

The command runs with the permissions of the calling process. Pass only commands you trust.
