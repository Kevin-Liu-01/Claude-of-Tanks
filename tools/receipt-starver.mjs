#!/usr/bin/env node
// receipt-starver.mjs — run a command with its CPU withheld at a fixed duty cycle (arch-38): the planted control for the
// load class. The command runs in its own process group, which is stopped (SIGSTOP) for `--stop` ms after every `--run`
// ms, so its wall time stretches while its CPU does not: what a loaded machine does to a receipt, reproducibly and on
// this command alone. Only the group it started is ever signalled; it is continued before any other signal and when this
// runner exits, so nothing is left stopped. Exit status: the command's.
//
//   node tools/receipt-starver.mjs --run=50 --stop=250 -- node some.selftest.mjs
// First-party tooling: Kevin B. Liu.
import { spawn } from 'node:child_process';

/** Parse `--run=<ms> --stop=<ms> -- <command...>`. */
export function parseArgs(argv) {
  const split = argv.indexOf('--');
  const flags = split < 0 ? argv : argv.slice(0, split), command = split < 0 ? [] : argv.slice(split + 1);
  const value = (name, fallback) => Number(flags.find((flag) => flag.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback);
  const runMs = value('run', 50), stopMs = value('stop', 250);
  if (!(runMs > 0) || !(stopMs >= 0) || !command.length) throw new TypeError('usage: receipt-starver.mjs --run=<ms> --stop=<ms> -- <command...>');
  return { runMs, stopMs, command };
}

if (import.meta.main) {
  const { runMs, stopMs, command } = parseArgs(process.argv.slice(2));
  const child = spawn(command[0], command.slice(1), { stdio: 'inherit', detached: true });
  const group = -child.pid;
  let stopped = false, ended = false, timer = null;
  const signal = (name) => { try { process.kill(group, name); } catch { /* the group is gone */ } };
  const resume = () => { if (stopped) { signal('SIGCONT'); stopped = false; } };
  const cycle = () => {
    if (ended) return;
    if (stopped) { resume(); timer = setTimeout(cycle, runMs); } else if (stopMs > 0) { signal('SIGSTOP'); stopped = true; timer = setTimeout(cycle, stopMs); }
  };
  timer = setTimeout(cycle, runMs);
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, () => { clearTimeout(timer); resume(); signal(name); });
  process.on('exit', () => { if (!ended) resume(); });
  child.on('exit', (code, sig) => {
    ended = true;
    clearTimeout(timer);
    resume();
    process.exitCode = code ?? (sig ? 128 + ({ SIGTERM: 15, SIGKILL: 9, SIGINT: 2 }[sig] ?? 1) : 1);
  });
}
