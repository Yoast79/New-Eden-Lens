import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { BrowserWindow } from 'electron';
import {
  isReadableDirectory,
  listRegularTxtFiles,
  readFileChunkCapped
} from '../utils/safeLogFs';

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
    const prevDir = this.resolveDir();
    this.customDir = dir?.trim() || null;
    const nextDir = this.resolveDir();

    if (this.running) {
      if (nextDir !== prevDir) {
        this.fileOffsets.clear();
        this.fileListeners.clear();
        this.primeOffsets();
      }
      return { running: true };
    }

    this.running = true;
    this.fileOffsets.clear();
    this.fileListeners.clear();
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
    this.stopFocusProc();
    return { running: false };
  }

  private resolveDir(): string {
    if (this.customDir && isReadableDirectory(this.customDir)) {
      const sub = path.join(this.customDir, 'Gamelogs');
      if (isReadableDirectory(sub)) return sub;
      return this.customDir;
    }
    return this.getDefaultGamelogsDir();
  }

  private primeOffsets(): void {
    const dir = this.resolveDir();
    for (const file of listRegularTxtFiles(dir)) {
      this.fileOffsets.set(file.full, file.size);
    }
  }

  private pollLogs(): void {
    if (!this.running) return;
    const dir = this.resolveDir();
    if (!isReadableDirectory(dir)) return;

    const now = Date.now();
    const files = listRegularTxtFiles(dir);
    const presentFiles = new Set(files.map((f) => f.full));
    for (const file of files) {
      const full = file.full;
      if (now - file.mtimeMs > 12 * 60 * 60 * 1000) continue;

      if (!this.fileListeners.has(full)) {
        try {
          const headBuf = Buffer.alloc(Math.min(1024, file.size));
          const fdHead = fs.openSync(full, 'r');
          try {
            const read = fs.readSync(fdHead, headBuf, 0, headBuf.length, 0);
            const mListener = /Listener:\s*(.+)/i.exec(headBuf.subarray(0, read).toString('utf8'));
            this.fileListeners.set(full, mListener?.[1]?.trim() || '');
          } finally {
            fs.closeSync(fdHead);
          }
        } catch {
          this.fileListeners.set(full, '');
        }
      }

      const listener = this.fileListeners.get(full);
      if (!listener) continue;

      const prevOffset = this.fileOffsets.get(full) ?? 0;
      const chunkRes = readFileChunkCapped(full, prevOffset, 'utf8');
      if (!chunkRes) continue;
      this.fileOffsets.set(full, chunkRes.nextOffset);
      if (!chunkRes.text) continue;

      for (const rawLine of chunkRes.text.split(/\r?\n/)) {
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
    }

    for (const key of this.fileOffsets.keys()) {
      if (!presentFiles.has(key)) this.fileOffsets.delete(key);
    }
    for (const key of this.fileListeners.keys()) {
      if (!presentFiles.has(key)) this.fileListeners.delete(key);
    }
  }

  private focusProc: ChildProcess | null = null;

  private stopFocusProc(): void {
    const proc = this.focusProc;
    this.focusProc = null;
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

  private ensureFocusProc(): ChildProcess | null {
    if (
      this.focusProc &&
      !this.focusProc.killed &&
      this.focusProc.exitCode === null &&
      this.focusProc.stdin &&
      !this.focusProc.stdin.destroyed
    ) {
      return this.focusProc;
    }
    this.stopFocusProc();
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
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'ignore']
    });
    proc.on('error', () => {
      if (this.focusProc === proc) this.focusProc = null;
    });
    proc.stdin?.on('error', () => {
      if (this.focusProc === proc) this.stopFocusProc();
    });
    proc.on('exit', () => {
      if (this.focusProc === proc) this.focusProc = null;
    });
    this.focusProc = proc;
    return proc;
  }

  focusEveClient(characterName: string): Promise<boolean> {
    const cleanName = characterName.replace(/[\r\n]+/g, ' ').trim();
    if (process.platform !== 'win32' || !cleanName) {
      return Promise.resolve(false);
    }
    const proc = this.ensureFocusProc();
    if (!proc || !proc.stdin || proc.stdin.destroyed) {
      return Promise.resolve(false);
    }
    try {
      proc.stdin.write(`${cleanName}\n`);
      return Promise.resolve(true);
    } catch {
      this.stopFocusProc();
      return Promise.resolve(false);
    }
  }
}
