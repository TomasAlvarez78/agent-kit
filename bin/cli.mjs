// Takes --workflow out of the arguments and runs the engine command with it.
export async function cli(run, name) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--workflow');
  if (i < 0 || !argv[i + 1]) {
    console.error(`Usage: ${name} --workflow <workflow.json> <command> [...]`);
    process.exit(2);
  }
  const workflow = argv[i + 1];
  argv.splice(i, 2);
  await run(argv, { workflow });
}
