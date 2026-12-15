import { COMMANDS, helpDocument, helpText, parseArgs, wantsJson } from './args.mjs';
import { evaluateCommand, indexCommand, nextIdCommand, showCommand, updateCommand, validateCommand } from './commands.mjs';
import { errorDocument, renderJson, renderToon } from './output.mjs';
import { loadTree, UsageError } from './tree.mjs';

export function run(argv, io) {
  const json = wantsJson(argv);
  const fail = (error) => {
    const known = error instanceof UsageError;
    const doc = errorDocument({ code: known ? 'usage' : 'operational', message: error.message, hint: error.hint });
    if (json) io.stdout(renderJson(doc));
    else io.stderr(`error: ${doc.error.message}\n${doc.error.hint ? `hint: ${doc.error.hint}\n` : ''}`);
    return 2;
  };
  try {
    const parsed = parseArgs(argv);
    if (parsed.help) {
      io.stdout(parsed.format === 'json' ? renderJson(helpDocument(parsed.command)) : helpText(parsed.command));
      return 0;
    }
    const { command, options, positionals } = parsed;
    const handler = COMMANDS[command].handler;
    const tree = loadTree(options['--root'] ?? io.cwd);
    if (tree.diagnostics.length > 0 && command !== 'validate') {
      const body = { ok: false, command, diagnostics: tree.diagnostics };
      io.stdout(json ? renderJson(body) : renderToon({ ...body, next: ['fix the diagnostics (node stratosphere.mjs validate), then retry'] }));
      return 1;
    }
    const result = handler(tree, options, positionals, io);
    io.stdout(json ? renderJson(result.json) : renderToon(result.toon));
    return result.exit ?? 0;
  } catch (error) {
    return fail(error);
  }
}

COMMANDS.index.handler = (tree, options) => indexCommand(tree, options);
COMMANDS.show.handler = (tree, _options, positionals) => showCommand(tree, positionals);
COMMANDS.validate.handler = tree => validateCommand(tree);
COMMANDS['next-id'].handler = (tree, options) => nextIdCommand(tree, options);
COMMANDS.evaluate.handler = (tree, options, _positionals, io) => evaluateCommand(tree, options, io);
COMMANDS.update.handler = (tree, options, _positionals, io) => updateCommand(tree, options, io);
