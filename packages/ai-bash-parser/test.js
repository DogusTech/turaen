const { test } = require('node:test')
const assert = require('node:assert/strict')
const { executeAndParseForLLM } = require('./index')

test('preserves a failed command and removes ANSI color codes from its diagnostic', async () => {
  const result = await executeAndParseForLLM(
    `"${process.execPath}" -e "process.stderr.write('\\x1b[31mmissing file\\x1b[0m'); process.exitCode = 2"`,
    __dirname
  )
  assert.equal(result.success, false)
  assert.equal(result.error_code, 2)
  assert.equal(result.stderr, 'missing file')
  assert.equal(result.working_directory, __dirname)
})
