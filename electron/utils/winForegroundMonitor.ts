import { spawn, type ChildProcess } from 'child_process';

export type SpawnFn = (
  command: string,
  args: string[],
  options: { windowsHide: boolean; stdio: ['pipe', 'pipe', 'ignore'] }
) => ChildProcess;

export function isEveOrSelfWindowTitle(title: string): boolean {
  return (
    /^EVE\s*-/i.test(title) ||
    /^EVE Online/i.test(title) ||
    /New Eden Lens/i.test(title)
  );
}

const FOREGROUND_WORKER_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
namespace Nel {
  public class WinApiFg {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  }
}
"@
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $h = [Nel.WinApiFg]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 256
  [void][Nel.WinApiFg]::GetWindowText($h, $sb, 256)
  [Console]::Out.WriteLine($sb.ToString())
  [Console]::Out.Flush()
}
`;

export class WinForegroundMonitor {
  private proc: ChildProcess | null = null;
  private inFlight = false;
  private inFlightSince = 0;
  private stdoutBuf = '';
  private onTitle: ((title: string) => void) | null = null;

  constructor(
    private readonly spawnFn: SpawnFn = (cmd, args, opts) => spawn(cmd, args, opts),
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  private ensureProc(): ChildProcess | null {
    if (
      this.proc &&
      !this.proc.killed &&
      this.proc.exitCode === null &&
      this.proc.stdin &&
      !this.proc.stdin.destroyed
    ) {
      return this.proc;
    }

    this.stop();

    const proc = this.spawnFn(
      'powershell.exe',
      ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', FOREGROUND_WORKER_SCRIPT],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
    );

    proc.on('error', () => {
      if (this.proc === proc) {
        this.proc = null;
        this.inFlight = false;
        this.stdoutBuf = '';
      }
    });

    proc.stdin?.on('error', () => {
      if (this.proc === proc) {
        this.stop();
      }
    });

    proc.stdout?.on('error', () => {
      if (this.proc === proc) {
        this.stop();
      }
    });

    proc.stdout?.on('data', (chunk: Buffer | string) => {
      if (this.proc !== proc) return;
      this.stdoutBuf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      const lines = this.stdoutBuf.split(/\r?\n/);
      this.stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        this.inFlight = false;
        const cb = this.onTitle;
        if (cb) cb(line.trim());
      }
    });

    proc.on('exit', () => {
      if (this.proc === proc) {
        this.proc = null;
        this.inFlight = false;
        this.stdoutBuf = '';
      }
    });

    this.proc = proc;
    return proc;
  }

  poll(onTitle: (title: string) => void): void {
    if (this.platform !== 'win32') return;
    if (this.inFlight) {
      if (Date.now() - this.inFlightSince > 5000) {
        this.stop();
      } else {
        return;
      }
    }

    const proc = this.ensureProc();
    if (!proc || !proc.stdin || proc.stdin.destroyed) return;

    this.onTitle = onTitle;
    this.inFlight = true;
    this.inFlightSince = Date.now();
    try {
      proc.stdin.write('\n');
    } catch {
      this.stop();
    }
  }

  stop(): void {
    const proc = this.proc;
    this.proc = null;
    this.onTitle = null;
    this.inFlight = false;
    this.inFlightSince = 0;
    this.stdoutBuf = '';
    if (!proc) return;
    try {
      proc.stdin?.end();
    } catch {
      // ignore
    }
    try {
      if (!proc.killed) proc.kill();
    } catch {
      // ignore
    }
  }
}
