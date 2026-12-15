import { UsageError } from './diagnostics.mjs';

export const FORMATS = ['toon', 'json'];

const GLOBAL = {
  '--root': { type: 'string' },
  '--format': { type: 'string' },
  '--help': { type: 'bool' },
};

export const COMMANDS = {
  index: {
    summary: 'Show the effective intent: purpose, layers, obligations and active entries.',
    usage: 'node stratosphere.mjs [index] [--feature SLUG]... [--full]',
    flags: { '--feature': { type: 'multi' }, '--full': { type: 'bool' } },
    help: [
      '--feature SLUG  add a feature layer to the selection (repeatable)',
      '--full          show every row and full text instead of a 10-row, 160-character preview',
    ],
  },
  show: {
    summary: 'Show one entry with its source, refinement ancestry and references.',
    usage: 'node stratosphere.mjs show ID',
    positionals: ['ID'],
    flags: {},
    help: ['ID  an entry ID such as STR-002, looked up across every layer'],
  },
  validate: {
    summary: 'Check YAML, schema and semantic rules; exit 1 when the intent is invalid.',
    usage: 'node stratosphere.mjs validate',
    flags: {},
    help: ['Diagnostics carry a stable code, file, optional pointer and ID (see docs/format.md).'],
  },
  'next-id': {
    summary: 'Suggest the next free ID for a namespace; nothing is reserved.',
    usage: 'node stratosphere.mjs next-id --prefix NAMESPACE',
    flags: { '--prefix': { type: 'string', required: true } },
    help: ['--prefix NAMESPACE  uppercase namespace such as STR'],
  },
  update: {
    summary: 'Preview or apply a validated replacement of the root intent.yaml.',
    usage: 'node stratosphere.mjs update --from FILE [--write]',
    flags: { '--from': { type: 'string', required: true }, '--write': { type: 'bool' } },
    help: [
      '--from FILE  candidate root intent.yaml',
      '--write      replace intent.yaml (default is a preview that changes nothing)',
    ],
  },
  evaluate: {
    summary: 'Match a proposal against the intent and report obligations and criteria. Never approves.',
    usage: 'node stratosphere.mjs evaluate --kind diff|issue|text (--file FILE | --range A..B) [--path P]... [--feature SLUG]... [--full]',
    flags: {
      '--kind': { type: 'string', required: true },
      '--file': { type: 'string' },
      '--range': { type: 'string' },
      '--path': { type: 'multi' },
      '--feature': { type: 'multi' },
      '--full': { type: 'bool' },
    },
    help: [
      '--kind diff    Git patch via --file, or a local range via --range A..B or A...B (HEAD or hex commits)',
      '--kind issue   Markdown issue body via --file',
      '--kind text    free text via --file or piped stdin',
      '--path P       path context for issue or text proposals (repeatable)',
      '--feature SLUG add a feature layer (repeatable)',
      '--full         expand previews',
    ],
  },
};

const COMMON_HELP = [
  '--root DIR      repository to read (default: current directory)',
  '--format FMT    toon (default) or json (one bare document)',
  '--help          show this help',
];
const EXIT_CODES = '0 ok, 1 invalid intent, 2 usage or operational error';

export const isCommand = name => Object.hasOwn(COMMANDS, name);

export function helpText(name) {
  if (!name) {
    return [
      'stratosphere - strategic intent as YAML',
      '',
      'usage: node stratosphere.mjs [command] [options]',
      '',
      'commands (no command shows the live index):',
      ...Object.entries(COMMANDS).map(([key, value]) => `  ${key.padEnd(9)} ${value.summary}`),
      '',
      'options for every command:',
      ...COMMON_HELP.map(line => `  ${line}`),
      '',
      `exit codes: ${EXIT_CODES}`,
      'run `node stratosphere.mjs <command> --help` for details',
    ].join('\n') + '\n';
  }
  const command = COMMANDS[name];
  return [
    command.summary,
    '',
    `usage: ${command.usage}`,
    '',
    ...command.help.map(line => `  ${line}`),
    ...COMMON_HELP.map(line => `  ${line}`),
    '',
    `exit codes: ${EXIT_CODES}`,
  ].join('\n') + '\n';
}

export function helpDocument(name) {
  if (!name) {
    return {
      ok: true,
      command: 'help',
      topic: null,
      usage: 'node stratosphere.mjs [command] [options]',
      commands: Object.entries(COMMANDS).map(([key, value]) => ({ name: key, summary: value.summary })),
      options: COMMON_HELP,
      exit_codes: EXIT_CODES,
    };
  }
  const command = COMMANDS[name];
  return { ok: true, command: 'help', topic: name, summary: command.summary, usage: command.usage, options: [...command.help, ...COMMON_HELP], exit_codes: EXIT_CODES };
}
export function wantsJson(argv) {
  return argv.some((arg, i) => arg === '--format=json' || (arg === '--format' && argv[i + 1] === 'json'));
}

const VALUE_FLAGS = new Set(
  [GLOBAL, ...Object.values(COMMANDS).map(c => c.flags)].flatMap(flags => Object.entries(flags).filter(([, f]) => f.type !== 'bool').map(([flag]) => flag)),
);

// The command is the first token that is neither a flag nor the value of a flag that takes one.
function commandIndex(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') return -1;
    if (arg.startsWith('--')) {
      if (!arg.includes('=') && VALUE_FLAGS.has(arg)) i += 1;
      continue;
    }
    return i;
  }
  return -1;
}

function scan(name, flags, rest) {
  const options = {};
  const positionals = [];
  for (let i = 0; i < rest.length; i += 1) {
    let arg = rest[i];
    if (arg === '--') {
      positionals.push(...rest.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    let inline;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const flag = Object.hasOwn(flags, arg) ? flags[arg] : undefined;
    if (!flag) throw new UsageError(`unknown flag ${arg} for ${name}`, `run \`node stratosphere.mjs ${name === 'help' ? '' : `${name} `}--help\``);
    if (flag.type === 'bool') {
      if (inline !== undefined) throw new UsageError(`flag ${arg} takes no value`);
      options[arg] = true;
      continue;
    }
    const value = inline ?? rest[++i];
    if (value === undefined || (inline === undefined && value.startsWith('--'))) throw new UsageError(`flag ${arg} needs a value`);
    if (flag.type === 'multi') options[arg] = [...(options[arg] ?? []), value];
    else if (arg in options) throw new UsageError(`flag ${arg} was given more than once`);
    else options[arg] = value;
  }
  if (options['--format'] !== undefined && !FORMATS.includes(options['--format'])) {
    throw new UsageError(`unknown format ${options['--format']}`, `formats: ${FORMATS.join(', ')}`);
  }
  return { options, positionals };
}

export function parseArgs(argv) {
  const at = commandIndex(argv);
  const name = at >= 0 ? argv[at] : 'index';
  if (at >= 0 && name !== 'help' && !isCommand(name)) {
    throw new UsageError(`unknown command ${name}`, `commands: ${Object.keys(COMMANDS).join(', ')}`);
  }
  const before = at >= 0 ? argv.slice(0, at) : [];
  const rest = at >= 0 ? [...before, ...argv.slice(at + 1)] : argv;
  const leading = before.find(arg => arg.startsWith('--') && !Object.hasOwn(GLOBAL, arg.split('=')[0]));
  if (leading) {
    throw new UsageError(`${leading.split('=')[0]} must come after the command ${name}`, 'only --root, --format and --help may precede the command');
  }

  if (name === 'help') {
    const { options, positionals } = scan('help', GLOBAL, rest);
    if (positionals.length > 1) throw new UsageError(`help takes at most one command, got ${positionals.join(' ')}`);
    if (positionals.length === 1 && !isCommand(positionals[0])) {
      throw new UsageError(`unknown command ${positionals[0]}`, `commands: ${Object.keys(COMMANDS).join(', ')}`);
    }
    return { help: true, command: positionals[0], options, positionals: [], format: options['--format'] ?? 'toon' };
  }

  const spec = COMMANDS[name];
  const { options, positionals } = scan(name, { ...GLOBAL, ...spec.flags }, rest);
  const format = options['--format'] ?? 'toon';
  if (options['--help']) return { help: true, command: at >= 0 ? name : undefined, options, positionals, format };
  for (const [flag, def] of Object.entries(spec.flags)) {
    if (def.required && options[flag] === undefined) throw new UsageError(`${name} needs ${flag}`, `run \`node stratosphere.mjs ${name} --help\``);
  }
  const expected = spec.positionals ?? [];
  if (positionals.length !== expected.length) {
    throw new UsageError(expected.length ? `${name} needs ${expected.join(' ')}` : `${name} takes no positional arguments, got ${positionals[0]}`);
  }
  return { command: name, options, positionals, format };
}