import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { BrowserWindow } from 'electron';

export interface HitDetectorEventDto {
  characterName: string;
  damage: number;
  attacker: string;
  quality: string;
  timestamp: number;
}

export class HitDetectorService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private fileOffsets = new Map<string, number>();
  private fileListeners = new Map<string, string>();
  private recentHits = new Map<string, HitDetectorEventDto>();
  private customDir: string | null = null;

  getDefaultGamelogsDir(): string {
    return path.join(os.homedir(), 'Documents', 'EVE', 'logs', 'Gamelogs');
  }

  getStatus(): { running: boolean; hits: Record<string, HitDetectorEventDto> } {
    const hits: Record<string, HitDetectorEventDto> = {};
    for (const [k, v] of this.recentHits.entries()) {
      hits[k] = v;
    }
    return { running: this.running, hits };
  }

  start(dir?: string): { running: boolean } {
    this.customDir = dir?.trim() || null;
    if (this.running) return { running: true };
    this.running = true;
    this.primeOffsets();
    this.timer = setInterval(() => this.pollLogs(), 750);
    return { running: true };
  }

  stop(): { running: boolean } {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return { running: false };
  }

  private resolveDir(): string {
    if (this.customDir && fs.existsSync(this.customDir)) {
      const sub = path.join(this.customDir, 'Gamelogs');
      if (fs.existsSync(sub) && fs.statSync(sub).isDirectory()) return sub;
      return this.customDir;
    }
    return this.getDefaultGamelogsDir();
  }

  private primeOffsets(): void {
    const dir = this.resolveDir();
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt'));
    for (const file of files) {
      const full = path.join(dir, file);
      try {
        const stat = fs.statSync(full);
        this.fileOffsets.set(full, stat.size);
      } catch {
        // ignore
      }
    }
  }

  private pollLogs(): void {
    if (!this.running) return;
    const dir = this.resolveDir();
    if (!fs.existsSync(dir)) return;

    const now = Date.now();
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt'));
    for (const file of files) {
      const full = path.join(dir, file);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (now - stat.mtimeMs > 12 * 60 * 60 * 1000) continue;

      if (!this.fileListeners.has(full)) {
        try {
          const headBuf = Buffer.alloc(Math.min(1024, stat.size));
          const fdHead = fs.openSync(full, 'r');
          try {
            fs.readSync(fdHead, headBuf, 0, headBuf.length, 0);
          } finally {
            fs.closeSync(fdHead);
          }
          const mListener = /Listener:\s*(.+)/i.exec(headBuf.toString('utf8'));
          this.fileListeners.set(full, mListener?.[1]?.trim() || '');
        } catch {
          this.fileListeners.set(full, '');
        }
      }

      const listener = this.fileListeners.get(full);
      if (!listener) continue;

      const prevOffset = this.fileOffsets.get(full) ?? 0;
      const liveSize = stat.size;
      if (liveSize <= prevOffset) {
        if (liveSize < prevOffset) this.fileOffsets.set(full, liveSize);
        continue;
      }

      try {
        const fd = fs.openSync(full, 'r');
        try {
          const len = liveSize - prevOffset;
          const buf = Buffer.alloc(len);
          fs.readSync(fd, buf, 0, len, prevOffset);
          this.fileOffsets.set(full, liveSize);

          const chunk = buf.toString('utf8');
          for (const rawLine of chunk.split(/\r?\n/)) {
            if (!rawLine.includes('(combat)')) continue;
            const plain = rawLine.replace(/<[^>]*>/g, '').trim();
            // Incoming hit: "[ 2026... ] (combat) 142 from Enemy Name - Weapon - Hits"
            const hitMatch = /\(combat\)\s+(\d+)\s+from\s+(.+?)\s+-\s+[^-]+-\s+(Hits|Wrecks|Smashes|Penetrates|Glances Off|Grazes)/i.exec(
              plain
            ) ?? /\(combat\)\s+(\d+)\s+from\s+(.+?)(?:\s+-\s+|$)/i.exec(plain);
            if (!hitMatch) continue;

            const damage = Number(hitMatch[1]) || 0;
            if (damage <= 0) continue;
            const attacker = hitMatch[2].trim();
            const quality = hitMatch[3]?.trim() || 'Hit';

            const evt: HitDetectorEventDto = {
              characterName: listener,
              damage,
              attacker,
              quality,
              timestamp: now
            };
            this.recentHits.set(listener.toLowerCase(), evt);
            for (const win of BrowserWindow.getAllWindows()) {
              if (!win.isDestroyed()) win.webContents.send('hitDetector:hit', evt);
            }
          }
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        // ignore locked files
      }
    }
  }

  private focusProc: ChildProcessWithoutNullStreams | null = null;

  private ensureFocusProc(): ChildProcessWithoutNullStreams {
    if (this.focusProc && !this.focusProc.killed) return this.focusProc;
    const initScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinFocus {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
while ($true) {
  $name = [Console]::In.ReadLine()
  if ($null -eq $name) { break }
  $target = "EVE - $name"
  $script:found = [IntPtr]::Zero
  [WinFocus]::EnumWindows({
    param($hWnd, $lParam)
    if (-not [WinFocus]::IsWindowVisible($hWnd)) { return $true }
    $sb = New-Object System.Text.StringBuilder 256
    [void][WinFocus]::GetWindowText($hWnd, $sb, 256)
    $t = $sb.ToString()
    if ($t -eq $target -or ($t -like "EVE - *" -and $t -like "*$name*")) {
      $script:found = $hWnd
      return $false
    }
    return $true
  }, [IntPtr]::Zero) | Out-Null
  if ($script:found -ne [IntPtr]::Zero) {
    if ([WinFocus]::IsIconic($script:found)) { [void][WinFocus]::ShowWindow($script:found, 9) }
    [void][WinFocus]::SetForegroundWindow($script:found)
  }
}
`;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', initScript], {
      windowsHide: true
    });
    proc.on('exit', () => {
      if (this.focusProc === proc) this.focusProc = null;
    });
    this.focusProc = proc;
    return proc;
  }

  focusEveClient(characterName: string): Promise<boolean> {
    if (process.platform !== 'win32' || !characterName.trim()) {
      return Promise.resolve(false);
    }
    const proc = this.ensureFocusProc();
    proc.stdin.write(`${characterName.trim()}\n`);
    return Promise.resolve(true);
  }
}
