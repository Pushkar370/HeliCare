import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function launch(label, args) {
  const child = isWin
    ? spawn('cmd.exe', ['/d', '/s', '/c', `${npmCmd} ${args.join(' ')}`], {
        stdio: ['inherit', 'pipe', 'pipe'],
      })
    : spawn(npmCmd, args, {
        stdio: ['inherit', 'pipe', 'pipe'],
      });

  const prefixStream = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        target.write(`[${label}] ${line}\n`);
      }
    });
    stream.on('end', () => {
      if (buffer.length > 0) {
        target.write(`[${label}] ${buffer}\n`);
      }
    });
  };

  if (child.stdout) prefixStream(child.stdout, process.stdout);
  if (child.stderr) prefixStream(child.stderr, process.stderr);

  return child;
}

const apiProc = launch('api', ['--prefix', 'backend', 'run', 'dev']);
const webProc = launch('web', ['--prefix', 'frontend', 'run', 'dev']);

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of [apiProc, webProc]) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  process.exit(code);
}

apiProc.on('exit', (code) => {
  if (!shuttingDown && code !== 0) {
    console.error(`[api] exited with code ${code ?? 'unknown'}`);
    shutdown(code ?? 1);
  }
});

webProc.on('exit', (code) => {
  if (!shuttingDown && code !== 0) {
    console.error(`[web] exited with code ${code ?? 'unknown'}`);
    shutdown(code ?? 1);
  }
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
